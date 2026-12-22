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
  const preview = () => api.ownerAct(token, id, 'previewFile', { file: file('draft') });
  preview();
  api.ownerAct(token, id, 'fix', { msg: 'replace' });
  const resend = () => api.custResend(id, payload().mobile, key, [file('Aadhaar card')]);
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
  let offline = false;
  vm.runInNewContext(read('sw.js'), {
    self: { addEventListener: (name, handler) => { handlers[name] = handler; },
      registration: { showNotification: title => alerts.push(title) } },
    caches: storage('/sw.js'), Response,
    fetch: async () => {
      if (offline) throw Error('Offline');
      return Response.json({ v: [{ t: 'sample', b: 'test', at: 7 }] });
    }
  });
  const push = () => handlers.push({ waitUntil: promise => promise });
  await push();
  assert.deepEqual(alerts, ['sample']);
  assert.equal((await page.pushCfg()).since, 7);
  assert.equal(entries.has('/owner/cfg'), false);
  await page.setPushCfg({ ...cfg, last: [{ t: 'old' }] });
  assert.ok(entries.has('/cfg'));
  offline = true;
  await push();
  assert.deepEqual(alerts, ['sample', 'New activity']);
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
  const db = vm.runInNewContext(code.slice(code.indexOf('function gdb_()'), code.indexOf('function testEmail()')) + '\ngdb_()', {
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
