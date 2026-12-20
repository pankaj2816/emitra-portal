/* eMitra portal: Google Apps Script backend.
   Documents go to a private Google Drive folder, requests and chats to a Google Sheet, all in the shop's own Google account.
   Business logic is in Core.gs. */

/* Owner security (no PIN is ever written in this code):
   - Owner tools work only when the visitor is signed in to the SAME Google account that owns this script
     (use the separate "owner link" deployment with access "Only myself").
   - The owner also needs a PIN. It is set the first time on the owner page and stored only as a salted hash
     in Script Properties. It is never sent to the browser and never stored in the Sheet.
   - 5 wrong PINs lock owner login for 15 minutes. Changing the PIN needs the current PIN and logs out every other session. */

// Website owner login (sugamseva.com/#owner): "Sign in with Google" must be exactly this shop Gmail, then the PIN.
// googleClientId comes from the shop's Google Cloud project (Clients > Web application). It is public, not a secret.
// While it is empty, owner login on the website stays off and only the private Google owner link works.
const CLIENT = { googleAccount: 'contactsugamseva@gmail.com', googleClientId: '432565090389-r7uur4loc0f2nlko05bjaibm0kncmft7.apps.googleusercontent.com', shop: { name: 'Sugam Seva' }, idPrefix: 'MC' };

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
  cf.getRange('A1').setNumberFormat('@');
  cf.getRange('A1').setValue(JSON.stringify({
    next: 1001,
    shop: { name: 'Sugam Seva', sub: 'eMitra Kendra', addr: '', phone: '', upi: '' },
    services: seedServices(), updates: []
  }));
  props.setProperties({ SHEET: ss.getId(), ROOT: root.getId(), SETUP_CODE: code_() });
  ScriptApp.getProjectTriggers().forEach(t => ScriptApp.deleteTrigger(t));
  ScriptApp.newTrigger('purgeOld').timeBased().everyDays(1).atHour(3).create();
  const msg = 'Done. Owner setup code: ' + props.getProperty('SETUP_CODE') + ' (give it to the shop owner for the first PIN). Now create the two web app deployments (see SETUP.md).';
  Logger.log(msg);
  return msg;
}

// Run from the editor when the owner forgot the PIN (or to get a new setup code): removes the PIN,
// logs out every session and shows a new one-time setup code in the Execution log.
function resetOwnerPin() {
  const props = PropertiesService.getScriptProperties();
  ['PIN_HASH', 'PIN_SALT'].forEach(k => props.deleteProperty(k));
  props.setProperties({ SESS: Utilities.getUuid(), SETUP_CODE: code_() });
  const msg = 'PIN removed. New owner setup code: ' + props.getProperty('SETUP_CODE') + '  Open your website address ending in /#owner, enter this code and choose a new PIN.';
  Logger.log(msg);
  return msg;
}

// Run once from the editor after filling CLIENT.googleClientId at the top (it asks Google for one extra permission:
// "connect to an external service", used only to check Google sign-in with oauth2.googleapis.com).
function checkGoogleSignIn() {
  const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=test', { muteHttpExceptions: true });
  const msg = 'Google sign-in check reachable (' + r.getResponseCode() + '). Client ID: ' + (CLIENT.googleClientId || 'NOT SET (website owner login is off)') + '. Owner Google account: ' + (CLIENT.googleAccount || 'NOT SET');
  Logger.log(msg);
  return msg;
}

// 10-character one-time code, letters and numbers that are easy to read (no 0/O, 1/I/L)
function code_() {
  const A = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';
  const b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid());
  let c = ''; for (let i = 0; i < 10; i++) c += A[((b[i] % 256) + 256) % 256 % A.length];
  return c;
}

// fixed-window counters in the script cache: "count|start time"
function cnt_(cache, k) { return Number(String(cache.get(k) || '0').split('|')[0]) || 0; }
function win_(cache, k, secs) {
  const now = Date.now(), v = String(cache.get(k) || '').split('|'), n = Number(v[0]) || 0, t0 = Number(v[1]) || now;
  cache.put(k, (n + 1) + '|' + t0, Math.max(1, Math.round(secs - (now - t0) / 1000)));
}

// The page cannot be shown inside another website (protects against click-jacking).
function doGet() {
  return HtmlService.createHtmlOutputFromFile('Index')
    .setTitle('Sugam Seva · eMitra Kendra')
    .addMetaTag('viewport', 'width=device-width, initial-scale=1');
}

// sugamseva.com calls the customer link as a web API (no Google sign-in involved, so no
// multi-account problems and no Google bar).
// Owner tools also work here (the shop's website, address ending in /#owner), so the owner does not depend on
// which Google accounts the browser is signed in to. On the website the owner needs BOTH:
//   1. "Sign in with Google" as exactly CLIENT.googleAccount (Google's account chooser, checked here with Google), and
//   2. the PIN, with stricter limits:
//   - the first PIN needs the one-time setup code (from setup or resetOwnerPin in the editor)
//   - PIN 8 to 32 characters; 5 wrong tries lock website login for 15 minutes, 10 in 6 hours lock it for 6 hours
//     (and email the shop); the private Google owner link has its own separate limit, so it still works during a lock
//   - every owner action needs a login token that ends after 15 minutes without use
const API_FNS_ = ['getPublic', 'createRequest', 'getRequest', 'getFile', 'custResend', 'custIssue', 'custSign', 'custPaid',
  'chatStart', 'chatGet', 'chatSend', 'visitSlots', 'visitBook', 'visitGet', 'visitCancel',
  'ownerStatus', 'ownerSetPin', 'ownerLogin', 'ownerBoot', 'ownerPoll', 'ownerFiles', 'ownerLogout', 'ownerPing', 'ownerLog', 'ownerList', 'ownerCfg', 'ownerGet', 'ownerFile',
  'ownerAct', 'ownerSaveService', 'ownerDelService', 'ownerAddUpdate', 'ownerSaveUpdate', 'ownerDelUpdate', 'ownerSaveShop',
  'ownerChats', 'ownerChat', 'ownerChatSend', 'ownerSaveQuick', 'ownerTestEmail', 'ownerVisits', 'ownerVisitAct',
  'ownerSaveDate', 'ownerDelDate', 'ownerChatDel'];
let API_CTX_ = false;   // true while answering a call from the shop's website
let API_G_ = '';       // Google sign-in ID token sent by the website with owner calls
let API_GU_ = null;    // its verified email (only CLIENT.googleAccount is accepted)
// Website owner login step 1: "Sign in with Google". The token is checked with Google and must be for this site's
// sign-in client ID and for exactly the shop's Google account. Step 2 is the PIN (below).
function gUser_() {
  if (API_GU_ !== null) return API_GU_;
  API_GU_ = '';
  const cid = String(CLIENT.googleClientId || ''), want = String(CLIENT.googleAccount || '').toLowerCase();
  if (!cid || !want || !API_G_ || API_G_.length > 4096) return '';
  const cache = CacheService.getScriptCache(), key = 'gid:' + sha_(API_G_);
  const hit = cache.get(key);
  if (hit) return (API_GU_ = hit);
  let t;
  try {
    const r = UrlFetchApp.fetch('https://oauth2.googleapis.com/tokeninfo?id_token=' + encodeURIComponent(API_G_), { muteHttpExceptions: true });
    if (r.getResponseCode() !== 200) return '';
    t = JSON.parse(r.getContentText());
  } catch (e) { return ''; }
  const left = Number(t.exp) - Date.now() / 1000;
  if (t.aud !== cid || !/^(https:\/\/)?accounts\.google\.com$/.test(t.iss) || String(t.email_verified) !== 'true' || !(left > 30)) return '';
  if (String(t.email || '').toLowerCase() !== want) throw new Error('GWRONG');
  API_GU_ = want;
  cache.put(key, want, Math.min(Math.floor(left), 21600));
  return want;
}
function doPost(e) {
  let out;
  try {
    const q = JSON.parse(e.postData.contents);
    if (API_FNS_.indexOf(q.fn) < 0) throw new Error('ACTION');
    API_CTX_ = true;
    API_G_ = typeof q.g === 'string' ? q.g : '';
    out = { v: run_(q.fn, Array.isArray(q.a) ? q.a : []) };
  } catch (err) {
    // only our own short error codes go back to the browser, never internal error text
    const m = String(err && err.message || err);
    out = { e: /^[A-Z]{2,12}$/.test(m) ? m : 'ERROR' };
  }
  return ContentService.createTextOutput(JSON.stringify(out === undefined ? null : out)).setMimeType(ContentService.MimeType.JSON);
}

/* Storage adapter: Google Sheet + Drive */
function gdb_() {
  const props = PropertiesService.getScriptProperties();
  const sheetId = props.getProperty('SHEET');
  if (!sheetId) throw new Error('SETUP');
  // Speed: the spreadsheet and the Drive folder are opened only when a call really needs them
  // (opening each costs Google about half a second). Most website calls need neither.
  let ss_, rq_, cf_, root_;
  const SS = () => ss_ || (ss_ = SpreadsheetApp.openById(sheetId));
  const RQ = () => rq_ || (rq_ = SS().getSheetByName('Requests'));
  const CF = () => cf_ || (cf_ = SS().getSheetByName('Config'));
  const ROOT = () => root_ || (root_ = DriveApp.getFolderById(props.getProperty('ROOT')));
  const cache = CacheService.getScriptCache();
  let inTx = false;   // inside the write lock the config is always read from the sheet, never from the cache
  const rowOf = id => { const f = RQ().getRange('A:A').createTextFinder(id).matchEntireCell(true).findNext(); return f ? f.getRow() : 0; };
  const folder = name => { const it = ROOT().getFoldersByName(name); return it.hasNext() ? it.next() : ROOT().createFolder(name); };
  // Text that starts with = + - @ would be run as a formula by Sheets; a leading ' keeps it plain text.
  const safe = v => typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  // Config is JSON split over cells A1, A2, ... (one cell holds at most 50,000 characters)
  const CHUNK = 45000;
  // Speed: a copy of the config (services, fees, notices, shop details) is kept in the script cache, so the website's
  // most common call (getPublic) does not open the spreadsheet at all. Every save updates the copy at once.
  const cfgCache = j => { try { cache.put('cfg', j, 21600); } catch (e) { try { cache.remove('cfg'); } catch (e2) {} } };
  const cfgRead = () => {
    if (!inTx) { const hit = cache.get('cfg'); if (hit) try { return JSON.parse(hit); } catch (e) {} }
    const n = Math.max(1, CF().getLastRow()); const j = CF().getRange(1, 1, n, 1).getValues().map(v => String(v[0] || '')).join('');
    const c = JSON.parse(j); cfgCache(j); return c;
  };
  const cfgWrite = c => {
    const j = JSON.stringify(c), parts = [];
    for (let i = 0; i < j.length; i += CHUNK) parts.push([j.slice(i, i + CHUNK)]);
    const old = CF().getLastRow();
    const rg = CF().getRange(1, 1, parts.length, 1); rg.setNumberFormat('@'); rg.setValues(parts);
    if (old > parts.length) CF().getRange(parts.length + 1, 1, old - parts.length, 1).clearContent();
    cfgCache(j);
  };
  const chatRow = (sh, id) => { const f = sh.getRange('A:A').createTextFinder(String(id)).matchEntireCell(true).findNext(); return f ? f.getRow() : 0; };
  const sess = () => props.getProperty('SESS') || '0';   // changes when the PIN changes, so old sessions stop working
  return {
    cfg: cfgRead,
    setCfg: cfgWrite,
    // short lock only around reading and writing the sheet; uploads to Drive happen outside it
    tx: fn => { const lock = LockService.getScriptLock(); lock.waitLock(20000); inTx = true; try { const out = fn(); SpreadsheetApp.flush(); return out; } finally { inTx = false; lock.releaseLock(); } },
    rand: () => Utilities.getUuid(),
    // counters in a fixed one-hour window: "count|start time". Bumping never makes the window longer.
    tries: k => Number(String(cache.get(k) || '0').split('|')[0]) || 0,
    bump: k => {
      const now = Date.now(), v = String(cache.get(k) || '').split('|'), n = Number(v[0]) || 0, t0 = Number(v[1]) || now;
      const left = Math.max(1, Math.round(3600 - (now - t0) / 1000));
      cache.put(k, (n + 1) + '|' + t0, left);
    },
    dropFile: id => { try { DriveApp.getFileById(id).setTrashed(true); } catch (e) {} },
    get: id => { const i = rowOf(id); return i > 1 ? JSON.parse(RQ().getRange(i, 7).getValue()) : null; },
    all: () => { const n = RQ().getLastRow(); return n < 2 ? [] : RQ().getRange(2, 7, n - 1, 1).getValues().filter(v => v[0]).map(v => JSON.parse(v[0])); },
    put: r => {
      const vals = [safe(r.id), new Date(r.created), safe(r.status), safe(r.name), safe(r.mobile), safe(r.svc), JSON.stringify(r)];
      const i = rowOf(r.id);
      if (i > 1) RQ().getRange(i, 1, 1, 7).setValues([vals]); else RQ().appendRow(vals);
    },
    del: id => { const i = rowOf(id); if (i > 1) RQ().deleteRow(i); },
    nextId: () => { const c = cfgRead(); const n = c.next++; cfgWrite(c); return 'MC-' + n; },
    saveFile: (f, name, type, data) => folder(f).createFile(Utilities.newBlob(Utilities.base64Decode(data.split(',')[1]), type, name)).getId(),
    readFile: id => {
      try { const b = DriveApp.getFileById(id).getBlob(); return { type: b.getContentType(), data: 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes()) }; }
      catch (e) { return { type: '', data: '' }; }
    },
    // small files that never change (the customer's signature): kept in the script cache for an hour
    readSmall: id => {
      const k = 'sf:' + id, hit = cache.get(k); if (hit) try { return JSON.parse(hit); } catch (e) {}
      let out; try { const b = DriveApp.getFileById(id).getBlob(); out = { type: b.getContentType(), data: 'data:' + b.getContentType() + ';base64,' + Utilities.base64Encode(b.getBytes()) }; } catch (e) { return { type: '', data: '' }; }
      try { if (out.data.length < 90000) cache.put(k, JSON.stringify(out), 3600); } catch (e) {}
      return out;
    },
    fileUrl: id => id ? 'https://drive.google.com/file/d/' + id + '/view' : '',
    trash: name => { const it = ROOT().getFoldersByName(name); while (it.hasNext()) it.next().setTrashed(true); },
    hash: s => Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join(''),
    now: () => Date.now(),
    // 5 wrong owner PINs lock owner login for 15 minutes
    // wrong PIN / setup code limits. Website: 5 per 15 minutes and 10 per 6 hours. Google owner link: 5 per 15 minutes, counted separately.
    locked: () => API_CTX_ ? (cnt_(cache, 'apiPin15') >= 5 || cnt_(cache, 'apiPin6h') >= 10) : Number(cache.get('pinFails') || 0) >= 5,
    fail: () => {
      if (!API_CTX_) return cache.put('pinFails', String(Number(cache.get('pinFails') || 0) + 1), 900);
      win_(cache, 'apiPin15', 900); win_(cache, 'apiPin6h', 21600);
      if (cnt_(cache, 'apiPin6h') === 10) try { MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: 'Owner login on your website is locked for 6 hours', body: 'There were 10 wrong owner PIN or setup code tries on your website in 6 hours, so website owner login is locked for 6 hours.\n\nIf this was not you, someone may be guessing your PIN. You can still use the private Google owner link. After the lock ends, consider changing your PIN in Settings.', name: CLIENT.shop.name + ' website' }); } catch (e) {}
    },
    okLogin: () => { if (API_CTX_) cache.remove('apiPin15'); else cache.remove('pinFails'); },
    // first PIN on the website needs the one-time setup code; not used on the Google owner link
    setupOk: API_CTX_ ? (c => { const want = props.getProperty('SETUP_CODE'); return !!want && String(c).replace(/[\s-]/g, '').toUpperCase() === want; }) : undefined,
    setupDone: () => props.deleteProperty('SETUP_CODE'),
    // Owner = the Google account that owns this script, and only CLIENT.googleAccount
    isOwner: () => { if (API_CTX_) return !!gUser_();   // website: signed in with Google as the shop account (then the PIN)
      const a = Session.getActiveUser().getEmail(); const want = String(CLIENT.googleAccount || '').toLowerCase(); return !!a && a === Session.getEffectiveUser().getEmail() && (!want || a.toLowerCase() === want); },
    hasPin: () => !!props.getProperty('PIN_HASH'),
    checkPin: p => { const salt = props.getProperty('PIN_SALT'), h = props.getProperty('PIN_HASH'); return !!h && sha_(salt + ':' + p) === h; },
    setPin: p => { const salt = Utilities.getUuid(); props.setProperties({ PIN_SALT: salt, PIN_HASH: sha_(salt + ':' + p), SESS: Utilities.getUuid() }); cache.remove('pinFails'); },
    // Login sessions: random token, tied to the signed-in Google account, ends after 15 minutes without use
    newToken: () => { const t = Utilities.getUuid(); cache.put('tok:' + t, sess() + '|' + who_(), 900); return t; },
    useToken: (t, peek) => { if (!t) return false; const v = cache.get('tok:' + t); if (!v || v !== sess() + '|' + who_()) return false; if (!peek) cache.put('tok:' + t, v, 900); return true; },
    dropToken: t => { if (t) cache.remove('tok:' + t); },
    // Chats: sheet "Chats" in the same private spreadsheet (made the first time a visitor starts a chat)
    chatGet: id => { const sh = SS().getSheetByName('Chats'); if (!sh) return null; const i = chatRow(sh, id); return i > 1 ? JSON.parse(sh.getRange(i, 6).getValue()) : null; },
    chatAll: () => { const sh = SS().getSheetByName('Chats'); if (!sh || sh.getLastRow() < 2) return []; return sh.getRange(2, 6, sh.getLastRow() - 1, 1).getValues().filter(v => v[0]).map(v => JSON.parse(v[0])); },
    chatPut: c => {
      let sh = SS().getSheetByName('Chats');
      if (!sh) { sh = SS().insertSheet('Chats'); sh.appendRow(['Chat ID', 'Last message', 'Name', 'Mobile', 'Unread', 'Data (do not edit)']); sh.setFrozenRows(1); }
      let j = JSON.stringify(c);
      while (j.length > 45000 && c.msgs.length > 1) { c.msgs.shift(); j = JSON.stringify(c); }   // one cell holds at most 50,000 characters
      const vals = [safe(c.id), new Date(c.last), safe(c.name), safe(c.mobile || ''), c.unreadO || 0, j];
      const i = chatRow(sh, c.id);
      if (i > 1) sh.getRange(i, 1, 1, 6).setValues([vals]); else sh.appendRow(vals);
    },
    chatDel: id => { const sh = SS().getSheetByName('Chats'); if (!sh) return; const i = chatRow(sh, id); if (i > 1) sh.deleteRow(i); },
    // Visit bookings: sheet "Visits" in the same private spreadsheet (made the first time someone books)
    visitGet: id => { const sh = SS().getSheetByName('Visits'); if (!sh) return null; const i = chatRow(sh, id); return i > 1 ? JSON.parse(sh.getRange(i, 7).getValue()) : null; },
    visitAll: () => { const sh = SS().getSheetByName('Visits'); if (!sh || sh.getLastRow() < 2) return []; return sh.getRange(2, 7, sh.getLastRow() - 1, 1).getValues().filter(v => v[0]).map(v => JSON.parse(v[0])); },
    visitPut: v => {
      let sh = SS().getSheetByName('Visits');
      if (!sh) { sh = SS().insertSheet('Visits'); sh.appendRow(['Visit ID', 'Date', 'Time', 'Name', 'Mobile', 'Status', 'Data (do not edit)']); sh.setFrozenRows(1); sh.getRange('B:C').setNumberFormat('@'); }
      const vals = [safe(v.id), v.date, v.time, safe(v.name), safe(v.mobile), safe(v.status), JSON.stringify(v)];
      const i = chatRow(sh, v.id);
      if (i > 1) sh.getRange(i, 1, 1, 7).setValues([vals]); else sh.appendRow(vals);
    },
    visitDel: id => { const sh = SS().getSheetByName('Visits'); if (!sh) return; const i = chatRow(sh, id); if (i > 1) sh.deleteRow(i); },
    // Chat email alerts go to the shop's Google account (the account that owns this script)
    mailTo: () => Session.getEffectiveUser().getEmail(),
    // optional fileId: that Drive file (a payment screenshot) is attached to the email
    notify: (subject, body, fileId) => { let att; if (fileId) try { att = [DriveApp.getFileById(fileId).getBlob()]; } catch (e) {} MailApp.sendEmail({ to: Session.getEffectiveUser().getEmail(), subject: subject, body: body, name: 'eMitra website', attachments: att }); },
    // Owner activity log: sheet "Owner log" in the same private spreadsheet
    audit: what => { const sh = SS().getSheetByName('Owner log') || SS().insertSheet('Owner log'); if (sh.getLastRow() === 0) sh.appendRow(['Time', 'Google account', 'What']); sh.appendRow([new Date(), safe(API_CTX_ ? 'website: ' + (API_GU_ || '?') : (Session.getActiveUser().getEmail() || '(not signed in)')), safe(String(what))]); },
    auditList: () => { const sh = SS().getSheetByName('Owner log'); if (!sh || sh.getLastRow() < 2) return []; const n = Math.min(50, sh.getLastRow() - 1); return sh.getRange(sh.getLastRow() - n + 1, 1, n, 3).getValues().reverse().map(v => ({ t: new Date(v[0]).getTime(), who: String(v[1]), what: String(v[2]) })); }
  };
}

// Run this once from the editor (select "testEmail" and press Run) so Google asks for the email permission.
// After that, chat email alerts work. It sends one test email to the shop's Google account.
function testEmail() {
  const to = Session.getEffectiveUser().getEmail();
  MailApp.sendEmail({ to: to, subject: 'Test: eMitra chat email alerts', body: 'Chat email alerts from your eMitra website will reach this inbox.', name: 'eMitra website' });
  return 'Test email sent to ' + to;
}

// who a login token belongs to: the verified Google account on the website, the signed-in account on the Google owner link
function who_() { return API_CTX_ ? 'web:' + gUser_() : Session.getActiveUser().getEmail(); }
function sha_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join(''); }

function run_(fn, args) {
  // No global lock here: the core takes a short lock only where it writes (see tx in gdb_).
  return makeCore(gdb_())[fn].apply(null, args);
}

/* Functions the website calls (google.script.run) */
function getPublic() { return run_('getPublic', []); }
function createRequest(p) { return run_('createRequest', [p]); }
function getRequest(id, m, k) { return run_('getRequest', [id, m, k]); }
function getFile(id, m, k, w) { return run_('getFile', [id, m, k, w]); }
function custResend(id, m, k, d) { return run_('custResend', [id, m, k, d]); }
function custIssue(id, m, k, t) { return run_('custIssue', [id, m, k, t]); }
function custSign(id, m, k, p) { return run_('custSign', [id, m, k, p]); }
function custPaid(id, m, k, u) { return run_('custPaid', [id, m, k, u]); }
function ownerStatus() { return run_('ownerStatus', []); }
function ownerSetPin(pin) { return run_('ownerSetPin', [pin]); }
function ownerLogin(pin) { return run_('ownerLogin', [pin]); }
function ownerLogout(t) { return run_('ownerLogout', [t]); }
function ownerPing(t) { return run_('ownerPing', [t]); }
function ownerLog(t) { return run_('ownerLog', [t]); }
function ownerList(t) { return run_('ownerList', [t]); }
function ownerBoot(t) { return run_('ownerBoot', [t]); }
function ownerFiles(t, id) { return run_('ownerFiles', [t, id]); }
function ownerPoll(t, w) { return run_('ownerPoll', [t, w]); }
function ownerCfg(t) { return run_('ownerCfg', [t]); }
function ownerGet(t, id) { return run_('ownerGet', [t, id]); }
function ownerFile(t, id, f) { return run_('ownerFile', [t, id, f]); }
function ownerAct(t, id, a, p) { return run_('ownerAct', [t, id, a, p]); }
function ownerSaveService(t, s) { return run_('ownerSaveService', [t, s]); }
function ownerDelService(t, s) { return run_('ownerDelService', [t, s]); }
function ownerAddUpdate(t, u) { return run_('ownerAddUpdate', [t, u]); }
function ownerSaveUpdate(t, u) { return run_('ownerSaveUpdate', [t, u]); }
function ownerDelUpdate(t, u) { return run_('ownerDelUpdate', [t, u]); }
function ownerSaveShop(t, s) { return run_('ownerSaveShop', [t, s]); }
function chatStart(p) { return run_('chatStart', [p]); }
function chatGet(id, k) { return run_('chatGet', [id, k]); }
function chatSend(id, k, t) { return run_('chatSend', [id, k, t]); }
function ownerChats(t, peek) { return run_('ownerChats', [t, peek]); }
function ownerChat(t, id, peek) { return run_('ownerChat', [t, id, peek]); }
function ownerChatSend(t, id, x) { return run_('ownerChatSend', [t, id, x]); }
function ownerSaveQuick(t, l) { return run_('ownerSaveQuick', [t, l]); }
function ownerTestEmail(t) { return run_('ownerTestEmail', [t]); }
function visitSlots() { return run_('visitSlots', []); }
function visitBook(p) { return run_('visitBook', [p]); }
function visitGet(id, k) { return run_('visitGet', [id, k]); }
function visitCancel(id, k) { return run_('visitCancel', [id, k]); }
function ownerVisits(t, peek) { return run_('ownerVisits', [t, peek]); }
function ownerVisitAct(t, id, a) { return run_('ownerVisitAct', [t, id, a]); }
function ownerSaveDate(t, d) { return run_('ownerSaveDate', [t, d]); }
function ownerDelDate(t, id) { return run_('ownerDelDate', [t, id]); }
function ownerChatDel(t, id) { return run_('ownerChatDel', [t, id]); }
function purgeOld() { return run_('purgeOld', []); }
