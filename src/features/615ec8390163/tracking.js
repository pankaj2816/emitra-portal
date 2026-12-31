export default function tracking({ R, RK, P, svcById, L, esc, selectedDoc, isSig, formTable, docRows: legacyRows, draw, view, CONSENT_SIGN, ic,
  payCard, rupee, nm, fmt, service, pinnedService, pending, icOf, ui, toast,
  vHome, saveChoice, CONSENT_UP, canvas, printAdd, printSet, printOrder, validate, submit, receipt, early, earlyTask, payProof }) {
  if (draw) {
    const {a, openModal, $} = draw;
    openModal(L('Sign on screen', 'स्क्रीन पर साइन करें'), `<p class="muted small">${L('Sign the way you sign on paper. This image goes on your form or card.', 'जैसे कागज़ पर साइन करते हैं वैसे ही करें। यही फोटो आपके फॉर्म या कार्ड पर लगेगी।')}</p><canvas class="sig" id="dsig" style="height:clamp(120px,35dvh,200px)"></canvas><div class="row" style="margin-top:10px"><button class="sm" data-act="clearDsig">${L('Clear', 'मिटाएँ')}</button><button class="pri" data-act="saveDsig" data-arg="${esc(a)}">${L('Use this signature', 'यह साइन लगाएँ')}</button></div>`);
    return pad($('#dsig'));
  }
  if (view) {
    const {a,t,openModal,showFile,$} = view;
    const f = selectedDoc(a); if (!f) return; const row = t && t.closest('.docrow'), title = row ? row.querySelector('.n b').childNodes[0].textContent.trim() : f.name;
    const tip = `<p class="note small">${L('Check that all text, photo and numbers are clear and easy to read. If it is blurry, dark or cut off, close this and tap Retake.', 'देखें कि सारा लिखा हुआ, फोटो और नंबर साफ़ पढ़ने में आ रहे हैं। अगर धुंधला, अंधेरा या कटा हुआ है तो बंद करके "फिर से" दबाएँ।')}</p>`;
    if (/^data:image\//.test(f.data)) return openModal(title, `${tip}<img src="${esc(f.data)}" alt="">`);
    showFile(f, title); $('#mb').insertAdjacentHTML('afterbegin', tip);
    return;
  }
  // @tracking-begin
  const fileTile = (d, act, arg) => `<button class="thumb" data-act="${act}" data-arg="${esc(arg)}"><div class="pdf">${esc((d.name.split('.').pop() || 'FILE').toUpperCase())}</div><span>${esc(trDoc(d.label) || d.name)}</span></button>`;
  // @tracking-end
  if (canvas) return pad(canvas);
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
    const restore = old => {
      x.save(); x.resetTransform(); x.drawImage(old, 0, 0, c.width, c.height); x.restore(); has = true;
    };
    return { clear: fit, restore, has: () => has, img: () => out('image/png'), jpg: () => out('image/jpeg') };
  }
  // Shared by the owner picker and the two on-demand upload views.
// All SVG geometry is local. Only a short preset key is saved with a document.
const documentIcons = [
  ['family','Jan Aadhaar','जन आधार',/jan\s*aa?dh|जन\s*आधार/i,'#7c319c','#f5e6fc',
    '<circle cx="10" cy="11" r="3"/><circle cx="22" cy="11" r="3"/><circle cx="16" cy="17" r="2.5"/><path d="M4 23v-2a6 6 0 0 1 7-6m17 8v-2a6 6 0 0 0-7-6m-10 11v-1a5 5 0 0 1 10 0v1"/>'],
  ['aadhaar','Aadhaar','आधार',/\baa?dh+aa?r|आधार/i,'#a83818','#fff0d8',
    '<path d="M6 16a10 10 0 0 1 20 0v4M6 20v-1m4 5c1-3 0-5 1-9a5 5 0 0 1 10 1c0 3-1 7 2 9M14 27c2-4 1-7 2-11m2 5c0 2 0 4 1 6"/><path stroke="#ed8500" d="M16 2v1M5 6l1 1m20 0 1-1"/>'],
  ['pan','PAN card','पैन कार्ड',/\bpan(?:\s*card)?\b|पैन/i,'#124c9c','#e3eeff',
    '<rect x="2" y="6" width="28" height="20" rx="3"/><circle cx="9" cy="15" r="2.4"/><path d="M5 22a4 4 0 0 1 8 0m3-2h10"/><text x="15" y="16" fill="currentColor" stroke="none" font-size="6" font-weight="900" font-family="Arial,sans-serif">PAN</text>'],
  ['home','Address proof','पते का प्रमाण',/address|domicile|पते|निवास/i,'#16644a','#dcf6eb',
    '<path d="M3 15 16 4l13 11m-23-2v14h20V13M13 27v-9h6v9"/>'],
  ['bank','Bank / passbook','बैंक / पासबुक',/bank|pass\s*book|बैंक|पासबुक/i,'#005874','#d8f4ff',
    '<path d="m3 12 13-8 13 8H3Zm4 4v7m6-7v7m6-7v7m6-7v7M4 27h24"/>'],
  ['photo','Photo','फोटो',/photo|portrait|फोटो|फ़ोटो/i,'#a92361','#ffe4f0',
    '<rect x="5" y="3" width="22" height="26" rx="3"/><circle cx="16" cy="12" r="4"/><path d="M9 24a7 7 0 0 1 14 0Z"/>'],
  ['sign','Signature','हस्ताक्षर',/sign(?:ature)?\b|हस्ताक्षर|साइन/i,'#613bb0','#efe8ff',
    '<path d="M4 24l2-7L20 3l5 5-14 14-7 2Zm13-18 5 5M5 28h22m-12-5c5-9 3 3 8-3 1-1 2 2 5 0"/>'],
  ['school','Marksheet','अंकतालिका',/mark\s*sheet|school|qualification|अंक|विद्यालय/i,'#303ca3','#e7eaff',
    '<path d="m2 12 14-7 14 7-14 7L2 12Zm5 3v7q9 7 18 0v-7m4-2v10"/>'],
  ['certificate','Certificate','प्रमाण पत्र',/certificate|birth|प्रमाण|जन्म/i,'#946000','#fff3cc',
    '<path d="M14 25H5V4h22v13M10 10h12m-12 5h5m3 9-1 5 4-2 4 2-1-5"/><circle cx="21" cy="20" r="5"/>'],
  ['bill','Bill / receipt','बिल / रसीद',/bill|receipt|बिल|रसीद/i,'#00684e','#d6f6ed',
    '<path d="M6 4h20v24l-5-3-5 3-5-3-5 3Z M12 9h8m-8 4h8m-5-4c4 1 4 7-3 7l6 5"/>'],
  ['ration','Ration card','राशन कार्ड',/ration\s*card|राशन/i,'#755119','#f9eddb',
    '<rect x="4" y="5" width="24" height="22" rx="3"/><path d="M16 23V11m0 10q-5 0-6-5 6 0 6 5Zm0-4q5 0 6-5-6 0-6 5Z"/>'],
  ['id','Other ID','अन्य पहचान पत्र',/passport|voter|licen[cs]e|identity|पहचान|मतदाता/i,'#175c80','#e1f3fa',
    '<rect x="3" y="6" width="26" height="20" rx="3"/><circle cx="11" cy="14" r="3"/><path d="M6 22a5 5 0 0 1 10 0m3-9h6m-6 5h5"/>'],
  ['file','Document','दस्तावेज़',/.*/,'#495467','#eef1f6',
    '<path d="M7 3h12l7 7v19H7zM18 3v8h8M12 17h9m-9 5h7"/>']
];
function documentIcon(d) {
  const key=d.icon || (d.kind==='signature'?'sign':'');
  const selected=documentIcons.find(x=>x[0]===key) || documentIcons.find(x=>x[3].test(d.en+' '+(d.hi||'')));
  const [id,,,,color,bg,shape]=selected;
  return `<svg class="doc-icon" data-icon="${id}" viewBox="0 0 32 32" width="38" height="38" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linejoin="round" stroke-linecap="round" style="color:${color};background:${bg};border-radius:10px;padding:3px">${shape}</svg>`;
}

  const docRows = legacyRows || ((s, again) => s.docs.map((d, i) => {
    const pdf = d.kind === 'pdf', image = ['image','signature'].includes(d.kind);
    const f = selectedDoc(i), img = f && /^data:image\//.test(f.data);
    return `<div tabindex="-1" data-slot="${i}" class="docrow ${f ? 'done' : ''}"><span class="dstate">${documentIcon(d)}${f ? ic('check') : ''}</span>
    <div class="n"><b>${esc(nm(d))}${d.opt ? ` <span class="opt">(${L('Optional, if available', 'वैकल्पिक, अगर हो')})</span>` : again ? '' : ` <span class="small required">(${L('Required','ज़रूरी')})</span>`}</b><small>${f ? esc(f.name) : pdf ? L('PDF only','केवल PDF') : d.kind === 'image' ? L('Photo only','केवल फोटो') : isSig(d) ? L('Sign on screen, or upload a photo', 'स्क्रीन पर साइन करें या फोटो डालें') : L('Clear photo or PDF', 'साफ़ फोटो या PDF')}</small></div>
    <div class="dbtns">${f ? `<button class="sm" data-act="viewDoc" data-arg="${i}">${ic('eye')}${L('View', 'देखें')}</button><button class="sm bad" data-act="discardFile" data-arg="${i}" aria-label="${L('Remove','हटाएँ')} ${esc(nm(d))}">${L('Remove','हटाएँ')}</button>` : ''}${isSig(d) ? `<button class="sm pri" data-act="drawDoc" data-arg="${i}">${ic('pen')}${L('Sign', 'साइन')}</button>` : ''}${pdf ? '' : `<label class="btn sm ${isSig(d) ? '' : 'pri'}">${ic('cam')}${f || again ? L('Retake', 'फिर से') : L('Photo', 'फोटो')}<input type="file" accept="image/*" capture="environment" data-doc="${i}" hidden></label>`}<label class="btn sm">${ic('upload')}${L('File', 'फ़ाइल')}<input type="file" accept="${pdf ? 'application/pdf' : image ? 'image/*' : 'image/*,application/pdf'}" data-doc="${i}" hidden></label></div>${f ? `<div class="dprev">${img ? `<button class="dprevb" data-act="viewDoc" data-arg="${i}" aria-label="${L('Open large', 'बड़ा देखें')}"><img src="${esc(f.data)}" alt="${esc(nm(d))}"></button>` : `<button class="dprevb dpdf" data-act="viewDoc" data-arg="${i}">${ic('file')}<span>PDF · ${esc(f.name)}</span></button>`}</div>` : ''}</div>`;
  }).join(''));
  // @tracking-begin
const ST = { new: ['Sent to shop', 'दुकान को भेजा गया'], review: ['Received by shop', 'दुकान को मिला'], correction: ['Needs correction', 'सुधार चाहिए'], preview: ['Ready for your review', 'आपकी जाँच के लिए तैयार'], signed: ['Signed, payment due', 'साइन हो गया, भुगतान बाकी'], paid: ['Payment sent', 'भुगतान भेजा गया'], submitted: ['Submitted on portal', 'पोर्टल पर जमा'], done: ['Completed', 'पूरा हुआ'] };
const stl = s => L(...(ST[s] || [s]));
// Advance before the form is filled: '', due, claimed (customer says paid) or ok. Lists carry just the word.
const advOf = r => ['new', 'review', 'correction'].includes(r.status) ? r.adv?.state || r.adv || '' : '';
const statusText = r => {
  if (advOf(r) === 'due' && r.status !== 'correction') return L('Advance payment due', 'अग्रिम भुगतान बाकी');
  if (advOf(r) === 'claimed') return L('Advance sent', 'अग्रिम भेजा गया');
  if (r.print && r.status === 'signed') return L('Prints ready, payment due', 'प्रिंट तैयार, भुगतान बाकी');
  if (r.print && r.status === 'paid' && (r.pay?.ok || r.paid)) return L('Ready to collect', 'ले जाने के लिए तैयार');
  if (r.status !== 'paid') return stl(r.status);
  if (r.pay?.ok || r.paid) return L('Payment confirmed', 'भुगतान की पुष्टि हो गई');
  if (r.pay?.adjustment || r.pay?.unknown) return L('Payment review needed', 'भुगतान की जाँच बाकी है');
  return stl(r.status);
};
const chip = r => `<span class="chip ${esc(r.status)}">${esc(statusText(r))}</span>`;
// "Pages 3 · Copies 2 · Colour" for one file of a print order
const printText = (r, label) => { const x = r.print.find(y => y.label === label); return !x ? '' : `${L('Pages', 'पेज')} ${x.pages} · ${L('Copies', 'कॉपी')} ${x.copies} · ${L(...({ bw: ['Black and white', 'ब्लैक एंड व्हाइट'], colour: ['Colour', 'रंगीन'], photo: ['Photo print', 'फोटो प्रिंट'] })[x.type])}`; };
const STEPS = [['Sent to shop', 'दुकान को भेजा'], ['Received by shop', 'दुकान को मिला'], ['Form ready', 'फॉर्म तैयार'], ['Signed', 'साइन'], ['Paid', 'भुगतान'], ['Submitted', 'जमा'], ['Done', 'पूरा']];
const stepIdx = r => ({ new: 0, review: 1, correction: 1, preview: 2, signed: 3, paid: r.pay?.ok ? 4 : 3, submitted: 5, done: 6 })[r.status];

const STEP_S = ['sent', 'received', 'preview', 'signed', 'paid', 'submitted', 'done'];
function timeline(r) {
  const k = stepIdx(r);
  const row = (label, at, done, now) => `<li class="${done ? 'done' : ''}"${now ? ' aria-current="step"' : ''}><span class="dot">${done ? ic('check') : ''}</span><div><b>${esc(label)}</b>${at && done ? `<small>${esc(fmt(at))}</small>` : ''}</div></li>`;
  const advance = r.adv ? row(L('Advance paid', 'अग्रिम भुगतान'), r.progress?.advance, !!r.progress?.advance) : '';
  if (r.print) {
    const t = r.progress || {}, n = { new: 0, review: 1, correction: 1, signed: 2, paid: r.pay?.ok ? 3 : 2, done: 4 }[r.status];
    return '<ol class="tl">' + [[L(...STEPS[0]), r.created], [L(...STEPS[1]), t.received], [L('Prints ready', 'प्रिंट तैयार'), t.ready], [r.adv ? L('Balance paid', 'बाकी भुगतान') : L(...STEPS[4]), t.paid], [L('Collected', 'ले लिए'), t.done]]
      .map(([label, at], i) => (i === 2 ? advance : '') + row(label, at, i <= n, i === n)).join('') + '</ol>';
  }
  return '<ol class="tl">' + STEPS.map((label, i) => {
    const at = r.progress?.[STEP_S[i]] || (i === 0 && r.created);
    const reached = i <= k;
    return (i === 2 ? advance : '') + row(i === 4 && r.adv ? L('Balance paid', 'बाकी भुगतान') : L(...label), at, reached, i === k);
  }).join('') + '</ol>';
}

const trDoc = l => { if (!l || ui.lang !== 'hi') return l; const list = (typeof R !== 'undefined' && R && (R.svcDocs || (svcById(R.svc) || {}).docs)) || []; const x = list.find(y => y.en === l); return (x && x.hi) || l; };


const voidNote = r => r.voided && r.voided.length ? `<div class="card"><h3>${L('Cancelled approvals', 'रद्द स्वीकृतियाँ')}</h3>${r.voided.map(v => `<p class="small">${esc(v.code || '')} · ${esc(v.name || '')} · ${L('cancelled', 'रद्द')} ${esc(fmt(v.at))}: ${esc(v.why)}</p>`).join('')}</div>` : '';
  const NEXT_C = { new: ['Documents sent. Waiting for the shop to confirm receipt.', 'दस्तावेज़ भेज दिए गए हैं। दुकान की पुष्टि का इंतज़ार है।'], review: ['The shop has received your documents. Your form is under review.', 'दुकान को आपके दस्तावेज़ मिल गए हैं। आपके फॉर्म की जाँच जारी है।'], correction: ['Please fix the documents below and send them again.', 'नीचे दिए दस्तावेज़ ठीक करके फिर से भेजें।'], preview: ['Your form is ready. Please check it and sign below.', 'आपका फॉर्म तैयार है। जाँचें और नीचे साइन करें।'], signed: ['Thank you for signing. Please pay to continue.', 'साइन के लिए धन्यवाद। आगे बढ़ने के लिए भुगतान करें।'], paid: ['Payment sent. The shop will confirm it and submit your form.', 'भुगतान भेजा गया। दुकान पुष्टि करके फॉर्म जमा करेगी।'], submitted: ['Your form is submitted on the government portal.', 'आपका फॉर्म सरकारी पोर्टल पर जमा हो गया।'], done: ['All done. Thank you!', 'काम पूरा हुआ। धन्यवाद!'] };
  if (R.print) Object.assign(NEXT_C, { new: ['Files sent. The shop will print them.', 'फ़ाइलें भेज दी गईं। दुकान प्रिंट निकालेगी।'], review: ['The shop has your files and is printing them.', 'दुकान को फ़ाइलें मिल गईं, प्रिंट निकल रहे हैं।'], signed: ['Your prints are ready. Pay the balance here or at the shop, then collect them.', 'आपके प्रिंट तैयार हैं। बाकी राशि यहाँ या दुकान पर देकर ले जाएँ।'], paid: ['Payment sent. The shop will confirm it.', 'भुगतान भेजा गया। दुकान पुष्टि करेगी।'] });
  const nextTone = s => ({ correction: 'warn', preview: 'gold', signed: 'gold' })[s] || '';
  const r = R;
  const s = { docs: r.svcDocs || (svcById(r.svc) || { docs: [] }).docs };
  const adv = r.adv, balance = r.due ?? r.fee, asked = ['new', 'review', 'correction'].includes(r.status) ? adv?.state : '';
  let main = '';
  if (r.status === 'correction') {
    main = `<div class="card"><h3>${L('Please correct', 'कृपया सुधार करें')}</h3><div class="note bad">${esc(r.msg)}</div>${s ? docRows(s, true) : ''}<p></p><button class="pri big" data-act="resend">${L('Send again', 'फिर से भेजें')}</button></div>`;
  } else if (r.status === 'preview') {
    main = `<div class="card"><h3>${L('Check your form', 'अपना फॉर्म जाँचें')}</h3>${r.msg ? `<div class="note"><b>${L('Message from shop', 'दुकान से संदेश')}:</b> ${esc(r.msg)}</div>` : ''}
    ${formTable(r.form)}${r.preview ? `<p><b>${L('Form preview', 'फॉर्म का प्रीव्यू')}</b></p><div class="thumbs">${fileTile(r.preview, 'custFile', 'preview')}</div>` : ''}</div>
    <div class="card"><h3>${L('Approve and sign', 'स्वीकार करें और साइन करें')}</h3>
    <p class="row sp" id="approvalFee"><b>${L('Final fee', 'अंतिम शुल्क')}</b><strong class="fee">${rupee(r.fee)}</strong></p>
    ${adv?.state === 'ok' ? `<p class="row sp"><span>${L('Advance received', 'अग्रिम मिला')}</span><span>${rupee(adv.amount)}</span></p><p class="row sp" id="approvalDue"><b>${balance < 0 ? L('Refund due', 'वापसी बाकी') : L('Balance to pay after signing', 'साइन के बाद देनी है')}</b><strong class="fee">${rupee(Math.abs(balance))}</strong></p>` : ''}
    <label>${L('Sign with your finger', 'उंगली से साइन करें')}</label><canvas class="sig" id="sig"></canvas><div class="row" style="margin-top:8px"><button class="sm" data-act="clearSig">${L('Clear', 'मिटाएँ')}</button></div>
    <label for="sname">${L('Type your full name', 'अपना पूरा नाम लिखें')}</label><input id="sname">
    <label class="chk"><input type="checkbox" id="sok"><span>${esc(L(...CONSENT_SIGN))}</span></label>
    <p></p><div class="row"><button class="pri big" data-act="sign">${ic('pen')}${L('Approve and sign', 'स्वीकार करें और साइन करें')}</button><button class="bad" data-act="issue">${L('Something is wrong', 'कुछ गलत है')}</button></div>
    <div id="issueBox" hidden><label for="itext">${L('What should we change?', 'क्या बदलना है?')}</label><textarea id="itext"></textarea><p></p><button data-act="sendIssue">${L('Send to shop', 'दुकान को भेजें')}</button></div></div>`;
  } else if (r.status === 'signed') {
    main = (r.payBad ? `<div class="note bad"><b>${L('The shop could not find your payment', 'दुकान को आपका भुगतान नहीं मिला')}</b> (UTR ${esc(r.payBad.utr)})${r.payBad.why ? ': ' + esc(r.payBad.why) : ''}. ${L('Please check the UTR and try again, or contact the shop.', 'कृपया UTR जाँचकर फिर से भेजें, या दुकान से संपर्क करें।')}</div>` : '') + `<div id="paymentPanel">${payCard(r)}</div>`;
  } else if (r.status === 'paid') {
    main = r.pay.ok ? `<div class="card"><h3>${L('Payment confirmed', 'भुगतान की पुष्टि हो गई')}</h3><p>${rupee(r.pay.received ?? r.fee)} · ${r.pay.mode === 'advance' ? L('Advance', 'अग्रिम') : r.pay.utr === 'CASH' ? L('Cash', 'नकद') : esc(r.pay.utr || 'UPI')}</p></div>` : r.pay.unknown ? `<div class="card">${L('The shop needs to verify the previous payment. Please contact the shop before paying again.', 'पिछले भुगतान की जाँच बाकी है। दोबारा भुगतान से पहले दुकान से संपर्क करें।')}</div>` : r.pay.adjustment ? `<div class="card">${L('Received', 'मिला')} ${rupee(r.pay.received)}. ${r.fee > r.pay.received ? L('Balance due', 'बाकी') : L('Refund due', 'वापसी बाकी')} ${rupee(Math.abs(r.fee - r.pay.received))}. ${L('Please contact the shop.', 'दुकान से संपर्क करें।')}</div>` : `<div class="card"><h3>${L('Payment sent', 'भुगतान भेजा गया')}</h3>${r.pay.utr ? `<p>UTR: <b>${esc(r.pay.utr)}</b></p>` : ''}${r.pay.proof ? `<p>✓ ${L('Payment screenshot sent', 'भुगतान का स्क्रीनशॉट भेजा गया')}</p>` : ''}<p class="muted small">${L('The shop will check it and confirm.', 'दुकान जाँचकर पुष्टि करेगी।')}</p></div>`;
  } else if (r.status === 'submitted' || r.status === 'done') {
    main = (r.status === 'done' && P.shop.review ? `<div class="card reviewcard">${ic('star')}<div><b>${L('Happy with our service?', 'हमारी सेवा पसंद आई?')}</b><p class="muted small" style="margin:2px 0 8px">${L('Please rate us on Google. It takes one minute and helps other people find us.', 'कृपया Google पर हमें रेटिंग दें। एक मिनट लगेगा और दूसरों को हमें ढूँढने में मदद मिलेगी।')}</p><a class="btn pri sm" href="${esc(P.shop.review)}" target="_blank" rel="noopener">${ic('star')}${L('Rate us on Google', 'Google पर रेटिंग दें')}</a></div></div>` : '') + `<div class="card">${r.appNo ? `<p class="muted" style="margin:0">${L('Application number', 'आवेदन क्रमांक')}</p><div class="big">${esc(r.appNo)}</div>` : ''}${r.msg ? `<div class="note">${esc(r.msg)}</div>` : ''}${r.receipt && !r.purged ? `<p><b>${L('Receipt / certificate', 'रसीद / प्रमाण पत्र')}</b></p><div class="thumbs">${fileTile(r.receipt, 'custFile', 'receipt')}</div>` : ''}</div>`;
  }
  if (r.print && r.msg && ['signed', 'paid'].includes(r.status)) main = `<div class="note"><b>${L('Message from shop', 'दुकान से संदेश')}:</b> ${esc(r.msg)}</div>` + main;
  if (asked === 'due') {
    main = (adv.bad ? `<div class="note bad"><b>${L('The shop could not find your advance payment', 'दुकान को आपका अग्रिम भुगतान नहीं मिला')}</b>${adv.bad.utr ? ` (UTR ${esc(adv.bad.utr)})` : ''}${adv.bad.why ? ': ' + esc(adv.bad.why) : ''}. ${L('Please check and send it again, or contact the shop.', 'कृपया जाँचकर फिर से भेजें, या दुकान से संपर्क करें।')}</div>` : '') + `<div id="paymentPanel">${payCard(r)}</div>` + main;
  } else if (asked === 'claimed') {
    main = `<div class="card" id="advanceSent"><h3>${L('Advance sent', 'अग्रिम भुगतान भेजा गया')} <span class="fee">${rupee(adv.amount)}</span></h3>${adv.utr ? `<p>UTR: <b>${esc(adv.utr)}</b></p>` : ''}${adv.proof ? `<p>✓ ${L('Payment screenshot sent', 'भुगतान का स्क्रीनशॉट भेजा गया')}</p>` : ''}<p class="muted small">${r.print ? L('The shop will check it, then print your files.', 'दुकान इसे जाँचकर प्रिंट निकालेगी।') : L('The shop will check it, then fill your form.', 'दुकान इसे जाँचकर आपका फॉर्म भरेगी।')}</p></div>` + main;
  } else if (asked === 'ok') {
    main = `<div class="card" id="advancePaid"><h3>✓ ${L('Advance received', 'अग्रिम मिल गया')} <span class="fee">${rupee(adv.amount)}</span></h3><p class="muted small">${r.print ? L('The shop is printing your files. We will show here when they are ready to collect.', 'दुकान प्रिंट निकाल रही है। तैयार होने पर यहाँ दिखेगा।') : L('The shop is working on your form. You will check and sign it, then pay the balance.', 'दुकान आपके फॉर्म पर काम कर रही है। आप उसे जाँचकर साइन करेंगे, फिर बाकी राशि देंगे।')}</p></div>` + main;
  }
  const nextText = r.status === 'correction' ? NEXT_C.correction : asked === 'due' && r.print ? ['Pay the advance below. We print your files after we receive it.', 'नीचे अग्रिम भुगतान करें। मिलने पर हम प्रिंट निकालेंगे।'] : asked === 'claimed' && r.print ? ['Advance sent. The shop will confirm it and print your files.', 'अग्रिम भुगतान भेजा गया। दुकान पुष्टि करके प्रिंट निकालेगी।'] : asked === 'due' ? ['Pay the advance below. We fill your form after we receive it.', 'नीचे अग्रिम भुगतान करें। मिलने पर हम आपका फॉर्म भरेंगे।']
    : asked === 'claimed' ? ['Advance sent. The shop will confirm it and fill your form.', 'अग्रिम भुगतान भेजा गया। दुकान पुष्टि करके आपका फॉर्म भरेगी।'] : NEXT_C[r.status];
  return `<section class="band"><div class="wrap narrow"><div class="row sp"><button class="sm" data-act="home">← ${L('Back', 'वापस')}</button><button class="sm" data-act="forget" data-arg="${esc(r.id)}">${L("Forget on device","डिवाइस से हटाएँ")}</button><button class="sm" data-act="refresh">${ic('refresh')}${L('Refresh', 'रीफ़्रेश')}</button></div>
  <div class="card" style="margin-top:14px"><div class="row sp" style="align-items:flex-start"><div><p class="muted small" style="margin:0">${L('Request ID', 'आवेदन संख्या')}</p><div class="big">${esc(r.id)}</div></div>${chip(r)}</div>
  <h2 style="margin:10px 0 2px">${esc(nm(r.svcName))}</h2><p class="muted" style="margin:0">${esc(r.name)} · ${esc(r.mobile)}${RK ? ` · ${L('Code', 'कोड')} <b>${esc(RK)}</b>` : ''}</p></div>
  <div class="nextbox ${asked === 'due' && r.status !== 'correction' ? 'gold' : nextTone(r.status)}">${esc(L(...(r.status === 'paid' && r.pay && r.pay.ok && r.print ? ['Paid. Your prints are ready, collect them at the shop.', 'भुगतान हो गया। प्रिंट तैयार हैं, दुकान से ले जाएँ।'] : r.status === 'paid' && r.pay && r.pay.ok ? ['Payment confirmed. Portal submission is pending.', 'भुगतान की पुष्टि हो गई। पोर्टल पर आवेदन जमा करना बाकी है।'] : r.status === 'paid' && (r.pay?.adjustment || r.pay?.unknown) ? ['Contact the shop about your payment.', 'भुगतान के बारे में दुकान से संपर्क करें।'] : nextText)))}</div>
  ${main}
  <div class="card"><h3>${L('Progress', 'प्रगति')}</h3>${timeline(r)}</div>
  ${r.sign ? `<div class="card"><h3>${L('Your approval', 'आपकी स्वीकृति')}</h3>${r.sigImg ? `<img class="sigimg" src="${esc(r.sigImg)}" alt="">` : ''}<p class="muted small">${esc(r.sign.name)} · ${esc(fmt(r.sign.at))}</p>${r.ack ? `<button class="pri" data-act="viewAck">${L('View my approval copy', 'मेरी स्वीकृति की कॉपी देखें')}</button>` : ''}</div>` : ''}
  ${voidNote(r)}
  <div class="card"><h3>${r.print ? L('Files to print', 'प्रिंट की फ़ाइलें') : L('Documents you sent', 'आपके भेजे दस्तावेज़')}</h3>${r.purged ? `<p class="muted">${L('Deleted 30 days after completion, as promised.', 'वादे के अनुसार काम पूरा होने के 30 दिन बाद हटा दिए गए।')}</p>` : `<ul class="plain">${r.docs.map(d => `<li>${ic('file')}${r.print ? `<span>${esc(d.name)}<br><small class="muted">${esc(printText(r, d.label))}</small></span>` : esc(trDoc(d.label) || d.label)}</li>`).join('')}</ul>`}</div></div></section>`;
  // @tracking-end

}

export const errors = {
tracking0:['Upload the corrected document first.', 'पहले सही दस्तावेज़ अपलोड करें।'],
tracking1:['Sent again', 'फिर से भेज दिया'],
tracking2:['Sent to shop. They will update the form.', 'दुकान को भेज दिया। वे फॉर्म ठीक करेंगे।'],
tracking3:['Please sign, type your name and tick the box.', 'कृपया साइन करें, नाम लिखें और बॉक्स पर टिक करें।'],
tracking4:['Signed. Your approval copy is ready.', 'साइन हो गया। आपकी स्वीकृति की कॉपी तैयार है।'],
tracking5:['The UTR number has 12 digits.', 'UTR नंबर 12 अंकों का होता है।'],
tracking6:['Attach the payment screenshot or enter the 12-digit UTR number.', 'भुगतान का स्क्रीनशॉट लगाएँ या 12 अंकों का UTR नंबर लिखें।'],
tracking7:['Sent. The shop will check your payment.', 'भेज दिया। दुकान आपका भुगतान जाँचेगी।'],
tracking8:['Payment screenshot', 'भुगतान का स्क्रीनशॉट'],
tracking9:['Request updated. Check the latest status.', 'आवेदन अपडेट हुआ। नई स्थिति देखें।'],
tracking10:['Payment details unconfirmed. Refresh the status. Do not pay twice.', 'भुगतान की जानकारी की पुष्टि नहीं मिली। स्थिति जाँचें। दोबारा भुगतान न करें।'],
tracking11:['Save unconfirmed. Refresh the status before sending again.', 'पुष्टि नहीं मिली। दोबारा भेजने से पहले स्थिति जाँचें।'],
tracking12:['Request changed. Review the latest details before trying again.', 'आवेदन बदला है। फिर कोशिश करने से पहले जानकारी जाँचें।'],
  CONSENT_SIGN: ['I have checked all details above. They are correct and I allow the shop to submit this form for me.', 'मैंने ऊपर की सारी जानकारी जाँच ली है। वह सही है और मैं दुकान को मेरा फॉर्म जमा करने की अनुमति देता/देती हूँ।'],
  UTRUSED: ['This UTR number was already used for the advance. Enter the UTR of the new payment.', 'यह UTR नंबर अग्रिम भुगतान में लग चुका है। नए भुगतान का UTR लिखें।'],
};

const style = document.createElement('style');
style.textContent = ".svchead{background:var(--rani);color:#fff;padding-bottom:24px}\n.svchead .sico{background:rgba(255,255,255,.15);color:#fff}\n.sechead{display:flex;align-items:center;gap:10px;margin-bottom:8px}\n.sechead h3{margin:0;flex:1}\n.num{width:34px;height:34px;border-radius:50%;background:var(--rani);color:#fff;display:grid;place-items:center;font-weight:800;flex:none}\n.pill{background:var(--soft);border-radius:99px;padding:3px 12px;font-weight:700;font-size:14px;white-space:nowrap}\n.docrow{display:flex;gap:12px;align-items:center;padding:14px 0;border-bottom:1px solid var(--line);flex-wrap:wrap}\n.docrow:last-child{border:0}\n.dstate{position:relative;display:grid;flex:none}\n.docrow.done .dstate .ic{position:absolute;right:-4px;bottom:-3px;background:var(--rani2);color:white;border:2px solid var(--card);border-radius:50%;width:20px;height:20px;stroke-width:3;padding:1px}\n.dthumbb{padding:0;border:0;background:none;min-height:0;cursor:zoom-in}.dthumb{width:52px;height:52px;object-fit:cover;border-radius:10px;border:1px solid var(--line);background:#fff}\n.dprev{flex:1 1 100%;margin-inline-start:42px}\n.dprevb{padding:0;border:0;background:none;min-height:0;cursor:zoom-in;display:block;max-width:100%}\n.dprevb img{display:block;max-width:100%;max-height:320px;width:auto;height:auto;object-fit:contain;border-radius:12px;border:1px solid var(--line);background:#fff}\n.dprevb.dpdf{display:flex;align-items:center;gap:10px;padding:14px 16px;border:1.5px dashed var(--line);border-radius:12px;background:var(--soft);color:var(--ink);font-weight:600;overflow-wrap:anywhere;text-align:start}\n@media(max-width:560px){.dprev{margin-inline-start:0}.dprevb img{max-height:260px}}\n.docrow .n{flex:1 1 170px;display:flex;flex-direction:column}\n.docrow small{color:var(--mut)}\n.dbtns{display:flex;gap:8px;flex-wrap:wrap}\n.dbtns .btn,.dbtns button{min-height:42px;height:42px;align-self:center}\n.actionbar{display:none}\n@media(max-width:760px){.actionbar{display:flex;position:fixed;left:0;right:0;bottom:calc(62px + env(safe-area-inset-bottom,0px));z-index:14;background:var(--card);border-top:1px solid var(--line);padding:10px 16px;gap:10px;align-items:center;justify-content:space-between;box-shadow:0 -4px 18px rgba(0,0,0,.06)}body.hasbar{padding-bottom:calc(148px + env(safe-area-inset-bottom,0px))}}\n.nextbox{background:var(--rani);color:#fff;border-radius:16px;padding:16px 18px;font-size:18px;font-weight:600;margin-bottom:16px;line-height:1.35}\n.nextbox.warn{background:var(--bad)}\n.nextbox.gold{background:var(--gold);color:#2a1300}\n.tl{list-style:none;padding:0;margin:6px 0 0}\n.tl li{display:flex;gap:12px;align-items:flex-start;position:relative;padding-bottom:18px}\n.tl li:last-child{padding-bottom:0}\n.tl li:not(:last-child)::after{content:'';position:absolute;left:14px;top:30px;bottom:0;width:2px;background:var(--line)}\n.tl li.done:not([aria-current])::after{background:var(--rani2)}\n.tl .dot{width:30px;height:30px;border-radius:50%;border:2px solid var(--line);background:var(--card);display:grid;place-items:center;flex:none;position:relative;z-index:1}\n.tl li.done .dot{background:var(--rani2);border-color:var(--rani2);color:#fff}\n.tl li.cur .dot{border-color:var(--gold);background:var(--gold)}\n.tl li.cur b{color:var(--rani2)}\n.tl .dot .ic{width:15px;height:15px;stroke-width:3}\n.tl b{display:block;line-height:1.3}.tl small{color:var(--mut)}\nul.plain{list-style:none;padding:0;margin:0}ul.plain li{display:flex;gap:8px;align-items:center;padding:6px 0}ul.plain .ic{color:var(--mut)}\n";
document.head.append(style);
