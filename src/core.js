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
  const KEEP_DAYS = 30, MAX_LOOKUP_FAILS = 8;
  const MAX_REQ_BYTES = 30e6, MAX_REQ_PER_MOBILE = 5, MAX_REQ_PER_HOUR = 30;   // new requests: total upload size, and per hour
  const T = (s, n) => String(s == null ? '' : s).trim().slice(0, n || 300);
  const E = m => { throw new Error(m); };
  const feeValue = value => {
    const raw = String(value).trim();
    if (!/^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(raw) ||
        !['string','number'].includes(typeof value)) E('FEE');
    const amount = Number(raw.replace(/,/g, ''));
    if (!Number.isFinite(amount) || amount >= 1e13) E('FEE');
    return amount;
  };
  const uniqueId = (prefix, exists) => {
    for (let i = 0; i < 8; i++) {
      const id = prefix + db.hash(db.rand() + ':' + db.now()).slice(0, 16).toUpperCase();
      if (!exists(id)) return id;
    }
    E('BUSY');
  };
  const tx = fn => (db.tx ? db.tx(fn) : fn());   // short write lock; file uploads happen outside it
  let C = null;                                   // config, read once per call
  const cfg = () => C || (C = db.cfg());
  const setCfg = c => { db.setCfg(c); C = c; };
  // Owner check happens only here, on the server, on every call: the shop's Google account (real site) + a login session.
  // peek: background checks (new chat messages) do not keep the login alive, so it still ends after 15 minutes without use
  const owner = (tok, peek) => { if (!db.isOwner()) E('NOTOWNER'); if (!db.useToken(String(tok || ''), peek)) E('SESSION'); };
  const au = what => { try { db.audit(what); } catch (e) {} };
  // Customer access needs request ID + mobile + the 6-digit access code given when the request was sent.
  // Wrong tries are counted per request ID + mobile number; after 8 wrong tries that pair is locked for an hour
  // (counted in a fixed one-hour window). Someone who does not know the customer's mobile cannot lock them out.
  const cust = (id, mobile, key) => {
    id = T(id, 20).toUpperCase().replace(/\s/g, '');
    const k = 'look:' + id + ':' + T(mobile, 10).replace(/\D/g, '');
    if ((db.tries ? db.tries(k) : 0) >= MAX_LOOKUP_FAILS) E('TRIES');
    const r = db.get(id);
    if (!r || r.cleanup || r.mobile !== T(mobile, 10) || (r.key && r.key !== T(key, 10))) { if (db.bump) db.bump(k); E('NOTFOUND'); }
    return r;
  };
  const mark = (r, s, by) => { r.status = s; r.log.push({ t: db.now(), s, by }); if (s === 'done') r.doneAt = db.now(); };
  const code = r => {
    const h = db.hash(JSON.stringify([r.id, r.svc, r.name, r.mobile, r.form, r.fee, r.preview ? r.preview.name : '', r.sign ? r.sign.name : '', r.sign ? r.sign.at : '', r.sign ? r.sign.img : '', ...(r.sign && r.sign.revision != null ? [r.sign.revision, r.preview && r.preview.id] : [])])).slice(0, 12).toUpperCase();
    return h.slice(0, 4) + '-' + h.slice(4, 8) + '-' + h.slice(8, 12);
  };
  // Only photos (JPEG, PNG) and PDF are accepted
  const OKTYPE = /^data:(image\/jpeg|image\/png|application\/pdf);base64,[A-Za-z0-9+/=]+$/;
  const documentList = list => {
    if (list == null) return [];
    if (!Array.isArray(list) || list.length > 20) E('DOCS');
    return list;
  };
  // Print service: no form and no signature. s.print = rupees per page { bw, colour, photo }, 0 = not offered.
  // Each file has pages, copies and a print type. The server works out the total.
  const PRINTS = ['bw', 'colour', 'photo'], FILE_LABEL = /^File ([1-9]|1\d|20)$/;
  const printItems = (list, rates) => {
    if (!Array.isArray(list) || !list.length || list.length > 20) E('PRINT');
    const whole = (v, max) => Number.isInteger(v) && v >= 1 && v <= max ? v : E('PRINT');
    const items = list.map(x => x && FILE_LABEL.test(x.label) && PRINTS.includes(x.type) && rates[x.type] > 0 ?
      { label: x.label, type: x.type, rate: rates[x.type], pages: whole(x.pages, 500), copies: whole(x.copies, 100) } : E('PRINT'));
    if (new Set(items.map(x => x.label)).size !== items.length) E('PRINT');
    return items;
  };
  const printTotal = items => paise(items.reduce((n, x) => n + x.rate * x.pages * x.copies, 0));
  const printMatches = (items, docs) => items.length === docs.length && docs.every(d => items.some(x => x.label === d.label));
  const checkFiles = list => documentList(list).map(d => {
    if (!d || !OKTYPE.test(d.data || '')) E('FILE');
    if (d.data.length > 7e6) E('BIG');   // about 5 MB per file (photos are made smaller in the browser first)
    return d;
  });
  function checkFormats(files, requirements) {
    for (const f of files) {
      const d = requirements.find(x => x.en === T(f.label,120));
      if (!d || !d.kind || d.kind === 'any') continue;
      if ((d.kind === 'pdf') !== f.data.startsWith('data:application/pdf;')) E('FORMAT');
    }
  }
  const saveFiles = (rid, list, validated = false) => {
    const saved = [];
    try {
      for (const d of validated ? list : checkFiles(list)) {
        const type = d.data.slice(5, d.data.indexOf(';')), name = T(d.name, 120).replace(/[\\/:*?"<>|]/g, '_') || 'file';
        saved.push({ label: T(d.label, 120), name, type, bytes: Math.floor((d.data.length - d.data.indexOf(',') - 1) * 3 / 4), id: db.saveFile(rid, name, type, d.data) });
      }
      return saved;
    } catch (e) { drop(saved); throw e; }
  };
  const drop = list => list.forEach(f => {
    if (f && f.id && db.dropFile) try { db.dropFile(f.id); } catch (e) { console.warn('File cleanup failed'); }
  });
  // A failed flush can follow a successful write. Preserve any files still referenced.
  const discardUncommitted = (id, files) => {
    try {
      const r = db.get(id);
      const refs = r ? [...r.docs, ...(r.voided || []).map(v => ({ id: v.img })), r.preview, r.draft && r.draft.preview, r.receipt, r.pay && r.pay.proof, advProof(r), { id: r.sign && r.sign.img }] : [];
      drop(files.filter(f => !refs.some(x => x && x.id === f.id)));
    } catch (e) { console.warn('Could not verify file references'); }
  };
  // Only signatures created by a failed operation can enter this queue.
  // A lost acknowledgement can leave a perfectly valid signed row.
  const checkApproval = (id, file, confirmed = []) => {
    const r = db.get(id);
    if (!r || ![r.sign, ...(r.voided || [])].some(s => s && s.img === file)) db.dropFile(file, confirmed.includes(file));
  };
  const retryApprovals = (only, confirmed = []) => {
    if (!db.pendingApprovals) return;
    for (const {id, file} of db.pendingApprovals()) {
      if (only && only !== id) continue;
      try {
        tx(() => checkApproval(id, file, confirmed));
        db.clearApproval(file);
      } catch (e) {
        au('Signature cleanup pending ' + id);
        if (only) throw e;
      }
    }
  };
  // read-modify-write one request under the lock
  const revision = r => r.rev || 0;
  const check = (r, rev) => { if (rev !== revision(r) || r.cleanup) E('STATE'); };
  const bump = r => { r.rev = revision(r) + 1; };
  const mut = (id, rev, fn, privateEdit = false) => tx(() => {
    const r = db.get(id) || E('NOTFOUND');
    check(r, rev);
    const contentRev = r.contentRev == null ? revision(r) : r.contentRev;
    const oldStatus = r.status;
    const out = fn(r);
    bump(r);
    // A private save must not invalidate correction uploads. Withdrawing
    // a live preview still requires fresh review and consent.
    if (privateEdit && oldStatus === r.status) r.contentRev = contentRev;
    else delete r.contentRev;
    r.updated = db.now(); delete r.reviewChoice; db.put(r);
    return out;
  });
  // A confirmed amount belongs to the payment, even when the quote changes later.
  // Older rows can lack the original amount. A reopen makes the current quote unreliable.
  const unknownAmount = r => !!(r.pay && r.pay.amount == null && (r.voided || []).length && !['submitted', 'done'].includes(r.status));
  // Advance: asked before the form is filled. r.adv = { need, pay, bad } is kept apart from r.pay (the balance),
  // so requests made before advances existed simply have no r.adv and pay the full fee after signing.
  const paise = v => Math.round(v * 100) / 100;
  const ADV_AT = ['new', 'review', 'correction'];
  const advPercent = shop => shop.adv == null ? 50 : shop.adv;
  const advanceOf = (s, shop) => Math.min(s.fee, s.adv == null ? Math.ceil(paise(s.fee * advPercent(shop) / 100)) : s.adv);
  const advState = r => !r.adv ? '' : !r.adv.pay ? 'due' : r.adv.pay.ok ? 'ok' : 'claimed';
  const advProof = r => r.adv && r.adv.pay && r.adv.pay.proof;
  const advGot = r => advState(r) === 'ok' ? r.adv.pay.amount : 0;
  const due = r => paise(r.fee - advGot(r));   // what the customer pays after signing
  const payOk = r => !!(r.pay && r.pay.ok && !unknownAmount(r));
  const amount = r => paise(advGot(r) + (payOk(r) ? (r.pay.amount == null ? due(r) : r.pay.amount) : 0));
  const balanceEntries = r => payOk(r) ? r.pay.entries || [{ at: r.pay.at, amount: r.pay.amount == null ? due(r) : r.pay.amount }] : [];
  const payments = r => [...(advGot(r) ? [{ at: r.adv.pay.at, amount: advGot(r) }] : []), ...balanceEntries(r).filter(e => e.amount || !advGot(r))];
  // After signing (or when prints are ready): the advance may already cover the whole fee, or an earlier payment exists.
  const carryPayment = (r, by) => {
    if (!r.pay && advGot(r) && due(r) <= 0) r.pay = { amount: 0, utr: '', at: db.now(), mode: 'advance', ok: true };
    if (r.pay) mark(r, 'paid', by);   // retain the claim for reconciliation
  };
  const advView = (r, owner) => r.adv ? { state: advState(r), need: r.adv.need, bad: r.adv.bad || null,
    ...(r.adv.pay ? { utr: r.adv.pay.utr, at: r.adv.pay.at, mode: r.adv.pay.mode, amount: r.adv.pay.amount,
      proof: r.adv.pay.proof ? (owner ? Object.assign({ url: db.fileUrl(r.adv.pay.proof.id) }, r.adv.pay.proof) : { name: r.adv.pay.proof.name }) : null } : {}) } : null;
  const settled = r => payOk(r) && amount(r) === paise(r.fee);
  const schema = s => JSON.stringify([s.en, s.fee, s.docs.map(d => [d.en, d.hi || '', !!d.opt, ...(d.kind ? [d.kind] : [])]), ...(s.print ? [PRINTS.map(k => s.print[k])] : [])]);
  // Compare known fields in stable order even if an Apps Script bridge reorders object keys.
  const serviceVersion = s => s ? JSON.stringify([s.id,s.en,s.hi||'',s.fee,s.adv == null ? '' : s.adv,!!s.active,s.cat||'',
    s.docs.map(d=>[d.en,d.hi||'',!!d.opt,d.kind||'',d.icon||'']),s.fields,s.print ? PRINTS.map(k=>s.print[k]) : '']) : '';
  const defaults = {all:['All','सभी'],id:['ID & Aadhaar','पहचान व आधार'],cert:['Certificates','प्रमाण पत्र'],edu:['Education & jobs','पढ़ाई व नौकरी'],bill:['Bills','बिल'],other:['Other','अन्य']};
  const serviceCategory = s => s.cat || ({aadhaar:'id',pan:'id',janaadhaar:'id',college:'edu',scholarship:'edu',exam:'edu',caste:'cert',income:'cert',domicile:'cert',bill:'bill'})[s.id] || 'other';
  function checkCategory(list,en,hi,id) {
    const names = Object.keys(defaults).filter(k=>k!==id).flatMap(k=>defaults[k]);
    for (const cat of list) if (cat.id!==id) names.push(cat.en,cat.hi||'');
    const key = v=>v.toLowerCase().replace(/\s+/g,' ');
    if (names.some(n=>key(n)===key(en) || (hi && key(n)===key(hi)))) E('CATEGORY');
  }
  const svcOf = id => cfg().services.find(x => x.id === id);
  const svcName = r => { const s = svcOf(r.svc); return s ? { en: s.en, hi: s.hi } : r.svcN || { en: 'Service (removed)', hi: 'सेवा (हटाई गई)' }; };
  const svcDocs = r => { if (r.requirements) return r.requirements; const s = svcOf(r.svc); return s ? s.docs : (r.docs || []).map(d => ({ en: d.label, hi: '', opt: false })); };
  /* Shop hours (Indian time). When "on", the chat tells visitors when the shop is closed and when it opens again. */
  const hoursOf = h => {
    h = h || {}; const tm = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : '';
    return { on: !!h.on, open: tm(h.open) || '10:00', close: tm(h.close) || '19:00',
      days: Array.isArray(h.days) ? [...new Set(h.days.map(Number).filter(d => d >= 0 && d <= 6))].sort() : [1, 2, 3, 4, 5, 6], msg: T(h.msg, 200) };
  };
  // Visit booking settings: slot length in minutes, people per slot, days ahead customers can book
  const visitsOf = v => { v = v || {}; const n = (x, ok, d) => ok.includes(Number(x)) ? Number(x) : d;
    return { on: !!v.on, slot: n(v.slot, [15, 20, 30, 60], 30), per: Math.min(10, Math.max(1, Math.round(Number(v.per)) || 2)), ahead: n(v.ahead, [3, 7, 14, 30], 7) }; };
  const okLink = u => /^https:\/\/[^\s<>"'`]{4,300}$/.test(u || '');
  const pubShop = () => { const s = cfg().shop; return { name: s.name, sub: s.sub, addr: s.addr, phone: s.phone, upi: s.upi, adv: advPercent(s), hours: hoursOf(s.hours), review: okLink(s.review) ? s.review : '', visits: visitsOf(s.visits) }; };
  const ownShop = () => Object.assign(pubShop(), { chatEmail: cfg().shop.chatEmail !== false });
  // Ready-made chat replies for the owner (editable in Chats > Edit quick replies)
  const QUICK0 = ['Namaste! Thank you for your message. I will reply shortly.',
    'Please choose your service on this website and upload the documents. I will prepare the form and send it to you to check and sign.',
    'Your form is ready. Please open your request on this website, check it and sign.',
    'Your work is done. You can see the receipt on this website under your request.',
    'Please come to the shop with your original documents.',
    'नमस्ते! संदेश के लिए धन्यवाद। जल्दी ही जवाब दिया जाएगा।',
    'कृपया इस वेबसाइट पर अपनी सेवा चुनें और दस्तावेज़ अपलोड करें। फॉर्म तैयार करके आपको जाँचने और साइन करने के लिए भेजा जाएगा।'];
  const quickOf = c => Array.isArray(c.quick) ? c.quick : QUICK0;
  // Earlier builds changed "new" to "review" just for saving a private draft.
  // Treat those drafts as pending without rewriting the stored history.
  const visibleStatus = r => {
    if (r.status !== 'review' || r.receivedAt || !r.draft) return r.status;
    for (let i = (r.log || []).length - 1; i >= 0; i--) {
      const event = r.log[i];
      if (event.s === 'new') return 'new';
      if (event.receipt || event.s === 'preview' || event.s === 'correction') return 'review';
    }
    return r.status;
  };
  // Only expose milestone times, never the owner's private log or payment notes.
  const progressTimes = r => {
    const dates = { sent: r.created };
    for (const event of r.log || []) {
      if (event.by === 'auto-delete') continue;
      if (event.s === 'new') dates.sent = event.t;
      // A payment rejection also moves back to signed, without a new signature.
      if (event.ready) dates.ready = event.t;
      if (event.s === 'signed' && event.by !== 'customer') continue;
      if (['preview','signed','submitted','done'].includes(event.s)) dates[event.s] = event.t;
      if (event.s === 'paid' && event.by === 'owner') dates.paid = event.t;
    }
    if (r.receivedAt) dates.received = r.receivedAt;
    if (advState(r) === 'ok') dates.advance = r.adv.pay.at;
    if (r.pay && r.pay.mode === 'advance') dates.paid = r.pay.at;
    return dates;
  };
  const forCustomer = r => ({
    paymentUpi: r.status === 'signed' || (ADV_AT.includes(r.status) && advState(r) === 'due') ? (db.paymentUpi ? db.paymentUpi() : pubShop().upi) : '', rev: revision(r), contentRev: r.contentRev == null ? revision(r) : r.contentRev, id: r.id, key: r.key || '', svc: r.svc, svcName: svcName(r), svcDocs: svcDocs(r), name: r.name, mobile: r.mobile, status: visibleStatus(r), created: r.created, fee: r.fee, ...(r.adv ? { adv: advView(r), due: due(r) } : {}), ...(r.print ? { print: r.print } : {}),
    progress: progressTimes(r), form: r.form, msg: r.msg, appNo: r.appNo, purged: !!r.purged,
    docs: r.docs.map(d => ({ label: d.label, name: d.name })),
    preview: r.preview ? { name: r.preview.name } : null, receipt: r.receipt ? { name: r.receipt.name } : null,
    sign: r.sign ? { name: r.sign.name, at: r.sign.at } : null,
    sigImg: !r.cleanup && r.sign && r.sign.img ? (db.readSmall || db.readFile)(r.sign.img).data : '',
    ack: r.ack, ackOk: !!r.ack && (r.purged ? !!r.ackOkAtPurge : code(r) === r.ack.code), pay: r.pay ? { utr: r.pay.utr, at: r.pay.at, mode: r.pay.mode, ok: settled(r), received: amount(r), unknown: unknownAmount(r), adjustment: !!r.pay.ok && !unknownAmount(r) && !settled(r), proof: r.pay.proof ? { name: r.pay.proof.name } : null } : null, payBad: r.payBad || null,
    voided: (r.voided || []).map(v => ({ code: v.code, name: v.name, at: v.at, why: v.why }))
  });
  const reviewInfo = r => ({
    rev: revision(r), cleanup: r.cleanup || '', activity: r.updated || Math.max(r.created, ...(r.log || []).map(item => item.t || 0)),
    keep: r.reviewChoice === 'keep', archived: r.reviewChoice === 'archive'
  });
  const ownerPreview = f => f ? Object.assign({ url: db.fileUrl(f.id) }, f) : null;
  const forOwner = r => Object.assign(forCustomer(r), reviewInfo(r), {
    cleanupFile: r.cleanup ? r.cleanupFile || '' : '',
    ...(r.draft || {}), draftSaved: !!r.draft,
    note: r.note, log: r.log, consent: r.consent, ...(r.adv ? { adv: advView(r, true) } : {}), received: amount(r), payments: payments(r),
    docs: r.docs.map(d => ({ label: d.label, name: d.name, type: d.type, bytes: d.bytes || 0, id: d.id, url: db.fileUrl(d.id) })),
    preview: ownerPreview(r.draft && r.draft.preview || r.preview),
    receipt: r.receipt ? Object.assign({ url: db.fileUrl(r.receipt.id) }, r.receipt) : null,
    pay: r.pay ? Object.assign({}, r.pay, { ok: settled(r), received: amount(r), entries: balanceEntries(r), unknown: unknownAmount(r), adjustment: !!r.pay.ok && !unknownAmount(r) && !settled(r), proof: r.pay.proof && r.pay.proof.id ? Object.assign({ url: db.fileUrl(r.pay.proof.id) }, r.pay.proof) : null }) : null
  });
  /* Chat: any visitor can start a private chat with the owner. The visitor's browser keeps the chat ID and a long secret key;
     only that browser and the owner can read the chat. Chats are deleted 30 days after the last message. */
  const CHAT_MAX_MSGS = 100, CHAT_TEXT = 400;
  const chatOf = (id, key) => {
    id = T(id, 20).toUpperCase(); const k = 'chat:' + id;
    // the chat key is a long random secret, so the right key always works; only wrong tries are limited
    const c = db.chatGet(id);
    if (c && key && c.key === T(key, 64)) return c;
    if ((db.tries ? db.tries(k) : 0) >= MAX_LOOKUP_FAILS) E('TRIES');
    if (db.bump) db.bump(k); E('CHAT');
    return c;
  };
  const forVisitor = c => ({ cursor: c.ownerSeq || 0, id: c.id, name: c.name, msgs: c.msgs.map(m => ({ t: m.t, by: m.by, text: m.text })), unread: c.unreadV || 0 });
  const chatSum = c => { const m = c.msgs[c.msgs.length - 1] || {}; return { id: c.id, name: c.name, mobile: c.mobile, created: c.created, last: c.last, lastText: T(m.text, 80), lastBy: m.by || '', unread: c.unreadO || 0, count: c.msgs.length }; };
  const chatMut = (id, fn) => tx(() => { const c = db.chatGet(id) || E('CHAT'); const out = fn(c); db.chatPut(c); return out; });
  const addMsg = (c, by, text) => {
    c.msgs.push({ t: db.now(), by, text });
    if (c.msgs.length > CHAT_MAX_MSGS) c.msgs = c.msgs.slice(-CHAT_MAX_MSGS);
    c.last = db.now();
    if (by === 'v') c.unreadO = (c.unreadO || 0) + 1; else { c.unreadV = (c.unreadV || 0) + 1; c.ownerSeq = (c.ownerSeq || 0) + 1; }
  };
  const chatText = t => { t = T(t, CHAT_TEXT); return t || E('MSG'); };
  /* Email alert to the shop's Google account for a new chat message: at most one email per chat every 30 minutes,
     at most 20 an hour for the whole site. A failed email never stops the chat. */
  const MAIL_GAP = 30 * 60e3;
  const one = v => String(v || '').replace(/[\r\n\t]+/g, ' ').trim();
  const mailOwner = (subject, body, fileId) => {
    try {
      if (!db.notify || cfg().shop.chatEmail === false) return;
      if ((db.tries ? db.tries('chatmail') : 0) >= 20) return;
      db.notify(subject, body, fileId); if (db.bump) db.bump('chatmail');
    } catch (e) { console.warn('Notification failed'); }
  };
  /* Phone alert on the owner's phone (owner app closed too), when the owner turned it on. At most 60 an hour. */
  // what a request is for, for alerts: "MC-1007 · Electricity or water bill payment"
  const reqLine = r => r.id + ' · ' + one(svcName(r).en).slice(0, 50);
  const pushOwner = (title, body, tag) => {
    try {
      if (!db.push || !db.push.count()) return;
      if ((db.tries ? db.tries('pushn') : 0) >= 60) return;
      db.push.send(title, body, tag); if (db.bump) db.bump('pushn');
    } catch (e) { console.warn('Notification failed'); }
  };
  const chatMail = (c, text, first) => mailOwner((first ? 'New chat from ' : 'New chat message from ') + one(c.name).slice(0, 60),
    'New message on your eMitra website chat.\n\nFrom: ' + one(c.name) + '\nMobile: ' + (c.mobile || 'not given') + '\nMessage:\n' + text +
    '\n\nTo reply, open your owner link, log in and go to Chats.\nYou get at most one email per chat every 30 minutes. You can turn these emails off in Settings.' +
    '\n\nवेबसाइट चैट पर नया संदेश। जवाब देने के लिए संचालक लिंक खोलें और चैट में जाएँ।');

  /* Dates in Indian time (the shop's time), as text like 2026-12-16 and 10:30 */
  const istOf = t => new Date(t + 330 * 60e3);
  const dayStr = t => istOf(t).toISOString().slice(0, 10);
  const okDate = d => /^\d{4}-\d{2}-\d{2}$/.test(d || '') && !isNaN(Date.parse(d + 'T00:00:00Z')) && new Date(d + 'T00:00:00Z').toISOString().slice(0, 10) === d;
  const toMin = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const toHM = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

  /* Last dates for forms and exams, shown on the home page with days left */
  function checkNotice(row,previous) {
    if (previous===undefined) return;
    const version=x=>x && JSON.stringify([String(x.id),x.en,x.hi||'',x.date,x.svc||'']);
    if (!row || version(row)!==version(previous)) E('CHANGED');
  }
  const datesOf = c => (Array.isArray(c.dates) ? c.dates : []);
  const pubDates = () => { const t = dayStr(db.now()); return datesOf(cfg()).filter(d => d.date >= t).sort((a, b) => a.date < b.date ? -1 : 1).slice(0, 8); };

  /* Visit booking: customers pick a time to come to the shop, inside the shop hours.
     The visitor's browser keeps the booking ID and a secret key, so only they (and the owner) can see or cancel it. */
  const visitOf = (id, key, rows) => {
    id = T(id, 20).toUpperCase(); const k = 'visit:' + id;
    // the booking key is a long random secret, so the right key always works; only wrong tries are limited
    const v = rows ? rows.get(id) : db.visitGet(id);
    if (v && key && v.key === T(key, 64)) return v;
    if ((db.tries ? db.tries(k) : 0) >= MAX_LOOKUP_FAILS) E('TRIES');
    if (db.bump) db.bump(k); E('VISIT');
    return v;
  };
  const forBooker = v => ({ id: v.id, name: v.name, mobile: v.mobile, date: v.date, time: v.time, svcName: v.svcName || null, note: v.note, status: v.status });
  const slotsFrom = (list, now) => {
    const sh = cfg().shop, h = hoursOf(sh.hours), vs = visitsOf(sh.visits), o = toMin(h.open), c = toMin(h.close);
    const taken = {}; list.filter(v => v.status === 'booked').forEach(v => { taken[v.date + ' ' + v.time] = (taken[v.date + ' ' + v.time] || 0) + 1; });
    const today = dayStr(now), nowMin = istOf(now).getUTCHours() * 60 + istOf(now).getUTCMinutes(), days = [];
    for (let i = 0; i < vs.ahead; i++) {
      const d = istOf(now + i * 864e5), date = d.toISOString().slice(0, 10), wd = d.getUTCDay();
      if (!h.days.includes(wd)) continue;
      const slots = [];
      for (let m = o; m + vs.slot <= c; m += vs.slot) {
        if (date === today && m < nowMin + 30) continue;   // at least 30 minutes from now
        const t = toHM(m); slots.push({ t, free: Math.max(0, vs.per - (taken[date + ' ' + t] || 0)) });
      }
      if (slots.length) days.push({ date, wd, slots });
    }
    return { on: vs.on, slot: vs.slot, days };
  };

  // the owner's request list (short summary of every request)
  // Speed: the owner's list is kept as a ready summary in the script cache and only rebuilt after a request changes
  // (the open owner page asks every 20 seconds; without this every check re-read every request ever made).
  const listSum = () => {
    const hit = db.sumGet ? db.sumGet() : null; if (hit) return hit;
    const v = db.sumVer ? db.sumVer() : '', out = listSum0();
    if (db.sumPut) db.sumPut(v, out);
    return out;
  };
  const listSum0 = () => db.all().map(r => ({ ...reviewInfo(r), id: r.id, name: r.name, mobile: r.mobile, svc: r.svc, svcName: svcName(r), status: visibleStatus(r), created: r.created, fee: r.draft ? r.draft.fee : r.fee, payments: payments(r), received: amount(r), adv: advState(r), due: due(r), print: !!r.print, paid: settled(r), payAt: r.pay ? r.pay.at : r.adv && r.adv.pay ? r.adv.pay.at : 0 })).sort((a, b) => b.created - a.created);
  const newKey = () => String(parseInt(db.hash(db.rand() + ':' + db.now()).slice(0, 10), 16) % 1e6).padStart(6, '0');

  // A row marked for cleanup is the durable retry record. Never remove it first.
  const cleanFiles = r => {
    db.trash(r.id);
    for (const item of [...(r.voided || []), r.sign]) if (item && item.img) db.dropFile(item.img, (r.confirmedGone || []).includes(item.img));
  };
  const finishPurge = r => {
    r.ackOkAtPurge = !!r.ack && code(r) === r.ack.code;
    if (r.sign) r.sign.img = '';
    for (const v of r.voided || []) delete v.img;
    if (r.pay && r.pay.proof) r.pay.proof = { name: r.pay.proof.name, id: '' };
    if (advProof(r)) r.adv.pay.proof = { name: r.adv.pay.proof.name, id: '' };
    r.docs = r.docs.map(d => ({ label: d.label, name: d.name, id: '' }));
    for (const k of ['preview', 'receipt']) if (r[k]) r[k] = { name: r[k].name, id: '' };
    r.form = {}; if (r.ack) r.ack.form = {}; r.note = ''; r.purged = true;
    delete r.cleanupFile; delete r.confirmedGone; delete r.cleanup; delete r.draft;
    r.log.push({ t: db.now(), s: 'done', by: 'auto-delete' });
    bump(r); db.put(r);
  };
  const noteMissing = (job, error) => {
    if (!error.unavailableFile) return;
    tx(() => {
      const current = db.get(job.id);
      if (current && current.cleanup === job.cleanup && revision(current) === revision(job) &&
          current.cleanupFile !== error.unavailableFile) {
        current.cleanupFile = error.unavailableFile;
        bump(current); db.put(current);
      }
    });
  };
  const applicationFiles = (p,s) => {
      // check everything before saving any file
      const list = checkFiles(p.docs), have = new Set(list.map(d => T(d.label, 120)));
      if (list.reduce((n, d) => n + d.data.length, 0) > MAX_REQ_BYTES) E('BIG');
      if (s.print) {
        if (!list.length || list.length !== have.size || list.some(f => !FILE_LABEL.test(f.label))) E('DOCS');
        return list;
      }
      if (list.length !== have.size || list.some(f=>!s.docs.some(d=>d.en === T(f.label,120)))) E('DOCS');
      checkFormats(list, s.docs);
      if (s.docs.some(d => !d.opt && !have.has(d.en))) E('DOCS');
      return list;
  };
  const submissionHash = (p,mobile) => db.hash('submission:' + p.submission + ':' + mobile + ':' + T(p.svc,40));
  const announceRequest = r => {
      const { name, mobile } = r, pay = r.adv && r.adv.pay;
      const advance = pay ? 'Advance to check: Rs ' + pay.amount + (pay.utr ? ' · UTR ' + pay.utr : '') + (pay.proof ? ' · screenshot sent' : '') : '';
      pushOwner('📝 New request from ' + one(name).slice(0, 40), (advance ? advance + ' · ' : '') + r.id + ' · ' + one(r.svcN.en).slice(0,50) + ' · ' + r.docs.length + (r.docs.length === 1 ? ' document' : ' documents'), 'req-' + r.id);
      mailOwner('New request ' + r.id + ': ' + one(r.svcN.en).slice(0, 60) + ' - ' + one(name).slice(0, 40),
        'New request on your website.\n\nRequest: ' + r.id + '\nService: ' + one(r.svcN.en) + '\nName: ' + one(name) + '\nMobile: ' + mobile + '\nDocuments: ' + r.docs.length + (advance ? '\n' + advance : '') + '\n\nOpen your owner page to check the documents' + (advance ? ' and the payment' : '') + '.\n\nनया आवेदन आया है। दस्तावेज़ देखने के लिए संचालक पेज खोलें।', pay && pay.proof ? pay.proof.id : '');
  };
  const api = {
    // Internal worker only. Excluded from the HTTP allowlist.
    announceSaved_(id) {
      const r = db.get(id);
      if (r && !r.cleanup) announceRequest(r);
    },
    getPublic() {
      const c = cfg(), services = c.services.filter(s => s.active);
      const categories = (c.categories || []).filter(cat => !cat.removed && services.some(s => serviceCategory(s) === cat.id));
      return { shop: pubShop(), services, ...(c.content ? {content:c.content} : {}), ...(categories.length ? {categories} : {}), updates: c.updates.slice(0, 5), dates: pubDates() }; },

    // ---- visit booking: customer side ----
    visitSlots() { const vs = visitsOf(cfg().shop.visits); if (!vs.on) return { on: false, days: [] }; return slotsFrom(db.activeSlots ? db.activeSlots() : db.visitAll(), db.now()); },
    // Recovery never creates or changes a booking. Only a matching attempt
    // from the originating tab can retrieve its receipt after a lost reply.
    visitReceipt(token) {
      if (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token)) E('DETAILS');
      const v = db.visitAll().find(x => x.attempt === token);
      return v ? { id: v.id, key: v.key, visit: forBooker(v) } : null;
    },
    visitBook(p) {
      p = p || {};
      const token = p.attempt;
      if (token !== undefined && (typeof token !== 'string' || !/^[a-f0-9]{32}$/.test(token))) E('DETAILS');
      if (p.website) E('DETAILS');   // hidden field that only spam robots fill in
      const name = T(p.name, 60), mobile = T(p.mobile, 10), date = T(p.date, 10), time = T(p.time, 5);
      if (!name || !/^[6-9]\d{9}$/.test(mobile)) E('DETAILS');
      let s, replay = false;
      const v = tx(() => {
        const all = db.visitAll(), today = dayStr(db.now());
        const prior = token && all.find(x => x.attempt === token);
        if (prior) {
          if (prior.name !== name || prior.mobile !== mobile || (prior.originalDate || prior.date) !== date || (prior.originalTime || prior.time) !== time ||
              prior.note !== T(p.note, 200) || prior.svc !== (p.svc || '')) E('DETAILS');
          replay = true;
          return prior;
        }
        C = db.cfg();
        if (!visitsOf(C.shop.visits).on) E('NOVISIT');
        s = p.svc ? C.services.find(x => x.id === p.svc && x.active) : null;
        if (p.svc && !s) E('SERVICE');
        if ((db.tries ? db.tries('visitnew') : 0) >= 40) E('BUSY');
        const day = slotsFrom(all, db.now()).days.find(d => d.date === date), slot = day && day.slots.find(x => x.t === time);
        if (!slot) E('SLOT'); if (slot.free < 1) E('SLOTFULL');
        // at most 2 upcoming visits for one mobile number
        if (all.filter(x => x.mobile === mobile && x.status === 'booked' && x.date >= today).length >= 2) E('VISITMAX');
        if (db.bump) db.bump('visitnew');
        const v = { id: uniqueId('V-', id => all.some(row => row.id === id)), key: (db.hash(db.rand() + '|v1') + db.hash(db.rand() + '|v2')).slice(0, 32),
          name, mobile, date, time, svc: s ? s.id : '', svcName: s ? { en: s.en, hi: s.hi } : null, note: T(p.note, 200), status: 'booked', created: db.now() };
        if (token) v.attempt = token;
        db.visitPut(v); return v;
      });
      if (replay) return { id: v.id, key: v.key, visit: forBooker(v) };
      pushOwner('📅 Visit booked by ' + one(name).slice(0, 40), date + ' at ' + time + (s ? ' · ' + one(s.en).slice(0, 40) : '') + ' · ' + mobile, 'visit-' + v.id);
      mailOwner('Visit booked: ' + one(name).slice(0, 60) + ', ' + date + ' ' + time,
        'A customer booked a visit on your eMitra website.\n\nName: ' + one(name) + '\nMobile: ' + mobile + '\nDate: ' + date + '\nTime: ' + time +
        (s ? '\nFor: ' + s.en : '') + (v.note ? '\nNote: ' + v.note : '') + '\n\nSee all visits in your owner link under Visits.\n\nवेबसाइट पर दुकान आने का समय बुक हुआ। संचालक लिंक में "विज़िट" देखें।');
      return { id: v.id, key: v.key, visit: forBooker(v) };
    },
    visitHistory(keys) {
      if (!Array.isArray(keys) || keys.length > 6 || keys.some(k => !k || !k.id || !k.key)) E('DETAILS');
      const rows = keys.length > 1 ? new Map(db.visitAll().map(v => [v.id, v])) : null;
      return keys.map(k => {
        try { return forBooker(visitOf(k.id, k.key, rows)); }
        catch (e) {
          if (e.message === 'VISIT') return null;
          if (e.message === 'TRIES') return { retry: true };
          throw e;
        }
      });
    },
    visitGet(id, key) { return forBooker(visitOf(id, key)); },
    visitCancel(id, key) {
      const v0 = visitOf(id, key);
      const booked = tx(() => {
        const v = db.visitGet(v0.id) || E('VISIT');
        if (v.status !== 'booked') E('STATE');
        v.status = 'cancelled'; v.by = 'customer'; db.visitPut(v); return v;
      });
      pushOwner('📅 Visit cancelled by ' + one(booked.name).slice(0, 40), (booked.date || '') + ' at ' + (booked.time || ''), 'visit-' + booked.id);
      return forBooker(booked);
    },

    // ---- visit booking: owner side ----
    ownerVisits(tok, peek) { owner(tok, peek); return db.visitAll().map(v => { const o = forBooker(v); o.created = v.created; o.by = v.by || ''; return o; }).sort((a, b) => (a.date + a.time < b.date + b.time ? -1 : 1)); },
    ownerVisitAct(tok, id, a, previous, slot) {
      owner(tok);
      if (!['done', 'noshow', 'cancelled', 'booked','move','remove'].includes(a)) E('ACTION');
      const v = tx(() => {
        const v = db.visitGet(id) || E('VISIT');
        if (previous && (previous.date!==v.date || previous.time!==v.time || previous.status!==v.status)) E('CHANGED');
        if (a==='remove') {
          if (!previous || v.status==='booked') E('STATE');
          db.visitDel(id);
          return null;
        }
        if (a==='move') {
          if (!previous || v.status!=='booked') E('STATE');
          C=db.cfg();
          if (!visitsOf(C.shop.visits).on) E('SLOT');
          const others=db.visitAll().filter(x=>x.id!==id);
          const day=slotsFrom(others,db.now()).days.find(d=>d.date===slot?.date);
          const available=day?.slots.find(s=>s.t===slot.time);
          if (!available) E('SLOT');
          if (available.free<1) E('SLOTFULL');
          if (others.filter(x=>x.mobile===v.mobile && x.status==='booked' && x.date>=dayStr(db.now())).length>=2) E('VISITMAX');
          // A retry with the original booking token must return the moved receipt.
          if (!v.originalDate) { v.originalDate=v.date; v.originalTime=v.time; }
          v.date=slot.date; v.time=slot.time;
          db.visitPut(v);return v;
        }
        if (a === v.status) return v;
        if (a === 'booked') {
          const capacity = visitsOf(db.cfg().shop.visits).per;
          const occupied = db.visitAll().filter(x => x.id !== id && x.status === 'booked' &&
            x.date === v.date && x.time === v.time);
          if (occupied.length >= capacity) E('SLOTFULL');
          delete v.by;
        }
        v.status = a;
        if (a === 'cancelled') v.by = 'owner';
        db.visitPut(v);
        return v;
      });
      au('Visit ' + id + ': ' + a); if (!v) return null; const o = forBooker(v); o.created = v.created; o.by = v.by || ''; return o;
    },

    // ---- last dates (owner) ----
    ownerSaveDate(tok, d) {
      owner(tok); d = d || {};
      const en = T(d.en, 120) || E('NAME'), date = T(d.date, 10);
      if (!okDate(date)) E('DATE');
      const svc = d.svc && cfg().services.some(x => x.id === d.svc) ? T(d.svc, 40) : '';
      const out = tx(() => {
        const c = db.cfg(); c.dates = datesOf(c);
        const old = d.id ? c.dates.find(x => String(x.id) === String(d.id)) : null;
        if (d.id) { if (!old) E('CHANGED'); checkNotice(old,d.previous); }
        if (old) Object.assign(old, { en, hi: T(d.hi, 120), date, svc });
        else { if (c.dates.length >= 30) E('DATEMAX'); c.dates.push({ id: 'd' + db.hash(db.rand() + ':' + db.now()).slice(0, 10), en, hi: T(d.hi, 120), date, svc }); }
        c.dates.sort((a, b) => a.date < b.date ? -1 : 1);
        setCfg(c); return c.dates;
      });
      au('Saved last date: ' + en); return out;
    },
    ownerDelDate(tok, id, previous) { owner(tok); const out = tx(() => { const c = db.cfg();
      checkNotice(datesOf(c).find(x=>String(x.id)===String(id)),previous);
      c.dates = datesOf(c).filter(x => String(x.id) !== String(id)); setCfg(c); return c.dates; }); au('Removed last date'); return out; },

    // Explicit opt-in only. No application, owner notification or customer receipt here.
    stageDrive(p) {
      if (!db.beginStage || !p || p.optIn !== true || p.website) E('CONSENT');
      const mobile=T(p.mobile,10);
      if (!/^[6-9]\d{9}$/.test(mobile) || typeof p.submission!=='string' || !/^[a-f0-9]{32}$/.test(p.submission)) E('DETAILS');
      const s=cfg().services.find(x=>x.id===p.svc && x.active);
      if (!s || p.schema!==schema(s)) E('SCHEMA');
      const list=applicationFiles(p,s);
      if (!list.length || list.reduce((n,d)=>n+d.data.length,0)<=1800000) E('DOCS');
      const id=tx(()=>{
        db.countRequest('stageMob:'+mobile,MAX_REQ_PER_MOBILE,MAX_REQ_PER_HOUR,'stagenew');
        return db.nextId();
      });
      const ticket=db.beginStage(id,submissionHash(p,mobile),db.hash(schema(s)));
      const docs=saveFiles(id,list,true);
      let validFor;
      try { validFor=db.finishStage(ticket,docs); }
      catch (err) { drop(docs); throw err; }
      return {ticket,validFor};
    },
    createRequest(p) {
      p = p || {};
      const s = cfg().services.find(x => x.id === p.svc && x.active);
      const name = T(p.name, 80), mobile = T(p.mobile, 10);
      if (!name || !/^[6-9]\d{9}$/.test(mobile)) E('DETAILS');
      if (!p.consent) E('CONSENT');
      if (p.website) E('DETAILS');   // hidden field that only spam robots fill in
      // New clients send a random per-submission token. Only its hash is stored.
      if (p.submission != null && (typeof p.submission !== 'string' || !/^[0-9a-f]{32}$/.test(p.submission))) E('DETAILS');
      const submission = p.submission ? submissionHash(p,mobile) : '';
      const findExisting = () => submission && db.bySubmission(submission);
      const receipt = r => ({ id: r.id, key: r.key, request: forCustomer(r) });
      const staged = !!p.driveTicket && !p.receiptOnly;
      const usable=staged && submission && db.verifyStage && db.verifyStage(p.driveTicket,submission);
      const previous = usable ? null : findExisting();
      if (previous && previous.cleanup) E('STATE');
      if (previous) return receipt(previous);
      if (p.receiptOnly) return null;
      if (!s) E(p.schema !== undefined ? 'SCHEMA' : 'SERVICE');
      if (p.schema !== undefined && p.schema !== schema(s)) E('SCHEMA');
      if (staged && (!usable || !db.readStage || p.staged || p.docs?.length)) E('PARTS');
      const list = staged ? [] : applicationFiles(p,s);
      const print = s.print ? printItems(p.print, s.print) : null, total = print ? printTotal(print) : feeValue(s.fee);
      if (print && !staged && !printMatches(print, list)) E('PRINT');
      // The customer can pay the advance inside the form. It is only a claim until the owner confirms it.
      const advance = advanceOf({ fee: total, adv: s.adv }, cfg().shop), paid = advance > 0 && p.payment || null;
      const utr = paid ? T(paid.utr, 12) : '', hasProof = !!(paid && paid.proof && paid.proof.data);
      if (paid && ((utr && !/^\d{12}$/.test(utr)) || (!utr && !hasProof))) E('UTR');
      const proof = hasProof ? checkFiles([{ label: 'Payment proof', name: T(paid.proof.name, 120) || 'payment.jpg', data: paid.proof.data }]) : [];
      // limits so a robot cannot fill the shop's Google Drive: per mobile number and for the whole site, per hour
      const km = 'reqmob:' + mobile;
      const count = () => {
        if (db.countRequest) db.countRequest(km,MAX_REQ_PER_MOBILE,MAX_REQ_PER_HOUR);
        else {
          if ((db.tries ? db.tries(km) : 0) >= MAX_REQ_PER_MOBILE || (db.tries ? db.tries('reqnew') : 0) >= MAX_REQ_PER_HOUR) E('BUSY');
          if (db.bump) { db.bump(km); db.bump('reqnew'); }
        }
      };
      const id = staged ? null : tx(()=>{count();return db.nextId();});
      const r = { id, key: newKey(), svc: s.id, svcN: { en: s.en, hi: s.hi }, name, mobile, note: T(p.note, 500), requirements: print ? print.map(x => ({ en: x.label, hi: x.label.replace('File', 'फ़ाइल'), opt: false })) : s.docs, ...(print ? { print } : {}), consent: { version: T(p.consentVersion, 30), text: T(p.consentText, 400), at: db.now() },
        docs: [], status: 'new', created: db.now(), fee: total, form: {}, preview: null, msg: '', sign: null, ack: null,
        pay: null, appNo: '', receipt: null, voided: [], log: [] };
      if (advance > 0) r.adv = { need: advance, pay: null };
      const folder = staged && proof.length ? (db.readStage(p.driveTicket) || {}).id || E('PARTS') : r.id;
      const saved = saveFiles(folder, [...list, ...proof], true), pf = proof.length ? saved.pop() : null;
      if (!staged) r.docs = saved;
      const written = [...(staged ? [] : r.docs), ...(pf ? [pf] : [])];
      mark(r, 'new', 'customer');
      if (paid) {
        // Settings can change while the customer is paying, so keep the amount the form asked for.
        let asked = advance;
        try { asked = feeValue(paid.amount) || advance; } catch (e) {}
        r.adv.pay = { amount: asked, utr, at: db.now(), mode: 'upi', ok: false, proof: pf };
        r.log.push({ t: db.now(), s: 'advance', by: 'customer' });
      }
      if (submission) r.submission = submission;
      let existing;
      try {
        // A concurrent retry can finish uploading before the first attempt commits.
        existing = tx(() => {
          const found = findExisting();
          if (found && found.cleanup) E('STATE');
          if (!found) {
            const live = db.cfg().services.find(x => x.id === s.id && x.active);
            if (!live || schema(live) !== schema(s)) E('SCHEMA');
            if (staged) {
              // Validate and commit under the same lock as expiry. No client-supplied file IDs.
              const temp=db.readStage(p.driveTicket);
              if (!temp || temp.expires<=db.now() || temp.submission!==submission || !temp.docs?.length) E('PARTS');
              if (temp.schema!==db.hash(schema(live))) E('SCHEMA');
              if (print && !printMatches(print, temp.docs)) E('PRINT');
              count();
              r.id=temp.id;
              r.docs=temp.docs;
              r.consent.background=true;
            }
            db.put(r,staged);
          }
          return found;
        });
      } catch (e) { if (written.length) discardUncommitted(folder, written); throw e; }
      if (existing) { drop(written); return receipt(existing); }
      if (staged) try { db.clearStage(p.driveTicket); } catch (e) { console.warn('Pending upload marker retained'); }
      // The successful commit is the only place that can enqueue an alert.
      let ticket;
      try { if (db.queueAlert) ticket = db.queueAlert(r.id); } catch (e) { console.warn('Alert queue unavailable'); }
      if (ticket) return { ...receipt(r), alertTicket:ticket };
      announceRequest(r);
      return receipt(r);
    },
    getRequest(id, m, k) { return forCustomer(cust(id, m, k)); },
    getFile(id, m, k, which, rev) {
      const r = cust(id, m, k); check(r, rev); const f = which === 'receipt' ? r.receipt : r.preview;
      if (!f || !f.id) E('NOTFOUND');
      return Object.assign({ name: f.name }, db.readFile(f.id));
    },
    custResend(id, m, k, docs, rev) {
      const r0 = cust(id, m, k); if (r0.status !== 'correction') E('STATE');
      check(r0, rev);
      const allowed = new Set(svcDocs(r0).map(d => d.en));
      if (!docs || documentList(docs).some(d => !d || !allowed.has(d.label)) ||
          new Set(docs.map(d => d.label)).size !== docs.length) E('DOCS');
      if (checkFiles(docs).reduce((n, d) => n + d.data.length, 0) > MAX_REQ_BYTES) E('BIG');
      checkFormats(docs, svcDocs(r0));
      const saved = saveFiles(r0.id, docs);
      if (!saved.length) E('DOCS');
      const replaced = [];
      try {
        const out = forCustomer(mut(r0.id, rev, r => {
          if (r.status !== 'correction') E('STATE');
          saved.forEach(d => { const j = r.docs.findIndex(x => x.label === d.label); if (j >= 0) { replaced.push(r.docs[j]); r.docs[j] = d; } else r.docs.push(d); });
          delete r.receivedAt;
          r.msg = ''; mark(r, 'new', 'customer'); return r;
        }));
        drop(replaced);
        pushOwner('📎 Corrected documents from ' + one(r0.name).slice(0, 40), reqLine(r0) + ' · ' + saved.length + (saved.length === 1 ? ' document' : ' documents') + ' sent again', 'req-' + r0.id);
        return out;
      } catch (e) { discardUncommitted(r0.id, saved); throw e; }
    },
    custIssue(id, m, k, text, rev) {
      const r0 = cust(id, m, k), t = T(text, 500) || E('MSG');
      const out = forCustomer(mut(r0.id, rev, r => {
        if (r.status !== 'preview') E('STATE');
        r.note = (r.note ? r.note + '\n' : '') + 'Customer asked to change: ' + t;
        mark(r, 'review', 'customer'); return r;
      }));
      pushOwner('✏️ Change asked by ' + one(r0.name).slice(0, 40), reqLine(r0) + ' · "' + one(t).slice(0, 90) + '"', 'req-' + r0.id);
      return out;
    },
    custSign(id, m, k, p) {
      const r0 = cust(id, m, k); if (r0.status !== 'preview') E('STATE');
      p = p || {};
      check(r0, p.rev);
      feeValue(r0.fee);
      const n = T(p.name, 80);
      if (!n || !p.ok || !/^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(p.img || '') || p.img.length > 6e5) E('SIGN');
      const at = db.now(), img = db.saveFile('approvals', r0.id + '-' + at + '.png', 'image/png', p.img);
      try {
        const out = forCustomer(mut(r0.id, p.rev, r => {
          if (r.status !== 'preview') E('STATE');
          r.sign = { name: n, at, img, revision: p.rev };
          r.ack = { code: '', id: r.id, svcName: svcName(r), name: r.name, mobile: r.mobile, form: JSON.parse(JSON.stringify(r.form)), fee: r.fee,
            preview: r.preview ? r.preview.name : '', consent: T(p.consentText, 400), signName: n, at, shop: cfg().shop.name };
          r.ack.code = code(r);
          mark(r, 'signed', 'customer');
          carryPayment(r, 'customer');
          return r;
        }));
        pushOwner('✍️ Form signed by ' + one(r0.name).slice(0, 40), reqLine(r0) + ' · checked and approved, next: ' + (out.status === 'paid' ? 'submit on the portal' : 'payment'), 'req-' + r0.id);
        return out;
      } catch (e) {
        try { tx(() => checkApproval(r0.id, img)); }
        catch (failure) { db.deferApproval(r0.id, img); }
        throw e;
      }
    },
    // Customer says they paid: UTR number and/or a payment screenshot (at least one). The owner gets an email
    // naming the customer, with the screenshot attached, and a notification in the owner app.
    // Before the form is filled this is the advance, after signing it is the balance.
    custPaid(id, m, k, utr, proof, rev) {
      const r0 = cust(id, m, k);
      utr = T(utr, 12);
      if (utr && !/^\d{12}$/.test(utr)) E('UTR');
      if (!utr && !(proof && proof.data)) E('UTR');
      const forAdvance = r => ADV_AT.includes(r.status) && advState(r) === 'due';
      const adv = forAdvance(r0);
      if (!adv && r0.status !== 'signed') E('STATE');
      check(r0, rev);
      if (!adv && utr && r0.adv && r0.adv.pay && r0.adv.pay.utr === utr) E('UTRUSED');
      // the screenshot is saved before taking the lock
      const pf = proof && proof.data ? saveFiles(r0.id, [{ label: 'Payment proof', name: T(proof.name, 120) || 'payment.jpg', data: proof.data }])[0] : null;
      let old = null, out, sum;
      try {
        out = mut(r0.id, rev, r => {
          sum = adv ? r.adv && r.adv.need : due(r);
          const pay = { amount: sum, utr, at: db.now(), mode: 'upi', ok: false, proof: pf };
          if (adv) {
            if (!forAdvance(r)) E('STATE');
            r.adv.pay = pay; delete r.adv.bad;
            r.log.push({ t: db.now(), s: 'advance', by: 'customer' }); return r;
          }
          if (r.status !== 'signed') E('STATE');
          old = r.pay && r.pay.proof;
          r.pay = pay; r.payBad = null;
          mark(r, 'paid', 'customer'); return r;
        }, adv);
      } catch (e) { if (pf) discardUncommitted(r0.id, [pf]); throw e; }
      if (old) drop([old]);
      const what = adv ? 'Advance' : r0.adv ? 'Balance' : 'Payment';
      pushOwner('💰 ' + what + ' to check from ' + one(r0.name).slice(0, 40), reqLine(r0) + ' · Rs ' + sum + (utr ? ' · UTR ' + utr : '') + (pf ? ' · screenshot sent' : ''), 'pay-' + r0.id);
      mailOwner(what + ' to check: ' + r0.id + ' - ' + one(r0.name).slice(0, 40) + ' - Rs ' + sum + (pf ? ' (screenshot attached)' : ''),
        one(r0.name) + ' (' + r0.mobile + ') says they paid ' + (adv ? 'the advance ' : r0.adv ? 'the balance ' : '') + 'for ' + r0.id + '.\nAmount: Rs ' + sum + '\nUTR: ' + (utr || '(not given)') + '\nPayment screenshot: ' + (pf ? 'attached' : 'not sent') + '\n\nCheck it in your bank or UPI app, then press "' + what + ' received" on your owner page.' + (adv ? r0.print ? ' Print the files after that.' : ' Fill the form after that.' : '') + '\n\nग्राहक ने भुगतान किया है। अपने बैंक या UPI ऐप में जाँचें और संचालक पेज पर पुष्टि करें।', pf ? pf.id : '');
      return forCustomer(out);
    },


    // ---- chat: visitor side ----
    chatStart(p) {
      p = p || {};
      if (p.website) E('DETAILS');   // hidden field that only spam robots fill in
      const name = T(p.name, 60), mobile = T(p.mobile, 10).replace(/\D/g, ''), text = chatText(p.text);
      if (!name || (mobile && !/^[6-9]\d{9}$/.test(mobile))) E('CHATDETAILS');
      // at most 30 new chats an hour for the whole site (stops a robot from filling the sheet)
      if ((db.tries ? db.tries('chatnew') : 0) >= 30) E('BUSY');
      if (db.bump) db.bump('chatnew');
      const c = { id: '', key: (db.hash(db.rand() + '|k1') + db.hash(db.rand() + '|k2')).slice(0, 32),
        name, mobile, created: db.now(), last: db.now(), unreadO: 0, unreadV: 0, mailAt: db.now(), msgs: [] };
      addMsg(c, 'v', text);
      tx(() => {
        c.id = uniqueId('CH-', id => db.chatGet(id));
        db.chatPut(c);
      });
      chatMail(c, text, true); pushOwner('💬 New chat from ' + one(c.name).slice(0, 40), (c.mobile ? c.mobile + ': ' : '') + one(text).slice(0, 120), 'chat-' + c.id);
      return { id: c.id, key: c.key, chat: forVisitor(c) };
    },
    chatGet(id, key, seen) {
      const c = chatOf(id, key);
      if (!c.unreadV || seen !== (c.ownerSeq || 0)) return forVisitor(c);
      return forVisitor(chatMut(c.id, x => {
        // A reply arriving between display and acknowledgement is still unread.
        if ((x.ownerSeq || 0) === seen) x.unreadV = 0;
        return x;
      }));
    },
    chatSend(id, key, text) {
      const c0 = chatOf(id, key), t = chatText(text);
      let mail = false;
      const c = chatMut(c0.id, c => {
        // at most 8 messages a minute from one visitor
        if (c.msgs.filter(m => m.by === 'v' && m.t > db.now() - 60e3).length >= 8) E('SLOW');
        addMsg(c, 'v', t);
        if (!c.mailAt || db.now() - c.mailAt >= MAIL_GAP) { c.mailAt = db.now(); mail = true; }
        return c;
      });
      if (mail) chatMail(c, t, false);
      pushOwner('💬 Chat message from ' + one(c.name).slice(0, 40), one(t).slice(0, 120), 'chat-' + c.id);
      return forVisitor(c);
    },

    // ---- chat: owner side ----
    ownerChats(tok, peek) { owner(tok, peek); return db.chatAll().map(chatSum).sort((a, b) => b.last - a.last); },
    ownerChat(tok, id, peek) {
      owner(tok, peek);
      const c0 = db.chatGet(id) || E('CHAT');
      const c = c0.unreadO ? chatMut(id, c => { c.unreadO = 0; return c; }) : c0;
      return Object.assign(chatSum(c), { msgs: c.msgs, seenByVisitor: !c.unreadV });
    },
    ownerChatSend(tok, id, text) {
      owner(tok); const t = chatText(text);
      const c = chatMut(id, c => { addMsg(c, 'o', t); c.unreadO = 0; return c; });
      return Object.assign(chatSum(c), { msgs: c.msgs, seenByVisitor: !c.unreadV });
    },
    ownerSaveQuick(tok, list) {
      owner(tok);
      const q = (Array.isArray(list) ? list : []).map(x => T(x, CHAT_TEXT)).filter(Boolean).slice(0, 20);
      tx(() => { const c = db.cfg(); c.quick = q; setCfg(c); });
      au('Saved quick replies'); return q;
    },
    ownerTestEmail(tok) {
      owner(tok);
      if (!db.notify) E('MAIL');
      try { db.notify('Test: eMitra chat email alerts', 'This is a test. Chat email alerts from your eMitra website reach this inbox.\n\nयह जाँच के लिए भेजा गया ईमेल है।'); } catch (e) { E('MAIL'); }
      au('Sent test email'); return db.mailTo ? db.mailTo() : '';
    },
    ownerChatDel(tok, id) { owner(tok); tx(() => { db.chatGet(id) || E('CHAT'); db.chatDel(id); }); au('Deleted chat ' + id); return true; },

    ownerStatus() { return { isOwner: db.isOwner(), hasPin: db.hasPin(), needCode: !!db.setupOk }; },
    ownerSetPin(pin, code) { if (!db.isOwner()) E('NOTOWNER'); if (db.hasPin()) E('STATE'); if (db.locked()) E('LOCKED');
      // on the shop's website the first PIN also needs the one-time setup code (made by setup / newSetupCode in the Apps Script editor)
      if (db.setupOk && !db.setupOk(String(code || ''))) { db.fail(); au('Wrong setup code'); E('CODE'); }
      if (!/^\S{8,32}$/.test(String(pin))) E('PINFMT'); db.setPin(String(pin)); if (db.setupDone) db.setupDone(); au('PIN created, logged in'); return db.newToken(); },
    ownerLogin(pin) {
      if (!db.isOwner()) E('NOTOWNER');
      if (db.locked()) { au('Login blocked (too many wrong PINs)'); E('LOCKED'); }
      if (!db.checkPin(String(pin || ''))) { db.fail(); au('Wrong PIN'); E('PIN'); }
      if (db.okLogin) db.okLogin();
      au('Logged in'); return db.newToken();
    },
    ownerLogout(tok) { db.dropToken(String(tok || '')); au('Logged out'); return true; },
    // installed owner app: remember this phone (opens straight in for 30 days from last use) or forget it
    ownerDevLogin() { if (!db.devOk || !db.devOk()) E('NOTOWNER'); au('Opened on remembered phone'); return db.newToken(); },
    ownerDevice(tok, op) { owner(tok); if (!db.devAdd) return ''; if (op === 'del') { db.devDel(); au('Phone forgotten'); return ''; } au('Phone remembered'); return db.devAdd(); },
    ownerPing(tok) { owner(tok); return true; },   // keeps the login alive while the owner is typing
    ownerSpeed(tok) { owner(tok); return db.speedReport ? db.speedReport() : []; },
    ownerDrive(tok,change) {
      owner(tok);
      if (!db.driveHealth) E('ACTION');
      if (change!=null) {
        if (typeof change.emails!=='string' || change.emails.length>4000) E('EMAIL');
        const emails=[...new Set(change.emails.trim().toLowerCase().split(/[\s,;]+/).filter(Boolean))].sort();
        if (emails.length>20 || emails.some(e=>e.length>160 ||
            !/^[a-z0-9_+%-]+(?:\.[a-z0-9_+%-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(e))) E('EMAIL');
        tx(()=>{
          if (change.previous!==db.driveStaff().join(',')) E('STATE');
          db.setDriveStaff(emails);
        });
        au('Updated Drive staff list');
      }
      return {emails:db.driveStaff(),...db.driveHealth()};
    },
    ownerLog(tok) { owner(tok); return db.auditList(); },
    ownerList(pin) {
      owner(pin);
      return listSum();
    },
    ownerCfg(pin) { owner(pin); const c = cfg(); return { shop: ownShop(), content:c.content||{}, services: c.services, categories: c.categories || [], updates: c.updates, quick: quickOf(c), dates: datesOf(c), mailTo: db.mailTo ? db.mailTo() : '' }; },
    ownerGet(pin, id) { owner(pin); return forOwner(db.get(id) || E('NOTFOUND')); },
    ownerFile(pin, id, fid) {
      owner(pin);
      const r = db.get(id) || E('NOTFOUND');
      const f = [...r.docs, r.preview, r.draft && r.draft.preview, r.receipt, r.pay && r.pay.proof, advProof(r)].filter(Boolean).find(x => x.id && x.id === fid) || E('NOTFOUND');
      return Object.assign({ name: f.name }, db.readFile(f.id));
    },
    ownerAct(pin, id, a, p) {
      owner(pin);
      p = p || {};
      const editing = ['new', 'review', 'correction', 'preview'];
      if (['keep', 'archive', 'restore', 'delete', 'retryPurge'].includes(a)) {
        const purge = a === 'retryPurge', cleaning = purge || a === 'delete';
        const record = tx(() => {
          const r = db.get(id) || E('NOTFOUND');
          // Review choices intentionally do not reset inactivity. Compare them separately.
          const current = reviewInfo(r);
          if (['activity', 'keep', 'archived'].some(k => p[k] !== undefined && p[k] !== current[k])) E('STATE');
          if (p.rev !== revision(r) || (r.cleanup && !cleaning)) E('STATE');
          if (purge && (r.cleanup !== 'purge' || r.status !== 'done' || r.purged ||
              !r.doneAt || r.doneAt >= db.now() - KEEP_DAYS * 864e5)) E('STATE');
          if (!purge && r.cleanup === 'purge') E('STATE');
          if (p.confirmGone) {
            if (!cleaning || !r.cleanup || r.cleanupFile !== p.confirmGone) E('STATE');
            r.confirmedGone = [...new Set([...(r.confirmedGone || []), p.confirmGone])];
          }
          delete r.cleanupFile;
          // Filing decisions do not change any customer content or consent.
          if (!cleaning) r.contentRev = r.contentRev == null ? revision(r) : r.contentRev;
          bump(r);
          if (cleaning) { r.cleanup = purge ? 'purge' : 'delete'; db.put(r); }
          else {
            if (r.status === 'done') E('STATE');
            r.reviewChoice = a === 'restore' ? '' : a;
            db.put(r);
          }
          return r;
        });
        if (cleaning) {
          try {
            if (p.confirmGone) au('Owner confirmed permanently deleted signature for ' + id);
            retryApprovals(id, record.confirmedGone);
            cleanFiles(record);
            tx(() => {
              const current = db.get(id);
              if (!current) return;
              if (current.cleanup !== record.cleanup || revision(current) !== revision(record)) E('STATE');
              if (purge) finishPurge(current);
              else db.del(id);
            });
          } catch (e) {
            noteMissing(record, e);
            au('Manual cleanup pending ' + id);
            E('CLEANUP');
          }
        }
        au(a + ' ' + id);
        return a === 'delete' ? null : forOwner(purge ? db.get(id) : record);
      }
      // a file upload is saved before taking the lock
      const replaced = [];
      let file = null;
      if (a === 'previewFile' || a === 'receipt') { const r0 = db.get(id) || E('NOTFOUND'); check(r0, p.rev); if (r0.purged) E('STATE'); file = saveFiles(r0.id, [p.file])[0] || E('FILE'); }
      try {
        const r = mut(id, p.rev, r => {
          const st = visibleStatus(r), can = (...s) => s.includes(st) || E('STATE');
          const draft = r.draft || { form: r.form, fee: r.fee, preview: r.preview, msg: '' };
          const grab = () => {
            if (p.form) { const o = {}; Object.keys(p.form).slice(0, 40).forEach(k => { o[T(k, 80)] = T(p.form[k], 300); }); draft.form = o; }
            if (p.fee !== undefined) draft.fee = feeValue(p.fee);
            if (p.msg !== undefined) draft.msg = T(p.msg, 500);
            r.draft = draft;
          };
          // Sending a preview or requesting corrections also explicitly acknowledges the upload.
          if (st === 'new' && ['receive', 'preview', 'fix', 'ready'].includes(a)) {
            mark(r, 'review', 'owner');
            r.receivedAt = r.log[r.log.length - 1].t;
            r.log[r.log.length - 1].receipt = true;
          }
          if (r.print && ['previewFile', 'preview', 'submitted'].includes(a)) E('STATE');
          switch (a) {
            case 'receive': can('new'); break;
            case 'ready':   // prints are ready: the customer pays the rest and collects them at the shop
              if (!r.print) E('STATE');
              can(...ADV_AT);
              if (['due', 'claimed'].includes(advState(r))) E('ADVANCE');
              grab(); r.fee = draft.fee; r.msg = draft.msg; delete r.draft;
              mark(r, 'signed', 'owner'); r.log[r.log.length - 1].ready = true;
              carryPayment(r, 'owner'); break;
            case 'draft':
            case 'previewFile':
              can(...editing); grab();
              if (a === 'previewFile') {
                if (draft.preview && (!r.preview || draft.preview.id !== r.preview.id)) replaced.push(draft.preview);
                draft.preview = file;
              }
              // Withdraw an outstanding invitation to sign before editing further.
              if (st === 'preview') mark(r, 'review', 'owner');
              break;
            case 'preview':
              can(...editing);
              if (['due', 'claimed'].includes(advState(r))) E('ADVANCE');
              grab();
              // Validate the merged draft, including a previously uploaded attachment.
              if (!draft.preview?.id && !Object.entries(draft.form || {}).some(([label,value]) =>
                label.trim() && /[\p{L}\p{N}]/u.test(value))) E('PREVIEW');
              if (r.preview && r.preview.id !== (draft.preview && draft.preview.id)) replaced.push(r.preview);
              Object.assign(r, draft); delete r.draft; mark(r, 'preview', 'owner'); break;
            case 'fix':
              can(...editing); grab(); r.msg = T(p.msg, 500) || E('MSG'); draft.msg = ''; mark(r, 'correction', 'owner'); break;
            // Advance before the form: ask for another amount (0 = no advance), then confirm, reject or take it in cash.
            case 'advSet': {
              can(...ADV_AT); if (r.pay || (r.adv && r.adv.pay)) E('STATE');
              const need = feeValue(p.amount);
              if (need > Math.max(r.fee, draft.fee)) E('ADVFEE');
              if (need) r.adv = { ...r.adv, need, pay: null }; else delete r.adv;
              r.log.push({ t: db.now(), s: 'advance', by: 'owner', asked: need }); break;
            }
            case 'advOk': case 'advCash':
              can(...ADV_AT); if (advState(r) !== (a === 'advOk' ? 'claimed' : 'due')) E('STATE');
              if (a === 'advCash') r.adv.pay = { amount: r.adv.need, utr: 'CASH', at: db.now(), mode: 'cash', ok: true };
              r.adv.pay.ok = true; delete r.adv.bad;
              r.log.push({ t: db.now(), s: 'advance', by: 'owner', ok: true }); break;
            case 'advBad':
              can(...ADV_AT); if (advState(r) !== 'claimed') E('STATE');
              r.adv.bad = { utr: r.adv.pay.utr, at: db.now(), why: T(p.msg, 300) };
              if (r.adv.pay.proof) replaced.push(r.adv.pay.proof);
              r.adv.pay = null; r.log.push({ t: db.now(), s: 'advance', by: 'owner', bad: true }); break;
            case 'verifyAmount':
              can('paid');
              if (!unknownAmount(r) || !Number.isFinite(p.amount) || p.amount < 0) E('PAY');
              r.pay.amount = feeValue(p.amount); r.pay.ok = true;
              r.log.push({ t: db.now(), s: 'paid', by: 'owner', verifiedAmount: p.amount }); break;
            case 'confirmPay':
              can('paid'); if (!r.pay || r.pay.ok || unknownAmount(r)) E('PAY');
              if (r.pay.amount == null) r.pay.amount = due(r);
              r.pay.ok = true; r.log.push({ t: db.now(), s: 'paid', by: 'owner' }); break;
            case 'adjust': {
              can('paid');
              const delta = paise(r.fee - amount(r));
              if (!r.pay || !r.pay.ok || !delta || !(Math.abs(p.delta - delta) < .005)) E('PAY');
              r.pay.entries = balanceEntries(r).concat({ at: db.now(), amount: delta });
              r.pay.amount = due(r);
              r.log.push({ t: db.now(), s: 'paid', by: 'owner', delta }); break;
            }
            case 'payBad': {   // UTR not found in the bank: back to "signed" so the customer can pay again
              can('paid'); if (!r.pay || r.pay.ok) E('STATE');
              r.payBad = { utr: r.pay.utr, at: db.now(), why: T(p.msg, 300) };
              if (r.pay.proof) replaced.push(r.pay.proof); r.pay = null; mark(r, 'signed', 'owner'); break;
            }
            case 'cash': can('signed'); r.pay = { amount: due(r), utr: 'CASH', at: db.now(), mode: 'cash', ok: true }; r.payBad = null; mark(r, 'paid', 'owner'); break;
            case 'submitted': can('paid'); if (!settled(r)) E('PAY'); r.appNo = T(p.appNo, 60); mark(r, 'submitted', 'owner'); break;
            case 'receipt': can('submitted', 'done'); replaced.push(r.receipt); r.receipt = file; break;
            case 'done': if (r.print) { can('paid'); if (!settled(r)) E('PAY'); } else can('submitted'); if (p.msg) r.msg = T(p.msg, 500); mark(r, 'done', 'owner'); break;
            case 'reopen': {
              can('signed', 'paid');
              const why = T(p.why, 300) || E('MSG');
              if (r.pay && r.pay.amount == null && !unknownAmount(r)) r.pay.amount = due(r);
              if (r.pay && r.pay.mode === 'advance' && !r.pay.entries) r.pay = null;   // worked out again at the next signature
              if (!r.print) (r.voided = r.voided || []).push({ img: r.sign && r.sign.img, code: r.ack && r.ack.code, name: r.sign && r.sign.name, at: db.now(), why });
              r.sign = null; r.ack = null; r.msg = why; mark(r, 'review', 'owner'); break;
            }
            default: E('ACTION');
          }
          return r;
        }, ['draft', 'previewFile', 'advSet', 'advOk', 'advCash', 'advBad'].includes(a));
        drop(replaced);
        au(a + ' ' + r.id); return forOwner(r);
      } catch (e) { if (file) discardUncommitted(id, [file]); throw e; }
    },
    ownerManage(pin, p) {
      owner(pin);
      const result = tx(()=>{
        const c=db.cfg();
        if (p.action==='content') {
          const old=c.content || {};
          const signature=x=>JSON.stringify([x.title,x.titleHi,x.intro,x.introHi,x.faq]);
          if (signature(old)!==signature(p.previous || {})) E('CHANGED');
          const text=(v,n)=>{
            if (typeof v!=='string' || v.trim().length>n) E('MSG');
            return v.trim();
          };
          const content={title:text(p.title,100),titleHi:text(p.titleHi,100),intro:text(p.intro,320),introHi:text(p.introHi,320)};
          if (p.faq!==null) {
            if (!Array.isArray(p.faq) || p.faq.length>15) E('MSG');
            content.faq=p.faq.map(row=>{
              if (!Array.isArray(row) || row.length!==4) E('MSG');
              const fields=row.map((v,i)=>text(v,i<2?150:600));
              if (!fields[0] || !fields[2]) E('MSG');
              return fields;
            });
          }
          if (Object.values(content).some(Boolean)) c.content=content;
          else delete c.content;
        } else if (p.action==='serviceOrder') {
          // Reorder only the current records under the config lock. Never accept client service data.
          const byId=new Map(c.services.map(s=>[s.id,s]));
          const current=c.services.map(s=>s.id);
          const same=ids=>Array.isArray(ids) && ids.length===current.length && current.every((id,i)=>ids[i]===id);
          if (!same(p.previous) && !same(p.ids)) E('CHANGED');
          if (!Array.isArray(p.ids) || p.ids.length!==current.length || new Set(p.ids).size!==current.length ||
              !p.ids.every(id=>byId.has(id))) E('ACTION');
          c.services=p.ids.map(id=>byId.get(id));
        } else if (p.action==='category') {
          const list=c.categories || (c.categories=[]);
          const current=list.find(x=>x.id===p.id);
          const standard=['id','cert','edu','bill','other'].includes(p.id);
          if ((!standard && !current) || current?.removed ||
              (current?.en||'')!==(p.previous?.en||'') || (current?.hi||'')!==(p.previous?.hi||'')) E('CHANGED');
          const assigned=c.services.filter(x=>serviceCategory(x)===p.id);
          if (p.remove) {
            if (p.id==='other') E('CATEGORY');
            if (JSON.stringify(assigned.map(x=>x.id).sort())!==JSON.stringify(p.assigned)) E('CHANGED');
            for (const service of assigned) service.cat='other';
            c.categories=list.filter(x=>x.id!==p.id);
            if (standard) c.categories.push({id:p.id,en:'',hi:'',removed:true});
          } else {
            const en=T(p.en,60),hi=T(p.hi,60);
            if (!en || p.en!==en || (p.hi||'')!==hi) E('CATEGORY');
            checkCategory(list,en,hi,p.id);
            if (current) Object.assign(current,{en,hi}); else list.push({id:p.id,en,hi});
          }
        } else E('ACTION');
        setCfg(c);
        return {categories:c.categories||[],services:c.services,content:c.content||{}};
      });
      au('Updated website '+p.action);
      return result;
    },
    ownerAddCategory(pin, data) {
      owner(pin);
      const en = T(data?.en,60), hi = T(data?.hi,60);
      if (!en || en !== data.en || hi !== (data.hi || '')) E('CATEGORY');
      const out = tx(() => {
        const c = db.cfg(), list = c.categories || (c.categories = []);
        checkCategory(list,en,hi);
        list.push({id:uniqueId('cat-',id=>list.some(x=>x.id===id)), en, hi});
        setCfg(c);
        return list;
      });
      au('Added category: ' + en);
      return out;
    },
    ownerSaveService(pin, s) {
      owner(pin); s = s || {};
      const o = { id: T(s.id, 40), en: T(s.en, 120) || E('NAME'), hi: T(s.hi, 120), fee: s.print ? 0 : feeValue(s.fee), active: !!s.active, cat: T(s.cat,40) || 'other',
        docs: documentList(s.docs).map(d => ({ en: T(d.en, 120), hi: T(d.hi, 120), opt: !!d.opt,
          ...(d.icon ? {icon: ['family','aadhaar','pan','home','bank','photo','sign','school','certificate','bill','ration','id','file'].includes(d.icon) ? d.icon : E('DOCS')} : {}),
          ...(d.kind ? {kind: ['any','image','pdf','signature'].includes(d.kind) ? d.kind : E('FORMAT')} : {}) })).filter(d => d.en),
        fields: (s.fields || []).slice(0, 30).map(f => T(f, 80)).filter(Boolean) };
      if (s.print) {
        o.print = {}; for (const k of PRINTS) o.print[k] = s.print[k] == null || s.print[k] === '' ? 0 : feeValue(s.print[k]);
        const rates = PRINTS.map(k => o.print[k]).filter(v => v > 0);
        if (!rates.length) E('RATES');
        o.fee = Math.min(...rates); o.docs = []; o.fields = [];
      }
      // Own advance for this service in rupees. Left out = the shop's usual percentage.
      if (s.adv != null && s.adv !== '') { o.adv = feeValue(s.adv); if (!o.print && o.adv > o.fee) E('ADVFEE'); }
      if (new Set(o.docs.map(d => d.en)).size !== o.docs.length || (!o.print && o.docs.length !== (s.docs || []).length)) E('DOCS');
      const out = tx(() => {
        const c = db.cfg();
        if (c.categories?.some(x=>x.id===o.cat && x.removed)) E('CATEGORY');
        if (!['id','cert','edu','bill','other'].includes(o.cat) && !(c.categories || []).some(x => x.id === o.cat)) E('CATEGORY');
        if (!o.id) o.id = uniqueId('s',id => c.services.some(x=>x.id===id));
        const i = c.services.findIndex(x => x.id === o.id);
        if (i >= 0 && serviceVersion(c.services[i]) === serviceVersion(o)) return c.services;
        if (s.previous !== undefined && serviceVersion(c.services[i]) !== serviceVersion(s.previous)) E('SVCCHANGED');
        if (i >= 0) c.services[i] = o; else c.services.push(o);
        setCfg(c); return c.services;
      });
      au('Saved service: ' + o.en); return out;
    },
    ownerDelService(pin, sid, previous) { owner(pin); const out = tx(() => {
      const c = db.cfg(), service = c.services.find(s=>s.id===sid);
      if (previous && service && serviceVersion(service)!==serviceVersion(previous)) E('SVCCHANGED');
      c.services = c.services.filter(s => s.id !== sid); for (const d of c.dates || []) if (d.svc===sid) d.svc=''; setCfg(c); return c.services; }); au('Deleted service ' + sid); return out; },
    ownerSaveUpdate(pin, u) {
      owner(pin); u = u || {};
      const en = T(u.en, 300) || E('MSG');
      const out = tx(() => {
        const c = db.cfg();
        const old = u.id ? c.updates.find(x => String(x.id) === String(u.id)) : null;
        if (u.id) { if (!old) E('CHANGED'); checkNotice(old,u.previous); }
        if (old) Object.assign(old, { en, hi: T(u.hi, 300), date: T(u.date, 20) || old.date });
        else { c.updates.unshift({ id: db.now(), date: T(u.date, 20), en, hi: T(u.hi, 300) }); c.updates = c.updates.slice(0, 20); }
        setCfg(c); return c.updates;
      });
      au('Saved update'); return out;
    },
    ownerAddUpdate(pin, u) { return api.ownerSaveUpdate(pin, Object.assign({}, u, { id: '' })); },
    ownerDelUpdate(pin, uid, previous) { owner(pin); const out = tx(() => { const c = db.cfg();
      checkNotice(c.updates.find(x=>String(x.id)===String(uid)),previous);
      c.updates = c.updates.filter(u => String(u.id) !== String(uid)); setCfg(c); return c.updates; }); au('Removed update'); return out; },
    ownerSaveShop(pin, s) {
      owner(pin); s = s || {};
      // shop hours: closing time must be after opening time, and at least one day open
      const hrs = s.hours ? hoursOf(s.hours) : null, vis = s.visits ? visitsOf(s.visits) : null;
      if (hrs && (hrs.on || (vis && vis.on)) && (!hrs.days.length || hrs.close <= hrs.open)) E('HOURS');
      const review = s.review === undefined ? undefined : T(s.review, 300);
      if (review && !okLink(review)) E('LINK');
      const adv = s.adv === undefined ? undefined : feeValue(s.adv);
      if (adv > 100) E('ADVPCT');
      let tok = '';
      if (s.newPin) {   // changing the PIN needs the current PIN, and logs out every other session
        if (!/^\S{8,32}$/.test(String(s.newPin))) E('PINFMT');
        if (!db.checkPin(String(s.curPin || ''))) { au('PIN change refused (wrong current PIN)'); E('CURPIN'); }
        db.setPin(String(s.newPin)); tok = db.newToken(); au('PIN changed, other sessions logged out');
      }
      tx(() => {
        const c = db.cfg();
        Object.assign(c.shop, { name: T(s.name, 80) || c.shop.name, sub: T(s.sub, 80), addr: T(s.addr, 200), phone: T(s.phone, 20), upi: T(s.upi, 80) });
        if (s.chatEmail !== undefined) c.shop.chatEmail = !!s.chatEmail;
        if (adv !== undefined) c.shop.adv = adv;
        if (hrs) c.shop.hours = hrs;
        if (vis) c.shop.visits = vis;
        if (review !== undefined) c.shop.review = review;
        setCfg(c);
      });
      au('Saved settings');
      const result = { shop: ownShop(), tok };
      // A log read failure must not turn an already committed save into a retry.
      try { result.log = db.auditList(); } catch (ignored) {}
      try { result.catalogue = api.getPublic(); } catch (ignored) {}
      return result;
    },
    /* Runs daily: 30 days after a job is completed, deletes the documents, the signature picture and the form details.
       Also deletes chats 30 days after their last message, and visit bookings 30 days after the visit date.
       Kept: request ID, name, mobile, service, dates, and the approval code (with a note that it matched at deletion time). */
    purgeOld() {
      retryApprovals();
      const cut = db.now() - KEEP_DAYS * 864e5; let n = 0;
      db.all().forEach(r0 => {
        if (r0.status !== 'done' || !r0.doneAt || r0.doneAt >= cut || r0.purged) return;
        if (r0.cleanup === 'delete') return;
        let job;
        try {
          job = tx(() => {
            const r = db.get(r0.id);
            if (!r || r.status !== 'done' || !r.doneAt || r.doneAt >= cut || r.purged || r.cleanup === 'delete') return null;
            if (!r.cleanup) { r.cleanup = 'purge'; bump(r); db.put(r); }
            return r;
          });
          if (!job) return;
          cleanFiles(job);
          tx(() => {
            const r = db.get(job.id);
            if (!r || r.cleanup !== 'purge' || revision(r) !== revision(job)) return;
            finishPurge(r); n++;
          });
        } catch (e) { if (job) noteMissing(job, e); au('Completed cleanup pending ' + r0.id); }
      });
      // chats: deleted 30 days after the last message
      if (db.chatAll) db.chatAll().forEach(c => {
        if (c.last >= cut) return;
        tx(() => {
          const latest = db.chatGet(c.id);
          if (latest && latest.last < cut) { db.chatDel(c.id); n++; }
        });
      });
      // visit bookings: deleted 30 days after the visit date
      const dcut = dayStr(cut);
      if (db.visitAll) db.visitAll().forEach(v => {
        if (v.date < dcut) tx(() => {
          const latest=db.visitGet(v.id);
          if (latest && latest.date < dcut) { db.visitDel(v.id); n++; }
        });
      });
      return n;
    }
  };
  // Speed: every document of one request in ONE call (for "Download all" and instant View)
  api.ownerFiles = (tok, id) => { owner(tok); const r = db.get(id) || E('NOTFOUND'); return r.docs.filter(d => d.id).map(d => Object.assign({ id: d.id, name: d.name, label: d.label }, db.readFile(d.id))); };
  // Speed: the owner dashboard gets everything it needs in ONE call (one Google start-up instead of four)
  // Read versions first. A concurrent change then forces a refresh on the next poll.
  const versions = () => db.versions ? db.versions() : {};
  api.ownerBoot = tok => { owner(tok); return { versions: versions(), list: listSum(), cfg: api.ownerCfg(tok), chats: api.ownerChats(tok), visits: api.ownerVisits(tok) }; };
  // Background check while the dashboard is open: new chats, and (when asked) new or changed requests and visits.
  // Like other background checks it does not keep the login alive.
  api.ownerPoll = (tok, w) => {
    owner(tok, true);
    w = w || {};
    const v = versions(), seen = w.versions || {}, o = { versions: v };
    // Unknown versions (older clients, cache eviction) always get a full result.
    if (!v.chatv || v.chatv !== seen.chatv) o.chats = api.ownerChats(tok, true);
    if (w.list && (!v.rqv || v.rqv !== seen.rqv)) o.list = listSum();
    if (w.visits && (!v.visitv || v.visitv !== seen.visitv)) o.visits = api.ownerVisits(tok, true);
    // Do not acknowledge a change while the visits tab is closed.
    if (!w.visits) o.versions = { ...v, visitv: seen.visitv || '' };
    return o;
  };
  /* Phone alerts while the app is closed (needs the Google backend; not in the demo).
     op 'key': the public signing key the phone needs; 'add': this phone's push address, gives back the phone's secret key;
     'del': stop alerts on this phone ('*' = on every phone); 'test': send a test alert. */
  api.ownerPush = (tok, op, ep) => {
    owner(tok); if (!db.push) E('NOPUSH');
    if (op === 'key') return { pub: db.push.pub(), n: db.push.count() };
    if (op === 'add') { const k = db.push.add(ep); au('Turned on phone alerts on a device'); return { k, n: db.push.count() }; }
    if (op === 'del') { db.push.del(ep === '*' ? '*' : String(ep || '')); if (ep === '*') au('Turned off phone alerts on every device'); return { n: db.push.count() }; }
    if (op === 'test') { db.push.send('Test alert', 'Phone alerts work. New requests, payments and chats will show like this.', 'test'); return { n: db.push.count() }; }
    E('ACTION');
  };
  // the owner's phone asks what is new after a wake-up (secret key from 'add'; never shown to customers)
  api.pushPeek = (k, since) => { if (!db.push) E('NOPUSH'); return db.push.peek(k, since); };
  return api;
}
