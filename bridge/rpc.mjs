import {spawn} from 'node:child_process';
import {createInterface} from 'node:readline';
import {existsSync, readdirSync, statSync} from 'node:fs';
import {join} from 'node:path';

export function codexBin() {
  const env = process.env;
  if (env.RELAY_CODEX) return env.RELAY_CODEX;
  if (env.CODEX_APP_RUNTIME_CLI_PATH && existsSync(env.CODEX_APP_RUNTIME_CLI_PATH))
    return env.CODEX_APP_RUNTIME_CLI_PATH;
  if (process.platform !== 'win32') return 'codex';
  const dir = join(env.LOCALAPPDATA, 'OpenAI','Codex','bin');
  if (existsSync(dir)) {
    const bins = readdirSync(dir).map(d=>join(dir,d,'codex.exe')).filter(existsSync);
    if (bins.length) return bins.sort((a,b)=>statSync(b).mtimeMs-statSync(a).mtimeMs)[0];
  }
  return 'codex.exe';
}

// A single persistent, local JSON-RPC connection. No raw RPC is exposed to the phone.
export class Rpc {
  pending = new Map();
  seq = 0;
  async open(proxy=false) {
    const child = this.child = spawn(codexBin(),['app-server',proxy?'proxy':'--stdio'],{
      windowsHide:true,stdio:['pipe','pipe','pipe']
    });
    child.stderr.resume();
    const stop = () => {
      this.closed = true;
      for(const r of this.pending.values()) r.reject(new Error('Codex 连接已关闭'));
      this.pending.clear();
    };
    child.on('error',stop);
    child.stdin.on('error',stop);
    child.on('exit',stop);
    createInterface({input:child.stdout,crlfDelay:Infinity}).on('line',line=>{
      let msg;
      try { msg=JSON.parse(line); } catch {return;}
      if(msg.method) {
        if(msg.method==='thread/prediction/updated'&&msg.id==null&&msg.params&&typeof msg.params==='object'){
          this.onPrediction?.(msg.params);
          return;
        }
        // On shared hosts leave decisions to the desktop. A private stdio
        // child has no other UI, so fail closed rather than hang on approval.
        if(msg.id!=null && !proxy){
          const decline=['item/commandExecution/requestApproval','item/fileChange/requestApproval'].includes(msg.method);
          if(msg.params?.threadId)this.onApprovalNeeded?.(msg.params.threadId);
          const result=decline?{result:{decision:'decline'}}:{error:{code:-32601,message:'Needs a desktop client'}};
          child.stdin.write(JSON.stringify({id:msg.id,...result})+'\n');
        }
        return;
      }
      const r=this.pending.get(msg.id);
      if(!r) return;
      this.pending.delete(msg.id);
      if(msg.error) r.reject(Object.assign(new Error(msg.error.message),{code:msg.error.code}));
      else r.resolve(msg.result);
    });
    try {
      const init=await this.call('initialize',{clientInfo:{name:'orbit_companion',title:'Orbit',version:'0.14.4'},capabilities:{experimentalApi:true}},proxy?3500:15000);
      child.stdin.write(JSON.stringify({method:'initialized',params:{}})+'\n');
      this.proxy=proxy;
      return init;
    } catch (err) { this.close(); throw err; }
  }
  call(method,params,ms=12000) {
    return new Promise((resolve,reject)=>{
      if(this.closed) return reject(new Error('Codex 连接已关闭'));
      const id=++this.seq;
      const timer=setTimeout(()=>{this.pending.delete(id);reject(new Error('Codex 请求超时'));},ms);
      this.pending.set(id,{resolve:x=>{clearTimeout(timer);resolve(x)},reject:e=>{clearTimeout(timer);reject(e)}});
      this.child.stdin.write(JSON.stringify({method,id,params})+'\n');
    });
  }
  close() { this.child?.stdin.end(); this.child?.kill(); }
}

// Keep the read connection alive. Each Orbit-owned writer gets a separate
// stdio process: unsubscribing alone does not release the native writer lock.
export class OrbitRpc {
  writers=new Map();
  constructor(reader,openWriter=async()=>{const w=new Rpc();await w.open(false);return w}){
    this.reader=reader;this.openWriter=openWriter;
    reader.onPrediction=e=>this.onPrediction?.(e);
    reader.onApprovalNeeded=id=>this.onApprovalNeeded?.(id);
    this.timer=setInterval(()=>this.sweep(),1500);this.timer.unref();
  }
  get proxy(){return this.reader.proxy}
  get closed(){return this.reader.closed}
  transfer(next){
    clearInterval(this.timer);this.stopped=true;
    next.writers=this.writers;
    this.writers=new Map();
    for(const w of next.writers.values()){
      w.rpc.onPrediction=e=>next.onPrediction?.(e);
      w.rpc.onApprovalNeeded=id=>next.onApprovalNeeded?.(id);
    }
  }
  async call(method,args,ms){
    const id=args?.threadId;
    if(['thread/start','thread/fork','thread/resume'].includes(method)){
      if(method==='thread/resume'&&this.writers.has(id))throw Error('already has an active writer');
      const rpc=await this.openWriter();
      rpc.onPrediction=e=>this.onPrediction?.(e);
      rpc.onApprovalNeeded=k=>this.onApprovalNeeded?.(k);
      try{
        const result=await rpc.call(method,args,ms);
        const key=result.thread?.id;
        if(!key||this.writers.has(key)||this.stopped)throw Error('Writer unavailable');
        this.writers.set(key,{rpc,seq:0,pending:0,idle:0});
        return result;
      }catch(e){rpc.close();throw e}
    }
    const w=this.writers.get(id);
    if(w){
      const mutate=!['thread/read','thread/items/list','thread/turns/list','thread/queue/list'].includes(method);
      if(mutate){w.seq++;w.idle=0}
      w.pending++;
      try{return await w.rpc.call(method,args,ms)}finally{w.pending--}
    }
    const result=await this.reader.call(method,args,ms);
    if(method==='thread/list')await Promise.all(result.data.map(async row=>{
      const own=this.writers.get(row.id);if(!own)return;
      try{
        const {thread}=await own.rpc.call('thread/read',{threadId:row.id},3000);
        if(this.writers.get(row.id)===own){
          row.status=thread.status;row.canAcceptDirectInput=thread.canAcceptDirectInput;
        }
      }catch{}
    }));
    return result;
  }
  async sweep(){
    await Promise.all([...this.writers].map(async([id,w])=>{
      if(w.rpc.closed){this.writers.delete(id);return}
      if(w.checking||w.pending||this.busy?.(id))return;
      w.checking=true;const seq=w.seq;
      try{
        const {thread}=await w.rpc.call('thread/read',{threadId:id},4000);
        if(!['idle','systemError'].includes(thread.status?.type)){w.idle=0;return}
        if(w.seq!==seq||w.pending||this.busy?.(id)||this.writers.get(id)!==w)return;
        if(++w.idle<2)return;
        this.writers.delete(id);
        w.rpc.close();
      }catch{w.idle=0}finally{w.checking=false}
    }));
  }
  close(){
    this.stopped=true;clearInterval(this.timer);
    for(const w of this.writers.values())w.rpc.close();
    this.writers.clear();this.reader.close();
  }
}
