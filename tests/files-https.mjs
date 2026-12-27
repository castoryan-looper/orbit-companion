import {phoneServer,identity} from '../bridge/server.mjs';
import {Tasks} from '../bridge/tasks.mjs';
import {randomBytes} from 'node:crypto';
import {request} from 'node:https';
import {mkdtemp,writeFile,realpath} from 'node:fs/promises';
import path from 'node:path';
import assert from 'node:assert/strict';
const cwd=await realpath(await mkdtemp(path.resolve('build','media-api-'))),id='demo';
const bytes=randomBytes(1200000);
await writeFile(path.join(cwd,'video.mp4'),bytes);
const tasks=new Tasks({});
tasks.list=async()=>[{id,cwd}];
const d={results:[{type:'answer',text:'[sample](./video.mp4)'}]};
await tasks.files.decorate({id,cwd},d);
const key=d.results[0].files[0].key;
const {server,security}=phoneServer(tasks,cwd,identity(cwd));
await new Promise(ok=>server.listen(0,'127.0.0.1',ok));
const cert=server._sharedCreds.context.getCertificate();
const post=(url,token,args)=>new Promise((ok,fail)=>{
  const req=request({hostname:'127.0.0.1',path:url,port:server.address().port,method:'POST',rejectUnauthorized:false,
    headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'}},res=>{
    let s='';res.on('data',x=>s+=x);res.on('end',()=>ok([res.statusCode,JSON.parse(s)]));
  });
  req.on('socket',socket=>socket.once('secureConnect',()=>{if(!cert.equals(socket.getPeerCertificate().raw))req.destroy(Error('pin'));}));
  req.on('error',fail);req.end(JSON.stringify(args));
});
try{
 const [status,pair]=await post('/pair',security.issue(),{});assert.equal(status,200);
 const pieces=[];
 for(let offset=0;offset<bytes.length;offset+=524288){
   const [code,r]=await post('/file',pair.key,{id,key,offset});assert.equal(code,200);pieces.push(Buffer.from(r.data,'base64'));
 }
 assert.deepEqual(Buffer.concat(pieces),bytes);
 security.forget();assert.equal((await post('/file',pair.key,{id,key,offset:0}))[0],401);
 console.log('Paired loopback HTTPS, 3 chunks, byte comparison, unpair passed');
}finally{server.close()}
