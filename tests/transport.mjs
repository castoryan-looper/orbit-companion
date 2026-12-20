import {phoneServer,identity,qrMatrix} from '../bridge/server.mjs';
import {spawn} from 'node:child_process';
import {createHash} from 'node:crypto';
import {join} from 'node:path';
import {mkdtempSync} from 'node:fs';
const dir=mkdtempSync('build/https-');
let forget=false;
const {server,security}=phoneServer({
 async snapshot(){return {title:'随行'}},
 async send(body){forget=true;return {ok:body.text==='确认'&&body.images[0].length===400000}}
},dir,identity(dir));
server.on('request',(_,res)=>res.on('finish',()=>{if(forget)security.forget()}));
await new Promise(ok=>server.listen(48731,'127.0.0.1',ok));
try{
 const pin=createHash('sha256').update(server._sharedCreds.context.getCertificate()).digest('hex');
 const matrix=qrMatrix('orbit1|192.168.1.1|48731|'+pin+'|'+security.issue());
 const java=spawn(join(process.env.JAVA_HOME,'bin','java.exe'),['-cp',process.env.ORBIT_TEST_CP,'com.orbit.companion.TransportCheck'],{windowsHide:true,stdio:['pipe','inherit','inherit']});
 java.stdin.end(matrix.length+'\n'+matrix.map(row=>row.map(b=>b?1:0).join('')).join('\n')+'\n');
 if(await new Promise(ok=>java.once('exit',ok))!==0)throw Error('Transport test failed');
}finally{server.close();}
