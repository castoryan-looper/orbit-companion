import {dotFeed} from './dot.mjs';
import https from 'node:https';
import http from 'node:http';
import {createHash,randomBytes,timingSafeEqual} from 'node:crypto';
import {execFileSync,spawn} from 'node:child_process';
import {fileURLToPath,pathToFileURL} from 'node:url';
import {join,dirname} from 'node:path';
import {readFileSync,writeFileSync,existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {networkInterfaces} from 'node:os';
import {createInterface} from 'node:readline/promises';
import {isIPv4} from 'node:net';
import {Rpc,OrbitRpc} from './rpc.mjs';
import {Tasks,Fault} from './tasks.mjs';
import {activityReader} from './desktop.mjs';
import {gzipSync} from 'node:zlib';
import {Delta} from './delta.mjs';
import {QueueDispatcher} from './queue.mjs';
import {suggestionPage} from './suggestions.mjs';

const secret=()=>randomBytes(32).toString('hex');
const hash=s=>createHash('sha256').update(s).digest('hex');
const equal=(a,b)=>!!(a&&b&&a.length===b.length&&/^[0-9a-f]+$/.test(a)&&timingSafeEqual(Buffer.from(a),Buffer.from(b)));
const require=createRequire(import.meta.url);
const here=dirname(fileURLToPath(import.meta.url));
function qrLib(){
  try{return require('qrcode-terminal/vendor/QRCode');}
  catch{return require(join(dirname(process.execPath),'node_modules','npm','node_modules','qrcode-terminal','vendor','QRCode'));}
}
export function qrMatrix(code) {
  const QR=qrLib(), qr=new QR(-1,0);
  qr.addData(code);qr.make();return qr.modules;
}
function qrSvg(code){
  const matrix=qrMatrix(code);
  let path='';
  matrix.forEach((row,y)=>row.forEach((b,x)=>{if(b)path+='M'+x+' '+y+'h1v1h-1z'}));
  return '<svg width="288" viewBox="-4 -4 '+(matrix.length+8)+' '+(matrix.length+8)+'" shape-rendering="crispEdges"><rect x="-4" y="-4" width="100%" height="100%" fill="white"/><path d="'+path+'"/></svg>';
}
export function identity(dir){
  const data=execFileSync('powershell.exe',['-NoProfile','-NonInteractive','-File',join(here,'identity.ps1'),dir],{encoding:'utf8',windowsHide:true});
  return Buffer.from(data.trim(),'base64');
}
export function tailAddress(s){
  return typeof s==='string' && isIPv4(s) && /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./.test(s);
}
export function dictate(audio){
  if(typeof audio!=='string'||audio.length>2560000)throw new Fault('录音过长');
  const pcm=Buffer.from(audio,'base64');
  if(pcm.length%2||pcm.length<6400||pcm.toString('base64')!==audio)throw new Fault('录音太短或格式不正确');
  return new Promise((resolve,reject)=>{
    const child=spawn('powershell.exe',['-NoProfile','-NonInteractive','-File',join(here,'dictate.ps1')],{windowsHide:true,stdio:['pipe','pipe','ignore'],timeout:38000});
    const fail=()=>reject(new Fault('电脑中文听写不可用，请改用键盘语音输入',503));
    let text='';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data',part=>{text+=part});
    child.once('error',fail);child.stdin.on('error',fail);
    child.on('close',code=>{
      if(code!==0)return fail();
      if(!text.trim())return reject(new Fault('没听清，请再试一次'));
      resolve({text:text.trim().slice(0,12000)});
    });
    child.stdin.end(pcm);
  });
}
export function phoneServer(tasks,dir,pfx,tail=null){
  const file=join(dir,'device.sha256');
  let device=existsSync(file)?readFileSync(file,'utf8'):'';
  let token='',deadline=0,active=0;
  const security={
    get paired(){return !!device;},
    issue(){if(device)throw new Fault('请先解除旧配对');token=secret();deadline=Date.now()+180000;return token;},
    forget(){writeFileSync(file,'');device='';token='';}
  };
  if(tail && (!tailAddress(tail.host)||!tailAddress(tail.peer)||tail.host===tail.peer))
    throw new Error('Tailscale 地址无效');
  const handler=async(req,res)=>{
    const answer=(status,body)=>{
      const bodyBytes=Buffer.from(JSON.stringify(body));
      const gzip=['/sync','/history'].includes(req.url)&&bodyBytes.length>=900&&/\bgzip\b/i.test(req.headers['accept-encoding']||'');
      res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...(gzip?{'Content-Encoding':'gzip'}:{})});
      res.end(gzip?gzipSync(bodyBytes,{level:4}):bodyBytes);
    };
    let counted=false;
    try{
      const viaTail=!!tail && req.socket.localAddress===tail.host;
      if(viaTail && req.socket.remoteAddress!==tail.peer)throw new Fault('设备未获授权',403);
      if(req.headers.origin || req.method!=='POST' || !['/dot','/pair','/sync','/send','/dictate','/photo','/file','/history','/queue/run'].includes(req.url)) throw new Fault('请求无效',403);
      const auth=req.headers.authorization||'';
      if(req.url==='/pair'){
        if(device||Date.now()>deadline||!auth.startsWith('Bearer ')||!equal(auth.slice(7),token)) throw new Fault('配对码已失效，请在电脑刷新',401);
        const key=secret();
        writeFileSync(file,hash(key)); device=hash(key);token='';
        console.log('已配对一台手机。电脑配对页刷新后可解除。');
        return answer(200,{key});
      }
      if(!auth.startsWith('Bearer ')||!equal(hash(auth.slice(7)),device))throw new Fault('配对已解除，请重新连接',401);
      if(active>=4)throw new Fault('请求频繁，请稍后重试',429);
      active++;counted=true;
      let raw='';
      req.setEncoding('utf8');
      const limit=req.url==='/send'?6500000:req.url==='/dictate'?3200000:16000;
      for await (const chunk of req){raw+=chunk;if(raw.length>limit)throw new Fault('请求过长',413);}
      let data;
      try{data=JSON.parse(raw)}catch{throw new Fault('数据无效')}
      if(!data || typeof data!=='object'||!equal(hash(auth.slice(7)),device))throw new Fault('请求无效',403);
      if(req.url==='/dot')return answer(200,tasks.dot(data.after));
      const result=await (req.url==='/sync'?tasks.snapshot(data,viaTail):req.url==='/dictate'?dictate(data.audio):req.url==='/file'?tasks.file(data):req.url==='/photo'?tasks.photo(data):req.url==='/history'?tasks.historyPage(data):req.url==='/queue/run'?tasks.runQueue(data):tasks.send(data));
      if(req.url==='/sync' && data.dotAfter!=null)Object.assign(result,tasks.dot(data.dotAfter));
      if(req.url==='/sync' && tail)result.tailHost=tail.host;
      if(!equal(hash(auth.slice(7)),device))throw new Fault('已解除配对',401);
      answer(200,result);
    } catch(e){
      if(e instanceof Fault)answer(e.status,{error:e.message,...(e.blocked?{blocked:true}:{})});
      else answer(502,{error:'读取 Codex 失败，请检查电脑端服务和版本'});
    } finally {if(counted)active--;}
  };
  function endpoint(){
    const s=https.createServer({pfx,passphrase:'',minVersion:'TLSv1.2',maxHeaderSize:4096,requestTimeout:12000,headersTimeout:8000},handler);
    if(tail)s.prependListener('connection',socket=>{
      if(socket.localAddress===tail.host && socket.remoteAddress!==tail.peer)socket.destroy();
    });
    s.maxConnections=16;
    s.setTimeout(45000);
    return s;
  }
  return {security,server:endpoint(),vpn:tail?endpoint():null};
}
const listen=(s,port,ip)=>new Promise((ok,fail)=>{s.once('error',fail);s.listen(port,ip,ok)});
async function chooseAddress(){
  const list=Object.entries(networkInterfaces()).flatMap(([name,rows])=>rows.filter(r=>r.family==='IPv4'&&!r.internal&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.)/.test(r.address)).map(r=>({name,ip:r.address})));
  if(!list.length)throw new Error('未找到局域网地址，请连接可信 Wi-Fi 或私有 VPN。');
  const explicit=process.argv.find(v=>v.startsWith('--address='))?.slice(10);
  if(explicit){
    if(!list.some(v=>v.ip===explicit))throw new Error('所选私网地址不可用');
    return explicit;
  }
  if(list.length===1)return list[0].ip;
  console.log('请选择手机可访问的电脑地址（可信局域网或私有 VPN）');
  list.forEach((v,i)=>console.log('  '+(i+1)+'. '+v.ip+'  '+v.name));
  const rl=createInterface({input:process.stdin,output:process.stdout});
  try{
    for(;;){
      const n=Number(await rl.question('输入序号并回车 > '));
      if(list[n-1]) return list[n-1].ip;
    }
  }finally{rl.close();}
}
// Scope belongs to this pairing only. A phone request cannot opt itself in.
function pairing(dir){
  const file=join(dir,'device.sha256');
  const value=existsSync(file)?readFileSync(file,'utf8'):'';
  return /^[a-f0-9]{64}$/.test(value)?hash(value):'';
}
export function desktopScope(dir){
  try{return equal(pairing(dir),readFileSync(join(dir,'desktop.scope'),'utf8'))}
  catch{return false}
}
async function connect(){
  const proxy=new Rpc();
  try{await proxy.open(true);return new OrbitRpc(proxy)}
  catch{const rpc=new Rpc();await rpc.open(false);return new OrbitRpc(rpc)}
}
async function main(){
  qrLib();
  const check=process.argv.includes('--check');
  const dir=join(process.env.LOCALAPPDATA,'OrbitCompanion');
  if(process.argv.includes('--scope=desktop')||process.argv.includes('--scope=current')){
    const token=pairing(dir);
    if(!token)throw Error('请先配对手机');
    const desktop=process.argv.includes('--scope=desktop');
    writeFileSync(join(dir,'desktop.scope'),desktop?token:'');
    console.log(desktop?'已为当前配对开启本机桌面范围，含不同账号创建的未归档交互任务。':'已恢复仅当前账号。');
    return;
  }
  const controlFile=join(dir,'control.json');
  const management=process.argv.includes('--status')||process.argv.includes('--stop');
  let lastIp;
  if(!check && existsSync(controlFile)){
    const previous=JSON.parse(readFileSync(controlFile,'utf8'));
    if(/^http:\/\/127\.0\.0\.1:\d+\/[a-f0-9]{64}$/.test(previous.url)){
      const url=previous.url;
      const status=await fetch(url+'/status',{redirect:'error',signal:AbortSignal.timeout(2000)})
        .then(r=>r.ok?r.json():null).catch(()=>null);
      if(typeof status?.paired==='boolean'){
        if(process.argv.includes('--stop')){
          const response=await fetch(url+'/stop',{method:'POST',headers:{Origin:new URL(url).origin},redirect:'error'});
          if(!response.ok)throw new Error('停止服务失败，请在配对页操作');
          console.log(await response.text());
        }else if(process.argv.includes('--status')){
          console.log(JSON.stringify({ip:previous.ip,...status}));
        }else{
          spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'}).unref();
          console.log(' Orbit 服务已经在运行，已打开本机管理页。');
        }
        return;
      }
      if(Object.values(networkInterfaces()).flat().some(iface=>iface.address===previous.ip&&iface.family==='IPv4'&&!iface.internal))
        lastIp=previous.ip;
    }
  }
  if(management){console.log(' Orbit 服务未启动。');return;}
  const tailFile=join(dir,'tailscale.json');
  const tail=existsSync(tailFile)?JSON.parse(readFileSync(tailFile,'utf8')):null;
  const hereNow=addr=>Object.values(networkInterfaces()).flat().some(row=>row.family==='IPv4'&&row.address===addr&&!row.internal);
  const preferred=tail&&hereNow(tail.lan)?tail.lan:lastIp||(tail&&hereNow(tail.host)?tail.host:null);
  const ip=check?null:preferred&&!process.argv.some(s=>s.startsWith('--address='))?preferred:await chooseAddress();
  let rpc=await connect();
  const delta=new Delta();
  const tasks=new Tasks(rpc,{allLocal:desktopScope(dir),activity:activityReader()});
  let reconnecting;
  async function ready(){
    if(rpc.closed){
      reconnecting??=connect().then(next=>{
        rpc.transfer(next);
        tasks.attach(rpc=next);
      }).finally(()=>{reconnecting=null});
      await reconnecting;
    }
    const allLocal=desktopScope(dir);
    if(allLocal!==tasks.allLocal){tasks.suggestions.clear();delta.clear();tasks.invalidate()}
    tasks.allLocal=allLocal;
  }
  console.log(rpc.proxy?'已连接 Codex 共享服务':'独立连接 · 读取桌面记录，其他进程的任务仅支持排队');
  if(check){
    try{
      const snapshot=await tasks.snapshot();
      console.log('只读检查通过 · '+snapshot.tasks.length+' 个未归档任务 · 未开启网络监听');
    }finally{rpc.close()}
    return;
  }
  const pfx=identity(dir);
  let lastSync=0,taskCount=0,lastRoute='',lastTailSync=0,listDigest='';
  const dots=dotFeed(dir);
  const {server,security,vpn}=phoneServer({
    dot:dots.read,
    async snapshot(args,viaTail){
      await ready();
      const incremental=args.incremental===1;
      const data=await tasks.snapshot(incremental?{...args,version:undefined}:args);
      if(data.tasks){
        taskCount=data.tasks.length;
        listDigest=hash(data.tasks.map(t=>t.id).sort().join(','));
      }
      lastSync=Date.now();
      lastRoute=viaTail?'Tailscale':'LAN';
      if(viaTail)lastTailSync=lastSync;
      return incremental?delta.encode({...data,tasks:boardTasks(dir,data.tasks)},args):data;
    },
    async file(args){await ready();return tasks.file(args)},
    async historyPage(args){await ready();return tasks.historyPage(args)},
    async runQueue(args){await ready();return tasks.runQueue(args)},
    async photo(args){await ready();return tasks.photo(args)},
    async send(args){await ready();return tasks.send(args)}
  },dir,pfx,tail);
  dots.scan();
  setInterval(()=>{if(security.paired)dots.scan()},5000).unref();
  tasks.dispatcher=new QueueDispatcher(tasks,{file:join(dir,'queue-journal.json'),scope:()=>pairing(dir),enabled:()=>security.paired});
  const dispatch=async()=>{if(!security.paired)return;try{await ready();await tasks.dispatcher.tick()}catch{}};
  setInterval(dispatch,5000).unref();
  await listen(server,48731,ip);
  if(vpn&&tail.host!==ip){
    const attach=async()=>{
      if(vpn.listening||!hereNow(tail.host))return;
      try{await listen(vpn,48731,tail.host)}
      catch(e){console.error('Tailscale 暂时无法监听，将自动重试',e.code)}
    };
    await attach();
    setInterval(attach,15000).unref();
  }
  const pin=hash(server._sharedCreds.context.getCertificate());
  const route='/'+secret();
  let pairingGeneration=0;
  const local=http.createServer(async(req,res)=>{
    const safe='127.0.0.1:'+local.address().port;
    if(![route,route+'/status',route+'/stop',route+'/suggest'].includes(req.url)||req.headers.host!==safe||!['GET','POST'].includes(req.method)||
        (req.method==='POST'&&req.headers.origin!=='http://'+safe)){
      res.writeHead(404);res.end();return;
    }
    if(req.url===route+'/status'){
      res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      res.end(JSON.stringify({paired:security.paired,dotReady:dots.read().dotReady,lastSync,taskCount,lastRoute,lastTailSync,listDigest:taskCount?listDigest:'',allLocal:desktopScope(dir),
        tailscale:tail&&(ip===tail.host||vpn.listening)?tail.host:null}));return;
    }
    if(req.url===route+'/stop'){
      if(req.method!=='POST'){res.writeHead(405);res.end();return;}
      res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'});res.end('已停止 Orbit 服务，可关闭此页面。');
      setTimeout(()=>{rpc.close();process.exit(0)},250);return;
    }
    if(req.url===route+'/suggest'){
      const generation=pairingGeneration;
      try{await ready()}catch{res.writeHead(503);res.end();return;}
      return suggestionPage(req,res,route,tasks,()=>security.paired&&generation===pairingGeneration);
    }
    if(req.method==='POST'){security.forget();tasks.dispatcher.clear();tasks.files.clear();pairingGeneration++;delta.clear();tasks.invalidate();tasks.suggestions.clear();lastSync=0;lastTailSync=0;lastRoute='';taskCount=0;res.writeHead(303,{Location:route});res.end();return;}
    res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Referrer-Policy':'same-origin','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"});
    const code=security.paired?'':'orbit1|'+ip+'|48731|'+pin+'|'+security.issue();
    res.end(`<!doctype html><html lang="zh"><meta charset="UTF-8"><title>Orbit · 连接电脑</title>
    <style>body{background:#ecf1ed;color:#173931;font:16px/1.65 "Microsoft YaHei",sans-serif;text-align:center}main{width:430px;margin:6vh auto;padding:36px 40px;border:1px solid #dde6df;background:white;border-radius:28px}b{color:#147457;letter-spacing:3px}h1{margin:8px 0;font-size:25px}p{color:#506962}small{color:#57716a}button{cursor:pointer;background:#124a3c;color:white;border:none;border-radius:22px;font:inherit;padding:10px 28px}input{width:95%;padding:10px;background:#f6f8f7;border:1px solid #dae2de;border-radius:8px}</style>
    <main><b>Orbit</b>
    ${security.paired?'<h1>已绑定一台手机</h1><p>手机可查看授权范围内的未归档任务和变更，<br>并提交指引。解除配对会使原凭据失效。</p><form method="post"><button>解除配对并生成新码</button></form>':
    '<h1>用 Orbit App 扫码连接</h1><p>打开「连接」→「扫描电脑配对码」</p>'+qrSvg(code)+'<p>3 分钟内有效，仅限一台手机。<br>配对将授权查看当前账号未归档的交互任务、变更和发送指引。<br>只在自己的手机上扫码，请勿分享。</p><details><summary>无法扫码？复制配对串</summary><input readonly value="'+code+'"></details>'}
    <p><small>${ip} · ${rpc.proxy?'共享服务':'独立连接'} · ${lastSync?'最近同步 '+new Date(lastSync).toLocaleTimeString()+' · '+taskCount+' 个任务':'等待手机同步'}<br>${tail?'Tailscale '+tail.host:''} ${lastRoute?' · 当前连接 '+lastRoute:''}<br>范围 · ${desktopScope(dir)?'本机桌面，含不同账号的未归档任务':'当前账号'}</small></p>
    ${security.paired?`<p><a href="${route}/suggest">把桌面建议带到手机</a></p>`:''}
    <a href="${route}">刷新配对状态</a><form method="post" action="${route}/stop"><p><button>停止 Orbit 服务</button></p></form></main></html>`);
  });
  await listen(local,0,'127.0.0.1');
  const url='http://127.0.0.1:'+local.address().port+route;
  writeFileSync(controlFile,JSON.stringify({pid:process.pid,ip,url}));
  if(process.argv.includes('--background')){
    console.log(' Orbit 服务已启动。');
  }else{
    console.log('只在这台电脑打开配对页（不要分享此链接）\n'+url+'\n关闭窗口将停止同步。');
    spawn('explorer.exe',[url],{windowsHide:true,stdio:'ignore'}).unref();
  }
  process.on('SIGINT',()=>{rpc.close();process.exit(0)});
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)
  main().catch(e=>{console.error(e.message);process.exit(1)});

export function withBoard(tasks,markdown){
  const byId=new Map();
  for(const line of markdown.split(/\r?\n/)){
    const [,category,link,state,,note]=line.split('|').map(x=>x.trim());
    const match=link?.match(/^\[([^\]]+)\]\(codex:\/\/threads\/([\da-f-]{36})\)$/i);
    if(match&&category&&state&&note)byId.set(match[2],{category:category.slice(0,50),title:match[1].slice(0,150),state:state.slice(0,40),note:note.slice(0,700)});
  }
  return tasks.map(t=>byId.has(t.id)?{...t,board:byId.get(t.id)}:t);
}
function boardTasks(dir,tasks){
  try{
    const path=readFileSync(join(dir,'board.path'),'utf8').replace(/^\uFEFF/,'').trim();
    if(!/^[a-z]:[\\/].+\.md$/i.test(path))return tasks;
    return withBoard(tasks,readFileSync(path,'utf8'));
  }catch{return tasks}
}
