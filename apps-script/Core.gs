/* eMitra portal: shared business logic.
   Runs inside Google Apps Script (real site, storage = Google Sheet + Drive)
   and in the browser demo (storage = localStorage). `db` is the storage adapter. */
function seedServices() {
  const sv = (id, en, hi, fee, docs, fields) => ({
    id, en, hi, fee, active: true, fields,
    docs: docs.map(d => { const opt = d[0] === '?'; const [e, h] = d.replace(/^\?/, '').split('|'); return { en: e.trim(), hi: (h || '').trim(), opt }; })
  });
  return [
    sv('aadhaar', 'Aadhaar update (address, name, DOB)', 'आधार अपडेट (पता, नाम, जन्मतिथि)', 100, ['Aadhaar card|आधार कार्ड', 'Proof of address (bill or bank passbook)|पते का प्रमाण (बिल या बैंक पासबुक)', '?Proof of date of birth|जन्मतिथि का प्रमाण'], ['Aadhaar number', 'Full name', 'Father / husband name', 'Date of birth', 'New address', 'Mobile']),
    sv('pan', 'PAN card, new or correction', 'पैन कार्ड, नया या सुधार', 150, ['Aadhaar card|आधार कार्ड', 'Passport size photo|पासपोर्ट साइज़ फोटो', 'Signature|हस्ताक्षर'], ['Name as on Aadhaar', 'Father name', 'Date of birth', 'Mobile', 'Email']),
    sv('college', 'College admission form', 'कॉलेज प्रवेश फॉर्म', 100, ['10th marksheet|10वीं की मार्कशीट', '12th marksheet|12वीं की मार्कशीट', 'Passport size photo|पासपोर्ट साइज़ फोटो', 'Signature|हस्ताक्षर', 'Jan Aadhaar card|जन आधार कार्ड', '?Caste certificate|जाति प्रमाण पत्र'], ['Student name', 'Father name', 'Mother name', 'Date of birth', 'Course', 'Subjects', 'Category', 'Jan Aadhaar number']),
    sv('janaadhaar', 'Jan Aadhaar, new or update', 'जन आधार, नया या अपडेट', 50, ['Aadhaar of all family members|परिवार के सभी सदस्यों का आधार', 'Bank passbook|बैंक पासबुक', '?Ration card|राशन कार्ड'], ['Head of family', 'Family members', 'Bank account number', 'IFSC']),
    sv('caste', 'Caste certificate', 'जाति प्रमाण पत्र', 70, ['Aadhaar card|आधार कार्ड', 'Jan Aadhaar card|जन आधार कार्ड', "?Father's caste certificate|पिता का जाति प्रमाण पत्र", 'Self declaration|स्व-घोषणा पत्र'], ['Applicant name', 'Father name', 'Caste', 'Address']),
    sv('income', 'Income certificate', 'आय प्रमाण पत्र', 70, ['Aadhaar card|आधार कार्ड', 'Jan Aadhaar card|जन आधार कार्ड', 'Self declaration of income|आय का स्व-घोषणा पत्र'], ['Applicant name', 'Father name', 'Annual income', 'Address']),
    sv('domicile', 'Domicile (Mool Niwas) certificate', 'मूल निवास प्रमाण पत्र', 70, ['Aadhaar card|आधार कार्ड', 'Jan Aadhaar card|जन आधार कार्ड', '?School certificate|स्कूल प्रमाण पत्र'], ['Applicant name', 'Father name', 'Address', 'Years living in Rajasthan']),
    sv('scholarship', 'Scholarship form', 'छात्रवृत्ति फॉर्म', 100, ['Previous year marksheet|पिछले साल की मार्कशीट', 'Fee receipt|फीस रसीद', 'Income certificate|आय प्रमाण पत्र', 'Bank passbook|बैंक पासबुक', 'Jan Aadhaar card|जन आधार कार्ड'], ['Student name', 'Institute', 'Course', 'Annual family income', 'Bank account number']),
    sv('exam', 'Job or exam form (RPSC, RSSB)', 'भर्ती या परीक्षा फॉर्म (RPSC, RSSB)', 100, ['Passport size photo|पासपोर्ट साइज़ फोटो', 'Signature|हस्ताक्षर', '10th marksheet|10वीं की मार्कशीट', '?Other qualification|अन्य योग्यता', '?Caste certificate|जाति प्रमाण पत्र'], ['Candidate name', 'Exam / post', 'SSO ID', 'Category', 'Exam centre choice']),
    sv('bill', 'Electricity or water bill payment', 'बिजली या पानी बिल भुगतान', 20, ['Last bill or K number|पिछला बिल या K नंबर'], ['K number / account number', 'Amount'])
  ];
}

function makeCore(db) {
  const KEEP_DAYS = 30;
  const T = (s, n) => String(s == null ? '' : s).trim().slice(0, n || 300);
  const E = m => { throw new Error(m); };
  // Owner check happens only here, on the server, on every call: the shop's Google account (real site) + a login session.
  // The PIN is sent once at login, checked against a hash, and swapped for a session that ends after 15 minutes without use.
  const owner = tok => { if (!db.isOwner()) E('NOTOWNER'); if (!db.useToken(String(tok || ''))) E('SESSION'); };
  const au = what => { try { db.audit(what); } catch (e) {} };
  const cust = (id, mobile) => {
    const r = db.get(T(id, 20).toUpperCase().replace(/\s/g, ''));
    if (!r || r.mobile !== T(mobile, 10)) E('NOTFOUND');
    return r;
  };
  const mark = (r, s, by) => { r.status = s; r.log.push({ t: db.now(), s, by }); if (s === 'done') r.doneAt = db.now(); };
  const code = r => {
    const h = db.hash(JSON.stringify([r.id, r.svc, r.name, r.mobile, r.form, r.fee, r.preview ? r.preview.name : '', r.sign ? r.sign.name : '', r.sign ? r.sign.at : '', r.sign ? r.sign.img : ''])).slice(0, 12).toUpperCase();
    return h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12);
  };
  const files = (r, list) => (list || []).slice(0, 12).map(d => {
    if (!d || !/^data:[\w.+-]+\/[\w.+-]+;base64,/.test(d.data || '')) E('FILE');
    if (d.data.length > 2.2e6) E('BIG');
    const name = T(d.name, 120), type = T(d.type, 80);
    return { label: T(d.label, 120), name, type, id: db.saveFile(r.id, name, type, d.data) };
  });
  const svcName = id => { const s = db.cfg().services.find(x => x.id === id); return s ? { en: s.en, hi: s.hi } : { en: id, hi: '' }; };
  const pubShop = () => { const s = db.cfg().shop; return { name: s.name, sub: s.sub, addr: s.addr, phone: s.phone, upi: s.upi }; };
  const forCustomer = r => ({
    id: r.id, svc: r.svc, svcName: svcName(r.svc), name: r.name, mobile: r.mobile, status: r.status, created: r.created, fee: r.fee,
    form: r.form, msg: r.msg, appNo: r.appNo, purged: !!r.purged,
    docs: r.docs.map(d => ({ label: d.label, name: d.name })),
    preview: r.preview ? { name: r.preview.name } : null, receipt: r.receipt ? { name: r.receipt.name } : null,
    sign: r.sign ? { name: r.sign.name, at: r.sign.at } : null,
    sigImg: r.sign && r.sign.img ? db.readFile(r.sign.img).data : '',
    ack: r.ack, ackOk: !!r.ack && code(r) === r.ack.code, pay: r.pay,
    voided: (r.voided || []).map(v => ({ code: v.code, name: v.name, at: v.at, why: v.why }))
  });
  const forOwner = r => Object.assign(forCustomer(r), {
    note: r.note, log: r.log, consent: r.consent,
    docs: r.docs.map(d => ({ label: d.label, name: d.name, type: d.type, id: d.id, url: db.fileUrl(d.id) })),
    preview: r.preview ? Object.assign({ url: db.fileUrl(r.preview.id) }, r.preview) : null,
    receipt: r.receipt ? Object.assign({ url: db.fileUrl(r.receipt.id) }, r.receipt) : null
  });

  const api = {
    getPublic() { const c = db.cfg(); return { shop: pubShop(), services: c.services.filter(s => s.active), updates: c.updates.slice(0, 5) }; },

    createRequest(p) {
      p = p || {};
      const s = db.cfg().services.find(x => x.id === p.svc && x.active) || E('SERVICE');
      const name = T(p.name, 80), mobile = T(p.mobile, 10);
      if (!name || !/^[6-9]\d{9}$/.test(mobile)) E('DETAILS');
      if (!p.consent) E('CONSENT');
      const r = { id: db.nextId(), svc: s.id, name, mobile, note: T(p.note, 500), consent: { text: T(p.consentText, 400), at: db.now() },
        docs: [], status: 'new', created: db.now(), fee: Number(s.fee) || 0, form: {}, preview: null, msg: '', sign: null, ack: null,
        pay: null, appNo: '', receipt: null, voided: [], log: [] };
      r.docs = files(r, p.docs);
      if (r.docs.length < s.docs.filter(d => !d.opt).length) E('DOCS');
      mark(r, 'new', 'customer');
      db.put(r);
      return { id: r.id };
    },
    getRequest(id, m) { return forCustomer(cust(id, m)); },
    getFile(id, m, which) {
      const r = cust(id, m), f = which === 'receipt' ? r.receipt : r.preview;
      if (!f) E('NOTFOUND');
      return Object.assign({ name: f.name }, db.readFile(f.id));
    },
    custResend(id, m, docs) {
      const r = cust(id, m); if (r.status !== 'correction') E('STATE');
      files(r, docs).forEach(d => { const j = r.docs.findIndex(x => x.label === d.label); if (j >= 0) r.docs[j] = d; else r.docs.push(d); });
      r.msg = ''; mark(r, 'new', 'customer'); db.put(r); return forCustomer(r);
    },
    custIssue(id, m, text) {
      const r = cust(id, m); if (r.status !== 'preview') E('STATE');
      const t = T(text, 500) || E('MSG');
      r.note = (r.note ? r.note + '\n' : '') + 'Customer asked to change: ' + t;
      mark(r, 'review', 'customer'); db.put(r); return forCustomer(r);
    },
    custSign(id, m, p) {
      const r = cust(id, m); if (r.status !== 'preview') E('STATE');
      p = p || {};
      const n = T(p.name, 80);
      if (!n || !p.ok || !/^data:image\/(png|jpeg);base64,/.test(p.img || '') || p.img.length > 6e5) E('SIGN');
      const at = db.now();
      r.sign = { name: n, at, img: db.saveFile('approvals', r.id + '-' + at + '.png', 'image/png', p.img) };
      r.ack = { code: '', id: r.id, svcName: svcName(r.svc), name: r.name, mobile: r.mobile, form: JSON.parse(JSON.stringify(r.form)), fee: r.fee,
        preview: r.preview ? r.preview.name : '', consent: T(p.consentText, 400), signName: n, at, shop: db.cfg().shop.name };
      r.ack.code = code(r);
      mark(r, 'signed', 'customer');
      if (r.pay) mark(r, 'paid', 'customer');
      db.put(r); return forCustomer(r);
    },
    custPaid(id, m, utr) {
      const r = cust(id, m); if (r.status !== 'signed') E('STATE');
      if (!/^\d{12}$/.test(T(utr, 12))) E('UTR');
      r.pay = { utr: T(utr, 12), at: db.now(), mode: 'upi', ok: false };
      mark(r, 'paid', 'customer'); db.put(r); return forCustomer(r);
    },

    ownerStatus() { return { isOwner: db.isOwner(), hasPin: db.hasPin() }; },
    ownerSetPin(pin) { if (!db.isOwner()) E('NOTOWNER'); if (db.hasPin()) E('STATE'); if (!/^\d{6,10}$/.test(String(pin))) E('PINFMT'); db.setPin(String(pin)); au('PIN created, logged in'); return db.newToken(); },
    ownerLogin(pin) {
      if (!db.isOwner()) E('NOTOWNER');
      if (db.locked()) { au('Login blocked (too many wrong PINs)'); E('LOCKED'); }
      if (!db.checkPin(String(pin || ''))) { db.fail(); au('Wrong PIN'); E('PIN'); }
      au('Logged in'); return db.newToken();
    },
    ownerLogout(tok) { db.dropToken(String(tok || '')); au('Logged out'); return true; },
    ownerLog(tok) { owner(tok); return db.auditList(); },
    ownerList(pin) {
      owner(pin);
      return db.all().map(r => ({ id: r.id, name: r.name, mobile: r.mobile, svc: r.svc, svcName: svcName(r.svc), status: r.status, created: r.created, fee: r.fee, paid: !!(r.pay && r.pay.ok), payAt: r.pay ? r.pay.at : 0 })).sort((a, b) => b.created - a.created);
    },
    ownerCfg(pin) { owner(pin); const c = db.cfg(); return { shop: pubShop(), services: c.services, updates: c.updates }; },
    ownerGet(pin, id) { owner(pin); return forOwner(db.get(id) || E('NOTFOUND')); },
    ownerFile(pin, id, fid) {
      owner(pin);
      const r = db.get(id) || E('NOTFOUND');
      const f = [...r.docs, r.preview, r.receipt].filter(Boolean).find(x => x.id && x.id === fid) || E('NOTFOUND');
      return Object.assign({ name: f.name }, db.readFile(f.id));
    },
    ownerAct(pin, id, a, p) {
      owner(pin);
      const r = db.get(id) || E('NOTFOUND'), st = r.status;
      p = p || {};
      const can = (...s) => s.includes(st) || E('STATE');
      const grab = () => {
        if (p.form) { const o = {}; Object.keys(p.form).slice(0, 40).forEach(k => { o[T(k, 80)] = T(p.form[k], 300); }); r.form = o; }
        if (p.fee !== undefined && p.fee !== '' && !isNaN(p.fee)) r.fee = Math.max(0, Number(p.fee));
      };
      const editing = ['new', 'review', 'correction', 'preview'];
      switch (a) {
        case 'draft': can(...editing); grab(); if (st === 'new') mark(r, 'review', 'owner'); break;
        case 'preview': can(...editing); grab(); r.msg = T(p.msg, 500); mark(r, 'preview', 'owner'); break;
        case 'fix': can(...editing); grab(); r.msg = T(p.msg, 500) || E('MSG'); mark(r, 'correction', 'owner'); break;
        case 'previewFile': can(...editing); grab(); r.preview = files(r, [p.file])[0]; break;
        case 'confirmPay': can('paid'); r.pay.ok = true; r.log.push({ t: db.now(), s: 'paid', by: 'owner' }); break;
        case 'cash': can('signed'); r.pay = { utr: 'CASH', at: db.now(), mode: 'cash', ok: true }; mark(r, 'paid', 'owner'); break;
        case 'submitted': can('paid'); if (!r.pay || !r.pay.ok) E('PAY'); r.appNo = T(p.appNo, 60); mark(r, 'submitted', 'owner'); break;
        case 'receipt': can('submitted', 'done'); r.receipt = files(r, [p.file])[0]; break;
        case 'done': can('submitted'); if (p.msg) r.msg = T(p.msg, 500); mark(r, 'done', 'owner'); break;
        case 'reopen': {
          can('signed', 'paid');
          const why = T(p.why, 300) || E('MSG');
          (r.voided = r.voided || []).push({ code: r.ack && r.ack.code, name: r.sign && r.sign.name, at: db.now(), why });
          r.sign = null; r.ack = null; r.msg = why; mark(r, 'review', 'owner'); break;
        }
        case 'delete': db.trash(r.id); db.del(r.id); au('Deleted ' + r.id); return null;
        default: E('ACTION');
      }
      au(a + ' ' + r.id); db.put(r); return forOwner(r);
    },
    ownerSaveService(pin, s) {
      owner(pin); s = s || {};
      const c = db.cfg();
      const o = { id: T(s.id, 40) || ('s' + db.now().toString(36)), en: T(s.en, 120) || E('NAME'), hi: T(s.hi, 120), fee: Math.max(0, Number(s.fee) || 0), active: !!s.active, cat: ['id', 'cert', 'edu', 'bill', 'other'].includes(s.cat) ? s.cat : 'other',
        docs: (s.docs || []).slice(0, 20).map(d => ({ en: T(d.en, 120), hi: T(d.hi, 120), opt: !!d.opt })).filter(d => d.en),
        fields: (s.fields || []).slice(0, 30).map(f => T(f, 80)).filter(Boolean) };
      const i = c.services.findIndex(x => x.id === o.id);
      if (i >= 0) c.services[i] = o; else c.services.push(o);
      au('Saved service: ' + o.en); db.setCfg(c); return c.services;
    },
    ownerDelService(pin, sid) { owner(pin); const c = db.cfg(); c.services = c.services.filter(s => s.id !== sid); au('Deleted service ' + sid); db.setCfg(c); return c.services; },
    ownerSaveUpdate(pin, u) {
      owner(pin); u = u || {};
      const c = db.cfg(); const en = T(u.en, 300) || E('MSG');
      const old = u.id ? c.updates.find(x => String(x.id) === String(u.id)) : null;
      if (old) Object.assign(old, { en, hi: T(u.hi, 300), date: T(u.date, 20) || old.date });
      else { c.updates.unshift({ id: db.now(), date: T(u.date, 20), en, hi: T(u.hi, 300) }); c.updates = c.updates.slice(0, 20); }
      au('Saved update'); db.setCfg(c); return c.updates;
    },
    ownerAddUpdate(pin, u) { return api.ownerSaveUpdate(pin, Object.assign({}, u, { id: '' })); },
    ownerDelUpdate(pin, uid) { owner(pin); const c = db.cfg(); c.updates = c.updates.filter(u => String(u.id) !== String(uid)); au('Removed update'); db.setCfg(c); return c.updates; },
    ownerSaveShop(pin, s) {
      owner(pin); s = s || {};
      const c = db.cfg();
      Object.assign(c.shop, { name: T(s.name, 80) || c.shop.name, sub: T(s.sub, 80), addr: T(s.addr, 200), phone: T(s.phone, 20), upi: T(s.upi, 80) });
      if (s.newPin) { if (!/^\d{6,10}$/.test(String(s.newPin))) E('PINFMT'); db.setPin(String(s.newPin)); au('PIN changed'); }
      au('Saved settings'); db.setCfg(c); return pubShop();
    },
    /* Runs daily: deletes documents 30 days after a job is completed. The approval copy and signature are kept. */
    purgeOld() {
      const cut = db.now() - KEEP_DAYS * 864e5; let n = 0;
      db.all().forEach(r => {
        if (r.status === 'done' && r.doneAt && r.doneAt < cut && !r.purged) {
          db.trash(r.id);
          r.docs = r.docs.map(d => ({ label: d.label, name: d.name, id: '' })); r.preview = r.preview ? { name: r.preview.name, id: '' } : null; r.receipt = r.receipt ? { name: r.receipt.name, id: '' } : null; r.purged = true;
          r.log.push({ t: db.now(), s: 'done', by: 'auto-delete' }); db.put(r); n++;
        }
      });
      return n;
    }
  };
  return api;
}
