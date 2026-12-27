import {test} from 'node:test';import assert from 'node:assert/strict';import {execFileSync} from 'node:child_process';import {mkdtemp,readFile,writeFile,rm} from 'node:fs/promises';import {readFileSync} from 'node:fs';import path from 'node:path';import os from 'node:os';import {Tasks} from '../bridge/tasks.mjs';
test('computer-side thumbnail and low-data video, bounds, source change and revoke',async()=>{
 let exe=process.env.ORBIT_FFMPEG;
 if(!exe)try{exe=readFileSync(path.join(process.env.LOCALAPPDATA,'OrbitCompanion','media-ffmpeg.path'),'utf8').trim()}catch{exe='ffmpeg'}
 const cwd=await mkdtemp(path.join(os.tmpdir(),'orbit-preview-test-')),file=path.join(cwd,'video.mp4');const t=new Tasks({});t.files.media.ffmpeg=exe;t.list=async()=>[{id:'t',cwd}];
 try{
 execFileSync(exe,['-hide_banner','-loglevel','error','-f','lavfi','-i','testsrc2=size=1280x720:rate=24','-t','4','-threads','2','-c:v','libx264','-b:v','4M','-pix_fmt','yuv420p','-y',file]);
 const d={results:[{type:'answer',text:'[video](video.mp4)'}],messages:[]};await t.files.decorate({id:'t',cwd},d);const f=d.results[0].files[0];
 async function prepare(prepare){for(let i=0;i<300;i++){const x=await t.file({id:'t',key:f.key,prepare});if(x.pending){await new Promise(r=>setTimeout(r,100));continue;}assert.equal(x.unavailable,undefined);return x;}assert.fail('preview timeout');}
 const thumb=await prepare('thumb');assert.ok(thumb.bytes<=180000);assert.ok(thumb.src.startsWith('data:image/jpeg;base64,'));
 const proxy=await prepare('preview');assert.equal(proxy.variant,'preview');assert.ok(proxy.size<f.size);
 const chunk=await t.file({id:'t',key:f.key,variant:'preview',offset:0});assert.equal(chunk.size,proxy.size);assert.ok(Buffer.from(chunk.data,'base64').length<=524288);
 await assert.rejects(t.file({id:'other',key:f.key,prepare:'thumb'}));await assert.rejects(t.file({id:'t',key:f.key,variant:'../../x',offset:0}));
 await writeFile(file,'changed');await assert.rejects(t.file({id:'t',key:f.key,prepare:'thumb'}));t.invalidate();await assert.rejects(t.file({id:'t',key:f.key,variant:'preview',offset:0}));
 console.log('preview bytes',proxy.size,'original',f.size,'thumbnail',thumb.bytes);
 }finally{t.files.clear();await rm(cwd,{recursive:true,force:true});}
});
