# Builds: index.html (sugamseva.com: real site, calls the Apps Script customer link as an API), demo.html (browser demo) and apps-script/Index.html + Core.gs
import os
d=os.path.dirname(os.path.abspath(__file__))
r=lambda p:open(os.path.join(d,p),encoding='utf-8').read()
shell,core,mock,app=r('src/shell.html'),r('src/core.js'),r('src/mock.js'),r('src/app.js')
init='''(function(){var m=mockDb();window.MOCK=makeCore(m.db);if(m.fresh){try{var x=mockSeed(window.MOCK);localStorage.setItem('demo-mcc-emitra-ui2',JSON.stringify({lang:'en',mine:[{id:x.id,key:x.key,mobile:x.mobile,name:'Sunita Sharma',svcName:{en:'Aadhaar update (address, name, DOB)',hi:'आधार अपडेट (पता, नाम, जन्मतिथि)'}}]}))}catch(e){console.error(e)}}})();'''
qr=r('src/vendor/qrcode.min.js')
shell=shell.replace('<!--QR-->','<script>\n'+qr+'\n</script>')
pwa='<link rel="manifest" href="manifest.webmanifest">\n<link rel="apple-touch-icon" href="apple-touch-icon.png">\n<link rel="icon" type="image/png" href="icon-192.png">'
demo=shell.replace('<!--PWA-->',pwa).replace('<!--MOCK-->','<script>\n'+core+'\n'+mock+'\n'+init+'\n</script>').replace('<!--APP-->',app)
open(os.path.join(d,'demo.html'),'w',encoding='utf-8').write(demo)
API='https://script.google.com/macros/s/AKfycbwxjdC11QOLW-LgVN-W_bPni5jTqOFIYe3XH1XXpcTNEXMLQ0UmyRHwkOzfNJyRUvCF/exec'  # customer link (Anyone)
pub0=r('src/pub-snapshot.json').strip().replace('</','<\\/')  # services/notices copy shown on first visit until the live copy arrives
import re,json
# website owner login (sugamseva.com/#owner): Google sign-in client ID and shop Gmail come from CLIENT in apps-script/Code.gs (one place to edit)
cl=r('apps-script/Code.gs')
gv=lambda k:(re.search(k+r":\s*'([^']*)'",cl) or [None,''])[1]
gcid,gacct=gv('googleClientId'),gv('googleAccount')
brand='window.BRAND='+json.dumps({'gcid':gcid,'gacct':gacct if gcid else ''})+';'
site=shell.replace('<!--PWA-->',pwa).replace('<!--MOCK-->','<script>window.API_URL='+repr(API)+';window.PUB0='+pub0+';'+brand+'</script>').replace('<!--APP-->',app)
open(os.path.join(d,'index.html'),'w',encoding='utf-8').write(site)
os.makedirs(os.path.join(d,'apps-script'),exist_ok=True)
open(os.path.join(d,'apps-script/Index.html'),'w',encoding='utf-8').write(shell.replace('<!--PWA-->','').replace('<!--MOCK-->','').replace('<!--APP-->',app))
open(os.path.join(d,'apps-script/Core.gs'),'w',encoding='utf-8').write(core)
print('built'+('' if gcid else ' (website owner login off: googleClientId empty in apps-script/Code.gs)'))
