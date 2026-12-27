const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
 try{
   const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000);
   await page.addInitScript(()=>{
     const models=Array.from({length:9},(_,i)=>({id:'m'+i,name:'测试模型 '+(i+1),preferred:i===0,images:true,efforts:['low','medium','high','xhigh'],standard:'medium'}));
     window.records=[];window.done=false;
     window.Orbit={call(id,action,raw){
       const args=JSON.parse(raw);
       const task={id:'original',title:'核对这周的报表',status:done?'done':'running',project:'运营',updated:Date.now()/1000,summary:'开始处理'};
       let result={};
       if(action==='state')result={paired:true};
       else if(action==='sync'){
         result={network:'Tailscale',version:String(Date.now()),models,tasks:[task]};
         if(args.id)result.detail={revision:'r1',model:'m0',effort:'high',actions:done?['queue','continue']:['queue'],status:task.status,detached:true,branchModel:true,queue:[],timeline:[{text:'检查数据',type:'user'}],results:[]};
       }
       else if(action==='send'){
         records.push(args);
         result=args.mode==='continue'?{error:'Desktop active',blocked:true}:{id:'fork',title:'新分支',message:'已发送'};
       }
       setTimeout(()=>window.receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(result))))),16);
     }};
   });
   const tap=selector=>page.locator(selector).first().tap();
   const click=act=>tap('[data-act="'+act+'"]');
   await page.goto(pathToFileURL(resolve('app/src/main/assets/index.html')).href);
   await click('talk');
   await page.fill('#message','核对数字');
   await tap('#modelSelect');
   await page.screenshot({path:'build/model-picker.png'});
   await tap('#modelLayer [data-id=m8]');await tap('#effortSelect');await tap('#modelLayer [data-id=xhigh]');
   assert.equal(await page.locator('#modelSelect').getAttribute('value'),'m8');
   await click('send');await page.getByText('已保留草稿').waitFor();
   assert.deepEqual(await page.evaluate(()=>records),[]);
   await page.evaluate(()=>window.backOrbit());
   assert.equal(await page.inputValue('#message'),'核对数字');
   await page.evaluate(()=>{window.done=true;window.pauseOrbit(false)});
   await page.locator('#preferences').getByText(/排队发送/).waitFor();
   await click('sendModes');await page.locator('[data-act=setSendMode][data-id=continue]').click();
   await click('send');await page.getByText('已保留草稿').waitFor();
   const original=await page.evaluate(()=>records[0]);
   assert.equal(original.mode,'continue');assert.equal(original.model,'m8');assert.equal(original.effort,'xhigh');
   await click('sendBranch');await page.waitForFunction(()=>records.length===2);
   const fork=await page.evaluate(()=>records[1]);
   assert.equal(fork.mode,'branch');assert.equal(fork.id,'original');assert.equal(fork.revision,'r1');
   assert.equal(fork.model,'m8');assert.equal(fork.text,'核对数字');
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   assert.deepEqual(errors,[]);console.log('Touch picker on a busy desktop task, deferred continuation and explicit branch passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
