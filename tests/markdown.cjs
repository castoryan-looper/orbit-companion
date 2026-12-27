const {chromium}=require(process.env.PLAYWRIGHT_DIR||'playwright-core');
const assert=require('node:assert/strict');
const url=require('node:url').pathToFileURL(require('node:path').resolve('app/src/main/assets/index.html')).href;
(async()=>{
 const browser=await chromium.launch({channel:'chrome',headless:true});
 try{
  for(const width of [320,390]){
   const page=await browser.newPage({viewport:{width,height:760},isMobile:true});
   await page.goto(url);
   const result=await page.evaluate(()=>{
     const text=['## 报告','','**完成** 与 `code`','','- [x] 第一项','- 第二项','','| A | B | C | D |','|---|---|---|---|','| 1 | 2 | 3 | 4 |','','~~~js','a < b && '+ 'x'.repeat(150),'~~~','','[文档](https://example.org/) [坏链接](javascript:alert(1))','<img src=x onerror=alert(2)>'].join('\n');
     const el=document.querySelector('#chatStream');
     el.className='thread';el.innerHTML='<div class="bubble reply">'+window.orbitMarkdown(text)+'</div>';
     return [el.querySelectorAll('h2,strong,li,table,pre code').length,el.querySelectorAll('a').length,el.querySelectorAll('script,img,button').length,el.scrollWidth<=el.clientWidth,el.querySelector('pre').innerText.startsWith('a < b &&'),el.innerText.includes('☑')];
   });
   assert.deepEqual(result,[6,1,0,true,true,true]);console.log('Markdown',width,'ok');
  }
 }finally{await browser.close()}
})()
