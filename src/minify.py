# Makes the page smaller: removes comments and indentation from the script and the styles.
# It never touches text inside quotes, `templates` or /regex/, so the code works exactly the same.
import re

_RX_BEFORE = set('(,=:[!&|?{};+-*%<>~^')
_RX_WORDS = {'return', 'typeof', 'case', 'do', 'else', 'in', 'of', 'new', 'delete', 'void', 'throw', 'instanceof', 'yield', 'await'}

def js(src):
    out, i, n = [], 0, len(src)
    stack = []          # open `template` levels: number of { inside the current ${ }
    last = ''           # last significant character written (or a word)
    pend = ''           # pending whitespace: '', ' ' or '\n'
    def emit(t, sig=None):
        nonlocal pend, last
        if pend and out:
            a, b = out[-1][-1:], t[:1]
            if pend == '\n' or ((a.isalnum() or a in '_$') and (b.isalnum() or b in '_$')) or (a + b) in ('++', '--', '+-', '-+', '//', '/*'):
                out.append(pend)
        pend = ''
        out.append(t)
        if sig is not None: last = sig
    def tmpl(i):        # copy template text from i (just after ` or }) up to ` or ${; returns new index
        j = i
        while j < n:
            c = src[j]
            if c == '\\': j += 2; continue
            if c == '`': emit(src[i:j + 1], '`'); return j + 1, False
            if c == '$' and j + 1 < n and src[j + 1] == '{': emit(src[i:j + 2], '{'); return j + 2, True
            j += 1
        raise ValueError('unclosed template')
    while i < n:
        c = src[i]
        if c in ' \t\r\n':
            j = i
            while j < n and src[j] in ' \t\r\n': j += 1
            ws = src[i:j]
            if out: pend = '\n' if ('\n' in ws or pend == '\n') else (pend or ' ')
            i = j; continue
        if c == '/' and i + 1 < n and src[i + 1] == '/':
            j = src.find('\n', i); i = n if j < 0 else j; continue
        if c == '/' and i + 1 < n and src[i + 1] == '*':
            j = src.find('*/', i + 2)
            if j < 0: raise ValueError('unclosed comment')
            i = j + 2
            if out and not pend: pend = ' '
            continue
        if c in '"\'':
            j = i + 1
            while src[j] != c:
                if src[j] == '\\': j += 1
                if src[j] == '\n': raise ValueError('newline in string')
                j += 1
            emit(src[i:j + 1], c); i = j + 1; continue
        if c == '`':
            emit('`', None); i, opened = tmpl(i + 1)
            if opened: stack.append(0)
            continue
        if c == '/' and (last == '' or last in _RX_BEFORE or last in _RX_WORDS):
            j, cls = i + 1, False
            while True:
                d = src[j]
                if d == '\\': j += 2; continue
                if d == '\n': raise ValueError('newline in regex at %d' % i)
                if d == '[': cls = True
                elif d == ']': cls = False
                elif d == '/' and not cls: break
                j += 1
            j += 1
            while j < n and (src[j].isalnum()): j += 1
            emit(src[i:j], 'x'); i = j; continue
        if c == '{' and stack: stack[-1] += 1; emit(c, c); i += 1; continue
        if c == '}' and stack:
            if stack[-1] == 0:
                stack.pop(); pend = ''; out.append('}'); i, opened = tmpl(i + 1)
                if opened: stack.append(0)
                continue
            stack[-1] -= 1; emit(c, c); i += 1; continue
        m = re.match(r'[A-Za-z_$][\w$]*', src[i:i + 64])
        if m: w = m.group(0); emit(w, w); i += len(w); continue
        m = re.match(r'\d[\w.]*', src[i:i + 64])
        if m: emit(m.group(0), 'x'); i += len(m.group(0)); continue
        emit(c, c); i += 1
    if stack: raise ValueError('unclosed template expression')
    return ''.join(out).strip() + '\n'

def css(src):
    src = re.sub(r'/\*[\s\S]*?\*/', '', src)
    src = re.sub(r'\s*\n\s*', '\n', src)
    return src.strip() + '\n'

def page(html):
    # every <script>...</script> without a src, and every <style>...</style>
    html = re.sub(r'(<script>)([\s\S]*?)(</script>)', lambda m: m.group(1) + '\n' + js(m.group(2)) + m.group(3), html)
    html = re.sub(r'(<style>)([\s\S]*?)(</style>)', lambda m: m.group(1) + '\n' + css(m.group(2)) + m.group(3), html)
    return html
