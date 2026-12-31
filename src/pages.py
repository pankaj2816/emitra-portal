"""Static site variants. The demo and Apps Script HTML remain self-contained."""
import hashlib
from pathlib import Path
import html
import json
import re
import subprocess

# Move customer-only feature strings and the shared tracking renderers with
# the corresponding views. Embedded pages keep their original lexical scope.
FEATURE_ERRORS = {
    'booking': ('VISIT','NOVISIT','SLOTFULL','SLOT','VISITMAX'),
    'chat': ('CHATDETAILS','SLOW'),
    'form': ('PRINT','PRIVATE','SCHEMA','INTERRUPTED','UNCERTAIN','CONSENT','CONSENT_UP'),
    'tracking': ('CONSENT_SIGN','UTRUSED'),
}

# These handlers can only be invoked from controls rendered by their module.
# Package their bilingual messages with that same versioned download.
ACTION_RANGES = {
    'form': [('function canLeaveApplication()', 'if (HIST) window.addEventListener'),
             ('  submitReq: async', '  resend: async')],
    'tracking': [('  resend: async', '  custFile: async'),
                 ('async function checkChange(scope)', 'const A = {')],
    'booking': [('  visitBook: async', '  },\n',)],
}

def action_text(source, name):
    messages = []
    def extract(match):
        key = name + str(len(messages))
        messages.append(key + ':[' + match[1] + '],')
        return 'L(...ERR.' + key + ')'
    for first, last in ACTION_RANGES.get(name, []):
        start = source.index(first)
        stop = source.index(last, start)
        part = re.sub(r"\bL\(('(?:[^'\\]|\\.)*', *'(?:[^'\\]|\\.)*')\)", extract, source[start:stop])
        source = source[:start] + part + source[stop:]
    return source, messages

def views(read, source, embedded=False):
    modules = {}
    # The picker lives in the owner bundle. Customer icons ship only on demand.
    icons = read('src/document-icons.js')
    source = source.replace('// @document-icons', icons)
    for name in ('booking', 'payment', 'chat', 'tracking', 'form', 'files', 'history', 'approval', 'faq', 'timing'):
        path = 'src/features/' + name + '.js'
        # Inline shared document controls into either entry point to avoid a second round trip.
        body = read('src/features/tracking.js' if name == 'form' else path)
        if name in ('form','tracking'):
            if not embedded:
                body = body.replace('// @document-icons', icons)
            drop = 'form' if name == 'tracking' else 'tracking'
            body = re.sub(r'  // @'+drop+r'-begin\n.*?  // @'+drop+r'-end\n', '', body, flags=re.S)
            assert ('function vService' in body) == (name == 'form')
            assert ('const NEXT_C' in body) == (name == 'tracking')
        assert body.startswith('export default function ')
        if embedded:
            modules[name] = body.removeprefix('export default ')
        else:
            source, lines = action_text(source, name)
            if name in FEATURE_ERRORS:
                pattern = r'^  (?:' + '|'.join(FEATURE_ERRORS[name]) + r'): .*?$'
                errors = [m.group() for m in re.finditer(pattern,source,re.M)]
                assert len(errors) == len(FEATURE_ERRORS[name])
                lines.extend(errors)
                if 'function vLogin' not in source:
                    source = re.sub(pattern,'',source,flags=re.M)
            if lines:
                body += '\nexport const errors = {\n' + '\n'.join(lines) + '\n};\n'
            if name == 'timing':
                body = subprocess.run(['node', str(Path(__file__).with_name('compact.cjs')), '--module'],
                    input=body, text=True, encoding='utf-8', stdout=subprocess.PIPE, check=True).stdout
            if name == 'tracking':
                helpers = ''
                for start,stop in [('const ST = {','const svcById ='), ('const STEP_S =','function vTrack()'),
                                  ('const trDoc =','/* ---------- files ---------- */'),('const voidNote =','// @owner-begin')]:
                    i = source.index(start)
                    j = source.index(stop,i) if start != 'const voidNote =' else source.index('\n',i)
                    helpers += source[i:j] + '\n'
                    if 'function vLogin' not in source:
                        source = source[:i]+source[j:]
                body = body.replace('chip, nm, timeline, fmt, voidNote, trDoc,','nm, fmt,')
                body = body.replace('  const NEXT_C',helpers+'  const NEXT_C')
                if 'function vLogin' not in source:
                    source = source.replace('chip, nm, timeline, fmt, voidNote, trDoc, ui','nm, fmt, ui')
            # Keep published snapshots for tabs that import a feature after a release.
            if name in ('booking','chat','tracking','form'):
                import minify
                shell = read('src/shell.html')
                if name in ('form','tracking'):
                    styles = shell[shell.index('.svchead{'):shell.index('.nextbox{')]
                    if name == 'tracking':
                        styles += shell[shell.index('.nextbox{'):shell.index('.logincard{')]
                elif name == 'booking':
                    styles = shell.split('/* visit booking */')[1].split('@media(prefers-color-scheme:dark)')[0]
                else:
                    styles = shell[shell.index('.chead{'):shell.index('.qrep{')] + shell[shell.index('.cin textarea{'):shell.index('#bnav button{position:relative}')]
                body += "\nconst style = document.createElement('style');\nstyle.textContent = " + json.dumps(minify.css(styles)) + ";\ndocument.head.append(style);\n"
            version = hashlib.sha256(body.encode()).hexdigest()[:12]
            asset = Path('src/features') / version / (name + '.js')
            output = Path(__file__).resolve().parent.parent / asset
            output.parent.mkdir(exist_ok=True)
            output.write_bytes(body.encode())
            modules[name] = './' + asset.as_posix() + '?v=' + version
    if embedded:
        return source.replace('const views = {};', 'const views = {' + ','.join(
            name + ':' + fn for name, fn in modules.items()) + '};')
    return source.replace('const featurePaths = {};', 'const featurePaths = ' + json.dumps(modules) + ';')

def customer(source):
    result = re.sub(r'^// @owner-begin\n.*?^// @owner-end\n', '', source, flags=re.M | re.S)
    # Reuse the already-painted heading, controls and illustration. Keep only
    # the active translation in the accessibility tree after startup.
    result = re.sub(r'const heroArt = .<svg.*?</svg>.;', """const hero = $('#initial .hero');
const heroText = {en:$('.hero .initial-en'), hi:$('.hero .initial-hi')};""",result,count=1,flags=re.S)
    result = re.sub(r'(function vHome\(\) \{\s*return .)<section class="hero band">.*?</section>', r'\1',result,count=1,flags=re.S)
    assert 'heroArt' not in result
    result = result.replace("  $('#app').innerHTML = h;", """  if (ui.view === 'home' && ui.role === 'customer') {
    const current = heroText[ui.lang];
    heroText[ui.lang === 'hi' ? 'en' : 'hi'].remove();
    if (!current.parentNode) hero.firstElementChild.prepend(current);
    $('#app').replaceChildren(hero);
    hero.insertAdjacentHTML('afterend',h);
  } else $('#app').innerHTML = h;""")
    # Keep customer errors, including FEE for old previews. Remove dashboard-only strings.
    result = re.sub(r'^  (?:PIN|FULL|CLEANUP|GWRONG|CODE|PINFMT|ADVANCE|ADVFEE|ADVPCT|RATES|HOURS|MAIL|DATEMAX|DATE|LINK): \[.*$', '', result, flags=re.M)
    result = re.sub(r'^  (?:inbox|gear|out): \'.*$', '', result, flags=re.M)
    result = re.sub(r'const validFee = value => \{.*?\n\};', '', result, count=1, flags=re.S)
    assert '@owner-' not in result and 'function vLogin' not in result
    # This entry redirects owner links to the dedicated dashboard.
    result = result.replace("const cust = ui.role === 'customer';", "const cust = true;")
    result = result.replace("const owner = ui.role === 'owner' && ui.pin && O;", "const owner = false;")
    # Only this variant is always a public HTTP client.
    result = result.replace('const DEMO = !!window.MOCK;', 'const DEMO = false;')
    result = result.replace('window.OWNER_PAGE', 'false').replace('const ROOT = window.ROOT ||', 'const ROOT =')
    result = result.replace('const HIST = !!(API || DEMO);','const HIST = true;')
    start = result.index('  else if (window.google && google.script && google.script.run)')
    result = result[:start] + result[result.index('  } catch (e) { bad(e); }',start):]
    result = result.replace('  if (API) {\n    const controller', '  {\n    const controller')
    # Yield before initializing the app. The visible heading and early tap
    # handlers are already present. Deep links and hidden tabs start immediately.
    result = result.replace('const DEMO =', "const ownerResume = () => location.replace('./owner/#owner');\nconst DEMO =")
    # The load event can precede the deferred start on a cached visit.
    hook = "window.addEventListener('load', () => navigator.serviceWorker.register"
    assert result.count(hook) == 1
    result = result.replace(hook, 'whenLoaded(() => navigator.serviceWorker.register')
    return """{
const whenLoaded = fn => document.readyState === 'complete' ? fn() : window.addEventListener('load',fn,{once:true});
const startPortal = () => {
""" + result + """
};
if (location.hash || document.hidden || window.initialAction || window.initialLanguage) startPortal();
else {
  let started = false;
  const start = () => {
    if (started) return;
    started = true;
    clearTimeout(fallback);
    startPortal();
  };
  const fallback = setTimeout(start, 48);
  requestAnimationFrame(() => setTimeout(start, 0));
}
}
"""

def customer_shell(shell):
    # Only the owner service table needs responsive column labels.
    shell, removed = re.subn(r"<script>new MutationObserver\(.*?\.stack td:.*?</script>", "", shell)
    assert removed == 1
    # Preserve shared chat badges, empty states and the hidden sidebar.
    for first, stop in [('.svchead{','.logincard{'), ('/* visit booking */', '@media(prefers-color-scheme:dark)'), ('@media(min-width:900px){\n body.owner', '.badge{'),
                        ('.chead{', '#bnav button{position:relative}'), ('.chatwrap{', '@media(prefers-reduced-motion:reduce)'),
                        ('.kpis{', '.empty{'), ('.odet{', '/* chat */'),
                        ('/* owner settings */', '/* last dates */')]:
        start = shell.index(first)
        shell = shell[:start] + shell[shell.index(stop, start):]
    return re.sub(r'^(?:\.steps\{|\.stepl\{|details\.ofields|\.logincard\{|\.log\{).*$', '', shell, flags=re.M)

def fonts(shell, root, localized=False):
    css = []
    for lang, chars in [('latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'),
                        ('devanagari','U+0900-097F,U+1CD0-1CF9,U+200C-200D,U+20A8,U+20B9,U+20F0,U+25CC,U+A830-A839,U+A8E0-A8FF,U+11B00-11B09')]:
        family = 'MuktaHindi' if localized and lang == 'devanagari' else 'Mukta'
        for weight in ((400,) if lang == 'devanagari' or (localized and root == './') else (400,600,800)):
            url = f'{root}fonts/mukta-{lang}-{weight}-normal.woff2'
            if lang == 'devanagari':
                url = f'{root}fonts/mukta-devanagari-400-hi.woff2'
                chars = 'U+0900-097F,U+200C-200D,U+20B9,U+25CC'
            local = ''
            if localized and root == './':
                local = ('local("Nirmala UI"),local("Noto Sans Devanagari"),local("Kohinoor Devanagari"),'
                         if lang == 'devanagari' else 'local("Mukta"),local("Segoe UI"),local("Roboto"),local("Helvetica Neue"),')
            css.append(f"@font-face{{font-family:{family};font-weight:{weight};font-display:optional;src:{local}url('{url}') format('woff2');unicode-range:{chars}}}")
    if localized:
        # A rupee sign or the language switch alone should not fetch the full Hindi font.
        css.append('html:lang(hi) :is(body,button,input,textarea,select,.btn){font-family:MuktaHindi,system-ui,"Noto Sans Devanagari",sans-serif}')
    return shell.replace('<!--FONTS-->', '<style>' + ''.join(css) + '</style>')

def logo(shell, root):
    # The dark-screen logo has white letters. The picture tag downloads only the one in use.
    size = 'width="176" height="42"'
    markup = (f'<picture class="brandlogo"><source media="(prefers-color-scheme:dark)" srcset="{root}brand/logo-light-compact.webp">'
              f'<img src="{root}brand/logo-compact.webp" {size} alt="Sugam Seva" decoding="async"></picture>')
    return shell.replace('brand/logo-light.webp','brand/logo-light-compact.webp').replace('<!--LOGO-->', markup).replace('<!--ASSETS-->', root)

def landing(shell, source):
    # Use the same text, icons and illustration as vHome, in both languages.
    hero = re.search(r'return .(<section class="hero band">.*?</section>)', source, re.S).group(1)
    art = re.search(r'const heroArt = .(<svg.*?</svg>).;', source, re.S).group(1)
    icons = dict(re.findall(r"^  (\w+): '(<.*?)',?$", source, re.M))
    def icon(match):
        return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + icons[match[1]] + '</svg>'
    hero = re.sub(r"\$\{ic\('(\w+)'\)\}", icon, hero)
    # Share one illustration between languages and reuse it after app startup.
    prefix, suffix = '<section class="hero band"><div class="wrap">', '${heroArt}</div></section>'
    assert hero.startswith(prefix) and hero.endswith(suffix)
    hero = hero[len(prefix):-len(suffix)]
    def localized(lang, group):
        markup = re.sub(r"\$\{L\('([^']*)', '([^']*)'\)\}", lambda m: html.escape(m[group]), hero)
        assert '${' not in markup
        return markup.replace('<div>', f'<div class="initial-{lang}" lang="{lang}">', 1)
    # Keep early navigation usable while the inline application is downloading.
    items = [('home','Home','होम'), ('toSvc','Services','सेवाएँ'),
             ('toTrack','Track','आवेदन देखें'), ('help','Help','मदद')]
    def initial_button(act, en, hi):
        return (f'<button data-act="{act}" onclick="event.stopPropagation();window.earlyTap(this.dataset.act)">'
                f'<span class="initial-en">{en}</span><span class="initial-hi">{hi}</span></button>')
    nav = '<nav class="links">' + ''.join(initial_button(*item) for item in items) + '</nav>'
    nav += '<div class="tabs">' + initial_button('lang','हिंदी','English') + '</div>'
    shell = shell.replace('</header>',nav+'</header>',1)
    head = """<style>html[lang=hi] .initial-en,html[lang=en] .initial-hi,html.deep #initial,html.deep header button[onclick]{display:none}
html:lang(hi) svg text{font-family:system-ui,sans-serif}
html.lite-fonts :is(body,button,input,textarea,select,.btn,svg text){font-family:system-ui,'Noto Sans Devanagari',sans-serif!important}</style>
<script>
(() => {
  let lang = 'en';
  try { const prefs = JSON.parse(localStorage.getItem('mcc-emitra-ui2')); if (prefs?.lc && ['en','hi'].includes(prefs.lang)) lang = prefs.lang; } catch {}
  document.documentElement.lang = lang;
  window.earlyTap = action => {
    if (action === 'lang') {
      lang = lang === 'hi' ? 'en' : 'hi';
      document.documentElement.lang = window.initialLanguage = lang;
      (window.paintLanguages ||= []).push([performance.now(),lang]);
    } else if (action) window.initialAction = action;
  };
  if (location.hash) document.documentElement.classList.add('deep');
  // Decide before the first layout. Never swap faces after the visitor starts reading.
  const connection = navigator.connection;
  if (connection?.saveData || ['slow-2g','2g','3g'].includes(connection?.effectiveType))
    document.documentElement.classList.add('lite-fonts');
  // Resolve both Google origins while the rest of the document arrives.
  if (!location.hash && !document.hidden && !document.documentElement.classList.contains('lite-fonts')) try {
    const age = Date.now()-Number(localStorage.getItem('ss-pub-at'));
    if (!(age>=0 && age<300000)) for (const host of ['script.google.com','script.googleusercontent.com']) {
      const hint = document.createElement('link');
      hint.rel='dns-prefetch'; hint.href='https://'+host;
      document.head.append(hint);
    }
  } catch {}
  if (location.hash === '#owner') location.replace('./owner/#owner');
})();
</script>"""
    # Preserve a tap before the rest of the inline application has arrived.
    markup = '<div id="initial" style="min-height:100vh" aria-busy="true" onclick="event.stopPropagation();window.earlyTap(event.target.closest(\'[data-act]\')?.dataset.act)">' + prefix + localized('en',1) + localized('hi',2) + art + '</div></section></div>'
    slot = '<div class="band" style="min-height:100vh" aria-busy="true"></div>'
    assert slot in shell
    return shell.replace('<title>',head+'<title>',1).replace(slot,markup)
