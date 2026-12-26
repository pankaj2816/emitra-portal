// Isolated Chrome tests. No requests leave the test context.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
const host = 'https://portal.test';
const catalogue = JSON.parse(readFileSync('src/pub-snapshot.json', 'utf8'));
catalogue.shop.visits.on = true;
const requests = [], errors = [], reports = [], deliveries = [];
let replacement, lostToken, delayedReceipt;
let failFaq = true, failChat = true, failQR = false, paymentGate, slotsGate, closed = false;
const writes = [];
let lostChange, readOffline = false;
const recovered = new Map();
let rejected = '', receiptLookups = 0, historyCalls = 0, bookGate, slotFailure = false, bookingPosts = 0;
let withdrawal, historyGate, bookingMode, storedBooking, bookingCalls = 0, sameSnapshot = false;
async function tab(locale = 'en-US') {
  const page = await browser.newPage({ locale, viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  page.setDefaultTimeout(6000);
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  await page.route('**/*', async route => {
    const request = route.request(), url = new URL(request.url());
    const path = url.pathname.replace(/\/features\/[a-f0-9]{12}\//,'/features/');
    if (url.hostname === 'portal.test' && /^\/catalogue-[a-f0-9]+\.json$/.test(url.pathname))
      return route.fulfill({path:'.'+url.pathname,contentType:'application/json'});
    if (url.origin === host) {
      requests.push(path);
      if (paymentGate && path.endsWith('/payment.js')) await paymentGate;
      if (failQR && path.endsWith('/qrcode.min.js')) { failQR = false; return route.abort(); }
      if (path === '/src/features/faq.js' && failFaq) { failFaq = false; return route.abort(); }
      if (path === '/src/features/chat.js' && failChat) { failChat = false; return route.abort(); }
      if (/^\/(?:owner\/)?$/.test(path)) return route.fulfill({ path: '.' + path + 'index.html', contentType: 'text/html; charset=utf-8' });
      if (/^\/src\/(features\/(chat|payment|booking|tracking|form|timing|files|history|approval|faq)|vendor\/qrcode.min)\.js$/.test(path))
        return route.fulfill({ path: '.' + url.pathname, contentType: 'text/javascript' });
      if (/^\/fonts\/mukta-[\w-]+\.woff2$/.test(path)) return route.fulfill({ path: '.' + path, contentType: 'font/woff2' });
      return route.abort();
    }
    if (url.hostname !== 'script.google.com' || request.method() !== 'POST') return route.abort();
    const {fn, timing, a} = request.postDataJSON();
    if (fn === 'reportSpeed') deliveries.push(timing);
    if (fn === 'reportSpeed') return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{recorded:true}});
    if (fn === 'getPublic') reports.push(timing);
    const reply = {
      getPublic: catalogue, ownerStatus: {isOwner:false,hasPin:true},
      visitSlots: { on:true, days:[{ date:'2030-01-01', wd:2, slots:[{ t:'12:00', free:1 }] }] },
      getRequest: {id:'MC-1001', mobile:'9000000001', name:'Sample', created:1, svc:'pan', svcName:{en:'PAN'}, status:'signed', paymentUpi:'example@upi', fee:50, docs:[], rev:1}
    };
    if (fn === 'getPublic' && sameSnapshot && request.postDataJSON().snapshot) reply.getPublic = { unchanged: request.postDataJSON().snapshot };
    if (fn === 'getPublic' && withdrawal) {
      await withdrawal;
      reply.getPublic = {...catalogue,services:catalogue.services.filter(s=>s.id!=='aadhaar')};
    }
    if (fn === 'visitHistory') {
      historyCalls++;
      if (historyGate) await historyGate;
      reply.visitHistory = [storedBooking.visit];
    }
    if (fn === 'visitGet') {
      if (historyGate) await historyGate;
      reply.visitGet = storedBooking.visit;
    }
    if (fn === 'visitReceipt') {
      receiptLookups++;
      if (lostToken && a[0]===lostToken)
        return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{v:delayedReceipt||null}});
      if (rejected) return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{v:null}});
      assert.equal(a[0],storedBooking.visit.attempt);
      reply.visitReceipt = storedBooking;
    }
    if (fn === 'visitBook') {
      bookingPosts++;
      if (bookGate) await bookGate;
      if (replacement) {
        if (!lostToken) { lostToken=a[0].attempt; return route.abort(); }
        assert.notEqual(a[0].attempt,lostToken);
        storedBooking={id:'V-2',key:'sample2',visit:{...a[0],id:'V-2',status:'booked'}};
        return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{v:storedBooking}});
      }
      if (rejected) return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{e:rejected}});
      bookingCalls++;
      if (!storedBooking) {
        storedBooking={id:'V-1',key:'sample',visit:{...a[0],id:'V-1',status:'booked'}};
        return route.abort();
      }
      assert.equal(a[0].attempt,storedBooking.visit.attempt);
      reply.visitBook = {...storedBooking,visit:{...storedBooking.visit,status:'cancelled'}};
    }
    if (fn === 'getRequest') {
      reply.getRequest.id = a[0];
      if (a[0]==='MC-1010') Object.assign(reply.getRequest,{status:'submitted',sign:{name:'Test',at:1},ackOk:true,
        ack:{shop:'Sample shop',id:a[0],svcName:{en:'PAN'},name:'Test',mobile:'9000000001',form:{Name:'Test'},fee:100,signName:'Test',at:1,code:'SAMPLE-CODE'}});
      if (a[0]==='MC-1006') Object.assign(reply.getRequest,{status:'new'});
      if (a[0]==='MC-1007') Object.assign(reply.getRequest,{status:'review',progress:{sent:1,received:2}});
      if (a[0]==='MC-1008'||a[0]==='MC-1009') Object.assign(reply.getRequest,{status:'paid',pay:{ok:a[0]==='MC-1009',utr:'123456789012'}});
      if (a[0]==='MC-1004' || a[0]==='MC-1005')
        Object.assign(reply.getRequest,{status:'preview',fee:a[0]==='MC-1004'?1847:0,form:{Name:'Test'}});
      if (a[0] === 'MC-1003') Object.assign(reply.getRequest,{status:'correction',svcDocs:[{en:'ID'},{en:'Passport photo'}]});
    }
    if (fn === 'custPaid' || fn === 'custResend') {
      writes.push({fn,a});
      reply[fn] = {...reply.getRequest,id:a[0],status:fn==='custPaid'?'paid':'new',pay:{utr:a[3]}};
    }
    if (lostChange === 'filing' && fn === 'custPaid') {
      lostChange = null;
      recovered.set(a[0], {...reply.getRequest,id:a[0],rev:2,contentRev:1});
      return route.abort();
    }
    if (fn === lostChange) {
      lostChange = null;
      const status = {custPaid:'paid',custSign:'signed',custResend:'new',custIssue:'review'}[fn];
      recovered.set(a[0], {...reply.getRequest,...reply[fn],id:a[0],rev:fn==='custResend'?3:2,status});
      return route.abort();
    }
    if (fn === 'getRequest' && recovered.has(a[0])) {
      if (readOffline) return route.abort();
      reply.getRequest = recovered.get(a[0]);
    }
    if (fn === 'visitSlots') {
      if (replacement) reply.visitSlots.days[0].slots.push({t:'13:00',free:1});
      if (slotFailure) return route.abort();
      if (slotsGate) await slotsGate;
      if (bookingMode === 'full') reply.visitSlots.days[0].slots[0].free = 0;
      if (closed) reply.visitSlots = {on:false,days:[]};
    }
    assert.ok(fn in reply, fn);
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{v:reply[fn],serverMs:0,recorded:true}});
  });
  return page;
}
try {
  const page = await tab();
  await page.addInitScript(() => {
    localStorage.setItem('ss-timing-v1', JSON.stringify({ttfb:6133,dns:11,worker:0,catalogueCount:1,catalogue:890,mobile:1234, url:'secret', wait:'name'}));
  });
  const firstDelivery=page.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON().fn==='reportSpeed');
  await page.goto(host);
  await page.waitForSelector('#sgrid button');
  assert.equal(await page.locator('.how4').evaluate(el=>el.closest('section').previousElementSibling.id),'services');
  await page.waitForFunction(() => localStorage.getItem('ss-pub-at'));
  assert.equal(reports[0],undefined);
  await page.waitForFunction(()=>JSON.parse(localStorage.getItem('ss-timing-v1'))?.catalogueCount);
  await firstDelivery;
  assert.equal(await page.locator('link[rel=dns-prefetch]').count(),2);
  assert.deepEqual(deliveries[0], { dns:11, ttfb:6133, worker:0,catalogueCount:1,catalogue:890 });
  assert.equal(requests.some(p => p.startsWith('/src/') && !p.endsWith('/timing.js')),false);
  await page.waitForSelector('link[rel=preconnect]',{state:'attached'});
  assert.deepEqual(await page.locator('link[rel=preconnect][crossorigin=anonymous]').evaluateAll(links=>links.map(l=>new URL(l.href).hostname)),['script.googleusercontent.com']);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => document.fonts.load('400 16px Mukta','Service'));
  assert.ok(await page.evaluate(()=>document.fonts.check('400 16px Mukta','Service')));
  assert.ok(requests.filter(path=>path.includes('mukta-latin')).length <= 1);
  for (const width of [320,360,390,1280]) {
    await page.setViewportSize({width,height:844});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'English overflow at '+width);
  }
  await page.setViewportSize({width:390,height:844});
  assert.ok(!requests.some(p => p.includes('mukta-devanagari-')));
  await page.locator('[data-act="lang"]:visible').first().click();
  await page.evaluate(() => document.fonts.load('400 16px MuktaHindi','सरकारी'));
  assert.ok(await page.evaluate(()=>document.fonts.check('400 16px MuktaHindi','सरकारी')));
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
  assert.equal(await page.evaluate(()=>JSON.parse(localStorage.getItem('mcc-emitra-ui2')||'{}').mine?.length||0),0);
  await page.click('#trackingPanel [data-act=forget]');
  assert.equal(await page.evaluate(()=>sessionStorage.getItem('ss-cur')),null);
  await page.goto(host+'/?direct#visit');
  await page.waitForSelector('[data-act="vtime"]');
  assert.ok(requests.includes('/src/features/booking.js'));
  const beforeOwner = reports.length;
  await page.goto(host+'/?bookmark#owner');
  await page.waitForURL(host+'/owner/#owner');
  await page.waitForSelector('#app .logincard');
  assert.equal(reports.length,beforeOwner,'owner login reuses the fresh public catalogue');
  console.log('PASS timing fields, local Latin, on-demand chat retry, payment and QR, direct booking and owner bookmark');
  const blocked = await tab('hi-IN');
  await blocked.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {get(){throw Error('blocked');}});
    window.fetch = () => new Promise(()=>{});
  });
  await blocked.goto(host);
  await blocked.waitForSelector('#sgrid [role=status]');
  assert.match(await blocked.innerText('.hero h1'),/Government forms/);
  await blocked.locator('[data-act=lang]:visible').first().click();
  assert.match(await blocked.innerText('.hero h1'),/सरकारी/);
  await blocked.evaluate(() => document.fonts.load('400 16px MuktaHindi','सरकारी'));
  assert.ok(await blocked.evaluate(()=>document.fonts.check('400 16px MuktaHindi','सरकारी')));
  assert.equal(requests.some(p=>p.includes('mukta-devanagari-600')),false);
  assert.equal(await blocked.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.match(await blocked.innerText('#sgrid'),/शुल्क/);
  assert.equal(await blocked.locator('[data-act=svc]').count(),0);
  await blocked.close();
  console.log('PASS Hindi loading state with blocked storage and no response');
  const changed = await tab();
  let releaseChanged;
  const changedGate = new Promise(r=>releaseChanged=r);
  await changed.route('https://script.google.com/**',async route=>{
    if (route.request().postDataJSON().fn!=='getPublic') return route.fallback();
    await changedGate;
    return route.fulfill({headers:{'Access-Control-Allow-Origin':'*'},json:{v:{...catalogue,services:catalogue.services.filter(s=>s.id==='aadhaar')}}});
  });
  await changed.goto(host);
  await changed.waitForSelector('#sgrid [role=status]');
  assert.equal(await changed.locator('#chips button').count(),0);
  releaseChanged();
  await changed.waitForSelector('#chips [data-arg=all].on');
  await changed.click('#sgrid [data-arg=aadhaar]');
  await changed.waitForSelector('#cn');
  await changed.click('#top .brand');
  await changed.waitForSelector('#sgrid button');
  assert.equal(new URL(changed.url()).hash,'');
  await changed.close();
  console.log('PASS only verified categories appear and preserved logo returns home');
  const draft = await tab();
  await draft.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
    window.originalHero=document.querySelector('.hero');
  }));
  await draft.goto(host);await draft.waitForFunction(()=>localStorage.getItem('ss-pub-at'));
  await draft.fill('#q','PAN');
  await draft.fill('#tid','1001');
  const baseline=reports.length;
  const reappear=()=>draft.evaluate(()=>{
    localStorage.setItem('ss-pub-at',String(Date.now()-301000));
    document.dispatchEvent(new Event('visibilitychange'));
    document.dispatchEvent(new Event('visibilitychange'));
  });
  catalogue.updates.unshift({en:'New bulletin',hi:'समाचार',date:'2030-01-01'});
  await reappear();
  await draft.waitForFunction(()=>document.querySelector('#bulletins').textContent.includes('New bulletin'));
  assert.equal(reports.length,baseline+1);
  assert.equal(await draft.inputValue('#q'),'PAN');
  assert.equal(await draft.inputValue('#tid'),'1001');
  assert.ok(await draft.evaluate(()=>window.originalHero===document.querySelector('.hero')));
  catalogue.updates.shift();
  await draft.fill('#q','');
  await draft.click('#sgrid [data-arg=aadhaar]');
  await draft.fill('#cn','Keep my draft');
  let prompts=0,discard=false;
  draft.on('dialog',async d=>{prompts++;if(discard)await d.accept();else await d.dismiss()});
  await draft.click('#top .brand');
  assert.equal(prompts,1);
  await draft.locator('input[data-doc="1"]').last().setInputFiles({name:'test.pdf',mimeType:'application/pdf',buffer:Buffer.from('%PDF-1.4 draft')});
  await draft.waitForSelector('.docrow.done');
  await reappear();
  await draft.evaluate(()=>document.querySelector('header [data-act=toTrack]').click());
  await draft.goBack();
  await draft.waitForFunction(()=>location.hash==='#svc=aadhaar');
  assert.equal(prompts,3);
  assert.equal(await draft.inputValue('#cn'),'Keep my draft');
  assert.equal(await draft.locator('.docrow.done').count(),1);
  assert.equal(reports.length,baseline+1);
  discard=true;
  await draft.click('#top .brand');await draft.waitForSelector('#sgrid');
  assert.equal(prompts,4);
  await draft.click('#sgrid [data-arg=aadhaar]');await draft.waitForSelector('#cn');
  assert.equal(await draft.inputValue('#cn'),'');
  assert.equal(await draft.locator('.docrow.done').count(),0);
  await draft.close();
  console.log('PASS expired resume refresh, stable hero, search and draft protection on logo, track and Back');
  const rescue = await tab();
  let attempts=0;
  await rescue.route('**/timing.js*',route=>{attempts++;return route.abort()});
  await rescue.route('https://script.google.com/**',route=>route.abort());
  await rescue.goto(host);
  await rescue.waitForSelector('#sgrid button');
  await rescue.waitForFunction(()=>Object.keys(localStorage).some(k=>k.startsWith('ss-pending-speed-')));
  assert.equal(attempts,2);
  assert.equal(await rescue.evaluate(()=>JSON.parse(localStorage.getItem(Object.keys(localStorage).find(k=>k.startsWith('ss-pending-speed-')))).catalogueFailures),1);
  await rescue.close();
  console.log('PASS failed timing download retries once and preserves a failed Google check');
  const slowCopy = await tab();
  let releaseCopy,releaseLive;
  const copyGate=new Promise(r=>releaseCopy=r),liveGate=new Promise(r=>releaseLive=r);
  let liveStarted=0;
  await slowCopy.route('**/catalogue-*.json',async route=>{await copyGate;await route.fallback()});
  await slowCopy.route('https://script.google.com/**',async route=>{liveStarted++;await liveGate;await route.fallback()});
  await slowCopy.goto(host,{waitUntil:'domcontentloaded'});
  for(let i=0;!liveStarted && i<40;i++)await slowCopy.waitForTimeout(50);
  assert.equal(liveStarted,1);
  await slowCopy.waitForTimeout(650);
  releaseCopy();await slowCopy.waitForSelector('#sgrid [role=status]');
  assert.equal(await slowCopy.locator('[data-act=svc]').count(),0);
  assert.equal(await slowCopy.evaluate(()=>localStorage.getItem('ss-pub-at')),null);
  releaseLive();await slowCopy.waitForFunction(()=>localStorage.getItem('ss-pub-at'));
  assert.equal(liveStarted,1);await slowCopy.close();
  console.log('PASS services wait for a single catalogue refresh');
  const fallback=await tab();
  let resume;
  const wait=new Promise(resolve=>resume=resolve);
  let staticRequests=0;
  await fallback.route('**/catalogue-*.json',route=>{staticRequests++;return route.abort()});
  await fallback.route('https://script.google.com/**',async route=>{
    assert.ok(route.request().postDataJSON().snapshot);
    await wait;await route.fallback();
  });
  await fallback.addInitScript(()=>document.addEventListener('DOMContentLoaded',()=>{
    document.querySelector('header [data-act=lang]').click();
    document.querySelector('header [data-act=help]').click();
  }));
  await fallback.goto(host);
  await fallback.waitForSelector('#faqPanel');
  assert.equal(await fallback.getAttribute('html','lang'),'hi');
  resume();await fallback.waitForFunction(()=>localStorage.getItem('ss-pub-at'));
  assert.equal(await fallback.getAttribute('html','lang'),'hi');
  assert.equal(await fallback.locator('#faqPanel').count(),1);
  assert.equal(staticRequests,0);
  await fallback.close();
  const offline=await tab();
  await offline.route('**/catalogue-*.json',route=>route.abort());
  await offline.route('https://script.google.com/**',route=>route.abort());
  await offline.goto(host);
  await offline.waitForSelector('#sgrid [role=alert]');
  assert.match(await offline.innerText('#sgrid'),/Could not verify/);
  assert.equal(await offline.locator('[data-act=svc]').count(),0);
  assert.equal(await offline.evaluate(()=>localStorage.getItem('ss-pub-at')),null);
  assert.equal(await offline.locator('#footlogo[src]').count(),0);
  await offline.evaluate(()=>{window.brand=document.querySelector('#top picture')});
  await offline.locator('header [data-act=lang]').click();
  assert.ok(await offline.evaluate(()=>window.brand===document.querySelector('#top picture')));
  assert.match(await offline.innerText('#sgrid'),/पुष्टि नहीं हुई/);
  await offline.unroute('https://script.google.com/**');
  await offline.click('[data-act=retryCatalogue]');
  await offline.waitForSelector('#sgrid [data-arg=aadhaar]');
  await offline.close();
  console.log('PASS embedded catalogue, retained language and navigation, stable header and deferred footer');
  failFaq=true;
  const faq = await tab();
  await faq.goto(host);
  await faq.waitForSelector('#sgrid button');
  await faq.locator('[data-act=help]:visible').first().click();
  await faq.waitForSelector('#faqPanel [data-act=retryView]');
  assert.ok(await faq.locator('a[href^="tel:"]:visible').count());
  await faq.click('#faqPanel [data-act=retryView]');
  await faq.waitForSelector('#faqPanel details.faq');
  assert.equal(await faq.locator('#faqPanel details').count(),4);
  await faq.locator('[data-act=lang]:visible').first().click();
  assert.match(await faq.innerText('#faqPanel'),/आम सवाल/);
  console.log('PASS help contacts survive FAQ failure, retry and language change');
  const background = await tab();
  await background.addInitScript(()=>Object.defineProperty(document,'hidden',{value:true,configurable:true}));
  const initialReports = reports.length;
  await background.goto(host);
  await background.waitForSelector('#sgrid');
  assert.equal(reports.length,initialReports);
  await background.evaluate(()=>{
    delete document.hidden;
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await background.waitForFunction(()=>localStorage.getItem('ss-pub-at'));
  assert.equal(reports.length,initialReports+1);
  await background.close();
  console.log('PASS hidden homepage delays refresh until visible');
  const early = await tab('hi-IN');
  await early.addInitScript(()=>{
    window.workerStarts=[];
    Object.defineProperty(navigator,'serviceWorker',{value:{register: async path=>window.workerStarts.push(path)}});
    const frame=window.requestAnimationFrame;
    window.requestAnimationFrame=cb=>{window.requestAnimationFrame=frame;return 0};
    document.addEventListener('DOMContentLoaded',()=>{
      const language=document.querySelector('header button[data-act=lang]');
      window.clickedEarly=!!document.querySelector('#initial');
      language.click();
    });
  });
  await early.goto(host);
  await early.waitForSelector('#sgrid button');
  assert.equal(await early.evaluate(()=>window.clickedEarly),true);
  assert.equal(await early.getAttribute('html','lang'),'hi');
  assert.equal(await early.evaluate(()=>JSON.parse(localStorage.getItem('mcc-emitra-ui2')).lang),'hi');
  await early.waitForFunction(()=>window.workerStarts.length);
  assert.deepEqual(await early.evaluate(()=>window.workerStarts),['sw.js']);
  await early.close();
  const rapid = await tab();
  await rapid.addInitScript(()=>{
    document.addEventListener('DOMContentLoaded',()=>{
      document.querySelector('header [data-act=lang]').click();
      window.immediate = document.documentElement.lang;
      document.querySelector('header [data-act=help]').click();
    });
  });
  await rapid.goto(host);
  await rapid.waitForSelector('#faqPanel');
  assert.equal(await rapid.evaluate(()=>window.immediate),'hi');
  assert.equal(await rapid.getAttribute('html','lang'),'hi');
  await rapid.close();
  console.log('PASS early language tap handled exactly once with suspended animation frame');
  const indian = await tab('en-IN');
  await indian.goto(host);
  await indian.waitForSelector('#sgrid');
  assert.equal(await indian.getAttribute('html','lang'),'en');
  await indian.locator('[data-act=lang]:visible').first().click();
  const hindiRequests = [];
  indian.on('request', req=>{if(req.url().includes('.woff2')) hindiRequests.push(req.url())});
  await indian.reload();
  await indian.waitForSelector('#sgrid');
  assert.equal(await indian.getAttribute('html','lang'),'hi');
  assert.equal(await indian.locator('link[rel=preload][as=font]').count(),0);
  await indian.evaluate(()=>document.fonts.ready);
  assert.ok(await indian.evaluate(()=>document.fonts.check('400 16px MuktaHindi','सेवा')));
  assert.ok(hindiRequests.length <= 1);
  assert.ok(!hindiRequests.some(url=>url.includes('latin')),hindiRequests.join(','));
  await indian.close();
  console.log('PASS default English and explicit Hindi preference on reload');
  const lite = await tab('hi-IN');
  const liteFonts = [];
  lite.on('request', req=>{if(req.url().includes('.woff2')) liteFonts.push(req.url())});
  await lite.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{saveData:true}}));
  await lite.goto(host);
  await lite.waitForSelector('#sgrid button');
  await lite.evaluate(()=>document.fonts.ready);
  assert.equal(await lite.evaluate(()=>document.documentElement.scrollWidth),390);
  assert.match(await lite.innerText('.hero h1'),/Government forms/);
  await lite.locator('[data-act="lang"]:visible').first().click();
  assert.match(await lite.innerText('.hero h1'),/सरकारी/);
  await lite.evaluate(()=>document.fonts.ready);
  assert.ok(await lite.evaluate(()=>document.documentElement.classList.contains('lite-fonts')));
  assert.deepEqual(liteFonts,[]);
  assert.equal(await lite.locator('link[rel=preconnect]').count(),0);
  assert.equal(await lite.locator('link[rel=dns-prefetch]').count(),0);
  assert.equal(await lite.locator('link[rel=preload][as=font]').count(),0);
  console.log('PASS local system fonts in data saver mode with both languages');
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
  // Exercise the queued path deterministically, independent of the 10% exit sample.
  await test.addInitScript(()=>{const random=Math.random;Math.random=()=>0.1+0.9*random()});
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
    const count = reports.length, delivered = deliveries.length;
    await test.reload();
    await test.waitForSelector('#sgrid button');
    await test.waitForFunction(()=>localStorage.getItem('ss-pub-at') && JSON.parse(localStorage.getItem('ss-timing-v1'))?.catalogueCount);
    if (kind !== 'dates') {
      await test.waitForFunction(()=>performance.getEntriesByType('resource').some(r=>r.name.includes('/timing.js')));
      await test.waitForFunction(()=>!Object.keys(localStorage).some(k=>k.startsWith('ss-pending-speed-')));
      assert.equal(deliveries.length,delivered+1);
    }
    assert.equal(reports.length,count+1);
  }
  await test.waitForFunction(()=>JSON.parse(localStorage.getItem('ss-timing-v1'))?.catalogueCount);
  const prior = await test.evaluate(()=>JSON.parse(localStorage.getItem('ss-timing-v1')));
  for (let i=0;i<2;i++) {
    await test.reload();
    await test.waitForFunction(()=>performance.getEntriesByName('first-contentful-paint').length>0 && performance.getEntriesByType('resource').some(r=>r.name.includes('/timing.js')));
    await test.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  }
  assert.equal(await test.locator('link[rel=preconnect]').count(),0);
  assert.equal(await test.locator('link[rel=dns-prefetch]').count(),0);
  const delivery = test.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON().fn==='reportSpeed');
  await test.evaluate(()=>localStorage.removeItem('ss-pub-at'));
  await test.reload();
  await test.waitForFunction(()=>localStorage.getItem('ss-pub-at'));
  await test.waitForFunction(()=>JSON.parse(localStorage.getItem('ss-timing-v1'))?.catalogueCount && !Object.keys(localStorage).some(k=>k.startsWith('ss-pending-speed-')));
  await delivery;
  assert.ok(prior.catalogueCount === 1 && Number.isFinite(prior.catalogue));
  assert.equal(deliveries.at(-1).catalogue,prior.catalogue);
  assert.equal(prior.processing,0);
  assert.equal(prior.outside,prior.catalogue);
  assert.ok(deliveries.at(-1).navigationCount>=3);
  assert.equal(deliveries.at(-1).paintBins.length,24);
  assert.ok(deliveries.at(-1).paintBins.slice(6,12).some(n=>n>0));
  console.log('PASS invalid links, nested cache damage, catalogue metrics retained across repeat visits');

  const track = async id=>{
    assert.equal(await test.isChecked('#tsave'),false);
    if(['1001','1003'].includes(id)) await test.check('#tsave');
    await test.fill('#tid',id);
    await test.fill('#tmob','9000000001');
    await test.fill('#tkey','123456');
    await test.click('[data-act="track"]');
    await test.waitForURL('**/#req=MC-'+id);
  };
  for(const [id,count,caption] of [['1006',1,'Sent to shop'],['1007',2,'Received by shop'],['1008',4,'Payment sent'],['1009',5,'Payment confirmed']]){
    await track(id);await test.waitForSelector('.tl');
    assert.equal(await test.locator('.tl li.done').count(),count);
    assert.equal(await test.locator('#app .chip').first().innerText(),caption);
    if(id==='1009')assert.doesNotMatch(await test.innerText('#app'),/shop will check|submitting your form now/i);
    await test.locator('#app [data-act=home]').first().click();
  }
  await track('1010');
  await test.waitForSelector('[data-act=viewAck]');
  assert.ok(!requests.some(p=>p.endsWith('/approval.js')));
  await test.click('[data-act=viewAck]');
  await test.waitForSelector('#modal.on');
  assert.match(await test.innerText('#modal'),/SAMPLE-CODE/);
  assert.ok(requests.some(p=>p.endsWith('/approval.js')));
  await test.locator('#modal [data-act=closeModal]').first().click();
  await test.locator('#app [data-act=home]').first().click();
  console.log('PASS receipt and payment only show confirmed progress after owner action');
  for (const [id,fee] of [['1004','₹1,847'],['1005','₹0']]) {
    await track(id);
    await test.waitForSelector('#sig');
    assert.equal(await test.innerText('#approvalFee .fee'),fee);
    assert.match(await test.innerText('#approvalFee'),/Final fee/);
    assert.ok(await test.evaluate(()=>document.querySelector('#approvalFee').getBoundingClientRect().bottom<=document.querySelector('#sig').getBoundingClientRect().top));
    await test.locator('[data-act=lang]:visible').first().click();
    assert.match(await test.innerText('#approvalFee'),/अंतिम शुल्क/);
    assert.equal(await test.innerText('#approvalFee .fee'),fee);
    await test.locator('[data-act=lang]:visible').first().click();
    await test.locator('#app [data-act=home]').first().click();
  }
  console.log('PASS final fee before signing in both languages, including zero');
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
  await test.click('[data-act=refresh]');
  await test.waitForSelector('#busy.on',{state:'hidden'});
  assert.equal(await test.inputValue('#utr'),'123456789012');
  for(let i=0;i<2;i++) {
    await test.locator('[data-act=lang]:visible').first().click();
    assert.equal(await test.inputValue('#utr'),'123456789012');
    assert.equal(await test.locator('.payproof .dpdf').count(),1);
  }
  lostChange='filing';
  await test.click('[data-act=paid]');
  await test.waitForFunction(()=>document.querySelector('#toast').textContent.includes('unconfirmed'));
  assert.equal(await test.inputValue('#utr'),'123456789012');
  assert.equal(await test.locator('.payproof .dpdf').count(),1);
  recovered.delete('MC-1001');
  console.log('PASS unrelated owner filing preserves payment reference and proof');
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
  lostChange='custPaid';readOffline=true;
  const payments=writes.length;
  await test.click('[data-act="paid"]');
  await test.waitForFunction(()=>document.querySelector('#toast').textContent.includes('unconfirmed'));
  assert.equal(await test.inputValue('#utr'),'123456789012');
  readOffline=false;
  await test.evaluate(()=>window.dispatchEvent(new Event('online')));
  await test.waitForSelector('#utr',{state:'detached'});
  assert.equal(writes.length,payments+1);
  assert.match(await test.innerText('#app'),/Payment sent/);
  assert.equal(writes.at(-1).a[0],'MC-1002');
  assert.equal(writes.at(-1).a[4],null);
  console.log('PASS delayed payment, chat focus, QR retry, UTR, attachment isolation and late reads');

  await test.goBack();
  await track('1005');
  await test.click('[data-act=issue]');
  await test.fill('#itext','Please check the name');
  lostChange='custIssue';
  await test.click('[data-act=sendIssue]');
  await test.waitForSelector('#itext',{state:'detached'});
  assert.equal(lostChange,null);
  await test.locator('#app [data-act=home]').first().click();
  await track('1004');
  await test.fill('#sname','Test');
  await test.check('#sok');
  await test.locator('#sig').scrollIntoViewIfNeeded();
  const rect = await test.locator('#sig').boundingBox();
  await test.mouse.move(rect.x+20,rect.y+20);
  await test.mouse.down(); await test.mouse.move(rect.x+60,rect.y+40); await test.mouse.up();
  for(let i=0;i<2;i++) {
    await test.locator('[data-act=lang]:visible').first().click();
    assert.equal(await test.inputValue('#sname'),'Test');
    assert.ok(await test.isChecked('#sok'));
    assert.ok(await test.evaluate(()=>{const c=document.querySelector('#sig');return c.getContext('2d').getImageData(0,0,c.width,c.height).data.some(n=>n<150)}));
  }
  lostChange='custSign';
  await test.click('[data-act=sign]');
  await test.waitForSelector('#sig',{state:'detached'});
  assert.equal(lostChange,null);
  assert.match(await test.innerText('#toast'),/latest status/);
  await test.locator('#app [data-act=home]').first().click();
  await track('1003');
  await test.locator('#app [data-act="home"]').first().click();
  await test.locator('#sgrid [data-arg="aadhaar"]').first().click();
  await test.locator('input[data-doc="1"]').last().setInputFiles(pdf('address.pdf'));
  await test.waitForSelector('.docrow.done');
  test.once('dialog',d=>d.accept());
  await test.goBack();
  await test.goBack();
  await test.waitForSelector('[data-act="resend"]');
  assert.equal(await test.locator('.docrow.done').count(),0);
  await test.locator('input[data-doc="1"]').last().setInputFiles(pdf('correct.pdf'));
  await test.waitForSelector('.docrow.done');
  await test.click('#chatfab');
  await test.fill('#chq','draft text');
  await test.locator('#chq').evaluate(el=>el.setSelectionRange(2,5));
  await test.evaluate(()=>document.querySelector('header [data-act=lang]').click());
  assert.equal(await test.inputValue('#chq'),'draft text');
  assert.equal(await test.evaluate(()=>document.activeElement.id),'chq');
  assert.equal(await test.evaluate(()=>document.activeElement.selectionEnd),5);
  await test.click('[data-act=chatClose]');
  await test.locator('[data-act=lang]:visible').first().click();
  recovered.set('MC-1003',{id:'MC-1003',mobile:'9000000001',name:'Sample',created:1,svc:'pan',svcName:{en:'PAN'},status:'correction',paymentUpi:'example@upi',fee:50,docs:[],rev:2,contentRev:1,svcDocs:[{en:'ID'},{en:'Passport photo'}]});
  await test.click('[data-act=refresh]');
  await test.waitForSelector('#busy.on',{state:'hidden'});
  assert.equal(await test.locator('.docrow.done').count(),1);
  lostChange='custResend';
  const resends=writes.length;
  await test.click('[data-act="resend"]');
  await test.waitForSelector('[data-act="resend"]',{state:'detached'});
  assert.equal(writes.length,resends+1);
  assert.equal(writes.at(-1).a.at(-1),2);
  assert.equal(lostChange,null);
  recovered.delete('MC-1003');
  console.log('PASS lost signing, payment and resend replies with read-only recovery');
  assert.equal(writes.at(-1).a[3][0].label,'Passport photo');
  assert.equal(writes.at(-1).a[3][0].name,'correct.pdf');
  console.log('PASS browser Back keeps application documents out of corrections');

  const home = async()=>{await test.locator('#app [data-act="home"]').first().click();await test.waitForSelector('#sgrid')};
  const start = async()=>test.locator('#sgrid [data-arg="aadhaar"]').first().click();
  const slot = test.locator('input[data-doc="1"]').last();
  await home();await start();await slot.setInputFiles(pdf('first-app.pdf'));
  await test.waitForSelector('.docrow.done');test.once('dialog',d=>d.accept());await home();await track('1001');await test.waitForSelector('#utr');
  await home();await start();
  assert.equal(await test.locator('.docrow.done').count(),0);
  await home();await track('1003');await test.waitForSelector('[data-act=resend]');
  await test.evaluate(()=>{
    const original=FileReader.prototype.readAsDataURL;
    FileReader.prototype.readAsDataURL=function(f){
      if(f.name==='slow.pdf') window.late=()=>original.call(this,f);
      else original.call(this,f);
    };
  });
  await slot.setInputFiles(pdf('remove-me.pdf'));
  await test.click('[data-act=discardFile]');
  assert.equal(await test.locator('.docrow.done').count(),0);
  await slot.setInputFiles(pdf('slow.pdf'));
  await test.waitForFunction(()=>!!window.late);
  const before=writes.length;
  await test.click('[data-act=resend]');
  assert.equal(writes.length,before);
  await slot.setInputFiles(pdf('newest.pdf'));
  await test.waitForSelector('.docrow.done');await test.evaluate(()=>late());
  await test.waitForTimeout(100);
  await test.click('[data-act=resend]');await test.waitForSelector('[data-act=resend]',{state:'detached'});
  assert.equal(writes.at(-1).a[3][0].name,'newest.pdf');
  await home();await test.click('[data-act=forget][data-arg="MC-1003"]');
  assert.equal(await test.evaluate(()=>sessionStorage.getItem('ss-cur')),null);
  await test.goBack();await test.waitForSelector('#sgrid');
  await test.reload();await test.waitForSelector('#sgrid');
  assert.equal(await test.locator('#trackingPanel').count(),0);
  assert.equal(await test.locator('[data-act=forget][data-arg="MC-1001"]').count(),1);
  await test.click('[data-act=forget][data-arg=""]');
  assert.equal(await test.locator('[data-act=forget]').count(),0);
  console.log('PASS new draft isolation, latest file wins, blocked pending send and device removal');

  sameSnapshot=true;
  const snap=await tab();
  await snap.goto(host);await snap.waitForFunction(()=>localStorage.getItem('ss-pub-at'));
  assert.ok(await snap.evaluate(()=>JSON.stringify(PUB0)===localStorage.getItem('ss-pub')));
  sameSnapshot=false;
  withdrawal=new Promise(resolve=>{release=resolve});
  const removed=await tab();await removed.goto(host+'/#svc=aadhaar',{waitUntil:'domcontentloaded'});
  await removed.waitForSelector('#sgrid [role=status]');
  assert.equal(await removed.locator('#cn').count(),0);
  release();
  await removed.waitForSelector('#sgrid [data-act=svc]');
  assert.equal(await removed.locator('#cn,#sgrid [data-arg=aadhaar]').count(),0);
  withdrawal=null;
  console.log('PASS matching public snapshot, withdrawn deep link never opens a stale form');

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
  closed=false;
  const book = async p=>{
    await p.goto(host+'/#visit');
    await p.click('[data-act=vtime]');
    await p.fill('#vname','Test');await p.fill('#vmob','9000000001');
    await p.click('[data-act=visitBook]');await p.waitForSelector('#toast.on');
  };
  const recover=await tab();
  await book(recover);bookingMode='full';await recover.reload();
  await recover.waitForSelector('.vrow');
  assert.equal(await recover.locator('[data-act=vtime]:enabled').count(),0);
  assert.equal(bookingCalls,1);
  bookingMode='open';historyGate=new Promise(resolve=>{release=resolve});
  await recover.reload({waitUntil:'domcontentloaded'});
  await recover.click('[data-act=vtime]');
  await recover.fill('#vname','Still typing');
  release();await recover.waitForSelector('.vrow');
  assert.equal(await recover.inputValue('#vname'),'Still typing');
  assert.equal(historyCalls,1);
  historyGate=null;storedBooking=null;
  const retry=await tab();await book(retry);await retry.click('[data-act=visitBook]');
  await retry.waitForSelector('#modal.on');
  assert.match(await retry.innerText('#modal'),/Cancelled/);
  assert.doesNotMatch(await retry.innerText('#modal'),/Visit booked/);
  console.log('PASS lost final spot, independent saved history and cancelled retry status');
  const previousLookups = receiptLookups;
  for (const reason of ['SLOTFULL','SLOT','VISITMAX','NOVISIT','SERVICE','BUSY','DETAILS']) {
    rejected=reason;
    const declined=await tab();
    await book(declined);
    assert.equal(await declined.evaluate(()=>sessionStorage.getItem('ss-visit-attempt')),null);
    for(let i=0;i<(reason==='SLOTFULL'?2:1);i++) {
      await declined.reload();
      await declined.waitForSelector('[data-act=vtime]');
      assert.doesNotMatch(await declined.innerText('#toast'),/No receipt found/);
    }
    assert.equal(receiptLookups,previousLookups);
    await declined.close();
  }
  rejected='TIMEOUT';
  const uncertain=await tab();
  await book(uncertain);
  assert.ok(await uncertain.evaluate(()=>sessionStorage.getItem('ss-visit-attempt')));
  await uncertain.reload();
  await uncertain.waitForSelector('#toast.on');
  assert.equal(receiptLookups,previousLookups+1);
  console.log('PASS rejected bookings clear attempts, uncertain results retain recovery');
  rejected=''; storedBooking=null;
  const overlap=await tab();
  bookGate=new Promise(resolve=>{release=resolve});
  const initial=bookingPosts;
  const first=book(overlap);
  await overlap.waitForSelector('#bookingPanel[disabled]');
  assert.ok(await overlap.isDisabled('#vname'));
  assert.ok(await overlap.isDisabled('[data-act=vtime]'));
  await overlap.evaluate(()=>document.querySelector('[data-act=visitBook]').click());
  release();bookGate=null;
  await first;
  assert.equal(bookingPosts,initial+1);
  const attempt=()=>overlap.evaluate(()=>JSON.parse(sessionStorage.getItem('ss-visit-attempt'))?.token);
  const original=await attempt();assert.ok(original);
  await overlap.fill('#vnote','Different visit');
  rejected='SLOTFULL';slotFailure=true;
  await overlap.click('[data-act=visitBook]');
  await overlap.waitForSelector('[data-act=retrySlots]:enabled');
  assert.ok(await overlap.isDisabled('[data-act=vtime]'));
  assert.equal(await attempt(),original);
  assert.equal(await overlap.inputValue('#vnote'),'Different visit');
  slotFailure=false;rejected='';
  await overlap.click('[data-act=retrySlots]');
  await overlap.waitForSelector('[data-act=vtime]:enabled');
  assert.ok(await overlap.evaluate(()=>performance.getEntriesByName('portal:visitBook:failed').length===2));
  await overlap.reload();
  await overlap.waitForSelector('.vrow');
  assert.equal(await attempt(),undefined);
  console.log('PASS form lock, failed slot refresh, original receipt after second rejection and local timings');
  replacement=true;
  const swapped=await tab();
  await book(swapped);
  await swapped.locator('[data-act=vtime]').last().click();
  await swapped.click('[data-act=visitBook]');
  await swapped.waitForSelector('#modal.on');
  for(let round=0;round<2;round++){
    const lookups=receiptLookups;
    await swapped.reload();
    await swapped.waitForSelector('.vrow');
    await swapped.waitForFunction(()=>performance.getEntriesByName('portal:visitReceipt:ok').length);
    assert.equal(receiptLookups,lookups+1);
    assert.doesNotMatch(await swapped.innerText('#toast'),/No receipt found/);
    assert.match(await swapped.innerText('.vrow'),/V-2/);
  }
  delayedReceipt={id:'V-1',key:'late',visit:{...storedBooking.visit,id:'V-1',time:'12:00'}};
  await swapped.reload();
  await swapped.waitForFunction(()=>document.querySelectorAll('.vrow').length===2);
  assert.equal(await swapped.evaluate(()=>sessionStorage.getItem('ss-visit-attempt')),null);
  console.log('PASS replacement booking suppresses stale warning twice and recovers a late first receipt');
  assert.deepEqual(errors,[]);
  console.log('PASS invalid cache recovery, privacy opt-out and no page errors');
} finally { await browser.close(); }
