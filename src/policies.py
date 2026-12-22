"""Policy pages of the website (terms, privacy, refund, shipping, contact), in English and Hindi.
Address, phone and shop hours come from src/pub-snapshot.json. Change UPDATED when the text changes."""
import html

UPDATED = ('22 December 2026', '22 दिसंबर 2026')
DAYS = (['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
        ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'])

# slug: (title, sections); every text is (English, Hindi); a section is (heading, [paragraphs])
PAGES = {
 'terms': (('Terms and conditions', 'नियम और शर्तें'), [
  (('What we do', 'हम क्या करते हैं'), [
   ('We help you fill and submit applications and forms, such as Aadhaar, PAN, certificates, scholarship, college and exam forms. We are a service shop. We do not issue the documents and we do not decide on applications. The government department, university or board does.',
    'हम आधार, पैन, प्रमाण पत्र, छात्रवृत्ति, कॉलेज और परीक्षा जैसे आवेदन और फॉर्म भरने और जमा करने में आपकी मदद करते हैं। हम एक सेवा केंद्र हैं। दस्तावेज़ हम जारी नहीं करते और आवेदन पर फैसला भी हम नहीं करते। यह संबंधित सरकारी विभाग, विश्वविद्यालय या बोर्ड करता है।')]),
  (('Your part', 'आपकी ज़िम्मेदारी'), [
   ('Send correct details and genuine documents that belong to you, or that you are allowed to use. Check the filled form carefully before you sign. After you sign, we submit the form as you approved it.',
    'सही जानकारी और असली दस्तावेज़ भेजें, जो आपके हों या जिन्हें इस्तेमाल करने की आपको अनुमति हो। साइन करने से पहले भरा हुआ फॉर्म ध्यान से जाँचें। साइन के बाद हम फॉर्म वैसे ही जमा करते हैं जैसा आपने स्वीकार किया।')]),
  (('Fees and payment', 'शुल्क और भुगतान'), [
   ('All prices are in Indian rupees. The fee for each service is shown on this website, and the final fee is shown before you sign. You can pay online, by UPI, or in cash at the shop. Work on the portal starts after payment.',
    'सभी कीमतें भारतीय रुपये में हैं। हर सेवा का शुल्क इस वेबसाइट पर दिखता है और अंतिम शुल्क साइन करने से पहले दिखता है। आप ऑनलाइन, UPI से या दुकान पर नकद भुगतान कर सकते हैं। पोर्टल पर काम भुगतान के बाद शुरू होता है।'),
   ('The service fee is not refundable. See the refund and cancellation page.', 'सेवा शुल्क वापस नहीं होता। रिफंड और रद्द करने का पेज देखें।')]),
  (('Time and result', 'समय और परिणाम'), [
   ('We cannot promise the date or the result of an application, because the department decides both.', 'हम आवेदन की तारीख या परिणाम का वादा नहीं कर सकते, क्योंकि दोनों विभाग तय करता है।')]),
 ]),
 'privacy': (('Privacy policy', 'गोपनीयता नीति'), [
  (('What we collect', 'हम क्या लेते हैं'), [
   ('Your name, mobile number, the documents and details you send for a service, your signature on the form, your payment details (such as the UTR number, payment ID or a payment screenshot), and your chat messages and visit bookings. We never see or store your card number, UPI PIN or bank password.',
    'आपका नाम, मोबाइल नंबर, सेवा के लिए भेजे गए दस्तावेज़ और जानकारी, फॉर्म पर आपके हस्ताक्षर, भुगतान की जानकारी (जैसे UTR नंबर, पेमेंट ID या स्क्रीनशॉट), और आपके चैट संदेश व विज़िट बुकिंग। आपका कार्ड नंबर, UPI PIN या बैंक पासवर्ड हम न देखते हैं, न रखते हैं।')]),
  (('How we use it', 'हम इसका क्या करते हैं'), [
   ('Only to prepare and submit your form, to confirm your payment and to contact you about your request. We do not sell your information or use it for advertising.',
    'केवल आपका फॉर्म तैयार और जमा करने, भुगतान की पुष्टि करने और आपके आवेदन के बारे में संपर्क करने के लिए। हम आपकी जानकारी बेचते नहीं और विज्ञापन के लिए इस्तेमाल नहीं करते।')]),
  (('Who receives it', 'यह किसे मिलती है'), [
   ('The department or portal your form is for. Google, whose private Drive and Sheets we use to store requests. Razorpay, if you pay online: it receives your name, mobile number, request number and the amount, and handles the payment under its own privacy policy.',
    'वह विभाग या पोर्टल जिसके लिए आपका फॉर्म है। Google, जिसकी निजी Drive और Sheets में हम आवेदन रखते हैं। ऑनलाइन भुगतान करने पर Razorpay: उसे आपका नाम, मोबाइल नंबर, आवेदन संख्या और राशि मिलती है, और वह अपनी गोपनीयता नीति के अनुसार भुगतान करता है।')]),
  (('How long we keep it', 'हम इसे कब तक रखते हैं'), [
   ('Your documents, form details and signature picture are deleted 30 days after your work is completed. We keep a short record: request number, name, mobile number, service, dates, payment and approval code. Chats are deleted 30 days after the last message, and visit bookings 30 days after the visit date.',
    'काम पूरा होने के 30 दिन बाद आपके दस्तावेज़, फॉर्म की जानकारी और हस्ताक्षर की तस्वीर हटा दी जाती है। हम छोटा रिकॉर्ड रखते हैं: आवेदन संख्या, नाम, मोबाइल नंबर, सेवा, तारीखें, भुगतान और स्वीकृति कोड। चैट आखिरी संदेश के 30 दिन बाद और विज़िट बुकिंग विज़िट की तारीख के 30 दिन बाद हट जाती है।'),
   ('If your request is not finished, your documents stay until the work is completed or you ask us to delete them.', 'आवेदन अधूरा हो तो दस्तावेज़ काम पूरा होने तक या आपके हटाने को कहने तक रहते हैं।')]),
  (('On your device', 'आपके फ़ोन या कंप्यूटर पर'), [
   ('The website saves your language, your request numbers and codes, and your chat on your own device, so that you can open them again. On a shared phone or computer, remove them with the Remove button on the website. We also collect anonymous page speed figures.',
    'वेबसाइट आपकी भाषा, आवेदन संख्या, कोड और चैट आपके ही डिवाइस पर सेव करती है ताकि आप उन्हें फिर खोल सकें। साझा फ़ोन या कंप्यूटर पर इन्हें वेबसाइट के हटाएँ बटन से हटा दें। हम पेज की गति के गुमनाम आँकड़े भी लेते हैं।')]),
  (('Your choices', 'आपके अधिकार'), [
   ('You can ask us to show, correct or delete your information, or tell us about a problem. Contact the shop with your request number.', 'आप अपनी जानकारी देखने, सुधारने या हटाने के लिए कह सकते हैं, या कोई शिकायत बता सकते हैं। अपनी आवेदन संख्या के साथ दुकान से संपर्क करें।')]),
 ]),
 'refund': (('Refund and cancellation policy', 'रिफंड और रद्द करने की नीति'), [
  (('Before you pay', 'भुगतान से पहले'), [
   ('You can cancel your request free of charge at any time before you pay. Contact the shop with your request number.', 'भुगतान से पहले आप कभी भी बिना किसी शुल्क के आवेदन रद्द कर सकते हैं। अपनी आवेदन संख्या के साथ दुकान से संपर्क करें।')]),
  (('After you pay', 'भुगतान के बाद'), [
   ('The service fee is not refunded once it is paid, even if you cancel or if the department rejects the application. Please check the form and the final fee before you sign and pay.',
    'भुगतान के बाद सेवा शुल्क वापस नहीं होता, चाहे आप आवेदन रद्द करें या विभाग उसे अस्वीकार करे। कृपया साइन और भुगतान से पहले फॉर्म और अंतिम शुल्क जाँच लें।')]),
  (('Extra or duplicate payments', 'अतिरिक्त या दोहरा भुगतान'), [
   ('If you paid twice for the same request, or paid more than the final fee, we refund the extra amount in full.', 'अगर आपने एक ही आवेदन के लिए दो बार या अंतिम शुल्क से ज़्यादा भुगतान किया है, तो अतिरिक्त राशि पूरी वापस की जाती है।'),
   ('Contact the shop with your request number and payment ID or UTR number. Online payments are refunded to the same account or card. The money normally arrives 5 to 7 working days after we issue the refund.',
    'आवेदन संख्या और पेमेंट ID या UTR नंबर के साथ दुकान से संपर्क करें। ऑनलाइन भुगतान उसी खाते या कार्ड में वापस होता है। रिफंड जारी करने के बाद पैसा आम तौर पर 5 से 7 कार्य दिवस में आता है।')]),
  (('Money deducted but payment not shown', 'पैसे कट गए पर भुगतान नहीं दिख रहा'), [
   ('Do not pay again. Open your request and press Check payment again, or contact the shop. If a payment fails, the bank or Razorpay returns the money.', 'दोबारा भुगतान न करें। अपना आवेदन खोलकर भुगतान फिर जाँचें दबाएँ, या दुकान से संपर्क करें। भुगतान असफल होने पर बैंक या Razorpay पैसा वापस करता है।')]),
 ]),
 'shipping': (('Shipping and delivery policy', 'शिपिंग और डिलीवरी नीति'), [
  (('We do not ship goods', 'हम कोई सामान नहीं भेजते'), [
   ('We provide services, so nothing is sent by courier and there is no shipping charge.', 'हम सेवाएँ देते हैं, इसलिए कूरियर से कुछ नहीं भेजा जाता और कोई शिपिंग शुल्क नहीं है।')]),
  (('How you receive your work', 'आपको काम कैसे मिलता है'), [
   ('You can follow each step on this website under Track, with your request number, mobile number and 6-digit code. When your form is submitted you see the application number there. If the shop adds a receipt or certificate, you can open it on the same page.',
    'इस वेबसाइट पर आवेदन देखें में आवेदन संख्या, मोबाइल नंबर और 6 अंकों के कोड से आप हर चरण देख सकते हैं। फॉर्म जमा होने पर आवेदन क्रमांक वहीं दिखता है। दुकान रसीद या प्रमाण पत्र जोड़े तो वह भी उसी पेज पर खुलता है।'),
   ('Cards or certificates that a department sends by post come directly from the department, to the address in your application. How long this takes depends on the department.', 'जो कार्ड या प्रमाण पत्र विभाग डाक से भेजता है, वे सीधे विभाग से आपके आवेदन वाले पते पर आते हैं। इसमें लगने वाला समय विभाग पर निर्भर है।')]),
 ]),
 'contact': (('Contact us', 'संपर्क करें'), []),
}
CSS = """body{margin:0;font:17px/1.6 system-ui,'Noto Sans Devanagari',sans-serif;background:#fffaf4;color:#24121a}
header,footer{background:#7a1636;color:#fff;padding:14px max(5vw,16px)}header{display:flex;justify-content:space-between;align-items:center;gap:12px}
header a,footer a{color:#fff}header a{font-weight:700;text-decoration:none;font-size:19px}footer nav{display:flex;flex-wrap:wrap;gap:4px 18px}footer a{padding:8px 0}
button{font:inherit;min-height:44px;padding:6px 16px;border:1px solid #fff;border-radius:12px;background:none;color:#fff}
main{max-width:720px;margin:0 auto;padding:20px 16px 40px;overflow-wrap:anywhere}h1{font-size:28px;line-height:1.25}h2{font-size:20px;margin:26px 0 4px}p{margin:6px 0}.muted{color:#6b5560}main a{color:#7a1636}
html[lang=en] .hi,html[lang=hi] .en{display:none}"""
SCRIPT = """(()=>{const K='mcc-emitra-ui2',d=document.documentElement;let l=/^en(?!-IN)/i.test(navigator.languages?.[0]||navigator.language)?'en':'hi';
try{const u=JSON.parse(localStorage.getItem(K));if(u?.lc&&['en','hi'].includes(u.lang))l=u.lang}catch{}d.lang=l;
window.flip=()=>{d.lang=d.lang==='hi'?'en':'hi';try{localStorage.setItem(K,JSON.stringify({...JSON.parse(localStorage.getItem(K)||'{}'),lang:d.lang,lc:1}))}catch{}}})();"""

def both(tag, text, attrs=''):
    return ''.join(f'<{tag} class="{lang}" lang="{lang}"{attrs}>{html.escape(t)}</{tag}>' for lang, t in zip(('en', 'hi'), text))

def nav(root):
    return ''.join(f'<a href="{root}{slug}/">{both("span", title)}</a>' for slug, (title, _) in PAGES.items())

def contact(shop):
    e, h = html.escape, shop['hours']
    days = [[names[d] for d in h['days']] for names in DAYS]
    rows = [(('Shop', 'दुकान'), e(shop['name'] + ', ' + shop['sub'])), (('Address', 'पता'), e(shop['addr'])),
            (('Phone and WhatsApp', 'फ़ोन और WhatsApp'), f'<a href="tel:+91{e(shop["phone"])}">+91 {e(shop["phone"])}</a>')]
    out = ''.join(f'<h2>{both("span", label)}</h2><p>{value}</p>' for label, value in rows if value)
    out += f'<h2>{both("span", ("Open", "खुलने का समय"))}</h2>' + both('p', [f'{h["open"]} - {h["close"]}, ' + ', '.join(d) for d in days])
    return out + f'<h2>{both("span", ("Help or complaint", "मदद या शिकायत"))}</h2>' + both('p', (
        'Call the shop, or use the chat on this website. Please keep your request number ready.', 'दुकान पर कॉल करें या इस वेबसाइट की चैट में लिखें। अपनी आवेदन संख्या तैयार रखें।'))

def page(slug, shop, url):
    title, sections = PAGES[slug]
    body = contact(shop) if slug == 'contact' else ''.join(
        f'<h2>{both("span", head)}</h2>' + ''.join(both('p', text) for text in texts) for head, texts in sections)
    shown = both('p', [f'{a}: {b}' for a, b in zip(('Last updated', 'पिछला बदलाव'), UPDATED)]).replace('class="', 'class="muted ')
    canonical = f'<link rel="canonical" href="{url}{slug}/">' if url else ''
    return f'''<!DOCTYPE html>
<html lang="hi">
<head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>{html.escape(title[0])} · {html.escape(shop['name'])}</title>
<meta name="description" content="{html.escape(title[0] + ' of ' + shop['name'] + ' ' + shop['sub'])}">{canonical}
<link rel="icon" type="image/png" href="../icon-192.png">
<style>{CSS}</style>
<script>{SCRIPT}</script>
</head>
<body>
<header><a href="../">{html.escape(shop['name'])}</a><button onclick="flip()"><span class="en" lang="hi">हिंदी</span><span class="hi" lang="en">English</span></button></header>
<main><h1>{both('span', title)}</h1>{shown}{body}</main>
<footer><nav>{nav('../')}</nav></footer>
</body>
</html>
'''
