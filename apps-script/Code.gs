/* eMitra portal: Google Apps Script backend.
   Documents go to a private Google Drive folder, requests to a Google Sheet, both in the shop's own Google account.
   Business logic is in Core.gs. */

/* Owner security (no PIN is ever written in this code):
   - Owner tools work only when the visitor is signed in to the SAME Google account that owns this script
     (use the separate "owner link" deployment with access "Only myself").
   - The owner also needs a PIN. It is set the first time on the owner page and stored only as a salted hash
     in Script Properties. It is never sent to the browser and never stored in the Sheet.
   - 5 wrong PINs lock owner login for 15 minutes. */

// Run this once from the editor (select "setup" and press Run).
function setup() {
  const props = PropertiesService.getScriptProperties();
  if (props.getProperty('SHEET')) return 'Already set up.';
  const root = DriveApp.createFolder('eMitra portal data (private)');
  const ss = SpreadsheetApp.create('eMitra portal requests');
  DriveApp.getFileById(ss.getId()).moveTo(root);
  const rq = ss.getSheets()[0];
  rq.setName('Requests');
  rq.appendRow(['ID', 'Created', 'Status', 'Name', 'Mobile', 'Service', 'Data (do not edit)']);
  rq.setFrozenRows(1);
  const cf = ss.insertSheet('Config');
  cf.getRange('A1').setValue(JSON.stringify({
    next: 1001,
    shop: { name: 'Mohit Cyber Cafe', sub: 'eMitra Kendra', addr: '', phone: '', upi: '' },
    services: seedServices(), updates: []
  }));
  props.setProperties({ SHEET: ss.getId(), ROOT: root.getId() });
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('purgeOld').timeBased().everyDays(1).atHour(3).create();
  return 'Done. Now create the two web app deployments (see SETUP.md).';
}

function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Mohit Cyber Cafe · eMitra Kendra')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1')
    .setXFrameOptionsMode(HtmlService.XFrameOptionsMode.ALLOWALL);
}

/* Storage adapter: Google Sheet + Drive */
function gdb_() {
  const props = PropertiesService.getScriptProperties();
  const sheetId = props.getProperty('SHEET');
  if (!sheetId) throw new Error('SETUP');
  const ss = SpreadsheetApp.openById(sheetId);
  const rq = ss.getSheetByName('Requests'), cf = ss.getSheetByName('Config');
  const root = DriveApp.getFolderById(props.getProperty('ROOT'));
  const cache = CacheService.getScriptCache();
  const rowOf = id => { const f = rq.getRange('A:A').createTextFinder(id).matchEntireCell(true).findNext(); return f ? f.getRow() : 0; };
  const folder = name => { const it = root.getFoldersByName(name); return it.hasNext() ? it.next() : root.createFolder(name); };
  return {
    cfg: () => JSON.parse(cf.getRange('A1').getValue()),
    setCfg: c => cf.getRange('A1').setValue(JSON.stringify(c)),
    get: id => { const i = rowOf(id); return i > 1 ? JSON.parse(rq.getRange(i, 7).getValue()) : null; },
    all: () => { const n = rq.getLastRow(); return n < 2 ? [] : rq.getRange(2, 7, n - 1, 1).getValues().filter(v => v[0]).map(v => JSON.parse(v[0])); },
    put: r => {
      const vals = [r.id, new Date(r.created), r.status, r.name, r.mobile, r.svc, JSON.stringify(r)];
      const i = rowOf(r.id);
      if (i > 1) rq.getRange(i, 1, 1, 7).setValues([vals]); else rq.appendRow(vals);
    },
    del: id => { const i = rowOf(id); if (i > 1) rq.deleteRow(i); },
    nextId: () => { const c = JSON.parse(cf.getRange('A1').getValue()); const n = c.next++; cf.getRange('A1').setValue(JSON.stringify(c)); return 'MC-' + n; },
    saveFile: (f, name, type, data) => folder(f).createFile(Utilities.newBlob(Utilities.base64Decode(data.split(',')[1]), type, name)).getId(),
    readFile: id => {
      try { const b = DriveApp.getFileById(id).getBlob(); return { type: b.getContentType(), data: 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes()) }; }
      catch (e) { return { type: '', data: '' }; }
    },
    fileUrl: id => id ? 'https://drive.google.com/file/d/' + id + '/view' : '',
    trash: name => { const it = root.getFoldersByName(name); while (it.hasNext()) it.next().setTrashed(true); },
    hash: s => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join(''),
    now: () => Date.now(),
    // 5 wrong owner PINs lock owner login for 15 minutes
    locked: () => Number(cache.get('pinFails') || 0) >= 5,
    fail: () => cache.put('pinFails', String(Number(cache.get('pinFails') || 0) + 1), 900),
    isOwner: () => { const a = Session.getActiveUser().getEmail(); return !!a && a === Session.getEffectiveUser().getEmail(); },
    hasPin: () => !!props.getProperty('PIN_HASH'),
    checkPin: p => { const salt = props.getProperty('PIN_SALT'), h = props.getProperty('PIN_HASH'); return !!h && sha_(salt + ':' + p) === h; },
    setPin: p => { const salt = Utilities.getUuid(); props.setProperties({ PIN_SALT: salt, PIN_HASH: sha_(salt + ':' + p) }); cache.remove('pinFails'); },
    // Login sessions: random token, tied to the signed-in Google account, ends after 15 minutes without use
    newToken: () => { const t = Utilities.getUuid(); cache.put('tok:' + t, Session.getActiveUser().getEmail(), 900); return t; },
    useToken: t => { if (!t) return false; const v = cache.get('tok:' + t); if (!v || v !== Session.getActiveUser().getEmail()) return false; cache.put('tok:' + t, v, 900); return true; },
    dropToken: t => { if (t) cache.remove('tok:' + t); },
    // Owner activity log: sheet "Owner log" in the same private spreadsheet
    audit: what => { const sh = ss.getSheetByName('Owner log') || ss.insertSheet('Owner log'); if (sh.getLastRow() === 0) sh.appendRow(['Time', 'Google account', 'What']); sh.appendRow([new Date(), Session.getActiveUser().getEmail() || '(not signed in)', what]); },
    auditList: () => { const sh = ss.getSheetByName('Owner log'); if (!sh || sh.getLastRow() < 2) return []; const n = Math.min(50, sh.getLastRow() - 1); return sh.getRange(sh.getLastRow() - n + 1, 1, n, 3).getValues().reverse().map(v => ({ t: new Date(v[0]).getTime(), who: String(v[1]), what: String(v[2]) })); }
  };
}

function sha_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join(''); }

function run_(fn, args) {
  const lock = LockService.getScriptLock();
  lock.waitLock(25000);
  try { return makeCore(gdb_())[fn].apply(null, args); }
  finally { lock.releaseLock(); }
}

/* Functions the website calls (google.script.run) */
function getPublic() { return run_('getPublic', []); }
function createRequest(p) { return run_('createRequest', [p]); }
function getRequest(id, m) { return run_('getRequest', [id, m]); }
function getFile(id, m, w) { return run_('getFile', [id, m, w]); }
function custResend(id, m, d) { return run_('custResend', [id, m, d]); }
function custIssue(id, m, t) { return run_('custIssue', [id, m, t]); }
function custSign(id, m, p) { return run_('custSign', [id, m, p]); }
function custPaid(id, m, u) { return run_('custPaid', [id, m, u]); }
function ownerStatus() { return run_('ownerStatus', []); }
function ownerSetPin(pin) { return run_('ownerSetPin', [pin]); }
function ownerLogin(pin) { return run_('ownerLogin', [pin]); }
function ownerLogout(t) { return run_('ownerLogout', [t]); }
function ownerLog(t) { return run_('ownerLog', [t]); }
function ownerList(pin) { return run_('ownerList', [pin]); }
function ownerCfg(pin) { return run_('ownerCfg', [pin]); }
function ownerGet(pin, id) { return run_('ownerGet', [pin, id]); }
function ownerFile(pin, id, f) { return run_('ownerFile', [pin, id, f]); }
function ownerAct(pin, id, a, p) { return run_('ownerAct', [pin, id, a, p]); }
function ownerSaveService(pin, s) { return run_('ownerSaveService', [pin, s]); }
function ownerDelService(pin, s) { return run_('ownerDelService', [pin, s]); }
function ownerAddUpdate(pin, u) { return run_('ownerAddUpdate', [pin, u]); }
function ownerSaveUpdate(pin, u) { return run_('ownerSaveUpdate', [pin, u]); }
function ownerDelUpdate(pin, u) { return run_('ownerDelUpdate', [pin, u]); }
function ownerSaveShop(pin, s) { return run_('ownerSaveShop', [pin, s]); }
function purgeOld() { return run_('purgeOld', []); }
