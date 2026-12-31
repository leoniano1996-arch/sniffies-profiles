
import json, re
from pathlib import Path

def unescape_kotlin(s):
    out = []
    i = 0
    mapping = {'n': '\n', 't': '\t', 'r': '\r', '\\': '\\', '"': '"', "'": "'", '$': '$'}
    while i < len(s):
        if s[i] == '\\':
            n = s[i+1]
            out.append(mapping.get(n, n))
            i += 2
        else:
            out.append(s[i])
            i += 1
    return ''.join(out)

src = (Path(__file__).resolve().parents[1] / 'android/app/src/main/java/com/sniffies/profiles/ScriptStore.kt').read_text()
start = src.index('return "(function(){')
end = src.index('})();"', start) + len('})();"')
body = src[start:end]
tokens = []
i = body.index('"')
while i < len(body):
    if body[i] == '"':
        j = i + 1
        buf = []
        while j < len(body):
            if body[j] == '\\':
                buf.append(body[j:j+2]); j += 2; continue
            if body[j] == '"':
                break
            buf.append(body[j]); j += 1
        tokens.append(('str', unescape_kotlin(''.join(buf))))
        i = j + 1
    else:
        j = i
        while j < len(body) and body[j] != '"':
            j += 1
        expr = body[i:j].strip().strip('+').strip()
        if expr and expr != 'return':
            tokens.append(('expr', expr))
        i = j

assets = (Path(__file__).resolve().parents[1] / 'android/app/src/main/assets/scripts')
manifest = json.loads((assets/'manifest.json').read_text())
scripts = []
for s in sorted(manifest['scripts'], key=lambda x: x.get('order', 0)):
    if s.get('enabled', True):
        scripts.append((s['id'], s.get('name', s['id']), (assets/s['file']).read_text(), True, False))
imp = json.loads((assets/'imported/manifest.json').read_text())
for s in imp['scripts']:
    if s.get('enabled', True):
        scripts.append((s['id'], s['id'], (assets/'imported'/s['file']).read_text(), False, True))

def tags(code, name):
    return [m.group(1).strip() for m in re.finditer(r'(?m)^\s*//\s*@' + name + r'\s+(.+)$', code)]

def wrap(id0, name0, code, bundled, imported):
    values = {
        'id': json.dumps(id0, ensure_ascii=False),
        'ver': json.dumps('x:', ensure_ascii=False),
        'name': json.dumps(name0, ensure_ascii=False),
        'src': json.dumps(code, ensure_ascii=False),
        'runAt': json.dumps('start' if bundled else 'idle'),
        'matches': json.dumps(tags(code, 'match') + tags(code, 'include'), ensure_ascii=False),
        'excludes': json.dumps(tags(code, 'exclude'), ensure_ascii=False),
        'noframes': 'false',
        'imported': 'true' if imported else 'false',
    }
    out = []
    for kind, val in tokens:
        if kind == 'str':
            out.append(val)
        else:
            if val not in values:
                raise SystemExit('unknown expr ' + repr(val))
            out.append(values[val])
    return ''.join(out)

bundle = ['window.__SNF_BUNDLE__ = true;']
outdir = Path('/tmp/bundlecheck/parts')
outdir.mkdir(exist_ok=True)
for n, (i, name, code, bundled, imported) in enumerate(scripts):
    w = wrap(i, name, code, bundled, imported)
    bundle.append(w)
    safe = ''.join(ch if ch.isalnum() or ch in '-_' else '_' for ch in i)
    (outdir / f'{n:02d}-{safe}.js').write_text(w)
Path('/tmp/bundlecheck/bundle136.js').write_text('\n'.join(bundle))
print('scripts', len(scripts))
print('exprs', sorted({v for k, v in tokens if k == 'expr'}))
glob = [t for k, t in tokens if k == 'str' and 'function glob' in t]
if glob:
    g = glob[0]
    j = g.find("re+='", g.find('spec.indexOf'))
    print('glob escape', repr(g[j:j+12]))
