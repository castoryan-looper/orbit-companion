const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const {pathToFileURL}=require('node:url');
const {resolve}=require('node:path');
const assert=require('node:assert/strict');
const url=pathToFileURL(resolve(process.argv[2]||'app/src/main/assets/index.html')).href;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true,args:['--disable-background-networking','--disable-component-update']});
 try {
  for(const [width,height] of [[390,844],[320,690],[480,820],[720,640]]){
   const page=await browser.newPage({viewport:{width,height},isMobile:true,hasTouch:true,deviceScaleFactor:1});
   const errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
   page.setDefaultTimeout(3500);
   const act=(a)=>page.locator('[data-act="'+a+'"]').first().click();
   const shot=async name=>{
     if(width===390 || (width===320&&name==='home'))await page.screenshot({path:'build/'+name+width+'.png'});
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true,'overflow '+name);
   };
   await page.goto(url);
   await shot('landing');assert.equal(await page.locator('#message').count(),1);
   await act('projects');await page.locator('[data-act="project"]').nth(1).click();
   await page.fill('#message','这里是新对话草稿');await act('home');await act('chat');
   assert.equal(await page.inputValue('#message'),'这里是新对话草稿');
   await page.fill('#message','');await act('home');
   await shot('home');assert.deepEqual(errors,[]);assert.equal(await page.locator('.card').count(),5);
   assert.equal(await page.locator('.project').count(),4);
   await act('foldAll');assert.equal(await page.locator('.card').count(),0);
   await act('fold');assert.equal(await page.locator('.card').count(),2);
   await act('search');await page.fill('#q','访谈');assert.equal(await page.locator('.card').count(),1);
   await page.fill('#q','商城 App');assert.equal(await page.locator('.card').count(),2);
   await act('search');
   await act('watch');await act('watching');
   assert.equal(await page.locator('.card').count(),1);await act('home');
   await page.locator('.filters button').nth(1).click();
   assert.equal(await page.locator('.card').count(),2);
   await page.locator('.filters button').nth(2).click();
   assert.equal(await page.locator('.card').count(),1);
   await page.locator('.filters button').nth(3).click();
   assert.equal(await page.locator('.dormant .card').count(),1);
   await act('filter');await page.locator('.attention').click();
   assert.equal(await page.locator('.card').count(),1);
   await act('open');await shot('detail');
   await page.locator('[data-id="execution"]').click();assert.equal(await page.locator('.event.agent').count(),0);
   await page.locator('[data-id="ideas"]').click();
   await act('compose');await shot('compose');await act('quick');await act('send');
   assert.match(await page.locator('.event').first().innerText(),/先给我看预览/);
   await act('back');await act('filter');await page.locator('.card[data-id="a"]').click();
   await page.locator('[data-id="execution"]').click();await shot('execution');
   assert.ok(await page.locator('.event.file').count());
   await page.locator('[data-id="results"]').click();await act('view');await shot('preview');await act('review');
   assert.match(await page.locator('.artifact').first().innerText(),/已核对/);
   await act('next'); assert.equal(await page.locator('.tabs .active').getAttribute('data-id'),'results');
   await act('back');await act('library');await shot('library');
   await act('connect');await act('slow');await shot('pair');
   await act('manual');await act('close');await act('home');
   await act('chat');await page.fill('#message','帮我看看这个页面');await act('send');
   assert.match(await page.locator('.bubble.user').first().innerText(),/帮我看看这个页面/);
   await act('progress');await act('back');await act('new');assert.equal(await page.inputValue('#message'),'');
   assert.deepEqual(errors,[]);
   await page.close();console.log('UI',width,'passed');
  }
 } finally{await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1});
