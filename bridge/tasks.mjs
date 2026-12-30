import {createHash,randomUUID} from 'node:crypto';
import {join,isAbsolute,resolve} from 'node:path';
import {mkdir,stat} from 'node:fs/promises';
import {Files} from './files.mjs';
import os from 'node:os';
import {pages,projectIndex} from './desktop.mjs';
import {Suggestions,cleanSuggestion} from './suggestions.mjs';

export class Fault extends Error {
  constructor(message, status=400) {super(message);this.status=status;}
}
const cut=(s,n)=>typeof s==='string'?(s.length>n?s.slice(0,n)+'\n…（预览已截断）':s):'';
const oneLine=s=>(s||'').replace(/\s+/g,' ').trim();
const leaf=s=>s?.split(/[\\/]/).filter(Boolean).at(-1)||'Codex';
const inputText=input=>(input||[]).map(x=>x.type==='text'?x.text:['image','localImage'].includes(x.type)?'［图片］':'').filter(Boolean).join('\n');
export function messageInput(text,images=[]){
  if(typeof text!=='string'||text.length>12000||!Array.isArray(images)||images.length>4)throw new Fault('最多输入 12000 字和 4 张图片');
  const input=text.trim()?[{type:'text',text:text.trim(),text_elements:[]}]:[];
  for(const url of images){
    const prefix='data:image/jpeg;base64,';
    if(typeof url!=='string'||url.length>1400000||!url.startsWith(prefix))throw new Fault('仅支持已压缩的 JPEG 图片');
    const encoded=url.slice(prefix.length);
    const bytes=Buffer.from(encoded,'base64');
    if(bytes.length<10||bytes.length>1048576||bytes.readUInt16BE(0)!==0xffd8||bytes.readUInt16BE(bytes.length-2)!==0xffd9||bytes.toString('base64')!==encoded)
      throw new Fault('图片无效或超过 1 MB');
    input.push({type:'image',url});
  }
  if(!input.length)throw new Fault('请输入内容或添加图片');
  return input;
}
const refsOf=item=>(item.content||[]).filter(x=>x.type==='image'&&x.imageRef).map(x=>x.imageRef);
const refKey=r=>digest(JSON.stringify([r.turnId,r.itemId,r.index,r.sourceKey]));
function messages(turns){
  const rows=[];
  let left=80000;
  for(const turn of turns){
    for(const item of [...(turn.items||[])].reverse()){
      if(left<=0)break;
      const user=item.type==='userMessage';
      if(!user&&(item.type!=='agentMessage'||item.moderation?.moderated||['commentary','analysis','summary'].includes(item.phase)))continue;
      const refs=user?refsOf(item):[];
      const text=cut(user?inputText(item.content.filter(x=>!x.imageRef)):item.text,Math.min(left,32000));
      if(text||refs.length){
        rows.push({role:user?'user':'assistant',text,photos:refs.map(r=>({key:refKey(r),source:r.sourceKey}))});
        left-=text.length;
      }
    }
  }
  return rows.reverse();
}
// Only public conversation items; never forward reasoning, raw tools or commands.
export function transcript(entries){
  const rows=[];
  for(const entry of entries){
    const it=entry.item||{};
    if(it.type==='reasoning'||it.moderation?.moderated||['analysis','summary'].includes(it.phase))continue;
    let role='assistant',kind='answer',text='',photos=[];
    if(it.type==='userMessage'){role='user';kind='user';text=inputText((it.content||[]).filter(x=>!x.imageRef));photos=refsOf(it).map(q=>({key:refKey(q),source:q.sourceKey}));}
    else if(it.type==='agentMessage'){kind=it.phase==='commentary'?'progress':'answer';text=it.text;}
    else if(it.type==='plan'){kind='progress';text=it.text;}
    else if(it.type==='commandExecution'){kind='operation';text=operation(it)+' · '+(it.status==='completed'?'完成':it.status==='inProgress'?'进行中':'未完成');}
    else if(it.type==='fileChange'){kind='operation';text='文件变更 · '+(it.status==='completed'?'完成':'处理中');}
    else continue;
    if(!text&&!photos.length)continue;
    rows.push({key:digest(JSON.stringify([entry.turnId,it.id||[it.type,text]])),turn:entry.turnId||'',role,kind,text:cut(text,12000),photos,time:Math.floor((entry.startedAtMs||it.startedAtMs||0)/1000)});
  }
  return rows.reverse();
}
const digest=s=>createHash('sha256').update(s).digest('hex').slice(0,24);
const relative=(path,cwd)=>path.startsWith(cwd+'\\')||path.startsWith(cwd+'/')?path.slice(cwd.length+1):leaf(path);
// Match a small set of public operation types without passing commands or arguments to the phone.
function operation(it){
  const s=(it.command||'').slice(0,300);
  if(/\b(?:pytest|testDebugUnitTest|gradlew? test|npm (?:run )?test|node --test|cargo test|go test)\b/i.test(s))return '测试';
  if(/\b(?:build\.ps1|assembleDebug|assembleRelease|npm run build|javac|cargo build)\b/i.test(s))return '构建';
  if(/\bgit (?:status|diff|log|show)\b/i.test(s))return '检查版本变更';
  if(/\b(?:Get-Content|cat|head|tail|Get-ChildItem|ls)\b/i.test(s))return '读取项目文件';
  if(/\b(?:rg|grep|Select-String)\b/i.test(s))return '搜索项目';
  if(/\badb\b/i.test(s))return '设备操作';
  return '命令执行';
}

export function classify(t,turn,now=Date.now()/1000,desktopTurn) {
  if(t.status?.type==='active'){
    if(t.status.activeFlags?.includes('waitingOnApproval')) return 'approval';
    if(t.status.activeFlags?.includes('waitingOnUserInput')) return 'input';
    return 'running';
  }
  if(t.status?.type==='systemError'||turn?.status==='failed') return 'failed';
  if(turn?.status==='completed') return 'done';
  // A second app-server reports unfinished turns owned by Desktop as interrupted.
  if(turn?.status==='interrupted' && turn.completedAt) return 'stopped';
  if(t.status?.type==='notLoaded' && desktopTurn && desktopTurn===turn?.id &&
     !turn.completedAt && ['interrupted','inProgress'].includes(turn.status) && now-t.updatedAt<3600)return 'running';
  if(turn && !turn.completedAt && now-t.updatedAt<600) return 'recent';
  return 'unknown';
}

export function visible(entries,cwd,turn) {
  const timeline=[], results=[];
  let budget=64000;
  for (const entry of entries) {
    if(budget<=0) break;
    const it=entry.item, time=Math.floor((entry.completedAtMs||entry.startedAtMs||it.completedAtMs||it.startedAtMs||0)/1000);
    const older=!!(turn?.id&&entry.turnId&&entry.turnId!==turn.id);
    const add=(type,text)=>{
      if(!text) return;
      text=cut(text,Math.min(budget,4500));
      timeline.push({type,text,time,older,...(type==='tool'||type==='file'?{state:it.status}:{})}); budget-=text.length;
    };
    const result=(type,title,text,tag='')=>{
      if(!text||budget<=0||results.length>=18) return;
      const key=digest(JSON.stringify([entry.turnId,it.id,title,text]));
      text=cut(text,Math.min(budget,18000));
      results.push({type,title:cut(title,150),text,time,key,tag,older}); budget-=text.length;
    };
    switch(it.type){
      case 'userMessage': add('user',inputText(it.content));break;
      case 'agentMessage':
        if(it.moderation?.moderated||['analysis','summary'].includes(it.phase)) break;
        if(it.phase==='final_answer'||(!it.phase&&!older&&turn?.status==='completed'&&!timeline.some(i=>i.type==='answer'))) {
          result('answer','Codex 回复',it.text);
          add('answer',cut(it.text,750));
        } else add('agent',it.text);
        break;
      case 'plan': add('plan',it.text);break;
      case 'commandExecution':
        add('tool',operation(it)+(it.status==='completed'?'成功':it.status==='inProgress'?'进行中':it.status==='declined'?'未获批准':'失败'+(it.exitCode!=null?' · 退出码 '+it.exitCode:''))+(it.durationMs>1000?' · '+(it.durationMs/1000).toFixed(1)+' 秒':''));
        break;
      case 'fileChange': {
        const names=it.changes.map(f=>relative(f.path,cwd));
        add('file',(it.status==='completed'?'已修改 ':it.status==='inProgress'?'正在修改 ':'修改未完成 ')+names.slice(0,3).join('、')+(names.length>3?' 等 '+names.length+' 个文件':''));
        if(it.status==='completed'){
          for (const f of it.changes) result('diff',relative(f.path,cwd),f.diff,({add:'新增',delete:'删除',update:'修改'})[f.kind?.type]||'变更');
        }
        break;
      }
      // No reasoning, tool arguments, command output or other internal records.
    }
  }
  return {timeline,results};
}

export class Tasks {
  cache=new Map();
  recent=new Map();
  historyCursors=new Map();
  rememberCursor(id,cursor){if(!cursor)return;let q=this.historyCursors.get(id)||new Set();q.add(cursor);if(q.size>128)q.delete(q.values().next().value);this.historyCursors.set(id,q);if(this.historyCursors.size>24)this.historyCursors.delete(this.historyCursors.keys().next().value);}
  files=new Files();
  async file(args){
    try{
      const result=await this.files.chunk(args,async rec=>(await this.list()).some(t=>t.id===rec.id&&t.cwd&&isAbsolute(t.cwd)&&resolve(t.cwd)===rec.root));
      if(result)return result;
    }catch{}
    throw new Fault('文件已变化或不在同步范围内，请刷新任务',404);
  }
  invalidate(){this.files.clear();this.cache.clear();this.recent.clear();this.historyCursors.clear()}
  sent=new Map();
  busy=new Set();
  constructor(rpc,{allLocal=false,activity=()=>null,chatRoot=join(os.homedir(),'Documents','ChatGPT','随行对话')}={}){
    this.suggestions=new Suggestions();
    this.attach(rpc);this.allLocal=allLocal===true;this.activity=activity;
    this.resolveProject=projectIndex([]);
    this.chatRoot=chatRoot;
  }
  attach(rpc){
    if(this.rpc)this.rpc.onPrediction=null;
    this.rpc=rpc;this.catalog=null;this.usage=null;
    if(rpc.writers)rpc.busy=id=>this.busy.has(id)||this.dispatcher?.locked.has(id);
    rpc.onPrediction=event=>this.suggestions.event(event);
    rpc.onApprovalNeeded=id=>this.dispatcher?.approval(id);
    this.invalidate();
  }
  async suggestionChoices(){
    const snap=await this.snapshot({force:true});
    return snap.tasks.filter(t=>t.status==='done').map(t=>({...t,revision:this.cache.get(t.id)?.turn?.id})).filter(t=>t.revision);
  }
  async shareSuggestion(id,revision,text,paired){
    const t=(await this.list()).find(t=>t.id===id);
    if(!t)throw new Fault('不在同步范围内',404);
    const d=await this.detail(t);
    if(!cleanSuggestion(text)||!paired()||!revision||d.revision!==revision||d.status!=='done'||d.queue.length||!d.actions.length)throw new Fault('请重新选择已完成的任务',409);
    this.suggestions.record(id,revision,text,'desktop');
  }
  async list(){
    const rows=await pages(this.rpc,'thread/list',{sortKey:'created_at',sortDirection:'desc',archived:false,currentAccountOnly:!this.allLocal,useStateDbOnly:true});
    return rows.filter(t=>!t.parentThreadId&&!t.attachedToThreadId&&!t.ephemeral&&!t.archived)
      .sort((a,b)=>b.updatedAt-a.updatedAt||a.id.localeCompare(b.id));
  }
  async turn(id){
    const r=await this.rpc.call('thread/turns/list',{threadId:id,itemsView:'notLoaded',limit:1,sortDirection:'desc'});
    return r.data[0];
  }
  async card(t,desktopTurn,force){
    const old=this.cache.get(t.id);
    let turn,summary,stage;
    if(!force && old && old.updated===t.updatedAt && old.desktopTurn===desktopTurn && old.runtime===t.status.type && old.until>Date.now()){
      ({turn,summary,stage}=old);
    }else{
      const response=await this.rpc.call('thread/turns/list',{threadId:t.id,itemsView:'summary',deferImages:true,limit:1,sortDirection:'desc'},3500).catch(()=>null);
      const record=response?.data[0];
      if(record)turn={id:record.id,status:record.status,completedAt:record.completedAt};
      const message=record?.items?.findLast(i=>i.type==='agentMessage'&&!i.moderation?.moderated);
      summary=message?.text;
      stage=summary?(message.phase==='final_answer'||turn.status==='completed'?'answer':'agent'):'user';
      if(turn && (!summary||turn.status!=='completed') && (desktopTurn||t.status.type==='active'||Date.now()/1000-t.updatedAt<600)){
        const events=await this.rpc.call('thread/items/list',{threadId:t.id,turnId:turn.id,limit:24,sortDirection:'desc',deferImages:true,deferOutput:{commandExecution:true,mcpToolCall:true}},3500).catch(()=>null);
        const timeline=visible(events?.data||[],t.cwd,turn).timeline.filter(i=>!i.older);
        const recent=timeline.find(i=>['agent','answer','plan'].includes(i.type)&&i.text?.trim());
        if(recent){summary=recent.text;stage=recent.type}
      }
      summary=cut(summary,220);
      const stable=turn?.status==='completed'&&t.status.type!=='active'&&!desktopTurn;
      this.cache.set(t.id,{turn,summary,stage,desktopTurn,runtime:t.status.type,updated:t.updatedAt,until:Date.now()+(stable?60000:3500)});
    }
    const status=classify(t,turn,Date.now()/1000,desktopTurn);
    return {id:t.id,title:cut(oneLine(t.name||t.preview)||'未命名任务',72),...this.resolveProject(t),updated:t.updatedAt,status,stage,
      summary:cut(oneLine(summary||t.preview),145).replace('\n…（预览已截断）','…')};
  }
  async detail(t,desktopTurn=this.activity([t])?.get(t.id)){
    const threadId=t.id;
    const [turn,history,queue]=await Promise.all([
      this.turn(threadId),
      this.rpc.call('thread/items/list',{threadId,limit:60,sortDirection:'desc',deferImages:true,deferOutput:{commandExecution:true,mcpToolCall:true}},4500).catch(async()=>{
        const r=await this.rpc.call('thread/turns/list',{threadId,limit:1,itemsView:'full',deferImages:true},4500);
        return {data:(r.data[0]?.items||[]).slice(-60).reverse().map(item=>({item,turnId:r.data[0].id}))};
      }),
      this.rpc.call('thread/queue/list',{threadId,limit:12}).catch(()=>null)
    ]);
    const data=visible(history.data,t.cwd,turn);
    const status=classify(t,turn,Date.now()/1000,desktopTurn);
    const actions=[];
    if(queue) actions.push('queue');
    if(t.status.type==='active' && status==='running' && turn?.status==='inProgress' && t.canAcceptDirectInput!==false) actions.push('steer');
    if((t.status.type==='idle'||t.status.type==='notLoaded') && ['done','failed','stopped'].includes(status) &&
       queue && !queue.data.length && t.canAcceptDirectInput!==false) actions.push('continue');
    const detached=t.status.type==='notLoaded';
    // A queue item has no model field. Only the process holding this thread
    // can adjust its settings, and never change settings under existing items.
    const queueModel=!detached&&t.status.type==='active'&&status==='running'&&turn?.status==='inProgress'&&
      actions.includes('queue')&&queue.data.length===0&&t.canAcceptDirectInput!==false;
    const branchModel=detached&&!!turn?.id&&actions.includes('queue')&&['running','recent','done','stopped','failed'].includes(status);
    return {...data,status,actions,queueModel,branchModel,model:t.model||'',effort:t.reasoningEffort||'',revision:turn?.id||'',updated:t.updatedAt,
      queue:(queue?.data||[]).map(q=>cut(inputText(q.input),600)),queueState:this.dispatcher?.describe(t.id,queue?.data||[])||null,detached};
  }
  history(id){
    return this.rpc.call('thread/turns/list',{threadId:id,limit:16,sortDirection:'desc',itemsView:'summary',deferImages:true},4500);
  }
  async chatMessages(t,force){
    const prior=this.recent.get(t.id);
    if(!force&&t.status.type!=='active'&&prior?.updated===t.updatedAt&&prior.until>Date.now())return prior;
    const turns=(await this.history(t.id)).data;
    let rows=messages(turns),nextCursor=null,transcriptSupported=false;
    try{
      const h=await this.rpc.call('thread/items/list',{threadId:t.id,limit:100,sortDirection:'desc',deferImages:true,deferOutput:{commandExecution:true,mcpToolCall:true}},6000);
      if(h.data?.length){rows=transcript(h.data);nextCursor=h.nextCursor||null;this.rememberCursor(t.id,nextCursor);transcriptSupported=true;}
    }catch{}
    const row={updated:t.updatedAt,turn:turns[0]?.id||'',rows,nextCursor,transcriptSupported,until:Date.now()+30000};
    if(turns[0]?.status==='completed'&&t.status.type!=='active'){
      this.recent.set(t.id,row);
      if(this.recent.size>24)this.recent.delete(this.recent.keys().next().value);
    }else this.recent.delete(t.id);
    return row;
  }
  async historyPage({id,cursor}){
    if(typeof cursor!=='string'||!cursor||cursor.length>4096||!this.historyCursors.get(id)?.has(cursor))throw new Fault('历史游标无效');
    const t=(await this.list()).find(t=>t.id===id);if(!t)throw new Fault('对话已不在同步范围内',404);
    const h=await this.rpc.call('thread/items/list',{threadId:id,cursor,limit:100,sortDirection:'desc',deferImages:true,deferOutput:{commandExecution:true,mcpToolCall:true}},6000);
    this.rememberCursor(id,h.nextCursor);
    const d={results:[],messages:transcript(h.data||[])};await this.files.decorate(t,d);
    return {...d,nextCursor:h.nextCursor||null};
  }
  async photo({id,key}){
    if(!(await this.list()).some(t=>t.id===id))throw new Fault('该对话已不在同步范围内',404);
    const turns=await this.history(id);
    for(const turn of turns.data){
      for(const item of turn.items||[]){
        if(item.type!=='userMessage')continue;
        const ref=refsOf(item).find(r=>refKey(r)===key&&r.turnId===turn.id&&r.itemId===item.id);
        if(!ref)continue;
        const {turnId,itemId,index,sourceKey}=ref;
        const result=await this.rpc.call('thread/images/read',{threadId:id,turnId,itemId,index,sourceKey});
        if(typeof result.url!=='string'||result.url.length>3000000||!/^data:image\/(?:jpeg|png|webp);base64,/.test(result.url))
          throw new Fault('这张图片需要在电脑端查看');
        return {url:result.url};
      }
    }
    throw new Fault('原图已不可用',404);
  }
  // Discover choices per provider. Catalog outages should never stop task sync.
  async models(provider='',fresh=false){
    const prev=this.catalog;
    if(!fresh&&prev?.provider===provider&&prev.until>Date.now())return prev.rows;
    const rpc=this.rpc;
    let rows=[];
    try{
      const list=await pages(rpc,'model/list',{includeHidden:false,...(provider?{modelProvider:provider}:{})},4500);
      rows=list.filter(m=>!m.hidden&&typeof m.model==='string'&&m.model&&m.model.length<=180).map(m=>{
        const efforts=[...new Set((m.supportedReasoningEfforts||[]).map(e=>e.reasoningEffort).filter(v=>typeof v==='string'&&v&&v.length<=50))];
        return {id:m.model,name:cut(m.displayName||m.model,120),preferred:!!m.isDefault,
          images:!m.inputModalities?.length||m.inputModalities.includes('image'),efforts,
          standard:efforts.includes(m.defaultReasoningEffort)?m.defaultReasoningEffort:''};
      });
    }catch{}
    if(rpc===this.rpc)this.catalog={rows,provider,until:Date.now()+(rows.length?90000:15000)};
    return rows;
  }
  async options(choice,provider,input){
    if(!choice.model)return {};
    const list=await this.models(provider,true);
    if(!list.length)throw new Fault('暂时无法确认可选模型，请刷新后重试',409);
    const model=list.find(m=>m.id===choice.model);
    if(!model)throw new Fault('所选模型已不可用，请刷新后重新选择',409);
    if(choice.effort&&!model.efforts.includes(choice.effort))throw new Fault('模型不支持此思考强度，请重新选择',409);
    if(!model.images&&input.some(i=>i.type==='image'))throw new Fault('所选模型不支持图片，请切换模型',409);
    return {model:model.id,...(choice.effort?{effort:choice.effort}:{})};
  }
  accountUsage(force){
    if(this.usage && (this.usage.pending || !force && this.usage.until>Date.now()))return this.usage.promise;
    const entry={pending:true,until:0};
    this.usage=entry;
    entry.promise=Promise.resolve().then(()=>this.rpc.call('account/rateLimits/read',undefined,4500)).then(response=>{
      const buckets=Object.values(response?.rateLimitsByLimitId||{}).filter(Boolean);
      if(!buckets.length&&response?.rateLimits)buckets.push(response.rateLimits);
      const limits=buckets.slice(0,16).map(bucket=>{
        const windows=[bucket.primary,bucket.secondary].filter(w=>Number.isFinite(w?.usedPercent)).map(w=>({
          remaining:Math.max(0,Math.min(100,100-w.usedPercent)),
          minutes:Number.isFinite(w.windowDurationMins)&&w.windowDurationMins>0?w.windowDurationMins:null,
          resetsAt:Number.isFinite(w.resetsAt)&&w.resetsAt>0?w.resetsAt:null
        }));
        return {name:cut(bucket.limitName||bucket.limitId||'Codex',80),plan:cut(bucket.planType||'',32),windows};
      }).filter(limit=>limit.windows.length);
      return limits.length?{updated:Math.floor(Date.now()/1000),limits}:null;
    }).catch(()=>null).then(result=>{
      entry.pending=false;
      entry.until=Date.now()+(result?45000:15000);
      return result;
    });
    return entry.promise;
  }
  async snapshot({id,version,force=false,chat=false,withModels=false,withUsage=false}={}){
    const usage=withUsage===true?this.accountUsage(force===true):null;
    let [threads,projects]=await Promise.all([this.list(),pages(this.rpc,'project/list',{},3000).catch(()=>null)]);
    if(!threads.length && this.cache.size){
      // A just-restarted index can briefly be empty. Confirm before clearing the phone.
      await new Promise(resolve=>setTimeout(resolve,250));
      threads=await this.list();
    }
    if(projects)this.resolveProject=projectIndex(projects);
    const activity=this.activity(threads.filter(t=>t.status.type==='notLoaded'));
    const cards=[];
    for(let i=0;i<threads.length;i+=6){
      cards.push(...await Promise.all(threads.slice(i,i+6).map(async t=>{
        try{return await this.card(t,activity?.get(t.id),force===true)}
        catch{return {id:t.id,title:cut(t.name||t.preview||'未命名任务',72),...this.resolveProject(t),updated:t.updatedAt,status:'unknown',summary:'暂时无法读取进度'}}
      })));
      if(this.rpc.closed)throw new Error('Codex 连接已关闭');
    }
    const keep=new Set(threads.map(t=>t.id));
    for(const key of this.cache.keys()) if(!keep.has(key))this.cache.delete(key);
    for(const key of this.recent.keys())if(!keep.has(key))this.recent.delete(key);
    let detail=null;
    const target=threads.find(t=>t.id===id);
    if(target){
      const [fresh,latest]=await Promise.all([
        this.detail(target,activity?.get(id)??null).catch(()=>null),
        chat===true?this.chatMessages(target,force).catch(()=>null):null
      ]);
      detail=fresh;
      if(detail&&latest){
        // A new turn may begin between two independent reads.
        if(latest.turn===detail.revision){detail.messages=latest.rows;detail.historyCursor=latest.nextCursor;detail.transcriptSupported=latest.transcriptSupported;}
        else{
          this.recent.delete(id);
          const retry=await this.chatMessages(target,true).catch(()=>null);
          if(retry?.turn===detail.revision){detail.messages=retry.rows;detail.historyCursor=retry.nextCursor;detail.transcriptSupported=retry.transcriptSupported;}
        }
      }
      if(detail&&chat===true&&!detail.messages)detail.historyUnavailable=true;
    }
    if(detail){
      if(detail.messages)detail.messages=detail.messages.map(({files,...m})=>m);
      await this.files.decorate(target,detail);
      detail.suggestion=this.suggestions.view(id,detail);
      const card=cards.find(t=>t.id===id);
      card.status=detail.status;
      const latest=detail.timeline.find(i=>!i.older&&['agent','answer','plan'].includes(i.type)&&i.text?.trim());
      if(latest){card.stage=latest.type;card.summary=cut(oneLine(latest.text),145).replace('\n…（预览已截断）','…')}
    }
    const result={host:os.hostname(),shared:this.rpc.proxy,allLocal:this.allLocal,projectsUnavailable:!projects,
      projects:(projects||[]).filter(p=>p.roots?.[0]?.path).map(p=>({id:p.id,name:p.name})),
      activityUnavailable:!activity&&!this.rpc.proxy,tasks:cards,detail,detailError:!!target&&!detail};
    if(withModels===true){
      result.models=await this.models(target?.modelProvider,force===true);

    }
    if(withUsage===true)result.usage=await usage;
    const next=digest(JSON.stringify([id,result]));
    return version===next?{unchanged:true}:{...result,version:next};
  }
  async send({id,mode,text,nonce,revision,images,projectId='',model='',effort=''}){
    if(typeof nonce!=='string'||!/^[\da-f-]{36}$/i.test(nonce)||typeof projectId!=='string'||(mode==='new'?(id||revision):!id))throw new Fault('消息编号或目标无效');
    const input=messageInput(text,images);
    if(typeof model!=='string'||typeof effort!=='string'||(!model&&effort)||model.length>180||effort.length>50)throw new Fault('请重新选择模型和思考强度');
    if(model&&!['new','continue','queue','branch'].includes(mode))throw new Fault('即时指引沿用正在执行的模型',409);
    if(mode==='branch'&&!model)throw new Fault('请先为分支选择模型',409);
    const choice={model,effort};
    const sig=digest(JSON.stringify([id,mode,input,revision,projectId,choice]));
    const old=this.sent.get(nonce);
    if(old) {
      if(old.sig!==sig) throw new Fault('指引编号冲突',409);
      return old.promise;
    }
    if(this.busy.has(id))throw new Fault('上一条指引正在提交',409);
    this.busy.add(id);
    const promise=(mode==='new'?this.create(projectId,input,nonce,choice):this.submit(id,mode,input,nonce,revision,choice)).finally(()=>this.busy.delete(id));
    this.sent.set(nonce,{sig,promise});
    if(this.sent.size>512)this.sent.delete(this.sent.keys().next().value);
    return promise;
  }
  async create(projectId,input,nonce,choice){
    const options=await this.options(choice,undefined,input);
    let cwd;
    if(projectId){
      const project=(await pages(this.rpc,'project/list')).find(p=>p.id===projectId);
      cwd=project?.roots?.[0]?.path;
      if(!cwd||!isAbsolute(cwd)||!(await stat(cwd).catch(()=>null))?.isDirectory())throw new Fault('项目已变更或目录不可用，请重新选择',409);
    }else{
      cwd=join(this.chatRoot,randomUUID());
      await mkdir(cwd,{recursive:true});
    }
    let threadId;
    try{
      const {thread}=await this.rpc.call('thread/start',{cwd,...(options.model?{model:options.model,allowProviderModelFallback:false}:{}),ephemeral:false,approvalPolicy:'on-request',sandbox:'workspace-write',...(projectId?{projectId}:{})});
      threadId=thread.id;
      const {turn}=await this.rpc.call('turn/start',{threadId,input,clientUserMessageId:nonce,...options});
      if(!turn?.id||turn.status==='failed')throw new Error();
      const title=cut(oneLine(input.find(i=>i.type==='text')?.text)||'图片对话',60).split('\n')[0];
      await this.rpc.call('thread/name/set',{threadId,name:title},1800).catch(()=>{});
      return {id:threadId,message:'已在电脑上开始对话'};
    }catch{throw new Fault(threadId?'未确认首条消息，请先在任务列表检查，避免重复创建':'未能新建对话，请检查电脑端连接和项目',502)}
  }
  async enqueue(params){
    if(this.dispatcher&&!this.dispatcher.prepare(params.threadId,params.clientUserMessageId,digest(JSON.stringify(params)))){
      const old=this.dispatcher.records.get(params.clientUserMessageId);
      if(!old?.qid)throw new Fault('原提交结果待核对，未重复入队。请先检查历史和队列',409);
      return {queuedSubmission:{id:old.qid},duplicate:true};
    }
    const result=await this.rpc.call('thread/queue/add',params);
    this.dispatcher?.accepted(params.clientUserMessageId,result.queuedSubmission?.id);
    return result;
  }
  async runQueue({id,revision}){
    const t=(await this.list()).find(t=>t.id===id);
    if(!t||!this.dispatcher)throw new Fault('队列调度不可用，请更新电脑端',409);
    const d=await this.detail(t);if(d.revision!==revision)throw new Fault('任务状态已变，请刷新',409);
    try{const count=await this.dispatcher.adopt(id);return {message:count?'已启用原队列调度；启动状态会在对话中更新':'队列已变化，请刷新历史'};}
    catch{throw new Fault('未能确认队列，请刷新后检查，勿重复发送',409)}
  }
  async submit(id,mode,input,nonce,revision,choice){
    const t=(await this.list()).find(t=>t.id===id);
    if(!t)throw new Fault('该任务已不在同步范围内',404);
    const d=await this.detail(t);
    if((mode==='branch'?!d.branchModel:!d.actions.includes(mode))||revision!==d.revision) throw new Fault('任务状态已变，请刷新后重新选择发送方式',409);
    if(mode==='queue'&&choice.model&&!d.queueModel)throw new Fault('此任务无法为排队消息切换模型，指引未发送',409);
    const options=await this.options(choice,t.modelProvider,input);
    const params={threadId:id,clientUserMessageId:nonce,input,...options};
    try {
      if(mode==='branch'){
        // The user explicitly confirmed a separate conversation. Never
        // resume the original writer, copy a live turn or bypass its lock.
        const latest=await this.turn(id);
        if(latest?.id!==revision)throw new Fault('原任务已变化，请刷新确认',409);
        const through=d.status==='done'?{lastTurnId:revision}:{beforeTurnId:revision};
        let forkId;
        try{
          const fork=await this.rpc.call('thread/fork',{threadId:id,...through,model:options.model,
            sandbox:'workspace-write',approvalPolicy:'on-request',ephemeral:false});
          forkId=fork.thread?.id;
          if(!forkId||forkId===id||fork.thread.status?.type!=='idle')throw new Error();
          const {turn}=await this.rpc.call('turn/start',{...params,threadId:forkId});
          if(!turn?.id||turn.status==='failed')throw new Error();
          const title=cut(oneLine(t.name||t.preview)||'对话',52).split('\n')[0]+' · 分支';
          await this.rpc.call('thread/name/set',{threadId:forkId,name:title},1800).catch(()=>{});
          return {id:forkId,title,message:'已在新分支启动，原任务保持不变'};
        }catch{
          throw new Fault(forkId?'分支已创建，请先在任务列表核对执行情况':'未确认分支创建结果，请先核对任务列表',502);
        }
      }
      if(mode==='steer'){
        await this.rpc.call('turn/steer',{...params,expectedTurnId:revision});
        return {message:'Codex 已接收即时指引'};
      }
      if(mode==='queue'){
        if(options.model){
          const [latest,q]=await Promise.all([this.turn(id),this.rpc.call('thread/queue/list',{threadId:id,limit:1})]);
          if(latest?.id!==revision||latest.status!=='inProgress'||q.data.length)
            throw new Fault('执行状态或队列已变，请重新核对模型',409);
          try{await this.rpc.call('thread/settings/update',{threadId:id,...options})}
          catch{throw new Fault('电脑无法确认更换模型，未提交指引，请刷新后核对设置',409)}
          try{
            await this.enqueue({threadId:id,input,clientUserMessageId:nonce});
          }catch{throw new Fault('已更新后续模型，未确认指引入队，请核对队列后再试',502)}
          return {message:'已为后续轮次切换模型并排队，本轮保持不变'};
        }
        const queued=await this.enqueue(params);
        if(queued.duplicate)return {message:'这条消息已有提交记录，未重复入队；请查看当前执行状态'};
        return {message:this.dispatcher?'已排队，将在任务空闲且可接管时启动':'已写入 Codex 队列，尚未确认执行'};
      }
      if(d.detached) {
        // Only an explicit Continue can resume. Never bypass the thread writer lock.
        try{
          await this.rpc.call('thread/resume',{threadId:id,excludeTurns:true,...(!this.rpc.proxy?{sandbox:'workspace-write',approvalPolicy:'on-request'}:{})});
        }catch(e){
          const blocked=/already has an active writer/i.test(e.message);
          throw Object.assign(new Fault('暂时无法接续。任务可能仍由桌面占用，可改用排队。',409),{blocked});
        }
      }
      const [fresh,turn]=await Promise.all([this.rpc.call('thread/read',{threadId:id}),this.turn(id)]);
      if(fresh.thread.status.type!=='idle'||turn?.id!==revision)throw new Fault('任务已变化，请刷新确认',409);
      const started=await this.rpc.call('turn/start',params);
      if(started?.turn?.status==='failed')throw new Fault('本轮启动失败，请检查电脑上的任务和模型设置',502);
      return {message:'已在原任务启动新一轮'};
    }catch(e){
      if(e instanceof Fault) throw e;
      throw new Fault('未确认提交结果，请查看任务和队列后再决定是否重发',502);
    }finally{
      this.cache.delete(id);
      this.recent.delete(id);
      if(mode!=='branch')this.suggestions.forget(id,revision);
    }
  }
}
