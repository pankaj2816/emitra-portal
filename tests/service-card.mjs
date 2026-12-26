// Local built page, local fonts and catalogue only.
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const browser=await chromium.launch({channel:process.argv.includes('--edge')?'msedge':'chrome',headless:true});
try {
  const page=await browser.newPage({serviceWorkers:'block'});
  page.setDefaultTimeout(5000);
  const catalogue=JSON.parse(readFileSync('src/pub-snapshot.json'));
  const exam=catalogue.services.find(s=>s.id==='exam');
  for(const lang of ['en','hi']) exam[lang]=exam[lang].split('(')[0]+'(RPSC,RSSB,SSC,UPSC,REET,CTET,IBPS,RRB,NTA,NEET,JEE)';
  catalogue.services.find(s=>s.id==='pan').fee=200;
  let release;
  const gate=new Promise(resolve=>{release=resolve});
  await page.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='script.google.com' && route.request().postDataJSON().fn==='getPublic')
      return gate.then(()=>route.fulfill({json:{v:catalogue},headers:{'access-control-allow-origin':'*'}}));
    if(url.origin==='https://portal.test' && /^\/(index\.html|catalogue-\w+\.json|src\/features\/[a-f0-9]+\/\w+\.js|fonts\/[\w.-]+\.woff2)$/.test(url.pathname))
      return route.fulfill({path:'.'+url.pathname});
    return route.abort();
  });
  await page.goto('https://portal.test/index.html');
  await page.waitForSelector('#sgrid [role=status]');
  await page.fill('#q','PAN');
  assert.equal(await page.locator('[data-act=svc]').count(),0);
  assert.doesNotMatch(await page.innerText('#sgrid'),/150/);
  release();
  await page.waitForFunction(()=>document.querySelector('#sgrid [data-arg=pan]')?.textContent.includes('200'));
  await page.fill('#q','');
  const title=page.locator('#sgrid [data-arg=exam] .sbody b');
  for(let i=0;i<2;i++){
    const lang=await page.locator('html').getAttribute('lang');
    assert.equal(await title.textContent(),exam[lang]);
    for(const width of [1024,320,360,390,1280]) for(const scale of [1,1.5]){
      await page.setViewportSize({width,height:width===1024?576:844});
      const fits=await title.evaluate(async (el,scale)=>{
        el.style.fontSize=scale===1?'':(17*scale)+'px';
        el.scrollIntoView();
        await document.fonts.ready;
        await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
        const card=el.closest('button').getBoundingClientRect();
        const range=document.createRange();
        range.selectNodeContents(el);
        return el.scrollWidth<=el.clientWidth+1 && [...range.getClientRects()].every(r=>
          r.left>=card.left && r.right<=card.right && r.top>=card.top && r.bottom<=card.bottom);
      },scale);
      assert.ok(fits,lang+' '+width+' '+scale);
    }
    const hi=lang==='hi';
    assert.match(await page.innerText('#sgrid [data-arg=exam] small'),hi?/3 ज़रूरी · 2 वैकल्पिक/:/3 required · 2 optional/);
    await page.setViewportSize({width:1024,height:576});
    await title.click();
    const notice=page.locator('#retention');
    assert.match(await notice.innerText(),hi?/30 दिन.*अधूरे आवेदन दुकान के हटाने तक/:/30 days.*Unfinished requests stay until the shop deletes them/);
    assert.ok(await notice.evaluate(el=>!!(el.compareDocumentPosition(document.querySelector('input[data-doc]')) & Node.DOCUMENT_POSITION_FOLLOWING)));
    assert.equal(await page.locator('.docrow .opt').count(),2);
    assert.equal(await page.isChecked('#csave'),false);
    const send=()=>page.locator('[data-act=submitReq]:visible').last().click();
    const checkError=async (selector,pattern)=>{
      await send();
      assert.match(await page.innerText('#formError'),pattern);
      assert.ok(await page.locator(selector).evaluate(el=>el===document.activeElement && el.getBoundingClientRect().top>=0 && el.getBoundingClientRect().top<innerHeight));
    };
    const image={name:'TEST-ONLY.png',mimeType:'image/png',buffer:await page.locator('#retention').screenshot()};
    const file=page.locator('input[data-doc="0"]:not([capture])');
    await file.setInputFiles(image);
    const remove=page.locator('[data-act=discardFile]');
    await remove.waitFor();
    assert.equal(await remove.innerText(),hi?'हटाएँ':'Remove');
    await remove.click();
    assert.equal(await page.locator('.docrow.done').count(),0);
    assert.match(await page.innerText('.actionbar'),/0\/3/);
    await checkError('#cm',hi?/मोबाइल/:/mobile/);
    await page.fill('#cm','123');
    await checkError('#cm',hi?/मोबाइल/:/mobile/);
    await page.fill('#cm','9000000001');
    assert.equal(await page.locator('#formError,[aria-invalid=true]').count(),0);
    await checkError('#cn',hi?/नाम/:/name/);
    await page.fill('#cn','TEST ONLY');
    await checkError('[data-slot="0"]',hi?/ज़रूरी/:/required/);
    for(const i of [0,1,2]){
      await page.locator('input[data-doc="'+i+'"]:not([capture])').setInputFiles(image);
      await page.waitForSelector('[data-slot="'+i+'"].done');
    }
    await checkError('#cok',hi?/सहमति/:/consent/);
    await remove.first().click();
    assert.equal(await page.locator('.docrow.done').count(),2);
    assert.equal(await page.inputValue('#cn'),'TEST ONLY');
    page.once('dialog',d=>d.accept());
    await page.locator('#app [data-act=home]').first().click();
    console.log('PASS long exam title, counts, retention, saving off, file removal and focused errors',lang);
    await page.locator('header [data-act=lang]').first().click();
  }
} finally {await browser.close()}
