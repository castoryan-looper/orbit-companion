import {Rpc} from '../bridge/rpc.mjs';
import {Tasks} from '../bridge/tasks.mjs';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import http from 'node:http';
import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
const root=mkdtempSync(resolve('build','model-test-'));
process.env.CODEX_HOME=root;
delete process.env.CODEX_THREAD_ID;
delete process.env.CODEX_SESSION_ID;
const requests=[];
let finish;
const stub=http.createServer(async(req,res)=>{
  if(req.method!=='POST'){res.writeHead(200,{'Content-Type':'application/json'});res.end('{"data":[]}');return}
  const chunks=[];
  for await(const chunk of req)chunks.push(chunk);
  const body=JSON.parse(Buffer.concat(chunks));
  requests.push([body.model,body.reasoning?.effort]);
  const id=randomUUID(),item={id:randomUUID(),type:'message',role:'assistant',phase:'final_answer',status:'completed',content:[{type:'output_text',text:'测试完成',annotations:[]}]};
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const send=(type,value)=>res.write('event: '+type+'\ndata: '+JSON.stringify({type,...value})+'\n\n');
  send('response.created',{response:{id,status:'in_progress'}});
  if(requests.length===2)await new Promise(r=>finish=r);
  send('response.output_item.done',{item,output_index:0});
  send('response.completed',{response:{id,status:'completed',output:[item],usage:{input_tokens:33,output_tokens:12,total_tokens:45}}});
  res.end();
});
await new Promise(ok=>stub.listen(0,'127.0.0.1',ok));
writeFileSync(resolve(root,'config.toml'),`model_provider="fixture"
model="test-model"
[model_providers.fixture]
name="Local fixture"
base_url="http://127.0.0.1:${stub.address().port}/v1"
wire_api="responses"
`);
const owner=new Rpc(),mobile=new Rpc();
function bridge(rpc){
  const tasks=new Tasks(rpc,{chatRoot:root}),realCall=rpc.call.bind(rpc);
  const data=['gpt-5.4','gpt-5.3-codex'].map(model=>({model,id:model,displayName:model,supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'}]}));
  rpc.call=async(method,params,timeout)=>method==='model/list'?{data}:realCall(method,params,timeout);
  return tasks;
}
try{
  await owner.open();await mobile.open();
  const first=bridge(owner),other=bridge(mobile);
  const {id}=await first.send({mode:'new',text:'Start',model:'gpt-5.4',effort:'low',nonce:randomUUID()});
  for(let i=0;i<50&&(await first.turn(id))?.status!=='completed';i++)await delay(100);
  const done=await first.turn(id);
  await first.send({id,mode:'continue',text:'Hold',model:'gpt-5.4',effort:'low',nonce:randomUUID(),revision:done.id});
  for(let i=0;i<50&&!finish;i++)await delay(100);
  assert.ok(finish);
  const active=(await first.snapshot({id})).detail;
  const detached=(await other.snapshot({id})).detail;
  assert.equal(active.queueModel,true);assert.equal(detached.queueModel,false);
  assert.equal(detached.branchModel,true);
  const request={id,revision:active.revision,text:'Switch',model:'gpt-5.3-codex',effort:'high'};
  await assert.rejects(other.send({...request,nonce:randomUUID(),mode:'queue'}),/无法/);
  await assert.rejects(other.send({...request,nonce:randomUUID(),mode:'branch',revision:'stale'}),/状态已变/);
  let forgot=false;
  other.suggestions.forget=()=>{forgot=true};
  const branch=await other.send({...request,mode:'branch',nonce:randomUUID()});
  assert.equal(forgot,false);
  assert.notEqual(branch.id,id);
  for(let i=0;i<30&&requests.length<3;i++)await delay(120);
  assert.deepEqual(requests[2],['gpt-5.3-codex','high']);
  assert.equal((await first.turn(id)).status,'inProgress');
  assert.equal((await first.turn(id)).id,active.revision);
  const same={...request,mode:'queue',nonce:randomUUID()};
  await first.send(same);await first.send(same);
  assert.equal((await first.detail((await first.list()).find(t=>t.id===id))).queue.length,1);
  await assert.rejects(first.send({...same,nonce:randomUUID()}),/无法/);
  finish();
  for(let i=0;i<50&&requests.length<4;i++)await delay(120);
  assert.deepEqual(requests,[['gpt-5.4','low'],['gpt-5.4','low'],['gpt-5.3-codex','high'],['gpt-5.3-codex','high']]);
  console.log('Cross-process fork, untouched owner, deferred settings, duplicate prevention and queue model verified');
}finally{finish?.();owner.close();mobile.close();stub.closeAllConnections();stub.close()}
