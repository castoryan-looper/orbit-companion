const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
 try{
  for(const width of [320,390]){
   const page=await browser.newPage({viewport:{width,height:820},isMobile:true,hasTouch:true});
   const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(8000);
   await page.addInitScript(()=>{
     window.operation=[];window.link='offline';
     const reply=(id,data)=>window.receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(data)))));
     window.Orbit={call(id,action,s){
       window.operation.push(action);
       const prev={id:'test',title:'离线保留的任务',project:'项目',updated:Math.floor(Date.now()/1000-160),status:'running'};
       let value={};
       if(action==='state')value={paired:true,edge:true,offlineSpeech:true,cached:{tasks:[prev],time:prev.updated}};
       if(action==='cachedDevices'&&window.freshBackground)value={devices:[{key:'',cached:{
         background:true,time:prev.updated+100,tasks:[{...prev,summary:'后台取得的新进度'}]
       }}]};
       if(action==='voice')value={text:'普通话离线听写'};
       if(action==='sync')value=window.link==='offline'?{error:'已断开'}:window.link==='revoked'?{error:'配对已解除',revoked:true}:
         {tasks:[{...prev,title:'电脑最近的任务'}],version:'1',network:'Tailscale'};
       setTimeout(()=>reply(id,value),20);
     }};
   });
   await page.goto(pathToFileURL(resolve('app/src/main/assets/index.html')).href);
   const click=a=>page.locator('[data-act="'+a+'"]').first().click();
   await page.getByText('离线保留的任务').waitFor();await page.getByText(/离线，点此重试/).waitFor();
   assert.equal(await page.locator('[data-act="localChat"]').count(),0);await click('voice');
   await page.waitForFunction(()=>document.querySelector('#message').value==='普通话离线听写');
   assert.ok(await page.locator('#submit').isDisabled());assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   if(width===390)await page.screenshot({path:'build/edgeHome.png'});
   await page.evaluate(()=>{window.freshBackground=true;window.pauseOrbit(true);window.pauseOrbit(false)});
   await page.getByText('后台取得的新进度',{exact:true}).waitFor();
   assert.equal(await page.inputValue('#message'),'普通话离线听写');
   await page.evaluate(()=>{window.freshBackground=false});
   await page.evaluate(()=>window.link='online');await click('refresh');
   await page.getByText('电脑最近的任务').waitFor();assert.equal(await page.inputValue('#message'),'普通话离线听写');
   assert.ok(await page.locator('#submit').isEnabled());
   await page.evaluate(()=>window.link='revoked');await page.evaluate(()=>window.pauseOrbit(false));
   await page.getByText(/配对已解除/).waitFor();assert.equal(await page.locator('.recents').count(),0);
   const actions=await page.evaluate(()=>window.operation);
   assert.ok(!actions.includes('localChat'));assert.ok(!actions.includes('send'));assert.deepEqual(errors,[]);
   await page.close();
   console.log('Offline index, single composer, speech, reconnect, revocation',width,'passed');
  }
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
