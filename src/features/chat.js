export default function chat({ box, CH, CHD, P, ui, L, esc, ic, CHAT_SAFE, closedNote, chatMsgs, hoursText, toBottom }) {
  const head = `<div class="chead"><span class="logo" style="width:36px;height:36px;font-size:18px">${esc((P.shop.name.trim()[0]) || 'S')}</span><div><b>${esc(P.shop.name)}</b><small>${L('Private chat with the shop owner', 'दुकान संचालक से निजी चैट')}</small></div><button data-act="chatClose" aria-label="${L('Close', 'बंद करें')}">✕</button></div>`;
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
