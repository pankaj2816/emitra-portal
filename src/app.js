{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DEMO = !!window.MOCK;
const UKEY = 'mcc-emitra-ui2';
const ui = { lang: 'en', role: 'customer', view: 'home', q: '', svc: null, pin: '', filter: 'open', mine: [], oq: '' };
try { const u = JSON.parse(localStorage.getItem(UKEY) || '{}'); if (u.lang) ui.lang = u.lang; if (Array.isArray(u.mine)) ui.mine = u.mine; } catch (e) {}
const saveUi = () => { try { localStorage.setItem(UKEY, JSON.stringify({ lang: ui.lang, mine: ui.mine.slice(0, 10) })); } catch (e) {} };
const L = (en, hi) => ui.lang === 'hi' && hi ? hi : en;
const nm = o => o ? (ui.lang === 'hi' && o.hi ? o.hi : o.en) : '';
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const fmt = ts => new Date(ts).toLocaleString(ui.lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const rupee = n => '₹' + Number(n || 0).toLocaleString('en-IN');
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3500); };

/* ---------- server calls ---------- */
const ERR = {
  PIN: ['Wrong PIN', 'गलत PIN'], SESSION: ['Logged out for safety after 15 minutes without use. Please log in again.', 'सुरक्षा के लिए 15 मिनट तक इस्तेमाल न होने पर लॉग आउट हो गया। फिर से लॉगिन करें।'], NOTOWNER: ['Owner tools work only from the owner link, signed in to the shop Google account.', 'संचालक टूल केवल संचालक लिंक से, दुकान के Google खाते में लॉगिन होकर चलते हैं।'], LOCKED: ['Too many wrong PINs. Try again in 15 minutes.', 'बहुत बार गलत PIN। 15 मिनट बाद कोशिश करें।'],
  NOTFOUND: ['No request found with this ID and mobile.', 'इस संख्या और मोबाइल से कोई आवेदन नहीं मिला।'],
  DETAILS: ['Please fill your name and a 10-digit mobile number.', 'कृपया नाम और 10 अंकों का मोबाइल नंबर भरें।'],
  CONSENT: ['Please tick the consent box.', 'कृपया सहमति बॉक्स पर टिक करें।'], DOCS: ['Please upload all required documents.', 'कृपया सभी ज़रूरी दस्तावेज़ अपलोड करें।'],
  BIG: ['File too large.', 'फ़ाइल बहुत बड़ी है।'], STATE: ['This request has changed. Refreshing.', 'आवेदन बदल गया है। फिर से लोड हो रहा है।'],
  FULL: ['Demo storage is full in this browser. Use Owner > Settings > Reset demo.', 'इस ब्राउज़र में डेमो स्टोरेज भर गया।'],
  PINFMT: ['PIN must be 6 to 10 digits.', 'PIN 6 से 10 अंकों का होना चाहिए।'], SETUP: ['The site is not set up yet. Run setup() in Apps Script.', 'साइट अभी सेटअप नहीं हुई है।']
};
let busy = 0;
const call = (fn, ...a) => new Promise((res, rej) => {
  busy++; $('#busy').classList.add('on');
  const done = () => { if (--busy <= 0) { busy = 0; $('#busy').classList.remove('on'); } };
  const ok = v => { done(); res(v); }, bad = e => { done(); rej(e); };
  if (window.google && google.script && google.script.run) google.script.run.withSuccessHandler(ok).withFailureHandler(bad)[fn](...a);
  else setTimeout(() => { try { ok(JSON.parse(JSON.stringify(window.MOCK[fn](...a) ?? null))); } catch (e) { bad(e); } }, 150);
});
const fail = e => { const m = String(e && e.message || e); const k = Object.keys(ERR).find(k => new RegExp('\\b' + k + '\\b').test(m)); toast(k ? L(...ERR[k]) : L('Something went wrong. Please try again.', 'कुछ गड़बड़ हुई। फिर से कोशिश करें।')); return k; };

/* ---------- data in the page ---------- */
let P = null;    // public: shop, services, updates
let R = null;    // customer's open request
let RM = '';     // its mobile
let O = null;    // owner: list + cfg
let OR = null;   // owner's open request
let pending = {};

const ST = { new: ['Received', 'प्राप्त हुआ'], review: ['Being prepared', 'तैयार हो रहा है'], correction: ['Needs correction', 'सुधार चाहिए'], preview: ['Ready for your review', 'आपकी जाँच के लिए तैयार'], signed: ['Signed, payment due', 'साइन हो गया, भुगतान बाकी'], paid: ['Payment sent', 'भुगतान भेजा गया'], submitted: ['Submitted on portal', 'पोर्टल पर जमा'], done: ['Completed', 'पूरा हुआ'] };
const stl = s => L(...(ST[s] || [s]));
const chip = s => `<span class="chip ${esc(s)}">${esc(stl(s))}</span>`;
const STEPS = [['Received', 'प्राप्त'], ['Form ready', 'फॉर्म तैयार'], ['Signed', 'साइन'], ['Paid', 'भुगतान'], ['Submitted', 'जमा'], ['Done', 'पूरा']];
const stepIdx = r => ({ new: 0, review: 0, correction: 0, preview: 1, signed: 2, paid: r.pay && r.pay.ok ? 3 : 2, submitted: 4, done: 5 })[r.status];
const svcById = id => (P ? P.services : []).concat(O ? O.cfg.services : []).find(s => s.id === id);
const isSig = d => /signature/i.test(d.en);
const CONSENT_SIGN = ['I have checked all details above. They are correct and I allow the shop to submit this form for me.', 'मैंने ऊपर की सारी जानकारी जाँच ली है। वह सही है और मैं दुकान को मेरा फॉर्म जमा करने की अनुमति देता/देती हूँ।'];
const CONSENT_UP = ['My documents will be used only for this form and deleted 30 days after the work is completed.', 'मेरे दस्तावेज़ केवल इसी फॉर्म के लिए उपयोग होंगे और काम पूरा होने के 30 दिन बाद हटा दिए जाएँगे।'];

/* ---------- files ---------- */
const rawRead = f => new Promise((res, rej) => { if (f.size > 1.5e6) return rej(new Error('BIG')); const r = new FileReader(); r.onload = () => res({ name: f.name, type: f.type || 'application/octet-stream', data: r.result }); r.onerror = () => rej(new Error('read')); r.readAsDataURL(f); });
const readFile = f => new Promise((res, rej) => {
  if (!/^image\//.test(f.type)) return rawRead(f).then(res, rej);
  const u = URL.createObjectURL(f), img = new Image();
  img.onload = () => { const m = 1400, s = Math.min(1, m / Math.max(img.width, img.height)), c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height); x.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(u); res({ name: f.name.replace(/\.\w+$/, '') + '.jpg', type: 'image/jpeg', data: c.toDataURL('image/jpeg', .72) }); };
  img.onerror = () => { URL.revokeObjectURL(u); rawRead(f).then(res, rej); }; img.src = u;
});
function showFile(f, title, url) {
  if (!f || !f.data) return toast(L('This file was deleted.', 'यह फ़ाइल हटा दी गई है।'));
  const link = url ? `<p><a href="${esc(url)}" target="_blank" rel="noopener">${L('Open in Google Drive', 'Google Drive में खोलें')}</a></p>` : '';
  if (/^data:image\//.test(f.data)) return openModal(title || f.name, `<img src="${esc(f.data)}" alt="">${link}`);
  try { const b = atob(f.data.split(',')[1]), u8 = new Uint8Array(b.length); for (let k = 0; k < b.length; k++) u8[k] = b.charCodeAt(k); const bu = URL.createObjectURL(new Blob([u8], { type: f.type })); openModal(title || f.name, `<p>${esc(f.name)}</p><a class="btn pri" href="${bu}" target="_blank" rel="noopener">${L('Open file', 'फ़ाइल खोलें')}</a>${link}`); } catch (e) { toast(L('Could not open file', 'फ़ाइल नहीं खुली')); }
}
const fileTile = (d, act, arg) => `<button class="thumb" data-act="${act}" data-arg="${esc(arg)}"><div class="pdf">${esc((d.name.split('.').pop() || 'FILE').toUpperCase())}</div><span>${esc(d.label || d.name)}</span></button>`;

/* ---------- header ---------- */
function top() {
  const s = (P && P.shop) || { name: 'Mohit Cyber Cafe', sub: 'eMitra Kendra' };
  $('#top').innerHTML = `<div class="brand" data-act="home"><div class="logo">${esc(s.name.trim()[0] || 'M')}</div><div><b>${esc(s.name)}</b><small>${esc(s.sub)}</small></div></div>
  <div class="tabs"><button class="${ui.role === 'customer' ? 'on' : ''}" data-act="role" data-arg="customer">${L('Customer', 'ग्राहक')}</button><button class="${ui.role === 'owner' ? 'on' : ''}" data-act="role" data-arg="owner">${L('Owner', 'संचालक')}</button><button data-act="lang" aria-label="Language">${ui.lang === 'hi' ? 'English' : 'हिंदी'}</button></div>`;
  $('#foot').textContent = [s.name, s.sub, s.addr, s.phone].filter(Boolean).join(' · ');
  $('#footnote').textContent = DEMO ? L('Demo: data stays in this browser only.', 'डेमो: डेटा केवल इसी ब्राउज़र में रहता है।') : L('Documents are kept privately and deleted 30 days after completion.', 'दस्तावेज़ निजी रखे जाते हैं और काम पूरा होने के 30 दिन बाद हटा दिए जाते हैं।');
  document.documentElement.lang = ui.lang === 'hi' ? 'hi' : 'en';
  const db = $('#demobar'); if (DEMO) { db.hidden = false; db.textContent = L('Preview only: documents uploaded here are NOT sent to the shop. For real work, please visit the shop.', 'केवल प्रीव्यू: यहाँ अपलोड किए दस्तावेज़ दुकान तक नहीं पहुँचते। असली काम के लिए कृपया दुकान पर आएँ।'); }
}

/* ---------- customer views ---------- */
const heroArt = `<svg viewBox="0 0 400 300" aria-hidden="true"><ellipse cx="200" cy="282" rx="170" ry="12" fill="#000" opacity=".18"/>
<g transform="rotate(-6 160 150)"><rect x="60" y="30" width="190" height="240" rx="12" fill="#fff"/><path d="M60 42a12 12 0 0 1 12-12h166a12 12 0 0 1 12 12v18H60z" fill="#ffb02e"/><g fill="#ead7dd"><rect x="80" y="80" width="120" height="10" rx="5"/><rect x="80" y="104" width="150" height="10" rx="5"/><rect x="80" y="128" width="100" height="10" rx="5"/><rect x="80" y="152" width="140" height="10" rx="5"/><rect x="80" y="176" width="90" height="10" rx="5"/></g>
<path d="M84 228c14-22 24-4 34-12s12-18 22-6 14 10 26-2" fill="none" stroke="#2a1660" stroke-width="3.5" stroke-linecap="round"/><circle cx="214" cy="222" r="22" fill="none" stroke="#7a1636" stroke-width="3"/><path d="M204 222l7 7 13-14" fill="none" stroke="#7a1636" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g>
<g transform="translate(232 96)"><rect width="120" height="190" rx="18" fill="#2b0a17"/><rect x="8" y="14" width="104" height="160" rx="10" fill="#fff"/><g fill="#7a1636"><rect x="24" y="36" width="20" height="20"/><rect x="76" y="36" width="20" height="20"/><rect x="24" y="88" width="20" height="20"/><rect x="52" y="62" width="10" height="10"/><rect x="66" y="76" width="10" height="10"/><rect x="80" y="92" width="14" height="14"/><rect x="52" y="40" width="10" height="10"/><rect x="38" y="66" width="10" height="10"/></g><rect x="24" y="128" width="72" height="26" rx="8" fill="#ffb02e"/><text x="60" y="146" text-anchor="middle" font-family="Mukta,sans-serif" font-weight="800" font-size="14" fill="#2a1300">UPI</text></g></svg>`;

function vHome() {
  const ups = P.updates.slice(0, 3);
  return `<section class="hero band"><div class="wrap"><div>
  <h1>${L('Government forms, without the queue', 'सरकारी फॉर्म, बिना लाइन के')}</h1>
  <p>${L('Choose your service, upload documents from your phone, check the filled form, sign with your finger and pay by UPI. We submit it for you.', 'अपनी सेवा चुनें, फ़ोन से दस्तावेज़ अपलोड करें, भरा हुआ फॉर्म जाँचें, उंगली से साइन करें और UPI से भुगतान करें। फॉर्म हम जमा करेंगे।')}</p>
  <div class="search"><input id="q" type="search" placeholder="${L('Search a service, e.g. PAN', 'सेवा खोजें, जैसे पैन')}" value="${esc(ui.q)}" aria-label="${L('Search', 'खोजें')}"></div>
  <div class="track"><b>${L('Track your request', 'अपना आवेदन देखें')}</b><div class="row" style="margin-top:8px"><input id="tid" placeholder="${L('Request ID, e.g. MC-1001', 'आवेदन संख्या, जैसे MC-1001')}" autocomplete="off"><input id="tmob" inputmode="numeric" maxlength="10" placeholder="${L('Mobile number', 'मोबाइल नंबर')}"><button class="gold" data-act="track">${L('Find', 'खोजें')}</button></div>${DEMO ? `<p class="small" style="margin:8px 0 0;opacity:.85">${L('Demo: try MC-1003 with 9000000001', 'डेमो: MC-1003 और 9000000001 आज़माएँ')}</p>` : ''}</div>
  </div>${heroArt}</div></section>
  ${ups.length ? `<div class="news"><div class="wrap"><b>${L('Updates', 'सूचनाएँ')}</b>${ups.map(u => `<span>${esc(u.date)}: ${esc(nm(u))}</span>`).join('')}</div></div>` : ''}
  ${ui.mine.length ? `<section class="band" style="padding-bottom:0"><div class="wrap"><h2>${L('Your requests on this phone', 'इस फ़ोन से भेजे गए आवेदन')}</h2><div class="grid">${ui.mine.map(m => `<button class="svc" data-act="open" data-arg="${esc(m.id)}|${esc(m.mobile)}"><div class="top"><b>${esc(nm(m.svcName))}</b></div><small>${esc(m.id)} · ${esc(m.name)}</small></button>`).join('')}</div></div></section>` : ''}
  <section class="band"><div class="wrap"><h2>${L('Services', 'सेवाएँ')}</h2><div class="grid" id="sgrid">${svcCards()}</div></div></section>`;
}
function svcCards() {
  const q = ui.q.trim().toLowerCase();
  const list = P.services.filter(s => !q || (s.en + ' ' + s.hi).toLowerCase().includes(q));
  if (!list.length) return `<p class="muted">${L('No service found. Ask us at the shop.', 'कोई सेवा नहीं मिली। दुकान पर पूछें।')}</p>`;
  return list.map(s => `<button class="svc" data-act="svc" data-arg="${esc(s.id)}"><div class="top"><b>${esc(nm(s))}</b><span class="fee">${rupee(s.fee)}</span></div><small>${s.docs.filter(d => !d.opt).length} ${L('documents needed', 'दस्तावेज़ ज़रूरी')}</small></button>`).join('');
}
const docRows = (s, again) => s.docs.map((d, i) => `<div class="doc"><div class="n">${esc(nm(d))} ${d.opt ? `<span class="opt">(${L('if you have', 'अगर हो')})</span>` : ''}<div class="ok">${pending[i] ? '✓ ' + esc(pending[i].name) : ''}</div></div><div class="row">${isSig(d) ? `<button class="sm pri" data-act="drawDoc" data-arg="${i}">${L('Sign on screen', 'स्क्रीन पर साइन करें')}</button>` : ''}<label class="btn sm" style="margin:0">${again ? L('Upload again', 'फिर से अपलोड करें') : pending[i] ? L('Change', 'बदलें') : isSig(d) ? L('Upload photo', 'फोटो अपलोड करें') : L('Choose file', 'फ़ाइल चुनें')}<input type="file" accept="image/*,application/pdf" data-doc="${i}" hidden></label></div></div>`).join('');
function vService() {
  const s = P.services.find(x => x.id === ui.svc); if (!s) return vHome();
  return `<section class="band"><div class="wrap"><button class="sm" data-act="home">← ${L('Back', 'वापस')}</button>
  <h1 style="margin-top:14px">${esc(nm(s))}</h1><p class="muted">${L('Service fee', 'सेवा शुल्क')}: <b class="fee">${rupee(s.fee)}</b> · ${L('Government fee, if any, is told before you pay.', 'सरकारी शुल्क (अगर हो) भुगतान से पहले बताया जाएगा।')}</p>
  <div class="two"><div class="card"><h3>${L('Upload documents', 'दस्तावेज़ अपलोड करें')}</h3><p class="muted small">${L('Clear photo or PDF. Photos are made smaller automatically.', 'साफ़ फोटो या PDF। फोटो अपने आप छोटी हो जाती है।')}</p>${docRows(s)}</div>
  <div class="card"><h3>${L('Your details', 'आपकी जानकारी')}</h3>
  <label for="cn">${L('Full name', 'पूरा नाम')}</label><input id="cn" autocomplete="name">
  <label for="cm">${L('Mobile number', 'मोबाइल नंबर')}</label><input id="cm" inputmode="numeric" maxlength="10" autocomplete="tel">
  <label for="cnote">${L('Anything we should know? (optional)', 'कुछ बताना है? (वैकल्पिक)')}</label><textarea id="cnote"></textarea>
  <label class="chk"><input type="checkbox" id="cok"><span>${esc(L(...CONSENT_UP))}</span></label>
  <p></p><button class="pri" data-act="submitReq" style="width:100%">${L('Send documents', 'दस्तावेज़ भेजें')}</button></div></div></div></section>`;
}
function vTrack() {
  const r = R; if (!r) return vHome();
  const s = svcById(r.svc), k = stepIdx(r);
  let main = '';
  if (r.status === 'correction') {
    main = `<div class="card"><h3>${L('Please correct', 'कृपया सुधार करें')}</h3><div class="note bad">${esc(r.msg)}</div>${s ? docRows(s, true) : ''}<p></p><button class="pri" data-act="resend">${L('Send again', 'फिर से भेजें')}</button></div>`;
  } else if (r.status === 'preview') {
    main = `<div class="card"><h3>${L('Check your form', 'अपना फॉर्म जाँचें')}</h3>${r.msg ? `<div class="note"><b>${L('Message from shop', 'दुकान से संदेश')}:</b> ${esc(r.msg)}</div>` : ''}
    ${formTable(r.form)}${r.preview ? `<p><b>${L('Form preview', 'फॉर्म का प्रीव्यू')}</b></p><div class="thumbs">${fileTile(r.preview, 'custFile', 'preview')}</div>` : ''}</div>
    <div class="card"><h3>${L('Approve and sign', 'स्वीकार करें और साइन करें')}</h3>
    <label>${L('Sign with your finger', 'उंगली से साइन करें')}</label><canvas class="sig" id="sig"></canvas><div class="row" style="margin-top:8px"><button class="sm" data-act="clearSig">${L('Clear', 'मिटाएँ')}</button></div>
    <label for="sname">${L('Type your full name', 'अपना पूरा नाम लिखें')}</label><input id="sname">
    <label class="chk"><input type="checkbox" id="sok"><span>${esc(L(...CONSENT_SIGN))}</span></label>
    <p></p><div class="row"><button class="pri" data-act="sign">${L('Approve and sign', 'स्वीकार करें और साइन करें')}</button><button class="bad" data-act="issue">${L('Something is wrong', 'कुछ गलत है')}</button></div>
    <div id="issueBox" hidden><label for="itext">${L('What should we change?', 'क्या बदलना है?')}</label><textarea id="itext"></textarea><p></p><button data-act="sendIssue">${L('Send to shop', 'दुकान को भेजें')}</button></div></div>`;
  } else if (r.status === 'signed') {
    main = payCard(r);
  } else if (r.status === 'paid') {
    main = `<div class="card"><h3>${L('Payment sent', 'भुगतान भेजा गया')}</h3><p>UTR: <b>${esc(r.pay.utr)}</b></p><p class="muted">${r.pay.ok ? L('Payment confirmed. We are submitting your form now.', 'भुगतान की पुष्टि हो गई। हम आपका फॉर्म जमा कर रहे हैं।') : L('The shop will confirm your payment and submit the form.', 'दुकान आपके भुगतान की पुष्टि करके फॉर्म जमा करेगी।')}</p></div>`;
  } else if (r.status === 'submitted' || r.status === 'done') {
    main = `<div class="card"><h3>${r.status === 'done' ? L('Completed', 'पूरा हुआ') : L('Submitted on the portal', 'पोर्टल पर जमा हो गया')}</h3>${r.appNo ? `<p class="muted">${L('Application number', 'आवेदन क्रमांक')}</p><div class="big">${esc(r.appNo)}</div>` : ''}${r.msg ? `<div class="note">${esc(r.msg)}</div>` : ''}${r.receipt && !r.purged ? `<p><b>${L('Receipt / certificate', 'रसीद / प्रमाण पत्र')}</b></p><div class="thumbs">${fileTile(r.receipt, 'custFile', 'receipt')}</div>` : ''}</div>`;
  } else {
    main = `<div class="card"><h3>${L('We have your documents', 'आपके दस्तावेज़ मिल गए')}</h3><p>${L('We will check them and fill your form. When the form is ready you will see it here to check and sign. Save your request ID.', 'हम इन्हें जाँचकर आपका फॉर्म भरेंगे। फॉर्म तैयार होने पर आप यहीं जाँचकर साइन कर सकेंगे। अपनी आवेदन संख्या सँभाल कर रखें।')}</p>${r.msg ? `<div class="note">${esc(r.msg)}</div>` : ''}</div>`;
  }
  return `<section class="band"><div class="wrap"><div class="row sp"><button class="sm" data-act="home">← ${L('Back', 'वापस')}</button><button class="sm" data-act="refresh">${L('Refresh', 'रीफ़्रेश')}</button></div>
  <div class="card" style="margin-top:14px"><div class="row sp"><div><p class="muted small" style="margin:0">${L('Request ID', 'आवेदन संख्या')}</p><div class="big">${esc(r.id)}</div></div>${chip(r.status)}</div>
  <h2 style="margin-top:12px">${esc(nm(r.svcName))}</h2><p class="muted">${esc(r.name)} · ${esc(r.mobile)}</p>
  <div class="steps">${STEPS.map((x, i) => `<i class="${i <= k ? 'on' : ''}"></i>`).join('')}</div><div class="stepl">${STEPS.map(x => `<span>${esc(L(...x))}</span>`).join('')}</div></div>
  ${main}
  ${r.sign ? `<div class="card"><h3>${L('Your approval', 'आपकी स्वीकृति')}</h3>${r.sigImg ? `<img class="sigimg" src="${esc(r.sigImg)}" alt="">` : ''}<p class="muted small">${esc(r.sign.name)} · ${esc(fmt(r.sign.at))}</p>${r.ack ? `<button class="pri" data-act="viewAck">${L('View my approval copy', 'मेरी स्वीकृति की कॉपी देखें')}</button>` : ''}</div>` : ''}
  ${voidNote(r)}
  <div class="card"><h3>${L('Documents you sent', 'आपके भेजे दस्तावेज़')}</h3>${r.purged ? `<p class="muted">${L('Deleted 30 days after completion, as promised.', 'वादे के अनुसार काम पूरा होने के 30 दिन बाद हटा दिए गए।')}</p>` : `<ul>${r.docs.map(d => `<li>${esc(d.label)} <span class="muted small">(${esc(d.name)})</span></li>`).join('')}</ul>`}</div></div></section>`;
}
const formTable = f => { const keys = Object.keys(f || {}).filter(k => f[k]); return keys.length ? `<table class="kv"><tbody>${keys.map(k => `<tr><td>${esc(k)}</td><td><b>${esc(f[k])}</b></td></tr>`).join('')}</tbody></table>` : ''; };
function payCard(r) {
  const upi = (P.shop.upi || '').trim(), link = upi ? `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(P.shop.name)}&am=${r.fee}&cu=INR&tn=${encodeURIComponent(r.id)}` : '';
  let qr = '';
  if (upi && window.qrcode) { try { const q = qrcode(0, 'M'); q.addData(link); q.make(); qr = `<div class="qr">${q.createSvgTag(5, 2)}</div>`; } catch (e) {} }
  if (!qr) qr = `<div class="qrph">${upi ? L('QR could not load. Use the UPI ID below.', 'QR लोड नहीं हुआ। नीचे दी UPI ID से भुगतान करें।') : L('The shop has not added a UPI ID yet. Please pay at the shop.', 'दुकान ने अभी UPI ID नहीं जोड़ी है। कृपया दुकान पर भुगतान करें।')}</div>`;
  return `<div class="card"><h3>${L('Pay', 'भुगतान करें')} <span class="fee">${rupee(r.fee)}</span></h3><div class="two"><div>${qr}${upi ? `<p class="small" style="margin-top:8px">UPI ID: <b>${esc(upi)}</b></p><a class="btn" href="${esc(link)}">${L('Open UPI app', 'UPI ऐप खोलें')}</a>` : ''}</div>
  <div><p>${L('Scan with any UPI app: PhonePe, Google Pay, Paytm or BHIM. Then enter the UTR number shown after payment.', 'किसी भी UPI ऐप से स्कैन करें: PhonePe, Google Pay, Paytm या BHIM। फिर भुगतान के बाद दिखा UTR नंबर लिखें।')}</p>
  <label for="utr">${L('UTR / transaction number (12 digits)', 'UTR / ट्रांज़ैक्शन नंबर (12 अंक)')}</label><input id="utr" inputmode="numeric" maxlength="12"><p></p><button class="pri" data-act="paid">${L('I have paid', 'मैंने भुगतान कर दिया')}</button>
  <p class="muted small" style="margin-top:10px">${L('You can also pay in cash at the shop.', 'आप दुकान पर नकद भी दे सकते हैं।')}</p></div></div></div>`;
}
const voidNote = r => r.voided && r.voided.length ? `<div class="card"><h3>${L('Cancelled approvals', 'रद्द स्वीकृतियाँ')}</h3>${r.voided.map(v => `<p class="small">${esc(v.code || '')} · ${esc(v.name || '')} · ${L('cancelled', 'रद्द')} ${esc(fmt(v.at))}: ${esc(v.why)}</p>`).join('')}</div>` : '';
const ackText = a => `${a.shop} - ${L('Customer approval', 'ग्राहक स्वीकृति')}\n${a.id} | ${a.svcName.en}\n${a.name} | ${a.mobile}\n${Object.entries(a.form).filter(x => x[1]).map(([k, v]) => k + ': ' + v).join('\n')}\n${L('Amount', 'राशि')}: ${rupee(a.fee)}\n${L('Signed by', 'साइन किया')}: ${a.signName}, ${fmt(a.at)}\n${L('Verification code', 'सत्यापन कोड')}: ${a.code}`;
function ackHtml(r) {
  const a = r.ack, toNum = ui.role === 'owner' ? a.mobile : ((P.shop.phone || '').replace(/\D/g, '').slice(-10));
  const wa = `https://wa.me/${toNum ? '91' + encodeURIComponent(toNum) : ''}?text=${encodeURIComponent(ackText(a))}`;
  return `<div style="border:2px solid var(--rani2);border-radius:14px;padding:18px;max-width:640px">
  <div class="row sp"><div><b style="font-size:20px">${esc(a.shop)}</b><div class="muted small">${L('Customer approval of filled form', 'भरे हुए फॉर्म की ग्राहक स्वीकृति')}</div></div><div class="big" style="font-size:28px">${esc(a.id)}</div></div>
  <h3 style="margin-top:14px">${esc(nm(a.svcName))}</h3><table class="kv"><tbody><tr><td>${L('Customer', 'ग्राहक')}</td><td><b>${esc(a.name)}</b> · ${esc(a.mobile)}</td></tr>${Object.entries(a.form).filter(x => x[1]).map(([k, v]) => `<tr><td>${esc(k)}</td><td><b>${esc(v)}</b></td></tr>`).join('')}<tr><td>${L('Amount', 'राशि')}</td><td><b>${rupee(a.fee)}</b></td></tr>${a.preview ? `<tr><td>${L('Preview file', 'प्रीव्यू फ़ाइल')}</td><td>${esc(a.preview)}</td></tr>` : ''}</tbody></table>
  <p class="small" style="margin-top:12px">“${esc(a.consent)}”</p>
  ${r.sigImg ? `<img class="sigimg" src="${esc(r.sigImg)}" alt="">` : ''}<p class="small"><b>${esc(a.signName)}</b> · ${esc(fmt(a.at))}</p>
  <div class="note"><span class="muted small">${L('Verification code', 'सत्यापन कोड')}</span><div style="font-size:24px;font-weight:800;letter-spacing:.04em">${esc(a.code)}</div><div class="small">${r.ackOk ? '✓ ' + L('Matches the current record. Nothing changed after signing.', 'मौजूदा रिकॉर्ड से मेल खाता है। साइन के बाद कुछ नहीं बदला।') : '⚠ ' + L('The record changed after signing.', 'साइन के बाद रिकॉर्ड बदला गया।')}</div></div>
  <p class="muted small">${L('Both customer and shop keep this copy. If anything on the form is changed later, the code will not match and the customer must sign again.', 'यह कॉपी ग्राहक और दुकान दोनों के पास रहती है। फॉर्म में बाद में कुछ भी बदला गया तो कोड मेल नहीं खाएगा और ग्राहक को दोबारा साइन करना होगा।')}</p>
  <div class="row"><a class="btn pri" href="${esc(wa)}" target="_blank" rel="noopener">${ui.role === 'owner' ? L('Send copy on WhatsApp', 'WhatsApp पर कॉपी भेजें') : L('Save copy on WhatsApp', 'WhatsApp पर कॉपी रखें')}</a><button data-act="copyAck">${L('Copy text', 'टेक्स्ट कॉपी करें')}</button></div></div>`;
}

/* ---------- owner views ---------- */
function vLogin() {
  const st = ui.ost || { isOwner: true, hasPin: true };
  if (!st.isOwner) return `<section class="band"><div class="wrap" style="max-width:520px"><div class="card"><h2>${L('Owner login', 'संचालक लॉगिन')}</h2><p>${L('For safety, owner tools open only from the private owner link, while signed in to the shop\'s Google account. Nobody else can open them, even if they know the PIN.', 'सुरक्षा के लिए संचालक टूल केवल निजी संचालक लिंक से, दुकान के Google खाते में लॉगिन होकर खुलते हैं। PIN पता होने पर भी कोई और इन्हें नहीं खोल सकता।')}</p></div></div></section>`;
  if (!st.hasPin) return `<section class="band"><div class="wrap" style="max-width:420px"><div class="card"><h2>${L('Set your owner PIN', 'अपना संचालक PIN बनाएँ')}</h2><p class="muted small">${L('First time only. 6 to 10 digits. It is stored in coded (hashed) form and is never shown to anyone.', 'केवल पहली बार। 6 से 10 अंक। यह कोड (hash) के रूप में रखा जाता है और किसी को नहीं दिखता।')}</p><label for="np1">${L('New PIN', 'नया PIN')}</label><input id="np1" type="password" inputmode="numeric" autocomplete="new-password"><label for="np2">${L('Type it again', 'फिर से लिखें')}</label><input id="np2" type="password" inputmode="numeric" autocomplete="new-password"><p></p><button class="pri" data-act="setPin" style="width:100%">${L('Save PIN', 'PIN सेव करें')}</button></div></div></section>`;
  return `<section class="band"><div class="wrap" style="max-width:420px"><div class="card"><h2>${L('Owner login', 'संचालक लॉगिन')}</h2><label for="pin">PIN</label><input id="pin" type="password" inputmode="numeric" autocomplete="off">${DEMO ? `<p class="muted small" style="margin-top:6px">${L('Demo PIN is 123456.', 'डेमो PIN 123456 है।')}</p>` : ''}<p></p><button class="pri" data-act="login" style="width:100%">${L('Open dashboard', 'डैशबोर्ड खोलें')}</button></div></div></section>`;
}
const onav = () => `<div class="row" style="margin-bottom:16px">${[['reqs', 'Requests', 'आवेदन'], ['services', 'Services', 'सेवाएँ'], ['updates', 'Updates', 'सूचनाएँ'], ['settings', 'Settings', 'सेटिंग्स']].map(([v, e, h]) => `<button class="sm ${ui.view === v || (v === 'reqs' && ui.view === 'oreq') || (v === 'services' && ui.view === 'osvc') ? 'pri' : ''}" data-act="ov" data-arg="${v}">${L(e, h)}</button>`).join('')}<button class="sm" data-act="logout" style="margin-left:auto">${L('Log out', 'लॉग आउट')}</button></div>`;
const GROUPS = { open: ['new', 'review', 'correction', 'paid', 'signed'], wait: ['preview'], sub: ['submitted'], done: ['done'] };
function vReqs() {
  const cnt = g => O.list.filter(r => GROUPS[g].includes(r.status)).length;
  const q = ui.oq.trim().toLowerCase();
  const list = O.list.filter(r => (ui.filter === 'all' || GROUPS[ui.filter].includes(r.status)) && (!q || (r.id + ' ' + r.name + ' ' + r.mobile).toLowerCase().includes(q)));
  return `<section class="band"><div class="wrap">${onav()}
  <div class="stats">${[['open', 'Needs your work', 'आपका काम बाकी'], ['wait', 'Waiting for customer', 'ग्राहक की प्रतीक्षा'], ['sub', 'Submitted', 'जमा हुए'], ['done', 'Completed', 'पूरे हुए']].map(([g, e, h]) => `<button class="stat ${ui.filter === g ? 'on' : ''}" data-act="filter" data-arg="${g}"><b>${cnt(g)}</b>${L(e, h)}</button>`).join('')}</div>
  <div class="card"><div class="row sp"><h3 style="margin:0">${L('Requests', 'आवेदन')}</h3><div class="row"><input id="oq" type="search" placeholder="${L('Search name, ID, mobile', 'नाम, संख्या, मोबाइल खोजें')}" value="${esc(ui.oq)}" style="width:220px"><button class="sm ${ui.filter === 'all' ? 'pri' : ''}" data-act="filter" data-arg="all">${L('All', 'सभी')}</button><button class="sm" data-act="reload">${L('Refresh', 'रीफ़्रेश')}</button></div></div>
  ${list.length ? `<table class="stack"><thead><tr><th>ID</th><th>${L('Customer', 'ग्राहक')}</th><th>${L('Service', 'सेवा')}</th><th>${L('Status', 'स्थिति')}</th><th>${L('Received', 'प्राप्त')}</th></tr></thead><tbody>${list.map(r => `<tr class="click" data-act="oreq" data-arg="${esc(r.id)}" tabindex="0"><td><b>${esc(r.id)}</b></td><td>${esc(r.name)}<br><span class="muted small">${esc(r.mobile)}</span></td><td>${esc(nm(r.svcName))}</td><td>${chip(r.status)}</td><td class="small">${esc(fmt(r.created))}</td></tr>`).join('')}</tbody></table>` : `<p class="muted" style="margin-top:14px">${L('Nothing here right now.', 'अभी यहाँ कुछ नहीं है।')}</p>`}</div></div></section>`;
}
function vOReq() {
  const r = OR; if (!r) return vReqs();
  const s = svcById(r.svc) || { fields: [] };
  const wa = `https://wa.me/91${encodeURIComponent(r.mobile)}?text=${encodeURIComponent(`${P.shop.name}: ${r.id} (${r.svcName.en}) - ${ST[r.status][0]}. ${L('Request ID', 'आवेदन संख्या')} ${r.id}`)}`;
  const editable = ['new', 'review', 'correction', 'preview'].includes(r.status);
  const fields = [...new Set([...s.fields, ...Object.keys(r.form || {})])];
  let act = '';
  if (editable) {
    act = `<div class="card"><h3>${L('Fill the form and send preview', 'फॉर्म भरें और प्रीव्यू भेजें')}</h3><p class="muted small">${L('Fill the form on the eMitra / government portal as usual, then put the key details here (and a screenshot) for the customer to check.', 'eMitra / सरकारी पोर्टल पर हमेशा की तरह फॉर्म भरें, फिर मुख्य जानकारी (और स्क्रीनशॉट) यहाँ डालें ताकि ग्राहक जाँच सके।')}</p>
    ${fields.map((f, i) => `<label for="ff${i}">${esc(f)}</label><input id="ff${i}" data-field="${esc(f)}" value="${esc((r.form || {})[f] || '')}">`).join('')}
    <label for="ffee">${L('Total to collect (₹)', 'कुल राशि (₹)')}</label><input id="ffee" inputmode="numeric" value="${esc(r.fee)}">
    <label>${L('Form screenshot or PDF (optional)', 'फॉर्म का स्क्रीनशॉट या PDF (वैकल्पिक)')}</label><div class="row"><label class="btn sm" style="margin:0">${r.preview ? L('Change file', 'फ़ाइल बदलें') : L('Choose file', 'फ़ाइल चुनें')}<input type="file" accept="image/*,application/pdf" id="pvf" hidden></label>${r.preview ? `<button class="sm" data-act="ofile" data-arg="${esc(r.preview.id)}">✓ ${esc(r.preview.name)}</button>` : ''}</div>
    <label for="fmsg">${L('Message to customer (optional)', 'ग्राहक को संदेश (वैकल्पिक)')}</label><textarea id="fmsg">${esc(r.status === 'correction' ? '' : r.msg)}</textarea>
    <p></p><div class="row"><button class="pri" data-act="oact" data-arg="preview">${r.status === 'preview' ? L('Update preview', 'प्रीव्यू अपडेट करें') : L('Send preview to customer', 'ग्राहक को प्रीव्यू भेजें')}</button><button data-act="oact" data-arg="draft">${L('Save draft', 'ड्राफ़्ट सेव करें')}</button><button class="bad" data-act="oact" data-arg="fix">${L('Ask for correction', 'सुधार माँगें')}</button></div></div>`;
  }
  if (r.status === 'signed' || r.status === 'paid') {
    const ok = r.pay && r.pay.ok;
    act = `<div class="card"><h3>${L('Payment', 'भुगतान')} <span class="fee">${rupee(r.fee)}</span></h3>${r.pay ? `<p>UTR: <b>${esc(r.pay.utr)}</b> · ${esc(fmt(r.pay.at))}</p>${ok ? '' : `<p class="muted small">${L('Check this UTR in your bank or UPI app before confirming.', 'पुष्टि से पहले यह UTR अपने बैंक या UPI ऐप में देखें।')}</p>`}` : `<p class="muted">${L('Customer has signed. Waiting for payment.', 'ग्राहक ने साइन कर दिया। भुगतान की प्रतीक्षा।')}</p>`}
    <div class="row">${r.pay && !ok ? `<button class="pri" data-act="oact" data-arg="confirmPay">${L('Payment received', 'भुगतान मिल गया')}</button>` : ''}${!r.pay ? `<button data-act="oact" data-arg="cash">${L('Paid in cash', 'नकद मिला')}</button>` : ''}${ok ? `<span class="ok">✓ ${L('Payment confirmed', 'भुगतान की पुष्टि')}</span>` : ''}</div></div>
    <div class="card"><h3>${L('Submit on portal', 'पोर्टल पर जमा करें')}</h3><label for="appno">${L('Application number from portal', 'पोर्टल से मिला आवेदन क्रमांक')}</label><input id="appno" value="${esc(r.appNo)}"><p></p><button class="pri" data-act="oact" data-arg="submitted" ${ok ? '' : 'disabled'}>${L('Mark as submitted', 'जमा हुआ मार्क करें')}</button>${ok ? '' : `<p class="muted small" style="margin-top:8px">${L('Confirm payment first.', 'पहले भुगतान की पुष्टि करें।')}</p>`}</div>`;
  }
  if (r.status === 'submitted' || r.status === 'done') {
    act = `<div class="card"><h3>${r.status === 'done' ? L('Completed', 'पूरा हुआ') : L('Finish', 'पूरा करें')}</h3><p>${L('Application number', 'आवेदन क्रमांक')}: <b>${esc(r.appNo || '-')}</b></p>${r.purged ? '' : `<label>${L('Receipt or certificate for customer (optional)', 'ग्राहक के लिए रसीद या प्रमाण पत्र (वैकल्पिक)')}</label><div class="row"><label class="btn sm" style="margin:0">${L('Choose file', 'फ़ाइल चुनें')}<input type="file" accept="image/*,application/pdf" id="rcf" hidden></label>${r.receipt ? `<button class="sm" data-act="ofile" data-arg="${esc(r.receipt.id)}">✓ ${esc(r.receipt.name)}</button>` : ''}</div>`}
    ${r.status === 'submitted' ? `<label for="dmsg">${L('Message (optional)', 'संदेश (वैकल्पिक)')}</label><input id="dmsg" placeholder="${L('e.g. Certificate will come in 7 days', 'जैसे प्रमाण पत्र 7 दिन में आएगा')}"><p></p><button class="pri" data-act="oact" data-arg="done">${L('Mark completed', 'पूरा हुआ मार्क करें')}</button>` : `<p class="muted small">${r.purged ? L('Documents were deleted automatically 30 days after completion.', 'काम पूरा होने के 30 दिन बाद दस्तावेज़ अपने आप हटा दिए गए।') : L('Documents will be deleted automatically 30 days after completion.', 'काम पूरा होने के 30 दिन बाद दस्तावेज़ अपने आप हट जाएँगे।')}</p>`}</div>`;
  }
  return `<section class="band"><div class="wrap">${onav()}<button class="sm" data-act="ov" data-arg="reqs">← ${L('All requests', 'सभी आवेदन')}</button>
  <div class="card" style="margin-top:14px"><div class="row sp"><div><div class="big">${esc(r.id)}</div><h2 style="margin:6px 0 0">${esc(nm(r.svcName))}</h2></div>${chip(r.status)}</div>
  <table class="kv" style="margin-top:10px"><tbody><tr><td>${L('Customer', 'ग्राहक')}</td><td><b>${esc(r.name)}</b></td></tr><tr><td>${L('Mobile', 'मोबाइल')}</td><td>${esc(r.mobile)} · <a href="${esc(wa)}" target="_blank" rel="noopener">WhatsApp</a></td></tr>${r.note ? `<tr><td>${L('Customer note', 'ग्राहक का संदेश')}</td><td style="white-space:pre-line">${esc(r.note)}</td></tr>` : ''}${r.status === 'correction' ? `<tr><td>${L('Asked to fix', 'सुधार माँगा')}</td><td>${esc(r.msg)}</td></tr>` : ''}${r.consent ? `<tr><td>${L('Upload consent', 'अपलोड सहमति')}</td><td class="small">✓ ${esc(fmt(r.consent.at))}</td></tr>` : ''}</tbody></table></div>
  <div class="card"><h3>${L('Documents', 'दस्तावेज़')} (${r.docs.length})</h3>${r.purged ? `<p class="muted">${L('Deleted automatically 30 days after completion.', 'काम पूरा होने के 30 दिन बाद अपने आप हटा दिए गए।')}</p>` : `<div class="thumbs">${r.docs.map(d => fileTile(d, 'ofile', d.id)).join('')}</div>`}</div>
  ${act}
  ${!editable && Object.keys(r.form || {}).length ? `<div class="card"><h3>${L('Form details sent', 'भेजी गई फॉर्म जानकारी')}</h3>${formTable(r.form)}</div>` : ''}
  ${r.sign ? `<div class="card"><h3>${L('Customer signature', 'ग्राहक के हस्ताक्षर')}</h3>${r.sigImg ? `<img class="sigimg" src="${esc(r.sigImg)}" alt="">` : ''}<p class="small muted">${esc(r.sign.name)} · ${esc(fmt(r.sign.at))} · ${L('ticked the confirmation box', 'पुष्टि बॉक्स पर टिक किया')}</p><div class="row">${r.ack ? `<button class="pri sm" data-act="viewAck">${L('Approval copy', 'स्वीकृति कॉपी')}</button>` : ''}${['signed', 'paid'].includes(r.status) ? `<button class="sm bad" data-act="reopen">${L('Reopen for changes', 'बदलाव के लिए खोलें')}</button>` : ''}</div><div id="reopenBox" hidden><label for="rreason">${L('Reason (customer will see this and must sign again)', 'कारण (ग्राहक देखेगा और दोबारा साइन करना होगा)')}</label><input id="rreason"><p></p><button class="bad" data-act="oact" data-arg="reopen">${L('Cancel this approval and edit', 'यह स्वीकृति रद्द करें और बदलें')}</button></div></div>` : ''}
  ${voidNote(r)}
  <div class="card"><h3>${L('History', 'इतिहास')}</h3><ul class="log">${(r.log || []).map(l => `<li>${esc(fmt(l.t))}: ${l.by === 'auto-delete' ? L('Documents auto-deleted', 'दस्तावेज़ अपने आप हटे') : esc(stl(l.s))}</li>`).join('')}</ul><p></p><button class="sm bad" data-act="delReq">${L('Delete request and documents', 'आवेदन और दस्तावेज़ हटाएँ')}</button></div>
  </div></section>`;
}
function vServices() {
  return `<section class="band"><div class="wrap">${onav()}<div class="card"><div class="row sp"><h3 style="margin:0">${L('Services', 'सेवाएँ')}</h3><button class="pri sm" data-act="editSvc" data-arg="">+ ${L('Add service', 'सेवा जोड़ें')}</button></div><p class="muted small" style="margin-top:8px">${L('Fees and document lists are samples. Set your real ones.', 'शुल्क और दस्तावेज़ सूची नमूना हैं। अपनी असली जानकारी डालें।')}</p>
  <table class="stack"><thead><tr><th>${L('Service', 'सेवा')}</th><th>${L('Fee', 'शुल्क')}</th><th>${L('Documents', 'दस्तावेज़')}</th><th>${L('Shown', 'दिख रही')}</th></tr></thead><tbody>${O.cfg.services.map(s => `<tr class="click" data-act="editSvc" data-arg="${esc(s.id)}" tabindex="0"><td><b>${esc(s.en)}</b><br><span class="muted small">${esc(s.hi)}</span></td><td>${rupee(s.fee)}</td><td>${s.docs.length}</td><td>${s.active ? L('Yes', 'हाँ') : L('Hidden', 'छिपी')}</td></tr>`).join('')}</tbody></table></div></div></section>`;
}
function vOSvc() {
  const s = O.cfg.services.find(x => x.id === ui.svc) || { id: '', en: '', hi: '', fee: '', active: true, docs: [], fields: [] };
  return `<section class="band"><div class="wrap">${onav()}<button class="sm" data-act="ov" data-arg="services">← ${L('All services', 'सभी सेवाएँ')}</button><div class="card" style="margin-top:14px"><h3>${s.id ? L('Edit service', 'सेवा बदलें') : L('New service', 'नई सेवा')}</h3>
  <div class="two"><div><label for="sen">${L('Name in English', 'अंग्रेज़ी में नाम')}</label><input id="sen" value="${esc(s.en)}"></div><div><label for="shi">${L('Name in Hindi', 'हिंदी में नाम')}</label><input id="shi" value="${esc(s.hi)}"></div></div>
  <div class="two"><div><label for="sfee">${L('Service fee (₹)', 'सेवा शुल्क (₹)')}</label><input id="sfee" inputmode="numeric" value="${esc(s.fee)}"></div><div><label class="chk" style="margin-top:44px"><input type="checkbox" id="sact" ${s.active ? 'checked' : ''}><span>${L('Show to customers', 'ग्राहकों को दिखाएँ')}</span></label></div></div>
  <label for="sdocs">${L('Documents needed, one per line', 'ज़रूरी दस्तावेज़, हर लाइन में एक')}</label><textarea id="sdocs" rows="6">${esc(s.docs.map(d => (d.opt ? '?' : '') + d.en + (d.hi ? ' | ' + d.hi : '')).join('\n'))}</textarea>
  <p class="muted small">${L('Format: English | Hindi. Start a line with ? if the document is optional. A document with "Signature" in its name gets a Sign on screen button.', 'तरीका: English | हिंदी। वैकल्पिक दस्तावेज़ की लाइन ? से शुरू करें। जिस दस्तावेज़ के नाम में "Signature" हो, उसमें स्क्रीन पर साइन का बटन आएगा।')}</p>
  <label for="sfields">${L('Form details to show customer for checking, one per line', 'ग्राहक को जाँच के लिए दिखने वाली जानकारी, हर लाइन में एक')}</label><textarea id="sfields" rows="6">${esc(s.fields.join('\n'))}</textarea>
  <p></p><div class="row"><button class="pri" data-act="saveSvc" data-arg="${esc(s.id)}">${L('Save', 'सेव करें')}</button>${s.id ? `<button class="bad" data-act="delSvc" data-arg="${esc(s.id)}">${L('Delete', 'हटाएँ')}</button>` : ''}</div></div></div></section>`;
}
function vUpdates() {
  const eu = ui.editUp ? O.cfg.updates.find(u => String(u.id) === String(ui.editUp)) : null;
  return `<section class="band"><div class="wrap">${onav()}<div class="two"><div class="card"><h3>${ui.editUp ? L('Edit update', 'सूचना बदलें') : L('Post an update', 'सूचना डालें')}</h3><p class="muted small">${L('Shown at the top of the customer page. Latest 3 are shown.', 'ग्राहक पेज के ऊपर दिखेगी। नई 3 सूचनाएँ दिखती हैं।')}</p><label for="uen">English</label><textarea id="uen">${esc(eu ? eu.en : '')}</textarea><label for="uhi">हिंदी (${L('optional', 'वैकल्पिक')})</label><textarea id="uhi">${esc(eu ? eu.hi : '')}</textarea><p></p><div class="row"><button class="pri" data-act="addUp">${eu ? L('Save changes', 'बदलाव सेव करें') : L('Post', 'डालें')}</button>${eu ? `<button data-act="cancelUp">${L('Cancel', 'रद्द करें')}</button>` : ''}</div></div>
  <div class="card"><h3>${L('Current updates', 'मौजूदा सूचनाएँ')}</h3>${O.cfg.updates.length ? O.cfg.updates.map(u => `<div class="doc"><div class="n"><b>${esc(u.date)}</b><br>${esc(u.en)}${u.hi ? `<br><span class="muted">${esc(u.hi)}</span>` : ''}</div><div class="row"><button class="sm" data-act="editUp" data-arg="${esc(u.id)}">${L('Edit', 'बदलें')}</button><button class="sm bad" data-act="delUp" data-arg="${esc(u.id)}">${L('Remove', 'हटाएँ')}</button></div></div>`).join('') : `<p class="muted">${L('No updates.', 'कोई सूचना नहीं।')}</p>`}</div></div></div></section>`;
}
function vSettings() {
  const sh = O.cfg.shop;
  const f = (id, k, lab, extra = '') => `<label for="${id}">${lab}</label><input id="${id}" value="${esc(sh[k])}" ${extra}>`;
  return `<section class="band"><div class="wrap">${onav()}<div class="two"><div class="card"><h3>${L('Shop', 'दुकान')}</h3>${f('gname', 'name', L('Shop name', 'दुकान का नाम'))}${f('gsub', 'sub', L('Second line', 'दूसरी लाइन'))}${f('gaddr', 'addr', L('Address', 'पता'))}${f('gphone', 'phone', L('Phone / WhatsApp number', 'फ़ोन / WhatsApp नंबर'), 'inputmode="tel"')}</div>
  <div class="card"><h3>${L('Payments and login', 'भुगतान और लॉगिन')}</h3>${f('gupi', 'upi', L('Your UPI ID (for the QR code)', 'आपकी UPI ID (QR कोड के लिए)'), 'placeholder="name@bank" autocomplete="off"')}<p class="muted small">${L('Customers see a QR for this UPI ID with the exact amount. Double-check it.', 'ग्राहकों को इसी UPI ID का QR सही राशि के साथ दिखेगा। ध्यान से जाँचें।')}</p>
  <label for="gpin">${L('New owner PIN (leave empty to keep)', 'नया संचालक PIN (खाली छोड़ें तो वही रहेगा)')}</label><input id="gpin" type="password" inputmode="numeric" autocomplete="new-password" placeholder="6-10 digits">
  <div class="note small">${L('Online gateway (Razorpay, cards and netbanking) can be added later. It needs a Razorpay or Cashfree account.', 'ऑनलाइन गेटवे (Razorpay, कार्ड, नेटबैंकिंग) बाद में जोड़ सकते हैं। इसके लिए Razorpay या Cashfree खाता चाहिए।')}</div></div></div>
  <div class="card"><h3>${L('Owner activity', 'संचालक गतिविधि')}</h3><p class="muted small">${L('Every login, wrong PIN and change is recorded. If you see something you did not do, change your PIN and your Google password.', 'हर लॉगिन, गलत PIN और बदलाव यहाँ दर्ज होता है। अगर कुछ ऐसा दिखे जो आपने नहीं किया, तो PIN और Google पासवर्ड बदलें।')}</p>${(O.log || []).length ? `<ul class="log">${O.log.slice(0, 20).map(l => `<li>${esc(fmt(l.t))}: <b>${esc(l.what)}</b> <span class="small">(${esc(l.who)})</span></li>`).join('')}</ul>` : `<p class="muted">${L('Nothing yet.', 'अभी कुछ नहीं।')}</p>`}</div>
  <div class="row"><button class="pri" data-act="saveSet">${L('Save settings', 'सेटिंग्स सेव करें')}</button>${DEMO ? `<button class="bad" data-act="reset">${L('Reset demo data', 'डेमो डेटा रीसेट करें')}</button>` : ''}</div></div></section>`;
}

/* ---------- render ---------- */
let sigPad = null, mPad = null;
function render() {
  top();
  if (!P) return;
  let h;
  if (ui.role === 'owner') h = !ui.pin || !O ? vLogin() : ({ reqs: vReqs, oreq: vOReq, services: vServices, osvc: vOSvc, updates: vUpdates, settings: vSettings }[ui.view] || vReqs)();
  else h = ({ home: vHome, service: vService, track: vTrack }[ui.view] || vHome)();
  $('#app').innerHTML = h;
  sigPad = null; const c = $('#sig'); if (c) sigPad = pad(c);
}
const go = (v, extra = {}) => { Object.assign(ui, extra, { view: v }); render(); window.scrollTo(0, 0); };
function pad(c) {
  const x = c.getContext('2d'); let d = false, has = false;
  const fit = () => { const r = c.getBoundingClientRect(), k = window.devicePixelRatio || 1; c.width = Math.max(1, r.width * k); c.height = Math.max(1, r.height * k); x.setTransform(k, 0, 0, k, 0, 0); x.fillStyle = '#fff'; x.fillRect(0, 0, r.width, r.height); x.lineWidth = 2.6; x.lineCap = 'round'; x.lineJoin = 'round'; x.strokeStyle = '#1d1250'; has = false; };
  fit();
  const p = e => { const r = c.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  c.addEventListener('pointerdown', e => { d = true; try { c.setPointerCapture(e.pointerId); } catch (_) {} const [a, b] = p(e); x.beginPath(); x.moveTo(a, b); });
  c.addEventListener('pointermove', e => { if (!d) return; const [a, b] = p(e); x.lineTo(a, b); x.stroke(); has = true; });
  const up = () => { d = false; }; c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
  // keep the saved image small: max 600px wide
  const out = type => { const s = Math.min(1, 600 / c.width), o = document.createElement('canvas'); o.width = Math.round(c.width * s); o.height = Math.round(c.height * s); const y = o.getContext('2d'); y.fillStyle = '#fff'; y.fillRect(0, 0, o.width, o.height); y.drawImage(c, 0, 0, o.width, o.height); return o.toDataURL(type, .9); };
  return { clear: fit, has: () => has, img: () => out('image/png'), jpg: () => out('image/jpeg') };
}
function openModal(title, html) { $('#mt').textContent = title; $('#mb').innerHTML = html; $('#modal').classList.add('on'); }

/* ---------- actions ---------- */
const val = id => ($('#' + id)?.value || '').trim();
const remember = r => { ui.mine = [{ id: r.id, mobile: r.mobile, name: r.name, svcName: r.svcName }, ...ui.mine.filter(m => m.id !== r.id)]; saveUi(); };
const loadOwner = async () => { const [list, cfg] = await Promise.all([call('ownerList', ui.pin), call('ownerCfg', ui.pin)]); O = { list, cfg }; };
const ownerErr = e => { const k = fail(e); if (k === 'PIN' || k === 'NOTOWNER' || k === 'SESSION') { ui.pin = ''; O = null; if (k === 'NOTOWNER') ui.ost = { isOwner: false, hasPin: true }; render(); } return k; };
const A = {
  home: () => go(ui.role === 'owner' ? 'reqs' : 'home'),
  role: async a => { ui.role = a; if (a === 'owner' && !ui.pin) { try { ui.ost = await call('ownerStatus'); } catch (e) { fail(e); } } go(a === 'owner' ? 'reqs' : 'home'); },
  setPin: async () => { const a = val('np1'); if (!/^\d{6,10}$/.test(a)) return toast(L(...ERR.PINFMT)); if (a !== val('np2')) return toast(L('The two PINs do not match.', 'दोनों PIN अलग हैं।')); try { ui.pin = await call('ownerSetPin', a); ui.ost = { isOwner: true, hasPin: true }; await loadOwner(); go('reqs'); toast(L('PIN saved', 'PIN सेव हो गया')); } catch (e) { fail(e); } },
  lang: () => { ui.lang = ui.lang === 'hi' ? 'en' : 'hi'; saveUi(); render(); },
  svc: a => { pending = {}; go('service', { svc: a }); },
  open: async a => { const [id, m] = a.split('|'); try { R = await call('getRequest', id, m); RM = m; pending = {}; remember(R); go('track'); } catch (e) { fail(e); } },
  refresh: async () => { try { R = await call('getRequest', R.id, RM); render(); } catch (e) { fail(e); } },
  track: () => { const id = val('tid').toUpperCase().replace(/\s/g, ''), m = val('tmob'); if (!id || !m) return toast(L(...ERR.NOTFOUND)); A.open(id + '|' + m); },
  submitReq: async (a, b) => {
    const s = P.services.find(x => x.id === ui.svc), n = val('cn'), m = val('cm');
    if (!n || !/^[6-9]\d{9}$/.test(m)) return toast(L(...ERR.DETAILS));
    if (s.docs.some((d, i) => !d.opt && !pending[i])) return toast(L(...ERR.DOCS));
    if (!$('#cok').checked) return toast(L(...ERR.CONSENT));
    b.disabled = true; b.textContent = L('Sending…', 'भेज रहे हैं…');
    try {
      const docs = Object.keys(pending).sort((x, y) => x - y).map(i => ({ ...pending[i], label: s.docs[i].en }));
      const { id } = await call('createRequest', { svc: s.id, name: n, mobile: m, note: val('cnote'), consent: true, consentText: L(...CONSENT_UP), docs });
      R = await call('getRequest', id, m); RM = m; remember(R); pending = {}; go('track');
      openModal(L('Request sent', 'आवेदन भेज दिया गया'), `<p class="muted">${L('Your request ID', 'आपकी आवेदन संख्या')}</p><div class="big">${esc(id)}</div><p style="margin-top:12px">${L('Save this ID. We will check your documents and prepare the form. Come back here to check and sign it.', 'यह संख्या सँभाल कर रखें। हम दस्तावेज़ जाँचकर फॉर्म तैयार करेंगे। फिर यहीं आकर जाँचें और साइन करें।')}</p>`);
    } catch (e) { fail(e); b.disabled = false; b.textContent = L('Send documents', 'दस्तावेज़ भेजें'); }
  },
  resend: async () => {
    const s = svcById(R.svc); const docs = Object.keys(pending).map(i => ({ ...pending[i], label: s.docs[i].en }));
    if (!docs.length) return toast(L('Upload the corrected document first.', 'पहले सही दस्तावेज़ अपलोड करें।'));
    try { R = await call('custResend', R.id, RM, docs); pending = {}; render(); toast(L('Sent again', 'फिर से भेज दिया')); } catch (e) { fail(e); }
  },
  clearSig: () => sigPad && sigPad.clear(),
  issue: () => { const b = $('#issueBox'); b.hidden = !b.hidden; },
  sendIssue: async () => { const t = val('itext'); if (!t) return; try { R = await call('custIssue', R.id, RM, t); render(); toast(L('Sent to shop. They will update the form.', 'दुकान को भेज दिया। वे फॉर्म ठीक करेंगे।')); } catch (e) { fail(e); } },
  sign: async (a, b) => {
    const n = val('sname');
    if (!sigPad || !sigPad.has() || !n || !$('#sok').checked) return toast(L('Please sign, type your name and tick the box.', 'कृपया साइन करें, नाम लिखें और बॉक्स पर टिक करें।'));
    b.disabled = true;
    try { R = await call('custSign', R.id, RM, { name: n, ok: true, img: sigPad.img(), consentText: L(...CONSENT_SIGN) }); render(); window.scrollTo(0, 0); A.viewAck(); toast(L('Signed. Your approval copy is ready.', 'साइन हो गया। आपकी स्वीकृति की कॉपी तैयार है।')); }
    catch (e) { fail(e); b.disabled = false; }
  },
  paid: async () => { const u = val('utr'); if (!/^\d{12}$/.test(u)) return toast(L('Enter the 12-digit UTR number.', '12 अंकों का UTR नंबर लिखें।')); try { R = await call('custPaid', R.id, RM, u); render(); } catch (e) { fail(e); } },
  custFile: async w => { try { const f = await call('getFile', R.id, RM, w); showFile(f); } catch (e) { fail(e); } },
  drawDoc: a => { openModal(L('Sign on screen', 'स्क्रीन पर साइन करें'), `<p class="muted small">${L('Sign the way you sign on paper. This image goes on your form or card.', 'जैसे कागज़ पर साइन करते हैं वैसे ही करें। यही फोटो आपके फॉर्म या कार्ड पर लगेगी।')}</p><canvas class="sig" id="dsig" style="height:200px;width:min(560px,80vw)"></canvas><div class="row" style="margin-top:10px"><button class="sm" data-act="clearDsig">${L('Clear', 'मिटाएँ')}</button><button class="pri" data-act="saveDsig" data-arg="${esc(a)}">${L('Use this signature', 'यह साइन लगाएँ')}</button></div>`); mPad = pad($('#dsig')); },
  clearDsig: () => mPad && mPad.clear(),
  saveDsig: a => { if (!mPad || !mPad.has()) return toast(L('Please sign first', 'पहले साइन करें')); pending[a] = { name: 'signature-on-screen.jpg', type: 'image/jpeg', data: mPad.jpg() }; mPad = null; A.closeModal(); render(); },
  viewAck: () => { const r = ui.role === 'owner' ? OR : R; if (r && r.ack) openModal(L('Approval copy', 'स्वीकृति की कॉपी'), ackHtml(r)); },
  copyAck: async () => { const r = ui.role === 'owner' ? OR : R; try { await navigator.clipboard.writeText(ackText(r.ack)); toast(L('Copied', 'कॉपी हो गया')); } catch (e) { toast(L('Copy not allowed here', 'यहाँ कॉपी नहीं हो सका')); } },
  closeModal: () => { $('#modal').classList.remove('on'); mPad = null; },

  login: async () => { const p = val('pin'); if (!p) return; try { ui.pin = await call('ownerLogin', p); seen = Date.now(); await loadOwner(); go('reqs'); } catch (e) { fail(e); } },
  logout: () => { if (ui.pin) call('ownerLogout', ui.pin).catch(() => {}); ui.pin = ''; O = null; OR = null; ui.editUp = null; go('reqs'); },
  reload: async () => { try { await loadOwner(); render(); } catch (e) { ownerErr(e); } },
  ov: async a => { try { if (a === 'reqs') await loadOwner(); if (a === 'settings') O.log = await call('ownerLog', ui.pin); } catch (e) { return ownerErr(e); } go(a); },
  filter: a => { ui.filter = a; render(); },
  oreq: async a => { try { OR = await call('ownerGet', ui.pin, a); go('oreq'); } catch (e) { ownerErr(e); } },
  ofile: async fid => { const d = [...OR.docs, OR.preview, OR.receipt].filter(Boolean).find(x => x.id === fid); try { const f = await call('ownerFile', ui.pin, OR.id, fid); showFile(f, d && d.label, d && d.url); } catch (e) { ownerErr(e); } },
  oact: async (a, b) => {
    const p = {};
    if (['draft', 'preview', 'fix'].includes(a)) { p.form = {}; document.querySelectorAll('[data-field]').forEach(i => { p.form[i.dataset.field] = i.value.trim(); }); p.fee = val('ffee'); p.msg = val('fmsg'); }
    if (a === 'fix' && !p.msg) return toast(L('Write what the customer must fix in the message box.', 'संदेश बॉक्स में लिखें कि ग्राहक को क्या सुधारना है।'));
    if (a === 'submitted') p.appNo = val('appno');
    if (a === 'done') p.msg = val('dmsg');
    if (a === 'reopen') { p.why = val('rreason'); if (!p.why) return toast(L('Write a reason', 'कारण लिखें')); }
    b.disabled = true;
    try {
      OR = await call('ownerAct', ui.pin, OR.id, a, p); render();
      toast({ preview: L('Preview sent. Send the customer a WhatsApp so they check it.', 'प्रीव्यू भेज दिया। ग्राहक को WhatsApp कर दें ताकि वे जाँच लें।'), reopen: L('Approval cancelled. Edit the form and send a new preview.', 'स्वीकृति रद्द। फॉर्म बदलें और नया प्रीव्यू भेजें।') }[a] || L('Saved', 'सेव हो गया'));
    } catch (e) { if (ownerErr(e) === 'STATE') A.oreq(OR.id); else b.disabled = false; }
  },
  reopen: () => { const b = $('#reopenBox'); b.hidden = !b.hidden; },
  delReq: async (a, b) => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = L('Tap again to delete', 'हटाने के लिए फिर दबाएँ'); return; } try { await call('ownerAct', ui.pin, OR.id, 'delete'); OR = null; await loadOwner(); go('reqs'); } catch (e) { ownerErr(e); } },
  editSvc: a => go('osvc', { svc: a }),
  saveSvc: async a => {
    const en = val('sen'); if (!en) return toast(L('Enter a name', 'नाम लिखें'));
    const docs = val('sdocs').split('\n').map(x => x.trim()).filter(Boolean).map(l => { const opt = l[0] === '?'; const [e, h] = l.replace(/^\?/, '').split('|'); return { en: e.trim(), hi: (h || '').trim(), opt }; });
    try { O.cfg.services = await call('ownerSaveService', ui.pin, { id: a, en, hi: val('shi'), fee: val('sfee'), active: $('#sact').checked, docs, fields: val('sfields').split('\n').map(x => x.trim()).filter(Boolean) }); P = await call('getPublic'); go('services'); toast(L('Saved', 'सेव हो गया')); } catch (e) { ownerErr(e); }
  },
  delSvc: async (a, b) => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = L('Tap again to delete', 'हटाने के लिए फिर दबाएँ'); return; } try { O.cfg.services = await call('ownerDelService', ui.pin, a); P = await call('getPublic'); go('services'); } catch (e) { ownerErr(e); } },
  addUp: async () => { const en = val('uen'); if (!en) return; try { O.cfg.updates = await call('ownerSaveUpdate', ui.pin, { id: ui.editUp || '', date: ui.editUp ? '' : today(), en, hi: val('uhi') }); ui.editUp = null; P = await call('getPublic'); render(); toast(L('Saved', 'सेव हो गया')); } catch (e) { ownerErr(e); } },
  editUp: a => { ui.editUp = a; render(); window.scrollTo(0, 0); },
  cancelUp: () => { ui.editUp = null; render(); },
  delUp: async a => { try { O.cfg.updates = await call('ownerDelUpdate', ui.pin, a); P = await call('getPublic'); render(); } catch (e) { ownerErr(e); } },
  saveSet: async () => {
    const np = val('gpin'); if (np && !/^\d{6,10}$/.test(np)) return toast(L(...ERR.PINFMT));
    try { O.cfg.shop = await call('ownerSaveShop', ui.pin, { name: val('gname'), sub: val('gsub'), addr: val('gaddr'), phone: val('gphone'), upi: val('gupi'), newPin: np }); O.log = await call('ownerLog', ui.pin); P = await call('getPublic'); render(); toast(L('Saved', 'सेव हो गया')); } catch (e) { ownerErr(e); }
  },
  reset: (a, b) => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = L('Tap again to reset everything', 'सब रीसेट करने के लिए फिर दबाएँ'); return; } try { localStorage.removeItem('mcc-emitra-v2'); localStorage.removeItem(UKEY); } catch (e) {} location.reload(); }
};

let seen = Date.now();
['click', 'keydown', 'input'].forEach(t => document.addEventListener(t, () => { seen = Date.now(); }, true));
setInterval(() => { if (ui.pin && Date.now() - seen > 15 * 60e3) { A.logout(); toast(L(...ERR.SESSION)); } }, 30e3);
document.addEventListener('click', e => {
  if (e.target.id === 'modal') return A.closeModal();
  const b = e.target.closest('[data-act]'); if (!b) return;
  const f = A[b.dataset.act]; if (f) { e.preventDefault(); f(b.dataset.arg || '', b); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') A.closeModal();
  if (e.key === 'Enter' && e.target.matches('tr[data-act]')) e.target.click();
  if (e.key === 'Enter' && e.target.id === 'pin') A.login();
  if (e.key === 'Enter' && (e.target.id === 'tid' || e.target.id === 'tmob')) A.track();
});
document.addEventListener('input', e => {
  if (e.target.id === 'q') { ui.q = e.target.value; $('#sgrid').innerHTML = svcCards(); }
  if (e.target.id === 'oq') { ui.oq = e.target.value; const p = e.target.selectionStart; render(); const n = $('#oq'); n.focus(); n.setSelectionRange(p, p); }
});
document.addEventListener('change', async e => {
  const t = e.target; if (t.type !== 'file' || !t.files[0]) return;
  let d; try { d = await readFile(t.files[0]); } catch (err) { return toast(L('File too large. Use a photo or a PDF under 1.5 MB.', 'फ़ाइल बहुत बड़ी है। फोटो या 1.5 MB से छोटी PDF डालें।')); }
  if (t.dataset.doc !== undefined) { pending[t.dataset.doc] = d; render(); return; }
  if (t.id === 'pvf' || t.id === 'rcf') {
    const p = { file: { ...d, label: t.id === 'pvf' ? 'Form preview' : 'Receipt' } };
    if (t.id === 'pvf') { p.form = {}; document.querySelectorAll('[data-field]').forEach(i => { p.form[i.dataset.field] = i.value.trim(); }); p.fee = val('ffee'); }
    try { OR = await call('ownerAct', ui.pin, OR.id, t.id === 'pvf' ? 'previewFile' : 'receipt', p); render(); toast(L('File saved', 'फ़ाइल सेव हो गई')); } catch (err) { ownerErr(err); }
  }
});

(async () => {
  try { P = await call('getPublic'); render(); }
  catch (e) { top(); $('#app').innerHTML = `<section class="band"><div class="wrap"><div class="card"><h2>${L('Could not load', 'लोड नहीं हो सका')}</h2><p>${esc(String(e && e.message || e))}</p></div></div></section>`; }
})();
}
