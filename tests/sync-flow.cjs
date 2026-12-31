const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const {Delta}=await import('../bridge/delta.mjs');
 const engine=new Delta(),disk=new Map();
 let blocked=false,seq=0,seen=[],lost=false;
 const tasks=['a','b'].map(id=>({id,title:'项目'+id,project:'测试',status:'done',updated:Date.now()/1000}));
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(7000);
  await page.exposeFunction('bridgeMock',async(action,args)=>{
   if(action==='state')return {paired:true,installedVersion:'0.10.1',cacheSession:'test',cached:{tasks,time:Date.now()/1000}};
   if(action==='cacheWrite'){if(args.thread)disk.set(args.thread.id,args.thread);return {ok:true}}
   if(action==='cacheRead')return {ok:true,...disk.get(args.id)};
   if(action==='cacheClear'){disk.clear();return {ok:true}}
   if(action==='otaCheck')return {newer:true,version:'9.0.0',kind:'小包',notes:'<img src=x> 更新说明',size:3456789};
   if(action==='otaDownload')return {newer:true,version:'9.0.0',kind:'小包',size:3456789,ready:true};
   if(action==='otaInstall')return {permission:true};
   if(action==='cachedDevices')return {devices:[]};
   assert.equal(action,'sync');
   const id=args.id;
   const detail=id?{revision:'rev1',timeline:[],queue:[],actions:['continue'],results:[],status:'done',
    messages:[{role:'assistant',text:'原始内容'+id},...(seq?[{role:'assistant',text:'新增'+id+seq}]:[])]}:null;
   while(blocked)await new Promise(ok=>setTimeout(ok,15));
   const result=engine.encode({tasks,detail,version:id+seq,host:'desktop',models:[]},args);
   seen.push({id,sections:Object.keys(result.patch.sections),since:args.since});
   if(lost&&id){lost=false;result.patch.sections.messages={key:'a'.repeat(22),base:'wrong',rows:[91]}}
   return result;
  });
  await page.addInitScript(()=>{
   window.Orbit={call(id,action,raw){
     window.bridgeMock(action,JSON.parse(raw)).then(r=>window.receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(r))))));
   }};
  });
  const click=a=>page.locator('[data-act="'+a+'"]').first().click();
  await page.goto(pathToFileURL(resolve('app/src/main/assets/index.html')).href);
  await click('talk');await page.getByText('原始内容a').waitFor();
  await page.waitForTimeout(80);assert.ok(disk.get('a').messages);
  const first=await page.locator('.bubble').first().elementHandle();
  seq=1;await page.evaluate(()=>window.pauseOrbit(false));await page.getByText('新增a1').waitFor();
  assert.ok(await first.evaluate(n=>n.isConnected));
  assert.deepEqual(seen.at(-1).sections,['messages']);
  blocked=true;
  await page.reload();await click('talk');
  await page.getByText('新增a1').waitFor();await page.getByText(/缓存内容/).waitFor();
  assert.ok(await page.locator('#submit').isDisabled());
  blocked=false;await page.getByText(/缓存内容/).waitFor({state:'hidden'});
  assert.equal(seen.at(-1).id,'a');assert.ok(!seen.at(-1).sections.includes('messages'));
  lost=true;seq=2;await page.fill('#message','我的草稿');
  await page.evaluate(()=>window.pauseOrbit(false));await page.getByText('新增a2').waitFor();
  assert.equal(await page.inputValue('#message'),'我的草稿');
  assert.deepEqual(seen.at(-1).since,{});
  await click('back');await click('connect');await click('otaCheck');
  await page.getByText('发现新版本 9.0.0').waitFor();
  assert.equal(await page.locator('#updates img').count(),0);
  await click('otaDownload');await click('otaInstall');await page.getByText(/授权 Orbit 安装/).waitFor();
  await page.evaluate(()=>window.otaFinished('0.10.1','9.0.0'));
  await page.getByText(/本次更新未完成，当前安装 0.10.1/).waitFor();
  await page.evaluate(()=>window.otaFinished('9.0.0','9.0.0'));
  await page.getByText('已安装 9.0.0').waitFor();
  await click('clearCache');await page.getByText(/对话缓存已清除/).waitFor();assert.equal(disk.size,0);
  assert.deepEqual(errors,[]);console.log('Cold offline display, delta, DOM reuse, recovery, drafts, OTA UI and clearing passed');
 }finally{blocked=false;await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
