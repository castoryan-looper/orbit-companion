import path from 'node:path';
import {open,realpath,stat,lstat} from 'node:fs/promises';
import {Media} from './media.mjs';
import {readFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';

const formats={
  image:'jpg jpeg png webp gif bmp heic avif',video:'mp4 m4v webm mov mkv',pdf:'pdf',
  file:'doc docx xls xlsx ppt pptx csv tsv txt md json svg zip 7z rar tar gz wav mp3 m4a flac ogg srt vtt stl obj glb blend psd html epub odt ods odp'
};
const kinds=new Map(Object.entries(formats).flatMap(([k,v])=>v.split(' ').map(x=>[x,k])));
const fingerprint=s=>[s.dev,s.ino,s.size,s.mtimeMs,s.ctimeMs].join(':');
const inside=(root,p)=>{const rel=path.relative(root,p);return rel&&!path.isAbsolute(rel)&&!rel.startsWith('..')};
async function inspect(root,file){
  if(!inside(root,file))return;
  let p=root;
  for(const part of path.relative(root,file).split(path.sep)){
    p=path.join(p,part);
    if((await lstat(p)).isSymbolicLink())return;
  }
  if(path.relative(file,await realpath(file))!=='')return;
  const s=await stat(file);
  if(s.isFile()&&s.nlink===1&&s.size>0&&s.size<=8*1024**3)return s;
}
export class Files{
  entries=new Map();
  media=new Media();
  clear(){this.entries.clear();this.media.clear()}
  async decorate(thread,d){
    const rows=[...d.results.filter(x=>x.type==='answer'),...(d.messages||[]).filter(x=>x.role==='assistant')];
    if(!thread.cwd||!path.isAbsolute(thread.cwd)||!rows.some(x=>x.text?.includes('](')))return;
    const root=path.resolve(thread.cwd);
    if(root===path.parse(root).root||root.startsWith('\\\\'))return;
    const found=new Map();
    for(const row of rows){
      const items=[];
      for(const m of row.text.matchAll(/\]\(\s*(?:<([^>\r\n]+)>|((?:[^()\r\n]|\([^()\r\n]*\))+))\s*\)/g)){
        if(items.length>=12)break;
        try{
          let ref=decodeURIComponent((m[1]||m[2]).trim()).replace(/^file:\/\/\/(?=[a-z]:)/i,'').replace(/^\/(?=[a-z]:[\\/])/i,'');
          if(/^[\\/]{2}|[\0-\x1f]/.test(ref)||ref.replace(/^[a-z]:/i,'').includes(':'))continue;
          const file=path.resolve(root,ref),name=path.basename(file),kind=kinds.get(path.extname(file).slice(1).toLowerCase());
          if(!kind||/^(?:aux|con|prn|nul|com[0-9]|lpt[0-9])\./i.test(name)||!inside(root,file)||path.relative(root,file).split(path.sep).some(p=>p.startsWith('.')||/[. ]$/.test(p)||/^(node_modules|secrets?|credentials?|keys?|private)$/i.test(p)))continue;
          if(kind==='file'&&!/(^|[\\/])(outputs?|dist|exports?|deliverables)[\\/]/i.test(path.relative(root,file)))continue;
          if(!found.has(file)){
            if(found.size>=48)continue;
            found.set(file,null);
            const s=await inspect(root,file);if(!s)continue;
            const tag=fingerprint(s),id=thread.id;
            let rec=[...this.entries.values()].find(x=>x.id===id&&x.file===file&&x.tag===tag);
            if(!rec)rec={id,root,file,tag,meta:{key:randomUUID(),name,kind,size:s.size}};
            rec.until=Date.now()+3600000;
            this.entries.delete(rec.meta.key);this.entries.set(rec.meta.key,rec);
            if(this.entries.size>512)this.entries.delete(this.entries.keys().next().value);
            found.set(file,rec.meta);
          }
          const meta=found.get(file);if(meta&&!items.includes(meta))items.push(meta);
        }catch{}
      }
      if(items.length)row.files=items;
    }
  }
  async chunk({id,key,offset,prepare,variant},allowed){
    const r=this.entries.get(key);
    if(!r||r.id!==id||r.until<Date.now()||!await allowed(r))return;
    const s=await inspect(r.root,r.file);if(!s||fingerprint(s)!==r.tag)return;
    r.until=Date.now()+3600000;
    let file=r.file,size=s.size,tag=r.tag;
    if(prepare||variant){
      const kind=prepare||variant;if(!['thumb','preview'].includes(kind))return;
      const preview=await this.media.prepare(r,kind);
      if(preview.pending||preview.unavailable)return preview;
      if(!this.entries.has(key)||!await allowed(r)||fingerprint(await inspect(r.root,r.file))!==r.tag)return;
      if(prepare==='thumb')return {src:'data:image/jpeg;base64,'+(await readFile(preview.file)).toString('base64'),bytes:preview.size};
      if(prepare)return {...r.meta,size:preview.size,variant:'preview',name:r.meta.kind==='video'?'preview.mp4':'preview.jpg',quality:r.meta.kind==='video'?'省流预览 · 最长边640像素':'预览图 · 最长边1600像素'};
      file=preview.file;size=preview.size;tag=fingerprint(await stat(file));
    }
    if(!Number.isSafeInteger(offset)||offset<0||offset>=size)return;
    const h=await open(file,'r');
    try{
      if(fingerprint(await h.stat())!==tag)return;
      const buf=Buffer.alloc(Math.min(524288,size-offset));
      const {bytesRead}=await h.read(buf,0,buf.length,offset);
      if(bytesRead!==buf.length||fingerprint(await h.stat())!==tag||!this.entries.has(key)||!await allowed(r))return;
      const original=await inspect(r.root,r.file);if(!original||fingerprint(original)!==r.tag)return;
      return {offset,size,data:buf.toString('base64')};
    }finally{await h.close()}
  }
}
