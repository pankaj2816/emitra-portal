/* Browser demo storage: same functions as the Google backend, kept in localStorage. */
function mockDb() {
  const K = 'mcc-emitra-v2';
  let D = null;
  try { D = JSON.parse(localStorage.getItem(K) || 'null'); } catch (e) { D = null; }
  const fresh = !D;
  if (!D) D = { cfg: { next: 1001, shop: { name: 'Mohit Cyber Cafe', sub: 'eMitra Kendra', addr: '', phone: '', upi: '', pin: '123456' }, services: seedServices(), updates: [] }, req: {}, files: {}, fseq: 1 };
  const save = () => { try { localStorage.setItem(K, JSON.stringify(D)); } catch (e) { throw new Error('FULL'); } };
  const cp = o => JSON.parse(JSON.stringify(o));
  const TOK = {};
  const db = {
    cfg: () => cp(D.cfg), setCfg: c => { D.cfg = cp(c); save(); },
    get: id => D.req[id] ? cp(D.req[id]) : null,
    all: () => Object.values(D.req).map(cp),
    put: r => { D.req[r.id] = cp(r); save(); },
    del: id => { delete D.req[id]; save(); },
    nextId: () => { const n = D.cfg.next++; save(); return 'MC-' + n; },
    saveFile: (folder, name, type, data) => { const id = 'f' + (D.fseq++); D.files[id] = { folder, type, data }; save(); return id; },
    readFile: id => { const f = D.files[id]; return f ? { type: f.type, data: f.data } : { type: '', data: '' }; },
    fileUrl: () => '',
    trash: folder => { for (const k in D.files) if (D.files[k].folder === folder) delete D.files[k]; save(); },
    hash: s => { let a = 2166136261, b = 5381, c = 7; for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i); a = Math.imul(a ^ x, 16777619) >>> 0; b = (Math.imul(b, 33) ^ x) >>> 0; c = (Math.imul(c, 31) + x) >>> 0; } return [a, b, c].map(v => v.toString(16).padStart(8, '0')).join(''); },
    now: () => Date.now(), locked: () => false, fail: () => {},
    // Demo only: anyone is 'owner' and the PIN is the public demo PIN 123456. The real site checks Google account + hashed PIN on the server.
    isOwner: () => true, hasPin: () => true, checkPin: p => p === D.cfg.shop.pin, setPin: p => { D.cfg.shop.pin = p; save(); },
    newToken: () => { const t = Math.random().toString(36).slice(2); TOK[t] = Date.now(); return t; },
    useToken: t => { if (!TOK[t] || Date.now() - TOK[t] > 15 * 60e3) return false; TOK[t] = Date.now(); return true; },
    dropToken: t => { delete TOK[t]; },
    audit: what => { (D.audit = D.audit || []).unshift({ t: Date.now(), who: 'demo', what }); D.audit = D.audit.slice(0, 50); save(); },
    auditList: () => cp(D.audit || [])
  };
  return { db, fresh };
}
function mockSeed(core) {
  let PIN = '';
  const b64 = s => btoa(unescape(encodeURIComponent(s)));
  const doc = (label, t, c) => ({ label, name: t.toLowerCase().replace(/ /g, '-') + '.svg', type: 'image/svg+xml', data: 'data:image/svg+xml;base64,' + b64(`<svg xmlns="http://www.w3.org/2000/svg" width="420" height="270"><rect width="420" height="270" rx="16" fill="#fff"/><rect width="420" height="54" rx="16" fill="${c}"/><rect y="38" width="420" height="16" fill="${c}"/><text x="20" y="36" font-family="sans-serif" font-size="22" font-weight="700" fill="#fff">${t}</text><rect x="20" y="76" width="96" height="120" rx="8" fill="#e9dfe3"/><circle cx="68" cy="118" r="22" fill="#c9b5bd"/><rect x="40" y="148" width="56" height="34" rx="14" fill="#c9b5bd"/><g fill="#d8cbd0"><rect x="136" y="84" width="230" height="14" rx="7"/><rect x="136" y="112" width="180" height="14" rx="7"/><rect x="136" y="140" width="210" height="14" rx="7"/><rect x="136" y="168" width="140" height="14" rx="7"/></g><text x="20" y="246" font-family="sans-serif" font-size="16" fill="#999">SAMPLE DOCUMENT</text></svg>`) });
  const sig = () => { const c = document.createElement('canvas'); c.width = 300; c.height = 100; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 100); x.strokeStyle = '#1d1250'; x.lineWidth = 3; x.beginPath(); x.moveTo(20, 60); for (let i = 0; i < 24; i++) x.lineTo(20 + i * 11, 60 + Math.sin(i * .9) * 22); x.stroke(); return c.toDataURL('image/png'); };
  const ct = 'Sample consent';
  PIN = core.ownerLogin('123456');
  const a = core.createRequest({ svc: 'college', name: 'Pooja Saini', mobile: '9000000003', note: 'B.A. first year', consent: true, consentText: ct, docs: [doc('10th marksheet', '10th Marksheet', '#2f6f8f'), doc('12th marksheet', '12th Marksheet', '#2f6f8f'), doc('Passport size photo', 'Photo', '#555'), doc('Signature', 'Signature', '#555'), doc('Jan Aadhaar card', 'Jan Aadhaar', '#b5541c')] }).id;
  core.ownerAct(PIN, a, 'preview', { form: { 'Student name': 'Pooja Saini', 'Course': 'B.A. Part 1', 'Category': 'OBC' } });
  core.custSign(a, '9000000003', { name: 'Pooja Saini', ok: true, img: sig(), consentText: ct });
  core.custPaid(a, '9000000003', '634512987001');
  core.ownerAct(PIN, a, 'confirmPay'); core.ownerAct(PIN, a, 'submitted', { appNo: 'CLG/2026/58841' });
  core.createRequest({ svc: 'pan', name: 'Rahul Meena', mobile: '9000000002', note: 'Name spelling is wrong on PAN', consent: true, consentText: ct, docs: [doc('Aadhaar card', 'Aadhaar', '#b5541c'), doc('Passport size photo', 'Photo', '#555'), doc('Signature', 'Signature', '#555')] });
  const c = core.createRequest({ svc: 'aadhaar', name: 'Sunita Sharma', mobile: '9000000001', note: 'Address change after shifting house', consent: true, consentText: ct, docs: [doc('Aadhaar card', 'Aadhaar', '#b5541c'), doc('Proof of address (bill or bank passbook)', 'Bank Passbook', '#2f6f8f')] }).id;
  core.ownerAct(PIN, c, 'preview', { form: { 'Aadhaar number': 'XXXX XXXX 4821', 'Full name': 'Sunita Sharma', 'Father / husband name': 'Ramesh Sharma', 'Date of birth': '12-08-1988', 'New address': 'House 14, Gandhi Nagar, Ward 7', 'Mobile': '9000000001' }, msg: 'Please check the new address carefully.' });
  const d = new Date();
  core.ownerAddUpdate(PIN, { date: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), en: 'Sample notice: the owner can post new form dates and shop timings here.', hi: 'नमूना सूचना: संचालक यहाँ नए फॉर्म की तारीखें और दुकान का समय डाल सकते हैं।' });
}
