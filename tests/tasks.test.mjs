import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {Tasks,visible,classify} from '../bridge/tasks.mjs';
import {tailAddress,desktopScope} from '../bridge/server.mjs';
import {projectIndex,activityReader} from '../bridge/desktop.mjs';
import {createHash} from 'node:crypto';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {tmpdir} from 'node:os';
test('only IPv4 overlay addresses are accepted',()=>{
 for(const ip of ['100.64.0.1','100.127.255.255'])assert.equal(tailAddress(ip),true);
 for(const ip of ['100.0.0.1','100.128.0.1','127.0.0.1','192.168.1.1','100.100.1.256','100.64.1.3:12','example.com'])assert.equal(tailAddress(ip),false);
});
test('separate public plans, execution events, and results from past turns',()=>{
 const records=visible([
  {turnId:'new',item:{type:'commandExecution',command:'pytest --token hidden',durationMs:1200,status:'completed'}},
  {turnId:'new',item:{type:'plan',text:'public plan'}},
  {turnId:'old',item:{type:'agentMessage',phase:'final_answer',text:'earlier answer'}}
 ],'project',{id:'new',status:'inProgress'});
 assert.deepEqual(records.timeline.map(e=>e.type),['tool','plan','answer']);
 assert.equal(records.timeline[0].text,'测试成功 · 1.2 秒');
 assert.equal(records.results[0].older,true);
 assert.ok(!JSON.stringify(records).includes('hidden'));
});
const now=Math.floor(Date.now()/1000);
const t={id:'one',cwd:'D:\\dev',status:{type:'notLoaded'},updatedAt:now};
const turn={status:'interrupted',id:'turn',completedAt:null};
test('separate process status is not a false terminal result',()=>{
 assert.equal(classify(t,turn),'recent');
 assert.equal(classify(t,turn,now+900),'unknown');
 assert.equal(classify(t,{...turn,completedAt:now}),'stopped');
 assert.equal(classify({...t,status:{type:'active',activeFlags:['waitingOnApproval']}},turn),'approval');
});
test('only visible events and bounded patches',()=>{
 const events=visible([
   {item:{type:'reasoning',summary:['secret']}},
   {item:{type:'commandExecution',command:'secret',aggregatedOutput:'secret',status:'completed'}},
   {item:{type:'agentMessage',text:'secret',moderation:{moderated:true}}},
   {item:{type:'agentMessage',text:'hello',phase:'final_answer'}},
   {item:{type:'fileChange',changes:[{path:'D:\\dev\\src\\a.ts',diff:'+'.repeat(25000)}],status:'completed'}}
 ],t.cwd);
 assert.equal(events.results.length,2);
 assert.equal(events.results[1].title,'src\\a.ts');
 assert.ok(events.results[1].text.length<18100);
 assert.ok(!JSON.stringify(events).includes('secret'));
});
function fixture(thread,last,queue=[]){
 const writes=[];
 const backend={proxy:true,async call(method,params){
   switch(method){
    case 'thread/list':return {data:[thread]};
    case 'project/list':return {data:[]};
    case 'thread/read':return {thread};
    case 'thread/turns/list':return {data:[last]};
    case 'thread/items/list':return {data:[]};
    case 'thread/queue/list':return {data:queue};
    default:writes.push({method,params});return {};
   }
 }};
 return {tasks:new Tasks(backend),writes};
}
const msg=mode=>({id:t.id,mode,revision:turn.id,nonce:randomUUID(),text:'请补充测试'});
test('no steer or resume on a detached unfinished turn',async()=>{
 const {tasks,writes}=fixture(t,turn);
 await assert.rejects(tasks.send(msg('steer')),/状态已变/);
 await assert.rejects(tasks.send(msg('continue')),/状态已变/);
 await assert.rejects(tasks.send({...msg('queue'),id:'other'}),/同步范围/);
 assert.deepEqual(writes,[]);
});
test('queue idempotency',async()=>{
 const {tasks,writes}=fixture(t,turn);
 const m=msg('queue');
 await Promise.all([tasks.send(m),tasks.send(m)]);
 await assert.rejects(tasks.send({...m,text:'different'}),/冲突/);
 assert.equal(writes.length,1);assert.equal(writes[0].method,'thread/queue/add');
});
test('steer requires the expected live turn',async()=>{
 const {tasks,writes}=fixture({...t,status:{type:'active'}},{...turn,status:'inProgress'});
 await assert.rejects(tasks.send({...msg('steer'),revision:'old'}),/状态已变/);
 await tasks.send(msg('steer'));
 assert.equal(writes[0].method,'turn/steer');assert.equal(writes[0].params.expectedTurnId,turn.id);
});
test('continue explicit idle only',async()=>{
 const {tasks,writes}=fixture({...t,status:{type:'idle'}},{...turn,status:'completed'});
 await tasks.send(msg('continue'));
 assert.equal(writes[0].method,'turn/start');
 assert.equal('model' in writes[0].params,false);
 assert.equal('effort' in writes[0].params,false);
});
test('a model choice is validated per provider, effort, mode, modality and nonce',async()=>{
 const {tasks,writes}=fixture({...t,model:'legacy',modelProvider:'test',reasoningEffort:'medium',status:{type:'idle'}},{...turn,status:'completed'});
 const old=tasks.rpc.call;
 let available=true;
 tasks.rpc.call=async(method,params)=>{
   if(method!=='model/list')return old(method,params);
   assert.equal(params.modelProvider,'test');
   if(!available)throw Error('down');
   return {data:[{id:'hidden',model:'hidden',hidden:true},{id:'visible',model:'unit',displayName:'Unit',inputModalities:['text'],supportedReasoningEfforts:[{reasoningEffort:'high'}],defaultReasoningEffort:'high'}]};
 };
 const snap=await tasks.snapshot({id:t.id,withModels:true});
 assert.equal(snap.detail.model,'legacy');assert.equal(snap.detail.effort,'medium');
 assert.deepEqual(snap.models.map(m=>m.id),['unit']);
 assert.deepEqual(snap.models[0].efforts,['high']);
 const request={...msg('continue'),model:'unit',effort:'high'};
 for(const bad of [{model:'hidden'},{mode:'queue'},{mode:'steer'},{effort:'low'},{model:''},{model:{}}]){
   await assert.rejects(tasks.send({...request,...bad,nonce:randomUUID()}));
 }
 await assert.rejects(tasks.options(request,'test',[{type:'image'}]),/图片/);
 assert.deepEqual(writes,[]);
 await tasks.send(request);await tasks.send(request);
 assert.equal(writes.length,1);
 assert.equal(writes[0].method,'turn/start');
 assert.equal(writes[0].params.model,'unit');assert.equal(writes[0].params.effort,'high');
 await assert.rejects(tasks.send({...request,effort:'low'}),/冲突/);
 available=false;
 await assert.rejects(tasks.send({...request,nonce:randomUUID()}),/暂时无法确认/);
 assert.equal((await tasks.snapshot({id:t.id,withModels:true,force:true})).tasks.length,1);
 assert.equal(writes.length,1);
});
test('unchanged sync suppresses full data until the selected task changes',async()=>{
 const {tasks}=fixture(t,turn);
 const {version}=await tasks.snapshot({id:''});
 assert.deepEqual(await tasks.snapshot({id:'',version}),{unchanged:true});
 assert.ok((await tasks.snapshot({id:t.id,version})).detail);
});
test('active hint must match current unfinished detached turn, fresh and not final',()=>{
  assert.equal(classify(t,turn,now,turn.id),'running');
  assert.equal(classify(t,turn,now+3601,turn.id),'unknown');
  assert.equal(classify(t,turn,now,'previous'),'recent');
  assert.equal(classify(t,{...turn,status:'completed'},now,turn.id),'done');
  assert.equal(classify(t,{...turn,completedAt:now},now,turn.id),'stopped');
  assert.equal(classify({...t,status:{type:'active',activeFlags:['waitingOnUserInput']}},turn,now,turn.id),'input');
  assert.equal(activityReader(resolve(tmpdir(),randomUUID()))([t]),null);
});
test('scope is bound to one pairing only',()=>{
 const dir=mkdtempSync(resolve(tmpdir(),'orbit-scope-')),file=resolve(dir,'device.sha256');
 writeFileSync(file,'a'.repeat(64));assert.equal(desktopScope(dir),false);
 writeFileSync(resolve(dir,'desktop.scope'),createHash('sha256').update('a'.repeat(64)).digest('hex'));
 assert.equal(desktopScope(dir),true);
 writeFileSync(file,'b'.repeat(64));assert.equal(desktopScope(dir),false);
 writeFileSync(file,'');assert.equal(desktopScope(dir),false);
});
test('assignment by project, multiple directories, longest normalized root, and no prefix collisions',()=>{
 const project=projectIndex([
   {id:'first',name:'设计',roots:[{path:'D:\\repo'},{path:'C:\\more\\design'}]},
   {id:'second',name:'设计',roots:[{path:'D:\\repo\\project\\'}],metadata:{'codex.localProjectId':'desktop'}},
   {id:'third',name:'演示',roots:[{path:'/Users/A/x'}]}
 ]);
 assert.equal(project({cwd:'\\\\?\\d:\\REPO\\PROJECT\\ui'}).projectId,'second');
 assert.equal(project({cwd:'c:/more/design/other'}).projectId,'first');
 assert.equal(project({cwd:'D:\\repo2'}).projectId,'');
 assert.equal(project({cwd:'D:\\repo\\project',projectId:'first'}).projectId,'first');
 assert.equal(project({cwd:'C:\\new',projectId:'desktop'}).projectId,'second');
 assert.equal(project({cwd:'/Users/A/x/apps'}).projectId,'third');
 assert.equal(project({cwd:'/users/A/x/apps'}).projectId,'');
});
test('full list across overlapping pages, account coverage, duplicate updates and hidden tasks',async()=>{
 const pages=Array.from({length:208},(_,i)=>({...t,id:String(i)}));
 const options=[];
 const tasks=new Tasks({async call(method,p){
   assert.equal(method,'thread/list');options.push(p);
   const offset=Number(p.cursor||0);
   const data=pages.slice(offset,offset+p.limit);
   if(!offset)data.push({...t,ephemeral:true},{...t,id:'2a',parentThreadId:'p'},{...t,id:'3a',attachedToThreadId:'p'},{...t,id:'4a',archived:true});
   else data.push({...pages[offset-1],updatedAt:now+20});
   return {data,nextCursor:offset+p.limit<pages.length?String(offset+p.limit):null};
 }},{allLocal:true});
 const list=await tasks.list();
 assert.equal(list.length,208);
 assert.equal(list[0].updatedAt,now+20);
 assert.equal(options.length,3);
 assert.ok(options.every(p=>p.currentAccountOnly===false&&!p.archived&&p.sortKey==='created_at'));
});
test('incomplete snapshot rejected on repeated cursor and unavailable later page',async()=>{
 let fail=false;
 const {rpc}=new Tasks({async call(method,p){
   if(method==='project/list')return {data:[]};
   assert.equal(p.currentAccountOnly,true);
   if(fail&&p.cursor)throw Error('offline');
   return {data:[t],nextCursor:'stuck'};
 }});
 const tasks=new Tasks(rpc);
 await assert.rejects(tasks.snapshot({allLocal:true}),/分页/);
 fail=true;await assert.rejects(tasks.snapshot(),/offline/);
});
test('one unreadable thread or project outage leaves the rest usable, then recovers',async()=>{
 let down=false,archived=false,phase='interrupted';
 const tasks=new Tasks({proxy:false,async call(method,p){
  if(method==='thread/list')return {data:[{...t,id:'broken'},...archived?[]:[t]]};
  if(method==='project/list'){
   if(down)throw Error();
   return {data:[{id:'p',name:'项目',roots:[{path:t.cwd}]}]};
  }
  if(p.threadId==='broken')throw Error();
  if(method==='thread/turns/list')return {data:[{...turn,status:phase}]};
  return {data:[]};
 }},{activity:()=>new Map([[t.id,turn.id]])});
 const live=await tasks.snapshot({id:t.id});
 assert.equal(live.detail.status,'running');assert.deepEqual(live.detail.actions,['queue']);
 down=true;
 const r=await tasks.snapshot({id:'broken'});
 assert.equal(r.tasks.length,2);assert.equal(r.detail,null);assert.equal(r.detailError,true);
 assert.equal(r.projectsUnavailable,true);assert.equal(r.tasks[0].project,'项目');
 assert.equal(r.tasks.find(row=>row.id===t.id).status,'running');
 phase='completed';down=false;
 const done=await tasks.snapshot({force:true});
 assert.equal(done.tasks.find(row=>row.id===t.id).status,'done');
 archived=true;
 assert.equal((await tasks.snapshot({id:t.id})).tasks.length,1);
 await assert.rejects(tasks.send(msg('queue')),/同步范围/);
});
test('confirm a transient empty list and show true archive on the next read',async()=>{
 let read=0;
 const tasks=new Tasks({async call(method){
   if(method==='thread/list')return {data:[1,3].includes(++read)?[t]:[]};
   return {data:[]};
 }});
 assert.equal((await tasks.snapshot()).tasks.length,1);
 assert.equal((await tasks.snapshot()).tasks.length,1);
 assert.equal((await tasks.snapshot()).tasks.length,0);
 assert.equal(read,5);
});

test('predictions change only the matching completed turn detail and never launch work',async()=>{
 const done={...turn,status:'completed',completedAt:now};
 const {tasks,writes}=fixture(t,done);
 const id=t.id;
 const base=await tasks.snapshot({id});
 const emit=(text,sourceTurnId=done.id,threadId=id)=>tasks.rpc.onPrediction({threadId,sourceTurnId,result:{type:'completed',text}});
 emit('other','other');emit('unknown',done.id,'different');
 assert.deepEqual(await tasks.snapshot({id,version:base.version}),{unchanged:true});
 emit('请看一下验收清单。');
 const snap=await tasks.snapshot({id,version:base.version});
 assert.deepEqual(snap.detail.suggestion,{source:'codex',text:'请看一下验收清单。',revision:done.id});
 assert.ok(!JSON.stringify((await tasks.snapshot()).tasks).includes('验收清单'));
 emit(null);
 assert.equal((await tasks.snapshot({id})).detail.suggestion,undefined);
 await tasks.shareSuggestion(id,done.id,'<input>\n手动带入',()=>true);
 emit('delayed');
 assert.deepEqual((await tasks.snapshot({id})).detail.suggestion,{source:'desktop',text:'<input>\n手动带入',revision:done.id});
 assert.equal((await tasks.suggestionChoices())[0].revision,done.id);
 done.id='next';
 assert.equal((await tasks.snapshot({id})).detail.suggestion,undefined);
 await assert.rejects(tasks.shareSuggestion(id,turn.id,'stale',()=>true));
 await assert.rejects(tasks.shareSuggestion(id,done.id,'revoked',()=>false));
 await assert.rejects(tasks.shareSuggestion('not-in-scope',done.id,'out of scope',()=>true));
 assert.deepEqual(writes,[]);
});
test('pending input, live turns, revoked and expired hints remain hidden',async()=>{
 const done={...turn,status:'completed',completedAt:now};
 const queue=[{input:[]}],{tasks}=fixture(t,done,queue);
 const selected={id:t.id};
 const emit=()=>tasks.rpc.onPrediction({threadId:t.id,sourceTurnId:turn.id,result:{type:'completed',text:'suggest'}});
 emit();
 assert.equal((await tasks.snapshot(selected)).detail.suggestion,undefined);
 await assert.rejects(tasks.shareSuggestion(t.id,done.id,'queued',()=>true));
 queue.length=0;done.status='inProgress';done.completedAt=null;
 assert.equal((await tasks.snapshot(selected)).detail.suggestion,undefined);
 done.status='completed';done.completedAt=now;
 tasks.suggestions.clear();
 assert.equal((await tasks.snapshot(selected)).detail.suggestion,undefined);
 emit();tasks.suggestions.rows.values().next().value.until=1;
 assert.equal((await tasks.snapshot(selected)).detail.suggestion,undefined);
});
