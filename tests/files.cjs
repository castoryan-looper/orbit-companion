const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const assert=require('node:assert/strict');
const url=require('node:url').pathToFileURL(require('node:path').resolve('app/src/main/assets/index.html')).href;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  const p=await browser.newPage({viewport:{width:320,height:740},isMobile:true});p.setDefaultTimeout(4000);
  p.on('pageerror',e=>console.error(e));
  await p.addInitScript(()=>{
    const files=['video','image','pdf','file'].map(kind=>({key:kind,kind,size:500000,name:kind+' < & demo'}));
    window.opened=[];
    window.Orbit={call(id,a,raw){
      const req=JSON.parse(raw);
      const detail={status:'done',revision:'turn',actions:['continue'],queue:[],messages:[{role:'assistant',text:'**完成**',files}],timeline:[],results:[{type:'answer',title:'回复',key:'a',text:'完成',files}]};
      const value=a==='state'?{paired:true,devices:[{key:'primary'}]}:a==='sync'?{version:'2',network:'LAN',tasks:[{id:'t',updated:1700000000,status:'done',title:'测试',project:'项目'}],detail:req.id?detail:null}:a==='fileThumb'?{src:'data:image/jpeg;base64,AAA'}:{};
      if(a==='viewFile')opened.push(req);
      setTimeout(()=>receive(id,btoa(unescape(encodeURIComponent(JSON.stringify(value))))),10);
    }};
  });
  await p.goto(url);const click=a=>p.locator('[data-act="'+a+'"]').first().click();
  await click('talk');await p.locator('.orbitFile img').first().waitFor();
  assert.equal(await p.locator('.orbitFile').count(),4);
  for(const card of await p.locator('.orbitFile').all())await card.click();
  assert.deepEqual(await p.evaluate(()=>opened.map(r=>[r.computer,r.id,r.kind])),['video','image','pdf','file'].map(k=>['primary','t',k]));
  assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await click('progress');await p.locator('[data-id="results"]').first().click();
  assert.equal(await p.locator('.orbitFile').count(),4);await click('view');
  assert.equal(await p.locator('.reader .orbitFile').count(),4);
  console.log('File thumbnails, origin binding, preview cards and layout passed');
 }finally{await browser.close()}
})()
