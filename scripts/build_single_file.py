#!/usr/bin/env python3
"""Pack the whole map into one HTML file that opens with a double click. Standard library only.

    python scripts/build_single_file.py mapa-pdm-sintra-mafra.html

Everything is inside the file except close-up aerial photos (zoom 14 and up), which come live from DGT.
"""
import base64, gzip, json, pathlib, re, sys
ROOT = pathlib.Path(__file__).parent.parent; DATA = ROOT / 'data'
b64 = lambda b: base64.b64encode(b).decode()
text = lambda p: (ROOT / p).read_text(encoding='utf-8')

css = re.sub(r'url\((images/[\w.-]+)\)', lambda m: f"url(data:image/png;base64,{b64((ROOT / 'lib' / m[1]).read_bytes())})" if (ROOT / 'lib' / m[1]).exists() else 'none', text('lib/leaflet.css'))
html = text('index.html')
html = html.replace('<link rel="stylesheet" href="lib/leaflet.css">', '<style>' + css + '</style>').replace('<link rel="stylesheet" href="css/style.css">', '<style>' + text('css/style.css') + '</style>')
files = []
for p in sorted(DATA.rglob('*.json')):
    n = p.relative_to(DATA).as_posix(); raw = p.read_bytes()
    if n == 'zoning-history.json': continue
    if n == 'photo/list.json': raw = json.dumps([k for k in json.loads(raw) if k.startswith('13/')]).encode()
    files.append((n, b64(gzip.compress(raw, 9))))
files += [(p.relative_to(DATA).as_posix(), b64(p.read_bytes())) for p in [DATA / 'relief.jpg', *sorted((DATA / 'photo/13').glob('*.webp'))]]
data = '\n'.join(f'<script type="text/plain" id="file:{n}">{b}</script>' for n, b in files)
js = lambda s: '<script>' + s.replace('</script', '<\\/script') + '</script>'
html = html.replace('<script src="js/config.js"></script>', data + js('window.PDM_CONFIG = {onlineBasemaps: true, oneFile: true, livePhotoFrom: 14};'))
for p in ('lib/leaflet.js', 'js/text.js', 'js/app.js'):
    assert f'<script src="{p}"></script>' in html, p
    html = html.replace(f'<script src="{p}"></script>', js(text(p)))
out = pathlib.Path(sys.argv[1] if len(sys.argv) > 1 else 'mapa-pdm-sintra-mafra.html'); out.write_text(html, encoding='utf-8')
print(out, f'{out.stat().st_size / 1e6:.1f} MB,', len(files), 'files inside; left outside:', re.findall(r'(?:src|href)="(?!https|data)([^"]+)"', html[:4000]))
