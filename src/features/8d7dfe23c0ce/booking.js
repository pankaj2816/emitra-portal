export default function booking({ submit, receipt, mineOnly, checkingReceipt, P, VS, MV, DAYN, ui, L, esc, nm, fdate, hm, vchip, ic, hoursText, istToday }) {
  if (submit) return sendVisit(submit);
  if (receipt) return showReceipt(receipt);

  async function sendVisit({ name, mobile, val, bookingToken, clearVisitAttempt, call }) {
    const details = { name, mobile, date: ui.vday, time: ui.vtime, svc: val('vsvc'), note: val('vnote'), website: val('vweb') };
    const token = await bookingToken(details);
    let r;
    try { r = await call('visitBook', { ...details, attempt: token }); }
    catch (e) {
      // Only explicit pre-write rejections are final. A lost reply can still have a receipt.
      const reason = String(e.message || e).replace(/^Error:\s*/, '');
      if (['SLOT', 'SLOTFULL', 'VISITMAX', 'NOVISIT', 'SERVICE', 'DETAILS', 'BUSY'].includes(reason))
        clearVisitAttempt(token);
      throw e;
    }
    return { r, token };
  }
  function showReceipt({ v, openModal }) {
    if (v.status !== 'booked') {
      openModal(L('Booking status','बुकिंग की स्थिति'), `<p>${esc(v.id)} · ${vchip(v.status)}</p>`);
      return;
    }
    openModal(L('Visit booked', 'विज़िट बुक हो गई'), `<div class="okbig">${ic('check')}</div><p style="text-align:center"><b>${esc(fdate(v.date, true))}, ${esc(hm(v.time))}</b><br>${esc(P.shop.name)}${P.shop.addr ? '<br><span class="muted small">' + esc(P.shop.addr) + '</span>' : ''}</p><p class="muted small" style="text-align:center">${L('Booking ID', 'बुकिंग ID')}: <b>${esc(v.id)}</b>. ${L('You can see or cancel it on this page on this device.', 'इसी डिवाइस पर इस पेज से देख या रद्द कर सकते हैं।')}</p><button class="pri wide" data-act="closeModal">${L('OK', 'ठीक है')}</button>`);
  }
  const h = P.shop.hours || {}, s = VS || { days: [] }, d = s.days.find(x => x.date === ui.vday) || s.days[0];
  if (d && ui.vday !== d.date) { ui.vday = d.date; ui.vtime = ''; }
  const saved = MV.length ? `<div class="card"><h3>${L('Your visits', 'आपकी विज़िट')}</h3>${MV.map(v => `<div class="vrow"><div class="vtime"><b>${esc(hm(v.time))}</b><small>${esc(fdate(v.date))}</small></div><div class="vbody"><b>${esc(v.name)}</b>${v.svcName ? `<small>${esc(nm(v.svcName))}</small>` : ''}<small>${L('Booking ID', 'बुकिंग ID')}: ${esc(v.id)}</small></div><div class="vact">${vchip(v.status)}${v.status === 'booked' ? `<button class="sm bad" data-act="visitCancel" data-arg="${esc(v.id)}">${L('Cancel', 'रद्द करें')}</button>` : ''}</div></div>`).join('')}<p class="small muted" style="margin:10px 0 0">${L('Saved on this device only.', 'केवल इसी डिवाइस पर सेव है।')}</p></div>` : '';
  const content = (checkingReceipt ? `<p role="status">${L('Checking your last booking…','पिछली बुकिंग जाँच रहे हैं…')}</p>` : '') + saved;
  if (mineOnly) return content;
  const mine = `<div id="myVisits">${content}</div>`;
  if (!VS) return `<div class="wrap card" role="status">${mine}${L('Checking availability…','समय देख रहे हैं…')}</div>`;
  if (VS.failed) return `<div class="wrap card">${mine}<button data-act="visit">${L('Retry availability','फिर कोशिश करें')}</button></div>`;
  if (!VS.on) return `<section class="band"><div class="wrap narrow"><div class="pagehead"><h1>${L('Book a visit', 'विज़िट बुक करें')}</h1></div>${mine}<div class="card"><p class="muted" style="margin:0">${L('Visit booking is not open right now. Please call or come to the shop.', 'अभी विज़िट बुकिंग बंद है। कृपया फ़ोन करें या दुकान पर आएँ।')}</p></div></div></section>`;
  const days = s.days.length ? `<p class="lab">${L('Choose a day', 'दिन चुनें')}</p><div class="daychips" role="group">${s.days.map(x => { const free = x.slots.reduce((n, t) => n + t.free, 0); return `<button class="${x.date === ui.vday ? 'on' : ''}" data-act="vday" data-arg="${esc(x.date)}" ${free ? '' : 'disabled'}><b>${esc(x.date === istToday() ? L('Today', 'आज') : L(...DAYN[x.wd]))}</b><small>${esc(fdate(x.date).replace(/^\S+\s/, ''))}</small></button>`; }).join('')}</div>
  <p class="lab">${L('Choose a time', 'समय चुनें')}</p><div class="slots" role="group">${d.slots.map(t => `<button class="${t.t === ui.vtime ? 'on' : ''}" data-act="vtime" data-arg="${esc(t.t)}" ${t.free ? '' : 'disabled'}>${esc(hm(t.t))}${t.free ? '' : `<small>${L('Full', 'भरा')}</small>`}</button>`).join('')}</div>`
    : `<p class="muted">${L('No free times in the next few days. Please call the shop.', 'अगले कुछ दिनों में कोई समय खाली नहीं। कृपया दुकान पर फ़ोन करें।')}</p>`;
  return `<section class="band"><div class="wrap narrow"><div class="pagehead"><h1>${L('Book a visit', 'विज़िट बुक करें')}</h1><p class="muted">${L('Pick a time to come to the shop, so you do not have to wait.', 'दुकान आने का समय चुनें, ताकि आपको इंतज़ार न करना पड़े।')}${h.days ? ' ' + L('Shop hours', 'दुकान का समय') + ': ' + esc(hoursText(h)) + '.' : ''}</p></div>
  ${mine}
  ${s.stale ? `<button data-act="retrySlots">${L('Retry availability', 'फिर कोशिश करें')}</button>` : ''}
  <div class="card"><h3>${L('When', 'कब')}</h3>${days}</div>
  ${s.days.length ? `<div class="card"><h3>${L('Your details', 'आपकी जानकारी')}</h3><div class="two"><div><label for="vname">${L('Your name', 'आपका नाम')}</label><input id="vname" maxlength="60" autocomplete="name"></div><div><label for="vmob">${L('Mobile number', 'मोबाइल नंबर')}</label><input id="vmob" inputmode="tel" maxlength="16" autocomplete="tel-national"></div></div>
  <label for="vsvc">${L('What is it for? (optional)', 'किस काम के लिए? (वैकल्पिक)')}</label><select id="vsvc"><option value="">${L('Not sure / something else', 'पता नहीं / कुछ और')}</option>${P.services.map(x => `<option value="${esc(x.id)}">${esc(nm(x))}</option>`).join('')}</select>
  <label for="vnote">${L('Note for the shop (optional)', 'दुकान के लिए नोट (वैकल्पिक)')}</label><input id="vnote" maxlength="200">
  <input id="vweb" name="website" tabindex="-1" autocomplete="off" aria-hidden="true" class="hp">
  <p class="small muted" style="margin:12px 0">${L('Please bring your original documents. Do not share OTPs or passwords with anyone.', 'कृपया अपने मूल दस्तावेज़ साथ लाएँ। OTP या पासवर्ड किसी को न बताएँ।')}</p>
  <button class="pri big wide" data-act="visitBook">${ic('cal')}${ui.vtime ? L('Book ', 'बुक करें: ') + esc(fdate(ui.vday)) + ', ' + esc(hm(ui.vtime)) : L('Book visit', 'विज़िट बुक करें')}</button></div>` : ''}</div></section>`;
}

export const errors = {
booking0:['Checking your last booking…','पिछली बुकिंग जाँच रहे हैं…'],
booking1:['Please choose a time.', 'कृपया समय चुनें।'],
booking2:['Please enter your name and a 10-digit mobile number.', 'कृपया नाम और 10 अंकों का मोबाइल नंबर लिखें।'],
  VISIT: ['This visit booking was not found. You can book a new visit.', 'यह विज़िट बुकिंग नहीं मिली। आप नई विज़िट बुक कर सकते हैं।'],
  NOVISIT: ['Visit booking is turned off right now. Please call or chat with the shop.', 'विज़िट बुकिंग अभी बंद है। दुकान पर कॉल या चैट करें।'],
  SLOTFULL: ['Sorry, that time just got full. Please pick another time.', 'माफ़ करें, यह समय अभी भर गया। दूसरा समय चुनें।'],
  SLOT: ['Please pick a day and time from the list.', 'कृपया सूची से दिन और समय चुनें।'],
  VISITMAX: ['This mobile number already has 2 upcoming visits. Cancel one to book another.', 'इस मोबाइल नंबर पर पहले से 2 विज़िट बुक हैं। नई बुक करने के लिए एक रद्द करें।'],
};

const style = document.createElement('style');
style.textContent = ".daychips{display:flex;gap:var(--s2);overflow-x:auto;padding-bottom:var(--s1);scrollbar-width:thin}\n.daychips button{flex:none;flex-direction:column;gap:2px;min-width:76px;min-height:62px;border-radius:var(--r2);border-color:var(--line2);color:var(--ink);background:var(--card)}\n.daychips button b{font-size:15px}.daychips button small{font-size:13px;color:var(--mut);font-weight:400}\n.slots{display:grid;grid-template-columns:repeat(auto-fill,minmax(104px,1fr));gap:var(--s2)}\n.slots button{border-color:var(--line2);color:var(--ink);background:var(--card);flex-direction:column;gap:0;border-radius:var(--r2)}\n.slots button small{font-size:12px;font-weight:400}\n.daychips button.on,.slots button.on{background:var(--rani);border-color:var(--rani);color:#fff}.daychips button.on small{color:#fff;opacity:.85}\n.daychips button:not(.on):not(:disabled):hover,.slots button:not(.on):not(:disabled):hover{border-color:var(--rani2)}\n.vrow{display:flex;gap:var(--s3);align-items:center;flex-wrap:wrap;padding:var(--s3) 0;border-bottom:1px solid var(--line)}.vrow:last-child{border:0;padding-bottom:0}\n.vrow.cancelled .vbody,.vrow.noshow .vbody{opacity:.65}\n.vtime{width:84px;flex:none;line-height:1.15}.vtime b{display:block;font-size:17px;color:var(--rani2)}.vtime small{color:var(--mut);font-size:13px}\n.vbody{flex:1 1 180px;display:flex;flex-direction:column}.vbody small{color:var(--mut)}.vnote{font-style:italic}\n.vact{display:flex;gap:6px;flex-wrap:wrap;align-items:center;justify-content:flex-end}\n@media(max-width:600px){.vact{justify-content:flex-start;margin-left:96px}}\n";
document.head.append(style);
