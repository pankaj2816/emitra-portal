"""Static site variants. The demo and Apps Script HTML remain self-contained."""
import hashlib
import html
import json
import re

def views(read, source, embedded=False):
    modules = {}
    for name in ('booking', 'payment', 'chat', 'tracking', 'files', 'history'):
        path = 'src/features/' + name + '.js'
        body = read(path)
        assert body.startswith('export default function ')
        if embedded:
            modules[name] = body.removeprefix('export default ')
        else:
            modules[name] = './' + path + '?v=' + hashlib.sha256(body.encode()).hexdigest()[:12]
    if embedded:
        return source.replace('const views = {};', 'const views = {' + ','.join(
            name + ':' + fn for name, fn in modules.items()) + '};')
    return source.replace('const featurePaths = {};', 'const featurePaths = ' + json.dumps(modules) + ';')

def customer(source):
    result = re.sub(r'^// @owner-begin\n.*?^// @owner-end\n', '', source, flags=re.M | re.S)
    assert '@owner-' not in result and 'function vLogin' not in result
    # Preserve the old owner bookmark without loading login and dashboard code on public visits.
    return result.replace('const DEMO =', "const ownerResume = () => location.replace('./owner/#owner');\nconst DEMO =")

def fonts(shell, root, localized=False):
    css = []
    for lang, chars in [('latin', 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+0304,U+0308,U+0329,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD'),
                        ('devanagari','U+0900-097F,U+1CD0-1CF9,U+200C-200D,U+20A8,U+20B9,U+20F0,U+25CC,U+A830-A839,U+A8E0-A8FF,U+11B00-11B09')]:
        family = 'MuktaHindi' if localized and lang == 'devanagari' else 'Mukta'
        for weight in ((400,) if lang == 'devanagari' else (400,600,800)):
            url = f'{root}fonts/mukta-{lang}-{weight}-normal.woff2'
            css.append(f"@font-face{{font-family:{family};font-weight:{weight};font-display:optional;src:url('{url}') format('woff2');unicode-range:{chars}}}")
    if localized:
        # A rupee sign or the language switch alone should not fetch the full Hindi font.
        css.append('html:lang(hi) :is(body,button,input,textarea,select,.btn){font-family:MuktaHindi,Mukta,"Noto Sans Devanagari",system-ui,sans-serif}')
    return shell.replace('<!--FONTS-->', '<style>' + ''.join(css) + '</style>')

def landing(shell, source):
    # Use the same text, icons and illustration as vHome, in both languages.
    hero = re.search(r'return .(<section class="hero band">.*?</section>)', source, re.S).group(1)
    art = re.search(r'const heroArt = .(<svg.*?</svg>).;', source, re.S).group(1)
    icons = dict(re.findall(r"^  (\w+): '(<.*?)',?$", source, re.M))
    def icon(match):
        return '<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">' + icons[match[1]] + '</svg>'
    hero = re.sub(r"\$\{ic\('(\w+)'\)\}", icon, hero)
    hero = hero.replace('${heroArt}', art)
    def localized(lang, group):
        markup = re.sub(r"\$\{L\('([^']*)', '([^']*)'\)\}", lambda m: html.escape(m[group]), hero)
        assert '${' not in markup
        return markup.replace('class="hero band"', f'class="hero band initial-{lang}" lang="{lang}"')
    # Keep early navigation usable while the inline application is downloading.
    items = [('home','Home','होम'), ('toSvc','Services','सेवाएँ'),
             ('toTrack','Track','आवेदन देखें'), ('help','Help','मदद')]
    def initial_button(act, en, hi):
        return (f'<button data-act="{act}" onclick="window.initialAction=this.dataset.act">'
                f'<span class="initial-en">{en}</span><span class="initial-hi">{hi}</span></button>')
    nav = '<nav class="links">' + ''.join(initial_button(*item) for item in items) + '</nav>'
    nav += '<div class="tabs">' + initial_button('lang','हिंदी','English') + '</div>'
    shell = shell.replace('</header>',nav+'</header>',1)
    head = """<style>html[lang=hi] .initial-en,html[lang=en] .initial-hi,html.deep #initial,html.deep header button[onclick]{display:none}
html.lite-fonts :is(body,button,input,textarea,select,.btn,svg text){font-family:system-ui,'Noto Sans Devanagari',sans-serif!important}</style>
<script>
(() => {
  let lang = /^en(?!-IN)/i.test(navigator.languages?.[0] || navigator.language) ? 'en' : 'hi';
  try { const prefs = JSON.parse(localStorage.getItem('mcc-emitra-ui2')); if (prefs?.lc && ['en','hi'].includes(prefs.lang)) lang = prefs.lang; } catch {}
  document.documentElement.lang = lang;
  if (location.hash) document.documentElement.classList.add('deep');
  // Decide before the first layout. Never swap faces after the visitor starts reading.
  const connection = navigator.connection;
  if (connection?.saveData || ['slow-2g','2g','3g'].includes(connection?.effectiveType))
    document.documentElement.classList.add('lite-fonts');
  if (location.hash === '#owner') location.replace('./owner/#owner');
})();
</script>"""
    # Preserve a tap before the rest of the inline application has arrived.
    markup = '<div id="initial" style="min-height:100vh" aria-busy="true" onclick="window.initialAction=event.target.closest(\'[data-act]\')?.dataset.act">' + localized('en',1) + localized('hi',2) + '</div>'
    slot = '<div class="band" style="min-height:100vh" aria-busy="true"></div>'
    assert slot in shell
    return shell.replace('<title>',head+'<title>',1).replace(slot,markup)
