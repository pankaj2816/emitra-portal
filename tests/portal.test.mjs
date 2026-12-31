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

// Most tests cover the steps after the advance, so it is off unless a test asks for it.
function setup(advance = 0) {
  let state;
  const localStorage = { getItem: () => null, setItem: (_, s) => { state = JSON.parse(s); } };
  const { db, api } = vm.runInNewContext(core + '\n' + mock +
    '\nconst {db} = mockDb(); ({db, api: makeCore(db)})', { localStorage, crypto });
  const c = db.cfg(); c.shop.adv = advance; db.setCfg(c);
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
          assert.deepEqual(args, ['G:G']);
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

test('optional upload transfers files directly or via parts, then sends only the ticket',async()=>{
  for(const size of [1100000,2200000]){
    const {entries,uploadPart_,restoreParts_}=uploadFixture();
    const files=vm.runInNewContext(read('src/features/files.js').replace('export default ','')+'\nfiles',{navigator:{connection:{effectiveType:'4g'}}});
    const p=payload(),calls=[];
    p.docs.forEach((d,i)=>{d.data='data:image/png;base64,'+(i?'B':'A').repeat(size);});
    const input={payload:p,API:true,L:x=>x,$:()=>({removeAttribute(){}}),isOld:()=>false,call:async(fn,...args)=>{
      calls.push(fn);
      if(fn==='uploadPart')return uploadPart_(...args);
      if(fn==='stageDrive'){
        assert.equal(args[0].optIn,true);
        if(args[0].staged)restoreParts_(args[0]);
        args[0].docs.forEach((d,i)=>assert.ok(d.data===p.docs[i].data));
        return {ticket:'prepared'};
      }
      assert.equal(fn,'createRequest');
      assert.equal(args[0].driveTicket,'prepared');
      assert.equal(args[0].docs.length,0);
      return {id:'saved'};
    }};
    const prepared=await files({...input,stage:{active:()=>true,progress(){}}});
    assert.equal(calls.at(-1),'stageDrive');
    assert.ok(!calls.includes('createRequest'));
    assert.equal((await files({...input,prepared})).id,'saved');
    assert.equal(entries.size,0);
    assert.equal(calls.filter(x=>x==='uploadPart').length,size===1100000?0:2);
    assert.equal(calls.filter(x=>x==='createRequest').length,1);
  }
});

test('background transfer cannot fall through to a direct application on error or cancellation',async()=>{
  const files=vm.runInNewContext(read('src/features/files.js').replace('export default ','')+'\nfiles');
  for(const mode of ['cancelled','expired','offline','tiny']){
    const p=payload(),calls=[];
    if(mode!=='tiny')p.docs[0].data='data:image/png;base64,'+'B'.repeat(2100000);
    await assert.rejects(files({payload:p,API:true,L:x=>x,$:()=>null,isOld:()=>true,
      stage:{active:()=>mode!=='cancelled',progress(){}},
      call:async fn=>{calls.push(fn);throw Error(mode==='offline'?'NET':'PARTS');}
    }),/INTERRUPTED|PARTS|NET/);
    assert.deepEqual(calls,mode==='cancelled'||mode==='tiny'?[]:['uploadPart','uploadPart']);
  }
});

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

test('review needs a file or actual form details, including saved drafts', () => {
  const {act,read,owner} = workflow();
  const before = read();
  for (const form of [{}, {Name:'   '}, {Name:'---'}, {' ':'test'}]) {
    assert.throws(() => act('preview',{fee:100,msg:'Please sign',form}), /PREVIEW/);
    assert.equal(read().status,before.status);
    assert.equal(read().rev,before.rev);
    assert.equal(owner().draftSaved,false);
  }
  act('draft',{form:{}});
  assert.throws(() => act('preview'), /PREVIEW/);
  act('draft',{form:{नाम:'सीमा'}});
  assert.equal(act('preview').form.नाम,'सीमा');
  assert.throws(() => act('preview',{form:{नाम:''}}), /PREVIEW/);
  assert.equal(read().form.नाम,'सीमा');
  const other=workflow();
  other.act('previewFile',{file:file('screenshot')});
  assert.ok(other.act('preview',{form:{}}).preview.id);
});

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
  const p = act('preview', {form:{Name:'Test'}});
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
  act('preview', { form:{Name:'Test'}, fee: 200 }); sign(); act('cash');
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
  act('preview', { form:{Name:'Test'}, fee: 100 });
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
  act('preview', {form:{Name:'Test'}}); sign(); act('reopen', { why: 'change' });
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
  act('preview', {form:{Name:'Test'}}); sign(); act('reopen', { why: 'change' });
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
  act('preview', { form:{Name:'Test'}, fee: 200 }); sign(); act('cash');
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
    SpreadsheetApp:{openById:()=>({getSheetByName:()=>({getLastRow:()=>1,getDataRange:()=>range,getRange:()=>range})}),flush(){if(fail) throw Error('flush');}},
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
  act('preview', {form:{Name:'Test'}}); sign();
  assert.equal(customer().paymentUpi,'authoritative');
});

test('failed temporary signature removal is retried on manual deletion', () => {
  const {db,act,sign,files,id} = workflow();
  act('preview', {form:{Name:'Test'}});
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
  act('preview', {form:{Name:'Test'}});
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
  act('preview', {form:{Name:'Test'}}); sign();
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
  act('preview', {form:{Name:'Test'}});sign();act('reopen',{why:'updated'});act('preview');sign();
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
  act('preview', {form:{Name:'Test'}});sign();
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
  act('preview',{form:{Name:'Test'},fee:'1,500.50'}); sign(); act('cash'); act('submitted'); act('done');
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
  act('preview', {form:{Name:'Test'}}); sign(); act('cash'); act('submitted'); act('done');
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
    act('preview',{form:{Name:'Test'},fee});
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

test('opening is read-only and each direct owner action records exactly one receipt',()=>{
  for (const [action,params,status] of [
    ['receive',{},'review'],
    ['preview',{form:{Name:'Test'}},'preview'],
    ['fix',{msg:'Replace photo'},'correction']
  ]) {
    const {act,owner,read,db,id}=workflow();
    const before=read();
    owner();
    owner();
    assert.deepEqual(read(),before);
    assert.equal(before.status,'new');
    assert.equal(before.progress.received,undefined);
    act(action,params);
    const result=read();
    assert.equal(result.status,status);
    assert.ok(result.progress.received);
    assert.throws(()=>act(action,{...params,rev:before.rev}),/STATE/);
    assert.equal(db.get(id).log.filter(event=>event.receipt).length,1);
  }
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
  act('preview', {form:{Name:'Test'}});
  assert.ok(read().progress.received && read().progress.preview);
  assert.equal(db.get(id).log.filter(l=>l.receipt).length,2);
  assert.throws(()=>act('receive'),/STATE/);
});

test('progress records actual confirmations and ignores auto-cleanup dates',()=>{
  const {api,db,id,key,mobile,act,sign,read}=workflow();
  act('receive');act('preview', {form:{Name:'Test'}});sign();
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
  act('preview', {form:{Name:'Test'}});
  act('draft',{fee:525});
  assert.equal(read().status,'review');
});

test('a rejected payment does not change the signature timestamp',()=>{
  const {db,id,key,mobile,api,act,sign,read}=workflow();
  act('preview', {form:{Name:'Test'}}); sign();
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

test('a lost reply cannot replace another request or report success for unchanged data', async()=>{
  const messages=[], calls=[];
  let resolveRead;
  const ctx={R:{id:'first',rev:1,status:'signed'},RM:'mobile',RK:'key',
    uncertainChange:null,savingChange:null,corrections:new Map(),requestScope:()=>true,
    L:en=>en,toast:m=>messages.push(m),render:()=>assert.fail('unexpected render'),
    call:async fn=>{
      calls.push(fn);
      if(fn==='getRequest') return new Promise(resolve=>{resolveRead=resolve});
      throw Error('TIMEOUT');
    }};
  const save=vm.runInNewContext(section('async function checkChange(', 'function customerError(')+'\ncustomerChange',ctx);
  const first=save('custPaid');
  await new Promise(resolve=>setImmediate(resolve));
  await save('custPaid');
  assert.deepEqual(calls,['custPaid','getRequest']);
  resolveRead({...ctx.R});
  await first;
  assert.match(messages[0],/unconfirmed/);
  assert.equal(ctx.R.rev,1);
  const again=save('custPaid');
  await new Promise(resolve=>setImmediate(resolve));
  ctx.corrections=new Map();
  ctx.R={id:'other',rev:1,status:'signed'};
  resolveRead({id:'first',rev:2,status:'paid'});
  await again;
  assert.equal(ctx.R.id,'other');
  assert.equal(messages.length,1);
});

test('static homepage and app use English by default and respect explicit Hindi',()=>{
  const head=read('index.html').split('</head>')[0];
  assert.match(head,/let lang = 'en'/);
  assert.match(head,/prefs\?\.lc/);
  assert.doesNotMatch(head,/navigator\.languages?/);
  assert.match(app,/const ui = \{ lang: 'en'/);
  assert.match(app,/u\.lc && \['en','hi'\]\.includes\(u.lang\)/);
});

test('every selected sample survives eviction, separates operations and exposes no private values',()=>{
  const code=read('apps-script/Code.gs');
  let now=1000000, cached, persisted, writes=0, reads=0;
  const store={getProperty(){reads++;return persisted},setProperty(k,v){writes++;persisted=v}};
  const cache={get:()=>cached,put:(k,v)=>{cached=v},remove(){cached=null}};
  const ctx={API_FNS_:['getPublic','custPaid','getRequest','visitBook','uploadPart','custSign','createRequest'],
    API_CTX_:false,API_G_:'',API_D_:'',Date:{now:()=>now},
    Math:Object.create(Math,{random:{value:()=>0.1}}),console:{log(){}},
    CacheService:{getScriptCache:()=>cache},LockService:{getUserLock:()=>({tryLock:()=>true,releaseLock(){}})},
    PropertiesService:{getScriptProperties:()=>store},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:body=>({setMimeType:()=>JSON.parse(body)})},
    publicCatalogue_:(v,stats)=>{stats.hit=true;stats.ms=25;now+=25;return {unchanged:v}},
    uploadPart_:()=>1,run_:fn=>{now+=6500;if(fn==='custPaid')throw Error('STATE');return 'ok'}};
  const {post,readDays}=vm.runInNewContext(code.slice(code.indexOf('function doPost('),code.indexOf('function gdb_('))+
    code.slice(code.indexOf('function logWebTiming_'),code.indexOf('function getPublic()'))+
    '\n({post:doPost,readDays:speedDays_})',ctx);
  const send=fn=>post({postData:{contents:JSON.stringify({fn,measure:true,snapshot:'snapshotValue',
    a:['privateMobile'],timing:{ttfb:51,processing:110,outside:1480,ops:{fake:100}}})}});
  const response = send('getPublic');
  assert.equal(response.serverMs,25);
  assert.equal(response.phases.catalogue,25);
  assert.equal(response.serializeMs,0);
  assert.equal(send('custPaid').e,'STATE');
  for(const fn of ['getRequest','visitBook','uploadPart','custSign','createRequest'])send(fn);
  assert.equal(writes,7);assert.equal(reads,1);
  const row=JSON.parse(JSON.stringify(readDays(store,now)[0]));
  assert.deepEqual(row.pair,[1,110,1480]);
  assert.deepEqual(row.ops.payment,[1,6500,6500,1,1,1,1,1,6500]);
  assert.equal(row.ops.uploads[0],2);
  for(const key of ['catalogue','tracking','signing','booking'])assert.equal(row.ops[key][0],1);
  assert.doesNotMatch(cached,/privateMobile|snapshotValue|fake/);
  send('custSign');send('visitBook');
  assert.equal(writes,9);
  cached=null;
  assert.equal(readDays(store,now)[0].ops.booking[0],2);
  send('custSign');now+=600001;send('custPaid');
  assert.equal(writes,11);
  cache.put=()=>{throw Error('cache')};
  send('custPaid');
  assert.equal(writes,12);assert.equal(readDays(store,now)[0].ops.payment[0],3);
  ctx.Math=Object.create(Math,{random:{value:()=>0.99}});
  assert.equal(send('getPublic').recorded,false);
  ctx.Math=Object.create(Math,{random:{value:()=>0.12}});
  const fast=post({postData:{contents:JSON.stringify({fn:'getPublic',measure:true})}});
  assert.equal(fast.recorded,false);
  assert.equal(writes,12,'ordinary measured catalogue avoids a reporting write outside the 5% sample');
  ctx.Math=Object.create(Math,{random:{value:()=>0.99}});
  send('custSign');
  ctx.run_=()=>{throw Error('STATE')};
  send('custPaid');
  assert.equal(writes,14);
  const final=JSON.parse(persisted)[0];
  assert.equal(final.ops.payment[0],4);
  assert.equal(final.ops.payment[7],3);
  assert.equal(final.ops.payment[8],19500);
  assert.equal(final.ops.payment[3],4);
});

test('queued tab waits for delayed catalogue visibility and never extends another tab’s timestamp',async()=>{
  const values=new Map(), handlers=new Map();
  let calls=0,hits=0;
  const context={PTIME:'ts',PKEY:'data',localStorage:{getItem:k=>values.get(k)},
    navigator:{locks:{request:async(name,opt,callback)=>callback?callback(null):opt({name})}},
    validCatalogue:c=>!!c?.shop,timing:{cacheHit(){hits++}},cachePublic(){throw Error('duplicate write')},
    qcall:()=>{calls++;return null},window:{addEventListener:(k,cb)=>handlers.set(k,cb),removeEventListener:k=>handlers.delete(k)},
    setTimeout,clearTimeout};
  const get=vm.runInNewContext(section('function recentCatalogue()', 'function cachePublic(')+'\nsharedCatalogue',context);
  const pending=get();
  await new Promise(resolve=>setImmediate(resolve));
  const at=Date.now()-1000;
  values.set('ts',String(at));values.set('data','{"shop":"valid"}');
  handlers.get('storage')({key:'ts'});
  assert.equal((await pending).shop,'valid');assert.equal(hits,1);assert.equal(calls,0);
  assert.equal(handlers.size,0);assert.equal(values.get('ts'),String(at));
  values.set('ts',String(Date.now()-310000));await get();assert.equal(calls,1);
});

test('filing and private drafts preserve content revision until the preview is published',()=>{
  const {api}=setup(), {id,key}=api.createRequest(payload()), token=api.ownerLogin('123456');
  const read=()=>api.getRequest(id,payload().mobile,key);
  const open=read();
  const scope={requestScope:()=>String(open.rev),attachmentScope:''};
  const update=vm.runInNewContext(section('function filingOnly(', 'async function checkChange(')+'\nfilingOnly',scope);
  for(const action of ['keep','archive','restore']){
    api.ownerAct(token,id,action,{rev:open.rev});
    assert.equal(update(open,read()),true);
    assert.equal(open.rev,read().rev);
  }
  assert.equal(update(open,{...open,rev:open.rev+1,paymentUpi:'changed'}),false);
  api.ownerAct(token,id,'draft',{rev:open.rev,fee:20});
  assert.equal(update(open,read()),true);
  api.ownerAct(token,id,'preview',{form:{Name:'Test'},rev:open.rev,fee:20});
  assert.equal(update(open,read()),false);
});

test('older tabs can render chat and approval without shopMark', async()=>{
  const data={box:{},P:{shop:{name:'Test'}},ui:{mine:[]},esc:String,L:x=>x,ic:String,
    closedNote:()=>'',CHAT_SAFE:['safe'],r:{ack:{form:{}}},ackText:String,nm:String,rupee:String,fmt:String};
  for(const name of ['chat','approval']){
    const fn=(await import('../src/features/'+name+'.js')).default;
    assert.match(fn(data)||data.box.innerHTML,/class="logo"/);
  }
});

test('versioned modules, deferred booking styles and demand-only worker assets',async()=>{
  const {createHash}=await import('node:crypto');
  const cryptoHash=text=>createHash('sha256').update(text.replaceAll('\r\n','\n')).digest('hex').slice(0,12);
  const page=read('index.html');
  assert.ok(!page.includes('.daychips{'));
  assert.ok(!page.includes('.chead{'));
  const files=[...page.matchAll(/src\/features\/([a-f0-9]{12})\/(\w+)\.js/g)];
  assert.equal(files.length,10);
  for(const [path,version,name] of files){
    const text=read(path);
    assert.equal((cryptoHash(text)),version);
    if(name==='booking')assert.match(text,/daychips/);
    if(name==='chat')assert.match(text,/chead\{/);
  }
  assert.doesNotMatch(read('sw.js').split("self.addEventListener('activate'")[0],/brand\/|icon-192/);
});

test('private corrections advance only the write revision, including draft preview files',()=>{
  const w=workflow();
  w.act('fix',{msg:'replace page'});
  const before=w.read();
  for(const action of ['draft','previewFile']){
    w.act(action,{fee:30,file:file('Preview')});
    const next=w.read();
    assert.ok(next.rev>before.rev);
    assert.deepEqual({...next,rev:before.rev},{...before});
  }
  w.act('preview',{form:{Name:'Test'},fee:30});
  assert.notEqual(w.read().contentRev,before.contentRev);
});

test('background and stale acknowledgements never mark newer replies read',()=>{
  const {api}=setup(), token=api.ownerLogin('123456');
  const {id,key}=api.chatStart({name:'Test',text:'Hi'});
  api.ownerChatSend(token,id,'One');
  const first=api.chatGet(id,key);
  assert.equal(first.unread,1);
  assert.equal(api.chatGet(id,key,null).unread,1);
  api.ownerChatSend(token,id,'Two');
  const next=api.chatGet(id,key,first.cursor);
  assert.equal(next.unread,2);
  assert.equal(api.ownerChat(token,id).seenByVisitor,false);
  assert.equal(api.chatGet(id,key,next.cursor).unread,0);
  assert.equal(api.ownerChat(token,id).seenByVisitor,true);
});

test('purged approval is a historical summary in both languages',async()=>{
  const approval=(await import('../src/features/approval.js')).default;
  const w=workflow();
  w.act('preview',{fee:50,form:{Name:'Test'}});w.sign();w.act('cash');w.act('submitted');w.act('done');
  const row=w.db.get(w.id);row.doneAt-=31*864e5;w.db.put(row);w.api.purgeOld();
  const r=w.read();
  assert.ok(r.purged && r.ackOk);
  for(const lang of [0,1]){
    const html=approval({r,L:(...a)=>a[lang],esc:String,fmt:String});
    assert.match(html,lang?/सफ़ाई से पहले/:/Verified before cleanup/);
    assert.doesNotMatch(html,/Nothing changed|copyAck|wa\.me|<img/);
  }
});

async function startTiming(ctx) {
  const factory=vm.runInNewContext(read('src/features/timing.js').replace('export default ','')+'\ntiming',ctx);
  ctx.featureTask=async(name,args)=>{assert.equal(name,'timing');return factory(args)};
  ctx.setTimeout=(fn,ms)=>{if(ms===0) fn()};
  const timer=vm.runInNewContext(section('function pageTiming()', 'function afterPaint(')+'\npageTiming()',ctx);
  await new Promise(r=>setImmediate(r));
  return timer;
}
test('a successful retry retains earlier failure, maximum and paired durations across repeated saves',async()=>{
  let now=4000,stored,hide;
  const context={API:'local',navigator:{},ui:{lang:'en'},window:{performance:{},addEventListener:(k,cb)=>hide=cb},
    location:{hash:''},setTimeout(){},performance:{now:()=>now,getEntriesByType:()=>[{responseStart:50,requestStart:40}]},
    localStorage:{getItem:()=>stored?JSON.stringify(stored):null,setItem:(k,v)=>stored=JSON.parse(v)}};
  const timing=await startTiming(context);
  timing.finish(0,false);now=4300;timing.finish(4000,true,50,false);now=4800;timing.finish(4300,true,150,true);
  hide();hide();
  assert.equal(stored.catalogueFailures,1);assert.equal(stored.catalogueCount,3);
  assert.equal(stored.catalogueMax,4000);assert.equal(stored.catalogue,1600);
  assert.equal(stored.pairCount,2);assert.equal(stored.processing,100);assert.equal(stored.outside,300);
  assert.equal(stored.navigationCount,1);
});

test('concurrent catalogue readers without Web Locks share a request and reuse a fresh result',async()=>{
  let cached, calls=0;
  const get=vm.runInNewContext(section('function recentCatalogue()', 'function cachePublic(')+'\nsharedCatalogue',{
    PKEY:'data',PTIME:'at',navigator:{},validCatalogue:x=>!!x,
    localStorage:{getItem:k=>k==='at'&&cached?Date.now():cached},
    qcall:async()=>({value:++calls}),cachePublic:value=>cached=value
  });
  const [a,b]=await Promise.all([get(),get()]);
  assert.equal(a,b);assert.equal((await get()).value,1);assert.equal(calls,1);
});

test('only exact immutable feature URLs bypass the network and reloads bypass that shortcut',async()=>{
  let listener,calls=0;
  const entries=new Map();
  vm.runInNewContext(read('sw.js'),{self:{addEventListener:(key,f)=>{if(key==='fetch')listener=f;}},
    location:{origin:'https://portal.test'},URL,Response,setTimeout,clearTimeout,
    caches:{open:async()=>({put:async(r,res)=>entries.set(r.url,res),match:async r=>entries.get(r.url)?.clone()})},
    fetch:async()=>new Response(String(++calls),{headers:{'content-type':'text/javascript'}})});
  const get=async(search='',cache='default')=>{
    let result,wait;
    listener({request:{url:'https://portal.test/src/features/123456789abc/chat.js?v=123456789abc'+search,method:'GET',cache},
      respondWith:p=>result=p,waitUntil:p=>wait=p});
    await wait;return (await result).text();
  };
  assert.equal(await get(),'1');assert.equal(await get(),'1');
  assert.equal(await get('&retry=1'),'2');assert.equal(await get('','reload'),'3');
});

test('public homepage fits compressed budgets and keeps form code off the initial path',async()=>{
  const {gzipSync}=await import('node:zlib');
  const page=read('index.html');
  assert.ok(gzipSync(page).length<38500);
  assert.doesNotMatch(page,/\.stack td:not/);
  assert.match(read('owner/index.html'),/\.stack td:not/);
  assert.ok(Buffer.byteLength(page)<125000);
  assert.doesNotMatch(page,/Signature-on-screen|Sign the way you sign on paper|Maximum 20 documents allowed|\.docrow\{/);
  assert.match(page,/local\("Nirmala UI"\)/);
  assert.match(page,/local\("Segoe UI"\)/);
  assert.ok(readFileSync('fonts/mukta-devanagari-400-hi.woff2').length<58000);
});

test('separate slow browser reports have bounded counts, preserve server counters and avoid duplicate reporting',async()=>{
  const code=read('apps-script/Code.gs');
  let stored, posted, hide, writes=0, now=0;
  const store={getProperty:()=>stored,setProperty:(k,v)=>{stored=v;writes++}};
  const ctx={API_FNS_:['getPublic','reportSpeed'],API_CTX_:false,API_G_:'',API_D_:'',
    Date:{now:()=>now},Math:Object.create(Math,{random:{value:()=>0.95}}),console:{log(){}},
    LockService:{getUserLock:()=>({tryLock:()=>true,releaseLock(){}})},
    PropertiesService:{getScriptProperties:()=>store},
    ContentService:{MimeType:{JSON:'json'},createTextOutput:body=>({setMimeType:()=>JSON.parse(body)})},
    publicCatalogue_:(v,stats)=>{stats.hit=false;stats.ms=6500;now+=6500;return {}}};
  const post=vm.runInNewContext(code.slice(code.indexOf('function doPost('),code.indexOf('function gdb_('))+
    code.slice(code.indexOf('function logWebTiming_'),code.indexOf('function getPublic()'))+'\ndoPost',ctx);
  const send=q=>post({postData:{contents:JSON.stringify(q)}});
  send({fn:'getPublic'});
  assert.deepEqual(JSON.parse(stored)[0].server.slow,[1,1,1]);
  const local=new Map();
  const browser={API:'local',navigator:{},ui:{lang:'en'},window:{performance:{},addEventListener:(k,cb)=>hide=cb},
    location:{hash:''},setTimeout(){},performance:{now:()=>9050,getEntriesByType:()=>[{responseStart:50,requestStart:40}]},
    localStorage:{getItem:k=>local.get(k),setItem:(k,v)=>local.set(k,v),removeItem:k=>local.delete(k)},
    fetch:async(url,opts)=>{posted=JSON.parse(opts.body);assert.ok(opts.keepalive);return {json:()=>send(posted)}}};
  const timer=await startTiming(browser);
  timer.finish(0,true,50,false);hide();await new Promise(r=>setImmediate(r));
  assert.equal(posted.fn,'reportSpeed');assert.equal(writes,2);
  const row=JSON.parse(stored)[0];
  assert.deepEqual(row.slow,[1,1,1]);assert.equal(row.server.count,1);assert.equal(row.calls,1);
  assert.equal(row.pair[2],9000);
  assert.deepEqual(row.groups.slice(2),[1,9050,0,0]);
  assert.equal(local.size,0);
  assert.equal(send(posted).recorded,true);
  assert.equal(JSON.parse(stored)[0].calls,1,'lost acknowledgement must not double count');
  assert.equal(writes,2);
  browser.performance.now=()=>18550;
  timer.finish(9050,true,17,false);
  await new Promise(r=>setImmediate(r));
  assert.equal(JSON.parse(stored)[0].calls,2);
  assert.deepEqual(JSON.parse(stored)[0].pair,[2,67,18483]);
  assert.deepEqual(JSON.parse(stored)[0].slow,[2,2,2]);
  send({fn:'reportSpeed',timing:{ttfb:1,catalogue:30,catalogueCount:1,slow:[999,999,999],mobile:'private'}});
  assert.deepEqual(JSON.parse(stored)[0].slow,[2,2,2]);assert.doesNotMatch(stored,/private/);
});

test('public JSON is content-addressed and form and tracking have distinct entry points',async()=>{
  const {createHash}=await import('node:crypto');
  const html=read('index.html'), path=html.match(/catalogue-[a-f0-9]{12}\.json/)[0];
  const raw=read(path);
  assert.equal(path,'catalogue-'+createHash('sha256').update(raw).digest('hex').slice(0,12)+'.json');
  assert.deepEqual(JSON.parse(raw),JSON.parse(read('src/pub-snapshot.json')));
  const form=read(html.match(/src\/features\/\w+\/form\.js/)[0]);
  const tracking=read(html.match(/src\/features\/\w+\/tracking\.js/)[0]);
  assert.match(form,/function vService/);assert.doesNotMatch(form,/NEXT_C/);
  assert.doesNotMatch(tracking,/function vService|submissionToken/);
});

test('saving shop settings returns the public projection and log together, even if the log later fails',()=>{
  const {api,db}=setup(), token=api.ownerLogin('123456');
  const result=api.ownerSaveShop(token,{name:'Current',chatEmail:false});
  assert.deepEqual(result.log,api.ownerLog(token));
  assert.deepEqual(result.catalogue,api.getPublic());
  assert.equal(result.catalogue.shop.name,'Current');
  assert.equal(result.catalogue.shop.chatEmail,undefined);
  db.auditList=()=>{throw Error('offline')};
  assert.equal(api.ownerSaveShop(token,{name:'Updated'}).catalogue.shop.name,'Updated');
});

test('pending delivery survives navigation and retries the same batch without overwriting another tab',async()=>{
  const storage = {};
  Object.defineProperties(storage,{
    getItem:{value:k=>storage[k]??null},setItem:{value:(k,v)=>{storage[k]=v}},removeItem:{value:k=>{delete storage[k]}}
  });
  let posted,hide;
  const ctx={API:'local',ui:{lang:'en'},location:{hash:''},navigator:{},localStorage:storage,
    window:{performance:{},addEventListener:(k,f)=>hide=f},performance:{now:()=>5011,getEntriesByType:()=>[{responseStart:48,requestStart:1}]},
    fetch:async(_,o)=>{posted=JSON.parse(o.body);throw Error('lost')}};
  const first=await startTiming(ctx);
  first.finish(0,true,18,false);
  hide();await new Promise(r=>setImmediate(r));
  const name='ss-pending-speed-'+posted.batch;
  assert.ok(storage[name]);
  storage['ss-timing-v1']=JSON.stringify({ttfb:51,private:'never forward'});
  const next=await startTiming(ctx);
  const original=posted;
  ctx.fetch=async(_,o)=>{posted=JSON.parse(o.body);return {json:async()=>({recorded:true})}};
  next.begin(); next.begin();
  assert.equal(posted,original);
  next.finish(4500,true,17);
  await new Promise(r=>setImmediate(r));
  assert.equal(posted.batch,original.batch);
  assert.equal(posted.timing.catalogueMax,5011);
  assert.equal(storage[name],undefined);
  assert.equal(JSON.parse(storage['ss-timing-v1']).catalogueCount,1);
  assert.doesNotMatch(storage['ss-timing-v1'],/private/);
});

test('a tab handing off its draft only reports subsequent slow calls',async()=>{
  const storage = {}, sent = [];
  Object.defineProperties(storage,{
    getItem:{value:k=>storage[k]??null},setItem:{value:(k,v)=>{storage[k]=v}},removeItem:{value:k=>{delete storage[k]}}
  });
  const ctx={API:'local',ui:{lang:'en'},location:{hash:''},navigator:{},localStorage:storage,
    window:{performance:{},addEventListener(){}},performance:{now:()=>5011,getEntriesByType:()=>[{responseStart:48,requestStart:1}]},
    fetch:async(_,o)=>{sent.push(JSON.parse(o.body));throw Error('lost')}};
  const first=await startTiming(ctx);
  first.finish(4500,true,19,false);
  const next=await startTiming(ctx);
  next.begin();
  assert.equal(JSON.parse(storage[Object.keys(storage).find(k=>k.startsWith('ss-pending-speed-'))]).catalogueCount,1);
  first.finish(0,true,20,false);
  assert.equal(sent[0].timing.catalogueCount,1);
  assert.equal(sent[0].timing.processing,20);
  assert.equal(sent[0].timing.navigationCount,0);
});

test('deferred reports prioritize slow calls, keep retries bounded and only acknowledge confirmed delivery',async()=>{
  const sent=[],storage={};
  Object.defineProperties(storage,{
    getItem:{value:k=>storage[k]??null},setItem:{value:(k,v)=>{storage[k]=v}},removeItem:{value:k=>{delete storage[k]}}
  });
  for (const id of [10,20,30]) storage['ss-pending-speed-'+id]=JSON.stringify({ttfb:20,catalogueCount:1,catalogue:50,catalogueMax:id===20?5300:50});
  const ctx={API:'local',ui:{lang:'en'},location:{hash:''},navigator:{},localStorage:storage,
    window:{performance:{},addEventListener(){}},performance:{now:()=>100,getEntriesByType:()=>[{responseStart:21,requestStart:1}]},
    fetch:async(_,o)=>{sent.push(JSON.parse(o.body));return {json:()=>({recorded:false})}}};
  const t=await startTiming(ctx);
  t.begin();t.begin();assert.equal(sent.length,0);
  t.finish(10,true,20);t.finish(15,true,22);
  await new Promise(r=>setImmediate(r));
  assert.deepEqual(sent.map(r=>r.batch),[20]);
  assert.ok(storage['ss-pending-speed-20']);
});

test('paint attribution follows the language visible at paint and ignores later taps',async()=>{
  for (const [paint,bin] of [[20,0],[100,12],[140,0]]) {
    let saved;
    const ctx={API:'local',ui:{lang:'en'},location:{hash:''},navigator:{},
      window:{performance:{},paintLanguages:[[55,'hi'],[130,'en']],addEventListener(){}},
      localStorage:{getItem:()=>null,setItem:(k,v)=>saved=JSON.parse(v)},
      performance:{now:()=>200,getEntriesByName:()=>[{startTime:paint}],getEntriesByType:()=>[{responseStart:10,requestStart:1}]}};
    (await startTiming(ctx)).finish(0,true,20);
    assert.equal(saved.paintBins[bin],1);
  }
});

test('slow catalogue result before monitoring initialization survives a quick exit',async()=>{
  let hide,record;
  const ctx={API:'local',ui:{lang:'en'},location:{hash:''},navigator:{},setTimeout(){},
    window:{performance:{},addEventListener:(k,f)=>hide=f},
    localStorage:{getItem:()=>null,setItem:(k,v)=>record=JSON.parse(v)},
    performance:{now:()=>4900,getEntriesByType:()=>[{responseStart:30}]}};
  const t=vm.runInNewContext(section('function pageTiming()', 'function afterPaint(')+'\npageTiming()',ctx);
  t.finish(0,true,22);hide();
  assert.deepEqual(record.slow,[1,1,0]);
  assert.equal(record.catalogueMax,4900);
});

test('customer handler translations remain in the matching versioned module',()=>{
  const page=read('index.html');
  for(const name of ['tracking','form','booking']) {
    const path=page.match(new RegExp('src/features/[a-f0-9]{12}/'+name+'[.]js'))[0];
    const module=read(path);
    const keys=Array.from(module.matchAll(new RegExp('('+name+'[0-9]+):\\[','g')),m=>m[1]);
    assert.ok(keys.length>0);
    for(const key of keys)assert.ok(page.includes('.'+key),key);
  }
});

test('slow draft beats a pending ordinary report and retries back off without losing data',async()=>{
  const sent=[],storage={},pending='ss-pending-speed-';
  Object.defineProperties(storage,{
    getItem:{value:k=>storage[k]??null},setItem:{value:(k,v)=>{storage[k]=v}},removeItem:{value:k=>{delete storage[k]}}
  });
  const seed=ms=>JSON.stringify({ttfb:20,catalogueCount:1,catalogue:ms,catalogueMax:ms});
  storage[pending+1]=seed(300);
  storage['ss-timing-v1']=seed(2900);
  let now=1e6;
  const ctx={API:'local',Date:{now:()=>now},ui:{lang:'en'},location:{hash:''},navigator:{},localStorage:storage,
    window:{performance:{},addEventListener(){}},performance:{now:()=>100,getEntriesByType:()=>[{responseStart:21,requestStart:1}]},
    fetch:async(_,o)=>{sent.push(JSON.parse(o.body));return {json:()=>({recorded:false})}}};
  const visit=async()=>{const t=await startTiming(ctx);t.begin();t.finish(0,true,40)};
  await visit();await visit();
  assert.deepEqual(sent.map(x=>x.timing.catalogueMax),[2900,300]);
  now+=31000;await visit();
  assert.equal(sent[2].batch,sent[0].batch);
  assert.ok(storage[pending+sent[0].batch]);
  assert.equal(sent[2].timing.retryAt,undefined);
});

test('quick cached Hindi exit before idle work keeps the correct paint and respects opt-out',()=>{
  let hide,stored;
  const ctx={API:'local',ui:{lang:'hi'},location:{hash:''},navigator:{},setTimeout(){},
    window:{performance:{},addEventListener:(k,f)=>hide=f},
    localStorage:{getItem:()=>null,setItem:(k,v)=>stored=JSON.parse(v)},
    performance:{getEntriesByName:()=>[{startTime:160}],getEntriesByType:()=>[{responseStart:30}]}};
  const init=()=>vm.runInNewContext(section('function pageTiming()', 'function afterPaint(')+'\npageTiming()',ctx);
  init().cacheHit();hide();
  assert.equal(stored.paintBins[19],1);
  assert.equal(stored.navigationCount,1);
  ctx.navigator.globalPrivacyControl=true;assert.equal(init(),null);
});

test('independent browser sample and slow and failed groups retain separate sums',async()=>{
  let saved;
  const ctx={API:'local',ui:{lang:'en'},location:{hash:''},navigator:{},
    Math:Object.create(Math,{random:{value:()=>0.01}}),
    window:{performance:{},addEventListener(){}},localStorage:{getItem:()=>saved??null,setItem:(k,v)=>saved=v},
    performance:{now:()=>3000,getEntriesByType:()=>[{responseStart:21,requestStart:1}]}};
  const t=await startTiming(ctx);t.finish(0,true,30);t.finish(2500,false);
  assert.deepEqual(JSON.parse(saved).groups,[2,3500,1,3000,1,500]);
});

test('owner categories persist, reject duplicates and appear publicly only with visible services',()=>{
  const {api}=setup(), token=api.ownerLogin('123456');
  assert.throws(()=>api.ownerAddCategory('invalid',{en:'Custom'}));
  for(const en of ['','All','certificates','x'.repeat(61)]) assert.throws(()=>api.ownerAddCategory(token,{en}),/CATEGORY/);
  const cat=api.ownerAddCategory(token,{en:'Local permits',hi:'स्थानीय'})[0];
  assert.equal(api.ownerBoot(token).cfg.categories[0].id,cat.id);
  assert.throws(()=>api.ownerAddCategory(token,{en:'LOCAL  permits'}),/CATEGORY/);
  assert.throws(()=>api.ownerAddCategory(token,{en:'Another',hi:'स्थानीय'}),/CATEGORY/);
  const service={en:'New',fee:0,cat:cat.id,docs:[],fields:[],active:false};
  assert.throws(()=>api.ownerSaveService(token,{...service,cat:'missing'}),/CATEGORY/);
  const first=api.ownerSaveService(token,service).at(-1);
  assert.equal(api.getPublic().categories,undefined);
  const copy=api.ownerSaveService(token,{...service,active:true}).at(-1);
  assert.notEqual(first.id,copy.id);
  assert.equal(api.getPublic().categories[0].id,cat.id);
  api.ownerDelService(token,copy.id);
  assert.equal(api.getPublic().categories,undefined);
  assert.equal(api.ownerCfg(token).categories.length,1);
});

test('file rules apply to required and optional uploads and remain pinned on corrections',()=>{
  const {api,files}=setup(),token=api.ownerLogin('123456');
  const docs=[{en:'Form',kind:'pdf'},{en:'Headshot',kind:'image'},{en:'Autograph',kind:'signature',opt:true}];
  const service={en:'Builder',active:true,fee:25,docs};
  assert.throws(()=>api.ownerSaveService(token,{...service,docs:[{en:'X',kind:'bad'}]}),/FORMAT/);
  const saved=api.ownerSaveService(token,service).at(-1);
  const pdf=label=>({label,name:'file.pdf',data:'data:application/pdf;base64,JVBERi0='});
  const p={...payload(),svc:saved.id,docs:[pdf('Form'),file('Headshot')]};
  for(const invalid of [[file('Form'),file('Headshot')],[pdf('Form'),pdf('Headshot')],[...p.docs,pdf('Autograph')]])
    assert.throws(()=>api.createRequest({...p,docs:invalid}),/FORMAT/);
  for(const docs of [[pdf('Form')],[...p.docs,file('Unknown')],[...p.docs,pdf('Form')]])
    assert.throws(()=>api.createRequest({...p,docs}),/DOCS/);
  assert.equal(files().length,0);
  const {id,key}=api.createRequest(p);
  api.ownerSaveService(token,{...saved,docs:[{en:'Form',kind:'image'}]});
  api.ownerAct(token,id,'fix',{rev:api.ownerGet(token,id).rev,msg:'please replace'});
  const r=api.getRequest(id,p.mobile,key);
  assert.equal(r.svcDocs[0].kind,'pdf');
  assert.throws(()=>api.custResend(id,p.mobile,key,[file('Form')],r.rev),/FORMAT/);
  api.custResend(id,p.mobile,key,[pdf('Form')],r.rev);
});

test('type-only changes invalidate old forms while unmodified legacy services keep their original schema',()=>{
  const {api}=setup(), token=api.ownerLogin('123456'), p=payload();
  const s=api.getPublic().services.find(x=>x.id===p.svc);
  const schema=vm.runInNewContext(app.match(/const serviceSchema = .*;/)[0]+'\nserviceSchema');
  p.schema=schema(s);
  assert.equal(p.schema,JSON.stringify([s.en,s.fee,s.docs.map(d=>[d.en,d.hi||'',!!d.opt])]));
  const changed=api.ownerSaveService(token,{...s,docs:s.docs.map(d=>({...d,kind:'any'}))}).find(x=>x.id===s.id);
  assert.throws(()=>api.createRequest(p),/SCHEMA/);
  assert.ok(api.createRequest({...p,schema:schema(changed)}).id);
});

test('retries do not duplicate a service or overwrite later edits, deletes or category moves',()=>{
  const {api}=setup(), token=api.ownerLogin('123456');
  const list=api.ownerCfg(token).services;
  const draft={id:'stest',previous:null,en:'Example',fee:200,active:true,cat:'other',docs:[{en:'Document',kind:'pdf'}],fields:[]};
  const first=api.ownerSaveService(token,draft).at(-1);
  assert.equal(api.ownerSaveService(token,draft).length,list.length+1);
  const cat=api.ownerAddCategory(token,{en:'Example group'})[0];
  const moved=api.ownerSaveService(token,{...first,previous:first,cat:cat.id}).at(-1);
  assert.throws(()=>api.ownerSaveService(token,{...first,previous:first,fee:50}),/SVCCHANGED/);
  assert.throws(()=>api.ownerDelService(token,first.id,first),/SVCCHANGED/);
  assert.equal(api.getPublic().services.at(-1).cat,cat.id);
  api.ownerDelService(token,moved.id,moved);
  assert.throws(()=>api.ownerSaveService(token,{...moved,previous:moved,fee:75}),/SVCCHANGED/);
});

test('Drive folder lookup occurs once per application within an invocation',()=>{
  const code=read('apps-script/Code.gs');
  const lookups=[],created=[];
  const root={getFoldersByName:name=>{lookups.push(name);return {hasNext:()=>false}},
    createFolder:name=>({getSharingAccess:()=>'private',getEditors:()=>[],getViewers:()=>[],createFile:()=>{created.push(name);return {getId:()=>name}}})};
  const db=vm.runInNewContext(code.slice(code.indexOf('function gdb_('),code.indexOf('function testEmail()'))+'\ngdb_()',{
    API_CTX_:true,PropertiesService:{getScriptProperties:()=>({getProperty:k=>k==='SHEET'?'test':null})},
    CacheService:{getScriptCache:()=>({})},Session:{getEffectiveUser:()=>({getEmail:()=>'shop'})},DriveApp:{Access:{PRIVATE:'private'},getFolderById:()=>root},
    Utilities:{newBlob:()=>({}),base64Decode:()=>[]},pushDb_:()=>({})
  });
  for(const id of ['a','a','a','b']) db.saveFile(id,'document','image/png',file('x').data);
  assert.deepEqual(lookups,['a','b']);
  assert.deepEqual(created,['a','a','a','b']);
});

test('staff are owner-managed, normalized, conflict checked and never in the public catalogue',()=>{
  const {api,db}=setup();
  const token=api.ownerLogin('123456');
  const change={previous:'',emails:' Staff@Example.com\nstaff@example.com,second@example.com '};
  assert.throws(()=>api.ownerDrive('bad',change),/SESSION/);
  const result=api.ownerDrive(token,change);
  assert.equal(result.emails.join(','),'second@example.com,staff@example.com');
  assert.equal(JSON.stringify(api.getPublic()).includes('staff@example.com'),false);
  assert.equal(JSON.stringify(api.ownerCfg(token)).includes('staff@example.com'),false);
  assert.throws(()=>api.ownerDrive(token,change),/STATE/);
  for(const emails of ['*@example.com','hello','a@example.com<script>',Array.from({length:21},(_,i)=>i+'@example.org').join(',')])
    assert.throws(()=>api.ownerDrive(token,{emails,previous:result.emails.join(',')}),/EMAIL/);
  assert.equal(api.ownerDrive(token,{emails:'',previous:result.emails.join(',')}).emails.length,0);
  db.isOwner=()=>false;
  assert.throws(()=>api.ownerDrive(token),/NOTOWNER/);
});

test('Drive permits listed users only, checks both new and existing folders, and reports health independently',()=>{
  const code=read('apps-script/Code.gs'),props=new Map([['SHEET','shop'],['requestRange1',JSON.stringify({sheet:'shop',next:1200,end:1210})]]);
  let writes=0,access='private',users=['Staff@example.com'],role='reader',type='user',space=0,worker=false,missing=false;
  const dir={getId:()=>'dir',getSharingAccess:()=>access,isTrashed:()=>false,
    getEditors:()=>role==='writer'?users.map(email=>({getEmail:()=>email})):[],
    getViewers:()=>role==='reader'?users.map(email=>({getEmail:()=>email})):[],
    createFile:()=>{writes++;return {getId:()=>'file'}},createFolder:()=>dir,getFoldersByName:()=>({hasNext:()=>true,next:()=>dir})};
  const create=vm.runInNewContext(code.slice(code.indexOf('function gdb_('),code.indexOf('function testEmail()'))+'\ngdb_',{
    API_CTX_:true,PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v)})},
    CacheService:{getScriptCache:()=>({})},pushDb_:()=>({}),Session:{getEffectiveUser:()=>({getEmail:()=> 'owner@example.com'})},
    DriveApp:{getFolderById:()=>dir,getFileById:()=>dir,Access:{PRIVATE:'private'},getStorageLimit:()=>1e8,getStorageUsed:()=>1e8-space},
    Drive:{Files:{get:()=>{if(missing)throw Error('disabled');return {ownedByMe:true,permissions:[{role:'owner',type:'user',emailAddress:'owner@example.com'},...users.map(emailAddress=>({type,emailAddress,role}))]}}}},
    ScriptApp:{getProjectTriggers:()=>worker?[{getHandlerFunction:()=>'drainAlerts_'}]:[]},
    Utilities:{newBlob(){},base64Decode(){}},LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}
  });
  const upload=fresh=>{const db=create();db.saveFile(fresh?db.tx(()=>db.nextId()):'existing','doc','image/png',file('x').data)};
  assert.throws(()=>upload(true),/PRIVATE/);
  create().setDriveStaff(['staff@example.com']);
  upload(true);role='writer';upload(false);
  assert.deepEqual({...create().driveHealth()},{folder:true,sheet:false,space:false,worker:false});
  type='group';assert.throws(()=>upload(true),/PRIVATE/);
  type='user';access='domain';assert.throws(()=>upload(false),/PRIVATE/);
  access='private';missing=true;assert.throws(()=>upload(true),/PRIVATE/);
  missing=false;users.push('');assert.throws(()=>upload(false),/PRIVATE/);
  users=['stranger@example.com'];assert.throws(()=>upload(true),/PRIVATE/);
  users=[];space=4e7;worker=true;
  assert.deepEqual({...create().driveHealth()},{folder:true,sheet:true,space:true,worker:true});
  assert.equal(writes,2);
});

test('medium transfer avoids staging only on fast unmetered links and larger uploads stay staged',async()=>{
  const source=read('src/features/files.js').replace('export default ','')+'\nfiles';
  for(const [connection,size,parts] of [[{effectiveType:'4g'},2200000,0],[{effectiveType:'3g'},2200000,2],
      [{effectiveType:'4g',saveData:true},2200000,2],[undefined,2200000,2],[{effectiveType:'4g'},3800000,2],[{effectiveType:'3g'},3800000,3],[{effectiveType:'4g'},5600000,4]]) {
    const files=vm.runInNewContext(source,{navigator:{connection}});
    const calls=[],el={removeAttribute(){}};
    const payload={mobile:'9000000001',submission:'c'.repeat(32),docs:[{...file('Test'),data:'data:image/png;base64,'+'A'.repeat(size)}]};
    const result=await files({API:true,payload,L:e=>e,$:()=>el,isOld:()=>false,call:async(fn,...args)=>{
      calls.push(fn);
      if(fn==='uploadPart') return args[3].length;
      assert.equal(Boolean(args[0].staged),parts>0);
      assert.equal(args[0].lastBlock?.length || 0,size===3800000 && parts===2?200000:0);
      return {id:'ok'};
    }});
    assert.equal(result.id,'ok');
    assert.equal(calls.filter(x=>x==='uploadPart').length,parts);
    assert.equal(calls.filter(x=>x==='createRequest').length,1);
  }
});

test('progress ignores out-of-order tiny tails, budgets Drive saving and releases the panel on failure',async()=>{
  let ms=0,timer,cleared=false;
  const time={},meter={value:0},label={},percent={},busy={hidden:false};
  const panel={querySelector:id=>({'#transferTime':time,'#transferLabel':label,progress:meter,'#transferPercent':percent})[id],
    replaceChildren(){cleared=true}};
  const form=vm.runInNewContext(read('src/features/tracking.js').replace('export default ','')+'\ntracking',{
    document:{getElementById:id=>id==='transfer'?panel:busy},performance:{now:()=>ms},
    setInterval:fn=>timer=fn,clearInterval:()=>timer=null
  });
  const p=payload();
  p.docs[0].data='A'.repeat(1800010);
  await assert.rejects(form({L:en=>en,submit:{payload:p,active:()=>true,
    submissionToken:async()=>({token:'a'.repeat(32)}),
    sendApplication:async(_,update)=>{
      update('parts',0);
      ms=2000;update('parts',0.00001);
      assert.ok(Number(time.textContent.match(/\d+/)[0])<30);
      ms=4000;update('parts',0.5);
      assert.equal(time.textContent,'About 13s left');
      ms=8000;update('save',1);
      assert.equal(time.textContent,'About 9s left');
      assert.equal(label.textContent,'Saving request…');
      ms=19000;timer();
      assert.equal(meter.value,95);
      assert.match(time.textContent,/elapsed/);
      throw Error('NET');
    }
  }}),/NET/);
  assert.equal(timer,null);
  assert.ok(panel.hidden && !busy.hidden && cleared);
});

test('lost final acknowledgement checks only the receipt and never resends files automatically',async()=>{
  const form=vm.runInNewContext(read('src/features/tracking.js').replace('export default ','')+'\ntracking',{});
  for(const found of [true,false]) {
    let uploads=0,checks=0;
    const send=form({submit:{payload:payload(),submissionToken:async()=>({token:'b'.repeat(32)}),
      call:async(fn,p)=>{checks++; assert.equal(fn,'createRequest');assert.ok(p.receiptOnly);assert.equal(p.docs.length,0);return found?{id:'saved',key:'123456'}:null},
      active:()=>true,sendApplication:async()=>{uploads++;throw Error('UNCERTAIN')}}});
    if(found)assert.equal((await send).id,'saved');else await assert.rejects(send,/UNCERTAIN/);
    assert.equal(uploads,1);assert.equal(checks,1);
  }
});

test('final upload block is validated and restored in order across file boundaries',()=>{
  const {entries,uploadPart_,restoreParts_}=uploadFixture(),p=payload();
  const header='data:application/pdf;base64,';
  const first='A'.repeat(1800000),second='B'.repeat(1800000),last='CCCCDDDD';
  p.docs=[{data:header,length:3600004},{data:header,length:4}];
  for(const bad of ['','CCCC','!'.repeat(8),null,1]) assert.throws(()=>restoreParts_({...p,lastBlock:bad}),/FILE/);
  assert.throws(()=>restoreParts_({...p,lastBlock:last}),/PARTS/);
  uploadPart_(p.submission,p.mobile,1,second);
  uploadPart_(p.submission,p.mobile,0,first);
  p.lastBlock=last;
  restoreParts_(p);
  assert.equal(p.docs[0].data,header+first+second+'CCCC');
  assert.equal(p.docs[1].data,header+'DDDD');
  assert.equal(p.lastBlock,undefined);
  assert.equal(entries.size,0);
});

test('renaming or removing a category protects hidden services and rejects a stale move',()=>{
  const {api}=setup(),token=api.ownerLogin('123456');
  const [cat]=api.ownerAddCategory(token,{en:'Travel'});
  const action={action:'category',id:cat.id,previous:cat,en:'Visa',hi:'वीज़ा'};
  assert.throws(()=>api.ownerManage('',action));
  const renamed=api.ownerManage(token,action).categories[0];
  assert.throws(()=>api.ownerManage(token,action),/CHANGED/);
  assert.throws(()=>api.ownerManage(token,{...action,previous:renamed,en:'Other'}),/CATEGORY/);
  const s={en:'Photo',active:false,docs:[],fee:10,cat:cat.id};
  const hidden=api.ownerSaveService(token,s).at(-1);
  const remove={...action,previous:renamed,remove:true,assigned:[hidden.id]};
  const active=api.ownerSaveService(token,{...s,active:true,en:'Permit'}).at(-1);
  assert.throws(()=>api.ownerManage(token,remove),/CHANGED/);
  const result=api.ownerManage(token,{...remove,assigned:[hidden.id,active.id].sort()});
  assert.equal(result.categories.length,0);
  assert.ok(result.services.slice(-2).every(s=>s.cat==='other'));
  assert.equal(result.services.at(-2).active,false);
  assert.throws(()=>api.ownerManage(token,{action:'category',id:'other',remove:true}),/CATEGORY/);
  api.ownerManage(token,{action:'category',id:'id',en:'Identity',hi:''});
  assert.equal(api.getPublic().categories.find(c=>c.id==='id').en,'Identity');
});

test('website content supports optional translations, hidden FAQ, stale protection and restore',()=>{
  const {api}=setup(),token=api.ownerLogin('123456');
  const data={action:'content',title:'New',titleHi:'नया',intro:'Welcome',introHi:'',faq:[['Help?','','Here','']]};
  assert.throws(()=>api.ownerManage(token,{...data,faq:[['','','','']]}),/MSG/);
  const a=api.ownerManage(token,data).content;
  assert.deepEqual(api.getPublic().content,a);
  assert.throws(()=>api.ownerManage(token,data),/CHANGED/);
  const b=api.ownerManage(token,{...data,previous:a,faq:[]}).content;
  assert.equal(b.faq.length,0);
  api.ownerManage(token,{...data,previous:b,title:'',titleHi:'',intro:'',faq:null});
  assert.equal(api.getPublic().content,undefined);
});

test('owner reschedule checks availability and stale receipts, then allows only closed visit deletion',()=>{
  const {api,db}=setup(), token=api.ownerLogin('123456');
  const cfg=db.cfg();cfg.shop.visits.per=1;db.setCfg(cfg);
  const day=api.visitSlots().days.find(d=>d.slots.length>=3);
  const book=(i,mobile)=>api.visitBook({date:day.date,time:day.slots[i].t,name:'Visitor',mobile});
  const a=book(0,'9000000001');book(1,'9000000002');
  const move=i=>api.ownerVisitAct(token,a.id,'move',a.visit,{date:day.date,time:day.slots[i].t});
  assert.throws(()=>move(1),/SLOTFULL/);
  const v=move(2);
  assert.equal(api.visitGet(a.id,a.key).time,day.slots[2].t);
  assert.throws(()=>move(0),/CHANGED/);
  assert.throws(()=>api.ownerVisitAct(token,a.id,'remove',v),/STATE/);
  const done=api.ownerVisitAct(token,a.id,'done',v);
  assert.throws(()=>api.ownerVisitAct(token,a.id,'remove',v),/CHANGED/);
  api.ownerVisitAct(token,a.id,'remove',done);
  assert.equal(db.visitAll().length,1);
});

test('stale notices and deadlines cannot be overwritten, deleted or recreated from old edits',()=>{
  const {api}=setup(), t=api.ownerLogin('123456');
  for (const kind of ['Date','Update']) {
    const save=data=>api['ownerSave'+kind](t,data), remove=obj=>api['ownerDel'+kind](t,obj.id,obj);
    const x=save({en:'Original',hi:'',date:'2028-05-01'}).find(x=>x.en==='Original');
    const y=save({...x,previous:x,en:'New date'}).find(v=>v.id===x.id);
    assert.throws(()=>save({...x,previous:x}),/CHANGED/);
    assert.throws(()=>remove(x),/CHANGED/);
    remove(y);
    assert.throws(()=>save({...y,previous:y}),/CHANGED/);
  }
});

test('rescheduled receipts survive booking replay and cleanup racing an owner change',()=>{
  const {db,api}=setup(),token=api.ownerLogin('123456');
  const day=api.visitSlots().days.find(d=>d.slots.length>=2);
  const p={name:'Visitor',mobile:'9000000002',date:day.date,time:day.slots[0].t,attempt:'d'.repeat(32)};
  const saved=api.visitBook(p);
  const visit=api.ownerVisitAct(token,saved.id,'move',saved.visit,{date:day.date,time:day.slots[1].t});
  assert.equal(api.visitBook(p).visit.time,visit.time);
  assert.equal(api.visitReceipt(p.attempt).visit.time,visit.time);
  const all=db.visitAll;
  db.visitAll=()=>all().map(v=>({...v,date:'2000-01-01'}));
  api.purgeOld();
  assert.equal(db.visitGet(saved.id).time,visit.time);
});

test('document icons work in both languages and explicit choices override the name',()=>{
  const icon=vm.runInNewContext(read('src/document-icons.js')+'\ndocumentIcon');
  for(const [en,key] of [['Aadhar card','aadhaar'],['Adhar','aadhaar'],['आधार कार्ड','aadhaar'],['जन आधार','family'],['Jan Aadhaar','family'],['PAN Card','pan'],['पैन कार्ड','pan'],['Bank passbook','bank'],['Proof of address (bill or bank passbook)','home'],['Passport size photo','photo'],['10th marksheet','school'],['Other','file']]){
    assert.ok(icon({en}).includes('data-icon="'+key+'"'),en);
  }
  assert.match(icon({en:'PAN',icon:'id'}),/data-icon="id"/);
  assert.match(icon({en:'Autograph',kind:'signature'}),/data-icon="sign"/);
  assert.doesNotMatch(read('index.html'),/documentIcons|icon-choice|doc-icon/);
});

test('icon edits persist, detect stale editor saves and do not invalidate a customer application',()=>{
  const {api}=setup(),token=api.ownerLogin('123456'),p=payload();
  const initial=api.ownerCfg(token).services.find(s=>s.id===p.svc);
  const schema=vm.runInNewContext(app.match(/const serviceSchema = .*;/)[0]+'\nserviceSchema');
  p.schema=schema(initial);
  const change=icon=>api.ownerSaveService(token,{...initial,previous:initial,docs:initial.docs.map((d,i)=>i?d:{...d,icon})});
  assert.throws(()=>change('unknown'),/DOCS/);
  change('pan');
  const updated=api.getPublic().services.find(s=>s.id===p.svc);
  assert.equal(updated.docs[0].icon,'pan');
  assert.equal(schema(updated),p.schema);
  assert.throws(()=>change('photo'),/SVCCHANGED/);
  assert.equal(api.createRequest(p).request.svcDocs[0].icon,'pan');
});

test('only a committed new request queues an alert and queue failure falls back to immediate delivery',()=>{
  const {db,api}=setup(),events=[];
  db.notify=()=>events.push('mail');
  db.push={count:()=>1,send:()=>events.push('push')};
  db.queueAlert=id=>{assert.ok(db.get(id));events.push(id);return 'ticket'};
  const first=api.createRequest(payload());
  assert.equal(first.alertTicket,'ticket');
  assert.equal(api.createRequest(payload()).alertTicket,undefined);
  assert.equal(api.createRequest({...payload(),receiptOnly:true,docs:[]}).id,first.id);
  assert.deepEqual(events,[first.id]);
  api.announceSaved_(first.id);
  assert.deepEqual(events,[first.id,'push','mail']);
  db.queueAlert=()=>{throw Error('permission')};
  const second=api.createRequest({...payload(),submission:'b'.repeat(32)});
  assert.ok(second.key && !second.alertTicket);
  assert.deepEqual(events,[first.id,'push','mail','push','mail']);
  db.put=()=>{throw Error('write failed')};
  assert.throws(()=>api.createRequest({...payload(),submission:'c'.repeat(32)}),/write failed/);
  assert.equal(events.length,5);
});

test('alert worker requires a valid ticket, handles competing wakes and recovers an abandoned claim',()=>{
  const code=read('apps-script/Code.gs'),values=new Map(),sent=[];
  const store={getProperty:k=>values.get(k),setProperty:(k,v)=>values.set(k,v),deleteProperty:k=>values.delete(k),getKeys:()=>[...values.keys()]};
  let now=0,created=0,locked=false,fail=false,job;
  const trigger={timeBased:()=>trigger,everyMinutes:n=>{assert.equal(n,5);return trigger},create:()=>created++};
  const worker=vm.runInNewContext(code.slice(code.indexOf('function queueAlert_'),code.indexOf('/* Phone alerts while'))+
    '\n({queueAlert_,dispatchAlert_,drainAlerts_})',{
    PropertiesService:{getScriptProperties:()=>store},LockService:{getScriptLock:()=>({
      waitLock:()=>{assert.ok(!locked);locked=true},releaseLock:()=>locked=false})},
    ScriptApp:{getProjectTriggers:()=>created?[{getHandlerFunction:()=>'drainAlerts_'}]:[],newTrigger:()=>trigger},
    Utilities:{getUuid:()=>crypto.randomUUID()},Date:{now:()=>now},gdb_:()=>({}),
    makeCore:()=>({announceSaved_:id=>{
      if(fail) throw Error('temporary');
      assert.equal(worker.dispatchAlert_(job),false);
      sent.push(id);
    }})
  });
  job=worker.queueAlert_('MC-1');
  assert.equal(worker.dispatchAlert_('invalid'),false);
  assert.equal(worker.dispatchAlert_(crypto.randomUUID()),false);
  worker.dispatchAlert_(job);
  assert.equal(worker.dispatchAlert_(job),false);
  job=worker.queueAlert_('MC-2');
  assert.equal(created,1);
  fail=true;worker.drainAlerts_();
  fail=false;worker.drainAlerts_();
  assert.deepEqual(sent,['MC-1']);
  now+=430000;
  worker.drainAlerts_();
  assert.deepEqual(sent,['MC-1','MC-2']);
  assert.equal(values.size,0);
});

test('number allocation reserves ranges only after flush and fresh folders avoid lookup',()=>{
  const code=read('apps-script/Code.gs'),values=new Map([['SHEET','shop']]);
  let config={next:1001},writes=0,fail=false,folders=0,stored=0,flushes=0;
  const counters={};
  const sheet={getLastRow:()=>1,getDataRange:()=>sheet.getRange(),getRange:()=>({getValues:()=>[[JSON.stringify(config)]],setNumberFormat(){},
    setValues:rows=>{writes++;config=JSON.parse(rows[0][0]);}}),appendRow:()=>stored++};
  const create=vm.runInNewContext(code.slice(code.indexOf('function gdb_('),code.indexOf('function testEmail()'))+'\ngdb_',{
    API_CTX_:true,PropertiesService:{getScriptProperties:()=>({getProperty:k=>values.get(k),setProperty:(k,v)=>values.set(k,v)})},
    SpreadsheetApp:{openById:()=>({getSheetByName:()=>sheet}),flush:()=>{flushes++;if(fail)throw Error('flush')}},
    CacheService:{getScriptCache:()=>({getAll:()=>counters,put:(k,v)=>counters[k]=v,remove(){}})},pushDb_:()=>({}),
    Utilities:{getUuid:()=>crypto.randomUUID(),newBlob(){},base64Decode(){}},
    Session:{getEffectiveUser:()=>({getEmail:()=>'owner'})},
    DriveApp:{Access:{PRIVATE:'private'},getFolderById:()=>({createFolder:()=>{folders++;return {
      getSharingAccess:()=>'private',getEditors:()=>[],getViewers:()=>[],createFile:()=>({getId:()=>1})
    }}})},
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}
  });
  const allocate=db=>db.tx(()=>db.nextId());
  assert.throws(()=>create().nextId(),/STATE/);
  fail=true;assert.throws(()=>allocate(create()),/flush/);
  assert.equal(values.has('requestRange1'),false);fail=false;
  const ids=new Set();
  for(let i=0;i<17;i++){
    const db=create(),id=allocate(db);
    ids.add(id);
    for(let j=0;j<2;j++)db.saveFile(id,'x','image/png',file('x').data);
    db.tx(()=>db.put({id,created:1}));
  }
  assert.equal(writes,3);
  assert.equal(flushes,20);
  const db=create();
  db.countRequest('a',1,2);
  assert.throws(()=>db.countRequest('a',1,2),/BUSY/);
  db.countRequest('b',1,2);
  assert.throws(()=>db.countRequest('c',1,2),/BUSY/);
  assert.equal(counters.c,undefined);
  assert.equal(ids.size,17);assert.equal(folders,17);assert.equal(stored,17);
  values.delete('requestRange1');
  assert.ok(!ids.has(allocate(create())));
});

test('save timings count nested work once and contain no customer details',()=>{
  const code=read('apps-script/Code.gs'),ms={sheets:0,drive:0,alerts:0};
  let now=0;
  const run=vm.runInNewContext(code.slice(code.indexOf('function run_('),code.indexOf('function queueAlert_'))+'\nrun_',{
    Date:{now:()=>now},queueAlert_:()=>{now+=6},gdb_:()=>({cfg:()=>{now+=10},saveFile:()=>{now+=20},tx:f=>{now+=5;f()}}),
    makeCore:db=>({createRequest:()=>{db.tx(()=>db.cfg());db.saveFile();db.queueAlert('private')}})
  });
  run('createRequest',[],null,null,ms);
  assert.deepEqual(ms,{sheets:15,drive:20,alerts:6});
});

function privateStage(){
  const {api,db,files}=setup(),temp=new Map(),alerts=[],counts=[];
  const service=db.cfg().services.find(s=>s.id==='aadhaar');
  const schema=JSON.stringify([service.en,service.fee,service.docs.map(d=>[d.en,d.hi||'',!!d.opt,...(d.kind?[d.kind]:[])])]);
  const p={...payload(),optIn:true,schema};
  p.docs[0].data='data:image/png;base64,'+'A'.repeat(1800000);
  db.beginStage=(id,submission,schema)=>{const ticket=crypto.randomUUID();temp.set(ticket,{id,submission,schema,expires:db.now()+1800000});return ticket};
  db.finishStage=(ticket,docs)=>temp.get(ticket).docs=docs;
  db.verifyStage=(ticket,submission)=>temp.get(ticket)?.submission===submission;
  db.readStage=ticket=>temp.get(ticket);
  db.clearStage=ticket=>temp.delete(ticket);
  db.countRequest=(k,m,t,global)=>counts.push(global||'reqnew');
  db.queueAlert=id=>{alerts.push(id);return 'alert'};
  return {p,api,db,temp,alerts,counts,files};
}

test('private staging needs opt-in, valid schema and required documents, and Send adopts the files once',()=>{
  const {p,api,db,temp,alerts,counts,files}=privateStage();
  assert.throws(()=>api.stageDrive({...p,optIn:false}),/CONSENT/);
  assert.throws(()=>api.stageDrive({...p,schema:'changed'}),/SCHEMA/);
  assert.throws(()=>api.stageDrive({...p,docs:p.docs.slice(0,1)}),/DOCS/);
  assert.equal(files().length,0);
  const {ticket}=api.stageDrive(p);
  const request={...p,driveTicket:ticket,docs:[]};
  assert.equal(db.all().length,0);
  assert.equal(files().length,2);
  assert.equal(alerts.length,0);
  const saved=files();
  db.saveFile=()=>{throw Error('unexpected second upload')};
  const result=api.createRequest(request);
  assert.equal(db.get(result.id).consent.background,true);
  assert.deepEqual(Array.from(db.get(result.id).docs,d=>d.id),saved);
  assert.equal(api.createRequest(request).id,result.id);
  assert.equal(temp.size,0);
  assert.deepEqual(counts,['stagenew','reqnew']);
  assert.deepEqual(alerts,[result.id]);
  assert.equal(db.all().length,1);
  assert.equal(files().length,2);
  assert.ok(!JSON.stringify(result).includes(ticket));
});

test('expired, mismatched and altered Drive references cannot create an application',()=>{
  const {p,api,db,temp}=privateStage();
  const {ticket}=api.stageDrive(p);
  const req={...p,driveTicket:ticket,docs:[]};
  for(const change of [{mobile:'9000000002'},{driveTicket:'other'},{submission:'f'.repeat(32)},{docs:[{id:'foreign'}]}])
    assert.throws(()=>api.createRequest({...req,...change}),/PARTS/);
  assert.throws(()=>api.createRequest({...req,consent:false}),/CONSENT/);
  temp.get(ticket).expires=db.now()-1;
  assert.throws(()=>api.createRequest(req),/PARTS/);
  assert.equal(db.all().length,0);
});

test('failed commit retains staged files, updated service requires review and ambiguous flush preserves request',()=>{
  const {p,db,api,temp,files}=privateStage();
  const {ticket}=api.stageDrive(p);
  const req={...p,driveTicket:ticket,docs:[]},cfg=db.cfg(),put=db.put;
  cfg.services.find(x=>x.id===p.svc).fee+=10;db.setCfg(cfg);
  assert.throws(()=>api.createRequest(req),/SCHEMA/);
  cfg.services.find(x=>x.id===p.svc).fee-=10;db.setCfg(cfg);
  db.put=()=>{throw Error('write')};
  assert.throws(()=>api.createRequest(req),/write/);
  assert.equal(temp.size,1);
  db.put=r=>{put(r);throw Error('flush')};
  assert.throws(()=>api.createRequest(req),/flush/);
  assert.equal(files().length,2);
  assert.equal(api.createRequest(req).id,temp.get(ticket).id);
  assert.equal(db.all().length,1);
});

test('expiry only trashes the specific unused folder under lock, never a pending application',()=>{
  const source=read('apps-script/Code.gs'),key='driveTemp1:'+'a'.repeat(64);
  let item,locked=false,record=null,trashed=false;
  const props={getProperty:()=>JSON.stringify(item),deleteProperty:()=>{item=null}};
  const expire=vm.runInNewContext(source.slice(source.indexOf('function expireTemp_'),source.indexOf('/* Phone alerts while'))+'\nexpireTemp_',{
    Date:{now:()=>500},LockService:{getScriptLock:()=>({tryLock:()=>locked=true,releaseLock:()=>locked=false})},
    gdb_:()=>({hasRequest:id=>{assert.ok(locked);assert.equal(id,'MC-1234');if(record==='error')throw Error('sheet');return record}}),
    DriveApp:{getFolderById:id=>{assert.equal(id,'folder');return {getName:()=> 'MC-1234',getFolders:()=>({hasNext:()=>false}),getFiles:()=>({hasNext:()=>false}),isTrashed:()=>false,setTrashed:v=>{assert.ok(locked);trashed=v}}}}
  });
  const marker={expires:100,id:'MC-1234',folder:'folder'};
  item={...marker,expires:501};expire(props,key);assert.ok(item&&!trashed);
  item=marker;record='error';assert.throws(()=>expire(props,key),/sheet/);assert.ok(!locked&&item&&!trashed);
  for(const status of ['new','review','submitted','done']){
    item=marker;record={status};expire(props,key);assert.equal(item,null);assert.ok(!trashed);
  }
  item=marker;record=null;expire(props,key);assert.ok(trashed&&!locked&&!item);
});

test('Drive adapter refuses shared staging, records only server file metadata and clears the marker',()=>{
  const code=read('apps-script/Code.gs'),props=new Map([['SHEET','shop'],['requestRange1',JSON.stringify({sheet:'shop',next:1200,end:1210})]]);
  let access='PUBLIC',viewers=[],workers=0;
  let ids=['file1'],deleted=false,extraFolder=false;
  const folder={getId:()=> 'privateFolder',getSharingAccess:()=>access,getEditors:()=>[],getViewers:()=>viewers,
    getName:()=> 'MC-1200',isTrashed:()=>deleted,getFolders:()=>({hasNext:()=>extraFolder}),
    getFiles:()=>{const list=ids.slice();return {hasNext:()=>list.length>0,next:()=>{const id=list.shift();return {getId:()=>id,isTrashed:()=>false}}}}};
  const db=vm.runInNewContext(code.slice(code.indexOf('function gdb_('),code.indexOf('function testEmail()'))+
    code.slice(code.indexOf('function clearStageMarker_'),code.indexOf('/* Phone alerts while'))+'\ngdb_()',{
    API_CTX_:true,PropertiesService:{getScriptProperties:()=>({getProperty:k=>props.get(k),setProperty:(k,v)=>props.set(k,v),
      setProperties:values=>Object.entries(values).forEach(([k,v])=>{assert.ok(Buffer.byteLength(v)<9000);props.set(k,v)}),
      deleteProperty:k=>props.delete(k)})},
    CacheService:{getScriptCache:()=>({})},pushDb_:()=>({}),Session:{getEffectiveUser:()=>({getEmail:()=> 'shop'})},
    Utilities:{getUuid:()=>crypto.randomUUID()},sha_:s=>s.split('').reverse().join(''),
    DriveApp:{getFolderById:key=>key==='privateFolder'?folder:({createFolder:()=>folder}),Access:{PRIVATE:'PRIVATE'}},ensureWorker_:()=>workers++,
    LockService:{getScriptLock:()=>({waitLock(){},releaseLock(){}})}
  });
  const id=db.tx(()=>db.nextId());
  assert.throws(()=>db.beginStage(id,'bound','schema'),/PRIVATE/);
  access='PRIVATE';viewers=[{getEmail:()=>'stranger'}];
  assert.throws(()=>db.beginStage(id,'bound','schema'),/PRIVATE/);
  viewers=[];
  const t=db.beginStage(id,'bound','schema');
  assert.ok(workers>0 && !JSON.stringify([...props]).includes(t));
  assert.throws(()=>db.readStage('not a ticket'),/PARTS/);
  db.finishStage(t,[{id:'file1'}]);
  assert.equal(db.readStage(t).docs[0].id,'file1');
  assert.equal(db.readStage(t).folder,'privateFolder');
  assert.ok(db.verifyStage(t,'bound'));
  assert.equal(db.verifyStage(t,'wrong'),false);
  ids=[];assert.equal(db.verifyStage(t,'bound'),false);
  ids=['file1','extra'];assert.equal(db.verifyStage(t,'bound'),false);
  ids=['file1'];extraFolder=true;assert.equal(db.verifyStage(t,'bound'),false);
  extraFolder=false;deleted=true;assert.equal(db.verifyStage(t,'bound'),false);
  deleted=false;access='PUBLIC';assert.throws(()=>db.verifyStage(t,'bound'),/PRIVATE/);
  access='PRIVATE';
  db.clearStage(t);
  assert.equal(db.readStage(t),null);
  const large=db.beginStage(id,'bound','schema');
  const docs=Array.from({length:20},(_,i)=>({id:'file'+i,label:'द'.repeat(115)+i,name:'😀'.repeat(58)+'.pdf'}));
  db.finishStage(large,docs);
  assert.equal(JSON.stringify(db.readStage(large).docs),JSON.stringify(docs));
  assert.ok(props.size>4);
  const part=[...props.keys()].find(k=>k.endsWith(':0'));
  props.delete(part);
  assert.throws(()=>db.readStage(large),/PARTS/);
  db.clearStage(large);
  assert.equal(props.size,2);
});

test('mixed temporary folders preserve owner files and subfolders, even during cleanup retries',()=>{
  const source=read('apps-script/Code.gs'),key='driveTemp1:'+'b'.repeat(64),removed=[],trashed=[];
  const item={expires:1,id:'MC-1077',folder:'F',ids:['temp1','temp2'],parts:2};
  const props={getProperty:k=>k===key?JSON.stringify(item):null,deleteProperty:k=>removed.push(k)};
  let locked=false,fail=true;
  const dir={getName:()=>item.id,isTrashed:()=>false,getFolders:()=>({hasNext:()=>true}),setTrashed:()=>assert.fail('unrelated folder'),
    getFiles:()=>{
      const files=['temp1','owner','temp2'].map(id=>({getId:()=>id,isTrashed:()=>trashed.includes(id),setTrashed:()=>{
        if(id==='temp2'&&fail)throw Error('drive');trashed.push(id)
      }}));
      return {hasNext:()=>files.length>0,next:()=>files.shift()};
    }};
  const expire=vm.runInNewContext(source.slice(source.indexOf('function expireTemp_'),source.indexOf('/* Phone alerts while'))+'\nexpireTemp_',{
    Date:{now:()=>500},LockService:{getScriptLock:()=>({tryLock:()=>locked=true,releaseLock:()=>locked=false})},
    gdb_:()=>({hasRequest:()=>false}),DriveApp:{getFolderById:()=>dir}
  });
  assert.throws(()=>expire(props,key),/drive/);
  assert.ok(!locked && !removed.length);
  fail=false;expire(props,key);
  assert.deepEqual(trashed,['temp1','temp2']);
  assert.deepEqual(removed,[key+':0',key+':1',key]);
});

test('failed manifest write rolls back the files without creating an application',()=>{
  const {api,db,p,files,alerts}=privateStage();
  db.finishStage=()=>{throw Error('quota')};
  assert.throws(()=>api.stageDrive(p),/quota/);
  assert.equal(files().length,0);
  assert.equal(db.all().length,0);
  assert.equal(alerts.length,0);
});

test('ticket expiry during the final lock blocks adoption, while an existing request wins the retry',()=>{
  const {api,db,p,temp,files}=privateStage();
  const {ticket}=api.stageDrive(p);
  const req={...p,docs:[],driveTicket:ticket};
  db.verifyStage=()=>{temp.get(ticket).expires=db.now()-1;return true};
  assert.throws(()=>api.createRequest(req),/PARTS/);
  assert.equal(db.all().length,0);
  assert.equal(files().length,2);
  const prior=api.createRequest(p);
  db.verifyStage=()=>false;
  assert.equal(api.createRequest(req).id,prior.id);
  assert.equal(db.all().length,1);
});

test('missing Drive files fall back to retryable blocks on slow connections, never replay an uncertain save',async()=>{
  const files=vm.runInNewContext(read('src/features/files.js').replace('export default ','')+'\nfiles',{navigator:{connection:{effectiveType:'3g'}}});
  for(const reason of ['PARTS','UNCERTAIN','PRIVATE']){
    const p=payload(),calls=[];
    p.docs[0].data='data:image/png;base64,'+'A'.repeat(2100000);
    const input={payload:p,prepared:'prepared',API:true,L:x=>x,$:()=>({removeAttribute(){}}),isOld:()=>false,call:async(fn,...args)=>{
      calls.push(fn);
      if(fn==='uploadPart')return args[3].length;
      if(args[0].driveTicket)throw Error(reason);
      assert.equal(args[0].staged,true);
      return {id:'saved'};
    }};
    if(reason==='PARTS'){
      assert.equal((await files(input)).id,'saved');
      assert.deepEqual(calls,['createRequest','uploadPart','uploadPart','createRequest']);
    }else{
      await assert.rejects(files(input),new RegExp(reason));
      assert.deepEqual(calls,['createRequest']);
    }
  }
});

test('only the owner can reorder services, including hidden services, without overwriting other edits',()=>{
  const {api,db}=setup();
  const token=api.ownerLogin('123456'), original=api.ownerCfg(token).services;
  const previous=original.map(s=>s.id), ids=previous.slice().reverse();
  const change={action:'serviceOrder',previous,ids};
  assert.throws(()=>api.ownerManage('expired',change),/SESSION/);
  for(const bad of [undefined,ids.slice(1),[ids[1],...ids.slice(1)],['missing',...ids.slice(1)],[...ids,'extra']]){
    assert.throws(()=>api.ownerManage(token,{...change,ids:bad}),/ACTION/);
  }
  assert.equal(JSON.stringify(api.ownerCfg(token).services),JSON.stringify(original));
  const updated=api.ownerSaveService(token,{...original[0],active:false,fee:432});
  const result=api.ownerManage(token,change);
  assert.equal(JSON.stringify(result.services),JSON.stringify(updated.slice().reverse()));
  assert.equal(result.services.at(-1).fee,432);
  assert.equal(JSON.stringify(api.getPublic().services),JSON.stringify(result.services.filter(s=>s.active)));
  assert.equal(JSON.stringify(api.ownerManage(token,change).services),JSON.stringify(result.services));
  assert.throws(()=>api.ownerManage(token,{...change,ids:[...ids.slice(1),ids[0]]}),/CHANGED/);
  api.ownerDelService(token,ids[0]);
  assert.throws(()=>api.ownerManage(token,{...change,previous:ids}),/CHANGED/);
  assert.ok(!api.ownerCfg(token).services.some(s=>s.id===ids[0]));
  db.isOwner=()=>false;
  assert.throws(()=>api.ownerManage(token,change),/NOTOWNER/);
});

function advanceFlow(percent = 50) {
  const env = setup(percent), { api } = env, r = api.createRequest(payload()), token = api.ownerLogin('123456');
  const get = () => api.ownerGet(token, r.id), mine = () => api.getRequest(r.id, payload().mobile, r.key);
  return { ...env, id: r.id, token, get, mine, key: r.key,
    act: (a, p = {}) => api.ownerAct(token, r.id, a, { rev: get().rev, ...p }),
    pay: (utr, proof = null) => api.custPaid(r.id, payload().mobile, r.key, utr, proof, get().rev),
    sign: () => api.custSign(r.id, payload().mobile, r.key, { rev: get().rev, name: 'Test', ok: true, img: file('s').data }),
    row: () => api.ownerList(token).find(x => x.id === r.id) };
}
const form = { form: { 'Full name': 'Test' } };

test('advance is confirmed before the preview, then only the balance is due', () => {
  const { api, act, pay, sign, mine, row } = advanceFlow();
  assert.deepEqual([mine().fee, mine().adv.state, mine().adv.need, mine().due], [100, 'due', 50, 100]);
  assert.throws(() => act('preview', form), /ADVANCE/);
  act('draft', { fee: 100, form: { 'Full name': 'Draft' } });      // private work is still possible
  assert.throws(() => sign(), /STATE/);
  assert.throws(() => pay(''), /UTR/);
  assert.equal(pay('111111111111').adv.state, 'claimed');
  assert.throws(() => pay('111111111112'), /STATE/);
  assert.throws(() => act('preview', form), /ADVANCE/);
  assert.equal(row().received, 0);
  act('advOk');
  assert.throws(() => act('advOk'), /STATE/);
  assert.deepEqual([row().adv, row().received, row().paid, mine().due], ['ok', 50, false, 50]);
  act('preview', { ...form, fee: 130 });
  assert.equal(sign().status, 'signed');
  assert.equal(mine().due, 80);
  assert.throws(() => act('submitted'), /STATE/);
  assert.throws(() => pay('111111111111'), /UTRUSED/);
  assert.equal(pay('222222222222').pay.ok, false);
  assert.equal(row().received, 50);
  const done = act('confirmPay');
  assert.equal(done.pay.ok, true);
  assert.deepEqual(Array.from(done.payments, e => e.amount), [50, 80]);
  assert.deepEqual([row().received, row().paid], [130, true]);
  assert.equal(act('submitted').status, 'submitted');
  assert.equal(api.getPublic().shop.adv, 50);
});

test('rejected advance removes its screenshot and can be paid again, or taken in cash', () => {
  const { act, pay, files, mine, get } = advanceFlow();
  pay('', { ...file('x'), name: 'p.png' });
  assert.equal(files().length, 3);
  assert.ok(get().adv.proof.id);
  assert.equal(mine().adv.proof.id, undefined);
  act('advBad', { msg: 'Not found' });
  assert.equal(files().length, 2);
  assert.equal(mine().adv.bad.why, 'Not found');
  assert.equal(mine().adv.state, 'due');
  assert.equal(act('advCash').adv.state, 'ok');
  assert.equal(mine().adv.bad, null);
});

test('full advance, overpaid advance and reopening settle correctly', () => {
  for (const [fee, delta] of [[100, 0], [80, -20], [140, 40]]) {
    const { act, sign, mine, row, pay } = advanceFlow(100);
    act('advCash'); act('preview', { ...form, fee });
    const r = sign();
    if (delta > 0) {
      assert.equal(r.status, 'signed'); assert.equal(r.due, 40);
      pay('333333333333'); act('confirmPay');
    } else {
      assert.equal(r.status, 'paid');
      assert.equal(r.pay.ok, !delta);
      if (delta) { assert.equal(r.pay.adjustment, true); act('adjust', { delta }); }
    }
    assert.deepEqual([row().received, row().paid, mine().pay.ok], [fee, true, true]);
    assert.ok(mine().progress.paid);
    assert.ok(Array.from(row().payments).every(e => e.amount));
  }
  // fee raised after an approval that needed no balance: the customer is asked for the difference
  const f = advanceFlow(100);
  f.act('advCash'); f.act('preview', form); f.sign();
  f.act('reopen', { why: 'More work' }); f.act('preview', { ...form, fee: 160 });
  assert.equal(f.sign().status, 'signed');
  assert.equal(f.mine().due, 60);
  f.act('cash');
  assert.equal(f.row().received, 160);
  assert.equal(f.act('submitted').status, 'submitted');
});

test('owner can change or remove one advance, requests without one keep the old flow', () => {
  const { act, sign, mine, pay } = advanceFlow();
  assert.throws(() => act('advSet', { amount: 101 }), /ADVFEE/);
  act('draft', { fee: 500 });
  assert.equal(act('advSet', { amount: '300' }).adv.need, 300);
  assert.equal(act('advSet', { amount: 0 }).adv, undefined);
  act('preview', { ...form, fee: 500 }); sign();
  assert.equal(mine().paymentUpi, '');
  assert.equal(pay('444444444444').pay.received, 0);
  assert.equal(act('confirmPay').pay.received, 500);
  const old = advanceFlow(0);
  assert.equal(old.mine().adv, undefined);
  assert.throws(() => old.pay('444444444444'), /STATE/);
  assert.equal(old.act('advSet', { amount: 40 }).adv.state, 'due');
});

test('service advance overrides the shop percentage, is conflict checked and rounds up to a rupee', () => {
  const { api, db } = setup(50), token = api.ownerLogin('123456');
  const get = () => JSON.parse(JSON.stringify(api.ownerCfg(token).services.find(s => s.id === 'aadhaar')));
  const save = o => { const s = get(); return api.ownerSaveService(token, { ...s, ...o, previous: s }); };
  const need = n => api.createRequest({ ...payload(), submission: String(n).repeat(32), mobile: '900000000' + n }).request.adv?.need;
  save({ fee: 75 }); assert.equal(need(1), 38);
  const before = get();
  save({ adv: 20 }); assert.equal(need(2), 20);
  assert.throws(() => api.ownerSaveService(token, { ...before, adv: 30, previous: before }), /SVCCHANGED/);
  save({ adv: 0 }); assert.equal(need(3), undefined);
  assert.throws(() => save({ adv: 76 }), /ADVFEE/);
  save({ adv: '' }); assert.equal(get().adv, undefined);
  const shop = db.cfg().shop;
  assert.throws(() => api.ownerSaveShop(token, { ...shop, adv: 101 }), /ADVPCT/);
  api.ownerSaveShop(token, { ...shop, adv: 0 }); assert.equal(need(4), undefined);
  api.ownerSaveShop(token, { name: 'Old page' }); assert.equal(api.getPublic().shop.adv, 0);
});

test('paying the advance keeps correction uploads valid and the proof is removed after 30 days', () => {
  const { db, api, act, pay, sign, id, key, get, files } = advanceFlow();
  const first = act('fix', { msg: 'Blurred' }).contentRev;
  assert.equal(pay('', file('proof')).contentRev, first);
  assert.equal(act('advOk').contentRev, first);
  api.custResend(id, payload().mobile, key, [file('Aadhaar card')], get().rev);
  act('preview', form); sign(); act('cash'); act('submitted'); act('done');
  const saved = db.get(id); saved.doneAt -= 31 * 864e5; db.put(saved);
  api.purgeOld();
  assert.deepEqual(files(), []);
  assert.equal(db.get(id).adv.pay.proof.id, '');
  assert.equal(get().received, 100);
});

function printShop(percent = 50) {
  const env = setup(percent), { api } = env, token = api.ownerLogin('123456');
  const print = { bw: '5', colour: 10, photo: '' };
  api.ownerSaveService(token, { en: 'Print', hi: '', fee: '', active: true, cat: 'other', docs: [], fields: [], print });
  const svc = JSON.parse(JSON.stringify(api.getPublic().services.find(s => s.print)));
  const order = (items, extra = {}) => api.createRequest({ ...payload(), svc: svc.id, docs: items.map(x => file(x.label)), print: items, ...extra });
  return { ...env, token, svc, order };
}
const item = (n, o = {}) => ({ label: 'File ' + n, type: 'bw', pages: 1, copies: 1, ...o });

test('print prices are set by the owner, checked and change the version customers must confirm', () => {
  const { api, token, svc, order } = printShop();
  assert.deepEqual([svc.fee, svc.print], [5, { bw: 5, colour: 10, photo: 0 }]);
  const clientSchema = vm.runInNewContext('(' + app.match(/const serviceSchema = (.*);/)[1] + ')')(svc);
  assert.throws(() => order([item(1)], { schema: 'old' }), /SCHEMA/);
  assert.equal(order([item(1)], { schema: clientSchema }).request.fee, 5);
  const save = print => api.ownerSaveService(token, { ...svc, print, previous: svc });
  assert.throws(() => save({ bw: '', colour: 0, photo: '' }), /RATES/);
  assert.throws(() => save({ bw: -1 }), /FEE/);
  save({ bw: 6, colour: 10, photo: 0 });
  assert.throws(() => order([item(1)], { schema: clientSchema, submission: 'c'.repeat(32) }), /SCHEMA/);
  assert.throws(() => save({ bw: 7, colour: 10, photo: 0 }), /SVCCHANGED/);
});

test('print orders are priced on the server and reject wrong files, counts and types', () => {
  const { order, db } = printShop();
  for (const items of [[], [item(0)], [item(21)], [item(1), item(1)], [item(1, { pages: 0 })], [item(1, { copies: 1.5 })], [item(1, { pages: '2' })], [item(1, { copies: 101 })], [item(1, { type: 'photo' })], [item(1, { type: 'fee' })]])
    assert.throws(() => order(items), /DOCS|PRINT/);
  assert.throws(() => order([item(1), item(2)], { print: [item(1)] }), /PRINT/);
  assert.throws(() => order([item(1)], { print: undefined }), /PRINT/);
  assert.throws(() => order(Array.from({ length: 21 }, (_, i) => item(i + 1))), /DOCS|PRINT/);
  assert.equal(db.all().length, 0);
  const r = order([item(1, { pages: 3, copies: 2, rate: 0.01 }), item(2, { type: 'colour' })]).request;
  assert.deepEqual([r.fee, r.adv.need, r.print.length], [40, 20, 2]);
});

test('print order goes from advance to ready, balance and collected without a form or signature', () => {
  const { api, token, order } = printShop();
  const r = order([item(1, { pages: 10 }), item(2)]), get = () => api.ownerGet(token, r.id);
  const act = (a, p = {}) => api.ownerAct(token, r.id, a, { rev: get().rev, ...p });
  const pay = utr => api.custPaid(r.id, payload().mobile, r.key, utr, null, get().rev);
  assert.throws(() => act('ready'), /ADVANCE/);
  pay('111111111111'); act('advOk');
  for (const a of ['preview', 'submitted', 'done']) assert.throws(() => act(a, form), /STATE/);
  act('fix', { msg: 'Too dark' });
  api.custResend(r.id, payload().mobile, r.key, [file('File 2')], get().rev);
  const ready = act('ready', { fee: 70, msg: 'Counter 2' });
  assert.deepEqual([ready.status, ready.due, ready.msg, ready.sign], ['signed', 42, 'Counter 2', null]);
  assert.ok(ready.progress.ready); assert.equal(ready.progress.signed, undefined);
  assert.throws(() => act('done'), /STATE/);
  act('reopen', { why: 'One more copy' });
  assert.equal(get().voided.length, 0);
  assert.equal(act('ready', { fee: 80 }).due, 52);
  pay('222222222222');
  assert.throws(() => act('done'), /PAY/);
  act('confirmPay');
  assert.equal(act('done').status, 'done');
  assert.equal(api.ownerList(token)[0].received, 80);
});

test('print order paid in full in advance or without an advance settles at the shop', () => {
  for (const [percent, status] of [[100, 'paid'], [0, 'signed']]) {
    const { api, token, order } = printShop(percent), r = order([item(1)]);
    const act = a => api.ownerAct(token, r.id, a, { rev: api.ownerGet(token, r.id).rev });
    if (percent) act('advCash');
    assert.equal(act('ready').status, status);
    if (!percent) act('cash');
    assert.equal(act('done').received, 5);
  }
});

test('advance paid inside the form is saved with the request and waits for the owner', () => {
  const { api, db, files } = setup(50), mails = [];
  db.notify = (...a) => mails.push(a);
  const paid = (extra, more) => ({ ...payload(), payment: { utr: '', amount: 50, ...extra }, ...more });
  assert.throws(() => api.createRequest(paid({})), /UTR/);
  assert.throws(() => api.createRequest(paid({ utr: '12' })), /UTR/);
  assert.throws(() => api.createRequest(paid({ proof: { name: 'x', data: 'data:text/html;base64,AAAA' } })), /FILE/);
  assert.deepEqual([db.all().length, files().length], [0, 0]);
  const sent = paid({ utr: '111111111111', proof: { name: 'pay.png', data: file('x').data } });
  const a = api.createRequest(sent);
  assert.deepEqual([a.request.adv.state, a.request.adv.need, a.request.adv.amount, a.request.adv.proof.name], ['claimed', 50, 50, 'pay.png']);
  assert.equal(files().length, 3);
  assert.equal(a.request.docs.length, 2);
  assert.match(mails[0][1], /Advance to check: Rs 50 · UTR 111111111111/);
  assert.equal(mails[0][2], db.get(a.id).adv.pay.proof.id);
  assert.equal(api.createRequest(sent).id, a.id);           // sending again returns the same request
  assert.deepEqual([db.all().length, files().length], [1, 3]);
  const token = api.ownerLogin('123456'), rev = () => ({ rev: api.ownerGet(token, a.id).rev });
  assert.throws(() => api.ownerAct(token, a.id, 'preview', { ...rev(), ...form }), /ADVANCE/);
  api.ownerAct(token, a.id, 'advOk', rev());
  assert.equal(api.ownerGet(token, a.id).received, 50);
});

test('advance in the form keeps the amount asked, is ignored when off and leaves no files after a failure', () => {
  const proof = { name: 'pay.png', data: file('x').data };
  const f = setup(80);
  const changed = f.api.createRequest({ ...payload(), payment: { utr: '111111111111', amount: 50 } }).request.adv;
  assert.deepEqual([changed.need, changed.amount], [80, 50]);
  const wrong = f.api.createRequest({ ...payload(), submission: 'b'.repeat(32), payment: { utr: '111111111112', amount: -5 } }).request.adv;
  assert.equal(wrong.amount, 80);
  assert.equal(setup(0).api.createRequest({ ...payload(), payment: { utr: '111111111111', proof } }).request.adv, undefined);
  const g = setup(50);
  g.db.put = () => { throw Error('SHEET'); };
  assert.throws(() => g.api.createRequest({ ...payload(), payment: { utr: '', proof } }), /SHEET/);
  assert.equal(g.files().length, 0);
});

test('advance in the form works with documents uploaded in the background', () => {
  const { p, api, db, files } = privateStage();
  const c = db.cfg(); c.shop.adv = 50; db.setCfg(c);
  const { ticket } = api.stageDrive(p), request = { ...p, driveTicket: ticket, docs: [], payment: { utr: '', amount: 50, proof: { name: 'pay.png', data: file('x').data } } };
  const put = db.put;
  db.put = () => { throw Error('SHEET'); };
  assert.throws(() => api.createRequest(request), /SHEET/);
  assert.equal(files().length, 2);                          // uploaded documents stay for the retry
  db.put = put;
  const r = api.createRequest(request);
  assert.deepEqual([r.request.adv.state, db.get(r.id).docs.length, files().length], ['claimed', 2, 3]);
});
