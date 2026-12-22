export default function chat({ shopMark = () => '<span class="logo">S</span>',  box, CH, CHD, P, ui, L, esc, ic, CHAT_SAFE, closedNote: previousNote, hm, chatMsgs, hoursText, toBottom }) {
  const DAYF = [['Sunday', 'रविवार'], ['Monday', 'सोमवार'], ['Tuesday', 'मंगलवार'], ['Wednesday', 'बुधवार'], ['Thursday', 'गुरुवार'], ['Friday', 'शुक्रवार'], ['Saturday', 'शनिवार']];
  function shopState(h, now = Date.now()) {
    if (!h || !h.on) return null;
    const d = new Date(now + 330 * 60e3), day = d.getUTCDay(), min = d.getUTCHours() * 60 + d.getUTCMinutes();
    const m = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5)), o = m(h.open), c = m(h.close);
    if (h.days.includes(day) && min >= o && min < c) return { open: true };
    for (let i = 0; i < 8; i++) { const dd = (day + i) % 7; if (h.days.includes(dd) && (i > 0 || min < o)) return { open: false, when: i === 0 ? L('today', 'आज') : i === 1 ? L('tomorrow', 'कल') : L(...DAYF[dd]), at: hm(h.open) }; }
    return { open: false };
  }
  const closedNote = previousNote || (() => {
    const h = P && P.shop.hours, st = shopState(h);
    if (!st || st.open) return '';
    const next = st.when ? L(`We open ${st.when} at ${st.at}.`, `दुकान ${st.when} ${st.at} बजे खुलेगी।`) : '';
    return `<div class="cclosed" role="status"><b>${L('The shop is closed right now.', 'अभी दुकान बंद है।')}</b> ${esc(h.msg || L('You can still leave a message. The owner will reply after the shop opens.', 'आप संदेश छोड़ सकते हैं। दुकान खुलने के बाद संचालक जवाब देंगे।'))} ${next}</div>`;
  });
  const head = `<div class="chead">${shopMark(P.shop)}<div><b>${esc(P.shop.name)}</b><small>${L('Private chat with the shop owner', 'दुकान संचालक से निजी चैट')}</small></div><button data-act="chatClose" aria-label="${L('Close', 'बंद करें')}">✕</button></div>`;
  if (!CH) {
    const me = ui.mine[0] || {};
    box.innerHTML = `<div id="chatbox" role="dialog" aria-label="${L('Chat', 'चैट')}">${head}${closedNote()}<div class="cbody">
    <p style="margin-top:0">${L('Ask us anything: documents needed, fees, timings or your request. The owner will reply here.', 'कुछ भी पूछें: ज़रूरी दस्तावेज़, शुल्क, समय या आपका आवेदन। संचालक यहीं जवाब देंगे।')}</p>
    <label for="chn">${L('Your name', 'आपका नाम')}</label><input id="chn" autocomplete="name" maxlength="60" value="${esc(me.name || '')}">
    <label for="chm">${L('Mobile number (optional)', 'मोबाइल नंबर (वैकल्पिक)')}</label><input id="chm" inputmode="tel" maxlength="16" autocomplete="tel" value="${esc(me.mobile || '')}">
    <div class="hp" aria-hidden="true"><label for="chw">Website</label><input id="chw" tabindex="-1" autocomplete="off"></div>
    <label for="chq">${L('Your message', 'आपका संदेश')}</label><textarea id="chq" maxlength="400" rows="3"></textarea>
    <p class="small muted" style="margin:8px 0">${esc(L(...CHAT_SAFE))}</p>
    <button class="pri big" data-act="chatStart" style="width:100%">${ic('send')}${L('Start chat', 'चैट शुरू करें')}</button></div></div>`;
    return;
  }
  const h = P.shop.hours;
  box.innerHTML = `<div id="chatbox" role="dialog" aria-label="${L('Chat', 'चैट')}">${head}${closedNote()}<div class="cbody" id="cmsgs-wrap"><div class="cmsgs" id="cmsgs">${chatMsgs()}</div></div>
  <div class="cin"><textarea id="ctext" maxlength="400" rows="1" placeholder="${L('Type a message', 'संदेश लिखें')}" aria-label="${L('Message', 'संदेश')}"></textarea><button class="pri" data-act="chatSend" aria-label="${L('Send', 'भेजें')}">${ic('send')}</button></div>
  <div class="cfoot"><span>${h && h.on ? esc(L('Shop hours: ', 'दुकान का समय: ') + hoursText(h)) : L('The owner replies here, usually during shop hours.', 'संचालक यहीं जवाब देंगे, आमतौर पर दुकान के समय में।')}</span><button data-act="chatForget">${L('End chat on this device', 'इस डिवाइस पर चैट बंद करें')}</button></div></div>`;
  toBottom('#cmsgs-wrap');
}

export const errors = {
  CHATDETAILS: ['Please write your name. The mobile number is optional, but must be 10 digits.', 'कृपया अपना नाम लिखें। मोबाइल नंबर ज़रूरी नहीं, पर हो तो 10 अंकों का हो।'],
  SLOW: ['You are sending messages too fast. Please wait a minute.', 'आप बहुत जल्दी संदेश भेज रहे हैं। एक मिनट रुकें।'],
};

const style = document.createElement('style');
style.textContent = ".chead{background:var(--rani);color:#fff;padding:12px 14px;display:flex;gap:10px;align-items:center}\n.chead b{display:block;line-height:1.2}.chead small{opacity:.85;font-size:13px;line-height:1.3;display:block}\n.chead button{border-color:rgba(255,255,255,.5);color:#fff;min-height:36px;padding:0 10px;margin-left:auto;flex:none}\n.cbody{flex:1;overflow:auto;padding:12px 14px}\n.cmsgs{display:flex;flex-direction:column;gap:8px}\n.bub{align-self:flex-start;max-width:82%;background:var(--soft);border-radius:14px 14px 14px 4px;padding:8px 12px}\n.bub.me{align-self:flex-end;background:var(--rani);color:#fff;border-radius:14px 14px 4px 14px}\n.bub span{display:block;white-space:pre-wrap;overflow-wrap:anywhere}\n.bub small{display:block;font-size:12px;opacity:.7;margin-top:2px}\n.cin{display:flex;gap:8px;padding:10px;border-top:1px solid var(--line);align-items:flex-end}\n.cclosed{background:color-mix(in srgb,var(--gold) 28%,transparent);padding:10px 14px;font-size:15px;line-height:1.4}\n.cin textarea{min-height:44px;height:44px;max-height:120px;resize:none;padding:10px 12px}\n.cin button{flex:none}\n.cfoot{padding:0 14px 10px;font-size:13px;color:var(--mut);display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap;align-items:center}\n.cfoot button{min-height:30px;padding:0 8px;font-size:13px;border-color:transparent;color:var(--mut)}\n";
document.head.append(style);
