// Optional browser test. Requires playwright-core and installed Chrome.
// Run from repository root with node tests/browser.mjs. All network requests are intercepted.
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
import { uploadFixture } from './upload-fixture.mjs';
const parts = uploadFixture();
const { chromium } = createRequire(import.meta.url)('playwright-core');
const read = path => readFileSync(path, 'utf8');
const browser = await chromium.launch({ channel: 'chrome', headless: true });
try {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, serviceWorkers: 'block' });
  const page = await context.newPage();
  await page.addInitScript(()=>Object.defineProperty(navigator,'connection',{value:{effectiveType:'4g'}}));
  page.setDefaultTimeout(5000);
  const errors = [], calls = [], submissions = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  const { db, make } = vm.runInNewContext(read('src/core.js') + '\n' + read('src/mock.js') +
    '\nconst {db}=mockDb(); ({db,make:makeCore})', { crypto, localStorage: { getItem: () => null, setItem() {} } });
  let mode = 'lost', release, failedPart = false;
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'portal.test' && /^\/catalogue-[a-f0-9]+\.json$/.test(url.pathname))
      return route.fulfill({path:'.'+url.pathname,contentType:'application/json'});
    if (url.hostname === 'portal.test' && ['/', '/owner/', '/demo.html'].includes(url.pathname)) {
      const path = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: read(path.slice(1)) });
    }
    if (url.hostname === 'portal.test' && /^\/src\/features\/[a-f0-9]{12}\/(chat|booking|payment|tracking|form|timing|files|history|approval|faq)\.js$/.test(url.pathname)) {
      return route.fulfill({ contentType: 'text/javascript', body: read(url.pathname.slice(1)) });
    }
    if (url.hostname !== 'script.google.com' || req.method() !== 'POST') return route.abort();
    const { fn, a } = req.postDataJSON();
    calls.push(fn);
    if (mode === 'reorder' && fn === 'getPublic') await new Promise(resolve => { release = resolve; });
    if (fn === 'uploadPart' && a[2] === 1 && !failedPart) { failedPart = true; return route.abort(); }
    if (mode === 'slots-down' && fn === 'visitSlots') return route.abort();
    let result;
    try {
      if (fn === 'uploadPart') {
        const n = parts.uploadPart_(...a);
        if (a[2] === 0) await page.waitForTimeout(100); // allow out-of-order acknowledgements
        result = { v: n };
      } else {
        if (a[0]?.staged) parts.restoreParts_(a[0]);
        result = { v: make(db)[fn](...a) };
      }
      if (fn === 'createRequest') {
        submissions.push(a[0].submission);
        if (mode === 'delayed') await new Promise(resolve=>{release=resolve});
        if (mode === 'retry') assert.ok(a[0].receiptOnly);
        if (mode === 'lost') { mode = 'lost-check'; return route.abort(); }
        if (mode === 'lost-check') { assert.ok(a[0].receiptOnly); mode='retry'; return route.abort(); }
        if (mode === 'legacy') delete result.v.request;
      }
      if (fn === 'visitBook' && mode === 'lost-booking') { mode = 'slots-down'; return route.abort(); }
    } catch (e) { result = { e: e.message }; }
    await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: result });
  });
  const submit = page.locator('[data-act="submitReq"]:visible').first();
  async function fill(large = false, save = false) {
    await page.goto('https://portal.test/#svc=aadhaar');
    await page.waitForSelector('#cn');
    await page.focus('#cn');
    for (const i of [0,1]) {
      await page.locator('input[data-doc="' + i + '"]:not([capture])').setInputFiles({
        name: 'sample.pdf', mimeType: 'application/pdf', buffer: large ? Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(1450000, 65)]) : Buffer.from('%PDF-1.4\n%%EOF')
      });
      await page.locator('.dpdf').nth(i).waitFor();
    }
    await page.fill('#cn', 'Synthetic Test');
    await page.fill('#cm', '9000000001');
    assert.equal(await page.isChecked('#csave'),false);
    if(save) await page.check('#csave');
    await page.check('#cok');
    await submit.click();
  }
  await fill(true);
  await page.waitForFunction(() => document.querySelector('#toast').textContent.length > 0);
  assert.ok(await page.isHidden('#transfer'));
  assert.equal(await page.locator('#transferMeter').count(),0);
  await page.locator('[data-act="lang"]:visible').first().click();
  assert.equal(await page.inputValue('#cn'), 'Synthetic Test');
  await page.check('#cok');
  await submit.click();
  await page.waitForSelector('#modal.on .big');

  assert.equal(calls.filter(x => x === 'uploadPart').length, 3);
  assert.equal(parts.entries.size, 0);
  assert.equal(submissions.length, 3);
  assert.equal(submissions[1],submissions[2]);
  assert.match(submissions[0], /^[0-9a-f]{32}$/);
  assert.equal(submissions[0], submissions[1]);
  assert.equal(db.all().length, 1);
  assert.equal(calls.includes('getRequest'), false);
  assert.equal(await page.locator('#modal.on .big').first().textContent(), db.all()[0].id);
  const saved=()=>page.evaluate(()=>JSON.parse(localStorage.getItem('mcc-emitra-ui2')||'{}').mine||[]);
  assert.equal((await saved()).length,0);
  assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('ss-cur')).id),db.all()[0].id);
  console.log('PASS lost response and language change, original receipt recovered without re-upload');
  await page.goto('about:blank');
  mode = 'legacy';
  await fill(false,true);
  await page.waitForSelector('#modal.on .big');
  assert.equal(db.all().length, 2);
  assert.notEqual(submissions[3], submissions[2]);
  assert.equal(await page.locator('#modal.on .big').first().textContent(), db.all()[1].id);
  assert.equal((await saved())[0].id,db.all()[1].id);
  console.log('PASS intentional new submission and legacy receipt');
  await page.goto('about:blank');
  mode='delayed';
  await fill();
  for(let i=0;!release && i<50;i++) await page.waitForTimeout(100);
  assert.ok(release);
  await page.waitForSelector('#transferMeter[value]');
  assert.ok(await page.isHidden('#busy'));
  assert.match(await page.innerText('#transferTime'),/left|बाकी/);
  assert.match(await page.innerText('#transferPercent'),/Est\.|अनुमानित/);
  await page.waitForFunction(()=>document.querySelector('#transferMeter').value>0);
  assert.ok(await page.locator('#transfer').evaluate(el=>el.scrollWidth<=el.clientWidth));
  await page.evaluate(()=>{
    const clock=performance.now.bind(performance);
    performance.now=()=>clock()+60000;
  });
  await page.waitForFunction(()=>document.querySelector('#transferMeter').value===95);
  assert.match(await page.innerText('#transferTime'),/elapsed|सेकंड हुए/);
  assert.equal(await page.locator('#modal.on').count(),0);
  console.log('PASS estimated progress, narrow layout, slow save and no false completion');
  for (const field of ['#cn','#cm','#cnote','#csave','#cok','input[data-doc]','.docrow button','[data-act=submitReq]'])
    assert.ok(await page.locator(field).first().isDisabled(),field);
  await page.evaluate(()=>document.querySelector('header [data-act=lang]').click());
  await page.waitForFunction(()=>{
    const hi=document.documentElement.lang==='hi';
    return ['#transferLabel','#transferTime','#transferPercent'].every(id=>
      /[\u0900-\u097f]/.test(document.querySelector(id).textContent)===hi);
  });
  assert.ok(await page.locator('#cnote').isDisabled());
  await page.evaluate(()=>document.querySelector('header [data-act=lang]').click());
  page.once('dialog',d=>d.accept());
  await page.locator('#app [data-act=home]').first().click();
  await page.locator('#sgrid [data-arg=aadhaar]').first().click();
  await page.fill('#cn','Second draft');
  await page.waitForSelector('#transfer',{state:'hidden'});
  assert.equal(await page.locator('#busy').evaluate(el=>el.hidden),false);
  console.log('PASS pending progress follows language and leaves the next draft clear');
  release();
  release=undefined;
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.match(/Earlier request sent|पिछला आवेदन भेज/));
  assert.ok(await page.isHidden('#transfer'));
  assert.equal(await page.locator('#transferMeter').count(),0);
  assert.equal(await page.locator('#busy').evaluate(el=>el.hidden),false);
  assert.equal(await page.inputValue('#cn'),'Second draft');
  assert.equal(await page.locator('#modal.on').count(),0);
  assert.deepEqual((await saved()).map(r=>r.id),[db.all()[1].id]);
  console.log('PASS late reply honors opt-out and preserves the next draft');
  await page.goto('about:blank');
  await page.goto('https://portal.test/');
  await page.locator('[data-act="visit"]:visible').first().click();
  await page.locator('[data-act="vtime"]:enabled').first().click();
  await page.fill('#vname', 'Local Test');
  await page.fill('#vmob', '9000000001');
  mode = 'lost-booking';
  await page.click('[data-act="visitBook"]');
  await page.waitForSelector('#toast.on');
  await page.click('[data-act="visitBook"]');
  await page.waitForSelector('#modal.on .okbig');
  assert.equal(db.visitAll().length,1);
  assert.equal(db.visitAll()[0].status, 'booked');
  await page.locator('#modal.on [data-act="closeModal"]').first().click();
  const cancel = page.locator('[data-act="visitCancel"]').first();
  await cancel.click();
  await cancel.click();
  await cancel.waitFor({ state: 'hidden' });
  assert.equal(db.visitAll()[0].status, 'cancelled');
  assert.equal(calls.filter(fn => fn === 'visitBook').length, 2);
  console.log('PASS booking and cancellation survive failed slot refresh');
  const publicCount = () => calls.filter(x => x === 'getPublic').length;
  const count = publicCount();
  await page.goto('https://portal.test/');
  await page.waitForSelector('[data-act="svc"]');
  assert.equal(publicCount(), count);
  await page.evaluate(() => localStorage.setItem('ss-pub-at', String(Date.now() - 301000)));
  mode = 'reorder';
  release=null;
  await page.goto('https://portal.test/?test=reorder#svc=aadhaar');
  await page.waitForSelector('#sgrid [role=status]');
  assert.equal(await page.locator('#cn,[data-act=svc]').count(),0);
  for(let i=0;!release && i<50;i++) await page.waitForTimeout(50);
  mode='changed';
  release();
  await page.waitForSelector('#cn');
  for (const i of [0, 1]) {
    await page.locator('input[data-doc="' + i + '"]:not([capture])').setInputFiles({
      name: i + '.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4')
    });
    await page.locator('.dpdf').nth(i).waitFor();
  }
  const beforeSchema = db.all().length;
  await page.fill('#cn', 'Schema Test');
  await page.fill('#cm', '9000000002');
  await page.check('#cok');
  assert.equal(publicCount(), count + 1);
  const config = db.cfg();
  const docs = config.services.find(s => s.id === 'aadhaar').docs;
  [docs[0], docs[1]] = [docs[1], docs[0]];
  db.setCfg(config);
  await page.waitForFunction(() => Date.now() - Number(localStorage.getItem('ss-pub-at')) < 60000);
  assert.match(await page.locator('.docrow').first().innerText(), /(?:Aadhaar card|आधार कार्ड)[\s\S]*0\.pdf/);
  await submit.click();
  await page.waitForFunction(() => !document.querySelector('#cok')?.checked);
  assert.equal(db.all().length, beforeSchema);
  assert.match(await page.locator('.docrow').nth(1).innerText(), /(?:Aadhaar card|आधार कार्ड)[\s\S]*0\.pdf/);
  assert.equal(await page.inputValue('#cn'), 'Schema Test');
  console.log('PASS cache hit and expiry, delayed reorder, pinned files, fresh consent required');
  const sentParts=calls.filter(x=>x==='uploadPart').length;
  const changed=db.cfg();
  changed.services.find(s=>s.id==='aadhaar').fee+=50;
  db.setCfg(changed);
  await fill(true);
  await page.waitForFunction(()=>!document.querySelector('#cok')?.checked);
  assert.equal(calls.filter(x=>x==='uploadPart').length,sentParts);
  assert.equal(await page.locator('.dpdf').count(),2);
  assert.equal(await page.inputValue('#cn'),'Synthetic Test');
  assert.ok(await page.evaluate(()=>document.querySelector('link[rel=modulepreload][href*="files.js"]')));
  console.log('PASS intent preload and large-upload fee recheck before sending any parts');
  for (let round=0;round<4;round++) {
    await page.evaluate(()=>localStorage.removeItem('ss-pub-at'));
    const baseline=publicCount();
    release=null;mode='reorder';
    const second=await context.newPage();
    await page.goto('https://portal.test/?one');
    await page.waitForSelector('#sgrid [role=status]');
    await second.goto('https://portal.test/?two');
    await second.waitForSelector('#sgrid [role=status]');
    await second.waitForFunction(async()=> (await navigator.locks.query()).pending.some(x=>x.name==='ss-public-refresh'));
    assert.equal(await second.locator('[data-act=svc]').count(),0);
    mode='changed';release();
    await Promise.all([page,second].map(tab=>tab.waitForSelector('#sgrid [data-act=svc]')));
    await second.waitForFunction(async()=>!(await navigator.locks.query()).held.some(x=>x.name==='ss-public-refresh'));
    assert.equal(publicCount(),baseline+1);
    await second.close();
  }
  console.log('PASS two simultaneous tabs share one catalogue request');
  mode='delayed'; release=null;
  await fill(false,true);
  for(let i=0;!release && i<50;i++) await page.waitForTimeout(100);
  assert.ok(release);
  page.once('dialog',d=>d.accept());
  await page.locator('#app [data-act=home]').first().click();
  await page.fill('#tmob','9999999999');
  release();
  await page.waitForFunction(id=>document.querySelector('#savedRequests .mine b')?.textContent===id,db.all().at(-1).id);
  assert.equal(await page.inputValue('#tmob'),'9999999999');
  console.log('PASS locked pending draft and in-place late receipt on open homepage');
  await page.goto('https://portal.test/demo.html');
  await page.click('#chatfab');
  await page.fill('#chn','Tester');
  await page.fill('#chq','First');
  await page.click('[data-act=chatStart]');
  await page.waitForSelector('#ctext');
  await page.evaluate(()=>{
    const original=MOCK.chatSend;
    MOCK.chatSend=(...args)=>{window.sendCount=(window.sendCount||0)+1; return original(...args)};
  });
  await page.fill('#ctext','Pending');
  await page.click('[data-act=chatSend]');
  await page.evaluate(()=>{
    document.querySelector('header [data-act=lang]').click();
    window.locked=document.querySelector('[data-act=chatSend]').disabled;
    document.querySelector('#ctext').value='Second draft';
    document.querySelector('[data-act=chatSend]').click();
  });
  await page.waitForSelector('[data-act=chatSend]:enabled');
  assert.equal(await page.inputValue('#ctext'),'Second draft');
  assert.deepEqual(await page.evaluate(()=>[window.locked,window.sendCount]),[true,1]);
  await page.evaluate(()=>{
    window.seen=[];
    MOCK.chatGet=(id,k,cursor)=>{
      window.seen.push(cursor);
      return {cursor:42,unread:cursor===42?0:1,msgs:Array.from({length:35},(_,i)=>({text:'Reply '+i,t:Date.now(),by:'o'}))};
    };
    document.querySelector('header [data-act=lang]').click();
  });
  await page.click('[data-act=chatClose]');
  await page.click('#chatfab');
  await page.waitForSelector('#cmsgs .bub:nth-child(35)');
  await page.waitForFunction(()=>window.seen.includes(42));
  await page.evaluate(()=>{
    window.seen=[];
    document.querySelector('#cmsgs-wrap').scrollTop=0;
    window.MOCK.chatGet=(id,k,cursor)=>{
      window.seen.push(cursor);
      return {cursor:43,unread:cursor===43?0:1,msgs:Array.from({length:36},(_,i)=>({text:'Reply '+i,t:Date.now(),by:'o'}))};
    };
    document.querySelector('[data-act=chatOpen]')?.click();
  });
  await page.waitForSelector('#cmsgs .bub:nth-child(36)',{timeout:15000});
  await page.waitForTimeout(350);
  assert.ok(!await page.evaluate(()=>window.seen.includes(43)));
  await page.evaluate(()=>{const box=document.querySelector('#cmsgs-wrap');box.scrollTop=box.scrollHeight});
  await page.waitForFunction(()=>window.seen.includes(43));
  console.log('PASS chat redraw, pending text and offscreen reply acknowledgement');
  await page.goto('https://portal.test/demo.html');
  await page.waitForSelector('[data-act="svc"]');
  await page.locator('[data-act="role"][data-arg="owner"]').first().click();
  await page.fill('#pin', '123456');
  await page.click('[data-act="login"]');
  await page.evaluate(()=>{window.MOCK.ownerSpeed=()=>[{day:20000,slow:[3,2,1],bins:Array(24).fill(1),calls:5,failures:1,total:5000,max:1990,ttfb:930,pair:[2,200,3000],ops:{uploads:[3,9000,7000,1,1]},server:{count:5,hits:4,sheets:1,total:8000,max:6200,slow:[1,1,1],prep:25}}]});
  await page.locator('[data-act=ov][data-arg=settings]:visible').first().click();
  await page.click('[data-act=driveCheck]');
  await page.waitForSelector('#staffEmails');
  assert.match(await page.innerText('#modal'),/Request sheet is private/);
  await page.fill('#staffEmails','Staff@example.com');
  await page.click('#modal [data-act=driveCheck]');
  await page.waitForFunction(()=>document.querySelector('#staffEmails')?.dataset.previous==='staff@example.com');
  await page.locator('#modal [data-act=closeModal]').first().click();
  await page.click('[data-act=speedReport]');
  await page.waitForSelector('#modal.on');
  assert.match(await page.innerText('#modal'),/1990 ms/);
  assert.match(await page.innerText('#modal'),/Browser round trips ≥2s 3 · ≥4s 2 · ≥6s 1/);
  assert.match(await page.innerText('#modal'),/Cache hits 4 \(80%\).*Misses 1.*Sheet reads 1/);
  assert.match(await page.innerText('#modal'),/1600 \/ 6200 ms/);
  assert.match(await page.innerText('#modal'),/Uploads · 3 samples/);
  assert.match(await page.innerText('#modal'),/combined 1500 ms/);
  assert.equal(await page.locator('#modal tbody tr').count(),4);
  await page.locator('#modal [data-act=closeModal]').first().click();
  await page.locator('[data-act=ov][data-arg=reqs]:visible').first().click();
  console.log('PASS owner seven-day speed report and slow-visit groups');
  await page.locator('[data-act="filter"][data-arg="inactive"]').click();
  await page.locator('[data-act="filter"][data-arg="all"]').click();
  await page.locator('[data-act="oreq"]').filter({ hasText: 'Rahul Meena' }).click();
  await page.waitForSelector('[data-act="odlAll"]');
  await page.waitForSelector('[data-arg=receive]');
  assert.equal(await page.locator('.tl li.done').count(),1);
  await page.fill('#fmsg','Unsaved note before receipt');
  // The form stays on hold until the advance is confirmed, without losing what was typed.
  assert.ok(await page.isDisabled('[data-arg=preview]'));
  await page.click('[data-arg=advCash]');
  await page.waitForSelector('[data-arg=preview]:enabled');
  assert.equal(await page.inputValue('#fmsg'),'Unsaved note before receipt');
  await page.click('[data-arg=preview]');
  await page.waitForFunction(()=>document.querySelector('#toast').textContent.includes('Attach a screenshot'));
  assert.equal(await page.locator('[data-arg=receive]').count(),1);
  await page.click('[data-arg=receive]');
  await page.waitForSelector('[data-arg=receive]',{state:'detached'});
  assert.equal(await page.inputValue('#fmsg'),'Unsaved note before receipt');
  assert.equal(await page.locator('.tl li.done').count(),3);
  console.log('PASS owner receipt updates progress without losing unsaved edits');
  // Simulate another owner session updating the demo between displaying and writing.
  // No live request endpoint is involved in this exercise.
  await page.waitForSelector('#ffee');
  await page.fill('#fmsg', 'Unsaved note for this customer');
  await page.evaluate(() => {
    const original = window.MOCK.ownerAct;
    window.originalOwnerAct = original;
    window.testOps = [];
    window.MOCK.ownerAct = (token, id, action, params) => {
      window.testOps.push(action);
      if (window.testOps.length === 1) original(token, id, 'draft', { rev: params.rev, fee: 777 });
      return original(token, id, action, params);
    };
  });
  const remove = page.locator('[data-act="delReq"]');
  await remove.click();
  await remove.click();
  await page.waitForFunction(() => document.querySelector('#ffee')?.value === '777');
  assert.equal(await page.inputValue('#fmsg'), 'Unsaved note for this customer');
  assert.equal(await remove.getAttribute('data-sure'), null);
  assert.match(await page.textContent('#toast'), /Nothing deleted/);
  await remove.click();
  assert.deepEqual(await page.evaluate(() => window.testOps), ['delete']);
  assert.match(await remove.textContent(), /Tap again/);
  console.log('PASS stale deletion refreshed, unsaved message preserved, new confirmation required');
  await page.evaluate(() => {
    const previous = window.MOCK.ownerAct;
    window.MOCK.ownerAct = (token, id, action, params) => {
      if (action === 'archive') previous(token, id, 'draft', { rev: params.rev, fee: 888 });
      return previous(token, id, action, params);
    };
  });
  await page.locator('[data-act="reviewChoice"][data-arg="archive"]').click();
  await page.waitForFunction(() => document.querySelector('#ffee')?.value === '888');
  assert.equal(await remove.getAttribute('data-sure'), null);
  assert.equal(await page.inputValue('#fmsg'), 'Unsaved note for this customer');
  assert.equal(await page.locator('[data-act="reviewChoice"][data-arg="restore"]').count(), 0);
  assert.deepEqual(await page.evaluate(() => window.testOps), ['delete','draft','archive']);
  console.log('PASS stale archive refreshed without acting again');
  await page.evaluate(() => { window.MOCK.ownerAct = window.originalOwnerAct; });

  await page.locator('[data-act="reviewChoice"][data-arg="archive"]').click();
  await page.locator('[data-act="reviewChoice"][data-arg="restore"]').click();
  await page.locator('[data-act="reviewChoice"][data-arg="keep"]').click();
  await page.locator('[data-act="reviewChoice"][data-arg="restore"]').waitFor();
  await page.locator('#app [data-act="ov"][data-arg="reqs"]').click();
  await page.locator('[data-act="oreq"]').filter({ hasText: 'Rahul Meena' }).click();
  assert.equal(await page.inputValue('#ffee'), '888');
  assert.equal(await page.inputValue('#fmsg'), 'Unsaved note for this customer');
  console.log('PASS reopening preserves only edited fields and displays the current fee');
  await page.evaluate(() => {
    document.querySelector('[data-act="oact"][data-arg="draft"]').click();
    const msg = document.querySelector('#fmsg');
    msg.value = 'Changed during save';
    msg.dispatchEvent(new Event('input', { bubbles: true }));
    window.locked = [...document.querySelectorAll('[data-act="oact"], [data-act="delReq"], #pvf')].every(b => b.disabled);
  });
  assert.ok(await page.evaluate(() => window.locked));
  await page.waitForSelector('[data-act="oact"][data-arg="draft"]:enabled');
  assert.equal(await page.inputValue('#fmsg'), 'Changed during save');
  await page.locator('#app [data-act="ov"][data-arg="reqs"]').click();
  await page.locator('[data-act="oreq"]').filter({ hasText: 'Rahul Meena' }).click();
  assert.equal(await page.inputValue('#fmsg'), 'Changed during save');
  console.log('PASS actions locked and in-flight edits retained after save and reopen');
  await page.fill('#ffee','-50');
  await page.click('[data-act="oact"][data-arg="draft"]');
  await page.waitForFunction(()=>/non-negative|शून्य/.test(document.querySelector('#toast').textContent));
  await page.fill('#ffee','1,500.50');
  // A failed deletion must never check the missing-file acknowledgement itself.
  await page.evaluate(()=>{
    const get=window.MOCK.ownerGet;
    window.MOCK.ownerGet=(...args)=>({...get(...args),cleanup:'delete',cleanupFile:'missing-image'});
    window.missingRetries=[];
    window.MOCK.ownerAct=(_token,_id,action,params)=>{
      if(action!=='delete') throw Error('Unexpected action');
      window.missingRetries.push(params.confirmGone || '');
      if(!params.confirmGone) throw Error('CLEANUP');
      return null;
    };
  });
  await remove.click();await remove.click();
  await page.waitForSelector('#confirmGone');
  assert.equal(await page.isChecked('#confirmGone'),false);
  assert.equal(await page.getAttribute('a[href*="missing-image"]','href'),'https://drive.google.com/file/d/missing-image/view');
  await page.check('#confirmGone');
  await remove.click();await remove.click();
  await page.waitForSelector('[data-act="oreq"]');
  assert.deepEqual(await page.evaluate(()=>window.missingRetries),['','missing-image']);
  console.log('PASS owner reviews exact missing signature and explicitly retries deletion');
  await page.evaluate(()=>{
    const read=window.MOCK.ownerGet;
    window.MOCK.ownerGet=(...args)=>({...read(...args),cleanup:'purge',cleanupFile:'expired-image',status:'done'});
    window.MOCK.ownerAct=(t,id,action,p)=>{
      window.cleanupAction=[action,p.confirmGone];
      return {...window.MOCK.ownerGet(t,id),cleanup:'',cleanupFile:'',purged:true};
    };
  });
  await page.locator('[data-act=oreq]').first().click();
  await page.waitForSelector('[data-act=retryPurge]');
  assert.equal(await page.locator('[data-act=delReq]').count(),0);
  if(await page.getAttribute('html','lang')!=='hi')await page.locator('[data-act=lang]:visible').first().click();
  const text=await page.locator('label:has(#confirmGone)').innerText();
  assert.doesNotMatch(text,/आवेदन हटाएँ/);assert.match(text,/सफ़ाई जारी रखें/);
  assert.equal(await page.isChecked('#confirmGone'),false);
  await page.check('#confirmGone');
  await page.click('[data-act=retryPurge]');
  await page.waitForFunction(()=>!!window.cleanupAction);
  assert.deepEqual(await page.evaluate(()=>window.cleanupAction),['retryPurge','expired-image']);
  console.log('PASS owner fee validation and dedicated completed cleanup action');
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.locator('[data-act="logout"]:visible').first().click();
  await page.waitForSelector('#pin');
  assert.deepEqual(errors, []);
  console.log('PASS generated demo, owner login, request details, logout');
} finally { await browser.close(); }
