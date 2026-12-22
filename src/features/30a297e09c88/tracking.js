export default function tracking({ R, RK, P, svcById, L, esc, selectedDoc, isSig, formTable, docRows: legacyRows, draw, view, CONSENT_SIGN, ic,
  payCard, rupee, chip, nm, timeline, fmt, voidNote, trDoc, service, pinnedService, pending, icOf, ui, toast,
  vHome, CONSENT_UP, canvas, submit, receipt }) {
  if (draw) {
    const {a, openModal, $} = draw;
    openModal(L('Sign on screen', 'स्क्रीन पर साइन करें'), `<p class="muted small">${L('Sign the way you sign on paper. This image goes on your form or card.', 'जैसे कागज़ पर साइन करते हैं वैसे ही करें। यही फोटो आपके फॉर्म या कार्ड पर लगेगी।')}</p><canvas class="sig" id="dsig" style="height:200px;width:min(560px,80vw)"></canvas><div class="row" style="margin-top:10px"><button class="sm" data-act="clearDsig">${L('Clear', 'मिटाएँ')}</button><button class="pri" data-act="saveDsig" data-arg="${esc(a)}">${L('Use this signature', 'यह साइन लगाएँ')}</button></div>`);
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
  const fileTile = (d, act, arg) => `<button class="thumb" data-act="${act}" data-arg="${esc(arg)}"><div class="pdf">${esc((d.name.split('.').pop() || 'FILE').toUpperCase())}</div><span>${esc(trDoc(d.label) || d.name)}</span></button>`;
  if (canvas) return pad(canvas);
  if (submit) return send(submit);
  if (receipt) {
    const {id,key,openModal} = receipt;
    openModal(L('Request sent', 'आवेदन भेज दिया गया'), `<p class="muted">${L('Your request ID', 'आपकी आवेदन संख्या')}</p><div class="big">${esc(id)}</div><p class="muted" style="margin-top:10px">${L('Your 6-digit code', 'आपका 6 अंकों का कोड')}</p><div class="big">${esc(key)}</div><p style="margin-top:12px">${L('Save this ID and code (take a screenshot). You need them with your mobile number to check your form. Keep the code private.', 'यह संख्या और कोड सँभाल कर रखें (स्क्रीनशॉट ले लें)। फॉर्म देखने के लिए मोबाइल नंबर के साथ इनकी ज़रूरत होगी। कोड किसी को न बताएँ।')}</p>`);
    return;
  }
  async function send({payload, submissionToken, call, API, validCatalogue, serviceSchema, sendApplication, active}) {
    const docs = payload.docs;
    const { token, retry } = await submissionToken(payload);
    payload.submission = token;
    // Resolve a lost acknowledgement before uploading the same documents again.
    const prior = retry && await call('createRequest', { ...payload, docs: [], receiptOnly: true });
    // Resolve uncertain submissions first. Recheck before spending mobile data on staged uploads.
    if (!prior && API && docs.reduce((n, d) => n + d.data.length, 0) > 1800000) {
      const live = await call('getPublic');
      if (!validCatalogue(live)) throw Error('NET');
      const current = live.services.find(x => x.id === payload.svc);
      if (!current || serviceSchema(current) !== payload.schema) {
        const change = Error('SCHEMA');
        change.catalogue = live;
        throw change;
      }
    }
    if (!prior && !active()) throw Error('INTERRUPTED');
    return prior || sendApplication(payload);
  }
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
  const docRows = legacyRows || ((s, again) => s.docs.map((d, i) => {
    const f = selectedDoc(i), img = f && /^data:image\//.test(f.data);
    return `<div class="docrow ${f ? 'done' : ''}"><span class="dstate">${f ? ic('check') : ''}</span>
    <div class="n"><b>${esc(nm(d))}${d.opt ? ` <span class="opt">(${L('if you have', 'अगर हो')})</span>` : ''}</b><small>${f ? esc(f.name) : isSig(d) ? L('Sign on screen, or upload a photo', 'स्क्रीन पर साइन करें या फोटो डालें') : L('Clear photo or PDF', 'साफ़ फोटो या PDF')}</small></div>
    <div class="dbtns">${f ? `<button class="sm" data-act="viewDoc" data-arg="${i}">${ic('eye')}${L('View', 'देखें')}</button>` : ''}${isSig(d) ? `<button class="sm pri" data-act="drawDoc" data-arg="${i}">${ic('pen')}${L('Sign', 'साइन')}</button>` : ''}<label class="btn sm ${isSig(d) ? '' : 'pri'}">${ic('cam')}${f || again ? L('Retake', 'फिर से') : L('Photo', 'फोटो')}<input type="file" accept="image/*" capture="environment" data-doc="${i}" hidden></label><label class="btn sm">${ic('upload')}${L('File', 'फ़ाइल')}<input type="file" accept="image/*,application/pdf" data-doc="${i}" hidden></label></div>${f ? `<div class="dprev">${img ? `<button class="dprevb" data-act="viewDoc" data-arg="${i}" aria-label="${L('Open large', 'बड़ा देखें')}"><img src="${esc(f.data)}" alt="${esc(nm(d))}"></button>` : `<button class="dprevb dpdf" data-act="viewDoc" data-arg="${i}">${ic('file')}<span>PDF · ${esc(f.name)}</span></button>`}</div>` : ''}</div>`;
  }).join(''));
  function vService() {
    const s = pinnedService; if (!s) { ui.view = 'home'; setTimeout(() => toast(L('This service is not available right now.', 'यह सेवा अभी उपलब्ध नहीं है।')), 0); return vHome(); }
    const withdrawn = !P.services.some(x => x.id === s.id);
    const need = s.docs.filter(d => !d.opt).length, ready = s.docs.filter((d, i) => !d.opt && pending[i]).length;
    return `<section class="band svchead"><div class="wrap narrow"><button class="sm ghostw" data-act="home">← ${L('Back', 'वापस')}</button>
    <div class="row" style="margin-top:14px;flex-wrap:nowrap"><span class="sico lg">${ic(icOf(s))}</span><div><h1 style="margin:0">${esc(nm(s))}</h1><p style="margin:4px 0 0;opacity:.9">${L('Service fee', 'सेवा शुल्क')} <b>${rupee(s.fee)}</b>. ${L('Government fee, if any, is told before you pay.', 'सरकारी शुल्क (अगर हो) भुगतान से पहले बताया जाएगा।')}</p></div></div></div></section>
    <section class="band"><div class="wrap narrow">
    ${withdrawn ? `<p class="note bad" id="withdrawn" role="alert">${L('This service has closed. You cannot send this application.', 'यह सेवा बंद हो गई है। आवेदन नहीं भेज सकते।')}</p>` : ''}
    <div class="card"><div class="sechead"><span class="num">1</span><h3>${L('Upload documents', 'दस्तावेज़ अपलोड करें')}</h3><span class="pill">${ready}/${need} ${L('ready', 'तैयार')}</span></div>${docRows(s)}</div>
    <div class="card"><div class="sechead"><span class="num">2</span><h3>${L('Your details', 'आपकी जानकारी')}</h3></div>
    <label for="cn">${L('Full name', 'पूरा नाम')}</label><input id="cn" autocomplete="name">
    <label for="cm">${L('Mobile number', 'मोबाइल नंबर')}</label><input id="cm" inputmode="tel" maxlength="16" autocomplete="tel">
    <label for="cnote">${L('Anything we should know? (optional)', 'कुछ बताना है? (वैकल्पिक)')}</label><textarea id="cnote" rows="2"></textarea><input id="cweb" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" class="hp"></div>
    <div class="card"><div class="sechead"><span class="num">3</span><h3>${L('Agree and send', 'सहमति दें और भेजें')}</h3></div>
    <label class="chk"><input type="checkbox" id="cok"><span>${esc(L(...CONSENT_UP))}</span></label>
    <p></p><button ${withdrawn ? 'disabled' : ''} class="pri big" data-act="submitReq" style="width:100%">${L('Send documents', 'दस्तावेज़ भेजें')}</button></div></div></section>
    <div class="actionbar"><span><b>${ready}/${need}</b> ${L('documents ready', 'दस्तावेज़ तैयार')}</span><button ${withdrawn ? 'disabled' : ''} class="pri" data-act="submitReq">${L('Send', 'भेजें')}</button></div>`;
  }
  if (service) return vService();
  const NEXT_C = { new: ['Documents sent. Waiting for the shop to confirm receipt.', 'दस्तावेज़ भेज दिए गए हैं। दुकान की पुष्टि का इंतज़ार है।'], review: ['The shop has received your documents. Your form is under review.', 'दुकान को आपके दस्तावेज़ मिल गए हैं। आपके फॉर्म की जाँच जारी है।'], correction: ['Please fix the documents below and send them again.', 'नीचे दिए दस्तावेज़ ठीक करके फिर से भेजें।'], preview: ['Your form is ready. Please check it and sign below.', 'आपका फॉर्म तैयार है। जाँचें और नीचे साइन करें।'], signed: ['Thank you for signing. Please pay to continue.', 'साइन के लिए धन्यवाद। आगे बढ़ने के लिए भुगतान करें।'], paid: ['Payment sent. The shop will confirm it and submit your form.', 'भुगतान भेजा गया। दुकान पुष्टि करके फॉर्म जमा करेगी।'], submitted: ['Your form is submitted on the government portal.', 'आपका फॉर्म सरकारी पोर्टल पर जमा हो गया।'], done: ['All done. Thank you!', 'काम पूरा हुआ। धन्यवाद!'] };
  const nextTone = s => ({ correction: 'warn', preview: 'gold', signed: 'gold' })[s] || '';
  const r = R;
  const s = { docs: r.svcDocs || (svcById(r.svc) || { docs: [] }).docs };
  let main = '';
  if (r.status === 'correction') {
    main = `<div class="card"><h3>${L('Please correct', 'कृपया सुधार करें')}</h3><div class="note bad">${esc(r.msg)}</div>${s ? docRows(s, true) : ''}<p></p><button class="pri big" data-act="resend">${L('Send again', 'फिर से भेजें')}</button></div>`;
  } else if (r.status === 'preview') {
    main = `<div class="card"><h3>${L('Check your form', 'अपना फॉर्म जाँचें')}</h3>${r.msg ? `<div class="note"><b>${L('Message from shop', 'दुकान से संदेश')}:</b> ${esc(r.msg)}</div>` : ''}
    ${formTable(r.form)}${r.preview ? `<p><b>${L('Form preview', 'फॉर्म का प्रीव्यू')}</b></p><div class="thumbs">${fileTile(r.preview, 'custFile', 'preview')}</div>` : ''}</div>
    <div class="card"><h3>${L('Approve and sign', 'स्वीकार करें और साइन करें')}</h3>
    <p class="row sp" id="approvalFee"><b>${L('Final fee', 'अंतिम शुल्क')}</b><strong class="fee">${rupee(r.fee)}</strong></p>
    <label>${L('Sign with your finger', 'उंगली से साइन करें')}</label><canvas class="sig" id="sig"></canvas><div class="row" style="margin-top:8px"><button class="sm" data-act="clearSig">${L('Clear', 'मिटाएँ')}</button></div>
    <label for="sname">${L('Type your full name', 'अपना पूरा नाम लिखें')}</label><input id="sname">
    <label class="chk"><input type="checkbox" id="sok"><span>${esc(L(...CONSENT_SIGN))}</span></label>
    <p></p><div class="row"><button class="pri big" data-act="sign">${ic('pen')}${L('Approve and sign', 'स्वीकार करें और साइन करें')}</button><button class="bad" data-act="issue">${L('Something is wrong', 'कुछ गलत है')}</button></div>
    <div id="issueBox" hidden><label for="itext">${L('What should we change?', 'क्या बदलना है?')}</label><textarea id="itext"></textarea><p></p><button data-act="sendIssue">${L('Send to shop', 'दुकान को भेजें')}</button></div></div>`;
  } else if (r.status === 'signed') {
    main = (r.payBad ? `<div class="note bad"><b>${L('The shop could not find your payment', 'दुकान को आपका भुगतान नहीं मिला')}</b> (UTR ${esc(r.payBad.utr)})${r.payBad.why ? ': ' + esc(r.payBad.why) : ''}. ${L('Please check the UTR and try again, or contact the shop.', 'कृपया UTR जाँचकर फिर से भेजें, या दुकान से संपर्क करें।')}</div>` : '') + `<div id="paymentPanel">${payCard(r)}</div>`;
  } else if (r.status === 'paid') {
    main = r.pay.ok ? `<div class="card"><h3>${L('Payment confirmed', 'भुगतान की पुष्टि हो गई')}</h3><p>${rupee(r.pay.received ?? r.fee)} · ${r.pay.utr === 'CASH' ? L('Cash', 'नकद') : esc(r.pay.utr || 'UPI')}</p></div>` : r.pay.unknown ? `<div class="card">${L('The shop needs to verify the previous payment. Please contact the shop before paying again.', 'पिछले भुगतान की जाँच बाकी है। दोबारा भुगतान से पहले दुकान से संपर्क करें।')}</div>` : r.pay.adjustment ? `<div class="card">${L('Received', 'मिला')} ${rupee(r.pay.received)}. ${r.fee > r.pay.received ? L('Balance due', 'बाकी') : L('Refund due', 'वापसी बाकी')} ${rupee(Math.abs(r.fee - r.pay.received))}. ${L('Please contact the shop.', 'दुकान से संपर्क करें।')}</div>` : `<div class="card"><h3>${L('Payment sent', 'भुगतान भेजा गया')}</h3>${r.pay.utr ? `<p>UTR: <b>${esc(r.pay.utr)}</b></p>` : ''}${r.pay.proof ? `<p>✓ ${L('Payment screenshot sent', 'भुगतान का स्क्रीनशॉट भेजा गया')}</p>` : ''}<p class="muted small">${L('The shop will check it and confirm.', 'दुकान जाँचकर पुष्टि करेगी।')}</p></div>`;
  } else if (r.status === 'submitted' || r.status === 'done') {
    main = (r.status === 'done' && P.shop.review ? `<div class="card reviewcard">${ic('star')}<div><b>${L('Happy with our service?', 'हमारी सेवा पसंद आई?')}</b><p class="muted small" style="margin:2px 0 8px">${L('Please rate us on Google. It takes one minute and helps other people find us.', 'कृपया Google पर हमें रेटिंग दें। एक मिनट लगेगा और दूसरों को हमें ढूँढने में मदद मिलेगी।')}</p><a class="btn pri sm" href="${esc(P.shop.review)}" target="_blank" rel="noopener">${ic('star')}${L('Rate us on Google', 'Google पर रेटिंग दें')}</a></div></div>` : '') + `<div class="card">${r.appNo ? `<p class="muted" style="margin:0">${L('Application number', 'आवेदन क्रमांक')}</p><div class="big">${esc(r.appNo)}</div>` : ''}${r.msg ? `<div class="note">${esc(r.msg)}</div>` : ''}${r.receipt && !r.purged ? `<p><b>${L('Receipt / certificate', 'रसीद / प्रमाण पत्र')}</b></p><div class="thumbs">${fileTile(r.receipt, 'custFile', 'receipt')}</div>` : ''}</div>`;
  }
  return `<section class="band"><div class="wrap narrow"><div class="row sp"><button class="sm" data-act="home">← ${L('Back', 'वापस')}</button><button class="sm" data-act="refresh">${ic('refresh')}${L('Refresh', 'रीफ़्रेश')}</button></div>
  <div class="card" style="margin-top:14px"><div class="row sp" style="align-items:flex-start"><div><p class="muted small" style="margin:0">${L('Request ID', 'आवेदन संख्या')}</p><div class="big">${esc(r.id)}</div></div>${chip(r)}</div>
  <h2 style="margin:10px 0 2px">${esc(nm(r.svcName))}</h2><p class="muted" style="margin:0">${esc(r.name)} · ${esc(r.mobile)}${RK ? ` · ${L('Code', 'कोड')} <b>${esc(RK)}</b>` : ''}</p></div>
  <div class="nextbox ${nextTone(r.status)}">${esc(L(...(r.status === 'paid' && r.pay && r.pay.ok ? ['Payment confirmed. Portal submission is pending.', 'भुगतान की पुष्टि हो गई। पोर्टल पर आवेदन जमा करना बाकी है।'] : r.status === 'paid' && (r.pay?.adjustment || r.pay?.unknown) ? ['Contact the shop about your payment.', 'भुगतान के बारे में दुकान से संपर्क करें।'] : NEXT_C[r.status])))}</div>
  ${main}
  <div class="card"><h3>${L('Progress', 'प्रगति')}</h3>${timeline(r)}</div>
  ${r.sign ? `<div class="card"><h3>${L('Your approval', 'आपकी स्वीकृति')}</h3>${r.sigImg ? `<img class="sigimg" src="${esc(r.sigImg)}" alt="">` : ''}<p class="muted small">${esc(r.sign.name)} · ${esc(fmt(r.sign.at))}</p>${r.ack ? `<button class="pri" data-act="viewAck">${L('View my approval copy', 'मेरी स्वीकृति की कॉपी देखें')}</button>` : ''}</div>` : ''}
  ${voidNote(r)}
  <div class="card"><h3>${L('Documents you sent', 'आपके भेजे दस्तावेज़')}</h3>${r.purged ? `<p class="muted">${L('Deleted 30 days after completion, as promised.', 'वादे के अनुसार काम पूरा होने के 30 दिन बाद हटा दिए गए।')}</p>` : `<ul class="plain">${r.docs.map(d => `<li>${ic('file')}${esc(trDoc(d.label) || d.label)}</li>`).join('')}</ul>`}</div></div></section>`;
}

const style = document.createElement('style');
style.textContent = ".svchead{background:var(--rani);color:#fff;padding-bottom:24px}\n.svchead .sico{background:rgba(255,255,255,.15);color:#fff}\n.sechead{display:flex;align-items:center;gap:10px;margin-bottom:8px}\n.sechead h3{margin:0;flex:1}\n.num{width:34px;height:34px;border-radius:50%;background:var(--rani);color:#fff;display:grid;place-items:center;font-weight:800;flex:none}\n.pill{background:var(--soft);border-radius:99px;padding:3px 12px;font-weight:700;font-size:14px;white-space:nowrap}\n.docrow{display:flex;gap:12px;align-items:center;padding:14px 0;border-bottom:1px solid var(--line);flex-wrap:wrap}\n.docrow:last-child{border:0}\n.dstate{width:30px;height:30px;border-radius:50%;border:2px solid var(--line);display:grid;place-items:center;flex:none}\n.docrow.done .dstate{background:var(--rani2);border-color:var(--rani2);color:#fff}\n.dstate .ic{width:16px;height:16px;stroke-width:3}\n.dthumbb{padding:0;border:0;background:none;min-height:0;cursor:zoom-in}.dthumb{width:52px;height:52px;object-fit:cover;border-radius:10px;border:1px solid var(--line);background:#fff}\n.dprev{flex:1 1 100%;margin-inline-start:42px}\n.dprevb{padding:0;border:0;background:none;min-height:0;cursor:zoom-in;display:block;max-width:100%}\n.dprevb img{display:block;max-width:100%;max-height:320px;width:auto;height:auto;object-fit:contain;border-radius:12px;border:1px solid var(--line);background:#fff}\n.dprevb.dpdf{display:flex;align-items:center;gap:10px;padding:14px 16px;border:1.5px dashed var(--line);border-radius:12px;background:var(--soft);color:var(--ink);font-weight:600;overflow-wrap:anywhere;text-align:start}\n@media(max-width:560px){.dprev{margin-inline-start:0}.dprevb img{max-height:260px}}\n.docrow .n{flex:1 1 170px;display:flex;flex-direction:column}\n.docrow small{color:var(--mut)}\n.dbtns{display:flex;gap:8px;flex-wrap:wrap}\n.dbtns .btn,.dbtns button{min-height:42px;height:42px;align-self:center}\n.actionbar{display:none}\n@media(max-width:760px){.actionbar{display:flex;position:fixed;left:0;right:0;bottom:62px;z-index:14;background:var(--card);border-top:1px solid var(--line);padding:10px 16px;gap:10px;align-items:center;justify-content:space-between;box-shadow:0 -4px 18px rgba(0,0,0,.06)}body.hasbar{padding-bottom:132px}}\n";
document.head.append(style);
