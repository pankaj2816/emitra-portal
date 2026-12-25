// Earliest observable point in this file. Platform startup before this is external.
const SCRIPT_START_MS_ = Date.now();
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
  // Keep the request sheet outside any folder that may later be shared with staff.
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
const API_FNS_ = ['stageDrive', 'dispatchAlert', 'reportSpeed', 'uploadPart', 'getPublic', 'createRequest', 'getRequest', 'getFile', 'custResend', 'custIssue', 'custSign', 'custPaid',
  'chatStart', 'chatGet', 'chatSend', 'visitSlots', 'visitReceipt', 'visitBook', 'visitHistory', 'visitGet', 'visitCancel',
  'ownerDrive', 'ownerStatus', 'ownerSetPin', 'ownerLogin', 'ownerBoot', 'ownerPoll', 'ownerFiles', 'ownerLogout', 'ownerPing', 'ownerSpeed', 'ownerLog', 'ownerList', 'ownerCfg', 'ownerGet', 'ownerFile',
  'ownerAct', 'ownerManage', 'ownerAddCategory', 'ownerSaveService', 'ownerDelService', 'ownerAddUpdate', 'ownerSaveUpdate', 'ownerDelUpdate', 'ownerSaveShop',
  'ownerChats', 'ownerChat', 'ownerChatSend', 'ownerSaveQuick', 'ownerTestEmail', 'ownerVisits', 'ownerVisitAct',
  'ownerSaveDate', 'ownerDelDate', 'ownerChatDel', 'ownerPush', 'pushPeek', 'ownerDevice', 'ownerDevLogin'];
let API_CTX_ = false;   // true while answering a call from the shop's website
let API_G_ = '';       // Google sign-in ID token sent by the website with owner calls
let API_GU_ = null;    // its verified email (only CLIENT.googleAccount is accepted)
let API_D_ = '';       // "remembered phone" key sent by the installed owner app (instead of a new Google sign-in each time)
let API_DU_ = null;
// Remembered phones: after a full login (Google + PIN) in the installed owner app, the phone gets a long random key.
// Only its hash is kept (Script Property OWNER_DEVS). It replaces the Google sign-in step for 30 days from last use;
// the app then opens straight in (Pankaj chose this). Changing the PIN or logging out on the phone forgets it.
function devList_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('OWNER_DEVS') || '[]'); } catch (e) { return []; } }
function devOk_() {
  if (API_DU_ !== null) return API_DU_;
  API_DU_ = false;
  if (!API_D_ || API_D_.length > 100 || !CLIENT.googleAccount) return false;
  const P = PropertiesService.getScriptProperties(), s = P.getProperty('SESS') || '0', h = sha_('dev:' + API_D_), now = Date.now(), l = devList_();
  const d = l.find(x => x.h === h);
  if (!d || d.s !== s || !(d.exp > now)) return false;
  if (d.exp - now < 25 * 864e5) { d.exp = now + 30 * 864e5; P.setProperty('OWNER_DEVS', JSON.stringify(l)); }
  return (API_DU_ = true);
}
function webUser_() { return gUser_() || (devOk_() ? String(CLIENT.googleAccount).toLowerCase() : ''); }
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
// Customer uploads use ordinary text POSTs. Stage only bounded base64 data,
// never request metadata. Temporary parts expire even if the tab is closed.
const PART_SIZE_ = 1800000, CACHE_SLICE_ = 90000;
function partKeys_(token, mobile, index, size) {
  if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token) ||
      typeof mobile !== 'string' || !/^[6-9]\d{9}$/.test(mobile) ||
      !Number.isInteger(index) || index < 0 || index >= Math.ceil(30e6 / PART_SIZE_) ||
      !Number.isInteger(size) || size < 1 || size > PART_SIZE_ || index * PART_SIZE_ + size > 30e6) throw Error('BIG');
  const prefix = 'upload:' + sha_(token + ':' + mobile) + ':' + index + ':';
  return Array.from({ length: Math.ceil(size / CACHE_SLICE_) }, (_, i) => prefix + i);
}
function uploadPart_(token, mobile, index, data) {
  if (typeof data !== 'string' || /[^A-Za-z0-9+/=]/.test(data)) throw Error('FILE');
  const keys = partKeys_(token, mobile, index, data.length);
  const limits = CacheService.getScriptCache();
  const k = 'uploadCount:' + mobile;
  if (cnt_(limits, k) >= 100 || cnt_(limits, 'uploadCount') >= 600) throw Error('BUSY');
  win_(limits, k, 3600); win_(limits, 'uploadCount', 3600);
  const values = {};
  keys.forEach((key, i) => { values[key] = data.slice(i * CACHE_SLICE_, (i + 1) * CACHE_SLICE_); });
  try { CacheService.getUserCache().putAll(values, 1800); }
  catch (e) { throw Error('PARTS'); }
  return data.length;
}
function restoreParts_(p) {
  if (!Array.isArray(p.docs) || p.docs.length > 20) throw Error('DOCS');
  let total = 0;
  for (const d of p.docs) {
    if (!d || !Number.isInteger(d.length) || d.length <= 0 || d.length > 7e6 ||
        !/^data:(image\/jpeg|image\/png|application\/pdf);base64,$/.test(d.data)) throw Error('FILE');
    total += d.length;
  }
  if (!total || total > 30e6) throw Error('BIG');
  const last = p.lastBlock;
  if (last !== undefined && (typeof last !== 'string' || !last.length || last.length > PART_SIZE_ ||
      total <= 2*PART_SIZE_ || (total-last.length) % (2*PART_SIZE_) || /[^A-Za-z0-9+/=]/.test(last))) throw Error('FILE');
  const stagedSize = total - (last ? last.length : 0);
  const cache = CacheService.getUserCache(), used = [], slices = [];
  try {
    // Fetch two adjacent blocks together, keeping cache responses bounded.
    for (let i = 0; i * PART_SIZE_ < stagedSize; i += 2) {
      const batch = [];
      for (let j = i; j < i + 2 && j * PART_SIZE_ < stagedSize; j++) {
        const size = Math.min(PART_SIZE_, stagedSize - j * PART_SIZE_);
        batch.push({size, keys:partKeys_(p.submission, p.mobile, j, size)});
      }
      const values = cache.getAll(batch.flatMap(b=>b.keys));
      for (const {size,keys} of batch) {
        const part = keys.map(key => values[key]).join('');
        if (part.length !== size) throw Error('PARTS');
        slices.push(part); used.push(...keys);
      }
    }
    if (last) { slices.push(last); delete p.lastBlock; }
    const data = slices.join('');
    let offset = 0;
    for (const d of p.docs) {
      d.data += data.slice(offset, offset + d.length);
      offset += d.length;
    }
  } catch (e) { throw Error('PARTS'); }
  finally { if (used.length) try { cache.removeAll(used); } catch (e) {} }
}
function doPost(e) {
  const began = Date.now();
  let out, operation, stats, browserTiming, measure, batch, parsed, saveMs;
  try {
    const q = JSON.parse(e.postData.contents);
    parsed = Date.now();
    batch = Number.isSafeInteger(q.batch) && q.batch >= 0 ? q.batch : undefined;
    if (API_FNS_.indexOf(q.fn) < 0) throw new Error('ACTION');
    operation = q.fn === 'getPublic' ? 'catalogue' :
      /^(getRequest|getFile|custIssue)$/.test(q.fn) ? 'tracking' :
      /^visit/.test(q.fn) ? 'booking' :
      /^(createRequest|stageDrive|uploadPart|custResend)$/.test(q.fn) ? 'uploads' :
      q.fn === 'custPaid' ? 'payment' : q.fn === 'custSign' ? 'signing' : null;
    API_CTX_ = true;
    API_G_ = typeof q.g === 'string' ? q.g : '';
    API_D_ = typeof q.d === 'string' ? q.d : '';
    const args = Array.isArray(q.a) ? q.a : [];
    if (q.fn==='dispatchAlert') {
      const result = dispatchAlert_(args[0]);
      return ContentService.createTextOutput(JSON.stringify({v:result})).setMimeType(ContentService.MimeType.JSON);
    }
    if (q.fn==='stageDrive' && args[0]?.staged) restoreParts_(args[0]);
    if (q.fn === 'createRequest' && args[0] && !args[0].receiptOnly) {
      saveMs = {parse:parsed-began,restore:0,drive:0,sheets:0,alerts:0};
      if (args[0].staged) restoreParts_(args[0]);
      saveMs.restore = Date.now()-parsed;
    }
    if (q.fn === 'reportSpeed') {
      out = {recorded: !!logWebTiming_(q.timing, null, null, batch, q.retry === true)};
    } else if (q.fn === 'getPublic') {
      stats = {phases:{}};
      browserTiming = q.timing;
      measure = q.measure === true;
      out = { v: publicCatalogue_(q.snapshot, stats) };
    } else out = { v: q.fn === 'uploadPart' ? uploadPart_(...args) : run_(q.fn, args, undefined, undefined, saveMs) };
  } catch (err) {
    // only our own short error codes go back to the browser, never internal error text
    const m = String(err && err.message || err);
    out = { e: /^[A-Z]{2,12}$/.test(m) ? m : 'ERROR' };
  }
  // Only fixed operation names and numeric durations. Never retain arguments.
  const elapsed = Math.max(0, Date.now() - began);
  const priority = elapsed >= 2000 || !!(out && out.e);
  if (measure) out.recorded = false;
  const delayedReport = browserTiming && (browserTiming.catalogueMax >= 2000 || browserTiming.catalogueFailures > 0);
  // Draw independently of latency so priority events cannot bias the mean.
  // New clients deliver browser statistics after the catalogue arrives.
  // Keep a smaller independent sample of fast catalogue checks.
  const rate = operation === 'catalogue' && measure && !browserTiming ? 0.05 : 0.2;
  const randomSample = !!operation && Math.random() < rate;
  if (operation && (priority || delayedReport || randomSample)) try {
    const recorded = logWebTiming_(browserTiming, (priority || randomSample) && stats && !(out && out.e) ? stats : null,
      {name:operation, randomSample, ms:elapsed, failed:!!(out && out.e)}, batch);
    if (measure) out.recorded = !!recorded;
    if (priority && !recorded) console.log('Unstored operation', operation, elapsed, !!out.e);
  } catch (ignored) {}
  if (saveMs && out && !out.e) {
    saveMs.total = Date.now()-began;
    out.saveMs = saveMs;
    console.log('Submission ms', JSON.stringify(saveMs));
  }
  if (measure && out && !out.e) {
    out.serverMs = Math.max(0, Date.now() - began);
    out.phases = {
      init: typeof SCRIPT_START_MS_ === 'number' ? Math.max(0,began-SCRIPT_START_MS_) : 0,
      parse: parsed-began, cache: stats.phases.cache || 0, sheet: stats.phases.sheet || 0,
      catalogue: stats.ms, reporting: Math.max(0,out.serverMs-elapsed)
    };
    // Time the real serialization once. Add only this numeric field to the envelope.
    const before = Date.now(), json = JSON.stringify(out);
    const ms = Math.max(0,Date.now()-before);
    return ContentService.createTextOutput(json.slice(0,-1)+',"serializeMs":'+ms+'}').setMimeType(ContentService.MimeType.JSON);
  }
  return ContentService.createTextOutput(JSON.stringify(out === undefined ? null : out)).setMimeType(ContentService.MimeType.JSON);
}

/* Storage adapter: Google Sheet + Drive */
function gdb_(catalogueRevision, stats) {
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
  const changed = new Set();
  let inTx = false;   // inside the write lock the config is always read from the sheet, never from the cache
  const rowOf = id => { const f = RQ().getRange('A:A').createTextFinder(id).matchEntireCell(true).findNext(); return f ? f.getRow() : 0; };
  // Keep the folder handle only for this invocation, never across requests.
  let freshId, reserved, numberOnly=false;
  const folders = new Map();
  const folder = name => {
    if (!folders.has(name)) {
      // Only the allocator can issue a fresh ID. Corrections still reuse the original folder.
      if (name === freshId) {
        const dir=ROOT().createFolder(name);
        privateFolder(dir);
        folders.set(name,dir);
        return dir;
      }
      const it = ROOT().getFoldersByName(name);
      const dir=it.hasNext() ? it.next() : ROOT().createFolder(name);
      privateFolder(dir);
      folders.set(name,dir);
    }
    return folders.get(name);
  };
  // Text that starts with = + - @ would be run as a formula by Sheets; a leading ' keeps it plain text.
  const safe = v => typeof v === 'string' && /^[=+\-@\t\r]/.test(v) ? "'" + v : v;
  // Config is JSON split over cells A1, A2, ... (one cell holds at most 50,000 characters)
  const CHUNK = 45000;
  // Speed: a copy of the config (services, fees, notices, shop details) is kept in the script cache, so the website's
  // most common call (getPublic) does not open the spreadsheet at all. Every save updates the copy at once.
  // A delayed reader can only populate the generation it started with.
  const cfgRead = (fresh = false) => {
    let key;
    if (!inTx && !fresh) try {
      const rev = catalogueRevision || cache.get('publicRev');
      if (rev) {
        key = 'cfg:' + rev;
        const hit = cache.get(key);
        if (hit) return JSON.parse(hit);
      }
    } catch (e) {}
    const sheetStart = Date.now();
    if (stats) stats.sheet = true;
    const j = CF().getDataRange().getValues().map(v => String(v[0] || '')).join('');
    if (stats && stats.phases) stats.phases.sheet = Date.now()-sheetStart;
    const c = JSON.parse(j);
    if (key) try { cache.put(key, j, 21600); } catch (e) {}
    return c;
  };
  let stagedConfig;
  const cfgWrite = c => {
    const j = JSON.stringify(c), parts = [];
    for (let i = 0; i < j.length; i += CHUNK) parts.push([j.slice(i, i + CHUNK)]);
    const old = CF().getLastRow();
    const rg = CF().getRange(1, 1, parts.length, 1); rg.setNumberFormat('@'); rg.setValues(parts);
    if (old > parts.length) CF().getRange(parts.length + 1, 1, old - parts.length, 1).clearContent();
    stagedConfig = j;
  };
  const chatRow = (sh, id) => { const f = sh.getRange('A:A').createTextFinder(String(id)).matchEntireCell(true).findNext(); return f ? f.getRow() : 0; };
  const stageKey = ticket => {
    if (typeof ticket!=='string' || !/^[0-9a-f-]{36}$/i.test(ticket)) throw Error('PARTS');
    return 'driveTemp1:'+sha_(ticket);
  };
  // The list recognizes existing Drive grants. Never grant or revoke access here.
  const staff = () => JSON.parse(props.getProperty('driveStaff1') || '[]');
  const privateFolder = (dir, allowed=staff()) => {
    const owner=Session.getEffectiveUser().getEmail().toLowerCase();
    if (!owner || dir.isTrashed?.() || dir.getSharingAccess()!==DriveApp.Access.PRIVATE) throw Error('PRIVATE');
    const listed=dir.getEditors().concat(dir.getViewers());
    if (listed.some(u=>![owner,...allowed].includes(u.getEmail().toLowerCase()))) throw Error('PRIVATE');
    if (allowed.length) {
      // DriveApp alone cannot distinguish a group address from a person.
      let info;
      try {
        info=Drive.Files.get(dir.getId(),{fields:'ownedByMe,permissions(type,emailAddress,deleted,role)'});
      } catch (err) { throw Error('PRIVATE'); }
      if (!info.ownedByMe || !info.permissions?.length || info.permissions.some(p=>
        p.deleted || p.type!=='user' || !(p.role==='owner' ? owner===p.emailAddress?.toLowerCase()
          : allowed.includes(p.emailAddress?.toLowerCase())))) throw Error('PRIVATE');
    }
  };
  const sess = () => props.getProperty('SESS') || '0';   // changes when the PIN changes, so old sessions stop working
  return {
    cfg: cfgRead,
    driveStaff: staff,
    setDriveStaff: list => props.setProperty('driveStaff1',JSON.stringify(list)),
    driveHealth: () => {
      const check=fn=>{try { return !!fn(); } catch(e) { return false; }};
      return {
        folder:check(()=>{privateFolder(ROOT());return true;}),
        sheet:check(()=>{privateFolder(DriveApp.getFileById(sheetId),[]);return true;}),
        space:check(()=>{const limit=DriveApp.getStorageLimit();return limit<=0 || limit-DriveApp.getStorageUsed()>=30000000;}),
        worker:check(()=>ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='drainAlerts_'))
      };
    },
    beginStage: (id,submission,schema) => {
      if (id!==freshId) throw Error('STATE');
      ensureWorker_();
      const dir=folder(id);
      const ticket=Utilities.getUuid();
      props.setProperty(stageKey(ticket), JSON.stringify({id,submission,schema,folder:dir.getId(),expires:Date.now()+1800000}));
      return ticket;
    },
    finishStage: (ticket,docs) => {
      const key=stageKey(ticket), temp=JSON.parse(props.getProperty(key)||'null');
      if (!temp || temp.id!==freshId || temp.expires<=Date.now()) throw Error('PARTS');
      // Leave room for multibyte filenames and Hindi labels in each property.
      const raw=JSON.stringify({...temp,docs});
      if (raw.length<=2600) props.setProperty(key,raw);
      else {
        const chunks=JSON.stringify(docs).match(/[\s\S]{1,1900}/gu);
        const values={[key]:JSON.stringify({...temp,ids:docs.map(d=>d.id),parts:chunks.length})};
        chunks.forEach((chunk,i)=>{values[key+':'+i]=chunk;});
        props.setProperties(values);
      }
      return temp.expires-Date.now();
    },
    // Drive reads must not hold the application write lock. Reread the ticket inside it.
    verifyStage: (ticket,submission) => {
      const temp=JSON.parse(props.getProperty(stageKey(ticket))||'null');
      if (!temp || temp.expires<=Date.now() || temp.submission!==submission) return false;
      const expected=new Set(temp.ids || (temp.docs||[]).map(d=>d.id));
      if (!expected.size) return false;
      try {
        const dir=DriveApp.getFolderById(temp.folder);
        if (dir.isTrashed() || dir.getName()!==temp.id || dir.getFolders().hasNext()) return false;
        privateFolder(dir);
        const files=dir.getFiles();
        while (files.hasNext()) {
          const f=files.next();
          if (!f.isTrashed() && !expected.delete(f.getId())) return false;
        }
        return !expected.size;
      } catch (err) {
        if (err.message==='PRIVATE') throw err;
        if (/no item with the given id could be found|file not found|does not exist/i.test(err.message)) return false;
        throw Error('INTERRUPTED');
      }
    },
    readStage: ticket => {
      const key=stageKey(ticket),temp=JSON.parse(props.getProperty(key)||'null');
      if (temp && temp.parts) {
        try {
          const raw=Array.from({length:temp.parts},(_,i)=>props.getProperty(key+':'+i)).join('');
          temp.docs=JSON.parse(raw);
          if (JSON.stringify(temp.ids)!==JSON.stringify(temp.docs.map(d=>d.id))) throw Error('PARTS');
        } catch (err) { throw Error('PARTS'); }
      }
      return temp;
    },
    clearStage: ticket => {
      const key=stageKey(ticket),item=JSON.parse(props.getProperty(key)||'null');
      if (item) clearStageMarker_(props,key,item);
    },
    hasRequest: id => rowOf(id)>1,
    paymentUpi: () => cfgRead(true).shop.upi,
    deferApproval: (id, file) => props.setProperty('pendingApproval:' + file, id),
    pendingApprovals: () => Object.entries(props.getProperties())
      .filter(([key]) => key.startsWith('pendingApproval:'))
      .map(([key, id]) => ({ id, file: key.slice('pendingApproval:'.length) })),
    clearApproval: file => props.deleteProperty('pendingApproval:' + file),
    speedReport: () => speedDays_(props, Date.now()),
    push: pushDb_(),   // phone alerts (see below)
    setCfg: c => { cfgWrite(c); changed.add('publicRev'); },
    // short lock only around reading and writing the sheet; uploads to Drive happen outside it
    tx: fn => {
      const lock = LockService.getScriptLock();
      lock.waitLock(20000);
      inTx = true;
      let flushed = false;
      try {
        const out = fn();
        // Picking an already reserved number changes only Script Properties.
        if (!numberOnly || changed.size || stagedConfig) SpreadsheetApp.flush();
        flushed = true;
        // Only expose a new range after the high-water mark is durable.
        if (reserved) {
          try { props.setProperty('requestRange1', reserved); } catch (ignored) {}
          reserved = null;
        }
        return out;
      } finally {
        // Publish versions after the sheet write is visible. A cache failure must
        // not turn a successful write into a failed response.
        reserved = null;
        numberOnly = false;
        inTx = false;
        try {
          changed.forEach(k => {
            try {
              if (!flushed) { cache.remove(k); return; }
              const rev = Utilities.getUuid();
              if (k === 'publicRev' && stagedConfig) {
                try { cache.put('cfg:' + rev, stagedConfig, 21600); } catch (ignored) {}
              }
              cache.put(k, rev, 21600);
            }
            catch (e) { try { cache.remove(k); } catch (ignored) {} }
          });
          stagedConfig = undefined;
          changed.clear();
        } finally { lock.releaseLock(); }
      }
    },
    versions: () => {
      try {
        const v = cache.getAll(['rqv', 'chatv', 'visitv']);
        // A cold cache must still receive a version, even on a quiet day.
        if (!v.visitv) { v.visitv = Utilities.getUuid(); cache.put('visitv', v.visitv, 21600); }
        if (!v.chatv) { v.chatv = Utilities.getUuid(); cache.put('chatv', v.chatv, 21600); }
        return v;
      } catch (e) { return {}; }
    },
    rand: () => Utilities.getUuid(),
    // counters in a fixed one-hour window: "count|start time". Bumping never makes the window longer.
    tries: k => Number(String(cache.get(k) || '0').split('|')[0]) || 0,
    // Read both limits together inside the existing number allocation lock.
    countRequest: (mobileKey, mobileLimit, totalLimit, totalKey="reqnew") => {
      const counts = cache.getAll([mobileKey,totalKey]);
      const now=Date.now(), updates=[];
      for (const [key,limit] of [[mobileKey,mobileLimit],[totalKey,totalLimit]]) {
        const [n,t]=String(counts[key]||'0').split('|').map(Number);
        if (n>=limit) throw Error('BUSY');
        const start=t||now;
        updates.push([key,(n+1)+'|'+start,Math.max(1,Math.round(3600-(now-start)/1000))]);
      }
      updates.forEach(([key,value,ttl])=>cache.put(key,value,ttl));
    },
    bump: k => {
      const now = Date.now(), v = String(cache.get(k) || '').split('|'), n = Number(v[0]) || 0, t0 = Number(v[1]) || now;
      const left = Math.max(1, Math.round(3600 - (now - t0) / 1000));
      cache.put(k, (n + 1) + '|' + t0, left);
    },
    dropFile: (id, confirmedGone = false) => {
      let f;
      try { f = DriveApp.getFileById(id); }
      catch (e) {
        // A Drive lookup can conflate a deleted file with inaccessible content.
        // An owner may attest permanent deletion only for the exact pending ID.
        const message = String(e.message || e);
        if (!/no item with the given id could be found|file not found|no such file|does not exist/i.test(message) ||
            /403|access denied|permission denied|quota|rate limit|timed? out|service unavailable/i.test(message)) throw e;
        if (!confirmedGone) {
          const unavailable = Error('SIGNATURE_UNAVAILABLE');
          unavailable.unavailableFile = id;
          throw unavailable;
        }
      }
      // Even after confirmation, always dispose of a file that is now reachable.
      if (f && !f.isTrashed()) f.setTrashed(true);
      try { cache.remove('sf:' + id); } catch (e) {}
    },
    get: id => { const i = rowOf(id); return i > 1 ? JSON.parse(RQ().getRange(i, 7).getValue()) : null; },
    // Match the dedicated JSON field in existing column G. No sheet migration required.
    bySubmission: hash => {
      const hit = RQ().getRange('G:G').createTextFinder('"submission":"' + hash + '"').matchCase(true).findNext();
      if (!hit) return null;
      const r = JSON.parse(hit.getValue());
      return r.submission === hash ? r : null;
    },
    all: () => { const n = RQ().getLastRow(); return n < 2 ? [] : RQ().getRange(2, 7, n - 1, 1).getValues().filter(v => v[0]).map(v => JSON.parse(v[0])); },
    put: (r, insertOnly=false) => {
      changed.add('rqv');
      const vals = [safe(r.id), new Date(r.created), safe(r.status), safe(r.name), safe(r.mobile), safe(r.svc), JSON.stringify(r)];
      if (r.id === freshId) { RQ().appendRow(vals); freshId = null; return; }
      const i = rowOf(r.id);
      if (insertOnly && i>1) throw Error('STATE');
      if (i > 1) RQ().getRange(i, 1, 1, 7).setValues([vals]); else RQ().appendRow(vals);
    },
    del: id => { const i = rowOf(id); if (i > 1) RQ().deleteRow(i); changed.add('rqv'); },
    // owner list summary (see listSum in Core.gs): valid only while no request changed since it was made
    sumVer: () => { let v = cache.get('rqv'); if (!v) { v = Utilities.getUuid(); cache.put('rqv', v, 21600); } return v; },
    sumGet: () => { try { const v = cache.get('rqv'), h = v && cache.get('lsum4'); if (!h) return null; const o = JSON.parse(h); return o.v === v ? o.l : null; } catch (e) { return null; } },
    sumPut: (v, l) => { try { cache.put('lsum4', JSON.stringify({ v: v, l: l }), 21600); } catch (e) { try { cache.remove('lsum4'); } catch (e2) {} } },
    // Reserve a bounded range under the same script lock as legacy writers.
    // Abandon unused numbers on a missing range rather than reissuing them.
    nextId: () => {
      if (!inTx) throw Error('STATE');
      const range = JSON.parse(props.getProperty('requestRange1') || 'null');
      let n;
      if (range && range.sheet === sheetId && Number.isSafeInteger(range.next) &&
          Number.isSafeInteger(range.end) && range.next > 0 && range.next < range.end) {
        n = range.next++;
        props.setProperty('requestRange1', JSON.stringify(range));
        numberOnly=true;
      } else {
        const c = cfgRead();
        n = c.next;
        if (!Number.isSafeInteger(n) || n < 1) throw Error('STATE');
        c.next += 16;
        cfgWrite(c);
        reserved = JSON.stringify({sheet:sheetId,next:n+1,end:c.next});
      }
      freshId = 'MC-' + n;
      return freshId;
    },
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
    isOwner: () => { if (API_CTX_) return !!webUser_();   // website: signed in with Google as the shop account (then the PIN)
      const a = Session.getActiveUser().getEmail(); const want = String(CLIENT.googleAccount || '').toLowerCase(); return !!a && a === Session.getEffectiveUser().getEmail() && (!want || a.toLowerCase() === want); },
    hasPin: () => !!props.getProperty('PIN_HASH'),
    checkPin: p => { const salt = props.getProperty('PIN_SALT'), h = props.getProperty('PIN_HASH'); return !!h && sha_(salt + ':' + p) === h; },
    setPin: p => { const salt = Utilities.getUuid(); props.setProperties({ PIN_SALT: salt, PIN_HASH: sha_(salt + ':' + p), SESS: Utilities.getUuid() }); cache.remove('pinFails'); },
    // Login sessions: random token, tied to the signed-in Google account, ends after 15 minutes without use
    newToken: () => { const t = Utilities.getUuid(); cache.put('tok:' + t, sess() + '|' + who_(), 900); return t; },
    useToken: (t, peek) => { if (!t) return false; const v = cache.get('tok:' + t); if (!v || v !== sess() + '|' + who_()) return false; if (!peek) cache.put('tok:' + t, v, 900); return true; },
    dropToken: t => { if (t) cache.remove('tok:' + t); },
    devAdd: () => {
      if (!API_CTX_) return '';
      const k = (Utilities.getUuid() + Utilities.getUuid()).replace(/-/g, ''), now = Date.now();
      const l = devList_().filter(x => x.s === sess() && x.exp > now && x.h !== sha_('dev:' + API_D_)).slice(-4);
      l.push({ h: sha_('dev:' + k), s: sess(), exp: now + 30 * 864e5, at: now });
      props.setProperty('OWNER_DEVS', JSON.stringify(l)); return k;
    },
    devOk: () => API_CTX_ && devOk_(),
    devDel: () => { if (!API_CTX_ || !API_D_) return; const h = sha_('dev:' + API_D_); props.setProperty('OWNER_DEVS', JSON.stringify(devList_().filter(x => x.h !== h))); },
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
      changed.add('chatv');
      if (i > 1) sh.getRange(i, 1, 1, 6).setValues([vals]); else sh.appendRow(vals);
    },
    chatDel: id => { const sh = SS().getSheetByName('Chats'); if (!sh) return; const i = chatRow(sh, id); if (i > 1) { changed.add('chatv'); sh.deleteRow(i); } },
    // Visit bookings: sheet "Visits" in the same private spreadsheet (made the first time someone books)
    visitGet: id => { const sh = SS().getSheetByName('Visits'); if (!sh) return null; const i = chatRow(sh, id); return i > 1 ? JSON.parse(sh.getRange(i, 7).getValue()) : null; },
    visitAll: () => { const sh = SS().getSheetByName('Visits'); if (!sh || sh.getLastRow() < 2) return []; return sh.getRange(2, 7, sh.getLastRow() - 1, 1).getValues().filter(v => v[0]).map(v => JSON.parse(v[0])); },
    // Availability only. Booking and cancellation always use live rows under the lock.
    activeSlots: () => {
      let key;
      try {
        const rev = cache.get('visitv');
        if (rev) {
          key = 'slots:' + rev;
          const hit = cache.get(key);
          if (hit) return JSON.parse(hit);
        } else {
          const fresh = Utilities.getUuid();
          cache.put('visitv', fresh, 21600);
          key = 'slots:' + fresh;
        }
      } catch (e) {}
      const sh = SS().getSheetByName('Visits'), n = sh && sh.getLastRow();
      const rows = n > 1 ? sh.getRange(2, 7, n - 1, 1).getValues() : [];
      const slots = [];
      for (const [raw] of rows) if (raw) {
        const { status, date, time } = JSON.parse(raw);
        if (status === 'booked') slots.push({ status, date, time });
      }
      if (key) try { cache.put(key, JSON.stringify(slots), 60); } catch (e) {}
      return slots;
    },
    visitPut: v => {
      changed.add('visitv');
      let sh = SS().getSheetByName('Visits');
      if (!sh) { sh = SS().insertSheet('Visits'); sh.appendRow(['Visit ID', 'Date', 'Time', 'Name', 'Mobile', 'Status', 'Data (do not edit)']); sh.setFrozenRows(1); sh.getRange('B:C').setNumberFormat('@'); }
      const vals = [safe(v.id), v.date, v.time, safe(v.name), safe(v.mobile), safe(v.status), JSON.stringify(v)];
      const i = chatRow(sh, v.id);
      if (i > 1) sh.getRange(i, 1, 1, 7).setValues([vals]); else sh.appendRow(vals);
    },
    visitDel: id => { const sh = SS().getSheetByName('Visits'); if (!sh) return; const i = chatRow(sh, id); if (i > 1) { changed.add('visitv'); sh.deleteRow(i); } },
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
function who_() { return API_CTX_ ? 'web:' + webUser_() : Session.getActiveUser().getEmail(); }
function sha_(s) { return Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8).map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join(''); }

function run_(fn, args, revision, stats, saveMs) {
  const db = gdb_(revision, stats);
  if (saveMs) {
    db.queueAlert = queueAlert_;
    // Time each outer operation once. A transaction includes lock wait and flush.
    let timing = false;
    for (const [name,phase] of Object.entries({tx:'sheets',bySubmission:'sheets',cfg:'sheets',
        saveFile:'drive',verifyStage:'drive',queueAlert:'alerts',notify:'alerts'})) {
      const original = db[name];
      db[name] = (...a) => {
        if (timing) return original(...a);
        timing=true;
        const start=Date.now();
        try { return original(...a); }
        finally { saveMs[phase]+=Date.now()-start; timing=false; }
      };
    }
  }
  return makeCore(db)[fn].apply(null, args);
}

// A browser may only wake a previously committed job using its opaque ticket.
// The five-minute fallback also handles tabs closed before the receipt arrived.
function queueAlert_(id) {
  const props=PropertiesService.getScriptProperties(), lock=LockService.getScriptLock();
  lock.waitLock(5000);
  try {
    ensureWorker_();
    const ticket=Utilities.getUuid();
    props.setProperty('alert1:'+ticket,JSON.stringify({id}));
    return ticket;
  } finally { lock.releaseLock(); }
}
function ensureWorker_() {
  if (!ScriptApp.getProjectTriggers().some(t=>t.getHandlerFunction()==='drainAlerts_'))
    ScriptApp.newTrigger('drainAlerts_').timeBased().everyMinutes(5).create();
}
function dispatchAlert_(ticket) {
  if (typeof ticket!=='string' || !/^[0-9a-f-]{36}$/i.test(ticket)) return false;
  const props=PropertiesService.getScriptProperties(), key='alert1:'+ticket;
  if (!props.getProperty(key)) return false;
  const start=Date.now(), lock=LockService.getScriptLock();
  lock.waitLock(5000);
  let job;
  try {
    job=JSON.parse(props.getProperty(key)||'null');
    if (!job || job.until>Date.now()) return false;
    job.until=Date.now()+420000;
    props.setProperty(key,JSON.stringify(job));
  } finally { lock.releaseLock(); }
  makeCore(gdb_()).announceSaved_(job.id);
  props.deleteProperty(key);
  const ms=Date.now()-start;
  console.log('Request alert ms',ms);
  return {ms};
}
function drainAlerts_() {
  const props=PropertiesService.getScriptProperties();
  const start=Date.now();
  const keys=props.getKeys();
  for (const key of keys.filter(k=>k.startsWith('alert1:'))) {
    if (Date.now()-start>180000) break;
    try { dispatchAlert_(key.slice(7)); } catch (e) { console.warn('Alert job pending'); }
  }
  for (const key of keys.filter(k=>/^driveTemp1:[a-f0-9]{64}$/.test(k))) {
    if (Date.now()-start>240000) break;
    try { expireTemp_(props,key); } catch (e) { console.warn('Temporary folder pending review'); }
  }
}

// This job can only trash a never-submitted temporary folder. It cannot erase a request.
// Lock against final submission and check the authoritative row even after a failed flush.
function expireTemp_(props,key) {
  if (!/^driveTemp1:[a-f0-9]{64}$/.test(key)) return;
  const read=()=>JSON.parse(props.getProperty(key)||'null');
  if (!(read()?.expires<=Date.now())) return;
  const lock=LockService.getScriptLock();
  if (!lock.tryLock(1500)) return;
  try {
    const item=read();
    if (!item || !Number.isFinite(item.expires) || item.expires>Date.now() || !/^MC-\d+$/.test(item.id)) return;
    // Check column A independently of the row JSON, including pending or damaged records.
    if (!gdb_().hasRequest(item.id)) {
      const dir=DriveApp.getFolderById(item.folder);
      if (dir.getName()!==item.id) return;
      if (!dir.isTrashed()) {
        const owned=new Set(item.ids || (item.docs||[]).map(d=>d.id));
        const files=dir.getFiles(),ours=[];
        let extra=dir.getFolders().hasNext();
        while (files.hasNext()) {
          const f=files.next();
          if (owned.has(f.getId())) ours.push(f);
          else extra=true;
        }
        if (!extra) dir.setTrashed(true);
        else {
          // A folder changed by the owner must never take unrelated contents to trash.
          for (const f of ours) if (!f.isTrashed()) f.setTrashed(true);
          if (!owned.size) { console.warn('Incomplete temporary folder needs review'); return; }
        }
      }
    }
    clearStageMarker_(props,key,item);
  } finally { lock.releaseLock(); }
}

function clearStageMarker_(props,key,item) {
  for (let i=0;i<(item.parts||0);i++) props.deleteProperty(key+':'+i);
  props.deleteProperty(key);
}

/* Phone alerts while the owner app is closed (Web Push, free, no extra account).
   The owner's phone (Android Chrome, or iPhone with iOS 16.4+ after "Add to Home Screen" from Safari) gives the website
   a push address from Google, Apple or Mozilla. For each new request, payment or chat message this script sends an
   EMPTY, signed "wake up" message to that address. The phone then asks this script (pushPeek, with a secret key only
   that phone has) what is new and shows it. No customer data passes through Google/Apple push servers.
   The signing key (VAPID, P-256) is made once and kept in Script Properties. */
const P256_ = (() => {
  // big numbers are written BigInt('...') because the Apps Script editor does not accept the short form with a trailing n
  const p = BigInt('0xffffffff00000001000000000000000000000000ffffffffffffffffffffffff');
  const n = BigInt('0xffffffff00000000ffffffffffffffffbce6faada7179e84f3b9cac2fc632551');
  const G = [BigInt('0x6b17d1f2e12c4247f8bce6e563a440f277037d812deb33a0f4a13945d898c296'), BigInt('0x4fe342e2fe1a7f9b8ee7eb4a7c0f9e162bce33576b315ececbb6406837bf51f5')];
  const md = (a, m) => { const r = a % m; return r < BigInt('0') ? r + m : r; };
  const inv = (a, m) => { let [r0, r1, s0, s1] = [md(a, m), m, BigInt('1'), BigInt('0')]; while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; } return md(s0, m); };
  // Jacobian points [X, Y, Z]; Z = 0 is the point at infinity
  const dbl = P => { const [X, Y, Z] = P; if (!Z || !Y) return [BigInt('0'), BigInt('1'), BigInt('0')];
    const YY = md(Y * Y, p), S = md(BigInt('4') * X * YY, p), ZZ = md(Z * Z, p), M = md(BigInt('3') * (X - ZZ) * (X + ZZ), p);
    const X3 = md(M * M - BigInt('2') * S, p); return [X3, md(M * (S - X3) - BigInt('8') * YY * YY, p), md(BigInt('2') * Y * Z, p)]; };
  const add = (P, Q) => { if (!P[2]) return Q; if (!Q[2]) return P;
    const Z1Z1 = md(P[2] * P[2], p), Z2Z2 = md(Q[2] * Q[2], p), U1 = md(P[0] * Z2Z2, p), U2 = md(Q[0] * Z1Z1, p);
    const S1 = md(P[1] * Q[2] * Z2Z2, p), S2 = md(Q[1] * P[2] * Z1Z1, p);
    if (U1 === U2) return S1 === S2 ? dbl(P) : [BigInt('0'), BigInt('1'), BigInt('0')];
    const H = md(U2 - U1, p), R = md(S2 - S1, p), HH = md(H * H, p), HHH = md(H * HH, p), V = md(U1 * HH, p);
    const X3 = md(R * R - HHH - BigInt('2') * V, p); return [X3, md(R * (V - X3) - S1 * HHH, p), md(H * P[2] * Q[2], p)]; };
  const mul = (k, P) => { let R = [BigInt('0'), BigInt('1'), BigInt('0')], Q = [P[0], P[1], BigInt('1')]; while (k > BigInt('0')) { if (k & BigInt('1')) R = add(R, Q); Q = dbl(Q); k >>= BigInt('1'); } return R; };
  const aff = P => { const zi = inv(P[2], p), z2 = md(zi * zi, p); return [md(P[0] * z2, p), md(P[1] * z2 * zi, p)]; };
  const hex = (b, len) => { let s = b.toString(16); while (s.length < len * 2) s = '0' + s; return s; };
  const big = bytes => BigInt('0x' + (bytes.map(b => ((b + 256) % 256).toString(16).padStart(2, '0')).join('') || '0'));
  const bytes = h => { const o = []; for (let i = 0; i < h.length; i += 2) { const v = parseInt(h.substr(i, 2), 16); o.push(v > 127 ? v - 256 : v); } return o; };
  return {
    n, bytes, hex, big,
    pub: d => { const [x, y] = aff(mul(d, G)); return bytes('04' + hex(x, 32) + hex(y, 32)); },
    // ECDSA P-256 / SHA-256. hash = 32 message-hash bytes; kOf(i) gives the i-th secret nonce candidate (bytes).
    sign: (d, hash, kOf) => {
      const z = big(hash);
      for (let i = 0; i < 64; i++) {
        const k = md(big(kOf(i)), n); if (!k) continue;
        const r = md(aff(mul(k, G))[0], n); if (!r) continue;
        const s = md(inv(k, n) * (z + r * d), n); if (!s) continue;
        return bytes(hex(r, 32) + hex(s, 32));
      }
      throw new Error('SIGN');
    }
  };
})();
const b64u_ = b => Utilities.base64EncodeWebSafe(b).replace(/=+$/, '');
const PUSH_HOSTS_ = /^https:\/\/(fcm\.googleapis\.com|android\.googleapis\.com|web\.push\.apple\.com|[a-z0-9.-]+\.push\.services\.mozilla\.com|[a-z0-9.-]+\.notify\.windows\.com)\//;
function vapid_() {
  const props = PropertiesService.getScriptProperties();
  let v = null; try { v = JSON.parse(props.getProperty('VAPID') || 'null'); } catch (e) {}
  if (!v || !v.d) {
    const seed = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, Utilities.getUuid() + Utilities.getUuid() + Utilities.getUuid() + Date.now());
    const d = P256_.big(seed) % (P256_.n - BigInt(1)) + BigInt(1);
    v = { d: P256_.hex(d, 32) }; v.pub = b64u_(P256_.pub(d));
    props.setProperty('VAPID', JSON.stringify(v));
  }
  return v;
}
// signed VAPID token for one push service (kept 11 hours, so signing runs rarely)
function vapidAuth_(aud) {
  const cache = CacheService.getScriptCache(), ck = 'vapid:' + aud, hit = cache.get(ck);
  if (hit) return hit;
  const v = vapid_(), d = BigInt('0x' + v.d);
  const enc = o => b64u_(Utilities.newBlob(JSON.stringify(o)).getBytes());
  const data = enc({ typ: 'JWT', alg: 'ES256' }) + '.' + enc({ aud: aud, exp: Math.floor(Date.now() / 1000) + 12 * 3600, sub: 'mailto:' + Session.getEffectiveUser().getEmail() });
  const h = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, data, Utilities.Charset.UTF_8);
  const key = P256_.bytes(v.d);
  const sig = P256_.sign(d, h, i => Utilities.computeHmacSha256Signature(h.concat(Utilities.newBlob(String(i)).getBytes()), key));
  const out = 'vapid t=' + data + '.' + b64u_(sig) + ', k=' + v.pub;
  cache.put(ck, out, 11 * 3600);
  return out;
}
function pushSubs_() { try { return JSON.parse(PropertiesService.getScriptProperties().getProperty('PUSH_SUBS') || '[]'); } catch (e) { return []; } }
function setPushSubs_(l) { PropertiesService.getScriptProperties().setProperty('PUSH_SUBS', JSON.stringify(l.slice(-10))); }
// what the phone shows: the last 10 alerts, kept 6 hours in the script cache
function pushMsgs_() { try { return JSON.parse(CacheService.getScriptCache().get('pushmsgs') || '[]'); } catch (e) { return []; } }
function pushSend_(title, body, tag) {
  const subs = pushSubs_(); if (!subs.length) return;
  const msgs = pushMsgs_().concat([{ t: String(title).slice(0, 80), b: String(body || '').slice(0, 160), tag: String(tag || ''), at: Date.now() }]).slice(-10);
  CacheService.getScriptCache().put('pushmsgs', JSON.stringify(msgs), 21600);
  const reqs = subs.map(s => ({ url: s.e, method: 'post', payload: '', muteHttpExceptions: true, followRedirects: false,
    headers: { Authorization: vapidAuth_(s.e.match(/^https:\/\/[^/]+/)[0]), TTL: '86400', Urgency: 'high' } }));
  let res = []; try { res = UrlFetchApp.fetchAll(reqs); } catch (e) { return; }
  const gone = subs.filter((s, i) => res[i] && [404, 410].indexOf(res[i].getResponseCode()) >= 0);
  if (gone.length) { const lock = LockService.getScriptLock(); lock.waitLock(10000); try { setPushSubs_(pushSubs_().filter(s => !gone.some(g => g.e === s.e))); } finally { lock.releaseLock(); } }
}
function pushDb_() {
  return {
    pub: () => vapid_().pub,
    add: e => {
      if (typeof e !== 'string' || e.length > 1000 || !PUSH_HOSTS_.test(e)) throw new Error('PUSHURL');
      const k = sha_(Utilities.getUuid() + Utilities.getUuid());
      const lock = LockService.getScriptLock(); lock.waitLock(10000);
      try { setPushSubs_(pushSubs_().filter(s => s.e !== e).concat([{ e: e, h: sha_(k), t: Date.now() }])); } finally { lock.releaseLock(); }
      return k;
    },
    del: e => { const lock = LockService.getScriptLock(); lock.waitLock(10000); try { setPushSubs_(e === '*' ? [] : pushSubs_().filter(s => s.e !== e)); } finally { lock.releaseLock(); } },
    count: () => pushSubs_().length,
    send: pushSend_,
    peek: (k, since) => { const h = sha_(String(k || '')); if (!pushSubs_().some(s => s.h === h)) throw new Error('KEY'); return pushMsgs_().filter(m => m.at > (Number(since) || 0)); }
  };
}

/* Functions the website calls (google.script.run) */
// Only the public projection may be stored here. Never return the private config.
function publicCatalogue_(snapshot, stats) {
  // A build supplies a version of its embedded public-only snapshot. Old
  // clients and clients with changed data always receive the full catalogue.
  const response = entry => snapshot && entry.version === snapshot ? { unchanged: snapshot } : entry.data;
  const start = Date.now(), cache = CacheService.getScriptCache();
  const key = 'public-v2:' + Math.floor((start + 330 * 60000) / 86400000);
  let revision;
  try {
    const hit = cache.getAll(['publicRev', key]);
    if (stats && stats.phases) stats.phases.cache = Date.now()-start;
    // Missing generation = cold or evicted. Never use a stale entry after eviction.
    revision = hit.publicRev;
    if (revision && hit[key]) {
      const entry = JSON.parse(hit[key]);
      if (entry.rev === revision) {
        if (stats) { stats.hit = true; stats.ms = Date.now() - start; }
        return response(entry);
      }
    }
    if (!revision) {
      revision = Utilities.getUuid();
      cache.put('publicRev', revision, 21600);
    }
  } catch (e) { revision = null; }
  const data = run_('getPublic', [], revision, stats);
  const entry = { rev: revision, data };
  try { entry.version = sha_(JSON.stringify(data)); } catch (e) {}
  // A concurrent settings save rotates publicRev after flush, invalidating old results.
  try {
    if (revision) cache.put(key, JSON.stringify(entry), 1800);
  } catch (e) {}
  if (stats) { stats.hit = false; stats.ms = Date.now() - start; }
  return response(entry);
}
function logWebTiming_(sample, stats, op, batch, retry) {
  // Fixed numeric buckets only. Never log the request, URL, credentials or user input.
  const started = Date.now();
  if (!sample || typeof sample !== 'object') sample = {};
  const timing = {};
  for (const field of ['dns','connect','wait','ttfb','fcp','lcp','catalogue','worker','catalogueCount','catalogueFailures','catalogueMax','navigationCount','ttfbMax','processing','outside','pairCount']) {
    const n = sample[field];
    if (Number.isInteger(n) && n >= 0 && n <= 60000) timing[field] = field === 'worker' ? Number(n > 0) : /Count$|Failures$/.test(field) ? Math.min(n, 999) :
      (field === 'processing' || field === 'outside') ? n : Math.round(n / 100) * 100;
  }
  if (Array.isArray(sample.groups) && sample.groups.length === 6 && sample.groups.every((n,i)=>
      Number.isInteger(n) && n>=0 && n<=(i%2 ? 60000*sample.groups[i-1] : timing.catalogueCount)))
    timing.groups = sample.groups;
  if (Array.isArray(sample.paintBins) && sample.paintBins.length === 24 &&
      sample.paintBins.every(n => Number.isInteger(n) && n >= 0 && n <= 999)) timing.paintBins = sample.paintBins;
  if (Array.isArray(sample.slow) && sample.slow.length === 3 &&
      sample.slow.every((n,i) => Number.isInteger(n) && n >= 0 && n <= (i ? sample.slow[i-1] : timing.catalogueCount)))
    timing.slow = sample.slow;
  if ('ttfb' in timing && !op && !timing.catalogueCount) {
    console.log('public page timing ms', JSON.stringify(timing));
  }
  // Only server measurements contribute to server counters.
  if (op || stats || ('ttfb' in timing && (timing.paintBins || timing.catalogueCount))) {
    let recorded = false;
    try { recorded = recordSpeed_('ttfb' in timing ? timing : {}, stats, started, op, batch, retry); } catch (ignored) {}
    return recorded;
  }
}
// Cache a complete snapshot rather than deltas, so a failed checkpoint cannot double count.
function speedBuffer_(props, now) {
  let buffer;
  try {
    const cached = CacheService.getScriptCache().get('speedBuffer1');
    if (cached) buffer = JSON.parse(cached);
  } catch (ignored) {}
  if (!buffer || !Array.isArray(buffer.rows)) {
    buffer = {rows: JSON.parse(props.getProperty('speedWeek1') || '[]') };
  }
  const today = Math.floor((now + 19800000) / 86400000);
  buffer.rows = buffer.rows.filter(row => row.day <= today && row.day > today - 7);
  return buffer;
}
function speedDays_(props, now) {
  return speedBuffer_(props, now).rows.map(({recent, ...summary}) => summary);
}
function recordSpeed_(sample, stats, started, op, batch, retry) {
  const lock = LockService.getUserLock();
  if (!lock.tryLock(op && (op.failed || op.ms >= 2000) ? 1200 : 100)) return false;
  try {
    const now = Date.now(), day = Math.floor((now + 19800000) / 86400000);
    const props = PropertiesService.getScriptProperties(), buffer = speedBuffer_(props, now);
    const rows = buffer.rows;
    let row = rows.find(item => item.day === day);
    if (!row) {
      row = { day, bins: Array(24).fill(0), calls: 0, failures: 0, total: 0, max: 0, ttfb: 0 };
      rows.unshift(row);
    }
    // A lost acknowledgement may deliver the same frozen batch twice.
    // Keep only the latest 32 one-use numbers, under the same lock and write.
    if (batch != null && 'ttfb' in sample) {
      const previous = rows.find(r => r.recent);
      const recent = previous ? previous.recent : [];
      if (recent.includes(batch)) {
        if (!op) return true;
        sample = {}; // Still count a genuinely new server operation.
      } else {
        if (previous) delete previous.recent;
        row.recent = [batch,...recent.slice(0,31)];
      }
    }
    if (sample.paintBins) sample.paintBins.forEach((n,i) => { row.bins[i] += n; });
    if (sample.catalogueCount && Number.isFinite(sample.catalogue)) {
      if (sample.groups) {
        const groups = row.groups || (row.groups = [0,0,0,0,0,0]);
        sample.groups.forEach((n,i)=>groups[i]+=n);
      }
      if (sample.slow) {
        if (!row.slow) row.slow = [0,0,0];
        sample.slow.forEach((n,i) => { row.slow[i] += n; });
      }
      if (batch != null) {
        const counts = row.sources || (row.sources = [0,0,0]);
        const index = op || retry ? 0 : sample.catalogueFailures || sample.catalogueMax >= 4000 ? 1 : 2;
        counts[index] += sample.catalogueCount;
      }
      row.calls += sample.catalogueCount;
      row.total += sample.catalogueCount * sample.catalogue;
      row.failures += Math.min(sample.catalogueCount, sample.catalogueFailures || 0);
      row.max = Math.max(row.max, sample.catalogueMax || sample.catalogue);
    }
    row.ttfb = Math.max(row.ttfb, sample.ttfbMax || sample.ttfb || 0);
    if (stats) {
      const s = row.server || (row.server = {count:0,hits:0,sheets:0,total:0,max:0,slow:[0,0,0],prep:0});
      s.count++;
      if (stats.hit) s.hits++;
      if (stats.sheet) s.sheets++;
      s.total += stats.ms;
      s.max = Math.max(s.max, stats.ms);
      [2000,4000,6000].forEach((limit,i) => { if (stats.ms >= limit) s.slow[i]++; });
      s.prep += Date.now() - started;
    }
    if (op) {
      const ops = row.ops || (row.ops = {});
      const item = ops[op.name] || (ops[op.name] = [0,0,0,0,0]);
      for (const [slot,limit] of [[5,2000],[6,4000]]) item[slot] = (item[slot] || 0) + Number(op.ms >= limit);
      item[7] = (item[7] || 0) + Number(!!op.randomSample);
      item[8] = (item[8] || 0) + (op.randomSample ? op.ms : 0);
      item[0]++; item[1] += op.ms; item[2] = Math.max(item[2], op.ms);
      if (op.failed) item[3]++;
      if (op.ms >= 6000) item[4]++;
    }
    if (Number.isFinite(sample.processing) && Number.isFinite(sample.outside)) {
      const pair = row.pair || (row.pair = [0,0,0]);
      const count = sample.pairCount || 1;
      pair[0] += count; pair[1] += sample.processing * count; pair[2] += sample.outside * count;
    }
    // Persist each selected sample before acknowledging it. No timer or later
    // visitor is needed to rescue a partial batch from cache eviction.
    const encoded = JSON.stringify(rows);
    props.setProperty('speedWeek1', encoded);
    try { CacheService.getScriptCache().put('speedBuffer1', '{"rows":'+encoded+'}', 21600); }
    catch (ignored) {
      try { CacheService.getScriptCache().remove('speedBuffer1'); } catch (unavailable) {}
    }
    return true;
  } finally { lock.releaseLock(); }
}
function getPublic() { return publicCatalogue_(); }
function createRequest(p) { return run_('createRequest', [p]); }
function getRequest(id, m, k) { return run_('getRequest', [id, m, k]); }
function getFile(id, m, k, w, rev) { return run_('getFile', [id, m, k, w, rev]); }
function custResend(id, m, k, d, rev) { return run_('custResend', [id, m, k, d, rev]); }
function custIssue(id, m, k, t, rev) { return run_('custIssue', [id, m, k, t, rev]); }
function custSign(id, m, k, p) { return run_('custSign', [id, m, k, p]); }
function custPaid(id, m, k, u, proof, rev) { return run_('custPaid', [id, m, k, u, proof, rev]); }
function ownerStatus() { return run_('ownerStatus', []); }
function ownerSetPin(pin) { return run_('ownerSetPin', [pin]); }
function ownerLogin(pin) { return run_('ownerLogin', [pin]); }
function ownerLogout(t) { return run_('ownerLogout', [t]); }
function ownerDevice(t, op) { return run_('ownerDevice', [t, op]); }
function ownerDevLogin() { return run_('ownerDevLogin', []); }
function ownerPing(t) { return run_('ownerPing', [t]); }
function ownerSpeed(t) { return run_('ownerSpeed', [t]); }
function ownerDrive(t, change) { return run_('ownerDrive', [t, change]); }
function ownerLog(t) { return run_('ownerLog', [t]); }
function ownerList(t) { return run_('ownerList', [t]); }
function ownerBoot(t) { return run_('ownerBoot', [t]); }
function ownerFiles(t, id) { return run_('ownerFiles', [t, id]); }
function ownerPoll(t, w) { return run_('ownerPoll', [t, w]); }
function ownerCfg(t) { return run_('ownerCfg', [t]); }
function ownerGet(t, id) { return run_('ownerGet', [t, id]); }
function ownerFile(t, id, f) { return run_('ownerFile', [t, id, f]); }
function ownerAct(t, id, a, p) { return run_('ownerAct', [t, id, a, p]); }
function ownerManage(t, p) { return run_('ownerManage', [t, p]); }
function ownerAddCategory(t, data) { return run_('ownerAddCategory', [t, data]); }
function ownerSaveService(t, s) { return run_('ownerSaveService', [t, s]); }
function ownerDelService(t, id, previous) { return run_('ownerDelService', [t, id, previous]); }
function ownerAddUpdate(t, u) { return run_('ownerAddUpdate', [t, u]); }
function ownerSaveUpdate(t, u) { return run_('ownerSaveUpdate', [t, u]); }
function ownerDelUpdate(t, u, previous) { return run_('ownerDelUpdate', [t, u, previous]); }
function ownerSaveShop(t, s) { return run_('ownerSaveShop', [t, s]); }
function chatStart(p) { return run_('chatStart', [p]); }
function chatGet(id, k, seen) { return run_('chatGet', [id, k, seen]); }
function chatSend(id, k, t) { return run_('chatSend', [id, k, t]); }
function ownerChats(t, peek) { return run_('ownerChats', [t, peek]); }
function ownerChat(t, id, peek) { return run_('ownerChat', [t, id, peek]); }
function ownerChatSend(t, id, x) { return run_('ownerChatSend', [t, id, x]); }
function ownerSaveQuick(t, l) { return run_('ownerSaveQuick', [t, l]); }
function ownerTestEmail(t) { return run_('ownerTestEmail', [t]); }
function visitSlots() { return run_('visitSlots', []); }
function visitReceipt(token) { return run_('visitReceipt', [token]); }
function visitBook(p) { return run_('visitBook', [p]); }
function visitHistory(keys) { return run_('visitHistory', [keys]); }
function visitGet(id, k) { return run_('visitGet', [id, k]); }
function visitCancel(id, k) { return run_('visitCancel', [id, k]); }
function ownerVisits(t, peek) { return run_('ownerVisits', [t, peek]); }
function ownerVisitAct(t, id, a, previous, slot) { return run_('ownerVisitAct', [t, id, a, previous, slot]); }
function ownerSaveDate(t, d) { return run_('ownerSaveDate', [t, d]); }
function ownerDelDate(t, id, previous) { return run_('ownerDelDate', [t, id, previous]); }
function ownerChatDel(t, id) { return run_('ownerChatDel', [t, id]); }
// Editor-only inventory for legacy cleanup review. Never deletes or opens document contents.
// An upload in progress can appear here. Recheck candidates against records before taking action.
function reviewUnlinkedFiles_() {
  const rows = gdb_().all(), requests = new Set(rows.map(r => r.id));
  const signatures = new Set();
  rows.forEach(r => {
    for (const sig of [...(r.voided || []), r.sign]) if (sig && sig.img) signatures.add(sig.img);
  });
  const root = DriveApp.getFolderById(PropertiesService.getScriptProperties().getProperty('ROOT'));
  const dirs = root.getFolders(), candidates = { approvals: [], folders: [] };
  while (dirs.hasNext()) {
    const dir = dirs.next(), name = dir.getName();
    if (dir.isTrashed()) continue;
    if (/^MC-[0-9]+$/.test(name) && !requests.has(name)) candidates.folders.push(dir.getId());
    if (name !== 'approvals') continue;
    const files = dir.getFiles();
    while (files.hasNext()) {
      const file = files.next();
      if (!file.isTrashed() && !signatures.has(file.getId())) candidates.approvals.push(file.getId());
    }
  }
  console.log('Review counts', candidates.approvals.length, candidates.folders.length);
  return candidates;
}

function purgeOld() { return run_('purgeOld', []); }
function ownerPush(t, op, ep) { return run_('ownerPush', [t, op, ep]); }
function pushPeek(k, since) { return run_('pushPeek', [k, since]); }
