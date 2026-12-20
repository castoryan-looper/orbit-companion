const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(10000);
  await page.addInitScript(()=>{
    window.records=[];window.paired=false;window.sent=[];
    window.Orbit={call(id,act,raw){
      const args=JSON.parse(raw);
      window.records.push(act);
      let reply={};
      if(act==='pair')window.paired=true;
      if(act==='state')reply={paired:window.paired};
      if(act==='forget')window.paired=false;
      if(act==='send'){window.sent.push(args);reply={message:'已收到'};}
      if(act==='sync'){
        reply={host:'PC',shared:false,version:args.id+'v'+window.sent.length,
          tasks:[{id:'one',title:'手机测试',project:'测试项目',status:'recent',summary:'<img src=x onerror=alert(1)>',updated:Math.floor(Date.now()/1000)}]};
        if(args.id)reply.detail={revision:'r',status:'recent',detached:true,actions:['queue'],queue:window.sent.map(x=>x.text),
            results:[],timeline:[{type:'agent',text:'你好，世界！'}]};
        if(args.version===reply.version)reply={unchanged:true};
        reply.network=window.records.filter(x=>x==='sync').length===1?'LAN':'Tailscale';
        reply.routeDiscovered=reply.network==='LAN';
      }
      setTimeout(()=>window.receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(reply))))),15);
    }};
  });
  await page.goto(pathToFileURL(resolve('app/src/main/assets/index.html')).href);
  const click=a=>page.locator('[data-act="'+a+'"]').first().click();
  await click('connect');await click('manual');await page.fill('#code','fixture');await click('pair');
  await page.locator('.recents').waitFor();await click('home');
  await page.locator('.card').first().waitFor();
  await page.locator('.connection',{hasText:'Tailscale'}).waitFor();
  assert.equal(await page.locator('.card').count(),1);
  assert.equal(await page.locator('img').count(),0);
  await click('open');await click('compose');
  assert.equal(await page.locator('.modes button').count(),1);
  await page.fill('#message','继续做小屏适配');await click('send');
  await page.locator('.pending').waitFor();
  assert.match(await page.locator('.pending').innerText(),/继续做小屏适配/);
  const sent=await page.evaluate(()=>window.sent);
  assert.equal(sent.length,1);assert.equal(sent[0].mode,'queue');assert.equal(sent[0].revision,'r');
  await click('back');
  await page.evaluate(()=>{
    const orig=window.Orbit.call;
    window.fault='';window.revision=0;
    window.Orbit.call=(id,act,raw)=>{
      if(act!=='sync')return orig(id,act,raw);
      const args=JSON.parse(raw),updated=Math.floor(Date.now()/1000);
      const task=(key,title,status,projectId='game')=>({id:key,title,updated,projectId,project:projectId?'模拟项目':'未归入项目',status,summary:'进度'});
      const tasks=[task('one','地图制作','running'),task('two','地图检查','done'),task('three','另一个任务','done','')];
      if(window.revision>0)tasks.push(task('four','地图预览','running'));
      const reply={network:'Tailscale',tasks,version:String(++window.revision)};
      if(args.id)reply.detail={revision:'turn-'+args.id,queue:[],actions:['queue'],results:[],timeline:[{type:'agent',text:'内容 '+args.id}]};
      if(window.fault==='partial'){delete reply.detail;reply.detailError=true}
      if(window.fault==='archived')reply.tasks=tasks.filter(t=>t.id!==args.id&&t.id!=='one');
      if(window.fault==='offline')reply.error='模拟离线';
      setTimeout(()=>window.receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(reply))))),args.id==='one'?180:18);
    };
  });
  await click('refresh');await page.locator('.card[data-id="two"]').waitFor();
  await click('foldAll');assert.equal(await page.locator('.card').count(),0);
  await page.locator('.group[data-id=""]').click();assert.equal(await page.locator('.card').count(),1);
  await click('search');await page.fill('#q','地图');
  await page.evaluate(()=>{window.pauseOrbit(true);window.pauseOrbit(false)});
  await page.locator('.card[data-id="four"]').waitFor();
  assert.equal(await page.locator('.card').count(),3);
  assert.ok(await page.evaluate(()=>document.activeElement.id==='q'&&document.activeElement.value==='地图'));
  await page.evaluate(()=>{window.fault='offline'});await click('refresh');await page.locator('.warning').waitFor();
  assert.equal(await page.locator('.card').count(),3);
  await page.evaluate(()=>{window.fault=''});await click('refresh');await page.locator('.warning').waitFor({state:'detached'});
  await click('search');await page.locator('.card[data-id="one"]').click();
  await click('next');await page.locator('.event',{hasText:'内容 four'}).waitFor();
  assert.equal(await page.locator('.event',{hasText:'内容 one'}).count(),0);
  await page.evaluate(()=>{window.fault='partial'});await click('refresh');
  await page.getByText('详情暂时无法读取').waitFor();
  assert.ok(await page.locator('[data-act="compose"]').isDisabled());
  await page.evaluate(()=>{window.fault=''});await click('refresh');
  await page.locator('.event',{hasText:'内容 four'}).waitFor();
  await click('prev');await page.locator('.event',{hasText:'内容 one'}).waitFor();
  await page.evaluate(()=>{window.fault='archived'});await click('refresh');
  await page.locator('.group').first().waitFor();assert.equal(await page.locator('.card[data-id="one"]').count(),0);
  assert.equal(await page.evaluate(()=>window.sent.length),1);
  await click('connect');await click('forget');await click('reset');
  await page.locator('.recents').waitFor();await click('home');
  await page.locator('.card').first().waitFor();
  assert.equal(await page.locator('.card').count(),5);
  assert.deepEqual(errors,[]);
  console.log('Simulated Android JS bridge: pair, UTF-8, sync, escape, detached queue and forget passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
