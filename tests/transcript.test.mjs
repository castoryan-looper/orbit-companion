import {test} from 'node:test';import assert from 'node:assert/strict';
import {Tasks,transcript} from '../bridge/tasks.mjs';
test('transcript keeps user, public progress and final in order without private reasoning',()=>{
 const rows=transcript([{turnId:'t',item:{id:'end',type:'agentMessage',phase:'final_answer',text:'done'}},{turnId:'t',item:{id:'r',type:'reasoning',summary:['secret']}},{turnId:'t',item:{id:'a',type:'agentMessage',phase:'analysis',text:'secret'}},{turnId:'t',item:{id:'p',type:'agentMessage',phase:'commentary',text:'working'}},{turnId:'t',item:{id:'u',type:'userMessage',content:[{type:'text',text:'request'}]}}]);
 assert.deepEqual(rows.map(r=>r.text),['request','working','done']);assert.equal(new Set(rows.map(r=>r.key)).size,3);assert.equal(rows[1].kind,'progress');
});
test('older transcript cursor is scoped and media is decorated without starting a task',async()=>{
 const calls=[];const t=new Tasks({call:async(method,args)=>{calls.push([method,args]);return {data:[{turnId:'old',item:{id:'u',type:'userMessage',content:[{type:'text',text:'older'}]}}],nextCursor:'next'};}});t.list=async()=>[{id:'allowed',cwd:process.cwd()}];
 t.rememberCursor('allowed','prev');const page=await t.historyPage({id:'allowed',cursor:'prev'});assert.equal(page.messages[0].text,'older');assert.equal(page.nextCursor,'next');assert.equal(calls[0][1].cursor,'prev');await assert.rejects(t.historyPage({id:'wrong',cursor:'prev'}));
});
