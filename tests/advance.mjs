// Optional browser test for the advance and balance payments. Requires playwright-core and Chrome.
// Customer site and owner page share one simulated backend. Every request is intercepted.
// Run from the repository root: node tests/advance.mjs [folder for screenshots]
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const read = p => readFileSync(p, 'utf8'), shots = process.argv[2];
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const { api, db } = vm.runInNewContext(read('src/core.js') + '\n' + read('src/mock.js') +
    '\nconst {db}=mockDb(), c=db.cfg(); c.shop.upi="shop@bank"; db.setCfg(c); ({api:makeCore(db),db})', { crypto, localStorage: { getItem: () => null, setItem() {} } });
  const errors = [];
  async function open(path, viewport) {
    const page = await browser.newPage({ viewport, serviceWorkers: 'block', deviceScaleFactor: shots ? 2 : 1 });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    page.on('dialog', d => d.accept());
    await page.route('**/*', route => {
      const req = route.request(), url = new URL(req.url());
      if (url.hostname === 'portal.test') {
        const file = '.' + (url.pathname.endsWith('/') ? url.pathname + 'index.html' : url.pathname);
        return /\.(html|js|json|webp|woff2|png)$/.test(file) ? route.fulfill({ path: file }) : route.abort();
      }
      if (url.hostname === 'accounts.google.com') return route.fulfill({ contentType: 'text/javascript', body:
        "window.google={accounts:{id:{initialize(o){this.cb=o.callback},renderButton(el){el.innerHTML='<button>Test sign-in</button>';el.firstChild.onclick=()=>this.cb({credential:'test'})}}}}" });
      if (url.hostname !== 'script.google.com' || req.method() !== 'POST') return route.abort();
      const { fn, a } = req.postDataJSON();
      let json;
      try { json = { v: api[fn](...a) }; } catch (e) { json = { e: e.message }; }
      return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json });
    });
    await page.goto('https://portal.test' + path);
    return page;
  }
  const shot = async (page, sel, name) => shots && page.locator(sel).first().screenshot({ path: shots + '/' + name + '.png' });
  const image = { name: 'shot.png', mimeType: 'image/png', buffer: readFileSync('icon-192.png') };

  // Customer sends documents and sees the advance before and after sending
  const c = await open('/#svc=aadhaar', { width: 390, height: 844 });
  await c.waitForSelector('#advanceInfo');
  await c.waitForFunction(() => /₹50/.test(document.querySelector('#advanceInfo').textContent));
  await shot(c, '.card:has(#advanceInfo)', '1-customer-before-sending');
  for (const i of [0, 1]) {
    await c.setInputFiles(`input[data-doc="${i}"]:not([capture])`, image);
    await c.locator('.dprev img').nth(i).waitFor();
  }
  await c.fill('#cn', 'Test Customer'); await c.fill('#cm', '9000000001'); await c.check('#cok');
  await c.locator('[data-act=submitReq]:visible').first().click();
  await c.waitForSelector('#modal.on');
  assert.match(await c.innerText('#modal'), /pay the advance/);
  await c.locator('#modal [data-act=closeModal]').first().click();
  await c.waitForSelector('#paymentQR svg');
  assert.match(await c.getAttribute('#paymentPanel a.btn', 'href'), /pa=shop%40bank.*am=50&.*advance/);
  assert.match(await c.innerText('#paymentPanel'), /₹50[\s\S]*Service fee ₹100[\s\S]*₹50/);
  assert.ok(await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(c, '#app', '2-customer-pays-advance');
  await c.setInputFiles('#payf', image);
  await c.waitForSelector('.payproof img');
  await c.click('[data-act=paid]');
  await c.waitForSelector('#advanceSent');
  const id = db.all()[0].id;

  // Owner sees it under payments to confirm, and cannot send the form before confirming
  const o = await open('/owner/', { width: 1100, height: 900 });
  await o.click('#gbtn button'); await o.fill('#pin', '123456'); await o.click('[data-act=login]');
  await o.click('[data-act=filter][data-arg=pay]');
  await o.click('[data-act=oreq]');
  await o.waitForSelector('#advanceBox');
  assert.ok(await o.isDisabled('[data-arg=preview]'));
  await o.fill('#fmsg', 'Kept while confirming');
  await shot(o, '.actcard', '3-owner-confirms-advance');
  await o.click('#advanceBox [data-act=ofile]');
  await o.waitForSelector('#modal.on img');
  await o.locator('#modal [data-act=closeModal]').first().click();
  await o.click('[data-act=payBadBox]'); await o.fill('#pbmsg', 'No such payment'); await o.click('[data-arg=advBad]');
  await o.waitForSelector('[data-arg=advCash]');

  // Rejected: the customer is told why and pays again with a UTR
  const refresh = () => c.click('[data-act=refresh]');
  await refresh();
  await c.waitForFunction(() => document.querySelector('.note.bad')?.textContent.includes('No such payment'));
  await c.fill('#utr', '111111111111'); await c.click('[data-act=paid]');
  await c.waitForSelector('#advanceSent');
  const reopen = async () => { await o.click('#app [data-act=ov][data-arg=reqs]'); await o.click('[data-act=reload]'); await o.click('[data-act=filter][data-arg=all]'); await o.click('[data-act=oreq]'); };
  await reopen();
  await o.click('[data-arg=advOk]');
  await o.waitForSelector('[data-arg=preview]:enabled');
  assert.equal(await o.inputValue('#fmsg'), 'Kept while confirming');
  await o.fill('#ffee', '130');
  await o.locator('.ofields:not(#advAsk)').evaluate(el => { el.open = true; });
  await o.fill('[data-field="Full name"]', 'Test Customer');
  await o.click('[data-arg=preview]');
  await o.waitForSelector('[data-arg=advOk]', { state: 'detached' });

  // Customer checks, signs and pays only the balance
  await refresh();
  await c.waitForSelector('#approvalDue');
  assert.match(await c.innerText('#approvalDue'), /₹80/);
  await shot(c, '.card:has(#approvalDue)', '4-customer-signs');
  await c.locator('#sig').scrollIntoViewIfNeeded();
  const b = await c.locator('#sig').boundingBox();
  await c.mouse.move(b.x + 20, b.y + 20); await c.mouse.down(); await c.mouse.move(b.x + 120, b.y + 50, { steps: 5 }); await c.mouse.up();
  await c.fill('#sname', 'Test Customer'); await c.check('#sok'); await c.click('[data-act=sign]');
  await c.waitForSelector('#modal.on');
  await c.locator('#modal [data-act=closeModal]').first().click();
  await c.waitForSelector('#paymentQR svg');
  assert.match(await c.getAttribute('#paymentPanel a.btn', 'href'), /am=80&/);
  await shot(c, '#paymentPanel', '5-customer-pays-balance');
  await c.fill('#utr', '111111111111'); await c.click('[data-act=paid]');
  await c.waitForFunction(() => /already used/.test(document.querySelector('#toast').textContent));
  await c.fill('#utr', '222222222222'); await c.click('[data-act=paid]');
  await c.waitForSelector('#utr', { state: 'detached' });
  await reopen();
  await o.waitForSelector('[data-arg=confirmPay]');
  assert.match(await o.innerText('.actcard'), /Balance\s+₹80[\s\S]*Total ₹130[\s\S]*₹50/);
  await shot(o, '.actcard', '6-owner-confirms-balance');
  await o.click('[data-arg=confirmPay]');
  await o.fill('#appno', 'APP-1'); await o.click('[data-arg=submitted]');
  await o.waitForSelector('[data-arg=done]');
  await o.click('#app [data-act=ov][data-arg=reqs]');
  assert.match(await o.innerText('.kpi.money'), /₹130/);
  assert.equal(api.ownerGet(api.ownerLogin('123456'), id).received, 130);
  await refresh();
  await c.waitForFunction(() => document.querySelectorAll('.tl li.done').length === 7);

  // Settings: one percentage for the shop, own amount for a service
  await o.locator('[data-act=ov][data-arg=services]:visible').first().click();
  await o.click('[data-act=editSvc][data-arg=pan]');
  assert.match(await o.getAttribute('#sadv', 'placeholder'), /50%/);
  await o.fill('#sadv', '200'); await o.click('[data-act=saveSvc]');
  await o.waitForFunction(() => /more than the fee/.test(document.querySelector('#toast').textContent));
  await o.fill('#sadv', '40');
  await shot(o, '#serviceEditor', '7-owner-service-advance');
  await o.click('[data-act=saveSvc]');
  await o.waitForSelector('[data-act=editSvc][data-arg=pan]');
  await o.locator('[data-act=ov][data-arg=settings]:visible').first().click();
  await o.fill('#gadv', '25'); await shot(o, '.set:has(#gadv)', '8-owner-settings');
  await o.click('[data-act=saveSet]');
  await o.waitForFunction(() => document.querySelector('#toast').textContent === 'Saved');
  assert.deepEqual([db.cfg().shop.adv, db.cfg().services.find(s => s.id === 'pan').adv], [25, 40]);
  const n = await open('/#svc=pan', { width: 390, height: 844 });
  await n.waitForFunction(() => /₹40/.test(document.querySelector('#advanceInfo')?.textContent));
  await n.locator('header [data-act=lang]').first().evaluate(el => el.click());
  await n.waitForFunction(() => /अग्रिम/.test(document.querySelector('#advanceInfo')?.textContent));
  assert.deepEqual(errors, []);
  console.log('PASS advance, rejection, confirmation, balance, settings');
} finally { await browser.close(); }
