const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
 try{
  const page=await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(9000);
  await page.addInitScript(()=>{
    const tasks=[],sent=window.sent=[];
    let mic,version=0;
    const reply=(id,data)=>window.receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(data)))));
    window.Orbit={call(id,action,s){
      const a=JSON.parse(s);
      let result={};
      if(action==='state')result.paired=true;
      if(action==='sync'){
        result={network:'Tailscale',projects:[{id:'project-a',name:'设计评审'}],tasks,version:String(++version)};
        result.models=[{id:'alpha',name:'模型 A',preferred:true,standard:'high',efforts:['low','high'],images:true},
          {id:'beta',name:'模型 B',standard:'medium',efforts:['medium','xhigh'],images:true}];
        if(a.id)result.detail={model:'beta',effort:'xhigh',actions:['steer','queue'],revision:'r1',timeline:[{type:'agent',text:'正在检查图片'}],messages:[{role:'user',text:sent[0].text,photos:[{source:sent[0].nonce+':0',key:'photo1'}]},{role:'assistant',text:'已收到参考图。'}],results:[],queue:[]};
      }
      if(['gallery','camera','clipboard'].includes(action)){
        const c=document.createElement('canvas');c.width=c.height=99;
        const ctx=c.getContext('2d');ctx.fillStyle='#bdd4ee';ctx.fillRect(0,0,99,99);
        result.images=[c.toDataURL('image/jpeg')];
      }
      if(action==='voice'){mic=id;setTimeout(()=>window.micLevel(73,1),40);return}
      if(action==='voiceCancel')reply(mic,{});
      if(action==='voiceStop')reply(mic,{text:'请检查图片'});
      if(action==='send'){
        sent.push(a);
        if(a.mode==='new'){
          result.id='new-id';
          tasks.unshift({id:result.id,title:'设计检查',projectId:'project-a',project:'设计评审',status:'running',updated:Date.now()/1000,summary:'检查中'});
        }
        result.message='ok';
      }
      setTimeout(()=>reply(id,result),20);
    }};
  });
  await page.goto(pathToFileURL(resolve('app/src/main/assets/index.html')).href);
  const click=a=>page.locator('[data-act="'+a+'"]').first().click();
  await page.getByText('Tailscale').waitFor();
  assert.equal(await page.locator('#modelSelect').getAttribute('value'),'');
  await page.locator('#effortSelect').click();await page.locator('#modelLayer [data-act="choosePref"][data-id="high"]').click();
  assert.equal(await page.locator('#modelSelect').getAttribute('value'),'alpha');
  await page.locator('#modelSelect').click();await page.locator('#modelLayer [data-act="choosePref"][data-id="beta"]').click();
  assert.equal(await page.locator('#effortSelect').getAttribute('value'),'medium');
  await page.click('#effortSelect');assert.equal(await page.locator('#modelLayer [data-id=low]').count(),0);await click('dismissPicker');
  await page.locator('#effortSelect').click();await page.locator('#modelLayer [data-act="choosePref"][data-id="xhigh"]').click();
  await click('projects');await page.getByText('设计评审').click();
  await page.fill('#message','你好，');await click('voice');await click('voiceCancel');
  assert.equal(await page.inputValue('#message'),'你好，');
  await click('voice');await click('voiceStop');assert.equal(await page.inputValue('#message'),'你好，请检查图片');
  let n=0;
  for(const a of ['gallery','camera','clipboard']){await click('attach');await click(a);await page.locator('#pictures img').nth(n++).waitFor()}
  await page.locator('#pictures img').nth(2).waitFor();
  await click('zoom');await click('unzoom');await click('remove');
  assert.equal(await page.locator('#pictures img').count(),2);
  await page.evaluate(()=>{window.pauseOrbit(true);window.pauseOrbit(false)});
  await page.screenshot({path:'build/chatDraft.png'});
  await click('send');await page.locator('.bubble.reply').waitFor();
  await click('sentPhoto');await click('unzoom');
  const msg=await page.evaluate(()=>window.sent[0]);assert.equal(msg.images.length,2);
  assert.equal(msg.model,'beta');assert.equal(msg.effort,'xhigh');
  assert.equal(await page.locator('#modelSelect').count(),1);
  assert.equal(msg.mode,'new');assert.equal(msg.projectId,'project-a');assert.equal(msg.text,'你好，请检查图片');
  await click('chooseMode');await page.locator('[data-id="queue"]').click();
  await click('attach');await click('gallery');await page.locator('#pictures img').first().waitFor();await click('send');
  await page.waitForFunction(()=>window.sent.length===2);
  const q=await page.evaluate(()=>window.sent[1]);assert.equal(q.mode,'queue');assert.equal(q.images.length,1);assert.equal(q.id,'new-id');assert.equal(q.model,undefined);assert.equal(q.effort,undefined);
  await click('progress');await click('compose');await click('attach');await click('camera');
  await click('voice');await click('voiceStop');await click('send');
  await page.waitForFunction(()=>window.sent.length===3);
  const steer=await page.evaluate(()=>window.sent[2]);assert.equal(steer.model,undefined);assert.equal(steer.mode,'steer');assert.equal(steer.images.length,1);assert.equal(steer.text,'请检查图片');
  await click('back');await click('new');assert.equal(await page.inputValue('#message'),'');
  assert.deepEqual(errors,[]);
  console.log('Mixed voice, text, photo input, cancellation, remove, project selection, new chat and follow-ups passed');
 }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
