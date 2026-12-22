// Run with Node 22+ from the repo root: node --test tests/portal.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = path => readFileSync(path, 'utf8').replaceAll('\r\n', '\n');
const core = read('src/core.js');
const app = read('src/app.js');
const mock = read('src/mock.js');
const file = label => ({ label, name: 'sample.png', data: 'data:image/png;base64,AAAA' });
const payload = () => ({
  svc: 'aadhaar', name: 'Test', mobile: '9000000001', consent: true,
  submission: 'a'.repeat(32),
  docs: ['Aadhaar card', 'Proof of address (bill or bank passbook)'].map(file)
});

function setup() {
  let state;
  const localStorage = { getItem: () => null, setItem: (_, s) => { state = JSON.parse(s); } };
  const { db, api } = vm.runInNewContext(core + '\n' + mock +
    '\nconst {db} = mockDb(); ({db, api: makeCore(db)})', { localStorage, crypto });
  return { db, api, files: () => Object.keys(state?.files || {}) };
}

test('same submission returns original receipt, intentional new submission succeeds', () => {
  const { api, db, files } = setup();
  const a = api.createRequest(payload());
  assert.deepEqual(a.request, api.getRequest(a.id, payload().mobile, a.key));
  assert.equal(a.request.submission, undefined);
  assert.deepEqual(api.createRequest(payload()), a);
  assert.equal(db.all().length, 1);
  assert.equal(files().length, 2);
  assert.notEqual(api.createRequest({ ...payload(), submission: 'b'.repeat(32) }).id, a.id);
  assert.throws(() => api.createRequest({ ...payload(), submission: 'bad' }), /DETAILS/);
  assert.ok(api.createRequest({ ...payload(), submission: undefined }).id);
});

test('overlapping retries commit only once and discard losing uploads', () => {
  const { api, db, files } = setup();
  const original = db.saveFile;
  let winner;
  db.saveFile = (...args) => {
    db.saveFile = original;
    winner = api.createRequest(payload());
    return original(...args);
  };
  const result = api.createRequest(payload());
  assert.equal(result.id, winner.id);
  assert.equal(db.all().length, 1);
  assert.equal(files().length, 2);
});

test('partial upload and failed sheet write do not leave files', () => {
  const { db, api, files } = setup();
  const save = db.saveFile;
  db.saveFile = (...args) => {
    if (files().length) throw Error('UPLOAD');
    return save(...args);
  };
  assert.throws(() => api.createRequest(payload()), /UPLOAD/);
  assert.deepEqual(files(), []);
  db.saveFile = save;
  db.put = () => { throw Error('WRITE'); };
  assert.throws(() => api.createRequest(payload()), /WRITE/);
  assert.deepEqual(files(), []);
  assert.equal(db.all().length, 0);
});

test('lost acknowledgement retains committed files and retry recovers receipt', () => {
  const { db, api, files } = setup();
  const put = db.put;
  db.put = r => { put(r); throw Error('FLUSH'); };
  assert.throws(() => api.createRequest(payload()), /FLUSH/);
  const result = api.createRequest(payload());
  assert.equal(result.id, db.all()[0].id);
  assert.equal(files().length, 2);
});

test('customer corrections and owner preview replacements survive failed writes', () => {
  const { db, api, files } = setup();
  const { id, key } = api.createRequest(payload());
  const token = api.ownerLogin('123456');
  const preview = () => api.ownerAct(token, id, 'previewFile', { rev: api.ownerGet(token, id).rev, file: file('draft') });
  preview();
  api.ownerAct(token, id, 'fix', { rev: api.ownerGet(token, id).rev, msg: 'replace' });
  const resend = () => api.custResend(id, payload().mobile, key, [file('Aadhaar card')], api.getRequest(id, payload().mobile, key).rev);
  const old = files(), put = db.put;
  db.put = () => { throw Error('WRITE'); };
  for (const action of [preview, resend]) {
    assert.throws(action, /WRITE/);
    assert.deepEqual(files(), old);
  }
  db.put = put;
  preview();
  resend();
  assert.equal(files().length, 3);
  assert.deepEqual(files().filter(id => old.includes(id)), [old[1]], 'unchanged address proof must survive');
});

test('notification counter failures cannot turn writes into errors', () => {
  const { db, api } = setup();
  db.push = { count: () => 1 };
  const tries = db.tries;
  db.tries = k => {
    if (['pushn', 'chatmail'].includes(k)) throw Error('CACHE');
    return tries(k);
  };
  assert.equal(api.createRequest(payload()).id, db.all()[0].id);
});

test('cancel alert fires after lock release and never after failure', () => {
  const { db, api } = setup();
  db.visitPut({ id: 'V1', key: 'test', status: 'booked', date: '2030-01-01', time: '12:00' });
  let locked = false;
  const events = [];
  db.tx = fn => { locked = true; try { return fn(); } finally { locked = false; } };
  db.push = { count: () => 1, send: () => events.push(locked) };
  assert.equal(api.visitCancel('V1', 'test').status, 'cancelled');
  assert.throws(() => api.visitCancel('V1', 'test'), /STATE/);
  assert.deepEqual(events, [false]);
});

test('all generated scripts parse and generated backend matches source', () => {
  assert.equal(read('apps-script/Core.gs'), core);
  for (const path of ['apps-script/Code.gs', 'src/app.js', 'sw.js']) new vm.Script(read(path));
  for (const path of ['index.html','owner/index.html','demo.html','apps-script/Index.html']) {
    const html = read(path);
    assert.match(html, /submissionToken/);
    if (['index.html', 'owner/index.html'].includes(path)) assert.match(html, /min-height:100vh" aria-busy="true"/);
    for (const [, js] of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new vm.Script(js);
  }
});

// Execute the actual page helpers with deterministic Cache Storage and network doubles.
function section(start, end) {
  const i = app.indexOf(start), j = app.indexOf(end, i);
  assert.ok(i >= 0 && j > i);
  return app.slice(i, j);
}

test('owner and worker share settings, migrate legacy entries and never replay stale messages', async () => {
  const entries = new Map(), handlers = {}, alerts = [];
  const storage = path => {
    const key = name => new URL(name, 'https://portal.test' + path).pathname;
    return { open: async () => ({
      match: async name => entries.get(key(name))?.clone(),
      put: async (name, value) => entries.set(key(name), value),
      delete: async name => entries.delete(key(name))
    }) };
  };
  const page = vm.runInNewContext(section('const PUSHC =', 'const u8 =') +
    '\n({setPushCfg,pushCfg})', { caches: storage('/owner/'), Response, window: { caches: {} } });
  const cfg = { api: 'mock', k: 'test', since: 0 };
  entries.set('/owner/cfg', Response.json(cfg));
  const options = [];
  let offline = false;
  vm.runInNewContext(read('sw.js'), {
    self: { addEventListener: (name, handler) => { handlers[name] = handler; },
      registration: { getNotifications: async () => alerts, showNotification: (title, opts) => {
        alerts.push(title); options.push(opts);
      } } },
    caches: storage('/sw.js'), Response, setTimeout, clearTimeout, AbortController,
    fetch: async () => {
      if (offline) throw Error('Offline');
      return Response.json({ v: alerts.length ? [] : [{ t: 'sample', b: 'test', at: 7 }] });
    }
  });
  const push = () => handlers.push({ waitUntil: promise => promise });
  await push();
  assert.deepEqual(alerts, ['sample']);
  assert.equal((await page.pushCfg()).since, 7);
  assert.equal(entries.has('/owner/cfg'), false);
  await page.setPushCfg({ ...cfg, last: [{ t: 'old' }] });
  assert.ok(entries.has('/cfg'));
  for (let i = 0; i < 3; i++) {
    await push();
    assert.equal(alerts.length, i + 2);
    assert.equal(options.at(-1).renotify, false);
  }
  offline = true;
  await push();
  assert.equal(alerts.length, 5);
  assert.equal(alerts.at(-1), 'New activity');
  assert.equal(options.at(-1).renotify, true);
  assert.notEqual(options.at(-1).silent, true);
  await page.setPushCfg(null);
  assert.equal(entries.size, 0);
});

test('device backup migrates to shared path and logout removes both keys', async () => {
  const entries = new Map([['/owner/dev', new Response('a'.repeat(64))]]);
  const caches = { open: async () => ({ match: k => entries.get(k), put: (k,v) => entries.set(k,v), delete: k => entries.delete(k) }) };
  const device = vm.runInNewContext(section('let deviceWrite =', '// installed app: remember') +
    '\n({devBackup,setDev,flush:()=>deviceWrite})', { DEV: '', API: true, caches, window: { caches }, Response });
  await device.devBackup();
  await device.flush();
  assert.deepEqual([...entries.keys()], ['/dev']);
  device.setDev('');
  await device.flush();
  assert.equal(entries.size, 0);
});

test('late file responses cannot refill the cache after logout', async () => {
  let finish;
  const r = { id: 'test' };
  const docs = vm.runInNewContext(section('let FC =', 'const safeName =') +
    '\n({getDoc,clearDocs,keys:()=>Object.keys(FC)})', {
    ui: { pin: 'session' }, OR: r, call: () => new Promise(resolve => { finish = resolve; })
  });
  const download = docs.getDoc(r, 'file');
  docs.clearDocs();
  finish({ data: 'sample' });
  await assert.rejects(download, /STALE/);
  assert.equal(docs.keys().length, 0);
});

test('unchanged dashboard polls skip both reads, changes refresh independently, old clients work', () => {
  const { db, api } = setup();
  const token = api.ownerLogin('123456');
  let versions = { rqv: 'a', chatv: 'a' };
  db.versions = () => ({ ...versions });
  let lists = 0, chats = 0;
  db.all = () => { lists++; return []; };
  db.chatAll = () => { chats++; return []; };
  const boot = api.ownerBoot(token);
  const seen = boot.versions;
  const poll = () => api.ownerPoll(token, { list: 1, versions: seen });
  assert.equal(poll().list, undefined);
  assert.equal(poll().chats, undefined);
  assert.deepEqual([lists, chats], [1, 1]);
  versions.chatv = 'b';
  assert.ok(poll().chats);
  assert.deepEqual([lists, chats], [1, 2]);
  versions = { rqv: 'b', chatv: 'a' };
  assert.ok(poll().list);
  assert.deepEqual([lists, chats], [2, 2]);
  api.ownerPoll(token, { list: 1 });
  assert.deepEqual([lists, chats], [3, 3]);
  versions = {};
  poll();
  assert.deepEqual([lists, chats], [4, 4]);
  assert.throws(() => api.ownerPoll('expired', { versions: seen }), /SESSION/);
});

test('Sheets adapter reads existing column G and publishes versions after flush', () => {
  const code = read('apps-script/Code.gs');
  const events = [], values = {};
  const cache = {
    getAll: () => ({ ...values }),
    put: (k, v) => { values[k] = v; events.push(k); }
  };
  const row = { id: 'MC-1001', submission: 'abc', created: 1 };
  const sheet = {
    getLastRow: () => 2, appendRow: () => events.push('write'),
    getRange: (...args) => ({
      createTextFinder: text => ({
        matchEntireCell: () => ({ findNext: () => null }),
        matchCase: () => ({ findNext: () => {
          assert.deepEqual(args, [2,7,1,1]);
          return JSON.stringify(row).includes(text) ? { getValue: () => JSON.stringify(row) } : null;
        } })
      })
    })
  };
  const db = vm.runInNewContext(code.slice(code.indexOf('function gdb_('), code.indexOf('function testEmail()')) + '\ngdb_()', {
    API_CTX_: true,
    PropertiesService: { getScriptProperties: () => ({ getProperty: () => 'sheet' }) },
    CacheService: { getScriptCache: () => cache },
    SpreadsheetApp: { openById: () => ({ getSheetByName: () => sheet }), flush: () => events.push('flush') },
    LockService: { getScriptLock: () => ({ waitLock() {}, releaseLock: () => events.push('release') }) },
    Utilities: { getUuid: () => 'uuid' }, pushDb_: () => ({})
  });
  assert.equal(db.bySubmission('abc').id, row.id);
  assert.equal(db.bySubmission('missing'), null);
  db.tx(() => db.put(row));
  db.tx(() => db.chatPut({ id: 'chat', msgs: [] }));
  assert.deepEqual(events, ['write','flush','rqv','release','write','flush','chatv','release']);
});

test('idle timeout preserves device, explicit logout forgets immediately', async () => {
  const calls = [];
  const ctx = {
    ui: { pin: 'token' }, DEV: 'device', GID: '', API: true, BRAND: {},
    setDev: key => { ctx.DEV = key; }, qcall: async fn => calls.push(fn),
    clearDocs() {}, saveOwn() {}, go() {}
  };
  const logout = vm.runInNewContext('({' + section('  logout: reason', '  reload: async') + '}).logout', ctx);
  logout('idle');
  await Promise.resolve();
  assert.equal(ctx.DEV, 'device');
  assert.equal(ctx.ui.pin, '');
  assert.ok(!calls.includes('ownerDevice'));
  ctx.ui.pin = 'token2';
  logout('');
  assert.equal(ctx.DEV, '');
  assert.equal(ctx.ui.pin, '');
  assert.ok(calls.includes('ownerDevice'));
});

test('network deadlines restore loading state and distinguish uncertain writes', async () => {
  const ctx = {
    API: 'mock', DEV: '', GID: '', AbortController, quiet: false, busy: 0,
    $: () => ({ classList: { add() {}, remove() {} } }),
    setTimeout: fn => queueMicrotask(fn), clearTimeout() {},
    fetch: (_, { signal }) => new Promise((_, reject) => signal.addEventListener('abort', () => reject(Error('timeout'))))
  };
  const call = vm.runInNewContext(section('const call = (fn,', 'const qcall =') + '\ncall', ctx);
  await assert.rejects(call('getPublic'), /TIMEOUT/);
  await assert.rejects(call('createRequest', payload()), /UNCERTAIN/);
  assert.equal(ctx.busy, 0);
});

import { uploadFixture } from './upload-fixture.mjs';

test('acknowledged parts reconstruct exactly, expire safely and do not mix sessions', () => {
  const { entries, uploadPart_, restoreParts_ } = uploadFixture();
  const p = payload();
  const header = 'data:image/png;base64,';
  const raw = ['A'.repeat(1600000), 'B'.repeat(200004)];
  p.docs.forEach((d,i) => { d.length = raw[i].length; d.data = header; });
  const data = raw.join('');
  const send = () => {
    for (let i = 0; i < data.length; i += 1800000) {
      const part = data.slice(i, i + 1800000);
      assert.equal(uploadPart_(p.submission, p.mobile, i / 1800000, part), part.length);
    }
  };
  assert.throws(() => uploadPart_(p.submission, p.mobile, 0, 'x'.repeat(1800001)), /BIG/);
  assert.throws(() => uploadPart_(p.submission, p.mobile, 0, 'invalid!'), /FILE/);
  send();
  assert.throws(() => restoreParts_({ ...p, submission: 'f'.repeat(32) }), /PARTS/);
  entries.delete(entries.keys().next().value);
  assert.throws(() => restoreParts_(p), /PARTS/);
  send();
  restoreParts_(p);
  assert.equal(entries.size, 0);
  p.docs.forEach((d,i) => assert.equal(d.data, header + raw[i]));
});

test('large upload timeout scales with payload, normal reads keep short deadline', async () => {
  const ms = [];
  const call = vm.runInNewContext(section('const call = (fn,', 'const qcall =') + '\ncall', {
    API: 'mock', DEV: '', GID: '', AbortController, quiet: true,
    setTimeout: (_, n) => ms.push(n), clearTimeout() {},
    fetch: async () => Response.json({ v: 1 })
  });
  await call('getPublic');
  await call('uploadPart', 'A'.repeat(1800000));
  await call('createRequest', 'A'.repeat(30000000));
  assert.equal(ms[0], 35000);
  assert.ok(ms[1] > 120000 && ms[1] < ms[2]);
  assert.ok(ms[2] > 480000);
});

test('scheduled cleanup never deletes unfinished records or files, including archived applications', () => {
  for (const status of ['new','review','correction','preview','signed','paid','submitted','done']) {
    const { db, api, files } = setup();
    const { id } = api.createRequest(payload());
    const row = db.get(id);
    row.created = row.doneAt = db.now() - 365 * 864e5;
    row.status = status;
    row.reviewChoice = 'archive';
    db.put(row);
    api.purgeOld();
    assert.equal(db.get(id).status, status);
    assert.equal(files().length, status === 'done' ? 0 : 2);
    assert.equal(!!db.get(id).purged, status === 'done');
  }
});

test('manual keep, archive, restore and explicit deletion enforce session and stale activity checks', () => {
  const { db, api, files } = setup();
  const { id } = api.createRequest(payload());
  const token = api.ownerLogin('123456');
  const activity = api.ownerGet(token, id).activity;
  assert.throws(() => api.ownerAct('expired', id, 'delete'), /SESSION/);
  assert.throws(() => api.ownerAct(token, id, 'delete', { activity: activity - 1 }), /STATE/);
  for (const a of ['keep', 'archive', 'restore']) {
    const result = api.ownerAct(token, id, a, { activity, rev: api.ownerGet(token, id).rev });
    assert.equal(result.archived, a === 'archive');
    assert.equal(result.keep, a === 'keep');
    assert.equal(result.status, 'new');
    assert.equal(files().length, 2);
  }
  api.ownerAct(token, id, 'archive', { rev: api.ownerGet(token, id).rev });
  api.ownerAct(token, id, 'draft', { rev: api.ownerGet(token, id).rev, fee: 20 });
  assert.equal(api.ownerGet(token, id).archived, false);
  api.ownerAct(token, id, 'delete', { rev: api.ownerGet(token, id).rev, activity: api.ownerGet(token, id).activity });
  assert.equal(files().length, 0);
  assert.equal(db.get(id), null);
});

test('document queue deduplicates taps, skips slow connections, and never exceeds two transfers', async () => {
  const r = { id: 'x', docs: ['1','2','3'].map(id => ({ id })) };
  const connection = { effectiveType: '3g' };
  let count = 0, max = 0, started = 0;
  const fetchFile = async () => {
    count++; started++; max = Math.max(max, count);
    await new Promise(resolve => setTimeout(resolve, 5));
    count--;
    return { data: 'example' };
  };
  const docs = vm.runInNewContext(section('let FC =', 'const safeName =') +
    '\n({ getDoc, preloadDocs })', {
    ui: { pin: 'test' }, OR: r, call: fetchFile, qcall: fetchFile, document: { hidden: false },
    navigator: { connection }
  });
  docs.preloadDocs(r);
  assert.equal(started, 0);
  connection.effectiveType = '4g'; connection.saveData = true;
  docs.preloadDocs(r);
  assert.equal(started, 0);
  connection.saveData = false;
  docs.preloadDocs(r);
  assert.equal(started, 2);
  await Promise.all(['1','1','2','3'].map(id => docs.getDoc(r,id)));
  assert.equal(max, 2);
  assert.equal(started, 3);
});

test('stalled push lookup and inaccessible cache still request visible alerts with default sound', async () => {
  for (const denied of [true, false]) {
    const events = {}, alerts = [];
    vm.runInNewContext(read('sw.js'), {
      self: { addEventListener: (key, cb) => { events[key] = cb; },
        registration: { showNotification: (title, opts) => alerts.push(opts) } },
      caches: { open: async () => {
        if (denied) throw Error('unavailable');
        return { match: async () => Response.json({ api: 'mock' }) };
      } },
      setTimeout: fn => setTimeout(fn, 10), clearTimeout, AbortController, Response,
      fetch: () => new Promise(() => {})
    });
    await events.push({ waitUntil: promise => promise });
    assert.equal(alerts.length, 1);
    assert.notEqual(alerts[0].silent, true);
    assert.equal(alerts[0].renotify, true);
  }
});

// Exercise the real action and poll handlers with controllable API timing.
function ownerPage() {
  const original = { id: 'MC-1', status: 'new', activity: 100, fee: 10, log: [{ t: 100, s: 'new', by: 'customer' }] };
  const latest = { ...original, activity: 200, status: 'review', fee: 20,
    log: [...original.log, { t: 200, s: 'review', by: 'owner' }] };
  const messages = [], calls = [];
  const ctx = {
    document: { querySelectorAll: () => [], querySelector: () => null },
    OR: original, O: { list: [{ ...original, paid: false }], chats: [] }, OC: null,
    ui: { view: 'oreq', pin: 'session' }, FC: {}, chatBusy: false, knownIds: new Set([original.id]),
    L: en => en, ERR: { STATE: ['Refreshing'] }, toast: msg => messages.push(msg),
    top() {}, renderKeep() {}, dropDraft() {}, go: view => { ctx.ui.view = view; },
    ownerErr: e => messages.push(e.message), isOld: () => false, notifyOwner() {},
    read: async () => latest, write: async () => { throw Error('STATE'); },
    poll: async () => ({ list: [latest] })
  };
  ctx.call = ctx.qcall = async (fn, ...args) => {
    calls.push([fn, ...args]);
    if (fn === 'ownerAct') return ctx.write();
    if (fn === 'ownerGet') return ctx.read();
    if (fn === 'ownerPoll') return ctx.poll();
    throw Error('Unexpected call ' + fn);
  };
  const handlers = vm.runInNewContext(section('let writingRequest =', 'const A = {') +
    section('let pollOld =', '// Checks for new messages') +
    '\nrenderRequestUpdate = () => {};\n({ pollOwner, writeRequest,' + section('  reviewChoice: async', '  editSvc:') + '})', ctx);
  return { ctx, original, latest, messages, calls, ...handlers };
}

test('pre-save poll arriving after owner save cannot replace the new row or notify', async () => {
  const p = ownerPage();
  let finish;
  p.ctx.poll = () => new Promise(resolve => { finish = resolve; });
  const waiting = p.pollOwner();
  p.ctx.write = async () => p.latest;
  await p.writeRequest('draft', {}, {});
  finish({ list: [p.original] });
  await waiting;
  assert.equal(p.ctx.OR, p.latest);
  assert.equal(p.ctx.O.list[0].fee, 20);
  assert.deepEqual(p.calls.map(c => c[0]), ['ownerPoll', 'ownerAct']);
  assert.deepEqual(p.messages, []);
});

test('a delayed detail read cannot overwrite a newer owner save', async () => {
  const p = ownerPage();
  let finish;
  p.ctx.read = () => new Promise(resolve => { finish = resolve; });
  const waiting = p.pollOwner();
  await new Promise(resolve => setImmediate(resolve));
  p.ctx.write = async () => ({ ...p.latest, fee: 30, activity: 300 });
  await p.writeRequest('draft', {}, {});
  finish(p.latest);
  await waiting;
  assert.equal(p.ctx.OR.fee, 30);
  assert.deepEqual(p.messages, []);
});

test('only a new customer history entry earns a customer-specific notification', async () => {
  for (const by of ['customer', 'owner', 'unknown', 'no-new-entry']) {
    const p = ownerPage();
    if (by === 'no-new-entry') p.latest.log = p.original.log;
    else p.latest.log[1].by = by;
    await p.pollOwner();
    assert.equal(p.ctx.OR.activity, 200);
    assert.deepEqual(p.messages, [by === 'customer' ? 'The customer updated this request.' : 'This request was updated.']);
  }
});

test('delete conflict reads current details once and requires two fresh taps', async () => {
  const p = ownerPage(), b = { dataset: {} };
  await p.delReq('', b);
  assert.equal(p.calls.length, 0);
  await p.delReq('', b);
  assert.deepEqual(p.calls.map(c => c[0]), ['ownerAct', 'ownerGet']);
  assert.equal(p.ctx.OR.activity, 200);
  assert.equal(p.ctx.O.list[0].status, 'review');
  assert.equal(b.dataset.sure, undefined);
  assert.equal(b.disabled, false);
  assert.match(p.messages.at(-1), /Nothing deleted/);
  p.ctx.write = async () => null;
  await p.delReq('', b);
  assert.equal(p.calls.length, 2);
  await p.delReq('', b);
  assert.equal(p.calls[2][4].activity, 200);
  assert.equal(p.ctx.ui.view, 'reqs');
  assert.equal(p.ctx.O.list.length, 0);
});

for (const action of ['keep', 'archive', 'restore']) {
  test(action + ' conflict refreshes once without repeating the action', async () => {
    const p = ownerPage(), b = {};
    await p.reviewChoice(action, b);
    assert.deepEqual(p.calls.map(c => c[0]), ['ownerAct', 'ownerGet']);
    assert.equal(p.calls[0][3], action);
    assert.equal(p.ctx.OR, p.latest);
    assert.equal(b.disabled, false);
    assert.match(p.messages.at(-1), /Latest details loaded/);
  });
}

test('a failed conflict refresh resets delete and reports the failure', async () => {
  const p = ownerPage(), b = { dataset: {} };
  p.ctx.read = async () => { throw Error('TIMEOUT'); };
  await p.delReq('', b);
  await p.delReq('', b);
  assert.match(p.messages.at(-1), /Could not refresh/);
  assert.equal(b.dataset.sure, undefined);
  assert.equal(b.disabled, false);
  await p.delReq('', b);
  assert.equal(p.calls.length, 2);
});

test('a conflict read cannot change a different request or restore a logged out session', async () => {
  for (const leave of ['logout', 'navigate']) {
    const p = ownerPage();
    let finish;
    p.ctx.read = () => new Promise(resolve => { finish = resolve; });
    const waiting = p.reviewChoice('keep', {});
    await new Promise(resolve => setImmediate(resolve));
    const next = leave === 'logout' ? null : { id: 'MC-2' };
    p.ctx.OR = next;
    if (!next) p.ctx.ui.pin = '';
    finish(p.latest);
    await waiting;
    assert.equal(p.ctx.OR, next);
    assert.deepEqual(p.messages, ['Refreshing']);
  }
});

test('a request removed elsewhere leaves the detail view without a second delete', async () => {
  const p = ownerPage();
  p.ctx.read = async () => { throw Error('NOTFOUND'); };
  await p.reviewChoice('keep', {});
  assert.equal(p.ctx.ui.view, 'reqs');
  assert.equal(p.ctx.OR, null);
  assert.deepEqual(p.calls.map(c => c[0]), ['ownerAct', 'ownerGet']);
});

test('a concurrent review choice protects against stale delete without resetting inactivity', () => {
  const { api, db, files } = setup();
  const id = api.createRequest(payload()).id, token = api.ownerLogin('123456');
  const { activity, archived, keep } = api.ownerGet(token, id);
  const snapshot = { activity, archived, keep, rev: api.ownerGet(token, id).rev };
  const updated = api.ownerAct(token, id, 'archive', snapshot);
  assert.equal(updated.activity, activity);
  for (const action of ['keep', 'delete', 'restore']) {
    assert.throws(() => api.ownerAct(token, id, action, snapshot), /STATE/);
  }
  assert.equal(db.get(id).reviewChoice, 'archive');
  assert.equal(files().length, 2);
});

function workflow() {
  const env = setup(), { api } = env;
  const { id, key } = api.createRequest(payload()), mobile = payload().mobile;
  const token = api.ownerLogin('123456');
  const read = () => api.getRequest(id, mobile, key);
  const owner = () => api.ownerGet(token, id);
  const act = (action, params) => api.ownerAct(token, id, action, { rev: owner().rev, ...params });
  const sign = (rev = read().rev) => api.custSign(id, mobile, key, { name: 'Test', ok: true, img: file('sig').data, rev });
  return { ...env, id, key, mobile, token, read, owner, act, sign };
}

test('private draft withdraws preview, old approval cannot cover a replacement of the same name', () => {
  const { act, read, sign, files, owner, api, id, key, mobile } = workflow();
  act('previewFile', { file: file('first') });
  const old = act('preview', { fee: 100, form: { v: 'published' } });
  act('draft', { fee: 200, form: { v: 'private' }, msg: 'private' });
  assert.equal(owner().fee, 200);
  assert.equal(read().fee, 100);
  assert.equal(read().form.v, 'published');
  assert.notEqual(read().msg, 'private');
  assert.throws(() => sign(old.rev), /STATE/);
  act('previewFile', { file: file('second') });
  const next = act('preview');
  assert.notEqual(next.preview.id, old.preview.id);
  assert.throws(() => api.getFile(id, mobile, key, 'preview', old.rev), /STATE/);
  assert.throws(() => sign(old.rev), /STATE/);
  assert.equal(files().length, 3);
  const signed = sign();
  assert.ok(signed.ackOk);
  assert.equal(signed.ack.form.v, 'private');
  assert.equal(signed.ack.fee, 200);
});

test('revision checked after file upload and on every owner transition, including legacy rows', () => {
  const { api, db, id, token, act, read, files, sign } = workflow();
  assert.equal(read().rev, 0);
  assert.throws(() => api.ownerAct(token, id, 'draft', {}), /STATE/);
  const save = db.saveFile;
  db.saveFile = (...args) => { act('draft', { fee: 777 }); return save(...args); };
  assert.throws(() => act('previewFile', { file: file('stale') }), /STATE/);
  assert.equal(files().length, 2);
  for (const a of ['draft','preview','fix','delete','archive']) assert.throws(() => act(a, { rev: 0 }), /STATE/);
  db.saveFile = save;
  const p = act('preview');
  assert.equal(p.fee, 777);
  db.saveFile = (...args) => { act('preview', { fee: 555 }); return save(...args); };
  assert.throws(() => sign(p.rev), /STATE/);
  assert.equal(files().length, 2);
  db.saveFile = save;
  sign();
  assert.throws(() => act('cash', { rev: p.rev }), /STATE/);
});

for (const fee of [100,200,300]) test('reopened cash payment of 200, revised fee ' + fee, () => {
  const { act, sign, api, token } = workflow();
  act('preview', { fee: 200 }); sign(); act('cash');
  act('reopen', { why: 'change' });
  act('preview', { fee });
  assert.equal(sign().pay.ok, fee === 200);
  const row = () => api.ownerBoot(token).list[0];
  assert.equal(row().received, 200);
  if (fee !== 200) {
    assert.throws(() => act('submitted'), /PAY/);
    assert.throws(() => act('confirmPay'), /PAY/);
    assert.throws(() => act('adjust', { delta: 1 }), /PAY/);
    act('adjust', { delta: fee - 200 });
  }
  assert.equal(row().payments.reduce((n,e) => n + e.amount, 0), fee);
  assert.equal(row().payments[0].amount, 200);
  assert.equal(act('submitted').status, 'submitted');
});

test('UPI reported before a fee change confirms only the originally reported amount', () => {
  const { act, sign, api, id, mobile, key } = workflow();
  act('preview', { fee: 100 });
  api.custPaid(id, mobile, key, '123456789012', null, sign().rev);
  act('reopen', { why: 'change' }); act('preview', { fee: 150 }); sign();
  const r = act('confirmPay');
  assert.equal(r.pay.received, 100);
  assert.equal(r.pay.ok, false);
  assert.throws(() => act('submitted'), /PAY/);
  assert.equal(act('adjust', { delta: 50 }).pay.ok, true);
});

test('schema changes during upload reject the new request and remove uncommitted files', () => {
  const { api, db, files } = setup();
  const save = db.saveFile;
  let once = true;
  db.saveFile = (...args) => {
    if (once) {
      once = false;
      const c = db.cfg(); c.services.find(s => s.id === 'aadhaar').docs.reverse(); db.setCfg(c);
    }
    return save(...args);
  };
  assert.throws(() => api.createRequest(payload()), /SCHEMA/);
  assert.equal(db.all().length, 0);
  assert.equal(files().length, 0);
});

test('missing poll list is unchanged, confirmed remote deletion closes details and clears draft', async () => {
  const p = ownerPage();
  let dropped;
  p.ctx.dropDraft = id => { dropped = id; };
  p.ctx.poll = async () => ({ versions: { list: 'a' } });
  await p.pollOwner();
  assert.equal(p.ctx.OR, p.original);
  p.ctx.poll = async () => ({ list: [], versions: { list: 'b' } });
  p.ctx.read = async () => { throw Error('NET'); };
  await p.pollOwner();
  assert.equal(p.ctx.O.versions.list, 'a');
  p.ctx.read = async () => { throw Error('NOTFOUND'); };
  await p.pollOwner();
  assert.equal(p.ctx.OR, null);
  assert.equal(dropped, p.original.id);
  assert.equal(p.ctx.ui.view, 'reqs');
  assert.equal(p.ctx.O.versions.list, 'b');
});

for (const fail of ['trash','dropFile','del']) test('manual cleanup retry retains row after failure of ' + fail, () => {
  const { act, db, files, api, sign, id } = workflow();
  act('preview'); sign(); act('reopen', { why: 'change' });
  act('preview'); sign();
  assert.equal(files().length, 4);
  const orig = db[fail];
  db[fail] = () => { throw Error('storage unavailable'); };
  assert.throws(() => act('delete'), /CLEANUP/);
  assert.equal(db.get(id).cleanup, 'delete');
  db[fail] = orig;
  const left = files().length;
  api.purgeOld();
  assert.equal(files().length, left);
  assert.throws(() => act('cash'), /STATE/);
  act('delete');
  assert.equal(db.get(id), null);
  assert.equal(files().length, 0);
});

test('completed cleanup retries safely and removes all approval versions after 30 days', () => {
  const { act, db, id, api, sign, files, owner } = workflow();
  act('preview'); sign(); act('reopen', { why: 'change' });
  act('preview'); sign(); act('cash'); act('submitted'); act('done');
  api.purgeOld();
  assert.equal(files().length, 4);
  const row = db.get(id); row.doneAt -= 31 * 864e5; db.put(row);
  const orig = db.dropFile;
  db.dropFile = () => { throw Error('Drive failure'); };
  api.purgeOld();
  assert.equal(db.get(id).cleanup, 'purge');
  db.dropFile = orig;
  api.purgeOld();
  assert.equal(files().length, 0);
  assert.ok(owner().ackOk);
  assert.ok(owner().purged);
});

test('legacy reopened payments require the owner to verify the missing original amount', () => {
  const { act, db, id, sign, owner } = workflow();
  act('preview', { fee: 200 }); sign(); act('cash');
  act('reopen', { why: 'changed' }); act('preview', { fee: 300 }); sign();
  const old = db.get(id); delete old.pay.amount; db.put(old);
  assert.ok(owner().pay.unknown);
  assert.throws(() => act('submitted'), /PAY/);
  assert.throws(() => act('confirmPay'), /PAY/);
  assert.throws(() => act('verifyAmount', { amount: -1 }), /PAY/);
  assert.equal(act('verifyAmount', { amount: 200 }).pay.received, 200);
  assert.throws(() => act('submitted'), /PAY/);
  act('adjust', { delta: 100 });
  assert.equal(act('submitted').status, 'submitted');
});

// Public rendering, the web app cache, and the worker must stay independent.
test('static home includes both translations and excludes owner actions, credentials and extra views', () => {
  const home = read('index.html'), owner = read('owner/index.html');
  const before = home.slice(0,home.indexOf('window.API_URL='));
  assert.match(before, /initial-en.*|initial-hi/);
  assert.match(before, /Government forms, without the queue/);
  assert.match(before, /सरकारी फॉर्म, बिना लाइन के/);
  assert.doesNotMatch(home, /function vOReq|ownerAct'|function vLogin|apps\.googleusercontent\.com|id="chatbox" role="dialog"|id="utr"|id="vtime"/);
  assert.match(owner, /function vOReq/);
  assert.ok(Buffer.byteLength(home) < Buffer.byteLength(owner) * 0.8);
  for (const file of ['index.html','owner/index.html','demo.html','apps-script/Index.html']) {
    const body = read(file);
    assert.doesNotMatch(body, /fonts\.googleapis\.com|fonts\.gstatic\.com/);
    for (const subset of ['latin','devanagari']) for (const weight of [400,600,800]) {
      const path = 'fonts/mukta-' + subset + '-' + weight + '-normal.woff2';
      assert.equal(body.includes(path), subset === 'latin' && (file !== 'index.html' || weight === 400));
      if (subset === 'devanagari' && weight === 400) {
        const reduced = 'fonts/mukta-devanagari-400-hi.woff2';
        assert.ok(body.includes(reduced));
        assert.ok(readFileSync(reduced).length < 0.7 * readFileSync(path).length);
      }
      assert.equal(readFileSync(path).subarray(0,4).toString(), 'wOF2');
    }
  }
});

test('catalogue cache handles cache hits, owner edits, eviction, races, date changes and cache faults', () => {
  const code = read('apps-script/Code.gs'), entries = {};
  let calls = 0, seq = 0, day = 0, race = false, fault = false;
  const ctx = {
    CacheService: { getScriptCache: () => ({
      getAll: () => { if (fault) throw Error('cache'); return entries; },
      put: (k,v) => { entries[k] = v; }
    }) },
    Date: { now: () => day * 86400000 }, Utilities: { getUuid: () => 'rev' + (++seq) },
    run_(fn,args) {
      assert.equal(fn, 'getPublic'); assert.equal(args.length, 0);
      if (race) { entries.publicRev = 'during'; race = false; }
      return { n: ++calls };
    }
  };
  const get = vm.runInNewContext(code.slice(code.indexOf('function publicCatalogue_'),code.indexOf('function logWebTiming_')) + '\npublicCatalogue_', ctx);
  assert.equal(get().n,1);
  assert.equal(get().n,1);
  entries.publicRev = 'edit';
  assert.equal(get().n,2);
  delete entries.publicRev;
  race = true;
  assert.equal(get().n,3);
  assert.equal(get().n,4);
  day++;
  assert.equal(get().n,5);
  fault = true;
  assert.equal(get().n,6);
  assert.match(code, /setCfg: c => .*changed.add\('publicRev'\)/);
});

test('server accepts only numeric timing fields, never identifiers or arbitrary input', () => {
  const code = read('apps-script/Code.gs'), logs = [];
  const log = vm.runInNewContext(code.slice(code.indexOf('function logWebTiming_'),code.indexOf('function getPublic()')) + '\nlogWebTiming_', { console: { log: (...v) => logs.push(v) } });
  log({ ttfb: '9988776655' }); log(null);
  log({ ttfb: 6133, wait: 6093, lcp: -1, dns: 65535, worker: 1, name: 'Test', mobile: 9988776655, url: 'secret' });
  assert.equal(logs.length,1);
  log({ttfb:42,paintBins:Array(24).fill(2)});
  log({ttfb:42,paintBins:Array(24).fill('text')});
  assert.equal(JSON.parse(logs[1][1]).paintBins.length,24);
  assert.equal(JSON.parse(logs[2][1]).paintBins,undefined);
  assert.deepEqual(JSON.parse(logs[0][1]), { ttfb: 6100, wait: 6100, worker: 1 });
});

test('worker returns same-page cache after 1.2s and finishes updating in the background', async () => {
  let handle, timer, delay, finish, update, answer, stored, key;
  const net = new Promise(resolve => { finish = resolve; });
  vm.runInNewContext(read('sw.js'), {
    location: { origin: 'https://portal.test' }, self: { addEventListener: (type,fn) => { if (type === 'fetch') handle = fn; } },
    caches: { open: async () => ({
      match: async req => { key = req.url; return new Response('cached'); },
      put: async (req,res) => { stored = await res.text(); }
    }) },
    fetch: () => net, URL, Response, clearTimeout() {}, setTimeout(fn,ms) { timer = fn; delay = ms; }
  });
  const request = { method: 'GET', mode: 'navigate', url: 'https://portal.test/owner/' };
  handle({ request, waitUntil: p => { update = p; }, respondWith: p => { answer = p; } });
  assert.equal(delay,1200);
  timer();
  assert.equal(await (await answer).text(),'cached');
  assert.equal(key,request.url);
  finish(new Response('fresh'));
  await update;
  assert.equal(stored,'fresh');
  handle({request: { ...request, method: 'POST' }});
  handle({request: { ...request, url: 'https://script.google.com/' }});
});

test('config reader crossing a flush cannot republish old settings', () => {
  const code = read('apps-script/Code.gs'), cache = new Map([['publicRev','first']]);
  let sheet = '{"shop":{"upi":"old"}}', pause, fail = false;
  const range = {
    setNumberFormat(){}, setValues(v){ sheet = v[0][0]; },
    getValues(){ const snapshot = sheet; if (pause) { const go = pause; pause = null; go(); } return [[snapshot]]; }
  };
  const make = vm.runInNewContext(code.slice(code.indexOf('function gdb_('),code.indexOf('function testEmail()')) + '\ngdb_', {
    CacheService:{ getScriptCache:()=>({get:k=>cache.get(k),put:(k,v)=>cache.set(k,v),remove:k=>cache.delete(k)}) },
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>'id'})},
    SpreadsheetApp:{openById:()=>({getSheetByName:()=>({getLastRow:()=>1,getRange:()=>range})}),flush(){if(fail) throw Error('flush');}},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}, Utilities:{getUuid:()=>crypto.randomUUID()},
    pushDb_:()=>null, API_CTX_:false, sha_:String
  });
  const writer = make();
  pause = () => writer.tx(()=>writer.setCfg({shop:{upi:'new'}}));
  const cold = {}, warm = {};
  assert.equal(make(undefined,cold).cfg().shop.upi,'old');
  assert.equal(cold.sheet,true);
  assert.equal(JSON.parse(cache.get('cfg:'+cache.get('publicRev'))).shop.upi,'new');
  const get = cache.get.bind(cache);
  let reads = 0;
  cache.get = key => { reads++; return get(key); };
  const current = get('publicRev');
  assert.equal(make(current,warm).cfg().shop.upi,'new');
  assert.equal(warm.sheet,undefined);
  assert.equal(reads,1,'a catalogue miss reuses the generation');
  assert.equal(make().cfg().shop.upi,'new');
  cache.set('cfg:'+cache.get('publicRev'),'{"shop":{"upi":"bad"}}');
  assert.equal(make().paymentUpi(),'new');
  fail = true;
  assert.throws(()=>writer.tx(()=>writer.setCfg({shop:{upi:'next'}})),/flush/);
  assert.equal(cache.has('publicRev'),false);
  assert.equal(make().cfg().shop.upi,'next');
  const {db,act,sign,read:customer} = workflow();
  db.paymentUpi = () => 'authoritative';
  act('preview'); sign();
  assert.equal(customer().paymentUpi,'authoritative');
});

test('failed temporary signature removal is retried on manual deletion', () => {
  const {db,act,sign,files,id} = workflow();
  act('preview');
  const save = db.saveFile, drop = db.dropFile;
  db.saveFile = (...a) => { const result = save(...a); act('draft',{fee: 42}); return result; };
  db.dropFile = () => { throw Error('Drive'); };
  assert.throws(()=>sign(), /STATE/);
  assert.equal(db.pendingApprovals().length,1);
  assert.equal(files().length,3);
  db.dropFile = drop;
  act('delete');
  assert.equal(db.get(id),null);
  assert.equal(files().length,0);
  assert.equal(db.pendingApprovals().length,0);
});

test('lost signature acknowledgement never trashes a committed approval', () => {
  const {db,act,sign,files,id,api} = workflow();
  act('preview');
  const put = db.put;
  db.put = r => { put(r); throw Error('lost'); };
  assert.throws(()=>sign(), /lost/);
  db.put = put;
  db.deferApproval(id,db.get(id).sign.img);
  api.purgeOld();
  assert.equal(db.pendingApprovals().length,0);
  assert.equal(files().length,3);
  assert.equal(db.get(id).status,'signed');
});

test('retry booking with a lost response returns one receipt and one alert', () => {
  const {db,api} = setup(), day = api.visitSlots().days.find(d=>d.slots.some(s=>s.free>=2));
  const request = {name:'Test', mobile:payload().mobile, date:day.date, time:day.slots.find(s=>s.free>=2).t, attempt:'b'.repeat(32)};
  let alerts = 0;
  db.push = {count:()=>1,send:()=>alerts++};
  const receipt = api.visitBook(request);
  assert.deepEqual(api.visitBook(request),receipt);
  assert.equal(db.visitAll().length,1);
  assert.equal(alerts,1);
  assert.throws(()=>api.visitBook({...request,name:'Changed'}),/DETAILS/);
  assert.notEqual(api.visitBook({...request,attempt:'c'.repeat(32)}).id,receipt.id);
  assert.deepEqual(api.visitBook(request),receipt);
});

for (const n of [12,13,20,21]) test('direct and staged upload count '+n, () => {
  const {api,files} = setup(), token = api.ownerLogin('123456'), p = payload();
  const service = api.getPublic().services.find(s=>s.id===p.svc);
  service.docs = Array.from({length:n},(_,i)=>({en:'Doc '+i,opt:i%2===1}));
  p.docs = service.docs.map(d=>file(d.en));
  const {uploadPart_,restoreParts_} = uploadFixture();
  const staged = {...p,docs:p.docs.map(d=>({...d,length:4,data:'data:image/png;base64,'}))};
  if(n>20){
    assert.throws(()=>api.ownerSaveService(token,service),/DOCS/);
    assert.throws(()=>api.createRequest(p),/DOCS/);
    assert.throws(()=>restoreParts_(staged),/DOCS/);
    assert.equal(files().length,0);
    return;
  }
  api.ownerSaveService(token,service);
  uploadPart_(p.submission,p.mobile,0,'AAAA'.repeat(n));
  restoreParts_(staged);
  assert.deepEqual(staged.docs.map(d=>d.data),p.docs.map(d=>d.data));
  const {id,key} = api.createRequest(p);
  assert.equal(files().length,n);
  const rev = api.ownerGet(token,id).rev;
  api.ownerAct(token,id,'fix',{rev,msg:'correct'});
  const resend = docs => api.custResend(id,p.mobile,key,docs,api.getRequest(id,p.mobile,key).rev);
  assert.throws(()=>resend([file('unknown')]),/DOCS/);
  assert.throws(()=>resend([p.docs[0],p.docs[0]]),/DOCS/);
  assert.equal(resend(staged.docs).docs.length,n);
  assert.equal(files().length,n);
});

test('asset cache lookup only happens on network failure and matches the exact version', async () => {
  let handle, result, update, offline = false, matches = 0;
  const request = {method:'GET',url:'https://portal.test/src/features/payment.js?v=1'};
  vm.runInNewContext(read('sw.js'),{
    location:{origin:'https://portal.test'},self:{addEventListener:(type,fn)=>{if(type==='fetch')handle=fn;}},
    fetch:async()=>{if(offline)throw Error('offline');return new Response('live');},
    caches:{open:async()=>({put(){},match(r,options){matches++;assert.equal(r,request);assert.equal(options,undefined);return new Response('saved');}})},Response,URL
  });
  const get = async()=>{ handle({request,respondWith:p=>result=p,waitUntil:p=>update=p});await update;return (await result).text(); };
  assert.equal(await get(),'live');assert.equal(matches,0);
  offline=true;
  assert.equal(await get(),'saved');assert.equal(matches,1);
});

test('cancelled replay and receipt-only recovery return the current state without creating bookings', () => {
  const {db,api}=setup(), token=api.ownerLogin('123456');
  const day=api.visitSlots().days[0];
  const p={name:'Test',mobile:payload().mobile,date:day.date,time:day.slots[0].t,attempt:'e'.repeat(32)};
  assert.equal(api.visitReceipt(p.attempt),null);
  assert.throws(()=>api.visitReceipt('invalid'),/DETAILS/);
  const saved=api.visitBook(p);
  assert.deepEqual(api.visitReceipt(p.attempt),saved);
  api.ownerVisitAct(token,saved.id,'cancelled');
  assert.equal(api.visitBook(p).visit.status,'cancelled');
  assert.equal(api.visitReceipt(p.attempt).visit.status,'cancelled');
  assert.equal(db.visitAll().length,1);
});

test('owner Undo respects a refilled slot and remains idempotent', () => {
  const {db,api}=setup(), token=api.ownerLogin('123456');
  const cfg=db.cfg(); cfg.shop.visits.per=1; db.setCfg(cfg);
  const day=api.visitSlots().days[0];
  const p={name:'Test',mobile:payload().mobile,date:day.date,time:day.slots[0].t};
  const a=api.visitBook(p);
  api.ownerVisitAct(token,a.id,'cancelled');
  const b=api.visitBook({...p,mobile:'9000000002'});
  assert.throws(()=>api.ownerVisitAct(token,a.id,'booked'),/SLOTFULL/);
  assert.equal(db.visitGet(a.id).status,'cancelled');
  api.visitCancel(b.id,b.key);
  api.ownerVisitAct(token,a.id,'booked');
  api.ownerVisitAct(token,a.id,'booked');
  assert.equal(db.visitAll().filter(v=>v.status==='booked').length,1);
  assert.equal(db.visitGet(a.id).by,undefined);
});

test('website snapshot only replaces matching public data and changes invalidate the match', async () => {
  const {createHash} = await import('node:crypto');
  const sha_ = text => createHash('sha256').update(text).digest('hex');
  const code=read('apps-script/Code.gs'), cache={publicRev:'rev1'};
  const data=JSON.parse(read('src/pub-snapshot.json')), version=sha_(JSON.stringify(data));
  assert.ok(read('index.html').includes("window.PUB_VERSION='"+version+"'"));
  const get = vm.runInNewContext(code.slice(code.indexOf('function publicCatalogue_'),code.indexOf('function logWebTiming_'))+'\npublicCatalogue_',{
    CacheService:{getScriptCache:()=>({getAll:()=>cache,put:(k,v)=>cache[k]=v})},
    sha_,run_:(name,args,rev)=>{ assert.equal(rev,cache.publicRev); return data; }
  });
  assert.equal(get(version).unchanged,version);
  assert.equal(get(version).unchanged,version);
  assert.ok(get().services.length);
  assert.ok(get('other').services.length);
  cache.publicRev='rev2';
  data.services.pop();
  assert.equal(get(version).services.length,data.services.length);
});

function driveCleanup(lookup, removed = []) {
  const source = read('apps-script/Code.gs');
  return vm.runInNewContext(source.slice(source.indexOf('function gdb_('),source.indexOf('function testEmail()'))+'\ngdb_().dropFile',{
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>'sheet'})},
    CacheService:{getScriptCache:()=>({remove:k=>removed.push(k)})},
    DriveApp:{getFileById:lookup}, API_CTX_:false, pushDb_:()=>({}), sha_:String
  });
}
const absent = () => { throw Error('No item with the given ID could be found. Possibly because you do not have permission to access it.'); };

test('permanently missing signature requires exact owner confirmation and clears its cache', () => {
  const {db,sign,act,id,api,owner}=workflow();
  act('preview'); sign();
  const file=db.get(id).sign.img, removed=[];
  db.dropFile(file);
  db.dropFile=driveCleanup(absent, removed);
  assert.throws(()=>act('delete',{confirmGone:file}),/STATE/);
  assert.throws(()=>act('delete'),/CLEANUP/);
  const pending=owner();
  assert.equal(pending.cleanupFile,file);
  assert.throws(()=>act('delete',{confirmGone:'different'}),/STATE/);
  api.purgeOld();
  assert.equal(owner().cleanup,'delete');
  assert.throws(()=>act('delete'),/CLEANUP/);
  assert.throws(()=>act('delete',{confirmGone:file,rev:pending.rev}),/STATE/);
  act('delete',{confirmGone:file});
  assert.equal(db.get(id),null);
  assert.deepEqual(removed,['sf:'+file]);
});

test('each missing signature is confirmed independently, including voided versions',()=>{
  const {db,sign,act,id,owner}=workflow();
  act('preview');sign();act('reopen',{why:'updated'});act('preview');sign();
  const r=db.get(id);
  db.dropFile=driveCleanup(absent);
  assert.throws(()=>act('delete'),/CLEANUP/);
  assert.equal(owner().cleanupFile,r.voided[0].img);
  assert.throws(()=>act('delete',{confirmGone:r.voided[0].img}),/CLEANUP/);
  assert.equal(owner().cleanupFile,r.sign.img);
  act('delete',{confirmGone:r.sign.img});
  assert.equal(db.get(id),null);
});

test('Drive permission and service failures stay pending, restored files are trashed even after confirmation',()=>{
  const {db,sign,act,id,owner}=workflow();
  act('preview');sign();
  db.dropFile=driveCleanup(absent);
  assert.throws(()=>act('delete'),/CLEANUP/);
  const file=owner().cleanupFile;
  db.dropFile=driveCleanup(()=>{throw Error('403 Permission denied')});
  assert.throws(()=>act('delete',{confirmGone:file}),/CLEANUP/);
  assert.equal(owner().cleanupFile,'');
  db.dropFile=driveCleanup(()=>{throw Error('service unavailable')});
  assert.throws(()=>act('delete'),/CLEANUP/);
  db.dropFile=driveCleanup(()=>({isTrashed:()=>false,setTrashed(){throw Error('File not found')}}));
  assert.throws(()=>act('delete'),/CLEANUP/);
  assert.equal(owner().cleanupFile,'');
  let trashed=false;
  db.dropFile=driveCleanup(()=>({isTrashed:()=>false,setTrashed(v){trashed=v}}));
  act('delete');
  assert.ok(trashed);
  assert.equal(db.get(id),null);
});

test('a deferred uncommitted signature can be confirmed missing during manual deletion',()=>{
  const {db,id,act,owner}=workflow();
  db.deferApproval(id,'orphan');
  db.dropFile=driveCleanup(absent);
  assert.throws(()=>act('delete'),/CLEANUP/);
  assert.equal(owner().cleanupFile,'orphan');
  act('delete',{confirmGone:'orphan'});
  assert.equal(db.pendingApprovals().length,0);
  assert.equal(db.get(id),null);
});

test('booking rejection clears only the matching attempt, even with concurrent changes',()=>{
  const session=new Map();
  const clear=vm.runInNewContext('let visitAttempt={token:"old"};const visitRetryKey="retry";'+
    section('function clearVisitAttempt(', 'function storeReceipt(')+'\n(token)=>{clearVisitAttempt(token);return visitAttempt}',{
      sessionStorage:{getItem:k=>session.get(k),removeItem:k=>session.delete(k)}
    });
  session.set('retry',JSON.stringify({token:'new'}));
  assert.equal(clear('wrong').token,'old');
  assert.equal(clear('old'),null);
  assert.equal(JSON.parse(session.get('retry')).token,'new');
});

test('completed cleanup records the missing signature and resumes without losing the receipt', () => {
  const {api,act,sign,id,db,owner,read}=workflow();
  assert.throws(()=>act('retryPurge'),/STATE/);
  act('preview',{fee:'1,500.50'}); sign(); act('cash'); act('submitted'); act('done');
  const row=db.get(id), file=row.sign.img;
  assert.throws(()=>act('retryPurge'),/STATE/);
  row.doneAt-=31*864e5; db.put(row);
  db.dropFile(file); db.dropFile=driveCleanup(absent);
  api.purgeOld();
  const pending=owner();
  assert.equal(pending.cleanup,'purge');
  assert.equal(pending.cleanupFile,file);
  assert.throws(()=>act('delete'),/STATE/);
  assert.throws(()=>act('retryPurge',{confirmGone:'other'}),/STATE/);
  assert.throws(()=>act('retryPurge',{confirmGone:file,rev:pending.rev-1}),/STATE/);
  api.purgeOld();
  assert.equal(owner().rev,pending.rev);
  const saved=act('retryPurge',{confirmGone:file});
  assert.ok(saved.purged && saved.ackOk);
  assert.equal(read().fee,1500.5);
  assert.equal(db.get(id).confirmedGone,undefined);
  assert.throws(()=>act('retryPurge'),/STATE/);
});

test('permission loss never bypasses 30-day cleanup confirmation',()=>{
  const {api,act,sign,id,db,owner}=workflow();
  act('preview'); sign(); act('cash'); act('submitted'); act('done');
  const row=db.get(id); row.doneAt-=31*864e5; db.put(row);
  db.dropFile=driveCleanup(absent); api.purgeOld();
  db.dropFile=driveCleanup(()=>{throw Error('403 access denied')});
  assert.throws(()=>act('retryPurge',{confirmGone:row.sign.img}),/CLEANUP/);
  assert.equal(owner().purged,false);
  let trashed=false;
  db.dropFile=driveCleanup(()=>({isTrashed:()=>false,setTrashed:v=>trashed=v}));
  api.purgeOld();
  assert.ok(trashed && owner().purged);
});

test('fee validation agrees across catalogue, preview and owner form',()=>{
  const {api,token,act,owner}=workflow();
  const valid=vm.runInNewContext(section('const validFee =','const ERR =')+'\nvalidFee');
  const service=api.getPublic().services[0];
  for(const fee of ['-10','12.345','10,00','', '1e3','NaN','1,2,345','10000000000000']){
    assert.equal(valid(fee),false);
    assert.throws(()=>act('preview',{fee}),/FEE/);
    assert.throws(()=>api.ownerSaveService(token,{...service,fee}),/FEE/);
  }
  for(const fee of ['1,23,456.50','0','1,500','123,456.78']){
    assert.ok(valid(fee));
    act('preview',{fee});
    assert.equal(owner().fee,Number(fee.replaceAll(',','')));
  }
});

test('chat updated between scan and lock is retained',()=>{
  const {db,api}=setup();
  const old=Date.now()-31*864e5;
  for(const id of ['old','active'])db.chatPut({id,last:old});
  const scan=db.chatAll;
  db.chatAll=()=>{const list=scan();db.chatPut({id:'active',last:Date.now()});return list};
  api.purgeOld();
  assert.ok(db.chatGet('active')); assert.equal(db.chatGet('old'),null);
});

test('duplicate ID candidates never overwrite visits or chats',()=>{
  const {db,api}=setup(),day=api.visitSlots().days.find(d=>d.slots.some(t=>t.free));
  const taken='A'.repeat(16);
  db.visitPut({id:'V-'+taken,status:'cancelled',name:'Existing'});
  db.chatPut({id:'CH-'+taken,name:'Existing'});
  const hash=db.hash;
  db.hash=s=>s.includes(':')?'a'.repeat(32):hash(s);
  assert.throws(()=>api.visitBook({date:day.date,time:day.slots.find(t=>t.free).t,name:'Test',mobile:payload().mobile}),/BUSY/);
  assert.throws(()=>api.chatStart({name:'Test',text:'Hi'}),/BUSY/);
  assert.equal(db.chatGet('CH-'+taken).name,'Existing');
  assert.equal(db.visitGet('V-'+taken).name,'Existing');
  db.hash=hash;
  const chat=api.chatStart({name:'Test',text:'Hi'});
  assert.equal(chat.id.length,19);
  assert.ok(api.chatGet(chat.id,chat.key));
});

test('visit history validates each saved key with one read and preserves order',()=>{
  const {db,api}=setup();
  const keys=Array.from({length:6},(_,i)=>({id:'V-'+i,key:'k'+i}));
  keys.forEach(k=>db.visitPut({...k,status:'booked'}));
  const all=db.visitAll;let scans=0;
  db.visitAll=()=>{scans++;return all()};
  keys[2].key='old';
  const list=api.visitHistory(keys);
  assert.equal(scans,1);
  assert.equal(list[2],null);
  assert.equal(list[4].id,keys[4].id);
  assert.equal(list[4].key,undefined);
  assert.throws(()=>api.visitHistory([...keys,keys[0]]),/DETAILS/);
});

test('visit polls skip unchanged rows and preserve unseen versions when tab is closed',()=>{
  const {db,api}=setup(),token=api.ownerLogin('123456');
  let v='a',reads=0;db.versions=()=>({visitv:v});db.visitAll=()=>{reads++;return []};
  let versions=api.ownerBoot(token).versions;
  api.ownerPoll(token,{versions,visits:1});assert.equal(reads,1);
  v='b';versions=api.ownerPoll(token,{versions}).versions;
  assert.equal(versions.visitv,'a');
  assert.ok(api.ownerPoll(token,{versions,visits:1}).visits);
  assert.equal(reads,2);
});

test('cached availability never determines the booking outcome',()=>{
  const {db,api}=setup();
  db.activeSlots=()=>[];
  const day=api.visitSlots().days.find(d=>d.slots.some(t=>t.free));
  const time=day.slots.find(t=>t.free).t;
  for(let i=0;i<10;i++)db.visitPut({id:'V-'+i,status:'booked',date:day.date,time});
  assert.throws(()=>api.visitBook({name:'Test',mobile:payload().mobile,date:day.date,time}),/SLOTFULL/);
});

test('Apps Script slot cache stores only occupancy and invalidates on write, deletion and eviction',()=>{
  const code=read('apps-script/Code.gs'),entries=new Map();
  const cache={get:k=>entries.get(k),put:(k,v)=>entries.set(k,v),remove:k=>entries.delete(k)};
  let reads=0;
  const rows=[{id:'V-1',status:'booked',date:'2030-01-01',time:'12:00',name:'Private',key:'secret'}];
  const finder={matchEntireCell(){return this},findNext:()=>({getRow:()=>2})};
  const sheet={getLastRow:()=>rows.length+1,deleteRow:()=>rows.pop(),getRange:()=>({
    createTextFinder:()=>finder,
    getValues(){reads++;return rows.map(row=>[JSON.stringify(row)])},
    setValues(list){rows[0]=JSON.parse(list[0][6])}
  })};
  const make=vm.runInNewContext(code.slice(code.indexOf('function gdb_('),code.indexOf('function testEmail()'))+'\ngdb_',{
    CacheService:{getScriptCache:()=>cache},PropertiesService:{getScriptProperties:()=>({getProperty:()=>'id'})},
    SpreadsheetApp:{openById:()=>({getSheetByName:()=>sheet}),flush(){}},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}, Utilities:{getUuid:()=>crypto.randomUUID()},
    pushDb_:()=>null,API_CTX_:false,sha_:String
  });
  const db=make();
  assert.equal(db.activeSlots().length,1);
  assert.deepEqual(Object.keys(make().activeSlots()[0]).sort(),['date','status','time']);
  assert.equal(reads,1);
  entries.delete('visitv');
  assert.equal(db.activeSlots().length,1);assert.equal(reads,2);
  db.tx(()=>db.visitPut({...rows[0],status:'cancelled'}));
  assert.equal(db.activeSlots().length,0);assert.equal(reads,3);
  const rev=cache.get('visitv');
  db.tx(()=>db.visitDel('V-1'));
  assert.notEqual(cache.get('visitv'),rev);
});

test('document receipt is an owner action and correction uploads need fresh acknowledgement',()=>{
  const {api,act,owner,read,id,key,mobile,token,db}=workflow();
  const original=read();
  assert.equal(original.status,'new');
  assert.equal(original.progress.received,undefined);
  assert.ok(original.progress.sent);
  assert.equal(original.log,undefined);
  act('draft',{fee:125,msg:'Private'});
  act('previewFile',{file:file('preview')});
  assert.equal(read().status,'new');
  assert.equal(read().progress.received,undefined);
  assert.throws(()=>act('receive',{rev:original.rev}),/STATE/);
  assert.throws(()=>api.ownerAct('wrong',id,'receive',{rev:owner().rev}),/SESSION/);
  const confirmed=act('receive');
  assert.equal(confirmed.status,'review');
  assert.equal(read().progress.received,confirmed.log.at(-1).t);
  assert.equal(read().msg,'');
  assert.equal(owner().msg,'Private');
  assert.throws(()=>act('receive'),/STATE/);
  act('fix',{msg:'Replace image'});
  api.custResend(id,mobile,key,[file('Aadhaar card')],read().rev);
  assert.equal(read().status,'new');
  assert.equal(read().progress.received,undefined);
  act('preview');
  assert.ok(read().progress.received && read().progress.preview);
  assert.equal(db.get(id).log.filter(l=>l.receipt).length,2);
  assert.throws(()=>act('receive'),/STATE/);
});

test('progress records actual confirmations and ignores auto-cleanup dates',()=>{
  const {api,db,id,key,mobile,act,sign,read}=workflow();
  act('receive');act('preview');sign();
  api.custPaid(id,mobile,key,'123456789012',null,read().rev);
  assert.equal(read().progress.paid,undefined);
  assert.equal(read().pay.ok,false);
  assert.throws(()=>act('submitted'),/PAY/);
  act('confirmPay');
  const paid=read();
  assert.ok(paid.progress.paid && paid.pay.ok);
  assert.equal(paid.progress.submitted,undefined);
  act('submitted');act('done');
  const row=db.get(id);row.doneAt-=31*864e5;db.put(row);
  const done=read().progress.done;
  api.purgeOld();
  assert.equal(read().progress.done,done);
});

test('homepage shares one illustration and leaves owner-only CSS on the owner page',()=>{
  const page=read('index.html');
  assert.equal(page.split('viewBox="0 0 400 300"').length-1,1);
  for(const selector of ['.rcard.todo','.odet{','.daypick{']){
    assert.ok(!page.includes(selector));
    assert.ok(read('owner/index.html').includes(selector));
  }
});

test('old private drafts still require owner acknowledgement and retain their contents',()=>{
  const {api,db,id,token,act,read,owner}=workflow();
  act('draft',{fee:520,msg:'Still private'});
  const row=db.get(id);
  row.status='review';
  row.log.push({t:Date.now(),s:'review',by:'owner'});
  db.put(row);
  assert.equal(read().status,'new');
  assert.equal(api.ownerList(token).find(x=>x.id===id).status,'new');
  act('receive');
  assert.equal(read().status,'review');
  assert.ok(read().progress.received);
  assert.equal(owner().msg,'Still private');
  assert.equal(read().msg,'');
  act('preview');
  act('draft',{fee:525});
  assert.equal(read().status,'review');
});

test('a rejected payment does not change the signature timestamp',()=>{
  const {db,id,key,mobile,api,act,sign,read}=workflow();
  act('preview'); sign();
  const signed=read().progress.signed;
  api.custPaid(id,mobile,key,'123456789012',null,read().rev);
  const now=db.now();db.now=()=>now+5000;
  act('payBad',{msg:'Check receipt'});
  assert.equal(read().progress.signed,signed);
  assert.equal(read().progress.paid,undefined);
});

test('short homepage reuse excludes reloads, other pages, query strings and expired responses',async()=>{
  let handle, installed, response, now=1000, fetched=0, hit=true;
  const cache={addAll:async()=>{},match:async()=>hit?new Response('cached'):null,put:async()=>{}};
  const origin='https://portal.test';
  vm.runInNewContext(read('sw.js'),{self:{registration:{scope:origin+'/'},skipWaiting(){},addEventListener(type,fn){
    if(type==='fetch')handle=fn;if(type==='install')installed=fn;
  }},caches:{open:async()=>cache},location:{origin},Date:{now:()=>now},URL,Request,Response,setTimeout,clearTimeout,
    fetch:async()=>{fetched++;return new Response('network')}});
  let update;
  installed({waitUntil:p=>update=p});await update;
  const go=async(path='/',mode='default')=>{
    handle({request:{method:'GET',url:origin+path,mode:'navigate',cache:mode},respondWith:p=>response=p,waitUntil:p=>update=p});
    await update;return (await response).text();
  };
  assert.equal(await go(),'cached');assert.equal(fetched,0);
  assert.equal(await go('/owner/'),'network');
  assert.equal(await go('/?refresh'),'network');
  assert.equal(await go('/','reload'),'network');
  assert.equal(await go('/','no-cache'),'network');
  hit=false; assert.equal(await go(),'network');
  hit=true;now+=119999;assert.equal(await go(),'cached');
  now++;assert.equal(await go(),'network');
});

test('speed report is owner-only, retains seven IST days and contains aggregate counts only',()=>{
  const code=read('apps-script/Code.gs'), props=new Map();
  let now=Date.UTC(2026,0,1,18,29),busy=false;
  const store={getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)};
  const ctx={PropertiesService:{getScriptProperties:()=>store},Date:{now:()=>now},
    LockService:{getUserLock:()=>({tryLock:()=>!busy,releaseLock(){}})},console:{log(){}}};
  const speed=vm.runInNewContext(code.slice(code.indexOf('function logWebTiming_'),code.indexOf('function getPublic()'))+
    '\n({send:logWebTiming_,read:speedDays_})',ctx);
  const sample={ttfb:1050,paintBins:Array(24).fill(0),catalogue:1350,catalogueCount:2,catalogueFailures:1,catalogueMax:1710,mobile:'private'};
  sample.paintBins[23]=1;
  speed.send(sample);now+=60000;speed.send(sample);speed.send(sample);
  const rows=()=>speed.read(store,now);
  assert.equal(rows().length,2);
  assert.equal(rows()[0].bins[23],2);
  assert.equal(rows()[0].calls,4);assert.equal(rows()[0].failures,2);
  assert.equal(rows()[0].max,1700);assert.equal(rows()[0].ttfb,1100);
  assert.doesNotMatch(JSON.stringify(rows()),/private|mobile/);
  busy=true;speed.send(sample);assert.equal(rows()[0].calls,4);busy=false;
  for(let i=0;i<8;i++){now+=86400000;speed.send(sample)}
  assert.equal(rows().length,7);
  const {api,db}=setup();db.speedReport=rows;
  assert.throws(()=>api.ownerSpeed('invalid'),/SESSION/);
  assert.equal(api.ownerSpeed(api.ownerLogin('123456')).length,7);
  now+=8*86400000;assert.equal(rows().length,0);
});

test('booking and approval helpers are deferred on the website and embedded for the demo',()=>{
  for(const marker of ['function sendVisit(', 'function approval(', 'const NEXT_C=']){
    assert.ok(!read('index.html').includes(marker));
    assert.ok(read('demo.html').includes(marker));
    assert.ok(read('apps-script/Index.html').includes(marker));
  }
  assert.ok(!read('index.html').includes('.chatwrap{'));
  assert.ok(read('owner/index.html').includes('.chatwrap{'));
  assert.match(read('index.html'),/approval\.js\?v=/);
});

test('public catalogue retains a generation for 30 minutes and reports hit and miss separately',()=>{
  const code=read('apps-script/Code.gs'), entries={publicRev:'initial'}, writes=[];
  let time=0;
  const get=vm.runInNewContext(code.slice(code.indexOf('function publicCatalogue_'),code.indexOf('function logWebTiming_'))+'\npublicCatalogue_',{
    Date:{now:()=>time},CacheService:{getScriptCache:()=>({
      getAll:()=>entries,put:(key,value,ttl)=>{writes.push(ttl);entries[key]=value}
    })},run_:(fn,args,rev,stats)=>{time+=20;stats.sheet=true;return {version:rev}}
  });
  const miss={},hit={};
  assert.equal(get(null,miss).version,'initial');
  assert.deepEqual(miss,{sheet:true,hit:false,ms:20});
  time+=600000;
  assert.equal(get(null,hit).version,'initial');
  assert.deepEqual(hit,{hit:true,ms:0});
  assert.deepEqual(writes,[1800]);
  entries.publicRev='edited';
  assert.equal(get(null,{}).version,'edited');
});

test('sampled catalogue metrics stay private, skip busy locks and cannot be forged by browser timings',()=>{
  const code=read('apps-script/Code.gs');
  let probability=0.2, stored, writes=0, busy=false, time=0;
  const ctx={API_FNS_:['getPublic'],API_CTX_:false,API_G_:'',API_D_:'',
    Date:{now:()=>time},Math:Object.create(Math,{random:{value:()=>probability}}),
    ContentService:{MimeType:{JSON:'json'},createTextOutput:body=>({setMimeType:()=>JSON.parse(body)})},
    console:{log(){}},LockService:{getUserLock:()=>({tryLock:()=>!busy,releaseLock(){}})},
    PropertiesService:{getScriptProperties:()=>({getProperty:()=>stored,setProperty:(k,v)=>{writes++;stored=v}})},
    publicCatalogue_:(snapshot,stats)=>{Object.assign(stats,{hit:!time,ms:time,sheet:!!time});return {unchanged:'ok'}}};
  const post=vm.runInNewContext(code.slice(code.indexOf('function doPost('),code.indexOf('function gdb_('))+
    code.slice(code.indexOf('function logWebTiming_'),code.indexOf('function getPublic()'))+'\ndoPost',ctx);
  function send(timing) {
    const result=post({postData:{contents:JSON.stringify({fn:'getPublic',timing})}});
    assert.deepEqual(result,{v:{unchanged:'ok'}});
  }
  send({ttfb:123});assert.equal(writes,0);
  probability=0.19;
  send();time=2000;send({ttfb:123,server:{hits:999},mobile:'test'});
  time=4000;send();time=6000;send();
  assert.equal(writes,4);
  const row=JSON.parse(stored)[0];
  assert.deepEqual(row.server,{count:4,hits:1,sheets:3,total:12000,max:6000,slow:[3,2,1],prep:0});
  assert.doesNotMatch(stored,/test|mobile/);
  busy=true;send();assert.equal(writes,4);
  busy=false;ctx.PropertiesService.getScriptProperties=()=>{throw Error('unavailable')};
  send();
});

// ---- online payment (Razorpay) ----
function onlineFlow(fee = 100) {
  const env = workflow(); env.act('preview', { fee }); env.sign();
  const { api, db, id, mobile, key } = env;
  db.rzp.save('rzp_live_Example1', 's', true);
  return { ...env, order: () => api.custOrder(id, mobile, key, env.read().rev), check: () => api.custPayCheck(id, mobile, key) };
}

test('online payment is recorded once, for exactly the signed fee, only when Razorpay says captured', () => {
  const { db, order, check, owner, act } = onlineFlow(100.5);
  const o = order();
  assert.equal(o.amount, 10050);
  assert.equal(o.request.payOpen, true);
  assert.equal(check().status, 'signed');
  db.rzp.fakePay(o.order, 10050, { status: 'failed' });
  db.rzp.fakePay(o.order, 100);                       // wrong amount
  db.rzp.fakePay(o.order, 10050, { currency: 'USD' });
  assert.equal(check().status, 'signed');
  db.rzp.fakePay(o.order, 10050, { status: 'authorized' });
  assert.equal(check().payWait, true);
  assert.throws(order, /PAYWAIT/);
  db.rzp.fakePay(o.order, 10050, { id: 'pay_real' });
  const paid = check();
  assert.equal(paid.status, 'paid');
  assert.equal(paid.pay.ok, true);
  assert.equal(paid.pay.rid, 'pay_real');
  assert.ok(paid.progress.paid);
  assert.equal(check().rev, paid.rev);
  assert.equal(owner().pay.entries.length, 1);
  assert.equal(db.rzp.watched().length, 0);
  assert.equal(act('submitted').status, 'submitted');
});

test('pressing Pay again reuses the order, or reports the payment already made', () => {
  const { db, order } = onlineFlow();
  const a = order(), b = order();
  assert.equal(a.order, b.order);
  db.rzp.fakePay(a.order, 10000);
  const c = order();
  assert.equal(c.order, '');
  assert.equal(c.request.status, 'paid');
});

test('timed check records a payment after the customer closed the page, and drops old orders', () => {
  const { api, db, order, read } = onlineFlow();
  const o = order();
  api.payCheckAll();
  assert.equal(db.rzp.watched().length, 1);
  db.rzp.fakePay(o.order, 10000);
  api.payCheckAll();
  assert.equal(read().status, 'paid');
  const late = onlineFlow(); late.order();
  const now = Date.now(); late.db.now = () => now + 7 * 864e5;
  late.api.payCheckAll();
  assert.equal(late.db.rzp.watched().length, 0);
  assert.equal(late.read().payOpen, false);
});

test('money that arrives after cash, a reopen or a deletion is never lost or counted twice', () => {
  const cash = onlineFlow(), o = cash.order();
  cash.act('cash'); cash.db.rzp.fakePay(o.order, 10000, { id: 'pay_two' });
  cash.api.payCheckAll();
  assert.equal(cash.owner().pay.mode, 'cash');
  assert.equal(cash.owner().pay.received, 100);
  assert.equal(cash.owner().extraPay[0].rid, 'pay_two');
  assert.equal(cash.read().extraPay, undefined);

  const re = onlineFlow(), p = re.order();
  re.act('reopen', { why: 'change' }); re.db.rzp.fakePay(p.order, 10000);
  re.api.payCheckAll();
  re.act('preview', { fee: 150 });
  const signed = re.sign();
  assert.equal(signed.status, 'paid');
  assert.equal(signed.pay.received, 100);
  assert.equal(signed.pay.adjustment, true);

  const gone = onlineFlow(), g = gone.order(), mails = [];
  gone.db.notify = subject => mails.push(subject);
  gone.db.del(gone.id); gone.db.rzp.fakePay(g.order, 10000);
  gone.api.payCheckAll(); gone.api.payCheckAll();
  assert.equal(mails.filter(m => /refund check/.test(m)).length, 1);
});

test('a verified online payment replaces an unconfirmed UPI claim', () => {
  const { api, db, order, id, mobile, key, read, owner } = onlineFlow();
  const o = order();
  api.custPaid(id, mobile, key, '', file('proof'), read().rev);
  db.rzp.fakePay(o.order, 10000);
  api.payCheckAll();
  assert.equal(read().pay.ok, true);
  assert.ok(owner().pay.proof.id);
});

test('test keys never count as money received', () => {
  const { db, order, check, act } = onlineFlow();
  db.rzp.save('rzp_test_Example1', 's', true);
  const o = order();
  assert.equal(o.request.payOnline, 'test');
  db.rzp.fakePay(o.order, 10000);
  const r = check();
  assert.equal(r.pay.ok, false);
  assert.equal(r.pay.test, true);
  assert.throws(() => act('submitted'), /PAY/);
  assert.equal(act('payBad').status, 'signed');
});

test('online payment is refused when off, unsigned, under one rupee, or with the wrong customer code', () => {
  const { api, db, order, id, mobile, key, read } = onlineFlow();
  assert.throws(() => api.custOrder(id, mobile, '000000x', read().rev), /NOTFOUND/);
  assert.throws(() => api.custOrder(id, mobile, key, read().rev - 1), /STATE/);
  db.rzp.save('rzp_live_Example1', '', false);
  assert.equal(read().payOnline, '');
  assert.throws(order, /NOPAY/);
  assert.throws(onlineFlow(0.5).order, /NOPAY/);
  const w = workflow();
  assert.throws(() => w.api.custOrder(w.id, w.mobile, w.key, w.read().rev), /STATE/);
});

test('owner keys: login needed, format checked, secret never returned or logged', () => {
  const { api, token, db } = workflow();
  assert.throws(() => api.ownerSavePay('bad', { id: 'rzp_live_Example1', secret: 'TOPSECRET', on: true }), /SESSION/);
  for (const p of [{ id: 'hello', secret: 'x' }, { id: 'rzp_live_Another1' }]) assert.throws(() => api.ownerSavePay(token, p), /PAYKEY/);
  api.ownerSavePay(token, { id: 'rzp_live_Example1', secret: 'TOPSECRET', on: true });
  assert.doesNotMatch(JSON.stringify([api.ownerCfg(token), api.getPublic(), db.auditList()]), /TOPSECRET/);
  assert.equal(api.ownerCfg(token).shop.online.on, true);
  assert.equal(api.ownerSavePay(token, { id: '' }).id, '');
});

test('Google side: keys checked before saving, basic auth, order body, errors carry no detail', () => {
  const code = read('apps-script/Code.gs'), store = {}, sent = [], triggers = [];
  let status = 200;
  const props = { getProperty: k => store[k] ?? null, setProperty: (k, v) => { store[k] = v; }, deleteProperty: k => { delete store[k]; }, getProperties: () => ({ ...store }) };
  const make = vm.runInNewContext(code.slice(code.indexOf('function rzpDb_('), code.indexOf('// Runs every 15 minutes')) + '\nrzpDb_', {
    console: { warn() {} }, Utilities: { base64Encode: s => Buffer.from(s).toString('base64') },
    UrlFetchApp: { fetch: (url, o) => { sent.push({ url, ...o }); return { getResponseCode: () => status, getContentText: () => '{"id":"order_1","items":[]}' }; } },
    ScriptApp: { getProjectTriggers: () => triggers, newTrigger: n => ({ timeBased: () => ({ everyMinutes: () => ({ create: () => triggers.push({ getHandlerFunction: () => n }) }) }) }) }
  });
  const rzp = make(props);
  status = 401;
  assert.throws(() => rzp.save('rzp_live_a', 'sec', true), /^Error: PAYKEY$/);
  assert.equal(store.RZP, undefined);
  status = 200;
  rzp.save('rzp_live_a', 'sec', true); rzp.save('rzp_live_a', '', true);
  assert.equal(triggers.length, 1);
  assert.equal(JSON.parse(store.RZP).secret, 'sec');
  assert.doesNotMatch(JSON.stringify(rzp.info()), /sec/);
  assert.equal(rzp.order(10000, 'MC-1-x', 'MC-1'), 'order_1');
  const last = sent.at(-1), body = JSON.parse(last.payload);
  assert.equal(last.url, 'https://api.razorpay.com/v1/orders');
  assert.equal(last.headers.Authorization, 'Basic ' + Buffer.from('rzp_live_a:sec').toString('base64'));
  assert.deepEqual([body.amount, body.currency, body.payment.capture], [10000, 'INR', 'automatic']);
  status = 500;
  assert.throws(() => rzp.payments('order_1'), /^Error: PAYNET$/);
  for (const fn of ['custOrder', 'custPayCheck', 'ownerSavePay', 'ownerPayCheck']) assert.match(code.slice(code.indexOf('const API_FNS_'), code.indexOf('let API_CTX_')), new RegExp("'" + fn + "'"));
  assert.doesNotMatch(code.slice(code.indexOf('const API_FNS_'), code.indexOf('let API_CTX_')), /payCheckAll|razorpayCheck/);
});

test('policy pages exist, are linked from the website and carry the shop contact', () => {
  const home = read('index.html'), shop = JSON.parse(read('src/pub-snapshot.json')).shop;
  for (const slug of ['terms', 'privacy', 'refund', 'shipping', 'contact']) {
    const page = read(slug + '/index.html');
    assert.ok(home.includes(`href="./${slug}/"`), slug);
    assert.equal(page.split('class="en"').length, page.split('class="hi"').length, slug + ' has both languages');
    assert.doesNotMatch(page, /contactsugamseva|<!--/);
  }
  assert.ok(read('contact/index.html').includes(shop.phone));
  assert.match(read('refund/index.html'), /service fee is not refunded once it is paid/);
  for (const path of ['index.html', 'owner/index.html', 'demo.html', 'apps-script/Index.html']) assert.doesNotMatch(read(path), /<!--POLICY-->/);
});
