// Real Codex API, isolated home and local-only model fixture; no user's queued tasks touched.
import {Rpc,OrbitRpc} from '../bridge/rpc.mjs';import {Tasks} from '../bridge/tasks.mjs';import {QueueDispatcher} from '../bridge/queue.mjs';
import {mkdtempSync,writeFileSync} from 'node:fs';import {resolve} from 'node:path';import http from 'node:http';import {randomUUID} from 'node:crypto';import assert from 'node:assert/strict';
process.env.CODEX_HOME=mkdtempSync(resolve('build','queue-native-'));delete process.env.CODEX_THREAD_ID;delete process.env.CODEX_SESSION_ID;
const stub=http.createServer((req,res)=>{res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('event: response.completed\ndata: {"type":"response.completed","response":{"id":"r1","status":"completed","output":[]}}\n\n');});await new Promise(r=>stub.listen(0,'127.0.0.1',r));
writeFileSync(resolve(process.env.CODEX_HOME,'config.toml'),`model_provider="fixture"\nmodel="test-model"\n[model_providers.fixture]\nname="Local fixture"\nbase_url="http://127.0.0.1:${stub.address().port}/v1"\nwire_api="responses"\n`);

const reader=new Rpc(),other=new Rpc(),orbit=new OrbitRpc(reader);
try{
 await reader.open();await other.open();
 const {thread}=await orbit.call('thread/start',{cwd:process.env.CODEX_HOME,ephemeral:false,sandbox:'read-only',approvalPolicy:'never'});
 const p={threadId:thread.id,excludeTurns:true};
 await orbit.call('turn/start',{threadId:thread.id,input:[{type:'text',text:'local fixture',text_elements:[]}]});
 for(let i=0;i<40&&orbit.writers.size;i++)await new Promise(r=>setTimeout(r,300));
 assert.equal(orbit.writers.size,0);
 const history=await reader.call('thread/turns/list',{threadId:thread.id,limit:1,itemsView:'notLoaded',sortDirection:'desc'});
 assert.equal(history.data[0].status,'completed');
 const {thread:t}=await other.call('thread/resume',p);
 assert.equal(t.id,thread.id);console.log('Original thread resumed by second client',t.status);
}finally{other.close();orbit.close();stub.closeAllConnections();stub.close()}
