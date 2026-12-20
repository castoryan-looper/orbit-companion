import {test} from 'node:test';
import assert from 'node:assert/strict';
import {gzipSync} from 'node:zlib';
import {Delta} from '../bridge/delta.mjs';
import '../app/src/main/assets/sync.js';
const sample=(id='a')=>({
  host:'local',projects:[{id:'1',name:'项目'}],tasks:[{id:'a',title:'地图',status:'done'},{id:'b',title:'手册',status:'done'}],
  detail:{revision:id+'1',queue:[],status:'done',actions:['continue'],
    timeline:[{text:'本轮进展',type:'agent'}],results:[{type:'answer',text:'已完成'}],
    messages:Array.from({length:25},(_,n)=>({role:'assistant',text:id+n+' 已同步的消息'.repeat(260)}))},version:id
});
const tx=(server,mobile,s,id='a')=>{
  const reply=server.encode(s,{id,since:mobile.since(id)});
  const actual=mobile.apply(JSON.parse(JSON.stringify(reply)),id);
  assert.deepEqual(actual.tasks,s.tasks);
  assert.deepEqual(actual.detail,s.detail);
  return reply;
};
test('new records, reordering, duplicate messages, streaming edits and deletions converge',()=>{
 const server=new Delta(),mobile=new OrbitSync(),s=sample();
 const first=tx(server,mobile,s);
 const idle=tx(server,mobile,s);
 assert.deepEqual(idle.patch.sections,{});
 s.tasks[1].status='running';s.tasks.reverse();
 const other=tx(server,mobile,s);
 assert.deepEqual(Object.keys(other.patch.sections),['tasks']);
 s.detail.messages.push({role:'user',text:'下一步'});
 const append=tx(server,mobile,s);
 assert.deepEqual(Object.keys(append.patch.sections),['messages']);
 assert.equal(append.patch.sections.messages.rows.filter(r=>typeof r!=='number').length,1);
 const bytes=v=>Buffer.byteLength(JSON.stringify(v));
 console.log('fixture bytes', {open:bytes(first),idle:bytes(idle),other:bytes(other),append:bytes(append),gzipOpen:gzipSync(JSON.stringify(first)).length,gzipAppend:gzipSync(JSON.stringify(append)).length});
 assert.ok(bytes(append)<bytes(first)/40);
 s.detail.messages.shift();s.detail.messages.push(s.detail.messages[2]);
 s.detail.messages[1].text='编辑后的中文';
 s.detail.timeline.unshift({type:'answer',text:'更新'});
 s.detail.results=[];s.detail.revision='2';s.detail.status='running';
 tx(server,mobile,s);
 s.detail.messages=[];tx(server,mobile,s);
});
test('cold restart, moving between threads and server restart do not resend unchanged messages',()=>{
 const server=new Delta(),m=new OrbitSync();
 const a=sample(),b=sample('b');tx(server,m,a);
 tx(server,m,b,'b');assert.deepEqual(tx(server,m,a).patch.sections,{});
 const disk=JSON.parse(JSON.stringify(m.disk('a'))),cold=new OrbitSync();
 assert.equal(disk.state,undefined);cold.restore('b',disk);assert.equal(cold.cached('b'),undefined);
 cold.restore('a',disk);
 assert.deepEqual(cold.cached('a').actions,[]);
 server.clear();const again=tx(server,cold,a);
 assert.ok(!again.patch.sections.messages);
 a.detail.messages.push({text:'changed'});server.clear();
 assert.ok(tx(server,cold,a).patch.sections.messages.value);
 a.tasks.shift();a.detail=null;tx(server,cold,a);
 assert.equal(cold.cached('a'),undefined);
});
test('wrong base, missing references and switched targets never commit partial state',()=>{
 const server=new Delta(),m=new OrbitSync(),s=sample();
 tx(server,m,s);const before=m.since('a');
 s.detail.messages.pop();s.tasks.reverse();
 const reply=server.encode(s,{id:'a',since:before});
 assert.throws(()=>m.apply(reply,'b'));
 reply.patch.sections.messages.rows=[99099];
 assert.throws(()=>m.apply(reply,'a'));
 assert.deepEqual(m.since('a'),before);
 reply.patch.sections.messages.base='unknown';
 assert.throws(()=>m.apply(reply,'a'));
 const recovered=m.apply(server.encode(s,{id:'a'}),'a');
 assert.deepEqual(recovered.detail,s.detail);
});
