// Built owner page with in-memory services. No network passthrough.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import vm from 'node:vm';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const read = path => readFileSync(path,'utf8');
const browser = await chromium.launch({channel:process.argv.includes('--edge')?'msedge':'chrome'});
try {
  for (const hi of [false,true]) {
    const page = await browser.newPage({serviceWorkers:'block',viewport:hi?{width:390,height:844}:{width:1024,height:576}});
    page.setDefaultTimeout(5000);
    const errors=[], calls=[], gates=new Map();
    const api=vm.runInNewContext(read('src/core.js')+'\n'+read('src/mock.js')+'\nconst {db}=mockDb(), c=db.cfg(); c.shop.adv=0; db.setCfg(c); makeCore(db)',{
      crypto,localStorage:{getItem:()=>null,setItem(){}}
    });
    api.createRequest({svc:'aadhaar',name:'Test',mobile:'9000000001',consent:true,
      docs:['Aadhaar card','Proof of address (bill or bank passbook)'].map(label=>({label,name:'test.png',data:'data:image/png;base64,AAAA'}))});
    const hold=fn=>{
      const {promise,resolve}=Promise.withResolvers();
      gates.set(fn,promise);
      return error=>{gates.delete(fn);resolve(error)};
    };
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.href==='https://portal.test/owner/') return route.fulfill({path:'owner/index.html'});
      if(url.hostname==='accounts.google.com') return route.fulfill({contentType:'text/javascript',body:
        "window.google={accounts:{id:{initialize(o){this.cb=o.callback},renderButton(el){el.innerHTML='<button>Test sign-in</button>';el.firstChild.onclick=()=>this.cb({credential:'test'})}}}}"});
      if(url.hostname!=='script.google.com'||req.method()!=='POST') return route.abort();
      const {fn,a}=req.postDataJSON();
      calls.push(fn);
      const error=await gates.get(fn);
      let json;
      try { json=error?{e:error}:{v:api[fn](...a)}; }
      catch(e){json={e:e.message}}
      return route.fulfill({headers:{'access-control-allow-origin':'*'},json});
    });
    await page.goto('https://portal.test/owner/');
    if(hi) await page.click('header [data-act=lang]');
    const account=hold('ownerStatus');
    await page.click('#gbtn button');
    const status='.logincard [role=status]', alert='.logincard [role=alert]';
    assert.match(await page.innerText(status),hi?/खाते/:/Checking owner/);
    account();
    const login='[data-act=login]';
    await page.fill('#pin','123456');
    const check=hold('ownerLogin');
    const sent=page.waitForRequest(req=>req.method()==='POST' && req.postDataJSON().fn==='ownerLogin');
    await page.press('#pin','Enter');
    assert.ok(await page.isDisabled(login));
    assert.match(await page.innerText(status),/PIN/);
    await page.dispatchEvent(login,'click');
    await page.dispatchEvent('#pin','keydown',{key:'Enter'});
    await sent;
    check('PIN');
    await page.waitForSelector(alert+':not(:empty)');
    assert.equal(calls.filter(x=>x==='ownerLogin').length,1);
    assert.match(await page.innerText(alert),hi?/गलत/:/Wrong/);
    assert.ok(await page.isEnabled(login));
    const boot=hold('ownerBoot');
    await page.click(login);
    await page.waitForFunction(()=>/dashboard|डैशबोर्ड/.test(document.querySelector('.logincard [role=status]')?.textContent));
    assert.equal(await page.getAttribute(login,'aria-busy'),'true');
    boot('NET');
    await page.waitForSelector(alert+':not(:empty)');
    assert.match(await page.innerText(alert),hi?/डैशबोर्ड/:/dashboard/);
    await page.click(login);
    const row='[data-act=oreq]';
    const open=hold('ownerGet');
    await page.click(row);
    assert.equal(await page.getAttribute(row,'aria-busy'),'true');
    assert.match(await page.innerText('.rlist [role=status]'),hi?/खुल रहा/:/Opening request/);
    await page.dispatchEvent(row,'click');
    open('NET');
    await page.waitForSelector('.rlist [role=alert]:not(:empty)');
    assert.equal(calls.filter(x=>x==='ownerGet').length,1);
    assert.ok(await page.isEnabled(row));
    const late=hold('ownerGet');
    await page.click(row);
    await page.locator('[data-act=ov][data-arg=services]:visible').first().click();
    late();
    await page.waitForSelector('#busy.on',{state:'hidden'});
    assert.equal(await page.locator('[data-arg=receive]').count(),0);
    await page.locator('[data-act=ov][data-arg=reqs]:visible').first().click();
    await page.click(row);
    await page.waitForSelector('[data-arg=receive]');
    assert.match(await page.innerText('.actcard'),hi?/ड्राफ़्ट/:/Saving a draft/);
    assert.equal(calls.includes('ownerAct'),false);
    const restore=hold('ownerBoot');
    await page.reload();
    await page.waitForFunction(()=>/dashboard|डैशबोर्ड/.test(document.querySelector('.logincard [role=status]')?.textContent));
    restore();
    await page.waitForSelector(row);
    assert.equal(calls.filter(x=>x==='ownerLogin').length,3);
    assert.deepEqual(errors,[]);
    await page.close();
    console.log('PASS owner status, duplicate suppression, retry, stale navigation and read-only opening',hi?'hi':'en');
  }
} finally {await browser.close()}
