const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const {pathToFileURL}=require('node:url');const {resolve}=require('node:path');const assert=require('node:assert/strict');
(async()=>{const browser=await chromium.launch({channel:'chrome',headless:true});try{
 for(const width of [320,390,720]){
 const p=await browser.newPage({viewport:{width,height:844},isMobile:true,hasTouch:true});const errors=[];p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(6000);
 await p.addInitScript(()=>{
 window.sent=[];window.reads=[];window.calls=[];
 window.Orbit={call(id,a,raw){const q=JSON.parse(raw);calls.push([a,q]);let v={};
 if(a==='state')v={paired:true,devices:[{key:'primary'}]};
 if(a==='sync')v={version:String(Date.now()),network:'Tailscale',tasks:[{id:'t',title:'升级 Orbit',status:'done',project:'Orbit',updated:1700000000}],detail:q.id?{revision:'r',status:'done',actions:['continue','queue'],queue:['已有队列'],queueState:{state:window.adopted?'blocked':'legacy',message:window.adopted?'等待桌面释放此任务；未绕过占用锁':'旧队列尚未启用自动调度',canStart:!window.adopted},historyCursor:'older',transcriptSupported:true,timeline:[],results:[],messages:[{key:'u',role:'user',text:'处理视频'},{key:'p',role:'assistant',kind:'progress',text:'正在生成预览'},{key:'f',role:'assistant',text:'已完成',files:[{key:'video',kind:'video',size:100000000,name:'电影.mp4'}]}]}:null};
 if(a==='queue/run'){window.adopted=true;v={message:'已启用调度'};}
 if(a==='send'){sent.push(q);v={message:'已排队'};}
 if(a==='history')v={messages:[{key:'old',role:'user',text:'更早的历史消息'},{key:'old-p',role:'assistant',kind:'progress',text:'上次的进度'},{key:'old-f',role:'assistant',text:'上次的结果'}],nextCursor:null};
 if(a==='fileThumb'){reads.push(q);v={unavailable:true};}
 setTimeout(()=>receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(v))))),10);
 }};
 });
 await p.goto(pathToFileURL(resolve('app/src/main/assets/index.html')).href);const click=a=>p.locator('[data-act="'+a+'"]').first().click();await click('talk');
 await p.getByText('正在生成预览',{exact:true}).waitFor();assert.equal(await p.locator('.tabs').count(),0);
 await p.locator('[data-act="runQueue"]').click();assert.equal(await p.evaluate(()=>calls.filter(x=>x[0]==='queue/run').length),0);
 await p.locator('[data-act="confirmQueue"]').click();await p.waitForFunction(()=>window.adopted);await p.locator('.queueState',{hasText:'等待桌面释放'}).waitFor();
 assert.equal(await p.evaluate(()=>calls.filter(x=>x[0]==='queue/run').length),1);assert.equal(await p.evaluate(()=>calls.find(x=>x[0]==='queue/run')[1].id),'t');assert.equal(await p.evaluate(()=>sent.length),0);
 assert.ok(await p.evaluate(()=>calls.every(([a])=>a!=='file'&&a!=='viewFile')),'list must not read originals');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));assert.deepEqual(errors,[]);
 await p.screenshot({path:'build/queue-v141-'+width+'.png'});await p.close();console.log('Queue status and explicit legacy adoption',width,'passed');
 }
}finally{await browser.close()}})().catch(e=>{console.error(e);process.exitCode=1});
