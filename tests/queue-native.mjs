// Real Codex API, isolated home and local-only model fixture; no user's queued tasks touched.
import {Rpc} from '../bridge/rpc.mjs';import {Tasks} from '../bridge/tasks.mjs';import {QueueDispatcher} from '../bridge/queue.mjs';
import {mkdtempSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';import http from 'node:http';import {randomUUID} from 'node:crypto';import assert from 'node:assert/strict';
process.env.CODEX_HOME=mkdtempSync(resolve('build','queue-native-'));delete process.env.CODEX_THREAD_ID;delete process.env.CODEX_SESSION_ID;
const stub=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});res.write(': local fixture\n\n');});await new Promise(r=>stub.listen(0,'127.0.0.1',r));
writeFileSync(resolve(process.env.CODEX_HOME,'config.toml'),`model_provider="fixture"\nmodel="test-model"\n[model_providers.fixture]\nname="Local fixture"\nbase_url="http://127.0.0.1:${stub.address().port}/v1"\nwire_api="responses"\n`);
const desktop=new Rpc(),rpc=new Rpc();try{
 await desktop.open();await rpc.open();const {thread}=await desktop.call('thread/start',{cwd:process.env.CODEX_HOME,sandbox:'read-only',approvalPolicy:'never',ephemeral:false});const id=thread.id;
 const {turn}=await desktop.call('turn/start',{threadId:id,input:[{type:'text',text:'Local fixture only',text_elements:[]}]});await new Promise(r=>setTimeout(r,700));await desktop.call('turn/interrupt',{threadId:id,turnId:turn.id}).catch(()=>{});await new Promise(r=>setTimeout(r,500));
 const nonce=randomUUID();const {queuedSubmission}=await rpc.call('thread/queue/add',{threadId:id,input:[{type:'text',text:'Queued local fixture',text_elements:[]}],clientUserMessageId:nonce});
 const tasks=new Tasks(rpc),d=new QueueDispatcher(tasks,{scope:()=> 'fixture'});tasks.dispatcher=d;d.prepare(id,nonce);d.accepted(nonce,queuedSubmission.id);
 await d.tick();assert.equal(d.records.get(nonce).state,'blocked');assert.equal((await rpc.call('thread/queue/list',{threadId:id})).data.length,1);
 desktop.close();await new Promise(r=>setTimeout(r,1000));await d.tick();const state=d.records.get(nonce).state;assert.equal(state,'started');assert.equal((await rpc.call('thread/queue/list',{threadId:id})).data.length,0);
 const started=d.records.get(nonce).turnId;await d.tick();assert.equal(d.records.get(nonce).turnId,started);
 assert.notEqual(started,turn.id);let last;for(let i=0;i<30;i++){last=await tasks.turn(id);if(last?.id===started)break;await new Promise(r=>setTimeout(r,200));}assert.equal(last?.id,started);console.log(JSON.stringify({nativeQueueStart:true,writerLockPreserved:true,queueConsumedOnce:true,lastTurnStatus:last?.status,modelExecution:'local fixture only'}));
 await rpc.call('turn/interrupt',{threadId:id,turnId:started}).catch(()=>{});const again=await tasks.enqueue({threadId:id,input:[{type:'text',text:'Queued local fixture',text_elements:[]}],clientUserMessageId:nonce});assert.equal(again.duplicate,true);assert.equal((await rpc.call('thread/queue/list',{threadId:id})).data.length,0);console.log('Consumed submission receipt prevents re-enqueue');
}finally{desktop.close();rpc.close();stub.closeAllConnections();stub.close()}
