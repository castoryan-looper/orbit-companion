const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const {Delta}=await import('../bridge/delta.mjs');
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
 const engines={primary:new Delta(),second:new Delta()};
 let tailCalls=0;
 let hold=false,offline=false,revoked=false,paired=false,removed=[],sent=[],failures=[],disk={};
 const updated=Math.floor(Date.now()/1000)-900;
 const hosts={primary:'Studio',second:'Notebook'};
 const device=key=>({key,cacheSession:key+'-session',cached:disk[key]?.index});
 const errors=[];
 try{
  const page=await browser.newPage({viewport:{width:360,height:780},isMobile:true,hasTouch:true});
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(5000);
  await page.exposeFunction('dispatch',async(action,args)=>{
    if(action==='connectTail'){tailCalls++;return {activeVpn:true}}
    if(action==='state')return {paired:true,devices:[device('primary'),...(paired?[device('second')]:[])]};
    if(action==='scan'){paired=true;return {paired:true,device:device('second')}}
    const k=args.computer;
    if(!hosts[k]||args.session&&args.session!==k+'-session'||args.id&&args.id!=='same')failures.push([action,args]);
    if(action==='forget'){removed.push(k);paired=false;delete disk[k];return {}}
    if(action==='cacheWrite'){
      disk[k]??={};
      if(args.tasks)disk[k].index={host:args.host,tasks:args.tasks,time:Date.now()/1000};
      if(args.thread)disk[k].thread=args.thread;
      return {ok:true};
    }
    if(action==='cacheRead')return {...disk[k]?.thread,ok:true};
    if(action==='send'){sent.push(args);return {id:'same',message:'ok'}}
    if(action!=='sync')return {};
    if(k==='second'){
      while(hold)await new Promise(done=>setTimeout(done,15));
      if(offline)return {error:'网络断开'};
      if(revoked)return {revoked:true,error:'已移除'};
    }
    const tasks=[{id:'same',title:'整理月度报告',projectId:'duplicate',project:'客户项目',status:'done',updated,summary:'报告初稿已整理'}];
    const detail=args.id?{revision:'rev',timeline:[],queue:[],actions:['continue'],results:[],status:'done',
      messages:[{role:'assistant',text:'来自 '+hosts[k]}]}:null;
    const models=[{id:k,name:'模型 '+hosts[k],efforts:['low','high'],standard:'low',images:true,preferred:true}];
    const usage=args.withUsage?{updated:updated+600,limits:[{name:'Codex',plan:'pro',windows:[{remaining:k==='primary'?61:23,minutes:10080,resetsAt:updated+7200}]}]}:undefined;
    return engines[k].encode({host:hosts[k],tasks,detail,models,usage,version:args.id+k+Boolean(usage),projects:[{id:'dup',name:'项目 '+hosts[k]}]},args);
  });
  await page.addInitScript(()=>{window.Orbit={call(id,a,s){window.dispatch(a,JSON.parse(s)).then(r=>window.receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(r))))))}}});
  const tap=selector=>page.locator(selector).first().tap();
  const act=(a,k)=>tap('[data-act="'+a+'"]'+(k===undefined?'':'[data-id="'+k+'"]'));
  await page.goto(pathToFileURL(resolve(process.argv[2]||'app/src/main/assets/index.html')).href);
  await page.locator('.recents').waitFor();
  await page.fill('#message','主机草稿');await act('connect');
  assert.equal(tailCalls,0);
  await act('autoTail');await page.waitForSelector('[data-act="autoTail"][aria-checked="true"]');
  assert.equal(tailCalls,1);
  await page.reload();await page.waitForTimeout(1200);
  assert.equal(tailCalls,2);
  await act('connect');await act('autoTail');await act('connectTail');
  await page.waitForTimeout(200);assert.equal(tailCalls,3);
  await act('chat');await page.fill('#message','主机草稿');await act('connect');await act('scan');
  await page.locator('.card').nth(1).waitFor();
  assert.equal(await page.locator('.group').count(),2);
  await page.screenshot({path:'build/computers.png'});
  await act('scope','second');assert.equal(await page.locator('.card').count(),1);
  await act('open','second:same');await act('talk');
  await page.getByText('来自 Notebook').waitFor();
  await page.fill('#message','只给笔记本');await act('send');
  await page.waitForFunction(()=>document.querySelector('#message')?.value==='');
  assert.equal(sent[0].computer,'second');assert.equal(sent[0].id,'same');
  await act('new');assert.equal(await page.inputValue('#message'),'主机草稿');
  await act('targets');await act('setTarget','second');assert.equal(await page.inputValue('#message'),'');
  await act('projects');await page.getByText('项目 Notebook').waitFor();await act('project','dup');
  await tap('#modelSelect');await act('choosePref','second');await page.fill('#message','新任务');
  await act('send');await page.getByText('来自 Notebook').waitFor();
  assert.deepEqual(sent.map(x=>[x.computer,x.id,x.mode]),[['second','same','continue'],['second','','new']]);
  assert.equal(sent[1].projectId,'dup');assert.equal(sent[1].model,'second');
  await act('new');await act('talk','primary:same');await page.getByText('来自 Studio').waitFor();
  assert.equal(await page.getByText('来自 Notebook').count(),0);
  assert.equal(disk.second.thread.messages.value[0].text,'来自 Notebook');
  hold=true;await page.reload();
  await act('home');await page.getByText('1/2 台在线').waitFor();
  await act('open','primary:same');await act('talk');await page.getByText('来自 Studio').waitFor();
  await page.fill('#message','正常操作');await page.locator('#submit:enabled').waitFor();
  offline=true;hold=false;
  await act('new');await act('talk','second:same');await page.getByText('来自 Notebook').waitFor();
  await page.fill('#message','不可转发');assert.ok(await page.locator('#submit').isDisabled());
  assert.equal(sent.length,2);
  offline=false;await page.evaluate(()=>window.pauseOrbit(false));
  await page.locator('#submit:enabled').waitFor();
  await act('new');await act('connect');
  await page.locator('.quota',{hasText:'Studio'}).getByText('剩余 61%').waitFor();
  await page.locator('.quota',{hasText:'Notebook'}).getByText('剩余 23%').waitFor();
  await act('manage','second');await act('forget','second');await act('reset');
  await page.locator('[data-act="manage"][data-id="second"]').waitFor({state:'detached'});
  assert.deepEqual(removed,['second']);assert.ok(disk.primary.thread);
  await act('scan');await page.locator('.card').nth(1).waitFor();
  revoked=true;await act('refresh');await page.locator('.card').nth(1).waitFor({state:'detached'});
  await act('open','primary:same');await act('talk');await page.getByText('来自 Studio').waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  assert.deepEqual(failures,[]);assert.deepEqual(errors,[]);
  console.log('Two machines, identical project/thread ids, target, draft, delta, slow peer, offline read, forget and revoke passed');
 }finally{hold=false;await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
