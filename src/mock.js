/* Browser demo storage: same functions as the Google backend, kept in localStorage. */
function mockDb() {
  const K = 'mcc-emitra-v2';
  let D = null;
  try { D = JSON.parse(localStorage.getItem(K) || 'null'); } catch (e) { D = null; }
  const fresh = !D;
  if (!D) D = { cfg: { next: 1001, shop: { name: 'Sugam Seva', sub: 'eMitra Kendra', addr: '', phone: '', upi: '', pin: '123456', hours: { on: true, open: '10:00', close: '19:00', days: [1, 2, 3, 4, 5, 6], msg: '' }, visits: { on: true, slot: 30, per: 2, ahead: 7 }, review: '' }, services: seedServices(), updates: [] }, req: {}, files: {}, fseq: 1 };
  const save = () => { try { localStorage.setItem(K, JSON.stringify(D)); } catch (e) { throw new Error('FULL'); } };
  const cp = o => JSON.parse(JSON.stringify(o));
  const TOK = {}, TRY = {};
  const db = {
    driveStaff: () => D.staff || [],
    setDriveStaff: emails => { D.staff=emails; save(); },
    driveHealth: () => ({folder:true,sheet:true,space:true,worker:true}),
    cfg: () => cp(D.cfg), setCfg: c => { D.cfg = cp(c); save(); },
    get: id => D.req[id] ? cp(D.req[id]) : null,
    bySubmission: hash => cp(Object.values(D.req).find(r => r.submission === hash) || null),
    all: () => Object.values(D.req).map(cp),
    put: r => { D.req[r.id] = cp(r); save(); },
    del: id => { delete D.req[id]; save(); },
    nextId: () => { const n = D.cfg.next++; save(); return 'MC-' + n; },
    saveFile: (folder, name, type, data) => { const id = 'f' + (D.fseq++); D.files[id] = { folder, type, data }; save(); return id; },
    readFile: id => { const f = D.files[id]; return f ? { type: f.type, data: f.data } : { type: '', data: '' }; },
    fileUrl: () => '',
    trash: folder => { for (const k in D.files) if (D.files[k].folder === folder) delete D.files[k]; save(); },
    hash: s => { let a = 2166136261, b = 5381, c = 7; for (let i = 0; i < s.length; i++) { const x = s.charCodeAt(i); a = Math.imul(a ^ x, 16777619) >>> 0; b = (Math.imul(b, 33) ^ x) >>> 0; c = (Math.imul(c, 31) + x) >>> 0; } return [a, b, c].map(v => v.toString(16).padStart(8, '0')).join(''); },
    deferApproval: (id, file) => { (D.pendingApprovals ||= {})[file] = id; save(); },
    pendingApprovals: () => Object.entries(D.pendingApprovals || {}).map(([file,id]) => ({ file,id })),
    clearApproval: file => { delete D.pendingApprovals[file]; save(); },
    dropFile: id => { delete D.files[id]; save(); },
    rand: () => { const a = new Uint32Array(4); crypto.getRandomValues(a); return Array.from(a).join('-'); },
    tx: fn => fn(),
    tries: k => (TRY[k] && Date.now() - TRY[k].t < 3600e3) ? TRY[k].n : 0,
    bump: k => { const o = TRY[k] && Date.now() - TRY[k].t < 3600e3 ? TRY[k] : { n: 0, t: Date.now() }; o.n++; TRY[k] = o; },
    now: () => Date.now(), locked: () => false, fail: () => {}, okLogin: () => {},
    // Demo only: anyone is 'owner' and the PIN is the public demo PIN 123456. The real site checks Google account + hashed PIN on the server.
    isOwner: () => true, hasPin: () => true, checkPin: p => p === D.cfg.shop.pin, setPin: p => { D.cfg.shop.pin = p; for (const t in TOK) delete TOK[t]; save(); },
    newToken: () => { const t = Math.random().toString(36).slice(2); TOK[t] = Date.now(); return t; },
    useToken: (t, peek) => { if (!TOK[t] || Date.now() - TOK[t] > 15 * 60e3) return false; if (!peek) TOK[t] = Date.now(); return true; },
    chatGet: id => D.chats && D.chats[id] ? cp(D.chats[id]) : null,
    chatAll: () => Object.values(D.chats || {}).map(cp),
    chatPut: c => { (D.chats = D.chats || {})[c.id] = cp(c); save(); },
    chatDel: id => { if (D.chats) delete D.chats[id]; save(); },
    visitGet: id => D.visits && D.visits[id] ? cp(D.visits[id]) : null,
    visitAll: () => Object.values(D.visits || {}).map(cp),
    visitPut: v => { (D.visits = D.visits || {})[v.id] = cp(v); save(); },
    visitDel: id => { if (D.visits) delete D.visits[id]; save(); },
    dropToken: t => { delete TOK[t]; },
    // Demo: no email is really sent; alerts are only listed here
    mailTo: () => 'demo (no email is sent)',
    notify: (subject, body) => { (D.mails = D.mails || []).unshift({ t: Date.now(), subject, body }); D.mails = D.mails.slice(0, 20); save(); },
    audit: what => { (D.audit = D.audit || []).unshift({ t: Date.now(), who: 'demo', what }); D.audit = D.audit.slice(0, 50); save(); },
    auditList: () => cp(D.audit || [])
  };
  return { db, fresh };
}
function mockSeed(core) {
  let PIN = '';
  const doc = (label, t, c) => {
    const k = document.createElement('canvas'); k.width = 420; k.height = 270; const x = k.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, 420, 270); x.fillStyle = c; x.fillRect(0, 0, 420, 54);
    x.fillStyle = '#fff'; x.font = 'bold 22px sans-serif'; x.fillText(t, 20, 36);
    x.fillStyle = '#e9dfe3'; x.fillRect(20, 76, 96, 120); x.fillStyle = '#d8cbd0'; [[84, 230], [112, 180], [140, 210], [168, 140]].forEach(([y, w]) => x.fillRect(136, y, w, 14));
    x.fillStyle = '#999'; x.font = '16px sans-serif'; x.fillText('SAMPLE DOCUMENT', 20, 246);
    return { label, name: t.toLowerCase().replace(/ /g, '-') + '.png', type: 'image/png', data: k.toDataURL('image/png') };
  };
  const sig = () => { const c = document.createElement('canvas'); c.width = 300; c.height = 100; const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, 300, 100); x.strokeStyle = '#1d1250'; x.lineWidth = 3; x.beginPath(); x.moveTo(20, 60); for (let i = 0; i < 24; i++) x.lineTo(20 + i * 11, 60 + Math.sin(i * .9) * 22); x.stroke(); return c.toDataURL('image/png'); };
  const ct = 'Sample consent';
  PIN = core.ownerLogin('123456');
  const advance = (id, mobile, key, utr) => { const rev = core.custPaid(id, mobile, key, utr, null, core.ownerGet(PIN, id).rev).rev; core.ownerAct(PIN, id, 'advOk', { rev }); };
  const ra = core.createRequest({ svc: 'college', name: 'Pooja Saini', mobile: '9000000003', note: 'B.A. first year', consent: true, consentText: ct, docs: [doc('10th marksheet', '10th Marksheet', '#2f6f8f'), doc('12th marksheet', '12th Marksheet', '#2f6f8f'), doc('Passport size photo', 'Photo', '#555'), doc('Signature', 'Signature', '#555'), doc('Jan Aadhaar card', 'Jan Aadhaar', '#b5541c')] }), a = ra.id;
  advance(a, '9000000003', ra.key, '634512986001');
  core.ownerAct(PIN, a, 'preview', { rev: core.ownerGet(PIN, a).rev, form: { 'Student name': 'Pooja Saini', 'Course': 'B.A. Part 1', 'Category': 'OBC' } });
  core.custSign(a, '9000000003', ra.key, { rev: core.ownerGet(PIN, a).rev, name: 'Pooja Saini', ok: true, img: sig(), consentText: ct });
  core.custPaid(a, '9000000003', ra.key, '634512987001', null, core.ownerGet(PIN, a).rev);
  core.ownerAct(PIN, a, 'confirmPay', { rev: core.ownerGet(PIN, a).rev }); core.ownerAct(PIN, a, 'submitted', { rev: core.ownerGet(PIN, a).rev, appNo: 'CLG/2026/58841' });
  core.createRequest({ svc: 'pan', name: 'Rahul Meena', mobile: '9000000002', note: 'Name spelling is wrong on PAN', consent: true, consentText: ct, docs: [doc('Aadhaar card', 'Aadhaar', '#b5541c'), doc('Passport size photo', 'Photo', '#555'), doc('Signature', 'Signature', '#555')] });
  const rc = core.createRequest({ svc: 'aadhaar', name: 'Sunita Sharma', mobile: '9000000001', note: 'Address change after shifting house', consent: true, consentText: ct, docs: [doc('Aadhaar card', 'Aadhaar', '#b5541c'), doc('Proof of address (bill or bank passbook)', 'Bank Passbook', '#2f6f8f')] }), c = rc.id;
  advance(c, '9000000001', rc.key, '634512986002');
  core.ownerAct(PIN, c, 'preview', { rev: core.ownerGet(PIN, c).rev, form: { 'Aadhaar number': 'XXXX XXXX 4821', 'Full name': 'Sunita Sharma', 'Father / husband name': 'Ramesh Sharma', 'Date of birth': '12-08-1988', 'New address': 'House 14, Gandhi Nagar, Ward 7', 'Mobile': '9000000001' }, msg: 'Please check the new address carefully.' });
  // sample print order (sample prices only)
  core.ownerSaveService(PIN, { en: 'Print documents and photos', hi: 'दस्तावेज़ और फोटो प्रिंट', fee: 0, active: true, cat: 'other', docs: [], fields: [], print: { bw: 5, colour: 10, photo: 20 } });
  const pr = core.getPublic().services.find(s => s.print);
  core.createRequest({ svc: pr.id, name: 'Vikas Jat', mobile: '9000000006', note: 'A4, both sides', consent: true, consentText: ct, docs: [doc('File 1', 'Notes page', '#2f6f8f'), doc('File 2', 'Family photo', '#b5541c')], print: [{ label: 'File 1', type: 'bw', pages: 1, copies: 4 }, { label: 'File 2', type: 'photo', pages: 1, copies: 2 }] });
  const ch = core.chatStart({ name: 'Anil Kumar', mobile: '9000000004', text: 'Namaste, is the shop open on Sunday? I need a caste certificate.' });
  core.ownerChatSend(PIN, ch.id, 'Namaste Anil ji. Yes, open 10 am to 2 pm on Sunday. Please bring your Aadhaar and Jan Aadhaar.');
  core.chatSend(ch.id, ch.key, 'Thank you, I will come.');
  // sample last dates and a sample visit booking
  const dd = n => new Date(Date.now() + 330 * 60e3 + n * 864e5).toISOString().slice(0, 10);
  core.ownerSaveDate(PIN, { en: 'Sample: scholarship form last date', hi: 'नमूना: छात्रवृत्ति फॉर्म की आखिरी तारीख', date: dd(3), svc: 'scholarship' });
  core.ownerSaveDate(PIN, { en: 'Sample: college admission form last date', hi: 'नमूना: कॉलेज प्रवेश फॉर्म की आखिरी तारीख', date: dd(12), svc: 'college' });
  try { const sl = core.visitSlots(), day = sl.days[0]; if (day) core.visitBook({ name: 'Kavita Jain', mobile: '9000000005', date: day.date, time: day.slots[0].t, svc: 'income', note: 'Sample booking' }); } catch (e) {}
  const d = new Date();
  core.ownerAddUpdate(PIN, { date: d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'), en: 'Sample notice: the owner can post new form dates and shop timings here.', hi: 'नमूना सूचना: संचालक यहाँ नए फॉर्म की तारीखें और दुकान का समय डाल सकते हैं।' });
  return { id: c, key: rc.key, mobile: '9000000001' };
}
