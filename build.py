# Builds: index.html (sugamseva.com: real site, calls the Apps Script customer link as an API), demo.html (browser demo) and apps-script/Index.html + Core.gs
import os,re,hashlib
d=os.path.dirname(os.path.abspath(__file__))
r=lambda p:open(os.path.join(d,p),encoding='utf-8').read()
shell,core,mock,app=r('src/shell.html'),r('src/core.js'),r('src/mock.js'),r('src/app.js')
import sys; sys.path.insert(0,os.path.join(d,'src')); import minify
# smaller pages: comments and indentation are left out of the script and styles (the code itself is unchanged)
import pages
customer_app=minify.js(pages.views(r,pages.customer(app)))
owner_app=minify.js(pages.views(r,app))
embedded_app=minify.js(pages.views(r,app,embedded=True))
compact_styles=lambda shell:re.sub(r'(<style>)([\s\S]*?)(</style>)',lambda m:m.group(1)+'\n'+minify.css(m.group(2))+m.group(3),shell)
public_shell=compact_styles(pages.customer_shell(shell))
shell=compact_styles(shell)
import html as H
init='''(function(){var m=mockDb();window.MOCK=makeCore(m.db);window.MOCKPAY=m.db.rzp.fakePay;if(m.fresh){try{var x=mockSeed(window.MOCK);localStorage.setItem('demo-mcc-emitra-ui2',JSON.stringify({lang:'en',mine:[{id:x.id,key:x.key,mobile:x.mobile,name:'Sunita Sharma',svcName:{en:'Aadhaar update (address, name, DOB)',hi:'आधार अपडेट (पता, नाम, जन्मतिथि)'}}]}))}catch(e){console.error(e)}}})();'''
qr=r('src/vendor/qrcode.min.js')
import policies
dom=r('CNAME').strip() if os.path.exists(os.path.join(d,'CNAME')) else ''
url='https://'+dom+'/' if dom else ''
policy=lambda root:'<nav class="policy">'+policies.nav(root)+'</nav>'
public_shell=public_shell.replace('<!--POLICY-->',policy('./'))
shell=shell.replace('<!--POLICY-->',policy(url))   # demo and Google link: full addresses
shellq=shell.replace('<!--QR-->','<script>\n'+qr+'\n</script>')   # demo and the Google owner link: QR maker inside the page
public_shell=public_shell.replace('<!--QR-->','').replace('min-height:70vh" aria-busy="true"', 'min-height:100vh" aria-busy="true"')
shell=shell.replace('<!--QR-->','')                                 # website: loads src/vendor/qrcode.min.js only at the pay step
# Reserve the viewport while the static site streams its inline catalogue and app.
# Otherwise the footer can paint first and jump below the fold on startup.
shell=shell.replace('style="min-height:70vh" aria-busy="true"', 'style="min-height:100vh" aria-busy="true"')
# Google search and WhatsApp/Facebook link previews (website only)
TITLE='Sugam Seva · eMitra Kendra'
DESC='Sugam Seva eMitra Kendra: Aadhaar, PAN, Jan Aadhaar, certificates, scholarship and exam forms. Send documents from your phone, sign online, pay by UPI and track your request. हिंदी और English.'
def seo(index):
    if not index: return '<meta name="robots" content="noindex">'
    e=H.escape; t=[f'<meta name="description" content="{e(DESC)}">',f'<meta property="og:type" content="website">',f'<meta property="og:site_name" content="{e(TITLE)}">',f'<meta property="og:title" content="{e(TITLE)}">',f'<meta property="og:description" content="{e(DESC)}">','<meta property="og:locale" content="hi_IN">','<meta name="twitter:card" content="summary">']
    if url: t+= [f'<link rel="canonical" href="{url}">',f'<meta property="og:url" content="{url}">',f'<meta property="og:image" content="{url}icon-512.png">','<meta property="og:image:width" content="512">','<meta property="og:image:height" content="512">']
    ld={'@context':'https://schema.org','@type':'LocalBusiness','name':'Sugam Seva eMitra Kendra','description':DESC}
    if url: ld.update({'url':url,'image':url+'icon-512.png'})
    t.append('<script type="application/ld+json" id="shopld">'+json.dumps(ld,ensure_ascii=False).replace('</','<\\/')+'</script>')
    return '\n'.join(t)
pwa='<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="apple-touch-icon.png">\n<link rel="icon" type="image/png" href="icon-192.png">'
demo=pages.fonts(shellq,'./').replace('<!--SEO-->',seo(False)).replace('<!--PWA-->',pwa).replace('<!--MOCK-->','<script>\n'+core+'\n'+mock+'\n'+init+'\n</script>').replace('<!--APP-->',embedded_app)
open(os.path.join(d,'demo.html'),'w',encoding='utf-8').write(demo)
API='https://script.google.com/macros/s/AKfycbwxjdC11QOLW-LgVN-W_bPni5jTqOFIYe3XH1XXpcTNEXMLQ0UmyRHwkOzfNJyRUvCF/exec'  # customer link (Anyone)
pub0=r('src/pub-snapshot.json').strip().replace('</','<\\/')  # services/notices copy shown on first visit until the live copy arrives
import json
# Match the public JSON serialization on the server. Only an exact match
# can use the website copy instead of downloading the same JSON from Google.
snapshot_version=hashlib.sha256(json.dumps(json.loads(r('src/pub-snapshot.json')),ensure_ascii=False,separators=(',',':')).encode()).hexdigest()
# website owner login (sugamseva.com/#owner): Google sign-in client ID and shop Gmail come from CLIENT in apps-script/Code.gs (one place to edit)
cl=r('apps-script/Code.gs')
gv=lambda k:(re.search(k+r":\s*'([^']*)'",cl) or [None,''])[1]
gcid,gacct=gv('googleClientId'),gv('googleAccount')
brand='window.BRAND='+json.dumps({'gcid':gcid,'gacct':gacct if gcid else ''})+';'
site=pages.landing(pages.fonts(public_shell,'./',localized=True),app).replace('<!--SEO-->',seo(True)).replace('<!--PWA-->',pwa).replace('<!--MOCK-->','<script>window.API_URL='+repr(API)+';window.PUB_VERSION='+repr(snapshot_version)+';window.PUB0='+pub0+';</script>').replace('<!--APP-->',customer_app)
open(os.path.join(d,'index.html'),'w',encoding='utf-8').write(site)
for slug in policies.PAGES:
    os.makedirs(os.path.join(d,slug),exist_ok=True)
    open(os.path.join(d,slug,'index.html'),'w',encoding='utf-8').write(policies.page(slug,json.loads(r('src/pub-snapshot.json'))['shop'],url))
# owner app page (/owner/): the same site, opened on the owner login, with the owner app icon and name.
# Phones (iPhone above all) take the app's start page from the page that was open when it was added, so the owner needs its own page.
own=pages.fonts(shell,'../',localized=True).replace('<!--SEO-->','<meta name="robots" content="noindex">').replace('<!--PWA-->',pwa.replace('href="manifest.webmanifest"','href="../owner.webmanifest"').replace('href="apple-touch-icon.png"','href="../apple-touch-icon.png"').replace('href="icon-192.png"','href="../icon-192.png"')).replace('<!--MOCK-->','<script>window.ROOT="../";window.OWNER_PAGE=1;if(!location.hash)history.replaceState(null,"","#owner");window.API_URL='+repr(API)+';window.PUB_VERSION='+repr(snapshot_version)+';window.PUB0='+pub0+';'+brand+'</script>').replace('<!--APP-->',owner_app)
own=re.sub(r'<title>[^<]*</title>','<title>Sugam Seva Owner</title>',own,count=1)
os.makedirs(os.path.join(d,'owner'),exist_ok=True)
open(os.path.join(d,'owner/index.html'),'w',encoding='utf-8').write(own)
os.makedirs(os.path.join(d,'apps-script'),exist_ok=True)
open(os.path.join(d,'apps-script/Index.html'),'w',encoding='utf-8').write(pages.fonts(shellq,url).replace('<!--SEO-->','').replace('<!--PWA-->','').replace('<!--MOCK-->','').replace('<!--APP-->',embedded_app))
open(os.path.join(d,'apps-script/Core.gs'),'w',encoding='utf-8').write(core)
print('built'+('' if gcid else ' (website owner login off: googleClientId empty in apps-script/Code.gs)'))

# iPhone home screen name: fixed from each manifest's short_name (else iPhone uses the page title, which can show an unread count)
import json as _j
for _p, _m in (('index.html', 'manifest.webmanifest'), ('owner/index.html', 'owner.webmanifest')):
    _root = os.path.dirname(os.path.abspath(__file__)); _p = os.path.join(_root, _p); _m = os.path.join(_root, _m)
    if os.path.exists(_p) and os.path.exists(_m):
        _t = _j.load(open(_m, encoding='utf-8')).get('short_name', '')
        _h = open(_p, encoding='utf-8').read()
        if _t and 'apple-mobile-web-app-title' not in _h:
            _h = _h.replace('<link rel="manifest"', '<meta name="apple-mobile-web-app-title" content="' + _t.replace('&', '&amp;').replace('"', '&quot;') + '">\n<link rel="manifest"', 1)
            open(_p, 'w', encoding='utf-8').write(_h)
