export default function tracking({ R, RK, P, svcById, L, esc, docRows, formTable, fileTile, CONSENT_SIGN, ic,
  payCard, rupee, chip, nm, nextTone, NEXT_C, timeline, fmt, voidNote, trDoc }) {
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
    main = r.pay.unknown ? `<div class="card">${L('The shop needs to verify the previous payment. Please contact the shop before paying again.', 'पिछले भुगतान की जाँच बाकी है। दोबारा भुगतान से पहले दुकान से संपर्क करें।')}</div>` : r.pay.adjustment ? `<div class="card">${L('Received', 'मिला')} ${rupee(r.pay.received)}. ${r.fee > r.pay.received ? L('Balance due', 'बाकी') : L('Refund due', 'वापसी बाकी')} ${rupee(Math.abs(r.fee - r.pay.received))}. ${L('Please contact the shop.', 'दुकान से संपर्क करें।')}</div>` : `<div class="card"><h3>${L('Payment sent', 'भुगतान भेजा गया')}</h3>${r.pay.utr ? `<p>UTR: <b>${esc(r.pay.utr)}</b></p>` : ''}${r.pay.proof ? `<p>✓ ${L('Payment screenshot sent', 'भुगतान का स्क्रीनशॉट भेजा गया')}</p>` : ''}<p class="muted small">${L('The shop will check it and confirm.', 'दुकान जाँचकर पुष्टि करेगी।')}</p></div>`;
  } else if (r.status === 'submitted' || r.status === 'done') {
    main = (r.status === 'done' && P.shop.review ? `<div class="card reviewcard">${ic('star')}<div><b>${L('Happy with our service?', 'हमारी सेवा पसंद आई?')}</b><p class="muted small" style="margin:2px 0 8px">${L('Please rate us on Google. It takes one minute and helps other people find us.', 'कृपया Google पर हमें रेटिंग दें। एक मिनट लगेगा और दूसरों को हमें ढूँढने में मदद मिलेगी।')}</p><a class="btn pri sm" href="${esc(P.shop.review)}" target="_blank" rel="noopener">${ic('star')}${L('Rate us on Google', 'Google पर रेटिंग दें')}</a></div></div>` : '') + `<div class="card">${r.appNo ? `<p class="muted" style="margin:0">${L('Application number', 'आवेदन क्रमांक')}</p><div class="big">${esc(r.appNo)}</div>` : ''}${r.msg ? `<div class="note">${esc(r.msg)}</div>` : ''}${r.receipt && !r.purged ? `<p><b>${L('Receipt / certificate', 'रसीद / प्रमाण पत्र')}</b></p><div class="thumbs">${fileTile(r.receipt, 'custFile', 'receipt')}</div>` : ''}</div>`;
  }
  return `<section class="band"><div class="wrap narrow"><div class="row sp"><button class="sm" data-act="home">← ${L('Back', 'वापस')}</button><button class="sm" data-act="refresh">${ic('refresh')}${L('Refresh', 'रीफ़्रेश')}</button></div>
  <div class="card" style="margin-top:14px"><div class="row sp" style="align-items:flex-start"><div><p class="muted small" style="margin:0">${L('Request ID', 'आवेदन संख्या')}</p><div class="big">${esc(r.id)}</div></div>${chip(r.status)}</div>
  <h2 style="margin:10px 0 2px">${esc(nm(r.svcName))}</h2><p class="muted" style="margin:0">${esc(r.name)} · ${esc(r.mobile)}${RK ? ` · ${L('Code', 'कोड')} <b>${esc(RK)}</b>` : ''}</p></div>
  <div class="nextbox ${nextTone(r.status)}">${esc(L(...(r.status === 'paid' && r.pay && r.pay.ok ? ['Payment confirmed. We are submitting your form now.', 'भुगतान की पुष्टि हो गई। हम आपका फॉर्म जमा कर रहे हैं।'] : NEXT_C[r.status])))}</div>
  ${main}
  <div class="card"><h3>${L('Progress', 'प्रगति')}</h3>${timeline(r)}</div>
  ${r.sign ? `<div class="card"><h3>${L('Your approval', 'आपकी स्वीकृति')}</h3>${r.sigImg ? `<img class="sigimg" src="${esc(r.sigImg)}" alt="">` : ''}<p class="muted small">${esc(r.sign.name)} · ${esc(fmt(r.sign.at))}</p>${r.ack ? `<button class="pri" data-act="viewAck">${L('View my approval copy', 'मेरी स्वीकृति की कॉपी देखें')}</button>` : ''}</div>` : ''}
  ${voidNote(r)}
  <div class="card"><h3>${L('Documents you sent', 'आपके भेजे दस्तावेज़')}</h3>${r.purged ? `<p class="muted">${L('Deleted 30 days after completion, as promised.', 'वादे के अनुसार काम पूरा होने के 30 दिन बाद हटा दिए गए।')}</p>` : `<ul class="plain">${r.docs.map(d => `<li>${ic('file')}${esc(trDoc(d.label) || d.label)}</li>`).join('')}</ul>`}</div></div></section>`;
}
