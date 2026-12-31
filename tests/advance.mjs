// Optional browser test for the advance and balance payments. Requires playwright-core and Chrome.
// Customer site and owner page share one simulated backend. Every request is intercepted.
// Run from the repository root: node tests/advance.mjs [folder for screenshots]
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { deflateSync } from 'node:zlib';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)('playwright-core');
const read = p => readFileSync(p, 'utf8'), shots = process.argv[2];
const browser = await chromium.launch({ channel: 'chrome' });
try {
  const { api, db } = vm.runInNewContext(read('src/core.js') + '\n' + read('src/mock.js') +
    '\nconst {db}=mockDb(), c=db.cfg(); c.shop.upi="shop@bank"; db.setCfg(c); ({api:makeCore(db),db})', { crypto, localStorage: { getItem: () => null, setItem() {} } });
  const errors = [];
  let drop = '';   // 'before' loses the request on its way, 'after' loses only the reply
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
      if (fn === 'createRequest' && drop === 'before') return route.abort();
      try { json = { v: api[fn](...a) }; } catch (e) { json = { e: e.message }; }
      if (fn === 'createRequest' && drop === 'after' && !a[0].receiptOnly) { drop = ''; return route.abort(); }
      return route.fulfill({ headers: { 'access-control-allow-origin': '*' }, json });
    });
    await page.goto('https://portal.test' + path);
    return page;
  }
  const shot = async (page, sel, name) => shots && page.locator(sel).first().screenshot({ path: shots + '/' + name + '.png' });
  const image = { name: 'shot.png', mimeType: 'image/png', buffer: readFileSync('icon-192.png') };

  // Customer pays inside the form and sends the payment together with the documents
  const c = await open('/#svc=aadhaar', { width: 390, height: 844 });
  await c.waitForSelector('#paymentQR svg');
  assert.match(await c.getAttribute('#payScan a.btn', 'href'), /pa=shop%40bank.*am=50&.*advance/);
  assert.match(await c.innerText('#paymentPanel'), /₹50[\s\S]*Service fee ₹100[\s\S]*₹50/);
  for (const i of [0, 1]) {
    await c.setInputFiles(`input[data-doc="${i}"]:not([capture])`, image);
    await c.locator('.dprev img').nth(i).waitFor();
  }
  await c.fill('#cn', 'Test Customer'); await c.fill('#cm', '9000000001'); await c.check('#cok');
  const send = page => page.locator('[data-act=submitReq]:visible').first().click();
  await send(c);
  await c.waitForFunction(() => /Pay the advance/.test(document.querySelector('#formError')?.textContent));
  await c.fill('#utr', '123'); await send(c);
  await c.waitForFunction(() => /12 digits/.test(document.querySelector('#formError')?.textContent));
  await c.fill('#utr', '');
  await c.setInputFiles('#payf', image);
  await c.waitForSelector('.payproof img');
  assert.ok(await c.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  await shot(c, '#app', '1-customer-pays-in-form');
  // Internet drops while sending: nothing is lost, and sending again saves one request with the payment
  drop = 'before'; await send(c);
  await c.waitForFunction(() => !document.querySelector('[data-act=submitReq]').disabled && document.querySelector('#toast').classList.contains('on'));
  assert.equal(db.all().length, 0);
  assert.equal(await c.locator('.payproof img').count(), 1);
  assert.equal(await c.locator('.dprev img').count(), 2);
  assert.equal(await c.inputValue('#cn'), 'Test Customer');
  if (!await c.isChecked('#cok')) await c.check('#cok');
  drop = 'after'; await send(c);
  await c.waitForSelector('#modal.on');
  assert.match(await c.innerText('#modal'), /payment details were sent/);
  await shot(c, '#modal', '2-customer-sent');
  await c.locator('#modal [data-act=closeModal]').first().click();
  await c.waitForSelector('#advanceSent');
  assert.deepEqual(Array.from(db.all(), r => [r.adv.need, r.adv.pay.amount, r.adv.pay.ok, !!r.adv.pay.proof.id]), [[50, 50, false, true]]);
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
  await o.evaluate(() => { document.querySelector('#toast').textContent = ''; });
  await o.click('[data-act=saveSet]');
  await o.waitForFunction(() => document.querySelector('#toast').textContent === 'Saved');
  assert.deepEqual([db.cfg().shop.adv, db.cfg().services.find(s => s.id === 'pan').adv], [25, 40]);
  const n = await open('/#svc=pan', { width: 390, height: 844 });
  await n.waitForFunction(() => /₹40/.test(document.querySelector('#payHead')?.textContent));
  await n.fill('#utr', '444444444444');
  await n.locator('header [data-act=lang]').first().evaluate(el => el.click());
  await n.waitForFunction(() => /अग्रिम/.test(document.querySelector('#payHead')?.textContent));
  assert.equal(await n.inputValue('#utr'), '444444444444');
  // Cash customers can still send the form. Their advance stays due until the shop takes it.
  await n.check('#paycash');
  assert.ok(await n.isHidden('#payUpi'));
  const docs = await n.locator('.docrow').count();
  for (let i = 0; i < docs; i++) { await n.setInputFiles(`input[data-doc="${i}"]:not([capture])`, image); await n.locator('.dprev').nth(i).waitFor(); }
  assert.ok(await n.isChecked('#paycash'));
  await n.fill('#cn', 'Cash Customer'); await n.fill('#cm', '9000000003'); await n.check('#cok'); await send(n);
  await n.waitForSelector('#modal.on');
  assert.deepEqual([db.all().find(r => r.name === 'Cash Customer').adv.need, db.all().find(r => r.name === 'Cash Customer').adv.pay], [40, null]);
  // Print service: hidden until the owner writes prices
  await o.locator('[data-act=ov][data-arg=services]:visible').first().click();
  await o.click('[data-arg="+print"]');
  await o.click('[data-act=saveSvc]');
  await o.waitForFunction(() => /at least one print price/.test(document.querySelector('#toast').textContent));
  await o.fill('#prbw', '5'); await o.fill('#prcolour', '10'); await o.fill('#prphoto', '20');
  await o.click('[data-act=previewSvc]'); await o.waitForSelector('#servicePreview #printAdd');
  await o.locator('#modal [data-act=closeModal]').first().click();
  await shot(o, '#serviceEditor', '9-owner-print-prices');
  await o.click('[data-act=saveSvc]');
  await o.waitForFunction(() => /₹5.*₹10.*₹20/.test(document.querySelector('#printCard')?.textContent));
  await shot(o, '#printCard', '10-owner-print-box');

  const p = await open('/', { width: 390, height: 844 });
  await p.locator('.svc').filter({ hasText: 'Print documents' }).click();
  await p.waitForSelector('#printAdd');
  await p.waitForFunction(() => /see the amount/.test(document.querySelector('#paymentPanel').textContent));
  await p.locator('[data-act=submitReq]:visible').first().click();
  await p.fill('#cm', '9000000002'); await p.fill('#cn', 'Print Customer'); await p.check('#cok');
  await p.locator('[data-act=submitReq]:visible').first().click();
  await p.waitForFunction(() => /at least one file/.test(document.querySelector('#formError')?.textContent));
  const pdf = (name, body) => ({ name, mimeType: 'application/pdf', buffer: Buffer.concat([Buffer.from('%PDF-1.5\n'), ...body.map(x => Buffer.from(x))]) });
  const packed = deflateSync('<</Type/Pages/Count 4>> <</Type /Page>> <</Type/Page>> <</Type/Page>> <</Type/Page>>');
  await p.setInputFiles('#printAdd input', [image,
    pdf('notes.pdf', ['<</Type /Pages>> <</Type /Page>> <</Type /Page>>']),
    pdf('packed.pdf', ['1 0 obj <</Type/ObjStm/N 5/Filter/FlateDecode>> stream\r\n', packed, '\r\nendstream']),
    pdf('unknown.pdf', ['nothing readable']), { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('x') }]);
  await p.waitForSelector('[data-popt="3|pages"]');
  assert.deepEqual([await p.inputValue('[data-popt="1|pages"]'), await p.inputValue('[data-popt="2|pages"]'), await p.inputValue('[data-popt="3|pages"]')], ['2', '4', '']);
  assert.equal(await p.inputValue('#cn'), 'Print Customer');
  await p.locator('[data-act=submitReq]:visible').first().click();
  await p.waitForFunction(() => /number of pages/.test(document.querySelector('#formError')?.textContent));
  await p.click('[data-act=discardFile][data-arg="1"]');
  await p.fill('[data-popt="3|pages"]', '3'); await p.fill('[data-popt="2|copies"]', '2');
  await p.selectOption('[data-popt="0|print"]', 'photo');
  await p.setInputFiles('#printAdd input', [image]);           // more files later keep the choices made so far
  await p.waitForSelector('[data-popt="4|copies"]');
  assert.deepEqual([await p.inputValue('[data-popt="0|print"]'), await p.inputValue('[data-popt="2|copies"]')], ['photo', '2']);
  // photo 20 + 4 pages x 2 x 5 + 3 pages x 5 + 5 = 80, advance 25% = 20
  assert.match(await p.innerText('#printTotal'), /₹80[\s\S]*₹20[\s\S]*₹60/);
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  // The QR follows the total until the customer has paid, then keeps the amount they paid
  const am = () => p.getAttribute('#payScan a.btn', 'href').then(h => h.match(/am=([\d.]+)/)[1]);
  assert.equal(await am(), '20');
  await p.fill('[data-popt="2|copies"]', '4'); assert.equal(await am(), '30');
  await p.fill('[data-popt="2|copies"]', '2'); assert.equal(await am(), '20');
  await p.fill('#utr', '333333333333');
  await p.fill('[data-popt="2|copies"]', '4');
  assert.deepEqual([await am(), await p.inputValue('#utr')], ['20', '333333333333']);
  assert.match(await p.innerText('#printTotal'), /₹120[\s\S]*₹20[\s\S]*₹100/);
  await p.fill('[data-popt="2|copies"]', '2');
  await shot(p, '#app', '11-customer-print-order');
  await send(p);
  await p.waitForSelector('#modal.on'); await p.locator('#modal [data-act=closeModal]').first().click();
  await p.waitForSelector('#advanceSent');
  assert.match(await p.innerText('#app'), /Pages 3 · Copies 1 · Black and white/);

  const findPrint = async () => { await o.locator('[data-act=ov][data-arg=reqs]:visible').first().click(); await o.click('[data-act=reload]'); await o.click('[data-act=filter][data-arg=all]'); await o.locator('[data-act=oreq]').filter({ hasText: 'Print Customer' }).click(); };
  await findPrint();
  assert.ok(await o.isDisabled('[data-arg=ready]'));
  assert.equal(await o.locator('[data-arg=preview]').count(), 0);
  await o.click('[data-arg=advOk]'); await o.waitForSelector('[data-arg=ready]:enabled');
  await shot(o, '#app', '12-owner-print-order');
  await o.fill('#ffee', '85'); await o.click('[data-arg=ready]');
  await o.waitForSelector('[data-arg=cash]');
  await p.click('[data-act=refresh]'); await p.waitForFunction(() => /prints are ready/.test(document.querySelector('.nextbox').textContent));
  assert.match(await p.getAttribute('#paymentPanel a.btn', 'href'), /am=65&/);
  await shot(p, '#app', '13-customer-prints-ready');
  await o.click('[data-arg=cash]'); await o.waitForSelector('[data-arg=done]:enabled');
  await p.click('[data-act=refresh]'); await p.waitForFunction(() => /collect them/.test(document.querySelector('.nextbox').textContent));
  await o.click('[data-arg=done]');
  await o.waitForFunction(() => /Completed/.test(document.querySelector('.actcard')?.textContent));
  await p.click('[data-act=refresh]'); await p.waitForFunction(() => document.querySelectorAll('.tl li.done').length === 6);
  assert.equal(db.all().find(r => r.print).print.length, 4);
  assert.deepEqual(errors, []);
  console.log('PASS advance, rejection, confirmation, balance, settings, print orders');
} finally { await browser.close(); }
