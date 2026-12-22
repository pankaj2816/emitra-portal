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
let failChat = true;
async function tab(locale = 'en-US') {
  const page = await browser.newPage({ locale, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    const path = url.pathname;
    if (url.origin === host) {
      requests.push(path);
      if (path === '/src/features/chat.js' && failChat) { failChat = false; return route.abort(); }
      if (/^\/(?:owner\/)?$/.test(path)) return route.fulfill({ path: '.' + path + 'index.html', contentType: 'text/html; charset=utf-8' });
      if (/^\/src\/(features\/(chat|payment|booking)|vendor\/qrcode.min)\.js$/.test(path))
        return route.fulfill({ path: '.' + path, contentType: 'text/javascript' });
      if (/^\/fonts\/mukta-[\w-]+\.woff2$/.test(path)) return route.fulfill({ path: '.' + path, contentType: 'font/woff2' });
      return route.abort();
    }
    if (url.hostname !== 'script.google.com' || request.method() !== 'POST') return route.abort();
    const {fn, timing} = request.postDataJSON();
    if (fn === 'getPublic') reports.push(timing);
    const reply = {
      getPublic: catalogue, ownerStatus: {isOwner:false,hasPin:true},
      visitSlots: { on:true, days:[{ date:'2030-01-01', wd:2, slots:[{ t:'12:00', free:1 }] }] },
      getRequest: {id:'MC-1001', mobile:'9000000001', name:'Sample', created:1, svc:'pan', svcName:{en:'PAN'}, status:'signed', paymentUpi:'example@upi', fee:50, docs:[], rev:1}
    };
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
  assert.deepEqual(errors,[]);
  console.log('PASS invalid cache recovery, privacy opt-out and no page errors');
} finally { await browser.close(); }
