const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const {createServer}=require('node:http');
const assert=require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
 const {suggestionPage}=await import('../bridge/suggestions.mjs');
 let transfer,origin;
 const desktop=createServer((req,res)=>{
   origin=req.headers.origin;
   suggestionPage(req,res,'/control',{
    async suggestionChoices(){return [{id:'one',revision:'r',project:'<input>',title:'测试"项'}]},
    async shareSuggestion(id,rev,text){transfer={id,rev,text}}
   },()=>true);
 });
 try{
   await new Promise(r=>desktop.listen(0,'127.0.0.1',r));
   const base='http://127.0.0.1:'+desktop.address().port;
   const web=await browser.newPage();
   await web.goto(base+'/control/suggest');
   assert.equal(await web.locator('input').count(),0);
   await web.selectOption('select',{index:1});
   await web.fill('textarea','建议 <a> & emoji 👋');
   await web.click('button');await web.getByText(/建议已就绪/).waitFor();
   assert.equal(origin,base);
   assert.deepEqual(transfer,{id:'one',rev:'r',text:'建议 <a> & emoji 👋'});
   await web.close();
   console.log('Desktop local form, UTF-8, origin and escaping passed');
   for(const width of [320,390]){
     const page=await browser.newPage({viewport:{width,height:800},isMobile:true});
     const errors=[];
     page.on('pageerror',e=>errors.push(e.message));page.setDefaultTimeout(6000);
     await page.addInitScript(()=>{
       Object.assign(window,{hint:null,rev:'r',phase:'done',line:[],sent:[],calls:[],testTranscript:'采用 建议。',simulateOffline:false});
       const receive=(id,v,ms=12)=>setTimeout(()=>window.receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(v))))),ms);
       window.Orbit={call(id,act,raw){

         const args=JSON.parse(raw);
         if(act==='state')return receive(id,{paired:true,edge:true,offlineSpeech:true});
         if(act==='nextIntent'){calls.push(args);return receive(id,{intent:'C'},440)}
         if(act==='send'){sent.push(args);return receive(id,{message:'已送达'})}
         if(act==='voice')return receive(id,{text:window.testTranscript});
         if(act==='gallery')return receive(id,{images:['data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+sA9sAAAAASUVORK5CYII=']});
         if(act!=='sync')throw Error(act);
         if(simulateOffline)return receive(id,{error:'offline'});
         const now=Math.floor(Date.now()/1000);
         const tasks=['one','two'].map((id,i)=>({id,title:i?'另一个任务':'山地赛道地图',status:phase,project:'可视化',updated:now-i,summary:'已完成'}));
         const timeline=[{type:'answer',text:rev==='r'?'已完成路线整理，提供了弯道分布和海拔信息。':'已完成第一阶段的材料整理。'},{type:'user',text:'整理赛车路线的数据。'}];
         const detail=args.id?{revision:rev,status:phase,actions:phase==='done'?['continue','queue']:['queue'],results:[],timeline,queue:line,suggestion:hint}:null;
         const version=JSON.stringify([args.id,rev,hint,phase,line,args.chat]);
         return receive(id,args.version===version?{unchanged:true}:{models:[{name:'GPT-6.3-Astra',id:'model',efforts:['low','medium','high','xhigh'],standard:'medium',images:true,preferred:true}],network:'LAN',tasks,detail:detail&&{...detail,model:'model',effort:'xhigh'},version});
       }};
     });
     await page.goto(pathToFileURL(resolve('app/src/main/assets/index.html')).href);
     const click=a=>page.locator('[data-act="'+a+'"]').first().click();
     const update=async data=>{await page.evaluate(d=>{Object.assign(window,d);window.pauseOrbit(false)},data);await page.waitForTimeout(95)};
     const hint=page.locator('#suggestion'),field=page.locator('#message');
     const text=async()=>hint.locator('span').innerText();
     const value=async()=>field.inputValue();
     await click('talk');
     await hint.waitFor();
     assert.ok((await hint.innerText()).includes('本机建议'));
     assert.ok((await text()).includes('地图'));
     assert.equal(await page.evaluate(()=>calls.length),0);
     assert.ok(await page.locator('#submit').isDisabled());
     const fromPC={revision:'r',source:'desktop',text:'把赛道上坡度最大的三个弯道标在图上，给我看预览。'};
     await update({hint:fromPC});assert.equal(await text(),fromPC.text);
     await page.screenshot({path:'build/suggestion-phone.png'});
     assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
     await field.focus();await page.keyboard.press('Tab');assert.equal(await value(),fromPC.text);assert.ok(await hint.isHidden());
     await field.fill('我的草稿');
     await update({hint:{...fromPC,source:'codex',text:'<img src=x> 提示'}});
     assert.equal(await value(),'我的草稿');assert.ok(await hint.isHidden());
     await field.fill('');await hint.waitFor();assert.equal(await hint.locator('img').count(),0);
     await hint.click();assert.equal(await value(),'<img src=x> 提示');
     await field.fill('');await click('voice');await page.waitForTimeout(180);assert.equal(await value(),'<img src=x> 提示');
     await field.fill('旧草稿');await click('voice');await page.waitForTimeout(100);assert.ok((await value()).includes('采用 建议。'));
     await field.fill('');await click('attach');await click('gallery');await page.waitForTimeout(100);assert.ok(await hint.isHidden());await click('remove');await hint.waitFor();
     await update({line:['排队中']});assert.ok(await hint.isHidden());
     await update({line:[],phase:'running'});assert.ok(await hint.isHidden());
     await update({phase:'done',rev:'r2'});assert.ok(await hint.isHidden());
     await page.waitForFunction(()=>calls.length===1);
     assert.deepEqual(await page.evaluate(()=>Object.keys(calls[0]).sort()),['answer','title']);
     await hint.waitFor();assert.ok(!(await text()).includes('失败'));
     await update({rev:'r2new',hint:null});
     await page.waitForFunction(()=>calls.length===2);
     await update({hint:{...fromPC,revision:'r2new',text:'当轮建议'}});
     await page.waitForTimeout(540);assert.equal(await text(),'当轮建议');
     await update({simulateOffline:true});assert.ok(await hint.isHidden());
     await update({simulateOffline:false});await hint.waitFor();
     await click('progress');await click('compose');await hint.waitFor();
     await page.locator('#effortSelect').click();await page.locator('#modelLayer [data-act="choosePref"][data-id="high"]').click();
     assert.equal(await page.locator('#modelSelect').getAttribute('value'),'model');
     await update({hint:{...fromPC,revision:'r2new',text:'面板建议'}});
     assert.equal(await text(),'面板建议');await hint.click();assert.equal(await value(),'面板建议');
     await page.locator('#modelSelect').click();await page.locator('#modelLayer [data-act="choosePref"][data-id=""]').click();
     await field.fill('');await update({phase:'running',rev:'r3'});assert.equal(await page.locator('.sheet').count(),0);
     await update({phase:'done',rev:'r4',hint:null});
     await page.evaluate(()=>window.backOrbit());
     await page.waitForFunction(()=>calls.length===3);
     await click('back');
     await page.locator('[data-act=talk][data-id=two]').click();
     await page.waitForFunction(()=>calls.length===4);
     await update({hint:{...fromPC,revision:'r4',text:'任务二的建议'}});
     await page.waitForTimeout(650);assert.equal(await text(),'任务二的建议');
     await hint.click();assert.deepEqual(await page.evaluate(()=>sent),[]);
     await update({rev:'r5',hint:null});
     await click('send');assert.deepEqual(await page.evaluate(()=>sent),[]);
     assert.equal(await value(),'任务二的建议');
     await page.locator('#effortSelect').click();await page.locator('#modelLayer [data-act="choosePref"][data-id="low"]').click();
     await click('send');await page.waitForTimeout(120);assert.ok(await hint.isHidden());
     const sent=await page.evaluate(()=>window.sent);
     assert.equal(sent[0].model,'model');assert.equal(sent[0].effort,'low');
     assert.equal(sent.length,1);assert.equal(sent[0].revision,'r5');assert.equal(sent[0].id,'two');
     assert.deepEqual(errors,[]);
     await page.close();console.log('Turn scope, source precedence, typing, tab, tap, voice, gallery, compose, offline, switch, send passed',width);
   }
 }finally{desktop.close();await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
