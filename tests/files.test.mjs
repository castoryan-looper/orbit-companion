import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,link,symlink,realpath} from 'node:fs/promises';
import path from 'node:path';
import {Tasks} from '../bridge/tasks.mjs';
import {randomBytes} from 'node:crypto';

test('Reply files: scope, safe links, offsets, revocation and changes',async()=>{
  const root=await realpath(await mkdtemp(path.resolve('build','files-')));
  const cwd=path.join(root,'task'),id='test';
  const out=path.join(cwd,'outputs');await mkdir(out,{recursive:true});
  const bytes=randomBytes(1500000);
  const t=new Tasks({});let active=true;
  t.list=async()=>active?[{id,cwd}]:[];
  await writeFile(path.join(root,'other.pdf'),'outside');
  await writeFile(path.join(cwd,'private.txt'),'private');
  await writeFile(path.join(out,'video (1).mp4'),bytes);
  for(const f of ['文 档.pdf','a.png','project.zip','a.exe','other.jpg'])await writeFile(path.join(out,f),'data');
  await link(path.join(out,'other.jpg'),path.join(out,'hard.jpg'));
  await symlink(root,path.join(out,'ref'),'junction');
  const text='[电影](<'+path.join(out,'video (1).mp4').replaceAll('\\','/')+'>) [PDF](./outputs/文%20档.pdf) ![preview](outputs/a.png) [zip](outputs/project.zip) [x](../other.pdf) [x](outputs/ref/other.pdf) [x](outputs/hard.jpg) [x](outputs/a.exe) [x](private.txt) [x](https://invalid/x.pdf)';
  const detail={results:[{type:'answer',text}],messages:[{role:'user',text},{role:'assistant',text}]};
  await t.files.decorate({id,cwd},detail);
  const files=detail.results[0].files;
  assert.deepEqual(files.map(x=>x.kind),['video','pdf','image','file']);
  assert.equal(detail.messages[0].files,undefined);
  assert.deepEqual(detail.messages[1].files,files);
  const key=files[0].key;
  for(const offset of [0,1400000,700000,bytes.length-1]){
    const chunk=await t.file({id,key,offset});
    assert.deepEqual(Buffer.from(chunk.data,'base64'),bytes.subarray(offset,offset+524288));
  }
  for(const args of [{id,key,offset:-1},{id,key,offset:bytes.length},{id:'other',key,offset:0},{id,key:'video (1).mp4',offset:0}])await assert.rejects(t.file(args));
  active=false;await assert.rejects(t.file({id,key,offset:0}));active=true;
  await writeFile(path.join(out,'video (1).mp4'),'replaced');
  await assert.rejects(t.file({id,key,offset:0}));
  t.invalidate();await assert.rejects(t.file({id,key:files[1].key,offset:0}));
});
