// Dispatch only acknowledged/explicitly adopted Orbit submissions via the native atomic queue API.
import {readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
const messages={queued:'已排队，等待调度',busy:'等待当前轮完成',blocked:'等待桌面释放此任务；未绕过占用锁',uncertain:'启动结果待核对，不会自动重发',failed:'启动失败，请检查电脑上的模型或授权',approval:'需要电脑端授权；Orbit 未自动批准',started:'已由 Codex 启动',missing:'队列项已不在队列，请查看历史确认结果',scope:'任务已不在授权范围内',legacy:'旧队列尚未启用自动调度',order:'等待前面的队列项先执行'};
export class QueueDispatcher {
  records=new Map();locked=new Set();running=false;
  constructor(tasks,{file=null,scope=()=>'',enabled=()=>true,now=()=>Date.now()}={}){
    this.tasks=tasks;this.file=file;this.scope=scope;this.enabled=enabled;this.now=now;this.owner=scope();
    if(file)try{const saved=JSON.parse(readFileSync(file,'utf8'));if(saved.owner===this.owner)for(const r of saved.records||[]){if(r.state==='starting'||r.state==='preparing')r.state='uncertain';this.records.set(r.nonce,r);}}catch{}
  }
  save(){if(!this.file)return;mkdirSync(dirname(this.file),{recursive:true});const tmp=this.file+'.tmp';writeFileSync(tmp,JSON.stringify({owner:this.owner,records:[...this.records.values()]}));renameSync(tmp,this.file);}
  valid(){if(this.scope()!==this.owner){this.records.clear();this.owner=this.scope();this.save();}return !!this.owner&&this.enabled();}
  clear(){this.records.clear();this.owner=this.scope();this.save();}
  prepare(id,nonce,signature){if(!this.valid())throw Error('Pairing unavailable');const old=this.records.get(nonce);if(old){if(old.id!==id||(old.signature&&signature&&old.signature!==signature))throw Error('Queue identity conflict');return false;}
    if(this.records.size>=512){for(const [k,r] of this.records)if(['started','missing','scope'].includes(r.state)){this.records.delete(k);if(this.records.size<400)break;}}
    if(this.records.size>=512)throw Error('Queue journal full');this.records.set(nonce,{id,nonce,signature,state:'preparing',at:this.now()});this.save();return true;}
  accepted(nonce,qid){const r=this.records.get(nonce);if(r){r.qid=qid;r.state='queued';this.save();}}
  state(r,state){r.state=state;r.at=this.now();this.save();this.tasks.cache?.delete(r.id);this.tasks.recent?.delete(r.id);}
  describe(id,queue=[]){const rows=[...this.records.values()].filter(r=>r.id===id);const head=queue[0];let r=head&&rows.find(r=>r.qid===head.id||r.nonce===head.clientUserMessageId);
    if(!r&&!head)r=rows.sort((a,b)=>b.at-a.at)[0];const state=r?.state||(head?'legacy':'');return state?{state,message:messages[state]||messages.uncertain,canStart:!!head&&['legacy','uncertain','failed','approval'].includes(state)}:null;}
  approval(id){for(const r of this.records.values())if(r.id===id&&['started','starting'].includes(r.state))this.state(r,'approval');}
  async entries(id){let cursor;const rows=[],seen=new Set();do{const q=await this.tasks.rpc.call('thread/queue/list',{threadId:id,limit:100,...(cursor?{cursor}:{})});rows.push(...q.data);cursor=q.nextCursor;if(cursor){if(seen.has(cursor)||rows.length>=2000)throw Error('Incomplete queue');seen.add(cursor)}}while(cursor);return rows;}
  async adopt(id){if(!this.valid())throw Error('Pairing unavailable');if(!(await this.tasks.list()).some(t=>t.id===id))throw Error('Not in scope');const q=await this.entries(id);
    // Explicit user request only; preserve native queue order and identity.
    for(const item of q){this.prepare(id,item.clientUserMessageId);this.accepted(item.clientUserMessageId,item.id)}return q.length;}
  async tick(){if(this.running||!this.valid())return;this.running=true;try{const list=await this.tasks.list();for(const id of new Set([...this.records.values()].filter(r=>['queued','busy','blocked','order'].includes(r.state)).map(r=>r.id))){if(!this.valid())break;await this.dispatch(id,list.find(t=>t.id===id));}}catch{}finally{this.running=false;}}
  async dispatch(id,t){if(this.locked.has(id)||this.tasks.busy?.has(id)||!this.valid())return;this.locked.add(id);
    try{const rows=[...this.records.values()].filter(r=>r.id===id&&['queued','busy','blocked','order'].includes(r.state));if(!rows.length)return;
      if(!t){for(const r of rows)this.state(r,'scope');return;}
      let q=await this.entries(id);for(const r of rows)if(!q.some(x=>x.id===r.qid||x.clientUserMessageId===r.nonce))this.state(r,'missing');
      const head=q[0],r=head&&rows.find(r=>r.qid===head.id||r.nonce===head.clientUserMessageId);if(!head)return;
      if(!r){for(const row of rows)if(!['missing','scope'].includes(row.state))this.state(row,'order');return;}
      if(t.status?.type==='active'){this.state(r,'busy');return;}
      const last=await this.tasks.turn(id);if(last?.status==='inProgress'){this.state(r,'busy');return;}
      if(t.canAcceptDirectInput===false){this.state(r,'blocked');return;}
      if(!this.valid())return;
      try{if(t.status?.type==='notLoaded')await this.tasks.rpc.call('thread/resume',{threadId:id,excludeTurns:true},15000);}
      catch(e){this.state(r,/active writer|already.*loaded|in use|owned/i.test(e.message)?'blocked':'failed');return;}
      const fresh=(await this.tasks.rpc.call('thread/read',{threadId:id})).thread;
      if(fresh.status?.type!=='idle'||fresh.canAcceptDirectInput===false){this.state(r,'busy');return;}
      q=await this.entries(id);if(q[0]?.id!==head.id){this.state(r,'queued');return;}
      if(!this.valid())return;
      // Persist intent before the mutating call. Timeout/restart never retries automatically.
      this.state(r,'starting');
      try{const result=await this.tasks.rpc.call('thread/queue/start',{threadId:id,queuedSubmissionId:head.id},15000);
        if(result.turn?.id){r.turnId=result.turn.id;if(r.state!=='approval')this.state(r,result.turn.status==='failed'?'failed':'started');}
        else this.state(r,'uncertain');
      }catch{this.state(r,'uncertain');}
    }catch{}finally{this.locked.delete(id);}
  }
}
