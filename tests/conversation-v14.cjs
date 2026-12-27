const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const {pathToFileURL}=require('node:url');const {resolve}=require('node:path');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{
 for(const width of [320,390,720]){
 const p=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
 await p.addInitScript(()=>{
 window.sent=[];window.reads=[];window.calls=[];
 window.Orbit={call(id,a,raw){const q=JSON.parse(raw);calls.push([a,q]);let v={};
 if(a==='state')v={paired:true,devices:[{key:'primary'}]};
 if(a==='sync')v={version:String(Date.now()),network:'Tailscale',tasks:[{id:'t',title:'升级 Orbit',status:'done',project:'Orbit',updated:1700000000}],detail:q.id?{revision:'r',status:'done',actions:['continue','queue'],queue:sent.map(x=>x.text),historyCursor:'older',transcriptSupported:true,timeline:[],results:[],messages:[{key:'u',role:'user',text:'处理视频'},{key:'p',role:'assistant',kind:'progress',text:'正在生成预览'},{key:'f',role:'assistant',text:'已完成',files:[{key:'video',kind:'video',size:100000000,name:'电影.mp4'}]}]}:null};
 if(a==='send'){sent.push(q);v={message:'已排队'};}
 if(a==='history')v={messages:[{key:'old',role:'user',text:'更早的历史消息'},{key:'old-p',role:'assistant',kind:'progress',text:'上次的进度'},{key:'old-f',role:'assistant',text:'上次的结果'}],nextCursor:null};
 if(a==='fileThumb'){reads.push(q);v={unavailable:true};}
 setTimeout(()=>receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(v))))),10);
 }};
 });
 await p.goto(pathToFileURL(resolve('app/src/main/assets/index.html')).href);const click=a=>p.locator('[data-act="'+a+'"]').first().click();await click('talk');
 await p.getByText('正在生成预览',{exact:true}).waitFor();assert.equal(await p.locator('.tabs').count(),0);
 assert.match(await p.locator('#preferences').innerText(),/排队/);await p.fill('#message','继续');await click('send');await p.waitForFunction(()=>sent.length===1);assert.equal(await p.evaluate(()=>sent[0].mode),'queue');
 await click('olderHistory');await p.getByText('更早的历史消息',{exact:true}).waitFor();await click('refresh');await p.waitForTimeout(200);
 assert.equal(await p.getByText('更早的历史消息',{exact:true}).count(),1);assert.equal(await p.getByText('上次的进度',{exact:true}).count(),1);assert.equal(await p.getByText('已完成',{exact:true}).count(),1);
 await click('sendModes');await p.locator('[data-act="setSendMode"][data-id="continue"]').click();await p.fill('#message','明确接续');await click('send');await p.waitForFunction(()=>sent.length===2);assert.equal(await p.evaluate(()=>sent[1].mode),'continue');
 await p.waitForTimeout(150);assert.match(await p.locator('#preferences').innerText(),/排队/);
 assert.ok(await p.evaluate(()=>calls.every(([a])=>a!=='file'&&a!=='viewFile')),'list must not read originals');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
 await p.screenshot({path:'build/conversation-v14-'+width+'.png'});await p.close();console.log('Continuous history, explicit resume, default queue, low-data list',width,'passed');
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
