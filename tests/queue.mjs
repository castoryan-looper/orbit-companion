import {Rpc} from '../bridge/rpc.mjs';
import {Tasks} from '../bridge/tasks.mjs';
import {mkdtempSync,writeFileSync} from 'node:fs';
import http from 'node:http';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import assert from 'node:assert/strict';
process.env.CODEX_HOME=mkdtempSync(resolve('build','test-home-'));
delete process.env.CODEX_THREAD_ID;
delete process.env.CODEX_SESSION_ID;
const rpc=new Rpc(), desktop=new Rpc();
const stub=http.createServer((req,res)=>{
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  res.write(': local test stream\n\n');
});
await new Promise(ok=>stub.listen(0,'127.0.0.1',ok));
writeFileSync(resolve(process.env.CODEX_HOME,'config.toml'),`model_provider = "fixture"
model = "test-model"
[model_providers.fixture]
name = "Local stub"
base_url = "http://127.0.0.1:${stub.address().port}/v1"
wire_api = "responses"
`);
try {
  await desktop.open();
  const {thread}=await desktop.call('thread/start',{cwd:process.env.CODEX_HOME,sandbox:'read-only',approvalPolicy:'never',ephemeral:false});
  const threadId=thread.id;
  const {turn}=await desktop.call('turn/start',{threadId,input:[{type:'text',text:'Local test',text_elements:[]}]});
  await rpc.open();
  await new Promise(r=>setTimeout(r,800));
  const live=new Tasks(desktop);
  const same=await live.snapshot({id:threadId});
  console.log('Shared process',same.detail?.status,same.detail?.actions);
  assert.ok(same.detail?.actions.includes('steer'));
  {
    await live.send({id:threadId,mode:'steer',text:'Local steering fixture',nonce:randomUUID(),revision:same.detail.revision});
    console.log('Live steering passed');
  }
  const msg={threadId,input:[{type:'text',text:'offline queue fixture',text_elements:[]}],clientUserMessageId:randomUUID()};
  const result=await rpc.call('thread/queue/add',msg);
  const {data}=await rpc.call('thread/queue/list',{threadId});
  const received=await desktop.call('thread/queue/list',{threadId});
  assert.ok(result.queuedSubmission.id);
  if(data.length && received.data.length){
    assert.equal(data[0].id,result.queuedSubmission.id);
    assert.equal(received.data[0].input[0].text,msg.input[0].text);
    await rpc.call('thread/queue/delete',{threadId,queuedSubmissionId:data[0].id});
    assert.equal((await rpc.call('thread/queue/list',{threadId})).data.length,0);
    console.log('Two-process isolated queue add, read and remove passed');
  }else{
    const turns=await desktop.call('thread/turns/list',{threadId,limit:1});
    assert.ok(turns.data.length);
    console.log('Desktop started queued turn',turns.data[0].status);
  }
  await desktop.call('turn/interrupt',{threadId,turnId:turn.id});
  await new Promise(r=>setTimeout(r,700));
  const ended=(await live.snapshot({id:threadId})).detail;
  console.log('After interrupt',ended?.status,ended?.actions);
  if(ended?.actions.includes('continue')){
    await live.send({id:threadId,mode:'continue',text:'Local follow-up',nonce:randomUUID(),revision:ended.revision});
    console.log('Follow-up started');
  }
}finally{rpc.close();desktop.close();stub.closeAllConnections();stub.close()}
