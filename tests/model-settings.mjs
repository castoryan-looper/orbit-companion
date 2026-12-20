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
const rpc=new Rpc();
try{
  await rpc.open();
  const tasks=new Tasks(rpc,{chatRoot:root}),realCall=rpc.call.bind(rpc);
  // Only the test provider's catalog is synthetic. Capture the actual
  // outgoing Responses request in the local stub for each turn.
  const catalog=['gpt-5.4','gpt-5.3-codex'].map(model=>({model,id:model,displayName:model,supportedReasoningEfforts:[{reasoningEffort:'low'},{reasoningEffort:'high'}]}));
  rpc.call=async(method,params,timeout)=>method==='model/list'?{data:catalog}:realCall(method,params,timeout);
  const {id}=await tasks.send({mode:'new',text:'测试',nonce:randomUUID(),model:catalog[0].id,effort:'low'});
  for(let i=0;i<40;i++){if((await tasks.turn(id))?.status==='completed')break;await delay(125)}
  const turn=await tasks.turn(id);
  assert.equal(turn.status,'completed');
  await tasks.send({id,mode:'continue',text:'继续测试',revision:turn.id,nonce:randomUUID(),model:catalog[1].id,effort:'high'});
  for(let i=0;i<40&&requests.length<2;i++)await delay(125);
  assert.deepEqual(requests,[[catalog[0].id,'low'],[catalog[1].id,'high']]);
  console.log('Model and effort verified on new and continued local turns');
}finally{rpc.close();stub.closeAllConnections();stub.close()}
