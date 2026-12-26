// Exercise only local HTML, fonts, modules and a simulated public catalogue.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const {chromium}=createRequire(import.meta.url)('playwright-core');
const browser=await chromium.launch({channel:process.argv.includes('--edge')?'msedge':'chrome'});
try {
  const catalogue=JSON.parse(readFileSync('src/pub-snapshot.json'));
  const exam=catalogue.services.find(s=>s.id==='exam');
  for(const lang of ['en','hi']) exam[lang]+=' (RPSC,RSSB,SSC,UPSC,REET,CTET,IBPS,RRB,NTA,NEET,JEE)';
  exam.docs.push({en:'candidate Photo',hi:'अभ्यर्थी की फोटो',kind:'image',opt:false},
    {en:'candidate signature',hi:'अभ्यर्थी के हस्ताक्षर',kind:'signature',opt:false});
  catalogue.services.find(s=>s.id==='pan').fee=200;
  catalogue.shop.visits.on=true; // Include the fifth navigation item at 320 px.
  for (const hi of [false,true]) {
    const page=await browser.newPage({serviceWorkers:'block',viewport:{width:1024,height:576}});
    const unexpected=[], lookups=[];
    await page.addInitScript(()=>Object.defineProperty(navigator,'doNotTrack',{value:'1'}));
    page.on('pageerror',e=>unexpected.push(e.message));
    page.setDefaultTimeout(5000);
    const gate=Promise.withResolvers();
    let loads=0;
    await page.route('**/*',async route=>{
      const request=route.request(),url=new URL(request.url());
      if(request.method()==='POST'){
        const fn=request.postDataJSON().fn;
        if(fn==='getRequest'){
          lookups.push(request.postDataJSON().a);
          return route.fulfill({json:{e:'NOTFOUND'},headers:{'access-control-allow-origin':'*'}});
        }
        if(fn!=='getPublic'){unexpected.push(fn);return route.abort();}
        if(++loads===1){await gate.promise;return route.abort();}
        return route.fulfill({json:{v:catalogue},headers:{'access-control-allow-origin':'*'}});
      }
      if(url.origin==='https://portal.test' && /^\/(index\.html|src\/features\/[a-f0-9]+\/\w+\.js|fonts\/[\w.-]+\.woff2)$/.test(url.pathname))
        return route.fulfill({path:'.'+url.pathname});
      return route.abort();
    });
    await page.goto('https://portal.test/index.html');
    await page.waitForSelector('#sgrid [role=status]');
    if(hi) await page.click('header [data-act=lang]');
    assert.match(await page.innerText('#sgrid'),hi?/जाँच/:/Checking/);
    assert.equal(await page.locator('[data-act=svc]').count(),0);
    gate.resolve();
    await page.waitForSelector('#sgrid [role=alert]');
    assert.equal(await page.locator('[data-act=svc]').count(),0);
    await page.click('[data-act=retryCatalogue]');
    assert.match(await page.innerText('#sgrid [data-arg=pan]'),/200/);
    const invalid=async (id,match)=>{
      await page.click('[data-act=track]');
      assert.match(await page.innerText('#trackError'),match);
      assert.ok(await page.locator(id).evaluate(el=>el===document.activeElement &&
        el.getAttribute('aria-invalid')==='true' && el.getAttribute('aria-describedby')==='trackError'));
      assert.equal(await page.locator('#toast.on').count(),0);
    };
    await invalid('#tid',hi?/आवेदन संख्या/:/request ID/);
    await page.fill('#tid','MC-');
    await invalid('#tid',hi?/आवेदन संख्या/:/request ID/);
    await page.fill('#tid','MC 1001');
    await invalid('#tmob',hi?/मोबाइल/:/mobile/);
    await page.fill('#tmob','123');
    await invalid('#tmob',hi?/मोबाइल/:/mobile/);
    await page.fill('#tmob','+91 90000 00001');
    await invalid('#tkey',hi?/कोड/:/code/);
    await page.fill('#tkey','123');
    await page.press('#tkey','Enter');
    assert.match(await page.innerText('#trackError'),hi?/कोड/:/code/);
    await page.fill('#tkey','123456');
    assert.equal(await page.locator('#trackError,[aria-invalid=true]').count(),0);
    assert.deepEqual(lookups,[]);
    await page.click('[data-act=track]');
    await page.waitForSelector('#toast.on');
    assert.match(await page.innerText('#toast'),hi?/आवेदन नहीं मिला/:/No request found/);
    assert.deepEqual(lookups,[['MC-1001','9000000001','123456']]);
    const card=page.locator('#sgrid [data-arg=exam]');
    assert.match(await card.innerText(),hi?/5 ज़रूरी · 2 वैकल्पिक/:/5 required · 2 optional/);
    assert.ok(await card.locator('b').evaluate(el=>el.scrollWidth<=el.clientWidth+1));
    await card.click();
    await page.waitForSelector('.docrow');
    assert.equal(await page.locator('.docrow').count(),7);
    assert.equal(await page.locator('.docrow .opt').count(),2);
    assert.equal(await page.locator('.docrow .required').count(),5);
    assert.match(await page.locator('[data-slot="5"] .required').innerText(),hi?/ज़रूरी/:/Required/);
    assert.match(await page.locator('[data-slot="6"] .required').innerText(),hi?/ज़रूरी/:/Required/);
    for (const [width,height] of [[1024,576],[360,480],[320,440]]) {
      await page.setViewportSize({width,height});
      await page.click('[data-act=drawDoc][data-arg="1"]');
      const sizes=await page.locator('#modal .box').evaluate(box=>[box.clientWidth,box.scrollWidth]);
      assert.ok(sizes[1]<=sizes[0]+1,JSON.stringify({width,height,sizes}));
      assert.ok(await page.locator('#dsig').evaluate(el=>{
        const rect=el.getBoundingClientRect(), box=el.closest('.box').getBoundingClientRect();
        return rect.width>200 && rect.left>=box.left && rect.right<=box.right && box.right<=innerWidth;
      }));
      await page.click('#modal [data-act=clearDsig]');
      await page.click('#modal [data-act=closeModal]');
      const overlap=await page.evaluate(()=>{
        const chat=document.querySelector('#chatfab').getBoundingClientRect();
        const button=document.querySelector('[data-act=drawDoc]');
        button.scrollIntoView({block:'center',behavior:'instant'});
        const doc=document.querySelector('[data-slot="1"] .dbtns').getBoundingClientRect();
        return chat.left<doc.right && chat.right>doc.left && chat.top<doc.bottom && chat.bottom>doc.top;
      });
      assert.equal(overlap,false);
      if(width<761) assert.ok(await page.evaluate(()=>{
        const chat=document.querySelector('#chatfab'), rect=chat.getBoundingClientRect();
        const nav=document.querySelector('#bnav'), bar=document.querySelector('.actionbar');
        return rect.top>=nav.getBoundingClientRect().top && rect.top>=bar.getBoundingClientRect().bottom &&
          [...nav.children].every(el=>el.getBoundingClientRect().right<=rect.left) &&
          document.elementFromPoint(rect.left+20,rect.top+20).closest('button')===chat &&
          document.documentElement.scrollWidth<=innerWidth;
      }));
    }
    await page.click('#chatfab');
    await page.waitForSelector('#chatbox');
    await page.click('[data-act=chatClose]');
    await page.waitForSelector('#chatfab');
    assert.deepEqual(unexpected,[]);
    console.log('PASS delayed catalogue, retry, Track validation, seven exam rows, signature dialog and chat',hi?'hi':'en');
    await page.close();
  }
} finally {await browser.close()}
