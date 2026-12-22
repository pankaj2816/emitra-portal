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
  page.setDefaultTimeout(5000);
  const errors = [], calls = [], submissions = [];
  page.on('pageerror', e => { errors.push(e.message); console.error(e.message); });
  const { db, api } = vm.runInNewContext(read('src/core.js') + '\n' + read('src/mock.js') +
    '\nconst {db}=mockDb(); ({db,api:makeCore(db)})', { crypto, localStorage: { getItem: () => null, setItem() {} } });
  let mode = 'lost';
  await context.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (url.hostname === 'portal.test' && ['/', '/owner/', '/demo.html'].includes(url.pathname)) {
      const path = url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname;
      return route.fulfill({ contentType: 'text/html; charset=utf-8', body: read(path.slice(1)) });
    }
    if (url.hostname !== 'script.google.com' || req.method() !== 'POST') return route.abort();
    const { fn, a } = req.postDataJSON();
    calls.push(fn);
    if (mode === 'slots-down' && fn === 'visitSlots') return route.abort();
    let result;
    try {
      if (fn === 'uploadPart') {
        const n = parts.uploadPart_(...a);
        if (a[2] === 1) {
          const sent = await page.locator('#transferMeter').evaluate(el => el.value);
          assert.equal(sent, 1800000);
        }
        result = { v: n };
      } else {
        if (a[0]?.staged) parts.restoreParts_(a[0]);
        result = { v: api[fn](...a) };
      }
      if (fn === 'createRequest') {
        submissions.push(a[0].submission);
        if (mode === 'lost') { mode = 'retry'; return route.abort(); }
        if (mode === 'legacy') delete result.v.request;
      }
    } catch (e) { result = { e: e.message }; }
    await route.fulfill({ headers: { 'Access-Control-Allow-Origin': '*' }, json: result });
  });
  const submit = page.locator('[data-act="submitReq"]:visible').first();
  async function fill(large = false) {
    await page.goto('https://portal.test/#svc=aadhaar');
    await page.waitForSelector('#cn');
    for (const i of [0,1]) {
      await page.locator('input[data-doc="' + i + '"]:not([capture])').setInputFiles({
        name: 'sample.pdf', mimeType: 'application/pdf', buffer: large ? Buffer.concat([Buffer.from('%PDF-1.4'), Buffer.alloc(850000, 65)]) : Buffer.from('%PDF-1.4\n%%EOF')
      });
      await page.locator('.dpdf').nth(i).waitFor();
    }
    await page.fill('#cn', 'Synthetic Test');
    await page.fill('#cm', '9000000001');
    await page.check('#cok');
    await submit.click();
  }
  await fill(true);
  await page.waitForFunction(() => document.querySelector('#toast').textContent.length > 0);
  await submit.click();
  await page.waitForSelector('#modal.on .big');
  assert.equal(calls.filter(x => x === 'uploadPart').length, 4);
  assert.equal(parts.entries.size, 0);
  assert.equal(submissions.length, 2);
  assert.match(submissions[0], /^[0-9a-f]{32}$/);
  assert.equal(submissions[0], submissions[1]);
  assert.equal(db.all().length, 1);
  assert.equal(calls.includes('getRequest'), false);
  assert.equal(await page.locator('#modal.on .big').first().textContent(), db.all()[0].id);
  console.log('PASS lost response, same token on retry, one row, receipt, no follow-up read');
  await page.goto('about:blank');
  mode = 'legacy';
  await fill();
  await page.waitForSelector('#modal.on .big');
  assert.equal(db.all().length, 2);
  assert.notEqual(submissions[2], submissions[1]);
  assert.equal(await page.locator('#modal.on .big').first().textContent(), db.all()[1].id);
  console.log('PASS intentional new submission and legacy receipt');
  await page.goto('about:blank');
  await page.goto('https://portal.test/');
  await page.locator('[data-act="visit"]:visible').first().click();
  await page.locator('[data-act="vtime"]:enabled').first().click();
  await page.fill('#vname', 'Local Test');
  await page.fill('#vmob', '9000000001');
  mode = 'slots-down';
  await page.click('[data-act="visitBook"]');
  await page.waitForSelector('#modal.on .okbig');
  assert.equal(db.visitAll()[0].status, 'booked');
  await page.locator('#modal.on [data-act="closeModal"]').first().click();
  const cancel = page.locator('[data-act="visitCancel"]').first();
  await cancel.click();
  await cancel.click();
  await cancel.waitFor({ state: 'hidden' });
  assert.equal(db.visitAll()[0].status, 'cancelled');
  assert.equal(calls.filter(fn => fn === 'visitBook').length, 1);
  console.log('PASS booking and cancellation survive failed slot refresh');
  await page.goto('https://portal.test/demo.html');
  await page.waitForSelector('[data-act="svc"]');
  await page.locator('[data-act="role"][data-arg="owner"]').first().click();
  await page.fill('#pin', '123456');
  await page.click('[data-act="login"]');
  await page.locator('[data-act="filter"][data-arg="inactive"]').click();
  await page.locator('[data-act="filter"][data-arg="all"]').click();
  await page.locator('[data-act="oreq"]').filter({ hasText: 'Rahul Meena' }).click();
  await page.waitForSelector('[data-act="odlAll"]');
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
      if (window.testOps.length === 1) original(token, id, 'draft', { fee: 777 });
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
      if (action === 'archive') previous(token, id, 'draft', { fee: 888 });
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
  await page.setViewportSize({ width: 1366, height: 850 });
  await page.locator('[data-act="logout"]:visible').first().click();
  await page.waitForSelector('#pin');
  assert.deepEqual(errors, []);
  console.log('PASS generated demo, owner login, request details, logout');
} finally { await browser.close(); }
