// Isolated Chrome tests. No requests leave the test context.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const host = 'https://portal.test';
const catalogue = JSON.parse(readFileSync('src/pub-snapshot.json', 'utf8'));
catalogue.shop.visits.on = true;
const requests = [], errors = [], reports = [];
let failChat = true, failQR = false, paymentGate, slotsGate, closed = false;
const writes = [];
async function tab(locale = 'en-US') {
  const page = await browser.newPage({ locale, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    const path = url.pathname;
    if (url.origin === host) {
      requests.push(path);
      if (paymentGate && path.endsWith('/payment.js')) await paymentGate;
      if (failQR && path.endsWith('/qrcode.min.js')) { failQR = false; return route.abort(); }
      if (path === '/src/features/chat.js' && failChat) { failChat = false; return route.abort(); }
      if (/^\/(?:owner\/)?$/.test(path)) return route.fulfill({ path: '.' + path + 'index.html', contentType: 'text/html; charset=utf-8' });
      if (/^\/src\/(features\/(chat|payment|booking)|vendor\/qrcode.min)\.js$/.test(path))
        return route.fulfill({ path: '.' + path, contentType: 'text/javascript' });
      if (/^\/fonts\/mukta-[\w-]+\.woff2$/.test(path)) return route.fulfill({ path: '.' + path, contentType: 'font/woff2' });
      return route.abort();
    }
    if (url.hostname !== 'script.google.com' || request.method() !== 'POST') return route.abort();
    const {fn, timing, a} = request.postDataJSON();
    if (fn === 'getPublic') reports.push(timing);
    const reply = {
      getPublic: catalogue, ownerStatus: {isOwner:false,hasPin:true},
      visitSlots: { on:true, days:[{ date:'2030-01-01', wd:2, slots:[{ t:'12:00', free:1 }] }] },
      getRequest: {id:'MC-1001', mobile:'9000000001', name:'Sample', created:1, svc:'pan', svcName:{en:'PAN'}, status:'signed', paymentUpi:'example@upi', fee:50, docs:[], rev:1}
    };
    if (fn === 'getRequest') {
      reply.getRequest.id = a[0];
      if (a[0] === 'MC-1003') Object.assign(reply.getRequest,{status:'correction',svcDocs:[{en:'ID'},{en:'Passport photo'}]});
    }
    if (fn === 'custPaid' || fn === 'custResend') {
      writes.push({fn,a});
      reply[fn] = {...reply.getRequest,id:a[0],status:fn==='custPaid'?'paid':'new',pay:{utr:a[3]}};
    }
    if (fn === 'visitSlots') {
      if (slotsGate) await slotsGate;
      if (closed) reply.visitSlots = {on:false,days:[]};
    }
    assert.ok(fn in reply, fn);
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{v:reply[fn]}});
  });
  return page;
}
try {
  const page = await tab();
  await page.addInitScript(() => {
    localStorage.setItem('ss-timing-v1', JSON.stringify({ttfb:6133,dns:11,worker:0,mobile:1234, url:'secret', wait:'name'}));
  });
  await page.goto(host);
  await page.waitForSelector('#sgrid button');
  await page.waitForFunction(() => localStorage.getItem('ss-pub-at'));
  assert.deepEqual(reports[0], { dns:11, ttfb:6133, worker:0 });
  assert.equal(requests.some(p => p.startsWith('/src/')),false);
  await page.evaluate(() => document.fonts.load('400 16px Mukta','Service'));
  assert.ok(requests.some(p => p.includes('mukta-latin-400')));
  assert.ok(!requests.some(p => p.includes('mukta-devanagari-')));
  await page.locator('[data-act="lang"]:visible').first().click();
  await page.evaluate(() => document.fonts.load('400 16px MuktaHindi','सरकारी'));
  assert.ok(requests.some(p => p.includes('mukta-devanagari-400')));
  await page.locator('[data-act="lang"]:visible').first().click();
  await page.click('#chatfab');
  await page.click('[data-act="retryView"]');
  await page.waitForSelector('#chq');
  assert.equal(requests.filter(p => p.endsWith('/chat.js')).length,2);
  await page.click('[data-act="chatClose"]');
  await page.fill('#tid','1001');
  await page.fill('#tmob','9000000001');
  await page.fill('#tkey','123456');
  await page.click('[data-act="track"]');
  await page.waitForSelector('#utr');
  await page.waitForSelector('.qr svg');
  assert.match(await page.getAttribute('a[href^="upi:"]','href'),/example%40upi.*am=50/);
  assert.ok(requests.includes('/src/features/payment.js'));
  assert.ok(!requests.includes('/src/features/booking.js'));
  await page.goto(host+'/?direct#visit');
  await page.waitForSelector('[data-act="vtime"]');
  assert.ok(requests.includes('/src/features/booking.js'));
  await page.goto(host+'/?bookmark#owner');
  await page.waitForURL(host+'/owner/#owner');
  await page.waitForSelector('#app .logincard');
  console.log('PASS timing fields, local Latin, on-demand chat retry, payment and QR, direct booking and owner bookmark');
  const blocked = await tab('hi-IN');
  await blocked.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {get(){throw Error('blocked');}});
    window.fetch = () => new Promise(()=>{});
  });
  await blocked.goto(host);
  await blocked.waitForSelector('#sgrid button');
  assert.match(await blocked.innerText('.hero h1'),/सरकारी/);
  await blocked.evaluate(() => document.fonts.load('400 16px MuktaHindi','सरकारी'));
  assert.ok(requests.some(p => p.includes('mukta-devanagari-400')));
  assert.equal(requests.some(p=>p.includes('mukta-devanagari-600')),false);
  assert.equal(await blocked.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await blocked.locator('#sgrid button').first().click();
  await blocked.waitForSelector('#cn');
  console.log('PASS Hindi services and forms work with blocked storage and no Google response');
  const privateTab = await tab();
  await privateTab.addInitScript(() => {
    Object.defineProperty(navigator,'globalPrivacyControl',{value:true});
    localStorage.setItem('ss-timing-v1','{"ttfb":1234}');
    localStorage.setItem('ss-pub','{broken');
  });
  await privateTab.goto(host);
  await privateTab.waitForSelector('#sgrid button');
  await privateTab.waitForFunction(() => localStorage.getItem('ss-pub-at'));
  assert.equal(reports.at(-1),undefined);
  const test = await tab();
  await test.goto(host+'/#svc=bad%');
  await test.waitForSelector('#sgrid button');
  await test.waitForFunction(()=>localStorage.getItem('ss-pub-at'));
  for (const kind of ['dates','updates','docs','fields']) {
    await test.evaluate(key=>{
      const c = JSON.parse(localStorage.getItem('ss-pub'));
      (['dates','updates'].includes(key) ? c : c.services[0])[key]=[null];
      localStorage.setItem('ss-pub',JSON.stringify(c));
      localStorage.setItem('ss-pub-at',''+Date.now());
    },kind);
    const count = reports.length;
    await test.reload();
    await test.waitForSelector('#sgrid button');
    await test.waitForFunction(()=>localStorage.getItem('ss-pub-at'));
    assert.equal(reports.length,count+1);
  }
  const prior = await test.evaluate(()=>JSON.parse(localStorage.getItem('ss-timing-v1')));
  await test.reload();
  await test.reload();
  await test.evaluate(()=>localStorage.removeItem('ss-pub-at'));
  await test.reload();
  await test.waitForFunction(()=>localStorage.getItem('ss-pub-at'));
  assert.ok(prior.catalogueCount === 1 && Number.isFinite(prior.catalogue));
  assert.equal(reports.at(-1).catalogue,prior.catalogue);
  assert.ok(reports.at(-1).navigationCount>=3);
  console.log('PASS invalid links, nested cache damage, catalogue metrics retained across repeat visits');

  const track = async id=>{
    await test.fill('#tid',id);
    await test.fill('#tmob','9000000001');
    await test.fill('#tkey','123456');
    await test.click('[data-act="track"]');
    await test.waitForURL('**/#req=MC-'+id);
  };
  const pdf = name=>({name,mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 sample')});
  let release;
  failQR = true;
  paymentGate = new Promise(resolve=>{release=resolve;});
  await track('1001');
  await test.click('#chatfab');
  await test.fill('#chq','keep this message');
  release();
  await test.waitForSelector('[data-act="retryQR"]');
  assert.equal(await test.inputValue('#chq'),'keep this message');
  assert.equal(await test.evaluate(()=>document.activeElement.id),'chq');
  await test.click('[data-act="chatClose"]');
  await test.fill('#utr','123456789012');
  await test.click('[data-act="retryQR"]');
  await test.waitForSelector('.qr svg');
  assert.equal(await test.inputValue('#utr'),'123456789012');
  await test.setInputFiles('#payf',pdf('first.pdf'));
  await test.waitForSelector('.payproof .dpdf');
  await test.evaluate(()=>{
    const read = FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL = function(f) { window.finishRead = ()=>read.call(this,f); };
    window.resetReader = ()=>{FileReader.prototype.readAsDataURL=read;};
  });
  await test.setInputFiles('#payf',pdf('late.pdf'));
  await test.goBack();
  await track('1002');
  await test.waitForSelector('#utr');
  await test.evaluate(()=>{finishRead();resetReader();});
  await test.fill('#utr','123456789012');
  await test.click('[data-act="paid"]');
  await test.waitForSelector('#utr',{state:'detached'});
  assert.equal(writes.at(-1).a[0],'MC-1002');
  assert.equal(writes.at(-1).a[4],null);
  console.log('PASS delayed payment, chat focus, QR retry, UTR, attachment isolation and late reads');

  await test.goBack();
  await track('1003');
  await test.locator('#app [data-act="home"]').first().click();
  await test.locator('#sgrid [data-arg="aadhaar"]').first().click();
  await test.locator('input[data-doc="1"]').last().setInputFiles(pdf('address.pdf'));
  await test.waitForSelector('.docrow.done');
  await test.goBack();
  await test.goBack();
  await test.waitForSelector('[data-act="resend"]');
  assert.equal(await test.locator('.docrow.done').count(),0);
  await test.locator('input[data-doc="1"]').last().setInputFiles(pdf('correct.pdf'));
  await test.waitForSelector('.docrow.done');
  await test.click('[data-act="resend"]');
  await test.waitForSelector('[data-act="resend"]',{state:'detached'});
  assert.equal(writes.at(-1).a[3][0].label,'Passport photo');
  assert.equal(writes.at(-1).a[3][0].name,'correct.pdf');
  console.log('PASS browser Back keeps application documents out of corrections');

  catalogue.services.push({...catalogue.services[0],id:'just-added',en:'New service'});
  await test.goto(host+'/?direct#svc=just-added');
  await test.waitForSelector('#cn');
  assert.match(await test.innerText('#app h1'),/New service/);
  const visits = await tab();
  slotsGate = new Promise(resolve=>{release=resolve;});
  await visits.goto(host+'/#visit',{waitUntil:'domcontentloaded'});
  await visits.waitForSelector('#bookingPanel [role=status]');
  await visits.waitForFunction(()=>document.querySelector('#bookingPanel').textContent.includes('Checking availability'));
  release();
  await visits.waitForSelector('[data-act="vtime"]');
  closed = true;
  await visits.reload();
  await visits.waitForFunction(()=>document.querySelector('#bookingPanel')?.textContent.includes('not open'));
  assert.equal(await visits.locator('[data-act="vtime"]').count(),0);
  console.log('PASS newly added service, parallel booking import and live availability in both directions');
  assert.deepEqual(errors,[]);
  console.log('PASS invalid cache recovery, privacy opt-out and no page errors');
} finally { await browser.close(); }
