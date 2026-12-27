// Local derivatives only. No remote URL inputs; originals never leave the paired connection.
import {readFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {mkdtemp,stat,readFile,rm,readdir} from 'node:fs/promises';
import path from 'node:path';import os from 'node:os';
function configuredEncoder(){
  if(process.env.ORBIT_FFMPEG)return process.env.ORBIT_FFMPEG;
  try{const p=readFileSync(path.join(process.env.LOCALAPPDATA||os.homedir(),'OrbitCompanion','media-ffmpeg.path'),'utf8').trim();if(path.isAbsolute(p))return p;}catch{}
  return 'ffmpeg';
}
export class Media {
  jobs=new Map();active=0;generation=0;
  constructor({ffmpeg=configuredEncoder(),root=path.join(os.tmpdir(),'orbit-media-')}={}){this.ffmpeg=ffmpeg;this.root=root;}
  clear(){this.generation++;for(const j of this.jobs.values()){j.child?.kill();if(j.dir)rm(j.dir,{recursive:true,force:true}).catch(()=>{});}this.jobs.clear();}
  async prepare(rec,variant){
    if(!['thumb','preview'].includes(variant)||!['image','video'].includes(rec.meta.kind))throw Error('Unsupported preview');
    const id=rec.meta.key+':'+variant;let j=this.jobs.get(id);
    if(j){this.jobs.delete(id);this.jobs.set(id,j);j.touched=Date.now();if(j.error)return {unavailable:true,message:j.error};if(!j.ready)return {pending:true};return j;}
    // A single bounded encoder avoids saturating a workstation or serving original video as a thumbnail.
    if(this.active)return {pending:true};
    j={touched:Date.now(),generation:this.generation};this.jobs.set(id,j);this.active++;
    this.run(rec,variant,j).catch(()=>{j.error='电脑端预览不可用，请安装 FFmpeg 或明确选择原文件';if(j.dir)rm(j.dir,{recursive:true,force:true}).catch(()=>{});}).finally(()=>{this.active--;});
    return {pending:true};
  }
  async run(rec,variant,j){
    // Prune our own derivative directories on this instance, never original files.
    for(const [key,old] of this.jobs){if(old!==j&&(old.ready||old.error)&&(this.jobs.size>8||[...this.jobs.values()].reduce((n,x)=>n+(x.size||0),0)>256*1024**2||Date.now()-old.touched>3600000)){if(old.dir)await rm(old.dir,{recursive:true,force:true});this.jobs.delete(key);}}
    j.dir=await mkdtemp(this.root);if(j.generation!==this.generation)throw Error('revoked');const movie=variant==='preview'&&rec.meta.kind==='video';
    j.file=path.join(j.dir,movie?'preview.mp4':'preview.jpg');
    const size=variant==='thumb'?480:movie?640:1600;
    const args=['-hide_banner','-loglevel','error','-nostdin','-y','-protocol_whitelist','file,pipe','-i',rec.file,'-map','0:v:0','-map_metadata','-1','-threads','2'];
    if(movie)args.push('-map','0:a:0?','-vf',`scale=${size}:${size}:force_original_aspect_ratio=decrease:force_divisible_by=2`,'-c:v','libx264','-preset','veryfast','-b:v','600k','-maxrate','750k','-bufsize','1500k','-pix_fmt','yuv420p','-c:a','aac','-b:a','64k','-movflags','+faststart');
    else args.push('-vf',`scale=${size}:${size}:force_original_aspect_ratio=decrease`,'-frames:v','1','-q:v',variant==='thumb'?'9':'5','-update','1');
    args.push(j.file);
    await new Promise((resolve,reject)=>{
      const child=j.child=spawn(this.ffmpeg,args,{windowsHide:true,stdio:'ignore'});
      let exceeded=false;const timer=setTimeout(()=>{exceeded=true;child.kill();},movie?600000:30000);
      const guard=setInterval(async()=>{try{if((await stat(j.file)).size>128*1024**2){exceeded=true;child.kill();}}catch{}},1500);
      child.once('error',e=>{clearTimeout(timer);clearInterval(guard);reject(e)});
      child.once('exit',code=>{clearTimeout(timer);clearInterval(guard);j.child=null;code===0&&!exceeded?resolve():reject(Error('encoder failed'))});
    });
    const s=await stat(j.file);if(!s.size||s.size>(movie?128*1024**2:variant==='thumb'?180000:2*1024**2))throw Error('Preview exceeds limit');
    j.size=s.size;j.ready=true;
  }
}
