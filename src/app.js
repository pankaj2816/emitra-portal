{
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const DEMO = !!window.MOCK;
const API = window.API_URL || '';
const ROOT = window.ROOT || '';   // the owner app page (/owner/) sits one folder down and finds the shared files with ../   // sugamseva.com: talks to the Apps Script customer link as a plain web API (works whatever Google accounts the visitor is signed in to)
// Website owner login (sugamseva.com/#owner): Google sign-in client ID and the shop Gmail, set by build.py from apps-script/Code.gs (CLIENT)
const BRAND = { gcid: (window.BRAND && window.BRAND.gcid) || '', gacct: (window.BRAND && window.BRAND.gacct) || '' };
// The demo (demo.html) and the real site share this browser storage on sugamseva.com, so demo data uses its own keys.
// The page's own logo markup carries the right path for the website, the owner page and the Google link.
const brandLogo = $('#top .brandlogo').outerHTML;
const brandDir = $('#top .brandlogo img').getAttribute('src').replace(/[^/]*$/, '');
// The logo spells "Sugam Seva". If the shop is renamed in Settings, show the typed name instead.
const ownName = s => /^sugam\s*seva$/i.test(s.name.trim());
const shopMark = s => ownName(s) ? `<span class="logo mark"><img src="${brandDir}mark.webp" alt=""></span>` : `<span class="logo">${esc(s.name.trim()[0] || 'S')}</span>`;
const KP = DEMO ? 'demo-' : '';
const UKEY = KP + 'mcc-emitra-ui2';
// One-time clean-up: before 18 Dec 2026 the demo saved its sample request, chats and visits under the real-site keys.
if (!DEMO) try { if (!localStorage.getItem('ss-clean1')) { const u = JSON.parse(localStorage.getItem(UKEY) || '{}'); localStorage.setItem(UKEY, JSON.stringify({ lang: u.lang, lc: u.lc, mine: [] })); ['mcc-chat', 'mcc-visits', 'mcc-odraft'].forEach(k => localStorage.removeItem(k)); localStorage.setItem('ss-clean1', '1'); } } catch (e) {}
const ui = { lang: 'en', role: 'customer', view: 'home', q: '', svc: null, pin: '', filter: 'open', mine: [], oq: '' };
// Match the static hero even on Hindi and Indian English browsers.
let langChosen = false;
try {
  const u = JSON.parse(localStorage.getItem(UKEY) || '{}');
  if (u.lc && ['en','hi'].includes(u.lang)) { ui.lang = u.lang; langChosen = true; }
  if (Array.isArray(u.mine)) ui.mine = u.mine;
} catch (e) {}
const saveUi = () => { try { localStorage.setItem(UKEY, JSON.stringify({ lang: ui.lang, lc: langChosen ? 1 : undefined, mine: ui.mine.slice(0, 10) })); } catch (e) {} };
const L = (en, hi) => ui.lang === 'hi' && hi ? hi : en;
const nm = o => o ? (ui.lang === 'hi' && o.hi ? o.hi : o.en) : '';
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const fmt = ts => new Date(ts).toLocaleString(ui.lang === 'hi' ? 'hi-IN' : 'en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
const istToday = () => new Date(Date.now() + 330 * 60e3).toISOString().slice(0, 10);
const fdate = (d, long) => new Date(d + 'T00:00:00Z').toLocaleDateString(ui.lang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: long ? 'long' : 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const daysLeft = d => Math.round((Date.parse(d + 'T00:00:00Z') - Date.parse(istToday() + 'T00:00:00Z')) / 864e5);
const rupee = n => '₹' + Number(n || 0).toLocaleString('en-IN');
let tt; const toast = m => { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(tt); tt = setTimeout(() => t.classList.remove('on'), 3500); };

/* ---------- server calls ---------- */
const validFee = value => {
  const raw = String(value).trim();
  return /^(?:\d+|\d{1,3}(?:,\d{3})+|\d{1,2}(?:,\d{2})+,\d{3})(?:\.\d{1,2})?$/.test(raw) &&
    Number(raw.replace(/,/g, '')) < 1e13;
};
const ERR = {
  CONSENT_SIGN: ['I have checked all details above. They are correct and I allow the shop to submit this form for me.', 'मैंने ऊपर की सारी जानकारी जाँच ली है। वह सही है और मैं दुकान को मेरा फॉर्म जमा करने की अनुमति देता/देती हूँ।'],
  CONSENT_UP: ['I agree to use of my documents only for this application. Unfinished requests stay until the shop deletes them. Documents are scheduled for removal 30 days after completion.', 'मैं अपने दस्तावेज़ केवल इस आवेदन के लिए देने को सहमत हूँ। अधूरे आवेदन दुकान के हटाने तक रहेंगे। काम पूरा होने के 30 दिन बाद दस्तावेज़ हटाने की व्यवस्था है।'],
  FORMAT: ['Choose the file type shown for this document.', 'इस दस्तावेज़ के लिए बताया गया फ़ाइल प्रकार चुनें।'],
// @owner-begin
  PREVIEW: ['Attach a screenshot or PDF, or fill in at least one form detail before sending.', 'भेजने से पहले स्क्रीनशॉट या PDF लगाएँ या फॉर्म की कम से कम एक जानकारी भरें।'],
  CHANGED: ['The saved details changed. Reopen and review them.', 'जानकारी बदल गई है। दोबारा खोलकर जाँचें।'],
  SVCCHANGED: ['This service changed. Your draft is still here. Reopen it from Services to see the latest version.', 'सेवा बदल गई है। आपका ड्राफ़्ट यहाँ है। नई जानकारी के लिए सेवाएँ से दोबारा खोलें।'],
  CATEGORY: ['Choose a unique category name or select an existing category.', 'अलग श्रेणी नाम लिखें या मौजूदा श्रेणी चुनें।'],
// @owner-end
  FEE: ['Enter a non-negative amount with at most two decimal places.', 'शून्य या उससे अधिक राशि लिखें, दशमलव के बाद अधिकतम दो अंक।'],
  PRIVATE: ['Private storage is unavailable. Please contact the shop.', 'निजी स्टोरेज उपलब्ध नहीं है। कृपया दुकान से संपर्क करें।'],
  SCHEMA: ['Requirements or fees changed. Review the service again before sending.', 'दस्तावेज़ या शुल्क बदले हैं। भेजने से पहले फिर जाँचें।'],
  CLEANUP: ['Deletion incomplete. Open the request to retry cleanup.', 'हटाना अधूरा है। आवेदन खोलकर फिर प्रयास करें।'],
  INTERRUPTED: ['Upload interrupted. Your files are still selected. Check your connection and try again.', 'अपलोड रुक गया। आपकी फ़ाइलें चुनी हुई हैं। इंटरनेट जाँचकर फिर कोशिश करें।'],
  NET: ['Connection interrupted. Check your internet connection.', 'कनेक्शन टूट गया। इंटरनेट जाँचें।'],
  TIMEOUT: ['The server took too long. Check the status before repeating a change.', 'सर्वर से जवाब नहीं मिला। दोबारा भेजने से पहले स्थिति जाँचें।'],
  UNCERTAIN: ['No receipt received. Retry with the same details and files in this tab.', 'रसीद नहीं मिली। इसी टैब में वही जानकारी और दस्तावेज़ फिर से भेजें।'],
  PIN: ['Wrong PIN', 'गलत PIN'], SESSION: ['Logged out for safety after 15 minutes without use. Please log in again.', 'सुरक्षा के लिए 15 मिनट तक इस्तेमाल न होने पर लॉग आउट हो गया। फिर से लॉगिन करें।'], NOTOWNER: API ? ['Please sign in with the shop\'s Google account again.', 'कृपया दुकान के Google खाते से फिर से साइन इन करें।'] : ['Owner tools work only from the owner link, signed in to the shop Google account.', 'संचालक टूल केवल संचालक लिंक से, दुकान के Google खाते में लॉगिन होकर चलते हैं।'], LOCKED: ['Too many wrong PINs. Try again in 15 minutes.', 'बहुत बार गलत PIN। 15 मिनट बाद कोशिश करें।'],
  NOTFOUND: ['No request found. Check the request ID, mobile number and 6-digit code.', 'आवेदन नहीं मिला। आवेदन संख्या, मोबाइल नंबर और 6 अंकों का कोड जाँचें।'],
  DETAILS: ['Please fill your name and a 10-digit mobile number.', 'कृपया नाम और 10 अंकों का मोबाइल नंबर भरें।'],
  CONSENT: ['Please tick the consent box.', 'कृपया सहमति बॉक्स पर टिक करें।'], DOCS: ['Please upload all required documents.', 'कृपया सभी ज़रूरी दस्तावेज़ अपलोड करें।'],
  BIG: ['File too large. Each file can be up to 5 MB.', 'फ़ाइल बहुत बड़ी है। हर फ़ाइल 5 MB तक हो सकती है।'], STATE: ['This request has changed. Refreshing.', 'आवेदन बदल गया है। फिर से लोड हो रहा है।'],
  FULL: ['Demo storage is full in this browser. Use Owner > Settings > Reset demo.', 'इस ब्राउज़र में डेमो स्टोरेज भर गया।'],
  GWRONG: ['This is not the shop\'s Google account. Please sign in with the shop\'s Google account.', 'यह दुकान का Google खाता नहीं है। कृपया दुकान के Google खाते से साइन इन करें।'],
  CODE: ['Wrong setup code. Ask your website developer for the code.', 'सेटअप कोड गलत है। वेबसाइट बनाने वाले से कोड लें।'],
  PINFMT: ['PIN must be 8 to 32 characters (letters, numbers or symbols, no spaces).', 'PIN 8 से 32 अक्षरों का होना चाहिए (अक्षर, अंक या चिह्न, बिना स्पेस)।'], CURPIN: ['Current PIN is wrong. PIN not changed.', 'मौजूदा PIN गलत है। PIN नहीं बदला।'],
  TRIES: ['Too many wrong tries for this request. Please wait an hour or contact the shop.', 'इस आवेदन के लिए बहुत बार गलत जानकारी डाली गई। एक घंटे बाद कोशिश करें या दुकान से संपर्क करें।'],
  FILE: ['Only photos (JPG, PNG) or PDF files can be uploaded.', 'केवल फोटो (JPG, PNG) या PDF फ़ाइल ही अपलोड हो सकती है।'],
  SIGN: ['Please sign, type your name and tick the box.', 'कृपया साइन करें, नाम लिखें और बॉक्स पर टिक करें।'],
  UTR: ['Enter the 12-digit UTR number.', '12 अंकों का UTR नंबर लिखें।'], MSG: ['Please write a message first.', 'पहले संदेश लिखें।'],
  PAY: ['Confirm the payment first.', 'पहले भुगतान की पुष्टि करें।'], SERVICE: ['This service is not available right now. Please contact the shop.', 'यह सेवा अभी उपलब्ध नहीं है। दुकान से संपर्क करें।'],
  UTRUSED: ['This UTR number was already used for the advance. Enter the UTR of the new payment.', 'यह UTR नंबर अग्रिम भुगतान में लग चुका है। नए भुगतान का UTR लिखें।'],
  ADVANCE: ['Confirm the advance first, or remove it for this customer.', 'पहले अग्रिम की पुष्टि करें, या इस ग्राहक के लिए अग्रिम हटाएँ।'],
  ADVFEE: ['The advance cannot be more than the total. Change the total and save the draft first.', 'अग्रिम कुल राशि से ज़्यादा नहीं हो सकता। पहले कुल राशि बदलकर ड्राफ़्ट सेव करें।'],
  ADVPCT: ['The advance must be between 0 and 100 percent.', 'अग्रिम 0 से 100 प्रतिशत के बीच होना चाहिए।'],
  PRINT: ['Check the pages, copies and print type of each file.', 'हर फ़ाइल के पेज, कॉपी और प्रिंट का प्रकार जाँचें।'],
  RATES: ['Write at least one print price.', 'कम से कम एक प्रिंट की कीमत लिखें।'],
  CHAT: ['This chat was ended or removed. You can start a new chat.', 'यह चैट बंद हो गई या हटा दी गई। आप नई चैट शुरू कर सकते हैं।'],
  CHATDETAILS: ['Please write your name. The mobile number is optional, but must be 10 digits.', 'कृपया अपना नाम लिखें। मोबाइल नंबर ज़रूरी नहीं, पर हो तो 10 अंकों का हो।'],
  SLOW: ['You are sending messages too fast. Please wait a minute.', 'आप बहुत जल्दी संदेश भेज रहे हैं। एक मिनट रुकें।'],
  BUSY: ['The service is busy right now. Please try again later, or call the shop.', 'सेवा अभी व्यस्त है। थोड़ी देर बाद कोशिश करें या दुकान पर कॉल करें।'],
  HOURS: ['Check the shop hours: closing time must be after opening time, and tick at least one day.', 'दुकान का समय जाँचें: बंद होने का समय खुलने के बाद का हो, और कम से कम एक दिन चुनें।'],
  MAIL: ['The test email could not be sent. In Apps Script, run testEmail once and allow the email permission.', 'जाँच ईमेल नहीं गया। Apps Script में testEmail एक बार चलाएँ और ईमेल की अनुमति दें।'],
  VISIT: ['This visit booking was not found. You can book a new visit.', 'यह विज़िट बुकिंग नहीं मिली। आप नई विज़िट बुक कर सकते हैं।'],
  NOVISIT: ['Visit booking is turned off right now. Please call or chat with the shop.', 'विज़िट बुकिंग अभी बंद है। दुकान पर कॉल या चैट करें।'],
  SLOTFULL: ['Sorry, that time just got full. Please pick another time.', 'माफ़ करें, यह समय अभी भर गया। दूसरा समय चुनें।'],
  SLOT: ['Please pick a day and time from the list.', 'कृपया सूची से दिन और समय चुनें।'],
  VISITMAX: ['This mobile number already has 2 upcoming visits. Cancel one to book another.', 'इस मोबाइल नंबर पर पहले से 2 विज़िट बुक हैं। नई बुक करने के लिए एक रद्द करें।'],
  DATEMAX: ['You can keep up to 30 last dates. Remove old ones first.', 'आप 30 तक आखिरी तारीखें रख सकते हैं। पहले पुरानी हटाएँ।'],
  DATE: ['Please choose a valid date.', 'कृपया सही तारीख चुनें।'],
  LINK: ['The review link must start with https://', 'रिव्यू लिंक https:// से शुरू होना चाहिए।'],
  NAME: ['Please enter a name.', 'कृपया नाम लिखें।'], ACTION: ['This action is not allowed.', 'यह काम नहीं हो सकता।'], SETUP: ['The site is not set up yet. Run setup() in Apps Script.', 'साइट अभी सेटअप नहीं हुई है।']
};
let busy = 0;
let DEV = '';
let GID = '';   // website owner login step 1: Google sign-in ID token, sent with owner calls only
// @owner-begin
// installed owner app: key of this remembered phone (opens straight in for 30 days from last use)
const PHKEY = (DEMO ? 'demo-' : '') + 'ss-dev';
try { DEV = API ? localStorage.getItem(PHKEY) || '' : ''; } catch (e) {}
// kept in browser storage and, as a backup, in the phone-alerts cache (some phones clear one but not the other)
// Absolute paths work from both / and /owner/. Remove legacy entries on logout.
let deviceWrite = Promise.resolve();
const setDev = k => {
  DEV = k || '';
  try { if (DEV) localStorage.setItem(PHKEY, DEV); else localStorage.removeItem(PHKEY); } catch (e) {}
  if (API && 'caches' in window) deviceWrite = deviceWrite.then(async () => {
    const cache = await caches.open('ss-push');
    if (k) await cache.put('/dev', new Response(k));
    else await cache.delete('/dev');
    await cache.delete('/owner/dev');
  }).catch(() => {});
};
const devBackup = async () => {
  if (!API || !('caches' in window)) return;
  if (DEV) { setDev(DEV); return; }
  try {
    await deviceWrite;
    const cache = await caches.open('ss-push');
    const r = await cache.match('/dev') || await cache.match('/owner/dev');
    const k = r ? (await r.text()).trim() : '';
    if (/^[0-9a-f]{64}$/.test(k)) setDev(k);
  } catch (e) {}
};
// installed app: remember the phone after a full login. force = the owner pressed "Remember this phone" in Settings.
const rememberPhone = force => { if (!API || !ui.pin || (DEV && !force) || (!force && !isStandalone())) return Promise.resolve();
  const token = ui.pin;
  return call('ownerDevice', token, 'add').then(k => { if (ui.pin !== token) return; if (k) { setDev(k); if (force) toast(L('This phone is remembered. The owner app will open without signing in.', 'यह फ़ोन याद रखा गया। संचालक ऐप बिना साइन इन खुलेगा।')); } else toast(L('Could not remember this phone. Please try again.', 'यह फ़ोन याद नहीं रखा जा सका। फिर से कोशिश करें।')); if (ui.view === 'settings') renderKeep(); })
    .catch(e => { toast(L('Could not remember this phone', 'यह फ़ोन याद नहीं रखा जा सका') + ' (' + String(e && e.message || e).slice(0, 20) + ')'); }); };
// @owner-end
// Anonymous homepage samples only. Deliver exceptional waits and a fraction
// of normal visits independently, so a return visit is not required.
function pageTiming() {
  if (!API || window.OWNER_PAGE || location.hash || navigator.doNotTrack === '1' ||
      navigator.globalPrivacyControl || !window.performance) return null;
  const firstLang = ui.lang;
  const language = paint => {
    let lang = firstLang;
    for (const [at,next] of window.paintLanguages || []) if (at <= paint) lang = next;
    return Number(lang === 'hi');
  };
  const events = [];
  let worker, unavailable = false, cached = false, savedPaint = false;
  // Preserve slow or failed calls even when diagnostics cannot be downloaded.
  function rescue([name,ms,ok]) {
    const call = name === 'finish';
    if (!call && name !== 'hide') return;
    try {
      const prefix = 'ss-pending-speed-';
      if (Object.keys(localStorage).filter(k=>k.startsWith(prefix)).length >= 12) return;
      const key = prefix + Math.floor(Math.random()*Number.MAX_SAFE_INTEGER);
      if (localStorage.getItem(key)) return;
      const data = {ttfb:Math.min(60000,Math.round(performance.getEntriesByType('navigation')[0]?.responseStart || 0))};
      const paint = performance.getEntriesByName?.('first-contentful-paint')[0]?.startTime;
      if (!savedPaint && paint != null) {
        data.navigationCount = 1;
        data.paintBins = Array(24).fill(0);
        data.paintBins[language(paint)*12+Number(cached)*6+[150,300,1000,3000,6000].filter(n=>paint>=n).length] = 1;
      }
      if (call) Object.assign(data,{catalogueCount:1,catalogue:ms,catalogueMax:ms,
        catalogueFailures:Number(!ok),groups:[0,0,Number(ms>=2000),ms>=2000?ms:0,Number(!ok),ok?0:ms],slow:[2000,4000,6000].map(n=>Number(ms>=n))});
      if (call || data.paintBins) localStorage.setItem(key,JSON.stringify(data));
      if (data.paintBins) savedPaint = true;
    } catch (e) {}
  }
  const notify = (...args) => {
    if (worker) worker[args[0]](...args.slice(1));
    else if (unavailable || events.length >= 32) rescue(args);
    else events.push(args);
  };
  function fallback() {
    if (worker) return;
    unavailable = true;
    events.splice(0).forEach(rescue);
  }
  const init = retry => {
    if (unavailable) return;
    featureTask('timing',{language,API}).then(w => {
      if (!w || unavailable) return fallback();
      worker = w;
      events.splice(0).forEach(args => notify(...args));
    }).catch(()=> retry ? fallback() : setTimeout(()=>init(true),800));
  };
  if (typeof requestAnimationFrame === 'function') afterPaint(()=>{
    if (window.requestIdleCallback) window.requestIdleCallback(()=>init(false),{timeout:700});
    else setTimeout(()=>init(false),0);
  });
  else setTimeout(()=>init(false),0);
  window.addEventListener('pagehide',()=>{ if (!worker) fallback(); notify('hide'); },{once:true});
  setTimeout(()=>notify('checkpoint'),5000);
  setTimeout(fallback,10000);
  return {
    cacheHit() { cached = true; notify('cacheHit'); },
    begin() { notify('begin'); },
    finish(start,ok,serverMs) {
      notify('finish',Math.min(60000,Math.max(0,Math.round(performance.now()-start))),ok,serverMs);
    }
  };
}
// Defer optional work only. Background tabs can still make real requests.
function afterPaint(work) {
  if (document.hidden || typeof requestAnimationFrame !== 'function') return setTimeout(work, 150);
  requestAnimationFrame(() => requestAnimationFrame(work));
}
let warmedRedirect = false;
function warmRedirect() {
  if (warmedRedirect || location.hash || window.OWNER_PAGE || document.hidden ||
      document.documentElement.classList.contains('lite-fonts')) return;
  warmedRedirect = true;
  afterPaint(() => {
    if (document.hidden) return;
    // The POST already opens script.google.com. Only warm the subsequent redirect.
    const link = document.createElement('link');
    link.rel = 'preconnect'; link.crossOrigin = 'anonymous';
    link.href = 'https://script.googleusercontent.com';
    document.head.append(link);
  });
}
let timing;
try { timing = pageTiming(); } catch (e) {}
let quiet = false;   // background checks do not show the loading bar
const call = (fn, ...a) => new Promise((res, rej) => {
  const show = !quiet; if (show) { busy++; $('#busy').classList.add('on'); }
  // Local DevTools timings only. No customer fields, URLs or IDs.
  const measure = /^(getRequest|createRequest|stageDrive|uploadPart|visitBook|visitSlots|visitHistory|visitReceipt|ownerBoot|ownerPoll|ownerFiles?|getFile)$/.test(fn) &&
    globalThis.performance?.measure && globalThis.navigator?.doNotTrack !== '1' && !globalThis.navigator?.globalPrivacyControl;
  const start = measure && performance.now();
  const done = success => {
    if (measure) try {
      const label = 'portal:' + fn + (success ? ':ok' : ':failed');
      if (performance.getEntriesByName(label).length >= 50) performance.clearMeasures(label);
      performance.measure(label, { start });
    } catch (e) {}
    if (show && --busy <= 0) { busy = 0; $('#busy').classList.remove('on'); } };
  const ok = v => { done(true); res(v); }, bad = e => { done(false); rej(e); };
  try {
  if (API) {
    const controller = new AbortController();
    const monitor = fn === 'getPublic' && typeof timing !== 'undefined' && timing;
    let success = false, serverMs;
    const started = monitor && performance.now();
    if (fn === 'getPublic' && typeof warmRedirect === 'function') warmRedirect();
    const snapshot = fn === 'getPublic' && globalThis.PUB0 ? globalThis.PUB_VERSION : undefined;
    if (monitor) monitor.begin();
    const body = JSON.stringify({ fn, a, snapshot, measure: monitor ? true : undefined, g: GID && /^owner/.test(fn) ? GID : undefined, d: DEV && /^owner/.test(fn) ? DEV : undefined });
    // Allow 90 seconds for processing plus transfer at 100 kbit/s, bounded at 45 minutes.
    // Every acknowledged part starts its own deadline, so a stalled part cannot hang forever.
    const upload = body.length > 100000 || fn === 'createRequest' || fn === 'uploadPart' || fn === 'stageDrive';
    const ms = upload ? Math.min(2700000, 90000 + Math.ceil(body.length / (fn === 'uploadPart' ? 6250 : 12500)) * 1000)
      : /^(ownerFiles?|getFile)$/.test(fn) ? 600000 : 35000;
    const timeout = setTimeout(() => controller.abort(), ms);
    fetch(API, { signal: controller.signal, method: 'POST', body, credentials: 'omit', redirect: 'follow' })
    .then(r => { if (!r.ok) throw new Error('NET'); return r.json(); })
    .then(j => {
      if (j?.e) return bad(new Error(j.e));
      serverMs = j?.serverMs;
      const result = snapshot && j?.v?.unchanged === snapshot ? window.PUB0 : j?.v;
      success = !monitor || validCatalogue(result);
      ok(result);
    })
    .catch(e => bad(new Error(fn === 'createRequest' ? 'UNCERTAIN' : controller.signal.aborted ? 'TIMEOUT' : 'NET')))
    .finally(() => { clearTimeout(timeout); if (monitor) monitor.finish(started, success, serverMs); });
  }
  else if (window.google && google.script && google.script.run) google.script.run.withSuccessHandler(ok).withFailureHandler(bad)[fn](...a);
  else setTimeout(() => { try { ok(JSON.parse(JSON.stringify(window.MOCK[fn](...a) ?? null))); } catch (e) { bad(e); } }, 150);
  } catch (e) { bad(e); }
});
const qcall = (fn, ...a) => { quiet = true; try { return call(fn, ...a); } finally { quiet = false; } };
// the Google script has not been updated yet (older version without this function)
const isOld = e => /\bACTION\b|is not a function|Script function not found/i.test(String(e && e.message || e));
const fail = e => { const m = String(e && e.message || e); const k = Object.keys(ERR).find(k => new RegExp('\\b' + k + '\\b').test(m)); toast(k ? L(...ERR[k]) : L('Something went wrong. Please try again.', 'कुछ गड़बड़ हुई। फिर से कोशिश करें।')); return k; };

/* ---------- data in the page ---------- */
let P = null;    // public: shop, services, updates
let R = null;    // customer's open request
let RM = '';     // its mobile
let RK = '';     // its 6-digit access code
let O = null;    // owner: list + cfg
let OR = null;   // owner's open request
let draftId = 0;
let pinnedService = null;
const serviceSchema = s => JSON.stringify([s.en, s.fee, (s.print ? [] : s.docs).map(d => [d.en, d.hi || '', !!d.opt, ...(d.kind ? [d.kind] : [])]), ...(s.print ? [[s.print.bw, s.print.colour, s.print.photo]] : [])]);
const reading = new Map();
let trackingEpoch = 0;
function clearDraft() {
  earlyUpload = null;
  draftId++;
  payProof = null;
  pending = {};
  pendFor = '';
  pinnedService = null;
  reading.clear();
}
function filesBusy() {
  if (!reading.size) return false;
  toast(L('Wait for the selected files to finish loading.', 'चुनी हुई फ़ाइलें लोड होने तक प्रतीक्षा करें।'));
  return true;
}
// A print order grows its own list of files. Its schema covers only the prices.
const forDraft = (s, docs) => s && {...s, docs:s.print ? docs : s.docs};
function pinService(id) {
  if (pendFor !== id || !pinnedService) {
    clearDraft();
    pinnedService = forDraft(P.services.find(s => s.id === id), []);
    pendFor = id;
  }
}
let pending = {}, pendFor = '', skipPop = false;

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
const svcById = id => (P ? P.services : []).concat(O ? O.cfg.services : []).find(s => s.id === id);
const isSig = d => d.kind ? d.kind === 'signature' : /signature/i.test(d.en);
// document labels are stored in English; show the Hindi name of that document when the page is in Hindi
const trDoc = l => { if (!l || ui.lang !== 'hi') return l; const list = (typeof R !== 'undefined' && R && (R.svcDocs || (svcById(R.svc) || {}).docs)) || []; const x = list.find(y => y.en === l); return (x && x.hi) || l; };

/* ---------- files ---------- */
// Static pages import non-visual helpers only when used. Embedded pages
// receive the same functions directly from the build.
async function featureTask(name, input) {
  if (!views[name]) {
    try { views[name] = (await import(ROOT + featurePaths[name])).default; }
    catch (e) { featurePaths[name] += '&retry=1'; throw Error('NET'); }
  }
  return views[name](input);
}
const readFile = (file, fine) => featureTask('files', { file, fine });
function showFile(f, title, url) {
  if (!f || !f.data) return toast(L('This file was deleted.', 'यह फ़ाइल हटा दी गई है।'));
  const link = url ? `<p><a href="${esc(url)}" target="_blank" rel="noopener">${L('Open in Google Drive', 'Google Drive में खोलें')}</a></p>` : '';
  if (/^data:image\//.test(f.data)) return openModal(title || f.name, `<img src="${esc(f.data)}" alt="">${link}`);
  try { const b = atob(f.data.split(',')[1]), u8 = new Uint8Array(b.length); for (let k = 0; k < b.length; k++) u8[k] = b.charCodeAt(k); const bu = URL.createObjectURL(new Blob([u8], { type: f.type })); openModal(title || f.name, `<p>${esc(f.name)}</p><a class="btn pri" href="${bu}" target="_blank" rel="noopener">${L('Open file', 'फ़ाइल खोलें')}</a>${link}`); } catch (e) { toast(L('Could not open file', 'फ़ाइल नहीं खुली')); }
}
// @owner-begin
/* ---------- downloads (owner) ---------- */
// Only cache documents for the current request and owner session.
let FC = {}, pendingFiles = new Map(), queue = [], running = 0;
const clearDocs = () => {
  FC = {}; pendingFiles = new Map();
  for (const job of queue.splice(0)) job.reject(new Error('STALE'));
};
// Bound both speculative and explicit file loads. A tap takes priority over queued work.
function drainDocs() {
  while (running < 2 && queue.length) {
    const job = queue.shift();
    running++;
    job.run().then(job.resolve, job.reject).finally(() => {
      running--;
      if (pendingFiles.get(job.id) === job) pendingFiles.delete(job.id);
      drainDocs();
    });
  }
}
const getDoc = async (r, fid, early = false) => {
  if (!ui.pin || !OR || OR.id !== r.id) throw new Error('STALE');
  if (FC[fid]) return FC[fid];
  const existing = pendingFiles.get(fid);
  if (existing) return existing.promise;
  const cache = FC, token = ui.pin;
  const job = { id: fid, run: async () => {
    const f = await (early ? qcall : call)('ownerFile', token, r.id, fid);
    if (cache !== FC || ui.pin !== token) throw new Error('STALE');
    if (f && f.data) cache[fid] = f;
    return f;
  } };
  job.promise = new Promise((resolve, reject) => Object.assign(job, { resolve, reject }));
  pendingFiles.set(fid, job);
  if (early) queue.push(job); else queue.unshift(job);
  drainDocs();
  return job.promise;
};
function preloadDocs(r) {
  const net = navigator.connection;
  if (!r || r.purged || document.hidden || navigator.onLine === false ||
      (net && (net.saveData || /2g|3g/.test(net.effectiveType) || (net.downlink && net.downlink < 2)))) return;
  const limit = net && (net.effectiveType === '4g' || net.type === 'wifi') ? 2 : 1;
  r.docs.filter(d => d.id && (!d.bytes || d.bytes <= 2000000)).slice(0, limit)
    .forEach(d => getDoc(r, d.id, true).catch(() => {}));
}
const safeName = v => String(v || '').replace(/[\\/:*?"<>|\u0000-\u001f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'file';
const dlName = (r, d) => { const ext = (String(d.name).match(/\.([a-z0-9]{1,5})$/i) || [, (d.type || '').split('/')[1] || 'bin'])[1].replace('jpeg', 'jpg'); return safeName(r.id + ' ' + r.name + ' - ' + (d.label || d.name)) + '.' + ext.toLowerCase(); };
const dataBytes = u => { const b = atob(String(u).split(',')[1] || ''), a = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
const dataBlob = u => new Blob([dataBytes(u)], { type: (String(u).match(/^data:([^;,]+)/) || [, 'application/octet-stream'])[1] });
const saveBlob = (blob, name) => { const u = URL.createObjectURL(blob), a = document.createElement('a'); a.href = u; a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60e3); };
// Small .zip maker (files stored as they are: photos and PDFs are already compressed)
const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = a => { let c = 0xFFFFFFFF; for (let i = 0; i < a.length; i++) c = CRC[(c ^ a[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; };
function zipBlob(files) {
  const enc = new TextEncoder(), parts = [], cen = []; let off = 0;
  const d = new Date(), dt = ((d.getFullYear() - 1980) << 9 | (d.getMonth() + 1) << 5 | d.getDate()) & 0xFFFF, tm = (d.getHours() << 11 | d.getMinutes() << 5 | (d.getSeconds() >> 1)) & 0xFFFF;
  const used = new Set();
  files.forEach(f => {
    let nm = f.name, k = 2; while (used.has(nm)) nm = f.name.replace(/(\.[^./]*)?$/, m => ' (' + k++ + ')' + m); used.add(nm);
    const name = enc.encode(nm), crc = crc32(f.data), sz = f.data.length;
    const h = new DataView(new ArrayBuffer(30)); [[0, 0x04034b50, 4], [4, 20, 2], [6, 0x0800, 2], [8, 0, 2], [10, tm, 2], [12, dt, 2], [14, crc, 4], [18, sz, 4], [22, sz, 4], [26, name.length, 2], [28, 0, 2]].forEach(([o, v, n]) => n === 4 ? h.setUint32(o, v, true) : h.setUint16(o, v, true));
    const c = new DataView(new ArrayBuffer(46)); [[0, 0x02014b50, 4], [4, 20, 2], [6, 20, 2], [8, 0x0800, 2], [10, 0, 2], [12, tm, 2], [14, dt, 2], [16, crc, 4], [20, sz, 4], [24, sz, 4], [28, name.length, 2], [30, 0, 2], [32, 0, 2], [34, 0, 2], [36, 0, 2], [38, 0, 4], [42, off, 4]].forEach(([o, v, n]) => n === 4 ? c.setUint32(o, v, true) : c.setUint16(o, v, true));
    parts.push(h, name, f.data); cen.push(c, name); off += 30 + name.length + sz;
  });
  const cl = cen.reduce((n, x) => n + (x.byteLength || x.length), 0), e = new DataView(new ArrayBuffer(22));
  [[0, 0x06054b50, 4], [4, 0, 2], [6, 0, 2], [8, files.length, 2], [10, files.length, 2], [12, cl, 4], [16, off, 4], [20, 0, 2]].forEach(([o, v, n]) => n === 4 ? e.setUint32(o, v, true) : e.setUint16(o, v, true));
  return new Blob([...parts, ...cen, e], { type: 'application/zip' });
}
// @owner-end


/* ---------- icons and labels ---------- */
const IC = {
  pin: '<path d="M12 21s-6.5-6.1-6.5-11a6.5 6.5 0 0 1 13 0c0 4.9-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4"/>',
  id: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="9" cy="11" r="2.5"/><path d="M5.5 16.5c.8-1.8 2-2.5 3.5-2.5s2.7.7 3.5 2.5M14 10h4M14 13h3"/>',
  card: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M3 9h18M7 15h4"/>',
  cap: '<path d="M2 9l10-5 10 5-10 5z"/><path d="M6 11v5c2 2 10 2 12 0v-5M22 9v6"/>',
  users: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="17" cy="9" r="2.5"/><path d="M16 14c2.8 0 5 2.2 5 5"/>',
  cert: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4M9 11h7M9 15h5"/>',
  bolt: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>',
  home: '<path d="M3 11l9-7 9 7"/><path d="M5 10v10h14V10"/>',
  grid: '<rect x="4" y="4" width="7" height="7" rx="1.5"/><rect x="13" y="4" width="7" height="7" rx="1.5"/><rect x="4" y="13" width="7" height="7" rx="1.5"/><rect x="13" y="13" width="7" height="7" rx="1.5"/>',
  track: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .9-1 1.6V14M12 17.5v.5"/>',
  upload: '<path d="M12 16V4M7 9l5-5 5 5M4 20h16"/>',
  download: '<path d="M12 4v11"/><path d="M7 10l5 5 5-5"/><path d="M5 20h14"/>',
  cam: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  pen: '<path d="M4 20l4-1 11-11-3-3L5 16z"/>',
  wa: '<path d="M4 20l1.3-4A8 8 0 1 1 8 18.7z"/><path d="M9 9c0 3 3 6 6 6l1-1.5-2-1-1 1c-1-.5-2-1.5-2.5-2.5l1-1-1-2z"/>',
  phone: '<path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2z"/>',
  inbox: '<path d="M3 13l3-8h12l3 8v6H3z"/><path d="M3 13h5l1 2h6l1-2h5"/>',
  list: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2v3M12 19v3M4.2 4.2l2.1 2.1M17.7 17.7l2.1 2.1M2 12h3M19 12h3M4.2 19.8l2.1-2.1M17.7 6.3l2.1-2.1"/>',
  mega: '<path d="M3 10v4h4l8 5V5L7 10z"/><path d="M18 9a4 4 0 0 1 0 6"/>',
  out: '<path d="M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10"/>',
  lock: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  file: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5"/>',
  chat: '<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  send: '<path d="M4 12l16-8-6 16-2.5-6.5z"/><path d="M11.5 13.5L20 4"/>',
  cal: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  star: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>',
  app: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  flag: '<path d="M5 21V4M5 4h11l-2 4 2 4H5"/>'
};
const ic = (n, cls = '') => `<svg class="ic ${cls}" viewBox="0 0 24 24" aria-hidden="true">${IC[n] || IC.file}</svg>`;
const CATS = [['all', 'All', 'सभी'], ['id', 'ID & Aadhaar', 'पहचान व आधार'], ['cert', 'Certificates', 'प्रमाण पत्र'], ['edu', 'Education & jobs', 'पढ़ाई व नौकरी'], ['bill', 'Bills', 'बिल'], ['other', 'Other', 'अन्य']];
const SVC_IC = { aadhaar: 'id', pan: 'card', janaadhaar: 'users', college: 'cap', scholarship: 'cap', exam: 'cap', caste: 'cert', income: 'cert', domicile: 'cert', bill: 'bolt' };
const SVC_CAT = { aadhaar: 'id', pan: 'id', janaadhaar: 'id', college: 'edu', scholarship: 'edu', exam: 'edu', caste: 'cert', income: 'cert', domicile: 'cert', bill: 'bill' };
const categories = cfg => {
  const list=new Map(CATS.map(row=>[row[0],row]));
  for (const c of cfg.categories||[]) if (c.removed) list.delete(c.id); else list.set(c.id,[c.id,c.en,c.hi]);
  return [...list.values()];
};
const catOf = s => s.cat || SVC_CAT[s.id] || 'other';
const icOf = s => SVC_IC[s.id] || ({ id: 'id', cert: 'cert', edu: 'cap', bill: 'bolt' })[catOf(s)] || 'file';
/* ---------- header and bottom bar ---------- */
const footerLogo = $('#footlogo');
if (footerLogo?.dataset.src) {
  const load = () => { footerLogo.src = footerLogo.dataset.src; };
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      if (entries.some(e => e.isIntersecting)) { observer.disconnect(); load(); }
    });
    observer.observe(footerLogo);
  } else load();
}
let headerState = '', navState = '';
function top() {
  const s = (P && P.shop) || { name: 'Sugam Seva', sub: 'eMitra Kendra' };
  const cust = ui.role === 'customer';
  const vOn = !!(P && P.shop.visits && P.shop.visits.on);
  const links = cust ? [['home', 'home', 'Home', 'होम'], ['toSvc', 'grid', 'Services', 'सेवाएँ'], ['toTrack', 'track', 'Track', 'आवेदन देखें'], ...(vOn ? [['visit', 'cal', 'Book a visit', 'विज़िट बुक करें']] : []), ['help', 'help', 'Help', 'मदद']] : [];
  const signature = JSON.stringify([s.name,s.sub,cust,vOn,ui.lang]);
  if (signature !== headerState) {
    headerState = signature;
    const logo = ownName(s) && $('#top .brandlogo');
    if (logo) {
      logo.closest('.brand').dataset.act = 'home';
      for (const child of [...$('#top').children]) if (!child.contains(logo)) child.remove();
      const small = logo.parentNode.querySelector('small') || document.createElement('small');
      small.textContent = s.sub || '';
      small.hidden = !s.sub;
      if (!small.parentNode) logo.after(small);
    }
    const brand = logo ? '' : `<div class="brand" data-act="home">${ownName(s) ? brandLogo + (s.sub ? `<small>${esc(s.sub)}</small>` : '') : shopMark(s) + `<div><b>${esc(s.name)}</b><small>${esc(s.sub)}</small></div>`}</div>`;
    if (!logo) $('#top').innerHTML = brand;
    $('#top').insertAdjacentHTML('beforeend', `  <nav class="links">${links.map(([a, i, e, h]) => `<button data-act="${a}">${L(e, h)}</button>`).join('')}</nav>
  <div class="tabs"><button data-act="lang" aria-label="Language">${ui.lang === 'hi' ? 'English' : 'हिंदी'}</button>${API && cust ? '' : `<button class="quiet" data-act="role" data-arg="${cust ? 'owner' : 'customer'}">${cust ? ic('lock') + L('Owner', 'संचालक') : L('Customer view', 'ग्राहक पेज')}</button>`}</div>`);
  }
  $('#footlogo').hidden = !ownName(s);
  $('#foot').textContent = [s.name, s.sub, s.addr, s.phone].filter(Boolean).join(' · ');
  if (API && !window.OWNER_PAGE && !location.hash) afterPaint(() => { if (P?.shop === s) shopLd(s); });
  else shopLd(s);
  $('#footnote').textContent = DEMO ? L('Demo: data stays in this browser only.', 'डेमो: डेटा केवल इसी ब्राउज़र में रहता है।') : L('Documents are kept privately and deleted 30 days after completion.', 'दस्तावेज़ निजी रखे जाते हैं और काम पूरा होने के 30 दिन बाद हटा दिए जाते हैं।');
  document.documentElement.lang = ui.lang === 'hi' ? 'hi' : 'en';
  const db = $('#demobar'); if (DEMO) { db.hidden = false; db.textContent = L('Preview only: documents uploaded here are NOT sent to the shop. For real work, please visit the shop.', 'केवल प्रीव्यू: यहाँ अपलोड किए दस्तावेज़ दुकान तक नहीं पहुँचते। असली काम के लिए कृपया दुकान पर आएँ।'); }
  // bottom bar for phones
  const owner = ui.role === 'owner' && ui.pin && O;
  const items = cust ? [['home', 'home', 'Home', 'होम', ui.view === 'home'], ['toSvc', 'grid', 'Services', 'सेवाएँ', ui.view === 'service'], ['toTrack', 'track', 'Track', 'आवेदन', ui.view === 'track'], ...(vOn ? [['visit', 'cal', 'Visit', 'विज़िट', ui.view === 'visit']] : []), ['help', 'help', 'Help', 'मदद', ui.view === 'help']]
    : owner ? [['ov:reqs', 'inbox', 'Requests', 'आवेदन', ['reqs', 'oreq'].includes(ui.view)], ['ov:chats', 'chat', 'Chats', 'चैट', ui.view === 'chats'], ['ov:visits', 'cal', 'Visits', 'विज़िट', ui.view === 'visits'], ['ov:services', 'list', 'Services', 'सेवाएँ', ['services', 'osvc'].includes(ui.view)], ['ov:updates', 'mega', 'Updates', 'सूचनाएँ', ui.view === 'updates'], ['ov:settings', 'gear', 'Settings', 'सेटिंग्स', ui.view === 'settings']] : [];
  const unreadChats = owner ? (O.chats || []).filter(c => c.unread).length : 0;
  const todayVisits = owner ? (O.visits || []).filter(v => v.status === 'booked' && v.date === istToday()).length : 0;
  const bottom = items.map(([a, i, e, h, on]) => { const [act, arg] = a.split(':'); const n = arg === 'chats' ? unreadChats : arg === 'visits' ? todayVisits : 0; return `<button class="${on ? 'on' : ''}" data-act="${act}" data-arg="${arg || ''}">${ic(i)}<span>${L(e, h)}</span>${n ? `<span class="badge">${n}</span>` : ''}</button>`; }).join('');
  if (navState !== bottom) { $('#bnav').innerHTML = bottom; navState = bottom; }
// @owner-begin
  $('#oside').innerHTML = owner ? items.map(([a, i, e, h, on]) => { const [act, arg] = a.split(':'); const n = arg === 'reqs' ? O.list.filter(r => GROUPS.open.includes(grp(r))).length : arg === 'chats' ? unreadChats : arg === 'visits' ? todayVisits : 0; return `<button class="${on ? 'on' : ''}" data-act="${act}" data-arg="${arg}">${ic(i)}<span>${L(e, h)}</span>${n ? `<span class="badge">${n}</span>` : ''}</button>`; }).join('') + `<span class="sp2"></span><button data-act="logout">${ic('out')}<span>${L('Log out', 'लॉग आउट')}</span></button>` : '';
// @owner-end
}

/* ---------- customer views ---------- */
const heroArt = `<svg viewBox="0 0 400 300" aria-hidden="true"><ellipse cx="200" cy="282" rx="170" ry="12" fill="#000" opacity=".18"/>
<g transform="rotate(-6 160 150)"><rect x="60" y="30" width="190" height="240" rx="12" fill="#fff"/><path d="M60 42a12 12 0 0 1 12-12h166a12 12 0 0 1 12 12v18H60z" fill="#ffb02e"/><g fill="#ead7dd"><rect x="80" y="80" width="120" height="10" rx="5"/><rect x="80" y="104" width="150" height="10" rx="5"/><rect x="80" y="128" width="100" height="10" rx="5"/><rect x="80" y="152" width="140" height="10" rx="5"/><rect x="80" y="176" width="90" height="10" rx="5"/></g>
<path d="M84 228c14-22 24-4 34-12s12-18 22-6 14 10 26-2" fill="none" stroke="#2a1660" stroke-width="3.5" stroke-linecap="round"/><circle cx="214" cy="222" r="22" fill="none" stroke="#7a1636" stroke-width="3"/><path d="M204 222l7 7 13-14" fill="none" stroke="#7a1636" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/></g>
<g transform="translate(232 96)"><rect width="120" height="190" rx="18" fill="#2b0a17"/><rect x="8" y="14" width="104" height="160" rx="10" fill="#fff"/><g fill="#7a1636"><rect x="24" y="36" width="20" height="20"/><rect x="76" y="36" width="20" height="20"/><rect x="24" y="88" width="20" height="20"/><rect x="52" y="62" width="10" height="10"/><rect x="66" y="76" width="10" height="10"/><rect x="80" y="92" width="14" height="14"/><rect x="52" y="40" width="10" height="10"/><rect x="38" y="66" width="10" height="10"/></g><rect x="24" y="128" width="72" height="26" rx="8" fill="#ffb02e"/><text x="60" y="146" text-anchor="middle" font-family="Mukta,sans-serif" font-weight="800" font-size="14" fill="#2a1300">UPI</text></g></svg>`;
const HOW = [['grid', 'Choose a service', 'सेवा चुनें', 'Aadhaar, PAN, certificates, forms and more.', 'आधार, पैन, प्रमाण पत्र, फॉर्म और बहुत कुछ।'], ['cam', 'Upload documents', 'दस्तावेज़ भेजें', 'Take a photo with your phone. No visit needed.', 'फ़ोन से फोटो लें। दुकान आने की ज़रूरत नहीं।'], ['pen', 'Check and sign', 'जाँचें और साइन करें', 'See your filled form and sign with your finger.', 'भरा फॉर्म देखें और उंगली से साइन करें।'], ['check', 'Pay and relax', 'भुगतान करें', 'Pay by UPI. We submit and keep you updated.', 'UPI से भुगतान करें। बाकी हम करेंगे।']];

function lastDates() {
  const list = (P.dates || []).filter(d => daysLeft(d.date) >= 0);
  if (!list.length) return '';
  return `<section class="band datesband"><div class="wrap"><div class="bandhead"><h2>${ic('flag')}${L('Last dates', 'आखिरी तारीखें')}</h2><p class="muted">${L('Apply before the last date. We can fill these forms for you.', 'आखिरी तारीख से पहले आवेदन करें। ये फॉर्म हम आपके लिए भर सकते हैं।')}</p></div>
  <div class="dgrid">${list.map(d => { const n = daysLeft(d.date), sv = d.svc && P.services.find(x => x.id === d.svc);
    const left = n === 0 ? L('Last day today', 'आज आखिरी दिन') : n === 1 ? L('1 day left', '1 दिन बाकी') : L(n + ' days left', n + ' दिन बाकी');
    return `<div class="dcard ${n <= 3 ? 'soon' : ''}"><div class="dleft"><b>${n}</b><small>${n === 1 ? L('day', 'दिन') : L('days', 'दिन')}</small></div><div class="dbody"><b>${esc(nm(d))}</b><small>${esc(fdate(d.date))} · ${esc(left)}</small>${sv ? `<button class="sm pri" data-act="svc" data-arg="${esc(sv.id)}">${L('Apply now', 'अभी आवेदन करें')}</button>` : ''}</div></div>`; }).join('')}</div></div></section>`;
}
function appCard() {
  if (!showApp()) return '';
  return `<div class="appcard">${ic('app')}<div><b>${L('Use this website like an app', 'इस वेबसाइट को ऐप की तरह इस्तेमाल करें')}</b><small>${isIOS() ? L('In Safari, tap Share, then "Add to Home Screen".', 'Safari में शेयर बटन दबाएँ, फिर "Add to Home Screen" चुनें।') : L('Add it to your phone home screen and open it in one tap.', 'इसे फ़ोन की होम स्क्रीन पर जोड़ें और एक टैप में खोलें।')}</small></div><div class="row">${isIOS() ? `<button class="sm" data-act="install">${L('How?', 'कैसे?')}</button>` : `<button class="sm pri" data-act="install">${L('Add to phone', 'फ़ोन में जोड़ें')}</button>`}<button class="sm quiet" data-act="appNo" aria-label="${L('Hide', 'छिपाएँ')}">✕</button></div></div>`;
}
function saveChoice(id) {
  return `<label class="chk" style="margin-top:8px"><input type="checkbox" autocomplete="off" id="${id}"><span class="small">${L('Save tracking details and code (personal devices only)', 'आवेदन की जानकारी और कोड सेव करें (केवल निजी डिवाइस पर)')}</span></label>`;
}
function documentCounts(s) {
  const required = s.docs.filter(d => !d.opt).length;
  return `${required} ${L('required', 'ज़रूरी')} · ${s.docs.length-required} ${L('optional', 'वैकल्पिक')}`;
}
function savedRequests() {
  return ui.mine.length ? `<section class="band" style="padding-top:0"><div class="wrap"><h2>${L('Your requests', 'आपके आवेदन')}</h2><div class="grid">${ui.mine.map(m => `<div class="mine"><button class="svc" data-act="open" data-arg="${esc(m.id)}|${esc(m.mobile)}|${esc(m.key || '')}"><span class="sico">${ic('track')}</span><span class="sbody"><b>${esc(m.id)}</b><small>${esc(nm(m.svcName))} · ${esc(m.name)}</small></span><span class="go">›</span></button><button class="sm quiet forget" data-act="forget" data-arg="${esc(m.id)}" aria-label="${L('Remove from this device', 'इस डिवाइस से हटाएँ')}">✕</button></div>`).join('')}</div><p class="small muted" style="margin:10px 0 0">${L('Remove saved requests after using a shared device.', 'साझा डिवाइस पर काम के बाद सेव आवेदन हटा दें।')} <button class="sm quiet" data-act="forget" data-arg="">${L('Remove all', 'सब हटाएँ')}</button></p></div></section>` : '';
}
function bulletins() {
  const ups = P.updates.slice(0,3);
  return `${ups.length ? `<div class="news"><div class="wrap">${ic('mega')}${ups.map(u => `<span>${esc(u.date)}: ${esc(nm(u))}</span>`).join('')}</div></div>` : ''}
  ${lastDates()}`;
}
function vHome() {
  return `<section class="hero band"><div class="wrap"><div>
  <h1>${L('Government forms, without the queue', 'सरकारी फॉर्म, बिना लाइन के')}</h1>
  <p>${L('Send your documents from your phone. We fill the form, you check and sign it, and we submit it for you.', 'फ़ोन से दस्तावेज़ भेजें। हम फॉर्म भरेंगे, आप जाँचकर साइन करें, और हम उसे जमा कर देंगे।')}</p>
  <button class="hsearch" data-act="findSvc" aria-label="${L('Search a service', 'सेवा खोजें')}">${ic('search')}<span>${L('Search a service, e.g. PAN or Aadhaar', 'सेवा खोजें, जैसे पैन या आधार')}</span></button>
  <div class="row heroBtns"><button class="gold big" data-act="toSvc">${ic('grid')}${L('Choose a service', 'सेवा चुनें')}</button><button class="ghostw big" data-act="toTrack">${ic('track')}${L('Track my request', 'मेरा आवेदन देखें')}</button></div>
  </div>${heroArt}</div></section>
  <div id="bulletins">${bulletins()}</div>
  <section class="band svcband" id="services"><div class="wrap"><h2>${L('Services', 'सेवाएँ')}</h2>
  <div class="search">${ic('search')}<input id="q" type="search" enterkeyhint="search" autocomplete="off" placeholder="${L('Search, e.g. PAN or Aadhaar', 'खोजें, जैसे पैन या आधार')}" value="${esc(ui.q)}" aria-label="${L('Search', 'खोजें')}"></div>
  <div class="chips" id="chips">${chips()}</div><div class="grid" id="sgrid">${svcCards()}</div></div></section>
  <section class="band"><div class="wrap"><h2>${L('How it works', 'कैसे काम करता है')}</h2><ol class="how4">${HOW.map(([i, e, h, de, dh], k) => `<li>${ic(i)}<b>${k + 1}. ${L(e, h)}</b><span class="muted">${L(de, dh)}</span></li>`).join('')}</ol></div></section>
  <div id="savedRequests">${savedRequests()}</div>
  ${appCard() ? `<div class="wrap" style="margin-top:8px">${appCard()}</div>` : ''}
  <section class="band trackband" id="track"><div class="wrap"><div class="trackcard"><h2>${L('Track your request', 'अपना आवेदन देखें')}</h2><p class="muted">${L('Enter the request ID, your mobile number and the 6-digit code we gave you.', 'आवेदन संख्या, अपना मोबाइल नंबर और हमारा दिया 6 अंकों का कोड डालें।')}</p>
  <div class="row4 tl"><div><label for="tid">${L('Request ID', 'आवेदन संख्या')}</label><input id="tid" placeholder="${L('e.g. MC-1001', 'जैसे MC-1001')}" autocomplete="off"></div><div><label for="tmob">${L('Mobile number', 'मोबाइल नंबर')}</label><input id="tmob" inputmode="tel" maxlength="16" autocomplete="tel"></div><div><label for="tkey">${L('6-digit code', '6 अंकों का कोड')}</label><input id="tkey" inputmode="numeric" maxlength="9" autocomplete="off"></div><button class="pri big" data-act="track">${L('Find', 'खोजें')}</button></div>
  ${saveChoice('tsave')}${DEMO ? `<p class="small muted" style="margin:8px 0 0">${L('Demo: open the sample request under "Your requests" above.', 'डेमो: ऊपर "आपके आवेदन" में नमूना आवेदन खोलें।')}</p>` : ''}</div></div></section>`;
}
const chips = () => {
  if (catalogueLoading || catalogueFailed) return '';
  if (ui.cat && ui.cat !== 'all' && !P.services.some(s=>catOf(s)===ui.cat)) ui.cat = 'all';
  return categories(P).filter(([c]) => c === 'all' || P.services.some(s => catOf(s) === c)).map(([c, e, h]) => `<button class="${(ui.cat || 'all') === c ? 'on' : ''}" data-act="cat" data-arg="${esc(c)}">${esc(L(e, h))}</button>`).join('');
};
/* search: English, Hindi, common spellings and partial words */
const ALIAS = { aadhaar: 'aadhar adhar adhaar aadharcard uid uidai biometric mobile link address update aadhar update आधार अधार', pan: 'pan pancard pan card income tax nsdl utiitsl पैन पेन', janaadhaar: 'jan aadhar janaadhar jan adhar bhamashah family card ration जन आधार जनआधार भामाशाह', caste: 'jati caste cast certificate obc sc st jaati जाति प्रमाण', income: 'aay income certificate aay praman आय प्रमाण', domicile: 'mool niwas mulniwas domicile residence niwas praman मूल निवास', scholarship: 'chhatravriti scholarship scholar छात्रवृत्ति स्कॉलरशिप', exam: 'exam pariksha bharti recruitment job form naukri rpsc rsmssb sso परीक्षा भर्ती नौकरी', college: 'college admission pravesh university form कॉलेज प्रवेश एडमिशन', bill: 'bijli bijali electricity light water jal bill payment बिजली पानी बिल' };
const fold = t => String(t || '').toLowerCase().normalize('NFC').replace(/़/g, '').replace(/[ँं]/g, 'n')
  .replace(/[^a-z0-9ऀ-ॿ]+/g, ' ').replace(/([a-z])\1+/g, '$1').replace(/ee/g, 'i').replace(/oo/g, 'u').replace(/w/g, 'v').replace(/ph/g, 'f').replace(/sh/g, 's').replace(/(\S)h/g, '$1').trim();
const hayOf = s => ({ title: ' ' + fold(s.en + ' ' + s.hi), name: ' ' + fold(s.en + ' ' + s.hi + ' ' + (ALIAS[s.id] || '')), all: fold([s.en, s.hi, ALIAS[s.id] || '', ...(categories(P).find(c => c[0] === catOf(s)) || []).slice(1), ...s.docs.map(d => d.en + ' ' + d.hi)].join(' ')) });
function findSvcs(q) {
  const words = fold(q).split(' ').filter(Boolean);
  if (!words.length) return P.services;
  const hits = P.services.map(s => { const h = hayOf(s); let sc = 0;
    for (const w of words) { if (h.title.includes(' ' + w)) sc += 4; else if (h.name.includes(' ' + w)) sc += 3; else if (h.name.includes(w)) sc += 2; else if (h.all.includes(w)) sc += 1; else if (w.length > 3 && h.all.includes(w.slice(0, -1))) sc += 1; else return null; }
    return { s, sc }; }).filter(Boolean).sort((a, b) => b.sc - a.sc);
  const strong = hits.filter(x => x.sc >= 2 * words.length);
  return (strong.length ? strong : hits).map(x => x.s);
}
function svcCards() {
  if (catalogueLoading) return `<p role="status">${L('Checking services and fees…', 'सेवाएँ और शुल्क जाँच रहे हैं…')}</p>`;
  if (catalogueFailed) return `<div role="alert" class="nomatch"><p>${L('Could not verify services and fees. Check your connection.', 'सेवाओं और शुल्क की पुष्टि नहीं हुई। इंटरनेट जाँचें।')}</p><button data-act="retryCatalogue">${L('Try again','फिर कोशिश करें')}</button></div>`;
  const q = ui.q.trim(), cat = ui.cat || 'all';
  const list = findSvcs(q).filter(s => q || cat === 'all' || catOf(s) === cat);
  if (!list.length) {
    const ph = ((P.shop && P.shop.phone) || '').replace(/\D/g, '').slice(-10);
    const msg = `${L('Hello, I need help with', 'नमस्ते, मुझे इसमें मदद चाहिए')}: ${q}`;
    return `<div class="nomatch">${ic('search')}<b>${L('No service found for', 'इसके लिए कोई सेवा नहीं मिली')} “${esc(q)}”</b>
    <p class="muted">${L('We may still be able to do it. Ask us on WhatsApp, or try a shorter word like “PAN” or “आधार”.', 'हो सकता है हम यह काम कर दें। WhatsApp पर पूछें, या छोटा शब्द आज़माएँ जैसे “PAN” या “आधार”।')}</p>
    <div class="row">${ph ? `<a class="btn pri" href="https://wa.me/91${esc(ph)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener">${ic('wa')}${L('Ask on WhatsApp', 'WhatsApp पर पूछें')}</a>` : `<button class="pri" data-act="help">${ic('help')}${L('Get help', 'मदद लें')}</button>`}<button data-act="clearQ">${L('Show all services', 'सभी सेवाएँ देखें')}</button></div></div>`;
  }
  return (q ? `<p class="small muted qcount">${list.length} ${L(list.length === 1 ? 'service found' : 'services found', 'सेवाएँ मिलीं')}</p>` : '') + list.map(s => `<button class="svc" data-act="svc" data-arg="${esc(s.id)}"><span class="sico">${ic(icOf(s))}</span><span class="sbody"><b>${esc(nm(s))}</b><small>${L("Documents", "दस्तावेज़")} · ${s.print ? L('up to 20 files', '20 फ़ाइलों तक') : documentCounts(s)} · <span class="fee">${rupee(s.fee)}${s.print ? '+' : ''}</span></small></span><span class="go">›</span></button>`).join('');
}
function vService() {
  return featureView('form', {service:true, pinnedService, pending, selectedDoc, isSig, icOf, ic, L, esc,
    nm, rupee, P, ui, toast, vHome, saveChoice, CONSENT_UP:ERR.CONSENT_UP, early:API, payCard, payProof});
}
const pad = canvas => views.tracking({canvas});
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
function vTrack() {
  if (!R) return vHome();
  return `<div id="trackingPanel">${trackingBody()}</div>`;
}
function trackingBody() {
  return featureView("tracking", { R, RK, P, svcById, L, esc, selectedDoc, isSig, formTable, CONSENT_SIGN:ERR.CONSENT_SIGN,
    ic, payCard, rupee, chip, nm, timeline, fmt, voidNote, trDoc, ui });
}
function updateTracking() {

  const panel = $('#trackingPanel');
  if (!panel || ui.view !== 'track' || !R) return;
  panel.innerHTML = trackingBody();
  const canvas = $('#sig');
  sigPad = canvas ? pad(canvas) : null;
}
function vHelp() {
  const ph = (P.shop.phone || '').replace(/\D/g, '').slice(-10);
  return `<section class="band"><div class="wrap narrow"><div class="pagehead"><h1>${L('Help', 'मदद')}</h1><p class="muted">${L('Call, WhatsApp or read the common questions.', 'कॉल करें, WhatsApp करें या आम सवाल पढ़ें।')}</p></div>
  <div class="card"><h3>${esc(P.shop.name)}</h3><p class="muted">${esc([P.shop.sub, P.shop.addr].filter(Boolean).join(' · '))}</p>${P.shop.addr ? `<p><a class="btn" href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(P.shop.name + ', ' + P.shop.addr)}" target="_blank" rel="noopener">${ic('pin')}${L('Get directions', 'रास्ता देखें')}</a></p>` : ''}${ph ? `<p class="big" style="font-size:28px">${esc(P.shop.phone)}</p><div class="row"><a class="btn pri big" href="https://wa.me/91${esc(ph)}" target="_blank" rel="noopener">${ic('wa')}WhatsApp</a><a class="btn big" href="tel:+91${esc(ph)}">${ic('phone')}${L('Call', 'कॉल करें')}</a></div>` : `<p class="muted">${L('Please visit the shop for help.', 'मदद के लिए दुकान पर आएँ।')}</p>`}<p></p><button class="big" data-act="chatOpen">${ic('chat')}${L('Chat with us here', 'यहीं हमसे चैट करें')}</button></div>
  <div id="faqPanel">${featureView('faq', { L,esc,rows:P.content?.faq })}</div></div></section>`;
}
function updateFaq() {
  const panel = $('#faqPanel');
  if (panel) panel.innerHTML = featureView('faq', { L,esc,rows:P.content?.faq });
}

const formTable = f => { const keys = Object.keys(f || {}).filter(k => f[k]); return keys.length ? `<table class="kv"><tbody>${keys.map(k => `<tr><td>${esc(k)}</td><td><b>${esc(f[k])}</b></td></tr>`).join('')}</tbody></table>` : ''; };
// Shop details for Google search and Maps (name, address, phone, opening hours), kept up to date from the shop's Settings
let ldLast = '';
const shopLd = s => {
  if (!API || !s || !s.name) return;
  const DN = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'], h = s.hours || {}, ph = String(s.phone || '').replace(/\D/g, '').slice(-10);
  const o = { '@context': 'https://schema.org', '@type': 'LocalBusiness', name: s.name + (s.sub ? ' ' + s.sub : ''), url: location.origin + '/', image: location.origin + '/brand/share.png', logo: location.origin + '/icon-512.png',
    description: 'Aadhaar, PAN, Jan Aadhaar, certificates, scholarship and exam forms. Send documents from your phone, sign online and pay by UPI.' };
  if (s.addr) o.address = { '@type': 'PostalAddress', streetAddress: s.addr, addressCountry: 'IN' };
  if (ph.length === 10) o.telephone = '+91' + ph;
  if (Array.isArray(h.days) && h.days.length && /^\d\d:\d\d$/.test(h.open || '') && /^\d\d:\d\d$/.test(h.close || '')) o.openingHoursSpecification = [{ '@type': 'OpeningHoursSpecification', dayOfWeek: h.days.map(i => DN[i]).filter(Boolean), opens: h.open, closes: h.close }];
  const j = JSON.stringify(o); if (j === ldLast) return; ldLast = j;
  let el = document.getElementById('shopld'); if (!el) { el = document.createElement('script'); el.type = 'application/ld+json'; el.id = 'shopld'; document.head.appendChild(el); }
  el.textContent = j;
};
// The QR code maker is loaded only when a customer reaches the pay step (keeps the first page smaller)
// The build embeds these views for Apps Script and the demo. Static pages fetch them on demand.
const views = {};
const featurePaths = {};
// Start fetching small modules when the visitor signals intent. Leave rendering to featureView.
const warmed = new Set();
function warmFeature(name) {
  const network = navigator.connection;
  if (!featurePaths[name] || views[name] || warmed.has(name) || navigator.onLine === false ||
      network?.saveData || /2g|3g/.test(network?.effectiveType || '')) return;
  warmed.add(name);
  const link = document.createElement('link');
  link.rel = 'modulepreload';
  link.href = ROOT + featurePaths[name];
  link.fetchPriority = 'low';
  link.onerror = () => { warmed.delete(name); featurePaths[name] += '&retry=1'; };
  document.head.appendChild(link);
}
function anticipate(event) {
  const el = event.target;
  if (['tid','tmob','tkey'].includes(el.id)) warmFeature('tracking');
  if (['cn','cm'].includes(el.id) || el.closest('[data-doc]')) warmFeature('files');
  if (el.closest('[data-act="visit"]')) warmFeature('booking');
  if (el.closest('[data-act="track"]')) warmFeature('tracking');
  if (el.closest('[data-act="svc"],[data-act="toSvc"]')) warmFeature('form');
  if (el.closest('#sname,[data-act="sign"]')) warmFeature('payment');
}
for (const type of ['focusin','pointerdown']) document.addEventListener(type, anticipate);
const loadingViews = new Map(), failedViews = new Set();
function featureView(name, props) {
  if (views[name]) return views[name](props);
  const retry = failedViews.has(name);
  if (!retry && !loadingViews.has(name)) {
    const path = ROOT + featurePaths[name];
    const task = import(path).then(mod => { Object.assign(ERR,mod.errors); views[name] = mod.default; })
      .catch(() => failedViews.add(name)).finally(() => {
        loadingViews.delete(name);
        if (name === 'chat' && ui.chatOpen) paintChat();
        if (name === 'form') { if (ui.view === 'service') render(); } else if (name === 'tracking') updateTracking();
        if (name === 'payment') updatePayment();
        if (name === 'booking') updateBooking();
        if (name === 'faq') updateFaq();
      });
    loadingViews.set(name, task);
  }
  const html = retry ? `<button data-act="retryView" data-arg="${name}">${L('Could not load. Retry', 'लोड नहीं हुआ। फिर प्रयास करें')}</button>`
    : `<p role="status">${L('Loading…', 'लोड हो रहा है…')}</p>`;
  if (name === 'chat') {
    props.box.innerHTML = `<div id="chatbox" class="card">${html}<button data-act="chatClose">${L('Close','बंद करें')}</button></div>`;
    return;
  }
  return `<div class="wrap card">${html}</div>`;
}
let qrWait = false, qrFailed = false, paying;
const needQR = () => {
  if (window.qrcode || qrWait || qrFailed || !document.head) return; qrWait = true;
  const sc = document.createElement('script'); sc.src = ROOT + 'src/vendor/qrcode.min.js';
  sc.onload = sc.onerror = () => { qrWait = false; qrFailed = !window.qrcode; updatePayment('#paymentQR'); };
  document.head.appendChild(sc);
};
function updatePayment(selector) {
  const panel = $('#paymentPanel');
  if (!panel) return;
  if (!selector) { panel.innerHTML = payCard(paying); return; }
  const old = panel.querySelector(selector);
  if (!old) return;
  const template = document.createElement('template');
  template.innerHTML = payCard(paying);
  const next = template.content.querySelector(selector);
  if (next) old.replaceWith(next);
}
function payCard(r) {
  paying = r;
  if (r.paymentUpi) needQR();
  return featureView("payment", { r, P, L, esc, rupee, ic, qrWait, payProof });
}
const voidNote = r => r.voided && r.voided.length ? `<div class="card"><h3>${L('Cancelled approvals', 'रद्द स्वीकृतियाँ')}</h3>${r.voided.map(v => `<p class="small">${esc(v.code || '')} · ${esc(v.name || '')} · ${L('cancelled', 'रद्द')} ${esc(fmt(v.at))}: ${esc(v.why)}</p>`).join('')}</div>` : '';

// @owner-begin
/* ---------- owner views ---------- */
// Status regions sit outside the busy buttons so announcements are not deferred.
let access = null, accessError = null, opening = null;
const accessSteps = {
  account: ['Checking owner access…','संचालक खाते की जाँच हो रही है…'],
  pin: ['Checking PIN…','PIN की जाँच हो रही है…'],
  setup: ['Saving PIN…','PIN सेव हो रहा है…'],
  dashboard: ['Opening your dashboard…','आपका डैशबोर्ड खुल रहा है…']
};
function paintAccess() {
  const card = $('.logincard');
  if (!card) return;
  for (const el of card.querySelectorAll('button,input')) {
    el.disabled = !!access;
    el.setAttribute('aria-busy',String(!!access));
  }
  card.querySelector('.ownerFeedback [role=status]').textContent = access ? L(...accessSteps[access.step]) : '';
  card.querySelector('.ownerFeedback [role=alert]').textContent = accessError ? L(...accessError) : '';
}
function paintOpening(reveal = false) {
  for (const card of document.querySelectorAll('.rlist [data-act=oreq]')) {
    const selected = opening?.id === card.dataset.arg;
    const pending = selected && !opening.error;
    card.disabled = pending;
    card.setAttribute('aria-busy',String(pending));
    const feedback = card.nextElementSibling;
    if (selected) {
      feedback.id = 'openingFeedback';
      card.setAttribute('aria-describedby',feedback.id);
    } else {
      feedback.removeAttribute('id');
      card.removeAttribute('aria-describedby');
    }
    feedback.querySelector('[role=status]').textContent = pending ? L('Opening request…','आवेदन खुल रहा है…') : '';
    feedback.querySelector('[role=alert]').textContent = selected && opening.error ? L(...opening.error) : '';
    if (selected && reveal) feedback.querySelector('[role=status]').scrollIntoView({block:'nearest'});
  }
}
async function signInOwner(setup) {
  if (access || ui.role !== 'owner' || !$('.logincard')) return;
  const pin = val(setup ? 'np1' : 'pin');
  if (!pin || (setup && (!/^\S{8,32}$/.test(pin) || pin !== val('np2')))) {
    accessError = !pin ? ['Enter your PIN.', 'अपना PIN डालें।'] : !/^\S{8,32}$/.test(pin) ? ERR.PINFMT :
      ['The two PINs do not match.', 'दोनों PIN अलग हैं।'];
    paintAccess();
    $(setup ? '#np1' : '#pin')?.focus();
    return;
  }
  const job = access = {step:setup ? 'setup' : 'pin'};
  accessError = null;
  paintAccess();
  try {
    const token = setup ? await call('ownerSetPin',pin,val('scode')) : await call('ownerLogin',pin);
    if (access !== job) return;
    ui.pin = token;
    if (setup) ui.ost = {isOwner:true,hasPin:true};
    seen = Date.now();
    job.step = 'dashboard';
    paintAccess();
    await loadOwner();
    if (access !== job) return;
    if (ui.pin !== token || !O) throw Error('SESSION');
    access = null;
    go('reqs');
    rememberPhone();
    if (setup) toast(L('PIN saved','PIN सेव हो गया'));
  } catch (e) {
    if (access !== job) return;
    access = null;
    ui.pin = '';
    O = null;
    const code = String(e?.message || e).match(/\b(PIN|LOCKED|CODE|NET|TIMEOUT|SESSION|NOTOWNER|GWRONG|PINFMT)\b/)?.[1];
    accessError = job.step === 'dashboard'
      ? ['Could not open the dashboard. Sign in again.', 'डैशबोर्ड नहीं खुला। फिर से लॉगिन करें।']
      : ERR[code] || ['Could not sign in. Please try again.', 'लॉगिन नहीं हुआ। फिर कोशिश करें।'];
    if (setup && job.step === 'dashboard') render();
    else paintAccess();
    const field = $(setup ? '#np1' : '#pin');
    field?.focus();
    field?.select();
  }
}
function vLogin() {
  const st = ui.ost || { isOwner: true, hasPin: true };
  const box = inner => `<section class="band"><div class="wrap" style="max-width:440px"><div class="card logincard"><span class="sico lg">${ic('lock')}</span>${inner}<div class="ownerFeedback"><p role="status" aria-atomic="true"></p><p role="alert"></p></div></div></div></section>`;
  if (access?.step === 'account' || access?.resume) return box(`<h2>${L('Owner login','संचालक लॉगिन')}</h2>`);
  if (st.retry) return box(`<h2>${L('Owner login','संचालक लॉगिन')}</h2><button class="pri" data-act="role" data-arg="owner">${L('Try again','फिर कोशिश करें')}</button>`);
  if (!st.isOwner && API && BRAND.gcid) { setTimeout(gsi, 0); return box(`<h2>${L('Owner login', 'संचालक लॉगिन')}</h2><p class="muted small">${L('Step 1 of 2: sign in with the shop\'s Google account' + (BRAND.gacct ? ' (' + esc(BRAND.gacct) + ')' : '') + '. You can pick it even if other Google accounts are signed in. Step 2: your PIN.', 'चरण 1/2: दुकान के Google खाते से साइन इन करें' + (BRAND.gacct ? ' (' + esc(BRAND.gacct) + ')' : '') + '। दूसरे Google खाते लॉगिन हों तब भी आप इसे चुन सकते हैं। चरण 2: आपका PIN।')}</p><div id="gbtn" style="display:flex;justify-content:center;min-height:44px;margin:14px 0"></div><p class="muted small">${L('Only that one Google account can open owner tools, and only with the PIN.', 'केवल वही Google खाता, PIN के साथ, संचालक टूल खोल सकता है।')}</p>`); }
  if (!st.isOwner && API) return box(`<h2>${L('Owner login', 'संचालक लॉगिन')}</h2><p>${L('Owner login on this website is not switched on yet. Please use the private owner link, or ask your website developer.', 'इस वेबसाइट पर संचालक लॉगिन अभी चालू नहीं है। निजी संचालक लिंक इस्तेमाल करें या वेबसाइट बनाने वाले से पूछें।')}</p>`);
  if (!st.isOwner) return box(`<h2>${L('Owner login', 'संचालक लॉगिन')}</h2><p>${L('For safety, owner tools open only from the private owner link, while signed in to the shop\'s Google account. Nobody else can open them, even if they know the PIN.', 'सुरक्षा के लिए संचालक टूल केवल निजी संचालक लिंक से, दुकान के Google खाते में लॉगिन होकर खुलते हैं। PIN पता होने पर भी कोई और इन्हें नहीं खोल सकता।')}</p>`);
  if (!st.hasPin) return box(`<h2>${L('Set your owner PIN', 'अपना संचालक PIN बनाएँ')}</h2><p class="muted small">${L('First time only. 8 to 32 characters: letters, numbers or symbols. It is stored in coded (hashed) form and is never shown to anyone.', 'केवल पहली बार। 8 से 32 अक्षर: अक्षर, अंक या चिह्न। यह कोड (hash) के रूप में रखा जाता है और किसी को नहीं दिखता।')}</p>${st.needCode ? `<label for="scode">${L('Setup code (from your website developer)', 'सेटअप कोड (वेबसाइट बनाने वाले से)')}</label><input id="scode" autocomplete="off" autocapitalize="characters">` : ''}<label for="np1">${L('New PIN', 'नया PIN')}</label><input id="np1" type="password" autocomplete="new-password"><label for="np2">${L('Type it again', 'फिर से लिखें')}</label><input id="np2" type="password" autocomplete="new-password"><p></p><button class="pri big" data-act="setPin" style="width:100%">${L('Save PIN', 'PIN सेव करें')}</button>`);
  return box(`<h2>${L('Owner login', 'संचालक लॉगिन')}</h2><label for="pin">PIN</label><input id="pin" type="password" autocomplete="off" class="pinin">${DEMO ? `<p class="muted small" style="margin-top:6px">${L('Demo PIN is 123456.', 'डेमो PIN 123456 है।')}</p>` : ''}<p></p><button class="pri big" data-act="login" style="width:100%">${L('Open dashboard', 'डैशबोर्ड खोलें')}</button><p class="muted small" style="margin-top:12px">${L('You will be logged out after 15 minutes without use.', '15 मिनट इस्तेमाल न होने पर अपने आप लॉग आउट हो जाएगा।')}</p>`);
}
// "Sign in with Google" button (Google's account chooser): works whatever other Google accounts are signed in
let gsiLoad = null;
async function checkOwner(credential) {
  if (access || ui.role !== 'owner') return;
  const job = access = {step:'account'};
  if (credential) GID = credential;
  accessError = null;
  go('reqs');
  try {
    const status = await call('ownerStatus');
    if (access !== job) return;
    ui.ost = status;
    if (credential && !status.isOwner) {
      GID = '';
      accessError = ['Google sign-in failed. Please try again.', 'Google साइन इन नहीं हुआ। फिर कोशिश करें।'];
    }
    if (DEV && !status.isOwner && !GID) setDev('');
  } catch (e) {
    if (access !== job) return;
    if (credential || /GWRONG/.test(String(e))) GID = '';
    ui.ost = {retry:true};
    accessError = ['Could not verify owner access. Please try again.', 'संचालक खाते की पुष्टि नहीं हुई। फिर कोशिश करें।'];
  }
  access = null;
  render();
}
function gsi() {
  const el = $('#gbtn'); if (!el) return;
  const status = $('.logincard .ownerFeedback [role=status]');
  status.textContent = L('Loading Google sign-in…','Google साइन इन लोड हो रहा है…');
  gsiLoad = gsiLoad || new Promise((res, rej) => { const sc = document.createElement('script'); sc.src = 'https://accounts.google.com/gsi/client'; sc.async = true; sc.onload = res; sc.onerror = () => { gsiLoad = null; rej(new Error('NET')); }; document.head.appendChild(sc); });
  gsiLoad.then(() => {
    if (el !== $('#gbtn')) return;
    status.textContent = '';
    google.accounts.id.initialize({ client_id: BRAND.gcid, login_hint: BRAND.gacct || undefined, auto_select: false, cancel_on_tap_outside: true, ux_mode: 'popup', use_fedcm_for_button: true,
      callback: r => { if (r?.credential && $('#gbtn')) checkOwner(r.credential); } });
    const box = $('#gbtn'); if (box) { box.innerHTML = ''; google.accounts.id.renderButton(box, { theme: 'filled_blue', size: 'large', text: 'signin_with', shape: 'pill', locale: ui.lang === 'hi' ? 'hi' : 'en' }); }
  }).catch(() => {
    if (el !== $('#gbtn')) return;
    accessError = ['Could not load Google sign-in. Check your connection and reload.', 'Google साइन इन लोड नहीं हुआ। इंटरनेट जाँचें और पेज फिर खोलें।'];
    paintAccess();
  });
}
const onav = () => '';
// which bucket a request is in, from the owner's point of view
const grp = r => advOf(r) === 'due' ? 'wait' : advOf(r) === 'claimed' ? 'pay' : r.status === 'paid' && !r.paid ? 'pay' : r.status === 'paid' && r.paid ? 'work' : ({ new: 'work', review: 'work', correction: 'wait', preview: 'wait', signed: 'wait', submitted: 'sub', done: 'done' })[r.status];
const GROUPS = { open: ['work', 'pay'], work: ['work'], pay: ['pay'], wait: ['wait'], sub: ['sub'], done: ['done'] };
const NEXT_O = r => advOf(r) === 'due' ? (r.status === 'correction' ? ['Waiting for customer: documents and advance', 'ग्राहक की प्रतीक्षा: दस्तावेज़ और अग्रिम'] : ['Waiting for the advance', 'अग्रिम भुगतान की प्रतीक्षा']) : advOf(r) === 'claimed' ? ['Check the advance payment', 'अग्रिम भुगतान जाँचें'] : r.print && ['new', 'review'].includes(r.status) ? ['Print the files and mark them ready', 'प्रिंट निकालें और तैयार मार्क करें'] : r.print && r.status === 'paid' && r.paid ? ['Hand over the prints', 'प्रिंट ग्राहक को दें'] : ({ new: ['Confirm document receipt', 'दस्तावेज़ मिलने की पुष्टि करें'], review: ['Finish the form and send preview', 'फॉर्म पूरा करें और प्रीव्यू भेजें'], correction: ['Waiting for customer to fix documents', 'ग्राहक के सुधार की प्रतीक्षा'], preview: ['Waiting for customer to sign', 'ग्राहक के साइन की प्रतीक्षा'], signed: ['Waiting for payment', 'भुगतान की प्रतीक्षा'], paid: r.paid ? ['Submit on the portal', 'पोर्टल पर जमा करें'] : ['Confirm payment ' + rupee(r.due ?? r.fee), 'भुगतान की पुष्टि करें ' + rupee(r.due ?? r.fee)], submitted: ['Mark completed when done', 'पूरा होने पर मार्क करें'], done: ['Done', 'पूरा'] })[r.status] || ['', ''];
const ledger = r => r.payments || (r.paid ? [{ at: r.payAt, amount: r.fee }] : []);
const received = r => r.received ?? (r.paid ? r.fee : 0);
// Payment proof and bank reminder, shared by the advance and the balance
const proofRow = p => p.proof && p.proof.id ? `<div class="row"><button class="sm pri" data-act="ofile" data-arg="${esc(p.proof.id)}">${ic('eye')}${L('View payment screenshot', 'भुगतान का स्क्रीनशॉट देखें')}</button><button class="sm" data-act="odlProof" data-arg="${esc(p.proof.id)}">${ic('download')}${L('Download', 'डाउनलोड')}</button></div>` : '';
const checkBank = () => `<p class="muted small">${L('Check this payment in your bank or UPI app before confirming.', 'पुष्टि से पहले यह भुगतान अपने बैंक या UPI ऐप में देखें।')}</p>`;
function advanceCard(r) {
  const adv = r.adv, st = advOf(r);
  if (r.status === 'preview' || r.pay) return '';
  const ask = (title, value) => `<details class="ofields" id="advAsk"><summary>${title}</summary><label for="advamt">${L('Advance to ask (₹). 0 = no advance', 'कितना अग्रिम माँगना है (₹)। 0 = अग्रिम नहीं')}</label><input id="advamt" inputmode="decimal" value="${esc(value)}"><p></p><button class="sm" data-act="oact" data-arg="advSet">${L('Save advance', 'अग्रिम सेव करें')}</button></details>`;
  if (!st) return `<div id="advanceBox">${ask(L('Ask for an advance', 'अग्रिम माँगें'), '')}<hr></div>`;
  const got = st === 'ok', head = `<h3>${got ? '✓ ' + L('Advance received', 'अग्रिम मिल गया') : L('Advance', 'अग्रिम')} <span class="fee">${rupee(adv.amount ?? adv.need)}</span></h3>`;
  const paid = st === 'due' ? '' : `<p>${adv.utr === 'CASH' ? L('Cash', 'नकद') + ' · ' : adv.utr ? `UTR: <b>${esc(adv.utr)}</b> · ` : ''}${esc(fmt(adv.at))}</p>${adv.utr !== 'CASH' && adv.amount !== adv.need ? `<p class="note small">${L('Usual advance for this request', 'इस आवेदन का सामान्य अग्रिम')}: ${rupee(adv.need)}</p>` : ''}${proofRow(adv)}`;
  return `<div id="advanceBox">${head}${paid}${got ? '' : st === 'due' ? `<p class="muted">${r.print ? L('Waiting for the customer to pay. Print after the advance is received.', 'ग्राहक के भुगतान की प्रतीक्षा। अग्रिम मिलने के बाद ही प्रिंट निकालें।') : L('Waiting for the customer to pay. Fill the form after the advance is received.', 'ग्राहक के भुगतान की प्रतीक्षा। अग्रिम मिलने के बाद ही फॉर्म भरें।')}</p>${adv.bad ? `<p class="small muted">${L('Last advance was sent back', 'पिछला अग्रिम वापस भेजा')}: ${esc(adv.bad.utr || L('screenshot', 'स्क्रीनशॉट'))}</p>` : ''}<button data-act="oact" data-arg="advCash">${L('Advance paid in cash', 'अग्रिम नकद मिला')}</button>${ask(L('Change or remove the advance', 'अग्रिम बदलें या हटाएँ'), adv.need)}`
    : `${checkBank()}<div class="row"><button class="pri big" data-act="oact" data-arg="advOk">${ic('check')}${L('Advance received', 'अग्रिम मिल गया')}</button><button class="bad" data-act="payBadBox">${L('Payment not received', 'भुगतान नहीं मिला')}</button></div><div id="payBadBox" hidden><label for="pbmsg">${L('Message to customer (optional)', 'ग्राहक को संदेश (वैकल्पिक)')}</label><input id="pbmsg" placeholder="${L('e.g. No payment with this UTR in our account', 'जैसे इस UTR से हमारे खाते में भुगतान नहीं आया')}"><p></p><button class="bad" data-act="oact" data-arg="advBad">${L('Send back: ask customer to pay again', 'वापस भेजें: ग्राहक फिर से भुगतान करे')}</button></div>`}<hr></div>`;
}
let rowLimit = 50;
function vReqs() {
  const cnt = g => O.list.filter(r => GROUPS[g].includes(grp(r))).length;
  const now = new Date(), m0 = new Date(now.getFullYear(), now.getMonth(), 1).getTime();
  const money = O.list.flatMap(ledger).filter(e => e.at >= m0).reduce((a, e) => a + e.amount, 0);
  const newToday = O.list.filter(r => r.created >= new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()).length;
  const q = ui.oq.trim().toLowerCase();
  const idle = r => Math.floor((Date.now() - (r.activity || r.created)) / 864e5);
  const review = r => r.status !== 'done' && !r.archived && !r.keep &&
    idle(r) >= (['signed', 'paid', 'submitted'].includes(r.status) ? 90 : 60);
  const flagged = O.list.filter(review);
  const archived = O.list.filter(r => r.archived);
  const kept = O.list.filter(r => r.keep);
  const reviews = { inactive: flagged, archived, kept };
  const reviewing = reviews[ui.filter];
  const included = r => reviewing || ui.filter === 'all' || GROUPS[ui.filter || 'open'].includes(grp(r));
  const order = { pay: 0, work: 1, wait: 2, sub: 3, done: 4 };
  const list = (reviewing || O.list).filter(r => included(r) && (!q || (r.id + ' ' + r.name + ' ' + r.mobile).toLowerCase().includes(q))).sort((a, b) => order[grp(a)] - order[grp(b)] || b.created - a.created);
  const K = [['open', 'Needs your work', 'आपका काम बाकी', cnt('open'), 'hot'], ['pay', 'Payments to confirm', 'भुगतान पुष्टि', cnt('pay'), cnt('pay') ? 'hot' : ''], ['wait', 'Waiting for customer', 'ग्राहक की प्रतीक्षा', cnt('wait'), ''], ['sub', 'Submitted', 'जमा हुए', cnt('sub'), ''], ['done', 'Completed', 'पूरे हुए', cnt('done'), '']];
  return `<section class="band"><div class="wrap">
  <div class="pagehead row sp"><div><h1>${L('Namaste', 'नमस्ते')} 🙏</h1><p class="muted">${esc(now.toLocaleDateString(ui.lang === 'hi' ? 'hi-IN' : 'en-IN', { weekday: 'long', day: 'numeric', month: 'long' }))} · ${newToday} ${L('new today', 'आज नए')}</p></div><button class="sm" data-act="reload">${ic('refresh')}${L('Refresh', 'रीफ़्रेश')}</button></div>
  ${!DEMO ? `<button class="note bad" data-act="driveCheck" id="driveWarn" style="display:${O.driveWarning?'block':'none'}">${L('Check Google Drive before accepting documents','दस्तावेज़ लेने से पहले Google Drive जाँचें')}</button>` : ''}
  <div class="kpis">${K.map(([g, e, h, n, cls]) => `<button class="kpi ${cls} ${ui.filter === g ? 'on' : ''}" data-act="filter" data-arg="${g}"><b>${n}</b>${L(e, h)}</button>`).join('')}<button class="kpi money" data-act="summary"><b>${rupee(money)}</b>${L('Collected this month', 'इस महीने मिला')}<small class="kpis2">${L('Summary and Excel', 'सारांश और Excel')} ›</small></button></div>
  <div class="row" style="margin:12px 0">
    <button class="sm ${ui.filter === 'inactive' ? 'pri' : ''}" data-act="filter" data-arg="inactive">${L('Review inactive', 'निष्क्रिय आवेदन देखें')} (${flagged.length})</button>
    <button class="sm" data-act="filter" data-arg="kept">${L('Kept', 'रखे गए')} (${kept.length})</button>
    <button class="sm" data-act="filter" data-arg="archived">${L('Archived', 'संग्रहित')} (${archived.length})</button>
  </div>
  ${reviewing ? `<p class="muted small">${L('Review after 60 days without activity, or 90 days for signed, paid or submitted requests. Unfinished requests are never deleted automatically. Open a request to keep, archive or delete it.', '60 दिन से निष्क्रिय आवेदन देखें। हस्ताक्षरित, भुगतान वाले या जमा आवेदन 90 दिन बाद दिखते हैं। अधूरे आवेदन अपने आप नहीं हटते। रखने, संग्रहित करने या हटाने के लिए आवेदन खोलें।')}</p>` : ''}
  <div class="row sp" style="margin-bottom:10px"><h2 style="margin:0">${esc(L(...(({ inactive: ['Inactive requests', 'निष्क्रिय आवेदन'], archived: ['Archived', 'संग्रहित'], kept: ['Kept', 'रखे गए'], open: ['Needs your work', 'आपका काम बाकी'], pay: ['Payments to confirm', 'भुगतान पुष्टि'], wait: ['Waiting for customer', 'ग्राहक की प्रतीक्षा'], sub: ['Submitted', 'जमा हुए'], done: ['Completed', 'पूरे हुए'], all: ['All requests', 'सभी आवेदन'] })[ui.filter || 'open'])))}</h2>
  <div class="row"><input id="oq" type="search" placeholder="${L('Search name, ID, mobile', 'नाम, संख्या, मोबाइल खोजें')}" value="${esc(ui.oq)}" style="width:220px"><button class="sm ${ui.filter === 'all' ? 'pri' : ''}" data-act="filter" data-arg="all">${L('All', 'सभी')}</button></div></div>
  ${list.length > rowLimit ? `<p>${rowLimit} / ${list.length}</p>` : ''}
  ${list.length ? `<div class="rlist">${list.slice(0, rowLimit).map(r => { const g = grp(r); return `<button class="rcard ${g === 'work' || g === 'pay' ? 'todo' : ''}" data-act="oreq" data-arg="${esc(r.id)}"><span class="sico">${ic(icOf({ id: r.svc }))}</span><span class="rl"><b>${esc(r.name)} <span class="muted small">${esc(r.id)}</span></b><small class="muted">${esc(nm(r.svcName))} · ${reviewing ? idle(r) + L(' days inactive', ' दिन से निष्क्रिय') : esc(fmt(r.created))}</small></span><span class="rr">${chip(r)}<span class="next">${r.cleanup ? L('Cleanup pending', 'हटाना बाकी है') : esc(L(...NEXT_O(r)))} ›</span></span></button><div class="ownerFeedback"><p role="status" aria-atomic="true"></p><p role="alert"></p></div>`; }).join('')}</div>` : `<div class="card empty">${ic('check')}<p>${L('Nothing here right now.', 'अभी यहाँ कुछ नहीं है।')}</p></div>`}
  ${list.length > rowLimit ? `<button data-act="moreRows">${L('Show more', 'और देखें')}</button>` : ''}
  </div></section>`;
}
function vOReq() {
  const missing = OR?.cleanup && OR.cleanupFile;
  const review = missing ? `<div class="note">
    <p>${L('Drive could not find a signature. Check the original file and Drive Trash. If access was lost, restore access and retry.', 'ड्राइव पर हस्ताक्षर नहीं मिला। मूल फ़ाइल और ट्रैश जाँचें। अनुमति की समस्या हो तो अनुमति बहाल कर फिर प्रयास करें।')}</p>
    <a target="_blank" rel="noopener noreferrer" href="https://drive.google.com/file/d/${encodeURIComponent(missing)}/view">${L('Check signature in Drive', 'ड्राइव पर हस्ताक्षर जाँचें')}</a>
    <p class="small" style="overflow-wrap:anywhere">${esc(missing)}</p>
    <label class="chk"><input type="checkbox" id="confirmGone" value="${esc(missing)}"><span>${L('I verified this signature was permanently deleted. Continue cleanup if it is still missing.', 'मैंने जाँच लिया है कि यह हस्ताक्षर स्थायी रूप से हट चुका है। दोबारा जाँचने पर भी हस्ताक्षर न मिले तो सफ़ाई जारी रखें।')}</span></label>
  </div>` : '';
  if (OR && OR.cleanup) return `<section class="band"><div class="wrap card"><button data-act="ov" data-arg="reqs">${L('All requests','सभी आवेदन')}</button><h2>${esc(OR.id)}</h2><p>${L('Document cleanup pending','दस्तावेज़ हटाना बाकी है')}</p>${review}${OR.cleanup === 'delete' ? `<button data-act="delReq">${L('Retry deletion','फिर से हटाएँ')}</button>` : `<p>${L('Keep the completed request and remove its documents.', 'पूरा आवेदन रखें और उसके दस्तावेज़ हटाएँ।')}</p><button data-act="retryPurge">${L('Retry 30-day cleanup','30 दिन की सफ़ाई फिर करें')}</button>`}</div></section>`;
  const r = OR; if (!r) return vReqs();
  const knownBytes = r.docs.reduce((n, d) => n + (d.bytes || 0), 0);
  const fileSize = knownBytes ? (knownBytes / 1e6).toFixed(2) + ' MB' + (r.docs.some(d => !d.bytes) ? '+' : '') : L('Size unknown', 'आकार अज्ञात');
  const s = svcById(r.svc) || { fields: [] };
  const wa = `https://wa.me/91${encodeURIComponent(r.mobile)}?text=${encodeURIComponent(`${P.shop.name}: ${r.id} (${r.svcName.en}) - ${statusText(r)}. ${L('Request ID', 'आवेदन संख्या')} ${r.id}${r.key ? ', ' + L('code', 'कोड') + ' ' + r.key : ''}${r.status === 'done' && P.shop.review ? '. ' + L('If you are happy with our service, please rate us on Google: ', 'हमारी सेवा पसंद आई हो तो Google पर रेटिंग दें: ') + P.shop.review : ''}`)}`;
  const editable = ['new', 'review', 'correction', 'preview'].includes(r.status);
  const fields = [...new Set([...s.fields, ...Object.keys(r.form || {})])];
  let act = '';
  if (editable && !r.print) {
    const held = ['due', 'claimed'].includes(advOf(r));
    act = `<div class="card actcard">${advanceCard(r)}${r.status === 'new' ? `<p>${L('Confirm receipt now, or send a preview or correction request below to confirm in the same step. Saving a draft does not confirm receipt.', 'अभी दस्तावेज़ मिलने की पुष्टि करें या नीचे प्रीव्यू या सुधार का अनुरोध भेजकर साथ ही पुष्टि करें। ड्राफ़्ट सेव करने से पुष्टि नहीं होती।')}</p><button class="pri wide" data-act="oact" data-arg="receive">${L('Mark documents received', 'दस्तावेज़ मिलने की पुष्टि करें')}</button><hr>` : ''}<h3>${r.status === 'preview' ? L('Preview sent. Edit if needed', 'प्रीव्यू भेजा गया। ज़रूरत हो तो बदलें') : L('Fill the form and send preview', 'फॉर्म भरें और प्रीव्यू भेजें')}</h3><p class="muted small">${fields.length ? L('Complete the government form, then attach a screenshot or PDF or enter the form details for the customer to check and sign.', 'सरकारी पोर्टल पर फॉर्म भरें। ग्राहक की जाँच और हस्ताक्षर के लिए स्क्रीनशॉट या PDF लगाएँ या फॉर्म की जानकारी भरें।') : L('Attach a screenshot or PDF of the completed form for review.', 'जाँच के लिए भरे हुए फॉर्म का स्क्रीनशॉट या PDF लगाएँ।')}</p>
    ${fields.length ? `<details class="ofields"${Object.values(r.form || {}).some(v => String(v || '').trim()) ? ' open' : ''}><summary>${L('Enter form details for review', 'जाँच के लिए फॉर्म की जानकारी भरें')}</summary>${fields.map((f, i) => `<label for="ff${i}">${esc(f)}</label><input id="ff${i}" data-field="${esc(f)}" value="${esc((r.form || {})[f] || '')}">`).join('')}</details>` : ''}
    ${r.status === 'preview' ? `<p class="note">${L('Saving a draft or changing the file pauses signing until you send the preview again.', 'ड्राफ्ट सहेजने या फ़ाइल बदलने पर फिर से प्रीव्यू भेजना होगा।')}</p>` : ''}
    <label for="ffee">${L('Total to collect (₹)', 'कुल राशि (₹)')}</label><input id="ffee" inputmode="decimal" value="${esc(r.fee)}">
    <label>${L('Form screenshot or PDF', 'फॉर्म का स्क्रीनशॉट या PDF')}</label><div class="row"><label class="btn sm">${ic('upload')}${r.preview ? L('Change file', 'फ़ाइल बदलें') : L('Choose file', 'फ़ाइल चुनें')}<input type="file" accept="image/*,application/pdf" id="pvf" hidden></label>${r.preview ? `<button class="sm" data-act="ofile" data-arg="${esc(r.preview.id)}">✓ ${esc(r.preview.name)}</button>` : ''}</div>
    <label for="fmsg">${L('Message to customer (optional)', 'ग्राहक को संदेश (वैकल्पिक)')}</label><textarea id="fmsg" rows="2">${esc(r.status === 'correction' && !r.draftSaved ? '' : r.msg)}</textarea>
    <p></p>${held ? `<p class="note small">${L(...ERR.ADVANCE)}</p>` : ''}<button class="pri big" data-act="oact" data-arg="preview" ${held ? 'disabled' : ''} style="width:100%">${r.status === 'new' ? L('Confirm receipt and send preview', 'प्राप्ति की पुष्टि करें और प्रीव्यू भेजें') : r.status === 'preview' ? L('Update preview', 'प्रीव्यू अपडेट करें') : L('Send preview to customer', 'ग्राहक को प्रीव्यू भेजें')}</button><div class="row" style="margin-top:8px"><button class="sm" data-act="oact" data-arg="draft">${L('Save draft', 'ड्राफ़्ट सेव करें')}</button><button class="sm bad" data-act="oact" data-arg="fix">${r.status === 'new' ? L('Confirm receipt and ask for correction', 'प्राप्ति की पुष्टि करें और सुधार माँगें') : L('Ask for correction', 'सुधार माँगें')}</button></div></div>`;
  }
  if (editable && r.print) {
    const held = ['due', 'claimed'].includes(advOf(r));
    act = `<div class="card actcard">${advanceCard(r)}<h3>${L('Print the files', 'फ़ाइलें प्रिंट करें')}</h3><p class="muted small">${L('Open or download each file and print it. Pages and copies are written next to it. Correct the total if the page count is different.', 'हर फ़ाइल खोलें या डाउनलोड करके प्रिंट करें। पेज और कॉपी साथ में लिखे हैं। पेज अलग हों तो कुल राशि ठीक करें।')}</p>
    <label for="ffee">${L('Total to collect (₹)', 'कुल राशि (₹)')}</label><input id="ffee" inputmode="decimal" value="${esc(r.fee)}">
    <label for="fmsg">${L('Message to customer (optional)', 'ग्राहक को संदेश (वैकल्पिक)')}</label><textarea id="fmsg" rows="2">${esc(r.status === 'correction' && !r.draftSaved ? '' : r.msg)}</textarea>
    <p></p>${held ? `<p class="note small">${L(...ERR.ADVANCE)}</p>` : ''}<button class="pri big" data-act="oact" data-arg="ready" ${held ? 'disabled' : ''} style="width:100%">${ic('check')}${L('Prints are ready', 'प्रिंट तैयार हैं')}</button><div class="row" style="margin-top:8px">${r.status === 'new' ? `<button class="sm" data-act="oact" data-arg="receive">${L('Mark files received', 'फ़ाइलें मिलने की पुष्टि करें')}</button>` : ''}<button class="sm" data-act="oact" data-arg="draft">${L('Save draft', 'ड्राफ़्ट सेव करें')}</button><button class="sm bad" data-act="oact" data-arg="fix">${L('Ask for a clearer file', 'साफ़ फ़ाइल माँगें')}</button></div></div>`;
  }
  if (r.status === 'signed' || r.status === 'paid') {
    const ok = r.pay && r.pay.ok, delta = r.fee - (r.pay?.received || 0);
    act = `<div class="card actcard"><h3>${r.adv ? L('Balance', 'बाकी राशि') : L('Payment', 'भुगतान')} <span class="fee">${rupee(r.due ?? r.fee)}</span></h3>${r.adv ? `<p class="small">${L('Total', 'कुल')} ${rupee(r.fee)} · ${L('advance received', 'अग्रिम मिला')} ${rupee(r.adv.amount)} (${esc(r.adv.utr === 'CASH' ? L('cash', 'नकद') : r.adv.utr || 'UPI')})</p>` : ''}${r.pay?.mode === 'advance' ? `<p>${L('The advance covers the full fee.', 'अग्रिम में पूरी फीस आ गई।')}</p>` : r.pay ? `<p>${!ok && !r.pay.adjustment && r.pay.amount != null ? esc(rupee(r.pay.amount)) + ' · ' : ''}${r.pay.utr ? `UTR: <b>${esc(r.pay.utr)}</b> · ` : ''}${esc(fmt(r.pay.at))}</p>${proofRow(r.pay)}${ok ? '' : checkBank()}` : `<p class="muted">${r.print ? L('Prints are ready. Waiting for payment, here or at the shop.', 'प्रिंट तैयार हैं। भुगतान की प्रतीक्षा, यहाँ या दुकान पर।') : L('Customer has signed. Waiting for payment.', 'ग्राहक ने साइन कर दिया। भुगतान की प्रतीक्षा।')}</p>`}
    <div class="row">${r.pay?.unknown ? `<label for="verifiedAmount">${L('Previous amount unknown. Check the original payment and enter the amount actually received.', 'पिछली राशि उपलब्ध नहीं है। जाँच कर मिली हुई राशि दर्ज करें।')}</label><input id="verifiedAmount" type="number" min="0" step="0.01"><button data-act="oact" data-arg="verifyAmount">${L('Confirm amount received', 'मिली राशि की पुष्टि करें')}</button>` : r.pay?.adjustment ? `<p>${L('Already received', 'पहले मिला')} ${rupee(r.pay.received)}</p><button class="pri big" data-act="oact" data-arg="adjust">${delta > 0 ? L('Confirm additional payment received', 'अतिरिक्त भुगतान की पुष्टि करें') : L('Confirm refund issued', 'वापसी की पुष्टि करें')} ${rupee(Math.abs(delta))}</button>` : r.pay && !ok ? `<button class="pri big" data-act="oact" data-arg="confirmPay">${ic('check')}${L('Payment received', 'भुगतान मिल गया')}</button><button class="bad" data-act="payBadBox">${L('Payment not received', 'भुगतान नहीं मिला')}</button>` : ''}${!r.pay ? `<button data-act="oact" data-arg="cash">${L('Paid in cash', 'नकद मिला')}</button>` : ''}${ok ? `<span class="ok">✓ ${L('Payment confirmed', 'भुगतान की पुष्टि')}</span>` : ''}</div>
    ${r.pay && !ok && !r.pay.adjustment && !(r.pay.unknown && r.pay.utr === 'CASH') ? `<div id="payBadBox" hidden><label for="pbmsg">${L('Message to customer (optional)', 'ग्राहक को संदेश (वैकल्पिक)')}</label><input id="pbmsg" placeholder="${L('e.g. No payment with this UTR in our account', 'जैसे इस UTR से हमारे खाते में भुगतान नहीं आया')}"><p></p><button class="bad" data-act="oact" data-arg="payBad">${L('Send back: ask customer to pay again', 'वापस भेजें: ग्राहक फिर से भुगतान करे')}</button></div>` : ''}${r.payBad && !r.pay ? `<p class="small muted">${L('Last UTR was rejected', 'पिछला UTR अस्वीकार किया')}: ${esc(r.payBad.utr)}</p>` : ''}
    <hr>${r.print ? `<button class="pri big" data-act="oact" data-arg="done" ${ok ? '' : 'disabled'} style="width:100%">${ic('check')}${L('Prints given to customer', 'प्रिंट ग्राहक को दे दिए')}</button>${ok ? '' : `<p class="muted small" style="margin-top:8px">${L('Confirm payment first.', 'पहले भुगतान की पुष्टि करें।')}</p>`}<details class="ofields"><summary>${L('Change the order', 'ऑर्डर बदलें')}</summary><label for="rreason">${L('Reason (customer will see this)', 'कारण (ग्राहक देखेगा)')}</label><input id="rreason"><p></p><button class="sm bad" data-act="oact" data-arg="reopen">${L('Go back to printing', 'वापस प्रिंटिंग में ले जाएँ')}</button></details></div>` : `<h3>${L('Submit on portal', 'पोर्टल पर जमा करें')}</h3><label for="appno">${L('Application number from portal', 'पोर्टल से मिला आवेदन क्रमांक')}</label><input id="appno" value="${esc(r.appNo)}"><p></p><button class="pri" data-act="oact" data-arg="submitted" ${ok ? '' : 'disabled'} style="width:100%">${L('Mark as submitted', 'जमा हुआ मार्क करें')}</button>${ok ? '' : `<p class="muted small" style="margin-top:8px">${L('Confirm payment first.', 'पहले भुगतान की पुष्टि करें।')}</p>`}</div>`}`;
  }
  if (r.status === 'submitted' || r.status === 'done') {
    act = `<div class="card actcard"><h3>${r.status === 'done' ? L('Completed', 'पूरा हुआ') : L('Finish', 'पूरा करें')}</h3>${r.print ? '' : `<p>${L('Application number', 'आवेदन क्रमांक')}: <b>${esc(r.appNo || '-')}</b></p>`}${r.purged || r.print ? '' : `<label>${L('Receipt or certificate for customer (optional)', 'ग्राहक के लिए रसीद या प्रमाण पत्र (वैकल्पिक)')}</label><div class="row"><label class="btn sm">${ic('upload')}${L('Choose file', 'फ़ाइल चुनें')}<input type="file" accept="image/*,application/pdf" id="rcf" hidden></label>${r.receipt ? `<button class="sm" data-act="ofile" data-arg="${esc(r.receipt.id)}">✓ ${esc(r.receipt.name)}</button>` : ''}</div>`}
    ${r.status === 'submitted' ? `<label for="dmsg">${L('Message (optional)', 'संदेश (वैकल्पिक)')}</label><input id="dmsg" placeholder="${L('e.g. Certificate will come in 7 days', 'जैसे प्रमाण पत्र 7 दिन में आएगा')}"><p></p><button class="pri big" data-act="oact" data-arg="done" style="width:100%">${ic('check')}${L('Mark completed', 'पूरा हुआ मार्क करें')}</button>` : `<p class="muted small">${r.purged ? L('Documents were deleted automatically 30 days after completion.', 'काम पूरा होने के 30 दिन बाद दस्तावेज़ अपने आप हटा दिए गए।') : L('Documents will be deleted automatically 30 days after completion.', 'काम पूरा होने के 30 दिन बाद दस्तावेज़ अपने आप हट जाएँगे।')}</p>`}</div>`;
  }
  const waBtn = `<a class="btn" href="${esc(wa)}" target="_blank" rel="noopener">${ic('wa')}WhatsApp ${L('customer', 'ग्राहक')}</a>`;
  return `<section class="band"><div class="wrap"><button class="sm" data-act="ov" data-arg="reqs">← ${L('All requests', 'सभी आवेदन')}</button>
  <div class="card" style="margin-top:14px"><div class="row sp" style="align-items:flex-start"><div class="row" style="flex-wrap:nowrap"><span class="sico lg">${ic(icOf({ id: r.svc }))}</span><div><div class="big" style="font-size:30px">${esc(r.id)}</div><b>${esc(nm(r.svcName))}</b></div></div>${chip(r)}</div>
  <div class="nextbox ${grp(r) === 'work' || grp(r) === 'pay' ? 'gold' : ''}" style="margin:14px 0 0;font-size:16px">${esc(L('Next', 'अगला काम'))}: ${esc(L(...NEXT_O({ status: r.status, paid: r.pay && r.pay.ok, fee: r.fee, adv: r.adv, due: r.due, print: r.print })))}</div></div>
  <div class="odet"><div class="omainc">
  <div class="card"><h3>${L('Customer', 'ग्राहक')}</h3><table class="kv"><tbody><tr><td>${L('Name', 'नाम')}</td><td><b>${esc(r.name)}</b></td></tr><tr><td>${L('Mobile', 'मोबाइल')}</td><td>${esc(r.mobile)}</td></tr>${r.key ? `<tr><td>${L('Customer code', 'ग्राहक कोड')}</td><td>${esc(r.key)}</td></tr>` : ''}${r.note ? `<tr><td>${L('Customer note', 'ग्राहक का संदेश')}</td><td style="white-space:pre-line">${esc(r.note)}</td></tr>` : ''}${r.status === 'correction' ? `<tr><td>${L('Asked to fix', 'सुधार माँगा')}</td><td>${esc(r.msg)}</td></tr>` : ''}${r.consent ? `<tr><td>${L('Upload consent', 'अपलोड सहमति')}</td><td class="small">✓ ${esc(fmt(r.consent.at))}</td></tr>` : ''}</tbody></table><p></p>${waBtn}</div>
  <div class="card"><h3>${L('Documents', 'दस्तावेज़')} (${r.docs.length})</h3>${r.purged ? `<p class="muted">${L('Deleted automatically 30 days after completion.', 'काम पूरा होने के 30 दिन बाद अपने आप हटा दिए गए।')}</p>` : `${r.docs.length > 1 ? `<button class="sm pri odlall" data-act="odlAll">${ic('download')}${L('Download all', 'सभी डाउनलोड करें')} (.zip)</button>` : ''}<div class="odocs">${r.docs.map(d => `<div class="odoc"><button class="odocn" data-act="ofile" data-arg="${esc(d.id)}"><span class="odext">${esc((d.name.split('.').pop() || 'FILE').toUpperCase().slice(0, 4))}</span><span><b>${esc(trDoc(d.label) || d.name)}${r.print ? ' · ' + esc(printText(r, d.label)) : ''}</b><small>${esc(d.name)}</small></span></button><div class="row"><button class="sm" data-act="ofile" data-arg="${esc(d.id)}">${ic('eye')}${L('View', 'देखें')}</button><button class="sm" data-act="odl" data-arg="${esc(d.id)}">${ic('download')}${L('Download', 'डाउनलोड')}</button></div></div>`).join('')}</div>`}</div>
  ${!editable && Object.keys(r.form || {}).length ? `<div class="card"><h3>${L('Form details sent', 'भेजी गई फॉर्म जानकारी')}</h3>${formTable(r.form)}</div>` : ''}
  ${r.sign ? `<div class="card"><h3>${L('Customer signature', 'ग्राहक के हस्ताक्षर')}</h3>${r.sigImg ? `<img class="sigimg" src="${esc(r.sigImg)}" alt="">` : ''}<p class="small muted">${esc(r.sign.name)} · ${esc(fmt(r.sign.at))} · ${L('ticked the confirmation box', 'पुष्टि बॉक्स पर टिक किया')}</p><div class="row">${r.ack ? `<button class="pri sm" data-act="viewAck">${L('Approval copy', 'स्वीकृति कॉपी')}</button>` : ''}${['signed', 'paid'].includes(r.status) ? `<button class="sm bad" data-act="reopen">${L('Reopen for changes', 'बदलाव के लिए खोलें')}</button>` : ''}</div><div id="reopenBox" hidden><label for="rreason">${L('Reason (customer will see this and must sign again)', 'कारण (ग्राहक देखेगा और दोबारा साइन करना होगा)')}</label><input id="rreason"><p></p><button class="bad" data-act="oact" data-arg="reopen">${L('Cancel this approval and edit', 'यह स्वीकृति रद्द करें और बदलें')}</button></div></div>` : ''}
  ${voidNote(r)}
  ${r.status !== 'done' ? `<div class="card">
    <h3>${L('Document review', 'दस्तावेज़ समीक्षा')}</h3>
    <p class="small">${L('Last activity', 'पिछली गतिविधि')} · ${esc(fmt(r.activity || r.created))} · ${r.docs.length} ${L('documents', 'दस्तावेज़')} · ${esc(fileSize)}</p>
    <p class="muted small">${L('Keeping or archiving removes this request from inactive review only. It stays in its normal work list. New activity resets this choice.', 'रखा या संग्रहित आवेदन केवल निष्क्रिय सूची से हटेगा। काम की सूची नहीं बदलेगी। नई गतिविधि पर यह विकल्प हट जाएगा।')}</p>
    <div class="row">${r.keep || r.archived ? `<button data-act="reviewChoice" data-arg="restore">${L('Restore to review', 'समीक्षा में लौटाएँ')}</button>` : `<button data-act="reviewChoice" data-arg="keep">${L('Keep', 'रखें')}</button><button data-act="reviewChoice" data-arg="archive">${L('Archive', 'संग्रहित करें')}</button>`}</div>
  </div>` : ''}
  <div class="card"><h3>${L('History', 'इतिहास')}</h3>${timeline(r)}<details><summary class="small muted">${L('Full log', 'पूरा लॉग')}</summary><ul class="log">${(r.log || []).map(l => `<li>${esc(fmt(l.t))}: ${l.by === 'auto-delete' ? L('Documents auto-deleted', 'दस्तावेज़ अपने आप हटे') : l.receipt ? L('Documents received', 'दस्तावेज़ मिले') : l.ready ? L('Prints ready', 'प्रिंट तैयार') : l.s === 'advance' ? (l.by === 'customer' ? L('Advance sent by customer', 'ग्राहक ने अग्रिम भेजा') : l.ok ? L('Advance received', 'अग्रिम मिला') : l.bad ? L('Advance sent back', 'अग्रिम वापस भेजा') : l.asked ? L('Advance asked', 'अग्रिम माँगा') + ' ' + rupee(l.asked) : L('Advance removed', 'अग्रिम हटाया')) : l.s === 'review' ? L('Under review', 'जाँच जारी है') : l.s === 'paid' && l.by === 'owner' ? L('Payment verified', 'भुगतान की जाँच हुई') : esc(stl(l.s))}</li>`).join('')}</ul></details><p></p><button class="sm bad" data-act="delReq">${L('Delete request and documents', 'आवेदन और दस्तावेज़ हटाएँ')}</button></div>
  </div><div class="oaside">${act || `<div class="card actcard"><h3>${L('Waiting for customer', 'ग्राहक की प्रतीक्षा')}</h3><p class="muted">${L('Send them a WhatsApp reminder.', 'उन्हें WhatsApp पर याद दिलाएँ।')}</p>${waBtn}</div>`}</div></div>
  </div></section>`;
}

let serviceDraft, movingDoc;
const savingServices = new WeakSet();
async function serviceError(e,token) {
  if (ui.pin!==token || !O) return;
  if (e.message?.includes('SVCCHANGED')) {
    try {
      const cfg=await qcall('ownerCfg',token);
      if (!O || token!==ui.pin) return;
      O.cfg=cfg;
    } catch(err) { return ownerErr(err); }
  }
  ownerErr(e);
}
const categoryButton = () => `<button class="sm" data-act="newCategory">+ ${L('Add category','श्रेणी जोड़ें')}</button>`;
const categoryOptions = id => categories(O.cfg).slice(1).map(([c,e,h]) =>
  `<option value="${esc(c)}" ${id === c ? 'selected' : ''}>${esc(L(e,h))}</option>`).join('');
// @document-icons
function iconChoice(d) {
  const preset=documentIcons.find(x=>x[0]===d.icon);
  return documentIcon(d)+`<span>${L('Icon','चिह्न')} · ${preset ? L(preset[1],preset[2]) : L('Auto','अपने आप')}</span>`;
}
function editorRows() {
  const docs = serviceDraft.docs;
  const kinds = [['any','Photo or PDF','फोटो या PDF'],['image','Photo only','केवल फोटो'],['pdf','PDF only','केवल PDF'],['signature','Sign on screen or upload photo','स्क्रीन पर साइन या फोटो']];
  const move = L('Drag to reorder','क्रम बदलने के लिए खींचें');
  return docs.map((d,i) => `<div class="builder-row" data-index="${i}">
    <div class="row sp"><div class="row"><span class="grip" draggable="true" title="${move}" aria-hidden="true">⠿</span><b>${L('Document','दस्तावेज़')} ${i+1}</b></div>
    <div class="row"><button class="sm" data-act="docUp" data-arg="${i}" aria-label="${L('Move up','ऊपर करें')} ${i+1}" ${i===0?'disabled':''}>↑</button>
    <button class="sm" data-act="docDown" data-arg="${i}" aria-label="${L('Move down','नीचे करें')} ${i+1}" ${i===docs.length-1?'disabled':''}>↓</button>
    <button class="sm bad" data-act="removeDoc" data-arg="${i}">${L('Remove','हटाएँ')}</button></div></div>
    <button class="pick-icon" id="dicon${i}" data-act="chooseIcon" data-arg="${i}" data-value="${esc(d.icon||'')}">${iconChoice(d)}</button>
    <div class="two tight"><div><label for="den${i}">${L('Document name in English','दस्तावेज़ का अंग्रेज़ी नाम')}</label><input id="den${i}" maxlength="120" value="${esc(d.en)}"></div>
    <div><label for="dhi${i}">${L('Hindi name (optional)','हिंदी नाम (वैकल्पिक)')}</label><input id="dhi${i}" maxlength="120" value="${esc(d.hi||'')}"></div></div>
    <div class="two tight"><div><label for="dtype${i}">${L('Upload type','अपलोड का प्रकार')}</label><select id="dtype${i}">
    ${!d.kind ? `<option value="">${L('Automatic (original rules)','स्वचालित (पुराने नियम)')}</option>` : ''}
    ${kinds.map(([k,e,h])=>`<option value="${k}" ${d.kind===k?'selected':''}>${L(e,h)}</option>`).join('')}</select></div>
    <label class="chk"><input id="dreq${i}" type="checkbox" ${d.opt?'':'checked'}><span>${L('Required','ज़रूरी')}</span></label></div></div>`).join('') ||
    `<p class="muted">${L('No documents requested.','कोई दस्तावेज़ नहीं माँगा गया है।')}</p>`;
}
function updateAutoIcon(e) {
  const id=e.target.id.match(/^(?:den|dhi|dtype)(\d+)$/);
  if (!id) return;
  const i=id[1],button=$('#dicon'+i);
  if (button && !button.dataset.value) button.innerHTML=iconChoice({en:val('den'+i),hi:val('dhi'+i),kind:val('dtype'+i)});
}
document.addEventListener('input',updateAutoIcon);
document.addEventListener('change',updateAutoIcon);
function captureService() {
  if (!$('#serviceEditor') || !serviceDraft) return;
  if (serviceDraft.print) {
    Object.assign(serviceDraft,{en:$('#sen').value,hi:$('#shi').value,cat:val('scat'),adv:$('#sadv').value,active:$('#sact').checked,
      print:{bw:$('#prbw').value,colour:$('#prcolour').value,photo:$('#prphoto').value}});
    return;
  }
  Object.assign(serviceDraft,{en:$('#sen').value,hi:$('#shi').value,cat:val('scat'),fee:$('#sfee').value,adv:$('#sadv').value,active:$('#sact').checked,
    fields:$('#sfields').value.split('\n'),docs:serviceDraft.docs.map((d,i)=>({
      en:$('#den'+i).value,hi:$('#dhi'+i).value,opt:!$('#dreq'+i).checked,kind:val('dtype'+i),icon:$('#dicon'+i).dataset.value
    }))});
}
function updateRows(focus) {
  $('#docBuilder').innerHTML=editorRows();
  $('#addDoc').disabled=serviceDraft.docs.length>=20;
  $('#den'+focus)?.focus();
}
function reorderDoc(i,j) {
  if (!$('#docBuilder') || i===j || j<0 || j>=serviceDraft.docs.length) return;
  captureService();
  const docs=serviceDraft.docs;
  docs.splice(j,0,docs.splice(i,1)[0]);
  updateRows(j);
}
// Touchscreens do not consistently generate native HTML drag events.
document.addEventListener('pointerdown',e=>{
  const grip=e.target.closest('.grip');
  if (!grip || e.pointerType==='mouse' || !e.isPrimary) return;
  e.preventDefault();
  const from=Number(grip.closest('.builder-row').dataset.index);
  grip.setPointerCapture(e.pointerId);
  const target=event=>document.elementFromPoint(event.clientX,event.clientY)?.closest('.builder-row');
  grip.onpointermove=event=>{
    $('.drop-here')?.classList.remove('drop-here');
    target(event)?.classList.add('drop-here');
  };
  grip.onpointerup=event=>{
    const row=target(event);
    $('.drop-here')?.classList.remove('drop-here');
    if (row) reorderDoc(from,Number(row.dataset.index));
  };
  grip.onlostpointercapture=()=>{
    $('.drop-here')?.classList.remove('drop-here');
    grip.onpointerup=grip.onpointermove=grip.onlostpointercapture=null;
  };
});
document.addEventListener('dragstart',e=>{
  if (!e.target.matches('.grip')) return;
  movingDoc=Number(e.target.closest('.builder-row').dataset.index);
  e.dataTransfer.setData('text/plain',String(movingDoc));
  e.dataTransfer.effectAllowed='move';
});
document.addEventListener('dragover',e=>{
  if (movingDoc===undefined) return;
  const row=e.target.closest('.builder-row');
  if (row) { e.preventDefault(); row.classList.add('drop-here'); }
});
document.addEventListener('dragleave',e=>e.target.closest('.builder-row')?.classList.remove('drop-here'));
document.addEventListener('dragend',()=>{movingDoc=undefined; $('.drop-here')?.classList.remove('drop-here');});
document.addEventListener('drop',e=>{
  const row=e.target.closest('.builder-row');
  if (!row || movingDoc===undefined) return;
  e.preventDefault();
  row.classList.remove('drop-here');
  reorderDoc(movingDoc,Number(row.dataset.index));
  movingDoc=undefined;
});
function readService() {
  captureService();
  const print={};
  if (serviceDraft.print) {
    for (const k of ['bw','colour','photo']) {
      const v=val('pr'+k);
      if (v && !validFee(v)) { $('#pr'+k).focus(); toast(L(...ERR.FEE)); return; }
      print[k]=Number(v.replace(/,/g,''));
    }
    if (!Object.values(print).some(v=>v>0)) { $('#prbw').focus(); toast(L(...ERR.RATES)); return; }
    if (!val('sen')) { $('#sen').focus(); toast(L('Enter a name','नाम लिखें')); return; }
    if (val('sadv') && !validFee(val('sadv'))) { $('#sadv').focus(); toast(L(...ERR.FEE)); return; }
    return {...serviceDraft,en:val('sen'),hi:val('shi'),fee:Math.min(...Object.values(print).filter(v=>v>0)),print,
      adv:val('sadv') ? Number(val('sadv').replace(/,/g,'')) : undefined,docs:[],fields:[]};
  }
  if (!validFee(val('sfee'))) { $('#sfee').focus(); toast(L(...ERR.FEE)); return; }
  if (!val('sen')) { $('#sen').focus(); toast(L('Enter a name','नाम लिखें')); return; }
  const docs = serviceDraft.docs.map(d=>({...d,en:d.en.trim(),hi:d.hi.trim()}));
  const names = new Set();
  for (const [i,d] of docs.entries()) {
    if (!d.en || names.has(d.en.toLowerCase())) {
      $('#den'+i).focus(); toast(L('Give each document a unique English name.','हर दस्तावेज़ का अलग अंग्रेज़ी नाम लिखें।')); return;
    }
    names.add(d.en.toLowerCase());
  }
  const fee=Number(val('sfee').replace(/,/g,'')), own=val('sadv');
  if (own && !validFee(own)) { $('#sadv').focus(); toast(L(...ERR.FEE)); return; }
  const adv=own ? Number(own.replace(/,/g,'')) : undefined;
  if (adv>fee) { $('#sadv').focus(); toast(L('The advance cannot be more than the fee.','अग्रिम सेवा शुल्क से ज़्यादा नहीं हो सकता।')); return; }
  const fields=serviceDraft.fields.map(v=>v.trim()).filter(Boolean);
  if (fields.length>30 || fields.some(v=>v.length>80)) {toast(L('Use up to 30 fields of 80 characters each.','अधिकतम 30 फ़ील्ड लिखें, हर एक 80 अक्षर तक।'));return;}
  return {...serviceDraft,en:val('sen'),hi:val('shi'),fee,adv,docs,fields};
}
let categoryEdit, contentEdit, movingVisit, visitLimit=30;
async function changeNotice(list,id,value,b) {
  const token=ui.pin, date=list==='dates', key=date?'editDate':'editUp';
  const item=O.cfg[list].find(x=>String(x.id)===String(id));
  if (id && !item) return toast(L(...ERR.CHANGED));
  const fn='owner'+(value?'Save':'Del')+(date?'Date':'Update');
  b.disabled=true;
  try {
    const next=value ? await call(fn,token,{...value,id:id||'',...(item?{previous:item}:{})}) : await call(fn,token,id,item);
    if (!O || token!==ui.pin) return;
    O.cfg[list]=next;
    if (String(ui[key]||'')===String(id||'')) ui[key]=null;
    refreshPub();
    if (ui.view==='updates') render();
    toast(L('Saved','सेव हो गया'));
  } catch(e) {
    if (e.message?.includes('CHANGED') && O && token===ui.pin) {
      try {
        const latest=await call('ownerCfg',token);
        if (O && token===ui.pin) { O.cfg=latest; ui[key]=null; if(ui.view==='updates') render(); }
      } catch(err){return ownerErr(err);}
    }
    ownerErr(e);
  } finally {b.disabled=false;}
}
function categoryPanel() {
  return `<details class="card"><summary><b>${L('Manage categories','श्रेणियाँ प्रबंधित करें')}</b></summary>
    ${categories(O.cfg).slice(1).map(([id,en,hi])=>`<div class="doc row sp"><div><b>${esc(en)}</b> · ${O.cfg.services.filter(x=>catOf(x)===id).length}<br><small>${esc(hi||'')}</small></div>
      <button class="sm" data-act="editCategory" data-arg="${esc(id)}">${L('Edit','बदलें')}</button></div>`).join('')}</details>`;
}
function faqFields(row) {
  return `<div class="builder-row faqEdit">${row.map((v,i)=>`<label>${[L('Question','सवाल'),L('Question in Hindi','हिंदी सवाल'),L('Answer','जवाब'),L('Answer in Hindi','हिंदी जवाब')][i]}<textarea rows="${i<2?1:3}" maxlength="${i<2?150:600}">${esc(v)}</textarea></label>`).join('')}
    <button class="sm bad" data-act="removeFaq">${L('Remove question','सवाल हटाएँ')}</button></div>`;
}
async function manageWebsite(b,p) {
  const token=ui.pin;
  b.disabled=true;
  try {
    const next=await call('ownerManage',token,p);
    if (!O || token!==ui.pin) return;
    Object.assign(O.cfg,next);
    refreshPub();
    if (b.isConnected) A.closeModal();
    if (ui.view==='services') render();
    toast(L('Saved','सेव हो गया'));
  } catch(e) {
    if (e.message?.includes('CHANGED') && token===ui.pin && O) {
      try {
        const cfg=await call('ownerCfg',token);
        if (token===ui.pin && O) {
          O.cfg=cfg;
          if (ui.view==='services') render();
          if (p.action==='serviceOrder' && b.isConnected && $('#modal.on')) {
            openServiceOrder();
            return toast(L('The list changed. Review the latest order and try again.','सूची बदल गई। नया क्रम जाँचकर फिर कोशिश करें।'));
          }
        }
      } catch(err){return ownerErr(err);}
    }
    ownerErr(e);
  } finally {b.disabled=false;}
}
function openServiceOrder() {
  const token=ui.pin;
  const items=O.cfg.services.slice(), ids=()=>items.map(s=>s.id), previous=ids();
  openModal(L('Reorder services','सेवाओं का क्रम बदलें'),`
    <p class="small muted">${L('Drag a handle or use the arrows. Customers see numbered services in this order.', 'हैंडल खींचें या तीर दबाएँ। ग्राहकों को नंबर वाली सेवाएँ इसी क्रम में दिखेंगी।')}</p>
    <div id="orderEditor">
      <ol id="serviceOrder"></ol>
      <div class="row sp"><button id="resetOrder">${L('Reset','पहले जैसा करें')}</button>
      <button class="pri" id="saveOrder">${L('Save order','क्रम सहेजें')}</button></div>
      <div role="status" class="small" id="orderStatus"></div>
    </div>`);
  const editor=$('#orderEditor'), list=$('#serviceOrder'), save=$('#saveOrder'), reset=$('#resetOrder');
  const original=items.slice();
  let drag;
  function draw() {
    let rank=0;
    list.innerHTML=items.map((s,i)=>{
      const name=esc(nm(s));
      const control=(move,icon,title,disabled)=>`<button class="sm" data-move="${move}" title="${title}" aria-label="${title} · ${name}" ${disabled?'disabled':''}>${icon}</button>`;
      return `<li data-index="${i}">
        <span class="orderGrip" aria-hidden="true"></span>
        <span class="orderName">${s.active?`<b>${++rank}.</b>`:`<small class="muted">${L('Hidden','छिपी')}</small>`} ${name}</span>
        ${control('first','↟',L('Move to top','सबसे ऊपर करें'),!i)}
        ${control('up','↑',L('Move up','ऊपर करें'),!i)}
        ${control('down','↓',L('Move down','नीचे करें'),i===items.length-1)}
      </li>`;
    }).join('');
    reset.disabled=save.disabled=items.every((s,i)=>s.id===previous[i]);
  }
  function move(from,to,action) {
    if (from===to || to<0 || to>=items.length || editor.inert) return;
    items.splice(to,0,items.splice(from,1)[0]);
    draw();
    const row=list.children[to];
    row.classList.add('moved');
    if (action) (row.querySelector(`[data-move="${action}"]:enabled`)||row.querySelector('button:enabled'))?.focus({preventScroll:true});
    row.scrollIntoView({block:'nearest'});
    $('#orderStatus').textContent=nm(items[to])+L(' moved.',' का क्रम बदला।');
  }
  list.onclick=e=>{
    const b=e.target.closest('[data-move]');
    if (!b || drag) return;
    const from=Number(b.parentNode.dataset.index), action=b.dataset.move;
    move(from,action==='first'?0:from+(action==='up'?-1:1),action);
  };
  // Pointer capture keeps touch and mouse drags on the handle. The rest of each row scrolls normally.
  function target(y) {
    const rows=list.children;
    const bounds=list.getBoundingClientRect();
    const at=Math.max(bounds.top+2,Math.min(y,bounds.bottom-2));
    for (let i=0;i<rows.length;i++) if (rows[i].getBoundingClientRect().bottom>=at) return i;
    return rows.length-1;
  }
  function track() {
    if (!drag || !list.isConnected || !$('#modal.on')) return;
    const bounds=list.getBoundingClientRect(), y=drag.y;
    if (y<bounds.top+28) list.scrollTop-=7;
    else if (y>bounds.bottom-28) list.scrollTop+=7;
    const to=target(y);
    if (drag.to!==to) {
      list.children[drag.to].classList.remove('before','after');
      if (drag.from!==to) list.children[to].classList.add(drag.from<to?'after':'before');
      drag.to=to;
    }
    drag.frame=requestAnimationFrame(track);
  }
  list.onpointerdown=e=>{
    if (!e.target.matches('.orderGrip') || drag || e.button!==0 || editor.inert) return;
    const from=Number(e.target.parentNode.dataset.index);
    e.preventDefault();
    list.setPointerCapture(e.pointerId);
    drag={id:e.pointerId,from,to:from,y:e.clientY};
    list.children[from].classList.add('moving');
  };
  list.onpointermove=e=>{
    if (drag && e.pointerId===drag.id) {
      drag.y=e.clientY;
      if (!drag.frame) track();
    }
  };
  list.onpointercancel=list.onlostpointercapture=list.onpointerup=e=>{
    if (!drag || e.pointerId!==drag.id) return;
    const {from,to,frame}=drag;
    drag=null;
    cancelAnimationFrame(frame);
    list.children[from].classList.remove('moving');
    list.children[to].classList.remove('before','after');
    if (e.type==='pointerup' && frame) move(from,target(e.clientY));
  };
  reset.onclick=()=>{
    if (drag) return;
    items.splice(0,items.length,...original);
    draw();
    list.scrollTop=0;
    $('#orderStatus').textContent=L('Original order restored.','पहले वाला क्रम वापस आ गया।');
  };
  save.onclick=async()=>{
    if (editor.inert || drag || !O || token!==ui.pin) return;
    editor.inert=true;
    try { await manageWebsite(save,{action:'serviceOrder',previous,ids:ids()}); }
    finally { editor.inert=false; }
  };
  draw();
  $('#modal .box').scrollTop=0;
  list.querySelector('button:enabled')?.focus({preventScroll:true});
}
// Print prices have their own box on the Services page, so they are easy to find and change.
function printCard() {
  const s = O.cfg.services.find(x => x.print);
  return `<div class="card" id="printCard"><div class="row sp"><div><h3>${L('Print service', 'प्रिंट सेवा')}</h3><p class="muted small">${s ? [['bw', 'Black and white', 'ब्लैक एंड व्हाइट'], ['colour', 'Colour', 'रंगीन'], ['photo', 'Photo print', 'फोटो प्रिंट']].filter(x => s.print[x[0]] > 0).map(([k, en, hi]) => `${L(en, hi)} <b>${rupee(s.print[k])}</b>`).join(' · ') + ' ' + L('per page', 'प्रति पेज') + (s.active ? '' : ' · ' + L('hidden from customers', 'ग्राहकों से छिपी')) : L('Customers upload files, pay an advance and collect the prints from the shop. It shows on the website after you save your prices.', 'ग्राहक फ़ाइलें भेजते हैं, अग्रिम देते हैं और प्रिंट दुकान से लेते हैं। कीमतें सेव करने के बाद यह वेबसाइट पर दिखेगी।')}</p></div><button class="${s ? '' : 'pri'}" data-act="editSvc" data-arg="${s ? esc(s.id) : '+print'}">${s ? L('Change prices', 'कीमतें बदलें') : L('Set print prices', 'प्रिंट की कीमतें लिखें')}</button></div></div>`;
}
function vServices() {
  return `<section class="band"><div class="wrap">${onav()}<div class="pagehead row sp"><div><h1>${L('Services', 'सेवाएँ')}</h1><p class="muted">${L('What customers can choose, with your fee and the documents needed.', 'ग्राहक क्या चुन सकते हैं, आपके शुल्क और ज़रूरी दस्तावेज़ों के साथ।')}</p></div><div class="row">${O.cfg.services.length>1 ? `<button data-act="orderServices">⇅ ${L('Reorder services','सेवाओं का क्रम बदलें')}</button>` : ''}${categoryButton()}<button class="pri" data-act="editSvc" data-arg="">+ ${L('Add service', 'सेवा जोड़ें')}</button></div></div>${printCard()}<div class="card">
  ${categoryPanel()}<table class="stack"><thead><tr><th>${L('Service', 'सेवा')}</th><th>${L('Fee', 'शुल्क')}</th><th>${L('Documents', 'दस्तावेज़')}</th><th>${L('Shown', 'दिख रही')}</th></tr></thead><tbody>${O.cfg.services.map(s => `<tr class="click" data-act="editSvc" data-arg="${esc(s.id)}" tabindex="0"><td><b>${esc(s.en)}</b><br><span class="muted small">${esc(s.hi)}</span></td><td>${rupee(s.fee)}${s.print ? '+' : ''}</td><td>${s.print ? L('Any files, up to 20', 'कोई भी फ़ाइल, 20 तक') : `${s.docs.length} ${L('total', 'कुल')}<br><small>${documentCounts(s)}</small>`}</td><td>${s.active ? L('Yes', 'हाँ') : L('Hidden', 'छिपी')}</td></tr>`).join('')}</tbody></table></div></div></section>`;
}
function vOSvc() {
  const s = serviceDraft;
  if (!s) return vServices();
  return `<section class="band"><div class="wrap">${onav()}<button class="sm" data-act="ov" data-arg="services">← ${L('All services', 'सभी सेवाएँ')}</button><div class="card" id="serviceEditor" ${savingServices.has(s)?'inert aria-busy="true"':''} data-id="${esc(s.id)}" style="margin-top:14px"><div class="row sp"><h3>${s.id ? L('Edit service', 'सेवा बदलें') : L('New service', 'नई सेवा')}</h3>${s.id ? `<button class="sm" data-act="duplicateSvc">${L('Duplicate service','सेवा की कॉपी बनाएँ')}</button>` : ''}</div>
  <div class="two"><div><label for="sen">${L('Name in English', 'अंग्रेज़ी में नाम')}</label><input id="sen" maxlength="120" value="${esc(s.en)}"></div><div><label for="shi">${L('Name in Hindi', 'हिंदी में नाम')}</label><input id="shi" maxlength="120" value="${esc(s.hi)}"></div></div>
  <div class="two"><div>${s.print ? `<p class="lab">${L('Your print prices (₹ per page)', 'आपके प्रिंट की कीमतें (₹ प्रति पेज)')}</p><div style="display:flex;gap:10px;flex-wrap:wrap">${[['bw','Black and white','ब्लैक एंड व्हाइट'],['colour','Colour','रंगीन'],['photo','Photo print','फोटो प्रिंट']].map(([k,en,hi])=>`<div style="flex:1 1 110px"><label for="pr${k}">${L(en,hi)}</label><input id="pr${k}" inputmode="decimal" value="${esc(s.print[k] || '')}"></div>`).join('')}</div><p class="muted small">${L('Leave a price empty if you do not offer that print.', 'जो प्रिंट नहीं देते उसकी कीमत खाली छोड़ें।')}</p>` : `<label for="sfee">${L('Service fee (₹)', 'सेवा शुल्क (₹)')}</label><input id="sfee" inputmode="decimal" value="${esc(s.fee)}">`}</div><div><label class="chk" style="margin-top:44px"><input type="checkbox" id="sact" ${s.active ? 'checked' : ''}><span>${L('Show to customers', 'ग्राहकों को दिखाएँ')}</span></label></div></div>
  <label for="sadv">${s.print ? L('Advance before printing (₹)', 'प्रिंट से पहले अग्रिम (₹)') : L('Advance before filling the form (₹)', 'फॉर्म भरने से पहले अग्रिम (₹)')}</label><input id="sadv" inputmode="decimal" value="${esc(s.adv ?? '')}" placeholder="${L('Empty = ', 'खाली = ')}${esc(O.cfg.shop.adv ?? 0)}% ${s.print ? L('of the total', 'कुल राशि का') : L('of the fee', 'सेवा शुल्क का')}"><p class="muted small">${L('Leave empty to use the percentage from Settings. Write 0 for no advance on this service.', 'खाली छोड़ें तो सेटिंग्स वाला प्रतिशत लगेगा। इस सेवा पर अग्रिम न लेना हो तो 0 लिखें।')}</p>
  <div class="row sp"><label for="scat">${L('Category', 'श्रेणी')}</label>${categoryButton()}</div>
  <select id="scat">${categoryOptions(s.cat)}</select>
  ${s.print ? '' : `<h3 style="margin-top:24px">${L('Documents needed','ज़रूरी दस्तावेज़')}</h3>
  <p class="small muted">${L('Add up to 20 documents. Drag the handle or use the arrows to reorder. Uncheck Required for optional uploads.','20 तक दस्तावेज़ जोड़ें। क्रम बदलने के लिए खींचें या तीर दबाएँ। वैकल्पिक दस्तावेज़ के लिए ज़रूरी से टिक हटाएँ।')}</p>
  <div id="docBuilder">${editorRows()}</div>
  <button id="addDoc" data-act="addDoc" ${s.docs.length>=20?'disabled':''}>+ ${L('Add document','दस्तावेज़ जोड़ें')}</button>
  <label for="sfields">${L('Form details to show customer for checking, one per line', 'ग्राहक को जाँच के लिए दिखने वाली जानकारी, हर लाइन में एक')}</label><textarea id="sfields" rows="6">${esc(s.fields.join('\n'))}</textarea>`}
  <p></p><div class="row"><button data-act="previewSvc">${L('Customer preview','ग्राहक प्रीव्यू')}</button><button class="pri" data-act="saveSvc"  data-arg="${esc(s.id)}">${L('Save', 'सेव करें')}</button>${s.id ? `<button class="bad" data-act="delSvc" data-arg="${esc(s.id)}">${L('Delete', 'हटाएँ')}</button>` : ''}</div></div></div></section>`;
}
function vUpdates() {
  const eu = ui.editUp ? O.cfg.updates.find(u => String(u.id) === String(ui.editUp)) : null;
  return `<section class="band"><div class="wrap">${onav()}<div class="pagehead"><h1>${L('Updates and last dates', 'सूचनाएँ और आखिरी तारीखें')}</h1><p class="muted">${L('News and deadlines shown to customers on the home page.', 'होम पेज पर ग्राहकों को दिखने वाली खबरें और आखिरी तारीखें।')}</p><button data-act="editContent">${L('Edit homepage and help','होम पेज और सहायता बदलें')}</button></div><div class="two"><div class="card"><h3>${ui.editUp ? L('Edit update', 'सूचना बदलें') : L('Post an update', 'सूचना डालें')}</h3><p class="muted small">${L('Shown at the top of the customer page. Latest 3 are shown.', 'ग्राहक पेज के ऊपर दिखेगी। नई 3 सूचनाएँ दिखती हैं।')}</p><label for="uen">English</label><textarea id="uen">${esc(eu ? eu.en : '')}</textarea><label for="uhi">हिंदी (${L('optional', 'वैकल्पिक')})</label><textarea id="uhi">${esc(eu ? eu.hi : '')}</textarea><p></p><div class="row"><button class="pri" data-act="addUp">${eu ? L('Save changes', 'बदलाव सेव करें') : L('Post', 'डालें')}</button>${eu ? `<button data-act="cancelUp">${L('Cancel', 'रद्द करें')}</button>` : ''}</div></div>
  <div class="col"><div class="card"><h3>${L('Current updates', 'मौजूदा सूचनाएँ')}</h3>${O.cfg.updates.length ? O.cfg.updates.map(u => `<div class="doc"><div class="n"><b>${esc(u.date)}</b><br>${esc(u.en)}${u.hi ? `<br><span class="muted">${esc(u.hi)}</span>` : ''}</div><div class="row"><button class="sm" data-act="editUp" data-arg="${esc(u.id)}">${L('Edit', 'बदलें')}</button><button class="sm bad" data-act="delUp" data-arg="${esc(u.id)}">${L('Remove', 'हटाएँ')}</button></div></div>`).join('') : `<p class="muted">${L('No updates.', 'कोई सूचना नहीं।')}</p>`}</div>${datesCard()}</div></div></div></section>`;
}
function vSettings() {
  const sh = O.cfg.shop, hr = sh.hours || { on: false, open: '10:00', close: '19:00', days: [1, 2, 3, 4, 5, 6], msg: '' }, vs = sh.visits || { on: false, slot: 30, per: 2, ahead: 7 };
  const f = (id, k, lab, extra = '') => `<label for="${id}">${lab}</label><input id="${id}" value="${esc(sh[k])}" ${extra}>`;
  const sel = (id, lab, opts, cur) => `<div><label for="${id}">${lab}</label><select id="${id}">${opts.map(([v, t]) => `<option value="${v}" ${String(v) === String(cur) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
  const sec = (icn, title, sub, body) => `<div class="card set"><div class="sethead">${ic(icn)}<div><h3>${title}</h3>${sub ? `<p class="muted small">${sub}</p>` : ''}</div></div>${body}</div>`;
  return `<section class="band"><div class="wrap">${onav()}<div class="pagehead"><h1>${L('Settings', 'सेटिंग्स')}</h1><p class="muted">${L('Changes show on the website after you press Save settings at the bottom.', 'नीचे सेटिंग्स सेव करें दबाने के बाद बदलाव वेबसाइट पर दिखेंगे।')}</p></div>
  <div class="two">
  ${sec('home', L('Shop', 'दुकान'), '', f('gname', 'name', L('Shop name', 'दुकान का नाम')) + f('gsub', 'sub', L('Second line', 'दूसरी लाइन')) + f('gaddr', 'addr', L('Address', 'पता')) + f('gphone', 'phone', L('Phone / WhatsApp number', 'फ़ोन / WhatsApp नंबर'), 'inputmode="tel"'))}
  ${sec('lock', L('Payments and login', 'भुगतान और लॉगिन'), '', f('gupi', 'upi', L('Your UPI ID (for the QR code)', 'आपकी UPI ID (QR कोड के लिए)'), 'placeholder="name@bank" autocomplete="off"') + `<p class="muted small">${L('Customers see a QR for this UPI ID with the exact amount. Double-check it.', 'ग्राहकों को इसी UPI ID का QR सही राशि के साथ दिखेगा। ध्यान से जाँचें।')}</p>
  <label for="gadv">${L('Advance before filling the form (% of the service fee)', 'फॉर्म भरने से पहले अग्रिम (सेवा शुल्क का %)')}</label><input id="gadv" inputmode="decimal" value="${esc(sh.adv ?? 0)}"><p class="muted small">${L('0 = no advance. You can set a different amount for each service in Services.', '0 = अग्रिम नहीं। हर सेवा के लिए अलग राशि सेवाएँ पेज पर रख सकते हैं।')}</p>
  <label for="gpin">${L('New owner PIN (leave empty to keep)', 'नया संचालक PIN (खाली छोड़ें तो वही रहेगा)')}</label><input id="gpin" type="password" autocomplete="new-password" placeholder="${L('8 to 32 characters', '8 से 32 अक्षर')}"><label for="gcur">${L('Current PIN (needed only to change the PIN)', 'मौजूदा PIN (केवल PIN बदलने के लिए)')}</label><input id="gcur" type="password" autocomplete="current-password"><p class="muted small">${L('Changing the PIN logs out every other device.', 'PIN बदलने पर बाकी सभी डिवाइस से लॉग आउट हो जाएगा।')}</p>`)}
  ${sec('track', L('Shop hours', 'दुकान का समय'), L('Indian time. Used for the "shop closed" message in chat and for visit times.', 'भारतीय समय। चैट में "दुकान बंद" संदेश और विज़िट के समय के लिए।'), `
  <div class="two tight"><div><label for="hopen">${L('Opens at', 'खुलने का समय')}</label><input id="hopen" type="time" value="${esc(hr.open)}"></div><div><label for="hclose">${L('Closes at', 'बंद होने का समय')}</label><input id="hclose" type="time" value="${esc(hr.close)}"></div></div>
  <p class="lab">${L('Open on', 'खुले रहने के दिन')}</p><div class="daypick">${DAYN.map((d, i) => `<label><input type="checkbox" data-day="${i}" ${hr.days.includes(i) ? 'checked' : ''}><span>${L(...d)}</span></label>`).join('')}</div>
  <label class="chk" style="margin-top:14px"><input type="checkbox" id="hon" ${hr.on ? 'checked' : ''}><span>${L('Show a "shop closed" message in chat outside these hours', 'इस समय के बाहर चैट में "दुकान बंद" संदेश दिखाएँ')}</span></label>
  <label for="hmsg">${L('Your own closed message (optional)', 'बंद होने पर आपका अपना संदेश (वैकल्पिक)')}</label><textarea id="hmsg" maxlength="200" rows="2" placeholder="${L('You can still leave a message. The owner will reply after the shop opens.', 'आप संदेश छोड़ सकते हैं। दुकान खुलने के बाद संचालक जवाब देंगे।')}">${esc(hr.msg)}</textarea>`)}
  ${sec('cal', L('Visit booking', 'विज़िट बुकिंग'), L('Customers pick a time to come to the shop, inside your shop hours. You see bookings under Visits.', 'ग्राहक दुकान के समय में आने का समय चुनते हैं। बुकिंग विज़िट में दिखती हैं।'), `
  <label class="chk"><input type="checkbox" id="von" ${vs.on ? 'checked' : ''}><span>${L('Let customers book a visit', 'ग्राहकों को विज़िट बुक करने दें')}</span></label>
  <div class="three">${sel('vslot', L('Each visit', 'हर विज़िट'), [[15, '15 min'], [20, '20 min'], [30, '30 min'], [60, '1 hour']], vs.slot)}${sel('vper', L('People at a time', 'एक समय में लोग'), [1, 2, 3, 4, 5, 6, 8, 10].map(n => [n, String(n)]), vs.per)}${sel('vahead', L('Book up to', 'कितने दिन आगे'), [[3, L('3 days', '3 दिन')], [7, L('7 days', '7 दिन')], [14, L('14 days', '14 दिन')], [30, L('30 days', '30 दिन')]], vs.ahead)}</div>`)}
  ${(API || DEMO) ? sec('app', L('Owner app and phone alerts', 'संचालक ऐप और फ़ोन अलर्ट'), '', ownerAppSec()) : ''}
  ${sec('chat', L('Chat and email alerts', 'चैट और ईमेल अलर्ट'), '', `
  <label class="chk"><input type="checkbox" id="gmail" ${sh.chatEmail !== false ? 'checked' : ''}><span>${L('Email me about new requests, payments, chat messages and visit bookings', 'नए आवेदन, भुगतान, चैट संदेश और विज़िट बुकिंग पर मुझे ईमेल भेजें')}</span></label>
  <p class="muted small">${L('Goes to', 'ईमेल जाएगा')}: ${esc(O.cfg.mailTo || L('the shop Google account', 'दुकान का Google खाता'))}. ${L('At most one email per chat every 30 minutes.', 'हर चैट के लिए 30 मिनट में ज़्यादा से ज़्यादा एक ईमेल।')}</p>
  <button class="sm" data-act="testMail">${L('Send a test email', 'जाँच ईमेल भेजें')}</button>`)}
  ${sec('star', L('Google reviews', 'Google रिव्यू'), L('When a job is done, the customer sees a "Rate us on Google" button. It is also added to the WhatsApp message and to your quick replies.', 'काम पूरा होने पर ग्राहक को "Google पर रेटिंग दें" बटन दिखता है। यह WhatsApp संदेश और तुरंत जवाब में भी जुड़ जाता है।'), `
  <label for="grev">${L('Your Google review link', 'आपका Google रिव्यू लिंक')}</label><input id="grev" value="${esc(sh.review || '')}" placeholder="https://g.page/r/..." inputmode="url" autocomplete="off">
  <p class="muted small">${L('To get it: open your shop on Google Maps or your Google Business Profile, choose "Ask for reviews" or "Share review form", and copy the link. Leave empty to hide the button.', 'लिंक पाने के लिए: Google Maps या Google Business Profile में अपनी दुकान खोलें, "Ask for reviews" या "Share review form" चुनें और लिंक कॉपी करें। खाली छोड़ें तो बटन नहीं दिखेगा।')}</p>`)}
  </div>
  ${sec('lock', DEMO ? 'Google Drive (demo)' : 'Google Drive', L('Review staff access, folder sharing, storage and automatic cleanup.', 'स्टाफ की पहुँच, फ़ोल्डर, खाली जगह और सफ़ाई जाँचें।'), `<button data-act="driveCheck">${L('Check Drive and manage staff','Drive जाँचें और स्टाफ प्रबंधित करें')}</button>`)}
  ${sec('track', L('Website speed', 'वेबसाइट की गति'), L('Anonymous homepage samples from the last seven reporting days, including slow visits.', 'पिछले सात दिनों के गुमनाम होमपेज आँकड़े और धीमी विज़िट।'), `<button data-act="speedReport">${L('View last 7 days','पिछले 7 दिन देखें')}</button>`)}
  ${sec('list', L('Owner activity', 'संचालक गतिविधि'), L('Every login, wrong PIN and change is recorded. If you see something you did not do, change your PIN and your Google password.', 'हर लॉगिन, गलत PIN और बदलाव यहाँ दर्ज होता है। अगर कुछ ऐसा दिखे जो आपने नहीं किया, तो PIN और Google पासवर्ड बदलें।'), (O.log || []).length ? `<ul class="log">${O.log.slice(0, 20).map(l => `<li>${esc(fmt(l.t))}: <b>${esc(l.what)}</b> <span class="small">(${esc(l.who)})</span></li>`).join('')}</ul>` : `<p class="muted">${L('Nothing yet.', 'अभी कुछ नहीं।')}</p>`)}
  <div class="savebar"><button class="pri big" data-act="saveSet">${L('Save settings', 'सेटिंग्स सेव करें')}</button><button data-act="logout">${ic('out')}${L('Log out', 'लॉग आउट')}</button>${DEMO ? `<button class="bad" data-act="reset">${L('Reset demo data', 'डेमो डेटा रीसेट करें')}</button>` : ''}</div></div></section>`;
}

// @owner-end
/* ---------- render ---------- */
let sigPad = null, mPad = null;
// Keep correction files independent of the pinned new application.
let uncertainChange = null, savingChange = null;
let attachmentScope = '', corrections = new Map(), proofRead = 0;
const requestScope = () => ui.role === 'customer' && ui.view === 'track' && R
  ? JSON.stringify([R.id, R.rev, R.status]) : '';
function bindAttachments() {
  const scope = requestScope();
  if (scope === attachmentScope) return;
  attachmentScope = scope;
  uncertainChange = savingChange = null;
  reading.clear();
  corrections = new Map();
  payProof = null;
  proofRead++;
}
function correctionLabel(i) {
  return (R.svcDocs || svcById(R.svc)?.docs || [])[i]?.en;
}
function selectedDoc(i) {
  return ui.view === 'track' ? corrections.get(correctionLabel(i)) : pending[i];
}
function selectDoc(i, file) {
  reading.delete(String(i));
  if (ui.view === 'track') corrections.set(correctionLabel(i), file);
  else pending[i] = file;
}
let payProof = null;   // payment screenshot chosen by the customer, not sent yet
function render(restoreDraft = true) {
// @owner-begin
  if (ui.view !== 'osvc' || ui.role !== 'owner' || !ui.pin || !O) serviceDraft = null;
  else if ($('#serviceEditor')?.dataset.id === serviceDraft?.id) captureService();
// @owner-end
  if (ui.view !== 'service' && pinnedService) clearDraft();
  bindAttachments();
  top();
  if (!P) return;
  let h;
  ownerApp(ui.role === 'owner');
// @owner-begin
  if (ui.role === 'owner') h = !ui.pin || !O ? vLogin() : ({ reqs: vReqs, oreq: vOReq, services: vServices, osvc: vOSvc, updates: vUpdates, settings: vSettings, chats: vChats, visits: vVisits }[ui.view] || vReqs)();
  else
// @owner-end
    h = ({ home: vHome, service: vService, track: vTrack, help: vHelp, visit: vVisit }[ui.view] || vHome)();
  $('#app').innerHTML = h;
  if (ui.view==='home') homeContent();
  lockDraft();
  document.body.classList.toggle('owner', ui.role === 'owner' && !!ui.pin && !!O);
  document.body.classList.toggle('hasbar', ui.role === 'customer' && ui.view === 'service');
  sigPad = null; const c = $('#sig'); if (c) sigPad = pad(c);
// @owner-begin
  if (ui.role !== 'owner') {
    if (access && !O) ui.pin = '';
    access = accessError = opening = null;
  }
  else if (!ui.pin || !O) paintAccess();
  else if (ui.view === 'reqs') paintOpening();
  if (ui.view === 'oreq' && writingRequest && writingRequest === OR) lockRequest(true);
  if (restoreDraft && ui.role === 'owner' && ui.view === 'oreq') applyDraft();
// @owner-end
  if (!ui.pin) OC = null;
  paintChat(); toBottom('#omsgs'); setTitle();
}
// re-draw the page but keep what the person already typed or ticked (used after adding a photo or signature)
function renderKeep() {
  const keep = {}; document.querySelectorAll('#app input[id], #app textarea[id], #app select[id]').forEach(i => { if (i.type !== 'file') keep[i.id] = i.type === 'checkbox' ? i.checked : i.value; });
  const y = window.scrollY;
  const ink = sigPad?.has() && $('#sig'), issue = $('#issueBox')?.hidden === false;
  render();
  if (ink && sigPad) sigPad.restore(ink);
  if (issue && $('#issueBox')) $('#issueBox').hidden = false;
  for (const id in keep) { const i = document.getElementById(id); if (!i || i.type === 'file') continue; if (i.type === 'checkbox') i.checked = keep[id]; else i.value = keep[id]; }
  if (earlyUpload) updateEarly();
  window.scrollTo(0, y);
}
const go = (v, extra = {}, replace) => {
  trackingEpoch++;
// @owner-begin
  opening = null;
  if (ui.view === 'oreq' && v !== 'oreq') clearDocs();
// @owner-end
  if ($('#modal').classList.contains('on')) { $('#modal').classList.remove('on'); mPad = null; if (HIST && history.state && history.state.m) replace = true; } Object.assign(ui, extra, { view: v }); $('#toast').classList.remove('on'); render(); window.scrollTo(0, 0); pushView(replace); };
/* Phone Back button and page refresh: each customer page has its own address (#svc=..., #req=..., #help, #visit).
   Only on sugamseva.com and the demo; the Google Apps Script page does not use this. */
const HIST = !!(API || DEMO);
let sending = false, lockedDraft = -1;
function lockDraft() {
  if (ui.view !== 'service' || draftId !== lockedDraft) return;
  for (const el of document.querySelectorAll('#app input,#app textarea,#app .docrow button,#app [data-act="submitReq"],#app [data-act="earlyUpload"]')) {
    el.disabled = true;
    if (el.dataset.act === 'submitReq') el.textContent = L('Sending…','भेज रहे हैं…');
  }
}
const keepCur = () => { try { sessionStorage.setItem('ss-cur', JSON.stringify({ id: R.id, m: RM, k: RK })); } catch (e) {} };
const viewHash = () => ui.role === 'owner' && API ? '#owner' : ui.role !== 'customer' ? '' : ui.view === 'service' && ui.svc ? '#svc=' + ui.svc : ui.view === 'track' && R ? '#req=' + R.id : ['help', 'visit'].includes(ui.view) ? '#' + ui.view : '';
const pushView = replace => { if (!HIST) return; const h = viewHash(); if ((location.hash || '') !== h) try { history[replace ? 'replaceState' : 'pushState'](null, '', h || location.pathname + location.search); } catch (e) {} };
let catalogueLoading = false, catalogueFailed = false, pendingLink = '';
const fromHash = async () => {
  const epoch = ++trackingEpoch;
  pendingLink = '';
  let h = location.hash || '';
  try { h = decodeURIComponent(h); } catch (e) { h = '#invalid'; }
  if (h === '#owner') { if (API && ui.role !== 'owner') ownerResume(); return; } let v = 'home', extra = {};
  if (h.startsWith('#svc=') && P && P.services.some(s => s.id === h.slice(5))) { v = 'service'; pinService(h.slice(5)); extra.svc = h.slice(5); }
  else if (h.startsWith('#req=')) {
    const id = h.slice(5);
    if (!R || R.id !== id || R.status === 'signed' || R.adv?.state === 'due') {
      let c = R?.id === id ? { id, m: RM, k: RK } : null;
      if (!c) try { c = JSON.parse(sessionStorage.getItem('ss-cur') || 'null'); } catch (e) {}
      if (c?.id !== id) {
        const m = ui.mine.find(x => x.id === id);
        c = m && { id, m: m.mobile, k: m.key };
      }
      if (c) {
        if (!views.tracking) trackingBody();
        const route = location.hash;
        try {
          const next = await call('getRequest', c.id, c.m, c.k || '');
          if (epoch !== trackingEpoch || location.hash !== route) return;
          R = next; RM = c.m; RK = c.k || '';
        } catch (e) {
          if (epoch !== trackingEpoch || location.hash !== route) return;
          R = null;
        }
      }
    }
    if (R && R.id === id) v = 'track';
  } else if (h === '#visit') {
    v = 'visit';
    startBooking();
  } else if (h === '#help') v = 'help';
  else if (h.startsWith('#svc=') && catalogueLoading) pendingLink = location.hash;
  else if (h.startsWith('#svc=') && P) toast(L('This service is not available right now.', 'यह सेवा अभी उपलब्ध नहीं है।'));
  Object.assign(ui, extra, { role: 'customer', view: v }); render(); if (v === 'home' && h && !pendingLink) pushView(true); window.scrollTo(0, 0);
};
function dirtyApplication() {
  return ui.view === 'service' && (reading.size || payProof || Object.keys(pending).length ||
    ['cn','cm','cnote','utr'].some(id=>$('#'+id)?.value.trim()) || $('#cok')?.checked);
}
function canLeaveApplication() {
  return !dirtyApplication() || window.confirm(sending && lockedDraft === draftId
    ? L('Leave while sending? Stay here to get your code. If you leave, check with the shop before resending.', 'भेजते समय बाहर जाएँ? कोड पाने के लिए यहीं रहें। बाहर जाने पर दोबारा भेजने से पहले दुकान से पूछें।')
    : L('Discard this unfinished form and its selected files?', 'यह अधूरा फ़ॉर्म और चुनी हुई फ़ाइलें हटा दें?'));
}
if (HIST) window.addEventListener('popstate', () => { if (skipPop) { skipPop = false; return; } if ($('#modal').classList.contains('on')) { $('#modal').classList.remove('on'); mPad = null; return; } if (ui.role === 'customer') {
    if (dirtyApplication() && (location.hash === viewHash() || !canLeaveApplication())) {
      pushView(false);
      return;
    }
    fromHash();
  }
});
// leaving the page while documents are chosen but not sent: ask first
window.addEventListener('beforeunload', e => { if (dirtyApplication()) { e.preventDefault(); e.returnValue = ''; } });
function openModal(title, html) { if (HIST && ui.role === 'customer' && !$('#modal').classList.contains('on')) try { history.pushState({ m: 1 }, '', location.href); } catch (e) {} $('#modal [data-act="closeModal"]').textContent = L('Close', 'बंद करें'); $('#mt').textContent = title; $('#mb').innerHTML = html; $('#modal').classList.add('on'); }

/* ---------- actions ---------- */
const val = id => ($('#' + id)?.value || '').trim();
// mobile typed as "98290 12345", "+91 98290 12345" or "098290..." -> 10 digits
const mob = v => { const d = String(v || '').replace(/\D/g, ''); return d.length > 10 ? d.slice(-10) : d; };
// request number typed as "1001", "mc1001" or "MC 1001" -> "MC-1001"
const rid = v => { const x = String(v || '').toUpperCase().replace(/[\s_]/g, ''); const m = x.match(/^(?:MC-?)?(\d+)$/); return m ? 'MC-' + m[1] : x; };
const remember = r => { ui.mine = [{ id: r.id, key: r.key || RK, mobile: r.mobile, name: r.name, svcName: r.svcName }, ...ui.mine.filter(m => m.id !== r.id)]; saveUi(); };
// Speed: the whole dashboard comes in one call (ownerBoot). Older Google script: four calls at once, as before.
function validCatalogue(c) {
  const str = x => typeof x === 'string';
  const named = x => x && str(x.en) && (x.hi == null || str(x.hi));
  const list = (a, fn) => Array.isArray(a) && a.every(fn);
  const h = c?.shop?.hours;
  return str(c?.shop?.name) && ['phone','sub','addr','review','upi'].every(k => c.shop[k] == null || str(c.shop[k])) &&
    (!h || (str(h.open) && str(h.close) && list(h.days, d => Number.isInteger(d) && d >= 0 && d <= 6))) &&
    (!c.categories || list(c.categories, x=>named(x) && str(x.id))) &&
    list(c.services, s => named(s) && str(s.id) && Number.isFinite(s.fee) &&
      list(s.docs, named) && list(s.fields, str)) &&
    list(c.updates, u => named(u) && (u.date == null || str(u.date))) &&
    list(c.dates, d => named(d) && str(d.date) && /^\d{4}-\d{2}-\d{2}$/.test(d.date));
}
const PKEY = 'ss-pub', PTIME = 'ss-pub-at';
function recentCatalogue() {
  try {
    const at = Number(localStorage.getItem(PTIME)), now = Date.now();
    const day = t => Math.floor((t + 19800000) / 86400000);
    if (at > 0 && at <= now && now - at < 300000 && day(at) === day(now)) {
      const data = JSON.parse(localStorage.getItem(PKEY));
      if (validCatalogue(data)) return data;
    }
  } catch (e) {}
}
let publicFlight, liveCatalogue, feeCheck;
function sharedCatalogue() {
  if (!publicFlight) publicFlight = refreshCatalogue().finally(() => { publicFlight = null; });
  return publicFlight;
}
async function refreshCatalogue() {
  const refresh = async () => {
    liveCatalogue = Promise.resolve(qcall('getPublic')).finally(() => { liveCatalogue = null; });
    const check={start:Date.now(),promise:liveCatalogue};
    const result = await liveCatalogue;
    if (validCatalogue(result)) { feeCheck=check; cachePublic(JSON.stringify(result)); }
    return result;
  };
  const locks = navigator.locks;
  if (!locks?.request) return recentCatalogue() || refresh();
  let entered = false;
  const inside = async waited => {
    entered = true;
    let cached = recentCatalogue();
    // A lock may transfer before another renderer sees the storage update.
    if (!cached && waited) {
      await new Promise(resolve => {
        const finish = () => { clearTimeout(timer); window.removeEventListener('storage', changed); resolve(); };
        const changed = e => { if (e.key === PTIME) finish(); };
        const timer = setTimeout(finish, 80);
        window.addEventListener('storage', changed);
        if (recentCatalogue()) finish();
      });
      cached = recentCatalogue();
    }
    if (cached) { timing?.cacheHit(); return cached; }
    return refresh();
  };
  try {
    const name = 'ss-public-refresh';
    return await locks.request(name, { ifAvailable:true }, lock =>
      lock ? inside(false) : locks.request(name, () => inside(true)));
  } catch (e) {
    if (entered) throw e;
    return refresh();
  }
}
function cachePublic(json) {
  if (API) try {
    localStorage.setItem(PKEY, json);
    localStorage.setItem(PTIME, String(Date.now()));
  } catch (e) {}
}
// @owner-begin
const refreshPub = () => {
  if (API) try { localStorage.removeItem(PTIME); } catch (e) {}
  return qcall('getPublic').then(p => { P = p; cachePublic(JSON.stringify(p)); }).catch(() => {});
};
function driveWarning(token,h) {
  if(!O || token!==ui.pin) return;
  O.driveWarning=!(h.folder && h.sheet && h.space && h.worker);
  if($('#driveWarn')) $('#driveWarn').style.display=O.driveWarning?'block':'none';
}
const loadOwner = async (q) => {
  const token = ui.pin, c = q ? qcall : call; let b;
  try { b = await c('ownerBoot', ui.pin); }
  catch (e) { if (!isOld(e)) throw e; const [list, cfg, chats, visits] = await Promise.all([c('ownerList', ui.pin), c('ownerCfg', ui.pin), c('ownerChats', ui.pin), c('ownerVisits', ui.pin)]); b = { list, cfg, chats, visits }; }
  if (!token || token !== ui.pin) return;
  const first=!O;
  O = Object.assign({ log: O && O.log, driveWarning:O?.driveWarning }, b);
  if(first && !DEMO) qcall('ownerDrive',token).then(h=>driveWarning(token,h)).catch(()=>driveWarning(token,{}));
  knownIds = new Set(O.list.map(r => r.id)); saveOwn();
};
let knownIds = null;
// The owner login stays in this browser tab (not other tabs, gone when the tab is closed), so refreshing the page
// does not ask for Google sign-in and the PIN again. The server still ends it after 15 minutes without use.
const OKEY = KP + 'ss-own';
const saveOwn = () => { try { if (ui.pin) sessionStorage.setItem(OKEY, JSON.stringify({ t: ui.pin, g: GID })); else sessionStorage.removeItem(OKEY); } catch (e) {} };
const ownerResume = async () => {
  if (access) return;
  const job = access = {step:'account',resume:true};
  ui.role = 'owner';
  render();
  let s = null; try { s = JSON.parse(sessionStorage.getItem(OKEY) || 'null'); } catch (e) {}
  // remembered phone (installed owner app): get a new login without Google sign-in or PIN
  await devBackup();
  if (access !== job) return;
  if (!(s && s.t) && DEV) { try { const t = await call('ownerDevLogin'); s = { t, g: '' }; } catch (e) { if (/NOTOWNER|GWRONG/.test(String(e && e.message || e))) setDev(''); } }
  if (access !== job) return;
  if (s && s.t) {
    ui.role = 'owner'; ui.pin = s.t; GID = s.g || ''; ui.ost = { isOwner: true, hasPin: true };
    job.step = 'dashboard';
    paintAccess();
    try { await loadOwner(); seen = Date.now(); } catch (e) {
      if (access !== job) return;
      const m = String(e && e.message || e); ui.pin = ''; O = null;
      accessError = ['Could not restore the dashboard. Sign in again.', 'डैशबोर्ड फिर नहीं खुला। दोबारा लॉगिन करें।'];
      // only a real "logged out" answer forgets the saved login; a network problem keeps it for the next try
      if (/SESSION|NOTOWNER|GWRONG|PIN/.test(m)) { if (!/SESSION|PIN/.test(m)) GID = ''; saveOwn(); } else { const g = GID; GID = ''; fail(e); GID = g; }
    }
  }
  if (access !== job) return;
  access = null;
  A.role('owner');
};
const ownerErr = e => { if (e && e.message === 'STALE') return; const k = fail(e); if (k === 'PIN' || k === 'NOTOWNER' || k === 'SESSION') { clearDocs(); ui.pin = ''; O = null; OR = null; OC = null; if (k === 'NOTOWNER') { GID = ''; setDev(''); ui.ost = { isOwner: false, hasPin: true }; } saveOwn(); render(); } return k; };
// @owner-end
// A retry in this tab reuses its token. Never persist file contents in browser storage.
const retryKey = KP + 'ss-submission';
let attempt = null;
const hexBytes = data => Array.from(data, b => b.toString(16).padStart(2, '0')).join('');
let visitAttempt, bookingBusy = false;
function savedVisitAttempt() {
  try {
    const item = JSON.parse(sessionStorage.getItem(visitRetryKey));
    const valid = x => /^[a-f0-9]{32}$/.test(x?.token) && /^[a-f0-9]{64}$/.test(x?.digest);
    if (valid(item)) return { token:item.token, digest:item.digest, quiet:item.quiet === true,
      older:Array.isArray(item.older) ? item.older.filter(valid) : [] };
  } catch (e) {}
  return null;
}
function pendingVisits() {
  return visitAttempt ? [visitAttempt, ...(visitAttempt.older || [])] : [];
}
const visitRetryKey = KP + 'ss-visit-attempt';
async function bookingToken(details) {
  const text = JSON.stringify(details);
  const digest = crypto.subtle ? hexBytes(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))) : '';
  if (digest && !visitAttempt) visitAttempt = savedVisitAttempt();
  const attempts = pendingVisits();
  const prior = attempts.find(x => digest ? x.digest === digest : x.text === text);
  if (prior) return prior.token;
  const token = hexBytes(crypto.getRandomValues(new Uint8Array(16)));
  const older = attempts.map(({ token, digest, text, quiet }) => ({ token, digest, text, quiet }));
  visitAttempt = digest ? { digest, token, older } : { text, token, older };
  if (digest) try { sessionStorage.setItem(visitRetryKey, JSON.stringify(visitAttempt)); } catch (e) {}
  return token;
}
async function submissionToken(payload, preparedToken) {
  // Translated wording is recorded on the first receipt. Identity uses the consent version.
  const text = JSON.stringify({ ...payload, consentText: undefined, schema: undefined, payment: undefined });
  const digest = crypto.subtle ? hexBytes(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))) : '';
  if (!attempt && digest) try { attempt = JSON.parse(sessionStorage.getItem(retryKey)); } catch (e) {}
  if (attempt && (digest ? attempt.digest === digest : attempt.text === text)) return { token: attempt.token, retry: true };
  const token = preparedToken || hexBytes(crypto.getRandomValues(new Uint8Array(16)));
  attempt = digest ? { digest, token } : { text, token };
  if (digest) try { sessionStorage.setItem(retryKey, JSON.stringify(attempt)); } catch (e) {}
  return { token, retry: false };
}
let earlyUpload;
function checkFee() {
  if (feeCheck && Date.now()-feeCheck.start < 15000) return feeCheck.promise;
  const check = {start:Date.now(),promise:liveCatalogue || qcall('getPublic')};
  feeCheck = check;
  check.promise.catch(()=>{ if (feeCheck===check) feeCheck=null; });
  return check.promise;
}
function updateEarly() {
  return earlyUpload?.update(pinnedService,pending);
}
document.addEventListener('input',e=>{if(e.target.id==='cm' && $('#earlyStatus')) {
  if(earlyUpload) updateEarly();
  if(/^[6-9]\d{9}$/.test(mob(val('cm')))) checkFee();
}});
document.addEventListener('change',e=>{
  if (e.target.id==='cok' && e.target.checked && $('#earlyStatus')) checkFee();
});
const sendApplication = (payload, prepared, progress) => featureTask('files', { payload, L, API, call, isOld, prepared, progress });
// @owner-begin
// A response belongs to the open request and session that initiated it.
let writingRequest = null;
const reviewSnapshot = r => ({ activity: r.activity, keep: !!r.keep, archived: !!r.archived });
function requestSummary(r) {
  return { rev: r.rev, cleanup: r.cleanup, received: r.received ?? (r.pay?.received || 0), adv: r.adv?.state || '', due: r.due ?? r.fee, status: r.status, paid: !!(r.pay && r.pay.ok), payAt: r.pay ? r.pay.at : r.adv?.at || 0,
    fee: r.fee, activity: r.activity, keep: !!r.keep, archived: !!r.archived };
}
function acceptOwnerRequest(updated) {
  OR = updated;
  const summary = { ...requestSummary(updated), payments: updated.payments || updated.pay?.entries || [] };
  O.list = O.list.map(row => row.id === updated.id ? { ...row, ...summary } : row);
}
function requestChanged(open, summary) {
  if (summary.rev != null && open.rev != null && summary.rev !== open.rev) return summary.rev > open.rev;
  if (summary.activity && open.activity && summary.activity < open.activity) return false;
  const old = requestSummary(open);
  return Object.keys(old).some(k => summary[k] !== undefined && old[k] !== summary[k]);
}
function updateMessage(open, updated) {
  const log = updated.log || [], last = log[log.length - 1];
  const customer = last && last.by === 'customer' && last.s === updated.status &&
    log.length > (open.log || []).length && last.t >= (open.activity || 0);
  return customer ? L('The customer updated this request.', 'ग्राहक ने यह आवेदन अपडेट किया।')
    : L('This request was updated.', 'यह आवेदन अपडेट हुआ है।');
}
// Preserve only local edits. Restoring every old value would hide a newer saved fee or form.
function renderRequestUpdate() {
  const key = i => i.dataset.field ? 'field:' + i.dataset.field : i.id;
  const inputs = () => Array.from(document.querySelectorAll('#app .actcard input[id], #app .actcard textarea[id]')).filter(i => i.type !== 'file');
  const edits = new Map(), y = window.scrollY;
  const focus = document.activeElement, expanded = $('#app .ofields:not(#advAsk)')?.open;
  for (const i of inputs()) if (i.value !== i.defaultValue) edits.set(key(i), i.value);
  render(false);
  if (expanded && $('#app .ofields:not(#advAsk)')) $('#app .ofields:not(#advAsk)').open = true;
  for (const i of inputs()) {
    if (edits.has(key(i))) i.value = edits.get(key(i));
    if (focus && focus.id && key(i) === key(focus)) {
      i.focus({ preventScroll: true });
      if (focus.selectionStart != null) i.setSelectionRange(focus.selectionStart, focus.selectionEnd);
    }
  }
  if (edits.size) saveDraft();
  window.scrollTo(0, y);
}
function removeOwnerRequest(id) {
  O.list = O.list.filter(row => row.id !== id);
  OR = null;
  go('reqs');
}
function lockRequest(locked) {
  const controls = document.querySelectorAll('[data-act="oact"],[data-act="delReq"],[data-act="reviewChoice"],#pvf,#rcf');
  for (const el of controls) {
    if (locked && !el.disabled) { el.disabled = true; el.dataset.saving = '1'; }
    if (!locked && el.dataset.saving) { el.disabled = false; delete el.dataset.saving; }
  }
  const card = document.querySelector('#app .actcard');
  if (card) {
    card.setAttribute('aria-busy', String(locked));
    if (locked && !card.querySelector('[role="status"]')) card.insertAdjacentHTML('afterbegin', '<p role="status">' + L('Saving…', 'सहेज रहे हैं…') + '</p>');
    if (!locked) card.querySelector('[role="status"]')?.remove();
  }
}
async function writeRequest(action, params, button) {
  const open = OR, token = ui.pin, cache = FC;
  if (!open || !token) return;
  if (writingRequest === open) return toast(L('Saving… Please wait.', 'सहेज रहे हैं। कृपया प्रतीक्षा करें।'));
  const current = () => OR === open && ui.pin === token && ui.view === 'oreq' && FC === cache;
  writingRequest = open;
  lockRequest(true);
  button.disabled = true;
  try {
    const updated = await call('ownerAct', token, open.id, action, { ...params, rev: open.rev });
    if (!current()) return;
    if (action === 'delete') {
      dropDraft(open.id);
      removeOwnerRequest(open.id);
      toast(L('Request deleted.', 'आवेदन हटा दिया गया।'));
      return;
    }
    acceptOwnerRequest(updated);
    return updated;
  } catch (error) {
    if (!current()) return;
    if (/\bNOTFOUND\b/.test(String(error.message || error))) {
      removeOwnerRequest(open.id);
      toast(L('This request is no longer available.', 'यह आवेदन अब उपलब्ध नहीं है।'));
      return;
    }
    if (!/\b(STATE|CLEANUP)\b/.test(String(error.message || error))) { ownerErr(error); return; }
    // Only retry the read. No mutation, especially deletion, is automatically retried.
    toast(L(...ERR.STATE));
    try {
      const latest = await call('ownerGet', token, open.id);
      if (!current()) return;
      acceptOwnerRequest(latest);
      renderRequestUpdate();
      toast(latest.cleanup ? L(...ERR.CLEANUP) : action === 'delete'
        ? L('Nothing deleted. Review the latest details before deleting.', 'कुछ नहीं हटाया गया। हटाने से पहले नई जानकारी जाँचें।')
        : L('Latest details loaded. Review them before trying again.', 'नई जानकारी लोड हो गई है। फिर प्रयास करने से पहले जाँचें।'));
    } catch (readError) {
      if (!current()) return;
      const message = String(readError.message || readError);
      if (/\bNOTFOUND\b/.test(message)) {
        removeOwnerRequest(open.id);
        toast(L('This request is no longer available.', 'यह आवेदन अब उपलब्ध नहीं है।'));
      } else if (/\b(SESSION|NOTOWNER|PIN)\b/.test(message)) ownerErr(readError);
      else toast(L('Could not refresh. Reopen this request before trying again.', 'रीफ़्रेश नहीं हुआ। फिर कोशिश करने से पहले आवेदन दोबारा खोलें।'));
    }
  } finally {
    if (writingRequest === open) { writingRequest = null; lockRequest(false); }
    button.disabled = false;
  }
}
// @owner-end
// A write can finish even if the browser never receives the reply. Only retry
// the read. A newer revision could also be an owner edit, so show its real status.
// Advance only the concurrency token for filing-only edits. Never carry a
// signature or proof across changed customer details, even a same-name preview.
function filingOnly(open, latest) {
  if (!open || latest?.id !== open.id || !(latest.rev > open.rev) ||
      latest.contentRev !== (open.contentRev ?? open.rev)) return false;
  const visible = ({rev, contentRev, ...rest}) => JSON.stringify(rest);
  if (visible(open) !== visible(latest)) return false;
  open.rev = latest.rev;
  open.contentRev = latest.contentRev;
  attachmentScope = requestScope();
  return true;
}
async function checkChange(scope) {
  if (scope !== corrections || scope !== uncertainChange || !requestScope()) return;
  const open = R;
  const current = () => open === R && scope === corrections && scope === uncertainChange && requestScope();
  let latest;
  try { latest = await call('getRequest', open.id, RM, RK); } catch (e) {}
  if (!current()) return;
  if (latest?.id === open.id && latest.status && latest.rev > open.rev && !filingOnly(open, latest)) {
    R = latest;
    render();
    toast(L('Request updated. Check the latest status.', 'आवेदन अपडेट हुआ। नई स्थिति देखें।'));
    return;
  }
  toast(open.status === 'signed' || open.adv?.state === 'due'
    ? L('Payment details unconfirmed. Refresh the status. Do not pay twice.', 'भुगतान की जानकारी की पुष्टि नहीं मिली। स्थिति जाँचें। दोबारा भुगतान न करें।')
    : L('Save unconfirmed. Refresh the status before sending again.', 'पुष्टि नहीं मिली। दोबारा भेजने से पहले स्थिति जाँचें।'));
}
async function customerChange(fn, ...args) {
  const scope = corrections;
  if (!requestScope() || savingChange === scope) return;
  savingChange = scope;
  try {
    const result = await call(fn, R.id, RM, RK, ...args);
    if (scope !== corrections) return;
    if (!result || result.id !== R.id || !result.status) throw Error('NET');
    uncertainChange = null;
    return result;
  } catch (e) {
    if (scope !== corrections) return;
    if (!['NET','TIMEOUT','ERROR'].includes(e.message)) return customerError(e);
    uncertainChange = scope;
    await checkChange(scope);
  } finally { if (savingChange === scope) savingChange = null; }
}
function customerError(e) {
  if (fail(e) === 'STATE') {
    A.refresh().then(ok => ok && toast(L('Request changed. Review the latest details before trying again.', 'आवेदन बदला है। फिर कोशिश करने से पहले जानकारी जाँचें।')));
  }
}
const A = {
  home: () => go(ui.role === 'owner' ? 'reqs' : 'home'),
// @owner-begin
  role: a => {
    if (a === 'owner' && access) return;
    ui.role = a;
    ui.chatOpen = false;
    if (a === 'owner' && !ui.pin) {
      if (!(API && BRAND.gcid && !GID && !DEV)) return checkOwner();
      ui.ost = {isOwner:false, hasPin:true};
    }
    go(a === 'owner' ? 'reqs' : 'home');
  },
  setPin: () => signInOwner(true),
// @owner-end
  retryQR: () => { qrFailed = false; updatePayment('#paymentQR'); },
  retryView: name => {
    if (!failedViews.delete(name)) return;
    featurePaths[name] += '&retry=1';
    if (name === 'faq') updateFaq(); else if (name === 'chat') paintChat(); else if (name === 'payment') updatePayment(); else if (name === 'form') { if (ui.view === 'service') render(); } else if (name === 'tracking') updateTracking(); else updateBooking();
  },
  reloadPage: () => location.reload(),
  lang: () => { ui.lang = ui.lang === 'hi' ? 'en' : 'hi';
    if (timing && !performance.getEntriesByName('first-contentful-paint').length)
      (window.paintLanguages ||= []).push([performance.now(),ui.lang]);
    langChosen = true; saveUi(); if (ui.view === 'service') { renderKeep(); if ($('#cok')) $('#cok').checked = false; } else if (ui.view === 'track') renderKeep(); else render(); },
  retryCatalogue: () => resumeHome(),
  svc: a => { if (!P.services.some(s => s.id === a)) return; pinService(a); go('service', { svc: a }); },
  open: async (a, button, save = false) => { if (!views.tracking) trackingBody(); const [id, m, k] = a.split('|'); const epoch = ++trackingEpoch; try { const next = await call('getRequest', id, m, k || ''); if (epoch !== trackingEpoch) return; R = next; RM = m; RK = k || ''; if (save) remember(R); keepCur(); go('track'); } catch (e) { const k2 = fail(e); const old = ui.mine.find(x => x.id === id && !x.key); if (k2 === 'NOTFOUND' && old) { ui.mine = ui.mine.filter(x => x !== old); saveUi(); render(); toast(L('This old saved request could not be opened, so it was removed from this device.', 'यह पुराना सेव आवेदन खुल नहीं सका, इसलिए इस डिवाइस से हटा दिया गया।')); } } },
  refresh: async () => {
    const open = R;
    try {
      const latest = await call('getRequest', open.id, RM, RK);
      if (R !== open || ui.view !== 'track') return false;
      if (latest.rev < open.rev) return false;
      if (filingOnly(open, latest) || JSON.stringify(open) === JSON.stringify(latest)) {
        if (uncertainChange !== corrections) return true;
        toast(L('No change confirmed yet. Check again before resending.', 'अभी बदलाव की पुष्टि नहीं हुई। दोबारा भेजने से पहले फिर जाँचें।'));
        return false;
      }
      R = latest; render(); return true;
    } catch (e) { fail(e); return false; }
  },
  track: () => {
    const id = rid(val('tid')), mobile = val('tmob').replace(/[\s()+-]/g,''), k = val('tkey').replace(/[\s-]/g,'');
    const error = !/^MC-\d+$/.test(id) ? ['tid',L('Enter your request ID, e.g. MC-1001.', 'आवेदन संख्या डालें, जैसे MC-1001।')]
      : !/^(?:91|0)?[6-9]\d{9}$/.test(mobile) ? ['tmob',L('Enter your 10-digit mobile number.', 'अपना 10 अंकों का मोबाइल नंबर डालें।')]
      : !/^\d{6}$/.test(k) ? ['tkey',L('Enter your 6-digit code.', 'अपना 6 अंकों का कोड डालें।')] : null;
    const previous = $('#track [aria-invalid]');
    if (previous) previous.oninput();
    if (error) {
      const field = $('#'+error[0]), message = document.createElement('div');
      message.id = 'trackError';
      message.className = 'note bad small';
      message.setAttribute('role','alert');
      field.after(message);
      field.setAttribute('aria-invalid','true');
      field.setAttribute('aria-describedby',message.id);
      field.oninput = () => {
        field.removeAttribute('aria-invalid');
        field.removeAttribute('aria-describedby');
        field.oninput = null;
        message.remove();
      };
      message.textContent = error[1];
      field.focus({preventScroll:true});
      field.scrollIntoView({block:'center',behavior:'instant'});
      return;
    }
    A.open(id + '|' + mob(mobile) + '|' + k, null, $('#tsave')?.checked === true);
  },
  forget: a => {
    trackingEpoch++;
    ui.mine = a ? ui.mine.filter(m => m.id !== a) : [];
    saveUi();
    try {
      const cur = JSON.parse(sessionStorage.getItem('ss-cur') || 'null');
      if (!a || cur?.id === a) sessionStorage.removeItem('ss-cur');
    } catch (e) {}
    if (!a || R?.id === a) {
      R = null; RM = RK = '';
      payProof = null; corrections.clear(); proofRead++;
    }
    if (ui.view === 'track') go('home', {}, true); else render();
    toast(L('Removed from this device', 'इस डिवाइस से हटा दिया')); },
  discardFile: i => {
    if (!selectedDoc(i)) return;
    reading.delete(i);
    if (ui.view === 'track') corrections.delete(correctionLabel(i));
    else delete pending[i];
    renderKeep();
    $(`[data-slot="${i}"]`)?.focus({preventScroll:true});
  },
  earlyUpload: () => {
    if (!API || sending || filesBusy() || !$('#earlyStatus') || updateEarly()) return;
    views.form({earlyTask:{mob,val,$,checkFee,hexBytes,validCatalogue,serviceSchema,featureTask,API,call,isOld,
      get:()=>earlyUpload,set:job=>{earlyUpload=job;},updateEarly},pending,pinnedService,toast,L});
  },
  submitReq: async (a, b) => {
    if (sending) return toast(L('Still sending the previous application.', 'पिछला आवेदन भेज रहे हैं।'));
    if (filesBusy()) return;
    if (!pinnedService || !P.services.some(x => x.id === pinnedService.id)) return toast(L(...ERR.SERVICE));
    const current = draftId;
    const s = pinnedService, n = val('cn'), m = mob(val('cm'));
    const checked = views.form({validate:{n,m,docs:s.docs,$,print:s.print},pending,pinnedService,P,payProof,L});
    if (!checked) return;
    // Autofill can change the mobile number without dispatching an input event.
    if (earlyUpload) updateEarly();
    // one send at a time: both Send buttons (card and bottom bar) are locked until it finishes
    const save = $('#csave')?.checked === true;
    sending = true;
    lockedDraft = current;
    lockDraft();
    warmFeature('tracking');
    try {
      const docs = Object.keys(pending).sort((x, y) => x - y).map(i => ({ ...pending[i], label: s.docs[i].en }));
      const payload = { svc: s.id, name: n, mobile: m, note: val('cnote'), consent: true, consentText: L(...ERR.CONSENT_UP), consentVersion: 'upload-2', schema: serviceSchema(s), docs, website: val('cweb'), payment: checked.payment };
      if (s.print) views.form({printOrder:payload});
      // If Send wins the race with the fee check, use the normal transfer path.
      if (earlyUpload && !earlyUpload.started) earlyUpload=null;
      const job=updateEarly();
      const result = await views.form({L,submit: {payload, submissionToken:p=>submissionToken(p,job?.submission),
        call: (fn,...a) => fn === 'getPublic' ? checkFee() : call(fn,...a), API, validCatalogue, serviceSchema,
        sendApplication:(p,progress)=>{
          if (job) job.used=true;
          return sendApplication(p,job && job.submission===p.submission ? job.promise.then(docs=>{if(job.blocked) throw Error('PRIVATE'); if(current!==draftId) throw Error('INTERRUPTED'); return docs;}) : null,progress);
        }, active: () => draftId === current}});
      if (!result || !result.id || !result.key) throw new Error('UNCERTAIN');
      const { id, key, request } = result;
      if (result.alertTicket) qcall('dispatchAlert', result.alertTicket).catch(()=>{});
      // Older scripts return just the receipt. Keep it even if tracking is unavailable.
      if (save) remember(request || { id, key, mobile: m, name: n, svcName: { en: s.en, hi: s.hi } });
      attempt = null;
      try { sessionStorage.removeItem(retryKey); } catch (e) {}
      if (current !== draftId) {
        if (!save) return toast(L('Earlier request sent. Contact the shop for tracking details.', 'पिछला आवेदन भेज दिया गया। जानकारी के लिए दुकान से संपर्क करें।'));
        const list = $('#savedRequests');
        if (list) list.innerHTML = savedRequests();
        toast(L('Earlier application saved. Check Your requests.', 'पिछला आवेदन सहेजा गया। आपके आवेदन देखें।'));
        return;
      }
      RM = m; RK = key;
      pending = {}; pendFor = '';
      if (request) { R = request; keepCur(); go('track', {}, true); }
      else go('home', {}, true);
      views.form({receipt:{id,key,openModal,advance:request?.adv,paid:checked.payment},L,esc});
    } catch (e) {
      if (current !== draftId) return toast(L('Earlier submission unconfirmed. Check before resending.', 'पिछले आवेदन की पुष्टि नहीं मिली। दोबारा भेजने से पहले जाँचें।'));
      if (fail(e) === 'SCHEMA') {
        earlyUpload=null;
        try {
          const updated = e.catalogue || await call('getPublic');
          if (current !== draftId) return;
          P = updated; cachePublic(JSON.stringify(P));
          const latest = P.services.find(x => x.id === s.id);
          if (!latest) { renderKeep(); toast(L(...ERR.SERVICE)); return; }
          // Remap only unique, unchanged labels and require fresh consent.
          const uploads = {};
          latest.docs.forEach((d, i) => {
            const j = s.docs.findIndex(old => old.en === d.en && old.hi === d.hi && old.kind === d.kind);
            if (pending[j] && [s, latest].every(x => x.docs.filter(a => a.en === d.en).length === 1)) uploads[i] = pending[j];
          });
          if (ui.view === 'service' && pinnedService === s) {
            pinnedService = {...forDraft(latest, s.docs), need:s.need, paid:s.paid}; pending = latest.print ? pending : uploads; renderKeep(); $('#cok').checked = false; toast(L(...ERR.SCHEMA));
          }
        } catch (err) { fail(err); }
      }
    } finally {
      sending = false;
      lockedDraft = -1;
      if (current===draftId) {
        feeCheck=null;
        if (earlyUpload?.used) earlyUpload=null;
      }
      if (current === draftId && ui.view === 'service') renderKeep();
    }
  },
  resend: async () => {
    if (filesBusy()) return;
    if (!attachmentScope || attachmentScope !== requestScope()) return;
    const docs = Array.from(corrections, ([label, file]) => ({ ...file, label }));
    if (!docs.length) return toast(L('Upload the corrected document first.', 'पहले सही दस्तावेज़ अपलोड करें।'));
    try { const result = await customerChange('custResend', docs, R.rev); if (!result) return; R = result; render(); toast(L('Sent again', 'फिर से भेज दिया')); } catch (e) { customerError(e); }
  },
  clearSig: () => sigPad && sigPad.clear(),
  issue: () => { const b = $('#issueBox'); b.hidden = !b.hidden; },
  sendIssue: async () => { const t = val('itext'); if (!t) return; try { const result = await customerChange('custIssue', t, R.rev); if (!result) return; R = result; render(); toast(L('Sent to shop. They will update the form.', 'दुकान को भेज दिया। वे फॉर्म ठीक करेंगे।')); } catch (e) { customerError(e); } },
  sign: async (a, b) => {
    const n = val('sname');
    if (!sigPad || !sigPad.has() || !n || !$('#sok').checked) return toast(L('Please sign, type your name and tick the box.', 'कृपया साइन करें, नाम लिखें और बॉक्स पर टिक करें।'));
    b.disabled = true;
    try { const result = await customerChange('custSign', { rev: R.rev, name: n, ok: true, img: sigPad.img(), consentText: L(...ERR.CONSENT_SIGN) }); if (!result) return; R = result; render(); window.scrollTo(0, 0); A.viewAck(); toast(L('Signed. Your approval copy is ready.', 'साइन हो गया। आपकी स्वीकृति की कॉपी तैयार है।')); }
    catch (e) { customerError(e); } finally { b.disabled = false; }
  },
  paid: async (a, b) => { if (filesBusy() || !attachmentScope || attachmentScope !== requestScope()) return; const u = val('utr').replace(/\s/g, '');
    if (u && !/^\d{12}$/.test(u)) return toast(L('The UTR number has 12 digits.', 'UTR नंबर 12 अंकों का होता है।'));
    if (!u && !payProof) return toast(L('Attach the payment screenshot or enter the 12-digit UTR number.', 'भुगतान का स्क्रीनशॉट लगाएँ या 12 अंकों का UTR नंबर लिखें।'));
    if (b) b.disabled = true;
    try { const result = await customerChange('custPaid', u, payProof ? { name: payProof.name, data: payProof.data } : null, R.rev); if (!result) return; R = result; payProof = null; render(); toast(L('Sent. The shop will check your payment.', 'भेज दिया। दुकान आपका भुगतान जाँचेगी।')); }
    catch (e) { customerError(e); } finally { if (b) b.disabled = false; } },
  viewProof: () => { if (payProof) showFile(payProof, L('Payment screenshot', 'भुगतान का स्क्रीनशॉट')); },
  custFile: async w => { try { const f = await call('getFile', R.id, RM, RK, w, R.rev); showFile(f); } catch (e) { customerError(e); } },
  drawDoc: a => { mPad = views[ui.view === 'service' ? 'form' : 'tracking']({draw:{a,openModal,$}, L, esc}); },
  viewDoc: (a,t) => views[ui.view === 'service' ? 'form' : 'tracking']({view:{a,t,openModal,showFile,$}, selectedDoc, L, esc}),
  clearDsig: () => mPad && mPad.clear(),
  saveDsig: a => { if (!mPad || !mPad.has()) return toast(L('Please sign first', 'पहले साइन करें')); selectDoc(a, { name: 'signature-on-screen.jpg', type: 'image/jpeg', data: mPad.jpg() }); mPad = null; A.closeModal(); renderKeep(); },
  viewAck: async () => {
    const current = () => ui.role === 'owner' ? OR : R;
    const r = current(), view = ui.view;
    if (!r?.ack) return;
    try {
      const html = await featureTask('approval', { shopMark, r, P, ui, L, esc, nm, rupee, fmt });
      if (r === current() && view === ui.view) openModal(L('Approval copy', 'स्वीकृति की कॉपी'), html);
    } catch (e) { fail(e); }
  },
  copyAck: async () => { const r = ui.role === 'owner' ? OR : R; try { await navigator.clipboard.writeText(views.approval({r, L, fmt, rupee, copy:true})); toast(L('Copied', 'कॉपी हो गया')); } catch (e) { toast(L('Copy not allowed here', 'यहाँ कॉपी नहीं हो सका')); } },
  closeModal: () => { const was = $('#modal').classList.contains('on'); $('#modal').classList.remove('on'); mPad = null; if (was && HIST && history.state && history.state.m) { skipPop = true; history.back(); } },

// @owner-begin
  login: () => signInOwner(false),
  logout: reason => {
    access = accessError = null;
    const token = ui.pin, forget = reason !== 'idle';
    // Queue revocation with the current credentials, then clear local state immediately.
    if (token) {
      const revoke = forget && DEV ? qcall('ownerDevice', token, 'del') : Promise.resolve();
      revoke.catch(() => toast(L('Could not confirm phone removal.', 'फ़ोन हटाने की पुष्टि नहीं हुई।')))
        .then(() => qcall('ownerLogout', token)).catch(() => {});
    }
    if (forget) setDev('');
    if (API) GID = '';
    clearDocs(); ui.pin = ''; saveOwn(); O = null; OR = null; OC = null; ui.editUp = null;
    if (API && BRAND.gcid && !DEV) ui.ost = { isOwner: false, hasPin: true };
    go('reqs');
  },
  driveCheck: async (a, button) => {
    const token=ui.pin, editing=a==='save', field=$('#staffEmails');
    if (editing && !field) return;
    button.disabled=true;
    try {
      const h=await call('ownerDrive',token,editing?{previous:field.dataset.previous,emails:field.value}:null);
      if (token!==ui.pin || !button.isConnected || (editing && !$('#modal.on'))) return;
      driveWarning(token,h);
      const row=(ok,yes,no)=>`<p class="${ok?'':'note bad'}">${ok?'✓ '+yes:'⚠ '+no}</p>`;
      const html=row(h.folder,L('Folder sharing passed','फ़ोल्डर की पहुँच सही है'),L('Check folder access. Remove links, groups and unlisted users. Check the Drive API if staff are listed.','फ़ोल्डर की पहुँच जाँचें। लिंक, समूह और गैर-सूचीबद्ध खाते हटाएँ। स्टाफ होने पर Drive API जाँचें।'))+
        row(h.sheet,L('Request sheet is private','आवेदन शीट निजी है'),L('Check the request sheet. Keep it in an owner-only location to protect chats and codes.','आवेदन शीट जाँचें। चैट और कोड सुरक्षित रखने के लिए इसे सिर्फ़ अपने निजी फ़ोल्डर में रखें।'))+
        row(h.space,L('Storage check passed','जगह उपलब्ध है'),L('Check Drive storage. Keep at least 30 MB free.','Drive की जगह जाँचें। कम से कम 30 MB खाली रखें।'))+
        row(h.worker,L('Temporary cleanup trigger installed','सफ़ाई ट्रिगर मौजूद है'),L('Cleanup trigger missing or inaccessible. Check Apps Script triggers.','सफ़ाई ट्रिगर नहीं मिला। Apps Script ट्रिगर जाँचें।'));
      openModal(L('Google Drive','Google Drive'),html+`
        <label for="staffEmails">${L('Approved staff emails (up to 20, one per line)','अधिकृत स्टाफ ईमेल (अधिकतम 20, हर पंक्ति में एक)')}</label>
        <textarea id="staffEmails" rows="4" maxlength="4000" autocomplete="off" data-previous="${esc(h.emails.join(','))}">${esc(h.emails.join('\n'))}</textarea>
        <p class="small">${L('This list does not grant or revoke Drive access. Manage sharing in Drive separately. Keep the request sheet private before sharing documents. Leave blank for owner only.', 'यह सूची Drive की पहुँच नहीं बदलती। पहुँच अलग से Drive में बदलें। दस्तावेज़ साझा करने से पहले आवेदन शीट निजी रखें। केवल मालिक के लिए सूची खाली रखें।')}</p>
        <button class="pri" data-act="driveCheck" data-arg="save">${L('Save staff and recheck','स्टाफ सहेजें और फिर जाँचें')}</button>`);
      if(editing) toast(L('Staff list saved','स्टाफ सूची सहेजी गई'));
    } catch(e) {
      if(token===ui.pin) {
        if(/EMAIL/.test(e.message)) toast(L('Enter up to 20 individual email addresses.','अधिकतम 20 सही ईमेल डालें।'));
        else if(/STATE/.test(e.message)) toast(L('Staff changed. Close and check Drive again.','सूची बदल गई। बंद करके फिर जाँचें।'));
        else ownerErr(e);
      }
    } finally { button.disabled=false; }
  },
  speedReport: async (a, button) => {
    const token = ui.pin;
    button.disabled = true;
    try {
      const days = await call('ownerSpeed', token);
      if (ui.pin !== token || ui.view !== 'settings') return;
      const cards = days.map(day => {
        const s = day.server;
        const server = s?.count ? `<p><b>${L('Server catalogue samples','सर्वर सेवा सूची के नमूने')} ${s.count}</b><br>
          ${L('Cache hits','कैश से मिले')} ${s.hits} (${Math.round(100*s.hits/s.count)}%) · ${L('Misses','कैश में नहीं मिले')} ${s.count-s.hits} · ${L('Sheet reads','शीट से पढ़े')} ${s.sheets}<br>
          ${L('Processing mean / max','औसत / अधिकतम समय')} ${Math.round(s.total/s.count)} / ${s.max} ms<br>
          ≥2s ${s.slow[0]} · ≥4s ${s.slow[1]} · ≥6s ${s.slow[2]}<br>
          ${L('Mean report preparation before save','सहेजने से पहले रिपोर्ट बनाने का औसत समय')} ${Math.round(s.prep/s.count)} ms</p>` : '';
        const labels = {catalogue:L('Catalogue','सेवा सूची'),tracking:L('Tracking','स्थिति'),booking:L('Booking','बुकिंग'),
          uploads:L('Uploads','अपलोड'),payment:L('Payment proof','भुगतान प्रमाण'),signing:L('Signing','हस्ताक्षर')};
        const operations = Object.entries(labels).map(([key,label]) => {
          const item = day.ops?.[key];
          if (!item?.[0]) return '';
          const [count,,max,errors,slow,,,randomCount,randomSum] = item;
          return `<p><b>${label}</b> · ${count} ${L('samples','नमूने')}<br>
            ${L('Random sample mean','यादृच्छिक नमूने का औसत')} (${randomCount || 0}) ${randomCount ? Math.round(randomSum/randomCount) + ' ms' : '–'} · ${L('Max','अधिकतम')} ${max} ms · ≥2s ${item[5] ?? "–"} · ≥4s ${item[6] ?? "–"} · ≥6s ${slow} · ${L('Errors','त्रुटियाँ')} ${errors}</p>`;
        }).join('');
        const means = day.groups ? [L('Random browser sample','यादृच्छिक ब्राउज़र नमूना'),L('Slow calls (2s+)','धीमे अनुरोध (2 सेकंड+)'),L('Failed calls','विफल अनुरोध')].map((label,i)=>{
          const count = day.groups[i*2];
          return '<p>'+label+' ('+count+') · '+(count ? Math.round(day.groups[i*2+1]/count)+' ms' : '–')+'</p>';
        }).join('') : '';
        const pair = day.pair;
        const breakdown = pair?.[0] ? `<p>${L('Catalogue round trips','सेवा सूची के अनुरोध')} (${pair[0]})<br>
          ${L('Mean server time','औसत सर्वर समय')} ${Math.round(pair[1]/pair[0])} ms ·
          ${L('Startup, redirects and network combined','शुरुआत, रीडायरेक्ट और नेटवर्क मिलाकर')} ${Math.round(pair[2]/pair[0])} ms</p>` : '';
        const group = (i, label) => {
          const bins = day.bins.slice(i * 6, i * 6 + 6);
          const total = bins.reduce((n, x) => n + x, 0);
          return total ? `<tr><td>${label}</td><td>${total}</td><td>${bins[4]+bins[5]}</td><td>${bins[5]}</td></tr>` : '';
        };
        return `<h3>${esc(new Date(day.day * 86400000).toISOString().slice(0,10))} IST</h3>
          ${day.bins.some(Boolean) ? `<table class="kv"><thead><tr><th>${L('First paint','पहली झलक')}</th><th>${L('Visits','विज़िट')}</th><th>≥3s</th><th>≥6s</th></tr></thead><tbody>
          ${group(0,'English')}${group(1,L('English cached','English कैश'))}${group(2,'हिन्दी')}${group(3,L('Hindi cached','हिन्दी कैश'))}</tbody></table>` : L('No browser paint samples yet.','ब्राउज़र की पहली झलक के नमूने अभी नहीं मिले हैं।')}
          ${day.ttfb > 0 ? `<p>${L('Slowest first byte','सबसे धीमा पहला बाइट')} ${day.ttfb} ms</p>` : ''}
          ${server}${operations}${means}${breakdown}
          ${day.sources ? '<p>'+L('Browser calls by delivery method','ब्राउज़र अनुरोध भेजने का तरीका')+' · '+L('Later refresh','अगली जाँच')+' '+day.sources[0]+' · '+L('Slow or failed batch','धीमा या विफल समूह')+' '+day.sources[1]+' · '+L('Random exit sample','यादृच्छिक नमूना')+' '+day.sources[2]+'</p>' : ''}
          ${day.slow ? '<p>' + L('Browser round trips','ब्राउज़र अनुरोध') + ' ≥2s ' + day.slow[0] + ' · ≥4s ' + day.slow[1] + ' · ≥6s ' + day.slow[2] + '</p>' : ''}
          ${day.calls ? `<p>${L('Catalogue calls','सेवा सूची अनुरोध')} ${day.calls} · ${L('Mixed reports mean','मिली-जुली रिपोर्ट का औसत')} ${Math.round(day.total / day.calls)} ms · ${L('Max','अधिकतम')} ${day.max} ms · ${L('Failed','विफल')} ${day.failures}</p>` : ''}`;
      }).join('<hr>');
      openModal(L('Website speed','वेबसाइट की गति'), cards ? `<p>${L('Slow calls (2s+) and errors are prioritized. Server sampling is 5% for new measured catalogue checks and 20% otherwise. The 10% browser draw can overlap slow and failed calls. Mixed reports favor slow calls. Server time excludes network and startup. Browser timings arrive separately or on later checks, grouped by report day. Cached means the browser reused the catalogue.', 'धीमे अनुरोध (2 सेकंड या अधिक) और त्रुटियों को प्राथमिकता दी जाती है। नई मापी गई सेवा सूची के लिए 5% और अन्य के लिए 20% सर्वर नमूने हैं। 10% ब्राउज़र नमूने में धीमे और विफल अनुरोध भी हो सकते हैं। मिली-जुली रिपोर्ट में धीमे अनुरोध ज़्यादा आते हैं। सर्वर समय में नेटवर्क और शुरुआत का समय शामिल नहीं है। ब्राउज़र के आँकड़े अलग से या अगली जाँच में रिपोर्ट के दिन के अनुसार आते हैं। कैश का मतलब ब्राउज़र ने सहेजी गई सेवा सूची का उपयोग किया।')}</p>` + cards : L('No samples yet.','अभी आँकड़े नहीं हैं।'));
    } catch (e) { if (ui.pin === token) ownerErr(e); }
    finally { button.disabled = false; }
  },
  reload: async () => { try { await loadOwner(); render(); } catch (e) { ownerErr(e); } },
  ov: async a => {
    const have = !!O && (a === 'reqs' ? !!O.list : a === 'chats' ? !!O.chats : a === 'settings' ? !!O.log : a === 'visits' ? !!O.visits : true);
    const load = async c => { if (a === 'reqs') await loadOwner(c === qcall); if (a === 'chats') { O.chats = await c('ownerChats', ui.pin); if (OC) OC = await c('ownerChat', ui.pin, OC.id); } if (a === 'settings') { O.log = await c('ownerLog', ui.pin); pushState(); } if (a === 'visits') O.visits = await c('ownerVisits', ui.pin); };
    if (!have) { try { await load(call); } catch (e) { return ownerErr(e); } return go(a); }
    go(a);   // show the saved copy at once, then bring it up to date
    if (a === 'reqs' && O.versions && !pollOld) return pollOwner();
    try { const before = JSON.stringify([O.list, O.chats, O.log, O.visits, OC]); await load(qcall); if (ui.view === a && before !== JSON.stringify([O.list, O.chats, O.log, O.visits, OC])) { if (a === 'chats') paintOwnerChats(); else renderKeep(); top(); } } catch (e) { ownerErr(e); }
  },
  moreRows: () => { rowLimit += 50; renderKeep(); },
  filter: a => { rowLimit = 50; ui.filter = a === 'all' || a === 'open' ? a : (ui.filter === a ? 'open' : a); render(); },
// @owner-end
  cat: a => { ui.cat = a; $('#chips').innerHTML = chips(); $('#sgrid').innerHTML = svcCards(); },
  help: () => go('help'),
  findSvc: () => { A.toSvc(); const q = $('#q'); if (q) { q.focus({ preventScroll: true }); } },
  clearQ: () => { ui.q = ''; ui.cat = 'all'; const q = $('#q'); if (q) { q.value = ''; q.focus({ preventScroll: true }); } $('#chips').innerHTML = chips(); $('#sgrid').innerHTML = svcCards(); },
  toSvc: () => { if (ui.role !== 'customer' || ui.view !== 'home') { ui.role = 'customer'; go('home'); } $('#services').scrollIntoView({ behavior: 'smooth' }); },
  toTrack: () => { if (ui.role !== 'customer' || ui.view !== 'home') { ui.role = 'customer'; go('home'); } $('#track').scrollIntoView({ behavior: 'smooth' }); setTimeout(() => $('#tid') && $('#tid').focus({ preventScroll: true }), 400); },
// @owner-begin
  oreq: async id => {
    if (opening?.id === id && !opening.error) return;
    clearDocs();
    const job = opening = {id}, token = ui.pin, cache = FC;
    const current = () => opening === job && token === ui.pin && cache === FC && ui.view === 'reqs';
    paintOpening(true);
    try {
      const request = await call('ownerGet',token,id);
      if (!current()) return;
      OR = request;
      go('oreq');
      preloadDocs(request);
    } catch (e) {
      if (!current()) return;
      if (/\b(SESSION|NOTOWNER|PIN)\b/.test(String(e?.message || e))) {
        opening = null;
        accessError = ['Sign in again to open this request.', 'आवेदन खोलने के लिए फिर से लॉगिन करें।'];
        ownerErr(e);
        return;
      }
      job.error = /\bNOTFOUND\b/.test(String(e?.message || e))
        ? ['Request unavailable. Refresh the list.', 'आवेदन उपलब्ध नहीं है। सूची रीफ़्रेश करें।']
        : ['Could not open this request. Select it again to retry.', 'आवेदन नहीं खुला। फिर कोशिश करने के लिए इसे दोबारा चुनें।'];
      paintOpening();
    }
  },
  // Download one document, named "<request ID> <customer name> - <document>.<ext>"
  odl: async fid => { const d = OR.docs.find(x => x.id === fid); if (!d) return; try { const f = await getDoc(OR, fid); saveBlob(dataBlob(f.data), dlName(OR, d)); } catch (e) { ownerErr(e); } },
  // Download every document of this request in one .zip, with a folder named after the request and the customer
  odlAll: async (a, b) => {
    const cache = FC, r = OR, list = r.docs.filter(d => d.id); if (!list.length) return;
    const folder = safeName(r.id + ' ' + r.name), out = []; let n = 0, bad = 0; if (b) b.disabled = true;
    const one = async d => { try { const f = await getDoc(r, d.id); out.push({ name: folder + '/' + dlName(r, d), data: dataBytes(f.data) }); } catch (e) { bad++; if (/SESSION|NOTOWNER/.test(String(e && e.message || e))) throw e; } toast(L('Downloading ', 'डाउनलोड हो रहा है ') + (++n) + '/' + list.length); };
    try { for (let i = 0; i < list.length; i += 3) await Promise.all(list.slice(i, i + 3).map(one));
      if (cache !== FC) return;
      if (out.length) saveBlob(zipBlob(out), folder + '.zip');
      toast(bad ? L(bad + ' file(s) could not be downloaded.', bad + ' फ़ाइल डाउनलोड नहीं हो सकीं।') : L('All documents downloaded', 'सभी दस्तावेज़ डाउनलोड हो गए'));
    } catch (e) { ownerErr(e); } finally { if (b) b.disabled = false; }
  },
  odlProof: async fid => { const p = [OR?.pay?.proof, OR?.adv?.proof].find(x => x && x.id === fid); if (!p || !p.id) return; try { const f = await getDoc(OR, p.id); saveBlob(dataBlob(f.data), dlName(OR, { label: L('Payment screenshot', 'भुगतान स्क्रीनशॉट'), name: p.name, type: p.type })); } catch (e) { ownerErr(e); } },
  ofile: async fid => { const d = [...OR.docs, OR.preview, OR.receipt, OR.pay && OR.pay.proof && Object.assign({ label: L('Payment screenshot', 'भुगतान का स्क्रीनशॉट') }, OR.pay.proof), OR.adv && OR.adv.proof && { label: L('Advance payment screenshot', 'अग्रिम का स्क्रीनशॉट'), ...OR.adv.proof }].filter(Boolean).find(x => x.id === fid); try { const f = await getDoc(OR, fid); showFile(f, d && d.label, d && d.url); } catch (e) { ownerErr(e); } },
  oact: async (a, b) => {
    const p = {};
    if (['draft', 'preview', 'fix', 'ready'].includes(a)) { p.form = {}; document.querySelectorAll('[data-field]').forEach(i => { p.form[i.dataset.field] = i.value.trim(); }); p.fee = val('ffee'); p.msg = val('fmsg'); }
    if (p.fee !== undefined && !validFee(p.fee)) return toast(L(...ERR.FEE));
    if (a === 'preview' && !OR.preview?.id && !Object.values(p.form).some(value => /[\p{L}\p{N}]/u.test(value)))
      return toast(document.querySelector('[data-field]') ? L(...ERR.PREVIEW) : L('Attach a screenshot or PDF.', 'स्क्रीनशॉट या PDF लगाएँ।'));
    if (a === 'fix' && !p.msg) return toast(L('Write what the customer must fix in the message box.', 'संदेश बॉक्स में लिखें कि ग्राहक को क्या सुधारना है।'));
    if (a === 'verifyAmount') {
      const value = val('verifiedAmount');
      if (!/^\d+(\.\d{1,2})?$/.test(value)) return toast(L('Enter the amount received.', 'मिली राशि दर्ज करें।'));
      p.amount = Number(value);
      if (!window.confirm(L('Confirm amount received', 'मिली राशि की पुष्टि करें') + ' ' + rupee(p.amount))) return;
    }
    if (a === 'adjust') {
      p.delta = OR.fee - OR.pay.received;
      if (!window.confirm((p.delta > 0 ? L('Have you received the difference?', 'क्या अंतर मिल गया?') : L('Have you refunded the difference?', 'क्या अंतर लौटा दिया?')) + ' ' + rupee(Math.abs(p.delta)))) return;
    }
    if (a === 'submitted') p.appNo = val('appno');
    if (a === 'done') p.msg = val('dmsg');
    if (a === 'payBad' || a === 'advBad') p.msg = val('pbmsg');
    if (a === 'advSet') { p.amount = val('advamt'); if (!validFee(p.amount)) return toast(L(...ERR.FEE)); }
    if (a === 'reopen') { p.why = val('rreason'); if (!p.why) return toast(L('Write a reason', 'कारण लिखें')); }
    const before = draftInputs();
    const updated = await writeRequest(a, p, b);
    if (!updated) return;
    if (a === 'receive') {
      renderRequestUpdate();
      return toast(L('Receipt confirmed.', 'प्राप्ति की पुष्टि हो गई।'));
    }
    if (a.startsWith('adv')) {
      renderRequestUpdate();   // keeps a form that is being typed
      return toast(a === 'advSet' ? L('Saved', 'सेव हो गया') : a === 'advBad' ? L('Sent back to the customer.', 'ग्राहक को वापस भेज दिया।') : L('Advance received. You can start the work now.', 'अग्रिम मिल गया। अब काम शुरू कर सकते हैं।'));
    }
    if (['draft', 'preview', 'fix', 'ready'].includes(a)) {
      // Retain exactly what changed in flight, including edits back to the old default.
      const newer = draftInputs().filter(([key, value]) => !before.some(([k, v]) => key === k && v === value));
      dropDraft(updated.id);
      render(false);
      if (newer.length) {
        for (const [id, value] of newer) { const input = document.getElementById(id); if (input) input.value = value; }
        saveDraft();
        return toast(L('Saved. Newer edits are still unsaved.', 'सहेजा गया। नए बदलाव अभी बाकी हैं।'));
      }
    } else render();
    toast({ ready: L('Marked ready. Send the customer a WhatsApp so they collect the prints.', 'तैयार मार्क किया। ग्राहक को WhatsApp करें ताकि वे प्रिंट ले जाएँ।'), preview: L('Preview sent. Send the customer a WhatsApp so they check it.', 'प्रीव्यू भेज दिया। ग्राहक को WhatsApp कर दें ताकि वे जाँच लें।'), reopen: L('Approval cancelled. Edit the form and send a new preview.', 'स्वीकृति रद्द। फॉर्म बदलें और नया प्रीव्यू भेजें।') }[a] || L('Saved', 'सेव हो गया'));
  },
  reopen: () => { const b = $('#reopenBox'); b.hidden = !b.hidden; },
  payBadBox: () => { const b = $('#payBadBox'); b.hidden = !b.hidden; },
  reviewChoice: async (action, b) => {
    if (await writeRequest(action, reviewSnapshot(OR), b)) renderKeep();
  },
  retryPurge: async (a, b) => {
    if (OR?.cleanup !== 'purge' || writingRequest || b.disabled) return;
    const params = reviewSnapshot(OR), box = $('#confirmGone');
    if (box?.checked && box.value === OR.cleanupFile) params.confirmGone = box.value;
    if (await writeRequest('retryPurge', params, b)) {
      render();
      toast(L('Documents removed. Completed request retained.', 'दस्तावेज़ हट गए। पूरा आवेदन सुरक्षित है।'));
    }
  },
  delReq: async (a, b) => {
    if (!OR || b.disabled || writingRequest === OR) return;
    if (b.dataset.sure !== OR.id) {
      b.dataset.sure = OR.id;
      b.textContent = L('Tap again to delete', 'हटाने के लिए फिर दबाएँ');
      return;
    }
    delete b.dataset.sure;
    b.textContent = L('Delete request and documents', 'आवेदन और दस्तावेज़ हटाएँ');
    const params = reviewSnapshot(OR);
    const confirmed = OR.cleanupFile && $('#confirmGone');
    if (confirmed && confirmed.checked && confirmed.value === OR.cleanupFile) params.confirmGone = OR.cleanupFile;
    await writeRequest('delete', params, b);
  },
  orderServices: () => openServiceOrder(),
  editSvc: a => {
    const s=O.cfg.services.find(x=>x.id===a);
    serviceDraft=s ? {...s,cat:catOf(s),docs:s.docs.map(d=>({...d})),fields:s.fields.slice()} :
      {id:'',en:'',hi:'',fee:'',cat:'other',active:true,docs:[],fields:[]};
    if (a==='+print') Object.assign(serviceDraft,{en:'Print documents and photos',hi:'दस्तावेज़ और फोटो प्रिंट',print:{bw:'',colour:'',photo:''}});
    serviceDraft.previous=s || null;
    go('osvc',{svc:a});
  },
  duplicateSvc: () => {
    captureService();
    serviceDraft={...serviceDraft,id:'',previous:null,active:false,en:('Copy of '+serviceDraft.en).slice(0,120),
      hi:serviceDraft.hi ? ('प्रतिलिपि – '+serviceDraft.hi).slice(0,120) : ''};
    go('osvc',{svc:''});
    $('#sen').select();
    toast(L('New copy. Rename it and choose when to show it.','नई कॉपी। नाम बदलें और तय करें कब दिखाना है।'));
  },
  editCategory: id=>{
    const [,en,hi]=categories(O.cfg).find(c=>c[0]===id);
    const assigned=O.cfg.services.filter(x=>catOf(x)===id).map(x=>x.id).sort();
    const other=categories(O.cfg).find(c=>c[0]==='other');
    categoryEdit={action:'category',id,previous:O.cfg.categories?.find(x=>x.id===id)||null,assigned};
    openModal(L('Edit category','श्रेणी बदलें'),`<label for="catEn">${L('Name in English','अंग्रेज़ी में नाम')}</label><input id="catEn" maxlength="60" value="${esc(en)}">
    <label for="catHi">${L('Hindi name','हिंदी नाम')}</label><input id="catHi" maxlength="60" value="${esc(hi||'')}">
    <p>${id==='other'?L('This is the fallback category. You can rename it.','यह डिफ़ॉल्ट श्रेणी है। इसका नाम बदल सकते हैं।'):L('Deleting moves all assigned services, including hidden ones, to ','हटाने पर सभी सेवाएँ, छिपी हुई भी, यहाँ जाएँगी — ')+esc(L(other[1],other[2]))+` (${assigned.length})`}</p>
    <div class="row"><button class="pri" data-act="saveCategory">${L('Save','सेव करें')}</button>${id==='other'?'':`<button class="bad" data-act="saveCategory" data-arg="remove">${L('Delete category','श्रेणी हटाएँ')}</button>`}</div>`);
  },
  saveCategory: (a,b)=>{
    const remove=a==='remove';
    if (remove && !confirm(L('Delete this category and move its services?','यह श्रेणी हटाकर इसकी सेवाएँ दूसरी श्रेणी में भेजें?'))) return;
    return manageWebsite(b,{...categoryEdit,en:val('catEn'),hi:val('catHi'),remove});
  },
  editContent: async (a,b)=>{
    const token=ui.pin;
    try {
      const standard=await featureTask('faq',{defaults:true});
      if (token!==ui.pin || !O || !b.isConnected) return;
      const c=O.cfg.content||{};
      contentEdit={previous:c,standard};
      openModal(L('Homepage and help','होम पेज और सहायता'),`<p class="muted">${L('Leave a homepage field empty to use its original text.','पुराना टेक्स्ट रखने के लिए होम पेज के फ़ील्ड खाली छोड़ें।')}</p>
        ${[['title','Heading','शीर्षक'],['titleHi','Heading in Hindi','हिंदी शीर्षक'],['intro','Introduction','परिचय'],['introHi','Introduction in Hindi','हिंदी परिचय']].map(([id,en,hi],i)=>`<label for="web${id}">${L(en,hi)}</label><textarea id="web${id}" maxlength="${i<2?100:320}" rows="${i<2?1:3}">${esc(c[id]||'')}</textarea>`).join('')}
        <h3>${L('Common questions','आम सवाल')}</h3><div id="faqRows">${(c.faq||standard).map(faqFields).join('')}</div>
        <div class="row"><button class="sm" data-act="addFaq">+ ${L('Add question','सवाल जोड़ें')}</button><button class="sm" data-act="resetFaq">${L('Restore original questions','पुराने सवाल वापस लाएँ')}</button></div>
        <p></p><button class="pri" data-act="saveContent">${L('Save homepage and help','होम पेज और सहायता सेव करें')}</button>`);
    } catch(e){ownerErr(e);}
  },
  addFaq: ()=>{
    if ($('#faqRows').children.length>=15) return toast(L('Up to 15 questions.','अधिकतम 15 सवाल।'));
    $('#faqRows').insertAdjacentHTML('beforeend',faqFields(['','','','']));
    $('#faqRows').lastElementChild.querySelector('textarea').focus();
  },
  removeFaq: (a,b)=>b.closest('.faqEdit').remove(),
  resetFaq: ()=>{if(confirm(L('Replace these questions with the originals?','मूल सवाल वापस लाएँ?'))) $('#faqRows').innerHTML=contentEdit.standard.map(faqFields).join('');},
  saveContent: (a,b)=>{
    const rows=Array.from(document.querySelectorAll('.faqEdit'),el=>Array.from(el.querySelectorAll('textarea'),t=>t.value.trim()));
    if (rows.some(r=>!r[0]||!r[2])) return toast(L('Enter each English question and answer.','हर सवाल और जवाब अंग्रेज़ी में लिखें।'));
    const faq=JSON.stringify(rows)===JSON.stringify(contentEdit.standard)?null:rows;
    return manageWebsite(b,{action:'content',previous:contentEdit.previous,title:val('webtitle'),titleHi:val('webtitleHi'),intro:val('webintro'),introHi:val('webintroHi'),faq});
  },
  newCategory: () => openModal(L('New category','नई श्रेणी'),`<label for="catEn">${L('Name in English','अंग्रेज़ी में नाम')}</label><input id="catEn" maxlength="60">
    <label for="catHi">${L('Hindi name (optional)','हिंदी नाम (वैकल्पिक)')}</label><input id="catHi" maxlength="60">
    <p class="muted small">${L('Customers see this category when it has a visible service.','इस श्रेणी में कोई सेवा दिखने पर ही ग्राहक श्रेणी देखेंगे।')}</p>
    <button class="pri" data-act="createCategory">${L('Create category','श्रेणी बनाएँ')}</button>`),
  createCategory: async (a,b) => {
    if (!val('catEn')) { $('#catEn').focus();return toast(L('Enter a name','नाम लिखें')); }
    b.disabled=true;
    const token=ui.pin;
    try {
      const list=await call('ownerAddCategory',token,{en:val('catEn'),hi:val('catHi')});
      if (ui.pin!==token || !O) return;
      O.cfg.categories=list;
      if (!b.isConnected) return;
      A.closeModal();
      if ($('#scat')) { $('#scat').innerHTML=categoryOptions(list[list.length-1].id); captureService(); }
      else if (ui.view==='services') render();
      toast(L('Category created','श्रेणी बन गई'));
    } catch(e){ownerErr(e);} finally {b.disabled=false;}
  },
  chooseIcon: a=>{
    captureService();
    const d=serviceDraft.docs[a];
    const option=(key,title)=>`<button class="icon-choice" data-act="setIcon" data-arg="${a}|${key}" aria-pressed="${(d.icon||'')===key}">${documentIcon({...d,icon:key})}<span>${title}</span></button>`;
    openModal(L('Choose a document icon','दस्तावेज़ का चिह्न चुनें'),`<p class="muted small">${L('Auto follows the document name. Icons do not change upload rules.','अपने आप चुनने पर नाम के अनुसार चिह्न बदलेगा। अपलोड के नियम नहीं बदलेंगे।')}</p><div class="icon-grid">${option('',L('Auto','अपने आप'))}${documentIcons.map(([key,en,hi])=>option(key,L(en,hi))).join('')}</div>`);
    $('#modal .box').scrollTop=0;
    $('.icon-choice[aria-pressed="true"]').focus({preventScroll:true});
  },
  setIcon: a=>{
    const [i,key]=a.split('|'),button=$('#dicon'+i);
    if (!button || !serviceDraft?.docs[i]) return A.closeModal();
    button.dataset.value=key;
    serviceDraft.docs[i].icon=key;
    button.innerHTML=iconChoice(serviceDraft.docs[i]);
    A.closeModal(); button.focus({preventScroll:true});
  },
  addDoc: () => {
    captureService();
    if (serviceDraft.docs.length>=20) return;
    serviceDraft.docs.push({en:'',hi:'',kind:'any',opt:false});
    updateRows(serviceDraft.docs.length-1);
  },
  removeDoc: a => {captureService(); serviceDraft.docs.splice(Number(a),1); updateRows(Number(a));},
  docUp: a => reorderDoc(+a,+a-1),
  docDown: a => reorderDoc(+a,+a+1),
  previewSvc: async (a,b) => {
    const s=readService(); if (!s) return;
    const draft=serviceDraft;
    b.disabled=true;
    try {
      await featureTask('payment',{r:{inForm:true,adv:{need:0}},L});
      const html=await featureTask('form',{service:true,payCard,pinnedService:{...s},pending:{},selectedDoc:()=>null,
        isSig,icOf,ic,L,esc,nm,rupee,P:{services:[s],shop:O.cfg.shop},ui,toast,vHome,saveChoice, CONSENT_UP:ERR.CONSENT_UP});
      if (!b.isConnected || serviceDraft!==draft) return;
      openModal(L('Customer preview','ग्राहक प्रीव्यू'),`<p class="muted small">${L('Preview only. Uploads and sending are disabled.','सिर्फ़ प्रीव्यू। अपलोड और भेजना बंद है।')}</p><div id="servicePreview" inert>${html}</div>`);
      for (const node of document.querySelectorAll('#servicePreview [data-act],#servicePreview input,#servicePreview textarea')) {
        node.removeAttribute('data-act'); node.disabled=true;
      }
      $('#modal .box').scrollTop=0;
    } catch(e){ownerErr(e);} finally {b.disabled=false;}
  },
  saveSvc: async (a,b) => {
    const s=readService(); if (!s) return;
    const token=ui.pin, draft=serviceDraft;
    if (savingServices.has(draft)) return;
    // Keep the same new service ID on retries, including a lost acknowledgement.
    if (!s.id) s.id = draft.newId ||= 's'+hexBytes(crypto.getRandomValues(new Uint8Array(12)));
    delete s.newId;
    savingServices.add(draft);
    $('#serviceEditor').inert=true;
    try {
      const services=await call('ownerSaveService',token,s);
      if (!O || ui.pin!==token) return;
      O.cfg.services=services;refreshPub();
      if (ui.view==='osvc' && draft===serviceDraft) go('services');
      else if (ui.view==='services') render();
      toast(L('Saved', 'सेव हो गया'));
    } catch(e){await serviceError(e,token);} finally {
      savingServices.delete(draft);
      if (draft===serviceDraft && $('#serviceEditor')) {
        $('#serviceEditor').inert=false;
        $('#serviceEditor').removeAttribute('aria-busy');
      }
    }
  },
  delSvc: async (a, b) => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = L('Tap again to delete', 'हटाने के लिए फिर दबाएँ'); return; } const token=ui.pin, draft=serviceDraft;
    if (!draft || savingServices.has(draft)) return;
    savingServices.add(draft); $('#serviceEditor').inert=true;
    try {
      const services=await call('ownerDelService',token,a,draft.previous);
      if (!O || token!==ui.pin) return;
      O.cfg.services=services;
      for (const d of O.cfg.dates||[]) if (d.svc===a) d.svc='';
      refreshPub();
      if (draft===serviceDraft) go('services'); else if (ui.view==='services') render();
    } catch(e){await serviceError(e,token);} finally {
      savingServices.delete(draft);
      if (draft===serviceDraft && $('#serviceEditor')) {
        $('#serviceEditor').inert=false; $('#serviceEditor').removeAttribute('aria-busy');
        b.dataset.sure=''; b.textContent=L('Delete','हटाएँ');
      }
    }
  },
  addUp: (a,b)=>{const en=val('uen');if(en) return changeNotice('updates',ui.editUp,{en,date:ui.editUp?'':today(),hi:val('uhi')},b);},
  editUp: a => { ui.editUp = a; render(); window.scrollTo(0, 0); },
  cancelUp: () => { ui.editUp = null; render(); },
  delUp: (a,b)=>{if(confirm(L('Remove this update?','यह सूचना हटाएँ?'))) return changeNotice('updates',a,null,b);},
  saveSet: async () => {
    const np = val('gpin'), cp = val('gcur'); if (np && !/^\S{8,32}$/.test(np)) return toast(L(...ERR.PINFMT)); if (np && !cp) return toast(L('Enter your current PIN to change it.', 'PIN बदलने के लिए मौजूदा PIN डालें।'));
    const hours = { on: !!($('#hon') && $('#hon').checked), open: val('hopen'), close: val('hclose'), days: [...document.querySelectorAll('[data-day]')].filter(x => x.checked).map(x => Number(x.dataset.day)), msg: val('hmsg') };
    const visits = { on: !!($('#von') && $('#von').checked), slot: val('vslot'), per: val('vper'), ahead: val('vahead') };
    if ((hours.on || visits.on) && (!hours.days.length || !hours.open || !hours.close || hours.close <= hours.open)) return toast(L(...ERR.HOURS));
    if (val('grev') && !/^https:\/\/\S+$/.test(val('grev'))) return toast(L(...ERR.LINK));
    if (!validFee(val('gadv')) || Number(val('gadv').replace(/,/g, '')) > 100) { $('#gadv').focus(); return toast(L(...ERR.ADVPCT)); }
    const token = ui.pin, dashboard = O;
    try {
      const res = await call('ownerSaveShop', token, { name: val('gname'), sub: val('gsub'), addr: val('gaddr'), phone: val('gphone'), upi: val('gupi'), adv: val('gadv'), newPin: np, curPin: cp, chatEmail: !!($('#gmail') && $('#gmail').checked), hours, visits, review: val('grev') });
      if (token !== ui.pin || dashboard !== O) return;
      O.cfg.shop = res.shop;
      if (res.tok) { ui.pin = res.tok; saveOwn(); }
      if (Array.isArray(res.log)) O.log = res.log;
      if (validCatalogue(res.catalogue)) {
        P = res.catalogue;
        cachePublic(JSON.stringify(P));
      } else refreshPub();
      if (ui.view === 'settings') render();
      toast(L('Saved', 'सेव हो गया'));
    } catch (e) { ownerErr(e); }
  },
  reset: (a, b) => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = L('Tap again to reset everything', 'सब रीसेट करने के लिए फिर दबाएँ'); return; } try { localStorage.removeItem('mcc-emitra-v2'); localStorage.removeItem(UKEY); } catch (e) {} location.reload(); }
// @owner-end
};

let seen = Date.now(), lastPing = Date.now();
// @owner-begin
// While the owner is busy (typing a long form), tell the server every few minutes so the login does not expire.
const ping = () => { if (!ui.pin || Date.now() - lastPing < 4 * 60e3) return; lastPing = Date.now(); const ok = () => {}, bad = e => { if (/SESSION|NOTOWNER/.test(String(e && e.message || e))) ownerErr(e); };
  if (API) qcall('ownerPing', ui.pin).then(ok, bad); else if (window.google && google.script && google.script.run) google.script.run.withSuccessHandler(ok).withFailureHandler(bad).ownerPing(ui.pin); else { try { window.MOCK.ownerPing(ui.pin); } catch (e) { bad(e); } } };
// @owner-end
['click', 'keydown', 'input'].forEach(t => document.addEventListener(t, () => { seen = Date.now();
// @owner-begin
  ping();
// @owner-end
 }, true));
// @owner-begin
// Unsaved owner form: kept in this browser until it is saved, so nothing is lost if the login runs out.
const DKEY = KP + 'mcc-odraft';
// Store edits only. A copied, untouched fee could mask a newer value on reopen.
const draftInputs = () => Array.from(document.querySelectorAll('[data-field],#ffee,#fmsg'), i => [i.id, i.value]);
const saveDraft = () => {
  if (ui.view !== 'oreq' || !OR || !$('#ffee')) return;
  const d = { id: OR.id, f: {} };
  document.querySelectorAll('[data-field]').forEach(i => {
    if (i.value !== i.defaultValue) d.f[i.dataset.field] = i.value;
  });
  for (const [id, key] of [['ffee', 'fee'], ['fmsg', 'msg']]) {
    const i = $('#' + id);
    if (i && i.value !== i.defaultValue) d[key] = i.value;
  }
  try { localStorage.setItem(DKEY, JSON.stringify(d)); } catch (e) {}
};
const dropDraft = id => {
  try { if (JSON.parse(localStorage.getItem(DKEY) || 'null')?.id === id) localStorage.removeItem(DKEY); } catch (e) {}
};
const applyDraft = () => {
  let d = null; try { d = JSON.parse(localStorage.getItem(DKEY) || 'null'); } catch (e) {}
  if (!d || !OR || d.id !== OR.id || !$('#ffee')) return;
  let changed = false; document.querySelectorAll('[data-field]').forEach(i => { const v = d.f[i.dataset.field]; if (v != null && v !== i.value) { i.value = v; changed = true; } });
  if ($('#ffee') && d.fee != null && d.fee !== $('#ffee').value) { $('#ffee').value = d.fee; changed = true; }
  if ($('#fmsg') && d.msg != null && d.msg !== $('#fmsg').value) { $('#fmsg').value = d.msg; changed = true; }
  if (changed) toast(L('Your unsaved changes were restored. Press Save draft or Send preview.', 'आपके बिना सेव किए बदलाव वापस लाए गए। ड्राफ़्ट सेव करें या प्रीव्यू भेजें।'));
};
setInterval(() => { if (ui.pin && Date.now() - seen > 15 * 60e3) { A.logout('idle'); toast(L(...ERR.SESSION)); } }, 30e3);
// @owner-end
document.addEventListener('click', e => {
  if (e.target.id === 'modal') return A.closeModal();
  const b = e.target.closest('[data-act]'); if (!b) return;
  if (['home','toSvc','findSvc','toTrack','visit','help','role','svc'].includes(b.dataset.act) &&
      !canLeaveApplication()) { e.preventDefault(); return; }
  const f = A[b.dataset.act]; if (f) { e.preventDefault(); f(b.dataset.arg || '', b); }
});
document.addEventListener('keydown', e => {
  if (e.key === 'Escape') A.closeModal();
  if (e.key === 'Enter' && e.target.matches('tr[data-act]')) e.target.click();
  if (e.key === 'Enter' && e.target.id === 'pin') A.login();
  if (e.key === 'Enter' && e.target.id === 'q') { e.preventDefault(); ui.q = e.target.value; $('#sgrid').innerHTML = svcCards(); e.target.blur(); $('#services').scrollIntoView({ behavior: 'smooth' }); }
  if (e.key === 'Enter' && ['tid', 'tmob', 'tkey'].includes(e.target.id)) A.track();
});
document.addEventListener('input', e => {
  if (e.target.dataset.popt) views.form({printSet:{el:e.target,$},pending,pinnedService,P,rupee,L,payCard,payProof});
  if (e.target.id === 'q') { const was = !!ui.q.trim(); ui.q = e.target.value; if (ui.q.trim()) { ui.cat = 'all'; $('#chips').innerHTML = chips(); if (!was) $('#services').scrollIntoView({ behavior: 'smooth' }); } $('#sgrid').innerHTML = svcCards(); }
// @owner-begin
  if (e.target.closest && e.target.closest('.actcard') && ui.view === 'oreq') saveDraft();
  if (e.target.id === 'oq') { rowLimit = 50; ui.oq = e.target.value; const p = e.target.selectionStart; render(); const n = $('#oq'); n.focus(); n.setSelectionRange(p, p); }
// @owner-end
});
document.addEventListener('change', async e => {
  const t = e.target; if (t.type !== 'file' || !t.files[0]) return;
  if (t.dataset.print !== undefined) {
    const ticket = {}, mine = pending;
    reading.set('print', ticket);
    try { await views.form({printAdd:{files:[...t.files],featureTask,active:() => pending === mine && ui.view === 'service',fail,renderKeep,ERR},pending,pinnedService,toast,L}); }
    finally { if (reading.get('print') === ticket) reading.delete('print'); }
    return;
  }
  const scope = corrections, view = ui.view, proof = t.id === 'payf' ? ++proofRead : 0;
  const label = view === 'track' && t.dataset.doc !== undefined ? correctionLabel(t.dataset.doc) : '';
  const selection = pending, fileRequest = OR, fsz = (t.files[0] || {}).size || 0;
  const slot = t.id === 'payf' ? 'proof' : t.dataset.doc;
  const ticket = {};
  if (slot !== undefined) reading.set(slot, ticket);
  let d;
  try {
    d = await readFile(t.files[0], view === 'track' && !!R?.print);
    if (slot !== undefined && reading.get(slot) !== ticket) return;
  } catch (err) {
    if (slot !== undefined) {
      if (reading.get(slot) !== ticket) return;
      if (slot === 'proof') { payProof = null; updatePayment('.payproof'); }
      else {
        if (view === 'track') corrections.delete(label); else delete pending[slot];
        renderKeep();
      }
    }
    t.value = ''; if (!views.files || err?.message==='NET') return fail(err);
    return toast(views.files({readError:err.message||'FILE',fsz,L}) || L(...ERR.FILE)); }
  finally { if (reading.get(slot) === ticket) reading.delete(slot); }
  if (t.dataset.doc !== undefined) {
    if (view !== ui.view || scope !== corrections || selection !== pending) return;
    if (view === 'track' && (!label || label !== correctionLabel(t.dataset.doc))) return;
    const kind = (view === 'track' ? R.svcDocs || svcById(R.svc)?.docs : pinnedService?.docs)?.[slot]?.kind;
    if (kind && kind !== 'any' && (kind === 'pdf') !== (d.type === 'application/pdf')) {
      if (view === 'track') corrections.delete(label); else delete pending[slot];
      t.value = ''; renderKeep(); return toast(L(...ERR.FORMAT));
    }
    selectDoc(t.dataset.doc, d); renderKeep(); return;
  }
  if (t.id === 'payf') { if (scope !== corrections || proof !== proofRead || selection !== pending || view !== ui.view) return; payProof = d; updatePayment('.payproof'); return; }
// @owner-begin
  if (t.id === 'pvf' || t.id === 'rcf') {
    const p = { file: { ...d, label: t.id === 'pvf' ? 'Form preview' : 'Receipt' } };
    if (t.id === 'pvf' && !validFee(val('ffee'))) return toast(L(...ERR.FEE));
    if (t.id === 'pvf') { p.form = {}; document.querySelectorAll('[data-field]').forEach(i => { p.form[i.dataset.field] = i.value.trim(); }); p.fee = val('ffee'); }
    if (!t.isConnected || OR !== fileRequest) return;
    if (await writeRequest(t.id === 'pvf' ? 'previewFile' : 'receipt', p, t)) {
      renderKeep(); toast(L('File saved', 'फ़ाइल सेव हो गई'));
    }
  }
// @owner-end
});

/* ---------- chat with the owner ---------- */
// Visitor: the chat ID and its secret key stay in this browser. Owner: "Chats" in the owner menu.
const CKEY = KP + 'mcc-chat';
let CH = null, CHD = null, OC = null, chatBusy = false, chatAt = 0, ownerChatAt = 0;
try { CH = JSON.parse(localStorage.getItem(CKEY) || 'null'); } catch (e) {}
const saveCH = () => { try { if (CH) localStorage.setItem(CKEY, JSON.stringify(CH)); else localStorage.removeItem(CKEY); } catch (e) {} };
const bubbles = (msgs, me) => (msgs || []).map(m => `<div class="bub ${m.by === me ? 'me' : ''}"><span>${esc(m.text)}</span><small>${esc(fmt(m.t))}</small></div>`).join('');
const toBottom = sel => { const b = $(sel); if (b) b.scrollTop = b.scrollHeight; };
const nearBottom = sel => { const b = $(sel); return !b || b.scrollHeight - b.scrollTop - b.clientHeight < 80; };
const BASE_TITLE = document.title;
const setTitle = () => { const n = ui.role === 'owner' && O ? (O.chats || []).filter(c => c.unread).length : (CHD && CHD.unread) || 0; document.title = (n ? '(' + n + ') ' : '') + BASE_TITLE; };
const CHAT_SAFE = ['Please do not send Aadhaar numbers, OTPs, passwords or document photos in chat. To send documents, choose a service.', 'कृपया चैट में आधार नंबर, OTP, पासवर्ड या दस्तावेज़ की फोटो न भेजें। दस्तावेज़ भेजने के लिए सेवा चुनें।'];

/* Shop hours, always in Indian time (IST) whatever the visitor's phone clock zone */
const DAYN = [['Sun', 'रवि'], ['Mon', 'सोम'], ['Tue', 'मंगल'], ['Wed', 'बुध'], ['Thu', 'गुरु'], ['Fri', 'शुक्र'], ['Sat', 'शनि']];
const hm = t => { let [h, m] = String(t || '0:0').split(':').map(Number); const ap = h < 12 ? 'AM' : 'PM'; h = h % 12 || 12; return h + ':' + String(m).padStart(2, '0') + ' ' + ap; };
const daysText = days => {   // [1,2,3,4,5,6] -> "Mon to Sat"
  const d = [...days].sort((a, b) => a - b), out = []; let i = 0;
  while (i < d.length) { let j = i; while (j + 1 < d.length && d[j + 1] === d[j] + 1) j++; out.push(j - i >= 2 ? L(...DAYN[d[i]]) + ' ' + L('to', 'से') + ' ' + L(...DAYN[d[j]]) : d.slice(i, j + 1).map(x => L(...DAYN[x])).join(', ')); i = j + 1; }
  return out.join(', ');
};
const hoursText = h => daysText(h.days) + ', ' + hm(h.open) + ' ' + L('to', 'से') + ' ' + hm(h.close);
let chatSending = false;
function lockChat(busy) {
  chatSending = busy;
  for (const el of document.querySelectorAll('#chn,#chm,#chq,[data-act="chatStart"],[data-act="chatSend"]')) el.disabled = busy;
}
function paintChat() {
  // Redraws can happen during tracking polls. Keep unsent text in this
  // window only, and never transfer a message to another conversation.
  const drafts = ['chn','chm','chq','ctext'].map(id => $('#' + id)).filter(Boolean);
  const active = document.activeElement;
  const old = $('#cmsgs-wrap');
  const scroll = old && !nearBottom('#cmsgs-wrap') ? old.scrollTop : null;
  drawChat();
  if (scroll !== null && $('#cmsgs-wrap')) $('#cmsgs-wrap').scrollTop = scroll;
  lockChat(chatSending);
  for (const input of drafts) {
    const next = $('#' + input.id);
    if (!next || next === input) continue;
    next.value = input.value;
    if (input === active) {
      next.focus({preventScroll:true});
      next.setSelectionRange(input.selectionStart, input.selectionEnd);
    }
  }
  acknowledgeChat();
}
function drawChat() {
  const box = $('#chat'); if (!box) return;
  if (ui.role !== 'customer' || !P) { box.innerHTML = ''; return; }
  if (!ui.chatOpen) {
    const n = CHD ? CHD.unread : 0;
    box.innerHTML = `<button id="chatfab" data-act="chatOpen" aria-label="${L('Chat with us', 'हमसे चैट करें')}">${ic('chat')}<span>${L('Chat with us', 'हमसे चैट करें')}</span>${n ? `<span class="badge">${n}</span>` : ''}</button>`;
    return;
  }
  return featureView("chat", { shopMark, box, CH, CHD, P, ui, L, esc, ic, CHAT_SAFE, hm, chatMsgs, hoursText, toBottom });
}
function chatMsgs() {
  if (!CHD) return `<p class="muted small">${L('Loading…', 'लोड हो रहा है…')}</p>`;
  const last = CHD.msgs[CHD.msgs.length - 1];
  return bubbles(CHD.msgs, 'v') + (last && last.by === 'v' && CHD.msgs.every(m => m.by === 'v') ? `<p class="small muted" style="margin:4px 0 0">${L('Sent. The owner will reply here. You can close this page and come back later on this device.', 'भेज दिया। संचालक यहीं जवाब देंगे। आप पेज बंद करके बाद में इसी डिवाइस पर लौट सकते हैं।')}</p>` : '') + `<p class="small muted" style="margin:6px 0 0">${esc(L(...CHAT_SAFE))}</p>`;
}
const paintChatMsgs = () => { const el = $('#cmsgs'); if (!el) return; const stick = nearBottom('#cmsgs-wrap'); el.innerHTML = chatMsgs(); if (stick) toBottom('#cmsgs-wrap'); };
const chatLost = k => { if (k === 'CHAT') { CH = null; CHD = null; saveCH(); paintChat(); } };
function visibleReply() {
  if (!ui.chatOpen || document.hidden || !CHD?.unread) return false;
  const box = $('#cmsgs-wrap'), last = document.querySelectorAll('#cmsgs .bub:not(.me)');
  if (!box || !last.length) return false;
  const area = box.getBoundingClientRect(), rect = last[last.length-1].getBoundingClientRect();
  return rect.height > 0 && rect.bottom > Math.max(area.top,0) && rect.bottom <= Math.min(area.bottom,innerHeight) + 1;
}
document.addEventListener('scroll', e => { if (e.target.id === 'cmsgs-wrap') acknowledgeChat(); }, true);
function acknowledgeChat() {
  if (!chatBusy && visibleReply())
    requestAnimationFrame(() => { if (visibleReply()) pollVisitor(); });
}
async function pollVisitor() {
  if (!CH || chatBusy) return;
  chatBusy = true; chatAt = Date.now();
  const session = CH, previous = CHD;
  const seen = visibleReply() ? CHD.cursor : null;
  try {
    const next = await qcall('chatGet', CH.id, CH.key, seen);
    if (CH !== session || previous !== CHD) return;
    CHD = next;
    if (previous?.cursor !== next.cursor || previous?.unread !== next.unread ||
        previous?.msgs.at(-1)?.t !== next.msgs.at(-1)?.t) {
      if (ui.chatOpen) paintChatMsgs(); else paintChat();
      setTitle();
    }
  }
  catch (e) { const m = String(e && e.message || e); if (/\bCHAT\b/.test(m)) chatLost('CHAT'); }
  finally { chatBusy = false; if (CHD !== previous && CHD?.cursor !== seen) acknowledgeChat(); }
}

// @owner-begin
function vChats() {
  return `<section class="band"><div class="wrap"><div class="pagehead row sp"><div><h1>${L('Chats', 'चैट')}</h1><p class="muted">${L('Messages from website visitors. Only you and that visitor can see a chat. Chats are deleted 30 days after the last message.', 'वेबसाइट पर आए लोगों के संदेश। हर चैट केवल आप और वही व्यक्ति देख सकते हैं। आखिरी संदेश के 30 दिन बाद चैट हट जाती है।')}</p></div><button class="sm" data-act="ov" data-arg="chats">${ic('refresh')}${L('Refresh', 'रीफ़्रेश')}</button></div>
  <div class="chatwrap ${OC ? 'open' : ''}"><div class="card clist" id="clist">${chatList()}</div><div class="card cthread" id="cthread">${chatThread()}</div></div></div></section>`;
}
function chatList() {
  const list = O.chats || [];
  if (!list.length) return `<div class="empty" style="padding:24px 8px">${ic('chat')}<p>${L('No chats yet. Visitors can start one with the "Chat with us" button on the website.', 'अभी कोई चैट नहीं। लोग वेबसाइट पर "हमसे चैट करें" बटन से चैट शुरू कर सकते हैं।')}</p></div>`;
  return list.map(c => `<button class="crow ${c.unread ? 'new' : ''} ${OC && OC.id === c.id ? 'on' : ''}" data-act="ochat" data-arg="${esc(c.id)}"><span class="sico">${ic('chat')}</span><span class="cl"><b>${esc(c.name)}</b><small>${c.lastBy === 'o' ? L('You: ', 'आप: ') : ''}${esc(c.lastText)}</small><small>${esc(fmt(c.last))}</small></span>${c.unread ? `<span class="badge">${c.unread}</span>` : ''}</button>`).join('');
}
let ownerSending = false;
function chatThread() {
  const c = OC;
  if (!c) return `<div class="empty" style="padding:40px 16px">${ic('chat')}<p>${L('Choose a chat to read and reply.', 'पढ़ने और जवाब देने के लिए चैट चुनें।')}</p></div>`;
  const m = (c.mobile || '').replace(/\D/g, '');
  const last = c.msgs[c.msgs.length - 1];
  return `<div class="othead"><div class="row sp"><button class="sm" data-act="ochatBack">← ${L('All chats', 'सभी चैट')}</button><button class="sm bad" data-act="ochatDel" data-arg="${esc(c.id)}">${L('Delete chat', 'चैट हटाएँ')}</button></div>
  <h3 style="margin:10px 0 0">${esc(c.name)}</h3><p class="muted small" style="margin:0">${m ? esc(m) + ' · ' : ''}${L('Started', 'शुरू')} ${esc(fmt(c.created))}</p>
  ${m ? `<div class="row" style="margin-top:8px"><a class="btn sm" href="https://wa.me/91${esc(m)}" target="_blank" rel="noopener">${ic('wa')}WhatsApp</a><a class="btn sm" href="tel:+91${esc(m)}">${ic('phone')}${L('Call', 'कॉल करें')}</a></div>` : `<p class="small muted" style="margin:6px 0 0">${L('No mobile number given. Reply here; they see it when they open the website on the same device.', 'मोबाइल नंबर नहीं दिया। यहीं जवाब दें; वे उसी डिवाइस पर वेबसाइट खोलेंगे तो दिखेगा।')}</p>`}</div>
  <div class="cbody" id="omsgs"><div class="cmsgs">${bubbles(c.msgs, 'o')}</div>${last && last.by === 'o' ? `<p class="small muted" style="text-align:end;margin:4px 0 0">${c.seenByVisitor ? '✓ ' + L('Seen', 'देख लिया') : L('Not seen yet', 'अभी नहीं देखा')}</p>` : ''}</div>
  <div class="qrep" aria-label="${L('Quick replies', 'तुरंत जवाब')}">${quickChips()}</div>
  <div class="cin"><textarea id="otext" maxlength="400" rows="1" placeholder="${L('Type your reply', 'जवाब लिखें')}" aria-label="${L('Reply', 'जवाब')}"></textarea><button class="pri" ${ownerSending ? 'disabled' : ''} data-act="ochatSend" aria-label="${L('Send', 'भेजें')}">${ic('send')}</button></div>`;
}
// Quick replies: a tap puts the text in the reply box (it is not sent until the owner presses Send)
const quickList = () => { const q = (O && O.cfg.quick || []).slice(); const h = P && P.shop.hours; if (P && P.shop.review) q.unshift(L('Thank you! If you are happy with our service, please rate us on Google: ', 'धन्यवाद! हमारी सेवा पसंद आई हो तो Google पर रेटिंग दें: ') + P.shop.review); if (h && h.on) q.unshift(L('Shop hours: ', 'दुकान का समय: ') + hoursText(h) + '.'); return q; };
const quickChips = () => quickList().map((q, i) => `<button class="sm" data-act="oquick" data-arg="${i}" title="${esc(q)}">${esc(q.length > 34 ? q.slice(0, 32) + '…' : q)}</button>`).join('') + `<button class="sm qedit" data-act="oquickEdit">${L('Edit quick replies', 'तुरंत जवाब बदलें')}</button>`;
// update the chat screen without touching what the owner is typing
const paintOwnerChats = () => {
  if (ui.view !== 'chats' || !O) return;
  const l = $('#clist'); if (l) l.innerHTML = chatList();
  const t = $('#cthread'); if (t && OC) { const typed = val('otext'), stick = nearBottom('#omsgs'); t.innerHTML = chatThread(); const o = $('#otext'); if (o) o.value = typed; if (stick) toBottom('#omsgs'); }
};
let pollOld = false;
async function pollOwner() {
  if (!ui.pin || !O || chatBusy || writingRequest) return;
  chatBusy = true; ownerChatAt = Date.now();
  const dashboard = O, token = ui.pin, open = OR;
  const current = () => O === dashboard && ui.pin === token;
  try {
    const oldChats = O.chats, oldList = O.list, oldVisits = O.visits;
    let got = null;
    if (!pollOld) try { got = await qcall('ownerPoll', ui.pin, { list: 1, visits: ui.view === 'visits' ? 1 : 0, versions: O.versions }); } catch (e) { if (!isOld(e)) throw e; pollOld = true; }
    if (!got) got = { chats: await qcall('ownerChats', token, true) };
    const stale = () => !current() || writingRequest || OR !== open || O.chats !== oldChats || O.list !== oldList || O.visits !== oldVisits;
    if (stale()) return;
    // Resolve an open request before advancing versions so a failed read can retry.
    if (open && ui.view === 'oreq' && got.list) {
      const row = got.list.find(r => r.id === open.id);
      if (!row) {
        try {
          await qcall('ownerGet', token, open.id);
          return; // an older list raced with a detail read
        } catch (e) {
          if (stale() || ui.view !== 'oreq' || !/\bNOTFOUND\b/.test(String(e.message || e))) return;
          dropDraft(open.id); removeOwnerRequest(open.id);
          toast(L('This request is no longer available.', 'यह आवेदन अब उपलब्ध नहीं है।'));
        }
      }
      if (row && requestChanged(open, row)) {
        const updated = await qcall('ownerGet', token, open.id);
        if (stale() || ui.view !== 'oreq') return;
        if (requestChanged(open, requestSummary(updated))) {
          OR = updated;
          Object.assign(row, requestSummary(updated), { payments: updated.payments || updated.pay?.entries || [] });
          renderRequestUpdate();
          toast(updateMessage(open, updated));
        }
      }
    }
    if (got.chats) O.chats = got.chats;
    O.versions = got.versions;
    if (got && got.list) { const fresh = got.list.filter(r => knownIds && !knownIds.has(r.id));
      const previous = new Map(oldList.map(x => [x.id, x]));
      got.list.forEach(r => { const o = previous.get(r.id); if (o && r.status === 'paid' && !r.paid && (o.status !== 'paid' || o.payAt !== r.payAt)) { notifyOwner(L('Payment to check: ', 'भुगतान जाँचें: ') + r.id, r.name + ' · ' + rupee(r.fee), 'pay-' + r.id); toast(L('Payment to check: ', 'भुगतान जाँचें: ') + r.id + ' · ' + r.name); }
        if (o && advOf(r) === 'claimed' && (advOf(o) !== 'claimed' || o.payAt !== r.payAt)) { const text = L('Advance to check: ', 'अग्रिम जाँचें: ') + r.id; notifyOwner(text, r.name, 'pay-' + r.id); toast(text + ' · ' + r.name); } });
      fresh.forEach(r => notifyOwner(L('New request ', 'नया आवेदन ') + r.id, r.name + ' · ' + nm(r.svcName), 'req-' + r.id)); O.list = got.list; knownIds = new Set(got.list.map(r => r.id));
      if (fresh.length) toast(fresh.length === 1 ? L('New request: ', 'नया आवेदन: ') + fresh[0].id + ' · ' + fresh[0].name : L(fresh.length + ' new requests', fresh.length + ' नए आवेदन'));
    }
    if (got && got.visits) O.visits = got.visits;
    const listChanged = got.list && JSON.stringify(oldList) !== JSON.stringify(got.list);
    const visitsChanged = got.visits && JSON.stringify(oldVisits) !== JSON.stringify(got.visits);
    if ((listChanged && ui.view === 'reqs') || (visitsChanged && ui.view === 'visits')) renderKeep();
    else if (listChanged || visitsChanged) top();
    if (OC && ui.view === 'chats') { const s = O.chats.find(c => c.id === OC.id); if (s && (s.last !== OC.last || s.unread)) { const open = OC, chat = await qcall('ownerChat', token, OC.id, true); if (!current() || OC !== open) return; OC = chat; } if (s) s.unread = 0; }
    if (got.chats && JSON.stringify(oldChats) !== JSON.stringify(O.chats)) { const old = new Map((oldChats || []).map(x => [x.id, x])); (O.chats || []).forEach(c => { const o = old.get(c.id); if (c.lastBy !== 'o' && c.unread && (!o || o.last !== c.last)) notifyOwner(L('Message from ', 'संदेश: ') + c.name, c.lastText || '', 'chat-' + c.id); }); top(); paintOwnerChats(); setTitle(); }
  } catch (e) { const m = String(e && e.message || e); if (current() && /SESSION|NOTOWNER/.test(m)) ownerErr(e); }
  finally { chatBusy = false; }
}
// @owner-end
// Checks for new messages: every 8 s while the chat is open, every minute otherwise, every 5 minutes after 20 minutes without use.
setInterval(() => {
  const now = Date.now(), idle = now - seen > 20 * 60e3;
  if (ui.role === 'customer' && CH) { const gap = idle ? 300e3 : document.hidden ? 120e3 : ui.chatOpen ? 8e3 : 60e3; if (now - chatAt >= gap) pollVisitor(); }
// @owner-begin
  if (ui.role === 'owner' && ui.pin && O) { if (document.hidden && ui.push === 'on') return; const gap = document.hidden ? 60e3 : ui.view === 'chats' ? 8e3 : 20e3; if (now - ownerChatAt >= gap) pollOwner(); }
// @owner-end
  // customer's open request: checked every 30 seconds while the page is in front, so a new status shows without pressing Refresh
  if (ui.role === 'customer' && ui.view === 'track' && R && !document.hidden && !idle && now - trackAt >= 30e3) pollTrack();
}, 4e3);
function homeContent() {
  for (const [el,k] of [[$('.hero h1'),'title'],[$('.hero p'),'intro']]) if (el) {
    el.dataset.original ??= el.textContent;
    const text=P.content?.[k+(ui.lang==='hi'?'Hi':'')] || el.dataset.original;
    if (el.textContent!==text) el.textContent=text;
  }
}
function refreshHomeSections() {
  homeContent();
  // Keep the hero, search focus and scroll position when only notices or cards change.
  top();
  for (const [id,html] of [['bulletins',bulletins()],['chips',chips()],['sgrid',svcCards()]]) {
    const old = $('#' + id);
    if (old && old.innerHTML !== html) old.innerHTML = html;
  }
}
// Keep shop contact and tracking available without exposing unverified services.
function waitingCatalogue(shop) {
  catalogueLoading = true;
  catalogueFailed = false;
  return {shop, services:[], updates:[], dates:[]};
}
async function loadCatalogue(force = false) {
  try {
    const next = await (force ? qcall('getPublic') : sharedCatalogue());
    if (!validCatalogue(next)) throw Error('CATALOGUE');
    if (force) cachePublic(JSON.stringify(next));
    P = next;
  } catch {
    catalogueFailed = true;
  }
  catalogueLoading = false;
  if (ui.role !== 'customer') return;
  if (ui.view === 'home') {
    if (!catalogueFailed && pendingLink && location.hash === pendingLink) return fromHash();
    refreshHomeSections();
  } else if (ui.view === 'help' || ui.view === 'visit') renderKeep();
}
function resumeHome() {
  if (!API || window.OWNER_PAGE || document.hidden || catalogueLoading ||
      ui.role !== 'customer' || ui.view !== 'home' || !P) return;
  const cached = recentCatalogue();
  if (cached && JSON.stringify(P) === JSON.stringify(cached)) return;
  P = waitingCatalogue(P.shop);
  refreshHomeSections();
  return loadCatalogue(!!pendingLink);
}
window.addEventListener('pageshow', e=>{ if (e.persisted) resumeHome(); });
// coming back to the page (for example from WhatsApp): check at once
document.addEventListener('visibilitychange', () => { if (document.hidden) return;
  resumeHome();
  acknowledgeChat();
  if (ui.role === 'customer' && ui.view === 'track' && R && Date.now() - trackAt > 5e3) pollTrack();
// @owner-begin
  if (ui.role === 'owner' && ui.pin && O && Date.now() - ownerChatAt > 5e3) pollOwner();
// @owner-end
});
let trackAt = Date.now(), trackBusy = false;
const trackSig = r => JSON.stringify(r ? [r.rev, r.paymentUpi, r.status, r.msg, r.appNo, r.fee, r.form, r.preview, r.receipt, r.pay, r.payBad, r.adv, r.due, r.docs, r.sign, r.voided] : null);
window.addEventListener('online', () => {
  if (uncertainChange && !savingChange) checkChange(uncertainChange);
});
async function pollTrack() {
  if (trackBusy || sending || savingChange || !R) return; trackBusy = true; trackAt = Date.now();
  try {
    const open = R, id = R.id, n = await qcall('getRequest', id, RM, RK);
    if (n.rev < open.rev || savingChange || R !== open || ui.view !== 'track' || trackSig(n) === trackSig(R)) return;
    if (filingOnly(open, n)) return;
    const signedAfterDisconnect = uncertainChange === corrections && n.rev > open.rev && n.sign && n.status !== 'preview';
    if ((!signedAfterDisconnect && sigPad && sigPad.has()) || $('#modal').classList.contains('on')) return;   // never wipe a signature being drawn or an open popup
    const moved = n.status !== R.status; R = n; if (moved || n.status === 'preview') render(); else renderKeep();
    if (moved) toast(L('Your request has been updated.', 'आपका आवेदन अपडेट हो गया है।'));
  } catch (e) {} finally { trackBusy = false; }
}

Object.assign(A, {
  chatOpen: () => { ui.chatOpen = true; paintChat(); if (CH) pollVisitor(); setTimeout(() => { const i = $('#ctext') || ($('#chn') && !$('#chn').value ? $('#chn') : $('#chq')); if (i) i.focus(); }, 50); },
  chatClose: () => { ui.chatOpen = false; paintChat(); },
  chatStart: async (a, b) => {
    if (chatSending) return;
    const name = val('chn'), mobile = mob(val('chm')), text = val('chq');
    if (!name || (mobile && !/^[6-9]\d{9}$/.test(mobile))) return toast(L(...ERR.CHATDETAILS));
    if (!text) return toast(L(...ERR.MSG));
    lockChat(true);
    try { const r = await call('chatStart', { name, mobile, text, website: val('chw') }); CH = { id: r.id, key: r.key }; CHD = r.chat; saveCH(); chatAt = Date.now(); paintChat(); }
    catch (e) { fail(e); }
    finally { lockChat(false); }
  },
  chatSend: async (a, b) => {
    const session = CH, draft = $('#ctext')?.value;
    if (chatSending || !session || !draft?.trim()) return;
    lockChat(true);
    try {
      const next = await call('chatSend', session.id, session.key, draft.trim());
      if (CH !== session) return;
      CHD = next;
      const input = $('#ctext');
      if (input?.value === draft) input.value = '';
      paintChatMsgs(); toBottom('#cmsgs-wrap');
    } catch (e) { if (CH === session) chatLost(fail(e)); }
    finally { lockChat(false); }
  },
  chatForget: (a, b) => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = L('Tap again to end chat', 'चैट बंद करने के लिए फिर दबाएँ'); return; } CH = null; CHD = null; saveCH(); paintChat(); setTitle(); },
// @owner-begin
  ochat: async a => { try { OC = await call('ownerChat', ui.pin, a); const s = (O.chats || []).find(c => c.id === a); if (s) s.unread = 0; render(); toBottom('#omsgs'); const o = $('#otext'); if (o && window.matchMedia && window.matchMedia('(min-width:761px)').matches) o.focus(); } catch (e) { if (ownerErr(e) === 'CHAT') { OC = null; A.ov('chats'); } } },
  ochatBack: () => { OC = null; render(); },
  oquick: a => {
    const q = quickList()[Number(a)], t = $('#otext'); if (!q || !t) return;
    t.value = t.value.trim() ? t.value.trimEnd() + ' ' + q : q;
    t.dispatchEvent(new Event('input', { bubbles: true })); t.focus(); t.setSelectionRange(t.value.length, t.value.length);
  },
  oquickEdit: () => openModal(L('Quick replies', 'तुरंत जवाब'), `<p class="muted small" style="margin-top:0">${L('One reply per line, up to 20. In a chat, tap a reply to put it in the box, change it if needed, then press Send. The shop hours reply is added by itself when shop hours are on in Settings.', 'हर लाइन में एक जवाब, 20 तक। चैट में जवाब दबाएँ, ज़रूरत हो तो बदलें, फिर भेजें दबाएँ। सेटिंग्स में दुकान का समय चालू हो तो समय वाला जवाब अपने आप जुड़ जाता है।')}</p><textarea id="qlist" rows="10" style="width:100%">${esc((O.cfg.quick || []).join('\n'))}</textarea><p></p><button class="pri" data-act="saveQuick">${L('Save', 'सेव करें')}</button>`),
  saveQuick: async () => {
    const list = ($('#qlist') ? $('#qlist').value : '').split('\n').map(x => x.trim()).filter(Boolean);
    try { O.cfg.quick = await call('ownerSaveQuick', ui.pin, list); A.closeModal(); paintOwnerChats(); toast(L('Quick replies saved', 'तुरंत जवाब सेव हो गए')); } catch (e) { ownerErr(e); }
  },
  testMail: async (a, b) => {
    b.disabled = true;
    try { const to = await call('ownerTestEmail', ui.pin); toast(DEMO ? L('Demo: no real email is sent. On the real site it goes to the shop Google account.', 'डेमो: असली ईमेल नहीं जाता। असली साइट पर दुकान के Google खाते में जाएगा।') : L('Test email sent to ', 'जाँच ईमेल भेजा: ') + to); } catch (e) { ownerErr(e); }
    finally { b.disabled = false; }
  },
  ochatSend: async (a, b) => {
    if (ownerSending) return;
    const t = $('#otext'), text = (t && t.value || '').trim(); if (!text || !OC) return;
    b.disabled = true;
    const id = OC.id, draft = t.value, token = ui.pin;
    ownerSending = true;
    try {
      const next = await call('ownerChatSend', token, id, text);
      if (OC?.id !== id || ui.pin !== token) return;
      OC = next; const s = (O.chats || []).find(c => c.id === OC.id); if (s) Object.assign(s, { last: OC.last, lastText: OC.lastText, lastBy: 'o', unread: 0 }); if ($('#otext')?.value === draft) $('#otext').value = ''; paintOwnerChats(); toBottom('#omsgs'); $('#otext') && $('#otext').focus(); }
    catch (e) { ownerErr(e); }
    finally { ownerSending = false; const nb = $('[data-act="ochatSend"]'); if (nb) nb.disabled = false; }
  },
  ochatDel: async (a, b) => { if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = L('Tap again to delete', 'हटाने के लिए फिर दबाएँ'); return; } try { await call('ownerChatDel', ui.pin, a); OC = null; O.chats = (O.chats || []).filter(c => c.id !== a); render(); toast(L('Chat deleted', 'चैट हटा दी गई')); } catch (e) { ownerErr(e); } }
// @owner-end
});
document.addEventListener('keydown', e => {
  // Enter sends, Shift+Enter makes a new line
  if (e.key === 'Enter' && !e.shiftKey && (e.target.id === 'ctext' || e.target.id === 'otext')) { e.preventDefault(); const b = $(e.target.id === 'ctext' ? '[data-act="chatSend"]' : '[data-act="ochatSend"]'); if (b && !b.disabled) b.click(); }
  if (e.key === 'Escape' && ui.chatOpen && !$('#modal').classList.contains('on')) A.chatClose();
});
document.addEventListener('input', e => { if (e.target.id === 'ctext' || e.target.id === 'otext') { e.target.style.height = 'auto'; e.target.style.height = Math.min(120, e.target.scrollHeight) + 'px'; } });
if (CH) setTimeout(pollVisitor, 1500);

/* ---------- visit booking: customer ---------- */
const VKEY = KP + 'mcc-visits';
let VS = null, MV = [];   // free slots, this device's visits
const myVisitKeys = () => { try { return JSON.parse(localStorage.getItem(VKEY) || '[]').filter(x => x && x.id && x.key); } catch (e) { return []; } };
const saveVisitKeys = l => {
  try { localStorage.setItem(VKEY, JSON.stringify(l.slice(0, 6))); return true; } catch (e) { return false; }
};
const VST = { booked: ['Booked', 'बुक है'], done: ['Visited', 'आ गए'], noshow: ['Did not come', 'नहीं आए'], cancelled: ['Cancelled', 'रद्द'] };
const vchip = s => `<span class="chip v-${esc(s)}">${esc(L(...(VST[s] || [s])))}</span>`;
let historyVersion = 0, checkingReceipt = false;
function paintVisitHistory() {
  const mine = $('#myVisits');
  if (mine && views.booking && ui.view === 'visit') mine.innerHTML = bookingBody(true);
}
function clearVisitAttempt(token) {
  const current = visitAttempt;
  if (!token || !current) return;
  const attempts = [current, ...(current.older || [])];
  if (!attempts.some(item => item.token === token)) return;
  const [first, ...older] = attempts.filter(item => item.token !== token);
  visitAttempt = first ? { ...first, older } : null;
  try {
    const stored = JSON.parse(sessionStorage.getItem(visitRetryKey));
    if (stored?.token !== current.token) return;
    if (visitAttempt) sessionStorage.setItem(visitRetryKey, JSON.stringify(visitAttempt));
    else sessionStorage.removeItem(visitRetryKey);
  } catch (e) {}
}
function storeReceipt(r, token) {
  const saved = saveVisitKeys([{ id: r.id, key: r.key }, ...myVisitKeys().filter(x => x.id !== r.id)]);
  if (saved) {
    // An earlier lost reply may still arrive. Recover it silently after another booking succeeds.
    if (r.visit.status === 'booked') {
      for (const item of pendingVisits()) if (item.token !== token) item.quiet = true;
    }
    clearVisitAttempt(token);
  }
  MV = [{ ...r.visit, key: r.key }, ...MV.filter(x => x.id !== r.id)];
}
async function loadMyVisits() {
  const version = ++historyVersion;
  const keys = myVisitKeys().slice(0, 6);
  if (!visitAttempt) visitAttempt = savedVisitAttempt();
  const tokens = bookingBusy ? [] : pendingVisits().map(x => x.token);
  checkingReceipt = !bookingBusy && pendingVisits().some(item => !item.quiet);
  if (!keys.length && !tokens.length) return;
  const current = () => version === historyVersion && ui.view === 'visit';
  const restored = [];
  const history = async () => {
    if (!keys.length) return;
    const { visits, keep } = await featureTask('history', { keys, qcall, isOld, istToday, daysLeft });
    if (!current()) return;
    MV = [...restored, ...visits.filter(v => !restored.some(x => x.id === v.id))];
    if (keep.length !== keys.length && JSON.stringify(myVisitKeys()) === JSON.stringify(keys)) saveVisitKeys(keep);
    paintVisitHistory();
  };
  const recover = async () => {
    if (!tokens.length) return;
    let failed = false, missing = false;
    try {
      // Process oldest first so the most recent receipt appears at the top.
      for (const token of tokens.reverse()) {
        try {
          const r = await qcall('visitReceipt', token);
          if (!current()) return;
          if (!pendingVisits().some(x => x.token === token)) continue;
          if (r) { storeReceipt(r, token); restored.unshift(MV[0]); }
          else {
            const item = pendingVisits().find(x => x.token === token);
            if (item && !item.quiet) {
              missing = true;
              item.quiet = true;
              if (item.digest) try { sessionStorage.setItem(visitRetryKey, JSON.stringify(visitAttempt)); } catch (e) {}
            }
          }
        } catch (e) { failed = true; }
      }
      if (failed) throw Error('NET');
      if (current() && missing && !restored.length && !keys.length) toast(L('No receipt found yet. Check again before booking.', 'अभी रसीद नहीं मिली। बुक करने से पहले फिर जाँचें।'));
    } finally {
      if (current()) { checkingReceipt = false; paintVisitHistory(); }
    }
  };
  const results = await Promise.allSettled([history(), recover()]);
  if (current() && results.some(r => r.status === 'rejected')) toast(L('Reopen visits to retry loading your bookings.', 'बुकिंग फिर देखने के लिए विज़िट दोबारा खोलें।'));
}
let slotVersion = 0;
function startBooking() {
  VS = null;
  ui.vtime = '';
  const version = ++slotVersion;
  loadMyVisits();
  qcall('visitSlots').then(slots => {
    if (version !== slotVersion || ui.view !== 'visit') return;
    VS = slots;
    updateBooking();
  }).catch(() => {
    if (version !== slotVersion || ui.view !== 'visit') return;
    VS = { failed: true, days: [] };
    updateBooking();
  });
}
function updateBooking() {
  const panel = $('#bookingPanel');
  if (panel && ui.view === 'visit') panel.innerHTML = bookingBody();
}
async function refreshSlots() {
  const version = ++slotVersion;
  try {
    const slots = await qcall('visitSlots');
    if (version !== slotVersion || ui.view !== 'visit') return;
    VS = slots; renderKeep();
  } catch (e) {
    if (version !== slotVersion || ui.view !== 'visit') return;
    if (VS) VS.stale = true;
    renderKeep();
    toast(L('Could not refresh times.', 'समय अपडेट नहीं हुए।'));
  }
}
function vVisit() { return `<fieldset id="bookingPanel" style="display:contents" ${bookingBusy ? 'disabled' : ''}>${bookingBody()}</fieldset>`; }
function bookingBody(mineOnly = false) {
  return featureView("booking", { mineOnly, checkingReceipt, P, VS, MV, DAYN, ui, L, esc, nm, fdate, hm, vchip, ic, hoursText, istToday });
}

// @owner-begin
/* ---------- visit booking: owner ---------- */
function vVisits() {
  const all = O.visits || [], t = istToday(), on = O.cfg.shop.visits && O.cfg.shop.visits.on;
  const row = v => { const m = (v.mobile || '').replace(/\D/g, ''), msg = L(`Hello ${v.name}, your visit to ${O.cfg.shop.name} is booked for ${fdate(v.date, true)} at ${hm(v.time)}. Please bring your original documents.`, `नमस्ते ${v.name}, ${O.cfg.shop.name} पर आपकी विज़िट ${fdate(v.date, true)} को ${hm(v.time)} बजे बुक है। कृपया अपने मूल दस्तावेज़ साथ लाएँ।`);
    return `<div class="vrow ${v.status}"><div class="vtime"><b>${esc(hm(v.time))}</b><small>${esc(fdate(v.date))}</small></div><div class="vbody"><b>${esc(v.name)}</b><small>${esc(m)}${v.svcName ? ' · ' + esc(nm(v.svcName)) : ''}</small>${v.note ? `<small class="vnote">${esc(v.note)}</small>` : ''}${v.status === 'cancelled' ? `<small>${v.by === 'customer' ? L('Cancelled by customer', 'ग्राहक ने रद्द किया') : L('Cancelled by you', 'आपने रद्द किया')}</small>` : ''}</div>
    <div class="vact">${vchip(v.status)}${m ? `<a class="btn sm" href="https://wa.me/91${esc(m)}?text=${encodeURIComponent(msg)}" target="_blank" rel="noopener" aria-label="WhatsApp">${ic('wa')}</a><a class="btn sm" href="tel:+91${esc(m)}" aria-label="${L('Call', 'कॉल करें')}">${ic('phone')}</a>` : ''}
    ${v.status === 'booked' ? `<button class="sm" data-act="moveVisit" data-arg="${esc(v.id)}">${L('Reschedule','समय बदलें')}</button><button class="sm pri" data-act="ovisit" data-arg="${esc(v.id)}|done">${L('Came', 'आ गए')}</button><button class="sm" data-act="ovisit" data-arg="${esc(v.id)}|noshow">${L('Did not come', 'नहीं आए')}</button><button class="sm bad" data-act="ovisit" data-arg="${esc(v.id)}|cancelled">${L('Cancel', 'रद्द')}</button>` : `<button class="sm quiet" data-act="ovisit" data-arg="${esc(v.id)}|booked">${L('Undo', 'वापस लें')}</button><button class="sm bad" data-act="ovisit" data-arg="${esc(v.id)}|remove">${L('Delete','हटाएँ')}</button>`}</div></div>`; };
  const grpV = (title, list, empty) => `<div class="card"><h3>${title} <span class="muted small">(${list.length})</span></h3>${list.length ? list.map(row).join('') : `<p class="muted" style="margin:0">${empty}</p>`}</div>`;
  const today = all.filter(v => v.date === t), next = all.filter(v => v.date > t), past = all.filter(v => v.date < t).reverse();
  return `<section class="band"><div class="wrap"><div class="pagehead row sp"><div><h1>${L('Visits', 'विज़िट')}</h1><p class="muted">${L('Customers who booked a time to come to the shop.', 'जिन ग्राहकों ने दुकान आने का समय बुक किया है।')}</p></div><button class="sm" data-act="ov" data-arg="visits">${ic('refresh')}${L('Refresh', 'रीफ़्रेश')}</button></div>
  ${on ? '' : `<div class="note warn">${L('Visit booking is off, so customers cannot book. Turn it on in Settings.', 'विज़िट बुकिंग बंद है, इसलिए ग्राहक बुक नहीं कर सकते। सेटिंग्स में चालू करें।')} <button class="sm" data-act="ov" data-arg="settings">${L('Open settings', 'सेटिंग्स खोलें')}</button></div>`}
  ${grpV(L('Today', 'आज'), today, L('No visits today.', 'आज कोई विज़िट नहीं।'))}
  ${grpV(L('Coming up', 'आगे की'), next, L('No visits booked yet.', 'अभी कोई विज़िट बुक नहीं।'))}
  ${past.length ? grpV(L('Earlier', 'पहले की'), past.slice(0,visitLimit), '') : ''}
  ${past.length>visitLimit?`<button data-act="moreVisits">${L('Show older visits','पुरानी विज़िट दिखाएँ')}</button>`:''}
  <p class="small muted">${L('Visits are deleted 30 days after the visit date.', 'विज़िट की तारीख के 30 दिन बाद रिकॉर्ड हट जाता है।')}</p></div></section>`;
}

/* ---------- last dates: owner card on the Updates page ---------- */
function datesCard() {
  const list = O.cfg.dates || [], ed = ui.editDate ? list.find(d => String(d.id) === String(ui.editDate)) : null;
  return `<div class="card"><h3>${ic('flag')}${L('Last dates', 'आखिरी तारीखें')}</h3><p class="muted small">${L('Shown on the home page with a countdown until the date passes. Link a service to show an "Apply now" button.', 'होम पेज पर तारीख निकलने तक उलटी गिनती के साथ दिखेगी। "अभी आवेदन करें" बटन के लिए सेवा जोड़ें।')}</p>
  <div class="two"><div><label for="den">${L('What (English)', 'क्या (अंग्रेज़ी)')}</label><input id="den" maxlength="120" value="${esc(ed ? ed.en : '')}" placeholder="${L('e.g. Scholarship form', 'जैसे Scholarship form')}"></div><div><label for="dhi">${L('What (Hindi, optional)', 'क्या (हिंदी, वैकल्पिक)')}</label><input id="dhi" maxlength="120" value="${esc(ed ? ed.hi : '')}"></div></div>
  <div class="two"><div><label for="ddate">${L('Last date', 'आखिरी तारीख')}</label><input id="ddate" type="date" value="${esc(ed ? ed.date : '')}" min="${istToday()}"></div><div><label for="dsvc">${L('Service (optional)', 'सेवा (वैकल्पिक)')}</label><select id="dsvc"><option value="">${L('None', 'कोई नहीं')}</option>${O.cfg.services.map(s => `<option value="${esc(s.id)}" ${ed && ed.svc === s.id ? 'selected' : ''}>${esc(nm(s))}</option>`).join('')}</select></div></div>
  <div class="row" style="margin-top:12px"><button class="pri" data-act="saveDate">${ed ? L('Save changes', 'बदलाव सेव करें') : L('Add last date', 'तारीख जोड़ें')}</button>${ed ? `<button data-act="editDate" data-arg="">${L('Cancel', 'रद्द करें')}</button>` : ''}</div>
  ${list.length ? `<hr>${list.map(d => `<div class="doc"><div class="n"><b>${esc(fdate(d.date))}</b>${daysLeft(d.date) < 0 ? ` <span class="muted small">(${L('passed, hidden', 'निकल गई, छिपी')})</span>` : ''}<br>${esc(nm(d))}</div><div class="row"><button class="sm" data-act="editDate" data-arg="${esc(d.id)}">${L('Edit', 'बदलें')}</button><button class="sm bad" data-act="delDate" data-arg="${esc(d.id)}">${L('Remove', 'हटाएँ')}</button></div></div>`).join('')}` : ''}</div>`;
}

/* ---------- phone app icon ---------- */
/* Owner settings: install the owner app and turn on phone alerts.
   Phone alerts (website only): the phone registers with its push service (Google on Android, Apple on iPhone); the shop's
   Google script then wakes the phone for every new request, payment and chat, even when the app is closed. */
function ownerAppSec() {
  const ios = isIOS(), app = isStandalone(), ps = pushOk(), on = ps && ui.push === 'on', perm = canNotify() ? Notification.permission : '';
  const iosSteps = `<ol class="howto"><li>${L('Open this page in Safari (not Chrome).', 'यह पेज Safari में खोलें (Chrome में नहीं)।')}</li><li>${L('Tap the Share button (square with an arrow), then "Add to Home Screen", then Add.', 'शेयर बटन (तीर वाला चौकोर) दबाएँ, फिर "Add to Home Screen", फिर Add।')}</li><li>${L('Open the new icon on your home screen, log in, come back here and turn on alerts.', 'होम स्क्रीन पर नया आइकन खोलें, लॉगिन करें, यहाँ आकर अलर्ट चालू करें।')}</li></ol><p class="muted small">${L('Needs iOS 16.4 or newer.', 'iOS 16.4 या नया चाहिए।')}</p>`;
  let alerts;
  if (perm === 'denied') alerts = `<span class="muted small">${L('Notifications are blocked for this site. Allow them in the phone or browser settings for this site, then come back.', 'इस साइट के लिए सूचनाएँ बंद हैं। फ़ोन या ब्राउज़र की सेटिंग में अनुमति दें, फिर वापस आएँ।')}</span>`;
  else if (on) alerts = `<span class="ok">✓ ${L('Alerts on for this phone, also when the app is closed', 'इस फ़ोन पर अलर्ट चालू, ऐप बंद होने पर भी')}</span><button class="sm" data-act="pushTest">${L('Send a test', 'टेस्ट भेजें')}</button><button class="sm" data-act="notifyOff">${L('Turn off', 'बंद करें')}</button>`;
  else if (ps) alerts = `<button class="sm pri" data-act="notifyOn">${L('Turn on phone alerts', 'फ़ोन अलर्ट चालू करें')}</button>`;
  else if (canNotify()) alerts = perm === 'granted' && localStorage.getItem(KP + 'ss-notify') !== 'off' ? `<span class="ok">✓ ${L('Notifications on while the app is open', 'ऐप खुला होने पर सूचनाएँ चालू')}</span><button class="sm" data-act="notifyOff">${L('Turn off', 'बंद करें')}</button>` : `<button class="sm" data-act="notifyOn">${L('Turn on notifications', 'सूचनाएँ चालू करें')}</button>`;
  else alerts = `<span class="muted small">${L('This browser cannot show notifications.', 'यह ब्राउज़र सूचनाएँ नहीं दिखा सकता।')}</span>`;
  return `<p class="muted small">${L('Put the owner page on your phone home screen. It opens straight to this login. Turn on phone alerts to get a notification for every new request, payment screenshot and chat message, even when the app is closed or the phone is locked.', 'संचालक पेज को फ़ोन की होम स्क्रीन पर जोड़ें। यह सीधे इसी लॉगिन पर खुलेगा। फ़ोन अलर्ट चालू करें: हर नए आवेदन, भुगतान स्क्रीनशॉट और चैट संदेश की सूचना मिलेगी, ऐप बंद या फ़ोन लॉक होने पर भी।')}</p>
  ${API && !window.OWNER_PAGE && !app ? `<p>${L('To put the owner app on your phone, open the owner app page on the phone and add it to the home screen from there (on iPhone: in Safari, Share, then Add to Home Screen).', 'संचालक ऐप फ़ोन में जोड़ने के लिए फ़ोन पर संचालक ऐप पेज खोलें और वहीं से होम स्क्रीन पर जोड़ें (iPhone: Safari में शेयर, फिर Add to Home Screen)।')}</p><div class="row"><a class="btn pri" href="owner/#owner">${L('Open the owner app page', 'संचालक ऐप पेज खोलें')}</a>${alerts}</div><p class="muted small">${esc(location.host)}/owner/</p>` : ios && !app && API ? iosSteps : `<div class="row">${app ? '' : `<button class="sm${ios ? '' : ' pri'}" data-act="install">${L('Add owner app to phone', 'संचालक ऐप फ़ोन में जोड़ें')}</button>`}${alerts}</div>`}
  ${ps && ui.pushN > (on ? 1 : 0) ? `<p class="muted small">${L('Phones with alerts on', 'अलर्ट वाले फ़ोन')}: <b>${ui.pushN}</b> <button class="sm quiet" data-act="pushAllOff">${L('Turn off on every phone', 'सभी फ़ोन पर बंद करें')}</button></p>` : ''}
  ${API && (app || window.OWNER_PAGE) ? `<p class="small">${DEV ? `<span class="ok">✓ ${L('This phone is remembered: the owner app opens without signing in (for 30 days from the last use). Log out to forget it.', 'यह फ़ोन याद है: संचालक ऐप बिना साइन इन खुलता है (आखिरी इस्तेमाल से 30 दिन)। भूलने के लिए लॉग आउट करें।')}</span>` : `${L('This phone is not remembered, so you sign in each time.', 'यह फ़ोन याद नहीं है, इसलिए हर बार साइन इन करना पड़ता है।')} <button class="sm pri" data-act="remember">${L('Remember this phone', 'यह फ़ोन याद रखें')}</button>`}</p>` : ''}
  <p class="muted small">${L('Email alerts (below) keep working too.', 'ईमेल अलर्ट (नीचे) भी चालू रहेंगे।')}</p>`;
}
const pushOk = () => !!API && 'serviceWorker' in navigator && 'PushManager' in window && canNotify();
const PUSHC = 'ss-push';   // the service worker reads this: where to ask what is new, and this phone's secret key
const pushCfg = async () => {
  try {
    const c = await caches.open(PUSHC);
    const r = await c.match('/cfg') || await c.match('/owner/cfg');
    return r ? await r.json() : null;
  } catch (e) { return null; }
};
const setPushCfg = async v => {
  if (!v && !('caches' in window)) return;
  const c = await caches.open(PUSHC);
  if (v) await c.put('/cfg', new Response(JSON.stringify(v)));
  else await c.delete('/cfg');
  await c.delete('/owner/cfg');
  try { if (v) localStorage.setItem(KP + 'ss-push', '1'); else localStorage.removeItem(KP + 'ss-push'); } catch (e) {}
};
const u8 = b => { const s = atob(b.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b.length + 3) % 4)); return Uint8Array.from(s, c => c.charCodeAt(0)); };
// is this phone getting alerts? (asks the phone, then the server for the number of phones)
const pushState = async () => {
  if (!pushOk() || !ui.pin) return;
  let on = false;
  try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); const c = await pushCfg(); on = !!(sub && c && c.ep === sub.endpoint && Notification.permission === 'granted'); } catch (e) {}
  let n = ui.pushN; try { n = (await qcall('ownerPush', ui.pin, 'key')).n; } catch (e) {}
  const was = ui.push + '|' + ui.pushN; ui.push = on ? 'on' : 'off'; ui.pushN = n || 0;
  if (was !== ui.push + '|' + ui.pushN && ui.view === 'settings') renderKeep();
};
// @owner-end
let installEvt = null;
/* Owner app: on the owner page the "Add to phone" app opens straight to the owner login (its own icon and name),
   and it can show phone notifications for new requests and chat messages while it is open or in the background. */
const ownerApp = on => { if (window.OWNER_PAGE) return; const l = document.querySelector('link[rel="manifest"]'); if (!l || !(API || DEMO)) return; const want = on ? 'owner.webmanifest' : 'manifest.webmanifest'; if (!l.getAttribute('href').endsWith(want)) l.setAttribute('href', want); };
// @owner-begin
const canNotify = () => 'Notification' in window && 'serviceWorker' in navigator;
const notifyOwner = (title, body, tag) => {
  if (!canNotify() || Notification.permission !== 'granted' || localStorage.getItem(KP + 'ss-notify') === 'off') return;
  if (localStorage.getItem(KP + 'ss-push') === '1') return;   // phone alerts are on: the push alert shows it (no double buzz)
  if (!document.hidden && document.hasFocus && document.hasFocus()) return;   // the owner is looking at the page: the pop-up message is enough
  navigator.serviceWorker.getRegistration().then(reg => { const o = { body, tag, icon: ROOT + 'owner-icon-192.png', badge: ROOT + 'brand/badge.png', data: { url: location.pathname + '#owner' } }; if (reg) reg.showNotification(title, o); else new Notification(title, o); }).catch(() => {});
};
// @owner-end
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; });
const isStandalone = () => !!((window.matchMedia && window.matchMedia('(display-mode: standalone)').matches) || navigator.standalone);
const showApp = () => { if (isStandalone()) return false; try { return localStorage.getItem('mcc-appno') !== '1'; } catch (e) { return true; } };
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent || '');
if ((DEMO || API) && 'serviceWorker' in navigator && location.protocol === 'https:') window.addEventListener('load', () => navigator.serviceWorker.register(ROOT + 'sw.js').catch(() => {}));

// @owner-begin
/* Owner summary: requests and fees for today and this month, and a download that opens in Excel */
const sumOf = (from, to) => { const l = (O.list || []).filter(r => r.created >= from && r.created < to), paid = (O.list || []).flatMap(ledger).filter(e => e.at >= from && e.at < to);
  return { n: l.length, done: l.filter(r => r.status === 'done').length, paidN: paid.filter(e => e.amount >= 0).length, money: paid.reduce((a, e) => a + e.amount, 0), due: l.filter(r => r.status !== 'done').reduce((a, r) => a + Math.max(0, r.fee - received(r)), 0) }; };
const monthStart = (y, m) => new Date(y, m, 1).getTime();
const csvCell = v => { v = v == null ? '' : String(v); if (/^[=+\-@]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
const STN = { new: 'Sent to shop', review: 'Received by shop', correction: 'Correction asked', preview: 'Preview sent', signed: 'Signed, waiting for payment', paid: 'Payment sent', submitted: 'Submitted', done: 'Completed' };
// @owner-end
Object.assign(A, {
// @owner-begin
  summary: () => {
    const now = new Date(), d0 = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime(), m0 = monthStart(now.getFullYear(), now.getMonth()), m1 = monthStart(now.getFullYear(), now.getMonth() + 1), p0 = monthStart(now.getFullYear(), now.getMonth() - 1);
    const T = sumOf(d0, d0 + 864e5), M = sumOf(m0, m1), Pm = sumOf(p0, m0);
    const mn = t => new Date(t).toLocaleDateString(ui.lang === 'hi' ? 'hi-IN' : 'en-IN', { month: 'long', year: 'numeric' });
    const row = (k, a, b, c) => `<tr><td>${k}</td><td><b>${a}</b></td><td><b>${b}</b></td><td>${c}</td></tr>`;
    openModal(L('Summary', 'सारांश'), `<table class="kv sumt"><thead><tr><th></th><th>${L('Today', 'आज')}</th><th>${esc(mn(m0))}</th><th>${esc(mn(p0))}</th></tr></thead><tbody>
      ${row(L('New requests', 'नए आवेदन'), T.n, M.n, Pm.n)}${row(L('Completed (of these)', 'पूरे हुए (इनमें से)'), T.done, M.done, Pm.done)}${row(L('Payments received', 'भुगतान मिले'), T.paidN, M.paidN, Pm.paidN)}${row(L('Fees collected', 'फीस मिली'), rupee(T.money), rupee(M.money), rupee(Pm.money))}${row(L('Fees still to come', 'फीस बाकी'), rupee(T.due), rupee(M.due), rupee(Pm.due))}
      </tbody></table><p class="muted small">${L('Fees count when you press "Payment received".', 'फीस तब गिनी जाती है जब आप "भुगतान मिला" दबाते हैं।')} ${L('Advances count when you confirm them.', 'अग्रिम पुष्टि करने पर गिना जाता है।')}</p>
      <div class="row"><button class="pri" data-act="sumXls" data-arg="${m0}|${m1}">${ic('download')}${L('Download this month (Excel)', 'इस महीने की सूची (Excel)')}</button><button data-act="sumXls" data-arg="${p0}|${m0}">${ic('download')}${L('Last month', 'पिछला महीना')}</button><button data-act="sumXls" data-arg="0|${m1}">${ic('download')}${L('All', 'सभी')}</button></div>`);
  },
  sumXls: a => {
    const [from, to] = a.split('|').map(Number), l = (O.list || []).filter(r => r.created >= from && r.created < to).sort((x, y) => x.created - y.created);
    const head = ['Request ID', 'Date', 'Name', 'Mobile', 'Service', 'Status', 'Fee (Rs)', 'Paid', 'Paid on', 'Net received (Rs)'];
    const dt = t => t ? new Date(t).toLocaleString('en-IN', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' }) : '';
    const rows = l.map(r => [r.id, dt(r.created), r.name, r.mobile, (r.svcName && (r.svcName.en || r.svcName.hi)) || r.svc, r.print && r.status === 'signed' ? 'Prints ready, waiting for payment' : r.status === 'paid' && r.paid ? 'Payment confirmed' : STN[r.status] || r.status, Number(r.fee) || 0, r.paid ? 'Yes' : 'No', received(r) ? dt(r.payAt) : '', received(r)]);
    const tot = l.reduce((x, r) => x + received(r), 0);
    rows.push([], ['Total collected', '', '', '', '', '', '', '', '', tot]);
    const csv = '\ufeff' + [head].concat(rows).map(x => x.map(csvCell).join(',')).join('\r\n');
    const nm = from ? new Date(from).toLocaleDateString('en-IN', { month: 'short', year: 'numeric' }).replace(/\s+/g, '-') : 'all';
    saveBlob(new Blob([csv], { type: 'text/csv;charset=utf-8' }), safeName(((P && P.shop && P.shop.name) || 'Shop') + ' requests ' + nm) + '.csv');
  },
// @owner-end
  visit: () => { ui.role = 'customer'; startBooking(); go('visit'); },
  vday: a => { ui.vday = a; ui.vtime = ''; renderKeep(); },
  vtime: a => { ui.vtime = a; renderKeep(); },
  retrySlots: () => refreshSlots(),
  visitBook: async (a, b) => {
    if (bookingBusy) return;
    if (checkingReceipt) return toast(L('Checking your last booking…','पिछली बुकिंग जाँच रहे हैं…'));
    const name = val('vname'), mobile = mob(val('vmob'));
    if (!ui.vtime) return toast(L('Please choose a time.', 'कृपया समय चुनें।'));
    if (!name || !/^[6-9]\d{9}$/.test(mobile)) return toast(L('Please enter your name and a 10-digit mobile number.', 'कृपया नाम और 10 अंकों का मोबाइल नंबर लिखें।'));
    const day = ui.vday, time = ui.vtime;
    if (!VS?.days.find(d => d.date === day)?.slots.some(t => t.t === time && t.free > 0))
      return toast(L(...ERR.SLOTFULL));
    bookingBusy = true;
    $('#bookingPanel').disabled = true;
    const generation = ++slotVersion;
    try {
      const { r, token } = await views.booking({ ui, submit: { name, mobile, val, bookingToken, clearVisitAttempt, call } });
      historyVersion++;
      storeReceipt(r, token);
      const v = r.visit;
      if (ui.view !== 'visit') return;
      ui.vtime = '';
      render(); refreshSlots();
      views.booking({ receipt: { v, openModal }, P, L, esc, ic, vchip, fdate, hm });
    } catch (e) {
      const k = fail(e);
      if (ui.view === 'visit' && generation === slotVersion && (k === 'SLOT' || k === 'SLOTFULL')) {
        ui.vtime = '';
        const rejected = VS?.days.find(d => d.date === day)?.slots.find(t => t.t === time);
        if (rejected) rejected.free = 0;
        renderKeep();
        await refreshSlots();
      }
    } finally {
      bookingBusy = false;
      const panel = $('#bookingPanel');
      if (panel) panel.disabled = false;
    }
  },
  visitCancel: async (a, b) => {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = L('Tap again to cancel', 'रद्द करने के लिए फिर दबाएँ'); return; }
    if (checkingReceipt) return;
    const k = myVisitKeys().find(x => x.id === a); if (!k) return;
    try { const cancelled = await call('visitCancel', k.id, k.key);
      if (checkingReceipt) return loadMyVisits();
      historyVersion++;
      MV = MV.map(x => x.id === k.id ? { ...cancelled, key: k.key } : x);
      renderKeep(); refreshSlots(); toast(L('Visit cancelled', 'विज़िट रद्द हो गई')); } catch (e) { fail(e); }
  },
// @owner-begin
  moreVisits: ()=>{visitLimit+=30;render();},
  moveVisit: async (id,b)=>{
    const token=ui.pin, previous=O.visits.find(x=>x.id===id);
    try {
      const slots=await call('visitSlots');
      if (!b.isConnected || token!==ui.pin) return;
      const options=slots.days.flatMap(day=>day.slots.filter(s=>s.free>0 && (day.date!==previous.date || s.t!==previous.time))
        .map(s=>`<option value="${esc(day.date)}|${esc(s.t)}">${esc(fdate(day.date,true))} · ${esc(hm(s.t))}</option>`));
      if (!options.length) return toast(L('No other times available.','अन्य समय उपलब्ध नहीं हैं।'));
      movingVisit=previous;
      openModal(L('Reschedule visit','विज़िट का समय बदलें'),`<b>${esc(previous.name)}</b><p>${esc(fdate(previous.date,true))} · ${esc(hm(previous.time))}</p>
        <label for="moveSlot">${L('New time','नया समय')}</label><select id="moveSlot">${options.join('')}</select>
        <p>${L('Confirm the time with the customer first. This does not send a message.','पहले ग्राहक से समय तय करें। कोई संदेश नहीं भेजा जाएगा।')}</p>
        <button class="pri" data-act="ovisit" data-arg="${esc(id)}|move">${L('Save new time','नया समय सेव करें')}</button>`);
    } catch(e){ownerErr(e);}
  },
  ovisit: async (a,b)=>{
    const [id,act]=a.split('|'),token=ui.pin;
    const previous=act==='move'?movingVisit:O.visits.find(v=>v.id===id);
    if (!previous || previous.id!==id) return;
    if (act==='cancelled' && b.dataset.sure!=='1') {b.dataset.sure='1';b.textContent=L('Tap again','फिर दबाएँ');return;}
    if (act==='remove' && !confirm(L('Permanently remove this closed booking and its receipt?','यह बंद बुकिंग और इसकी रसीद स्थायी रूप से हटाएँ?'))) return;
    const [date,time]=val('moveSlot').split('|');
    b.disabled=true;
    try {
      const v=await call('ownerVisitAct',token,id,act,previous,act==='move'?{date,time}:null);
      if (!O || token!==ui.pin) return;
      O.visits=O.visits.map(x=>x.id===id?v:x).filter(Boolean).sort((a,b)=>(a.date+a.time).localeCompare(b.date+b.time));
      if (act==='move' && b.isConnected) A.closeModal();
      if (ui.view==='visits') render();
    } catch(e) {
      if (/SLOTFULL|CHANGED|SLOT|VISIT/.test(e.message) && token===ui.pin && O) {
        if (act==='move' && b.isConnected) A.closeModal();
        try {const visits=await call('ownerVisits',token); if (O && token===ui.pin) {O.visits=visits;if (ui.view==='visits') render();}}
        catch(err){return ownerErr(err);}
      }
      ownerErr(e);
    } finally {b.disabled=false;}
  },
  editDate: a => { ui.editDate = a || null; render(); if (a) $('#den') && $('#den').focus(); },
  saveDate: async (a,b) => {
    const en = val('den'), date = val('ddate');
    if (!en || !/^\d{4}-\d{2}-\d{2}$/.test(date)) return toast(L('Enter what it is and the last date.', 'क्या है और आखिरी तारीख लिखें।'));
    return changeNotice('dates',ui.editDate,{en,hi:val('dhi'),date,svc:val('dsvc')},b);
  },
  delDate: (a,b)=>{if(confirm(L('Remove this deadline?','यह आखिरी तारीख हटाएँ?'))) return changeNotice('dates',a,null,b);},
// @owner-end
  install: async () => {
    if (installEvt) { installEvt.prompt(); try { const r = await installEvt.userChoice; if (r && r.outcome === 'accepted') A.appNo(); } catch (e) {} installEvt = null; return; }
    const steps = isIOS() ? [L('Open this website in Safari.', 'यह वेबसाइट Safari में खोलें।'), L('Tap the Share button (square with an arrow).', 'शेयर बटन (तीर वाला चौकोर) दबाएँ।'), L('Choose "Add to Home Screen", then Add.', '"Add to Home Screen" चुनें, फिर Add दबाएँ।')]
      : [L('Open this website in Chrome.', 'यह वेबसाइट Chrome में खोलें।'), L('Tap the menu ⋮ at the top right.', 'ऊपर दाईं ओर मेन्यू ⋮ दबाएँ।'), L('Choose "Add to Home screen" or "Install app", then Add.', '"Add to Home screen" या "Install app" चुनें, फिर Add दबाएँ।')];
    openModal(L('Add to your phone', 'फ़ोन में जोड़ें'), `<ol class="howto">${steps.map(s => `<li>${esc(s)}</li>`).join('')}</ol><p class="muted small">${L('The icon opens this website directly. Nothing extra is downloaded.', 'आइकन से यह वेबसाइट सीधे खुलेगी। कुछ अलग डाउनलोड नहीं होता।')}</p><button class="pri wide" data-act="closeModal">${L('OK', 'ठीक है')}</button>`);
  },
// @owner-begin
  notifyOn: async (a, b) => {
    if (pushOk()) {
      if (b) b.disabled = true;
      try {
        if (await Notification.requestPermission() !== 'granted') return render();
        const reg = await navigator.serviceWorker.ready;
        const { pub } = await call('ownerPush', ui.pin, 'key');
        const old = await reg.pushManager.getSubscription(); if (old) await old.unsubscribe().catch(() => {});
        const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: u8(pub) });
        const r = await call('ownerPush', ui.pin, 'add', sub.endpoint);
        await setPushCfg({ api: API, k: r.k, ep: sub.endpoint, since: Date.now(), name: (P && P.shop && P.shop.name) || '' });
        localStorage.removeItem(KP + 'ss-notify'); ui.push = 'on'; ui.pushN = r.n;
        toast(L('Phone alerts are on', 'फ़ोन अलर्ट चालू हो गए'));
      } catch (e) { if (e && /^[A-Z]{2,12}$/.test(e.message)) ownerErr(e); else toast(L('Could not turn on alerts on this phone. Try again from the app on your home screen.', 'इस फ़ोन पर अलर्ट चालू नहीं हो सके। होम स्क्रीन वाले ऐप से फिर कोशिश करें।')); }
      return render();
    }
    if (!canNotify()) return; try { const p = await Notification.requestPermission(); if (p === 'granted') { localStorage.removeItem(KP + 'ss-notify'); toast(L('Notifications are on', 'सूचनाएँ चालू हो गईं')); navigator.serviceWorker.getRegistration().then(r => r && r.showNotification(L('Notifications are on', 'सूचनाएँ चालू हैं'), { body: L('You will see new requests and chat messages here.', 'नए आवेदन और चैट संदेश यहाँ दिखेंगे।'), tag: 'test', icon: ROOT + 'owner-icon-192.png' })); } } catch (e) {} render(); },
  notifyOff: async () => {
    try { localStorage.setItem(KP + 'ss-notify', 'off'); } catch (e) {}
    const c = await pushCfg();
    if (c) { try { const r = await call('ownerPush', ui.pin, 'del', c.ep); ui.pushN = r.n; } catch (e) {} try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) {} await setPushCfg(null); ui.push = 'off'; }
    render();
  },
  pushTest: async () => { try { await call('ownerPush', ui.pin, 'test'); toast(L('Test sent. It should show in a few seconds.', 'टेस्ट भेजा गया। कुछ सेकंड में दिखना चाहिए।')); } catch (e) { ownerErr(e); } },
  pushAllOff: async (a, b) => {
    if (b.dataset.sure !== '1') { b.dataset.sure = '1'; b.textContent = L('Tap again', 'फिर दबाएँ'); return; }
    try { const r = await call('ownerPush', ui.pin, 'del', '*'); ui.pushN = r.n; } catch (e) { return ownerErr(e); }
    try { const reg = await navigator.serviceWorker.getRegistration(); const sub = reg && await reg.pushManager.getSubscription(); if (sub) await sub.unsubscribe(); } catch (e) {}
    await setPushCfg(null); ui.push = 'off'; render(); toast(L('Alerts are off on every phone', 'सभी फ़ोन पर अलर्ट बंद'));
  },
  remember: () => rememberPhone(true),
// @owner-end
  appNo: () => { try { localStorage.setItem('mcc-appno', '1'); } catch (e) {} render(); }
});

(async () => {
  const OWN = location.hash === '#owner' || !!window.OWNER_PAGE || /\/owner\/?$/.test(location.pathname);
  if (!API) {
    if (OWN) try { history.replaceState(null, '', location.pathname + location.search); } catch {}
    try { P = await call('getPublic'); render(); }
    catch { $('#app').innerHTML = `<button data-act="reloadPage">${L('Could not connect. Try again','कनेक्ट नहीं हो सका। फिर कोशिश करें')}</button>`; return; }
    if (OWN) A.role('owner');
    else if (HIST && location.hash) fromHash();
    return;
  }
  const cached = recentCatalogue();
  if (cached) timing?.cacheHit();
  if (OWN) {
    P = cached || window.PUB0;
    ownerResume();
    if (!cached) try {
      const fresh = await sharedCatalogue();
      if (validCatalogue(fresh)) { P = fresh; top(); }
    } catch {}
    return;
  }
  // A recent server response is reusable. A release snapshot needs explicit
  // confirmation from getPublic before it can supply any services or fees.
  const missing = cached && location.hash.startsWith('#svc=') &&
    !cached.services.some(s => s.id === location.hash.slice(5));
  P = cached && !missing ? cached : waitingCatalogue(window.PUB0.shop);
  if (location.hash && !location.hash.startsWith('#req=')) await fromHash();
  else if (location.hash) { render(); fromHash(); }
  else {
    if (window.initialLanguage) {
      ui.lang = window.initialLanguage;
      langChosen = true;
      saveUi();
      delete window.initialLanguage;
    }
    render();
    if (['findSvc', 'toSvc', 'toTrack', 'lang', 'help'].includes(window.initialAction)) A[window.initialAction]();
    delete window.initialAction;
  }
  if (!catalogueLoading) return;
  if (API && !OWN && !location.hash && navigator.connection?.effectiveType === '4g') {
    setTimeout(() => {
      if (ui.view === 'home' && !document.hidden)
        (window.requestIdleCallback || setTimeout)(() => { if (ui.view === 'home' && !document.hidden) warmFeature('form'); });
    }, 1800);
  }
  if (!location.hash && document.hidden)
    await new Promise(resolve => document.addEventListener('visibilitychange',resolve,{once:true}));
  await loadCatalogue(!!missing);
})();
}
