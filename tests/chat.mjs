import {Rpc} from '../bridge/rpc.mjs';
import {Tasks,messageInput} from '../bridge/tasks.mjs';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import http from 'node:http';
import assert from 'node:assert/strict';
const pic='data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAAYABgDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD5/ooooAKKKKACiiigAooooA//2Q==';
assert.throws(()=>messageInput('',[]));
assert.throws(()=>messageInput('',[pic,pic,pic,pic,pic]));
assert.throws(()=>messageInput('hello',['https://example.com/test.jpg']));
assert.throws(()=>messageInput('hello',['file:///C:/doc']));
assert.throws(()=>messageInput('hello',['data:image/jpeg;base64,bm8=']));
assert.equal(messageInput('',[pic])[0].type,'image');
process.env.CODEX_HOME=mkdtempSync(resolve('build','chat-home-'));
delete process.env.CODEX_THREAD_ID;delete process.env.CODEX_SESSION_ID;
const root=process.env.CODEX_HOME,rpc=new Rpc();
let seen=0;
const server=http.createServer((req,res)=>{
  req.resume();seen++;
  res.writeHead(200,{'Content-Type':'text/event-stream'});
  res.write(': test stream\n\n');
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
writeFileSync(resolve(root,'config.toml'),`model_provider = "fixture"
model = "test-model"
[model_providers.fixture]
name = "Local stub"
base_url = "http://127.0.0.1:${server.address().port}/v1"
wire_api = "responses"
`);
try{
  await rpc.open();
  const tasks=new Tasks(rpc,{allLocal:true,chatRoot:resolve(root,'chats')});
  const {project}=await rpc.call('project/create',{name:'Demo project',roots:[{path:root}],idempotencyKey:randomUUID()});
  const projectId=project.id;
  const request={mode:'new',projectId,text:'帮我检查一下这张图片',images:[pic],nonce:randomUUID()};
  await assert.rejects(tasks.send({...request,projectId:'C:\\',nonce:randomUUID()}),/项目/);
  const result=await tasks.send(request);
  assert.equal((await tasks.send(request)).id,result.id);
  await assert.rejects(tasks.send({...request,images:[]}),/冲突/);
  const wait=ms=>new Promise(r=>setTimeout(r,ms));
  await wait(900);
  const snap=await tasks.snapshot({id:result.id,chat:true});
  console.log('Chat check',{tasks:snap.tasks.length,correctProject:snap.tasks[0]?.projectId===projectId,events:snap.detail?.timeline.length,roles:snap.detail?.messages?.map(x=>x.role),hasImage:snap.detail?.messages?.some(m=>m.photos?.length>0),status:snap.detail?.status,requests:seen});
  assert.equal(snap.tasks.length,1);
  assert.equal(snap.tasks[0].projectId,projectId);
  assert.ok(snap.detail.messages.some(m=>m.text.includes(request.text)&&m.photos?.length));
  assert.ok(!JSON.stringify(snap).includes(pic.slice(0,40)));
  const key=snap.detail.messages[0].photos[0].key;
  assert.equal((await tasks.photo({id:result.id,key})).url,pic);
  await assert.rejects(tasks.photo({id:result.id,key:'other'}),/原图/);
  await assert.rejects(tasks.photo({id:'unrelated',key}),/同步范围/);
  const turn=snap.detail.revision;
  await tasks.send({id:result.id,mode:'steer',text:'',images:[pic],revision:turn,nonce:randomUUID()});
  const q=await tasks.send({id:result.id,mode:'queue',text:'在此补一张图',images:[pic],revision:turn,nonce:randomUUID()});
  console.log(q.message);
  const entries=await rpc.call('thread/queue/list',{threadId:result.id});
  if(entries.data.length)assert.equal(entries.data[0].input.at(-1).type,'image');
  const plain=await tasks.send({mode:'new',text:'独立对话',nonce:randomUUID()});
  await wait(800);
  const read=await rpc.call('thread/read',{threadId:plain.id});
  assert.ok(read.thread.cwd.includes('chats'));
  console.log('New thread, image, steer, queue and independent directory passed');
}finally{rpc.close();server.closeAllConnections();server.close()}
