#!/usr/bin/env python3
"""Official street names of Sintra (council address base), used only to label streets. Standard library only."""
import collections, json, pathlib, re, sys, unicodedata
sys.path.insert(0, str(pathlib.Path(__file__).parent))
import urllib.parse
from update_zoning import get
URL = 'https://sig.cm-sintra.pt/arcgis/rest/services/WMS_Inspire/WMS_BCartografica/MapServer/45/query?'
SMALL = {'De', 'Da', 'Do', 'Das', 'Dos', 'E', 'A', 'O', 'Ao', 'À', 'Em'}
def nice(s):
    s = ' '.join(re.sub(r'\(.*', '', s or '').split(' - ')[0].replace('´', "'").split())
    if s.isupper(): s = ' '.join(w if i == 0 or w not in SMALL else w.lower() for i, w in enumerate(s.title().split()))
    return re.sub(r'\w{3,}', lambda m: accents.get(m[0], m[0]), s)
# The council base lacks many accents. Take them from the accented spelling OpenStreetMap uses nearly every time.
plain = lambda s: ''.join(c for c in unicodedata.normalize('NFD', s) if not unicodedata.combining(c))
data = pathlib.Path(__file__).parent.parent / 'data/places'; seen = collections.defaultdict(collections.Counter)
for f in data.glob('p*.json'):
    for c in json.loads(f.read_text()).values():
        for n in c['n']:
            for w in re.findall(r'\w{3,}', n): seen[plain(w)][w] += 1
accents = {k: c.most_common(1)[0][0] for k, c in seen.items() if c.most_common(1)[0][1] >= .9 * sum(c.values()) and c.most_common(1)[0][0] != k}
out, offset = [], 0
while True:
    page = get(URL + urllib.parse.urlencode({'where': '1=1', 'outFields': 'NOME', 'outSR': 4326, 'maxAllowableOffset': .00002, 'f': 'geojson', 'orderByFields': 'OBJECTID', 'resultOffset': offset, 'resultRecordCount': 1000}))['features']
    for f in page:
        n = nice(f['properties']['NOME']); g = f['geometry']
        if not n or not g: continue
        for line in ([g['coordinates']] if g['type'] == 'LineString' else g['coordinates']):
            q = [(round(x * 1e5), round(y * 1e5)) for x, y, *_ in line]; a = list(q[0]); last = q[0]
            for p in q[1:]:
                if p != last: a += [p[0] - last[0], p[1] - last[1]]; last = p
            if len(a) > 2: out.append([n, a])
    offset += len(page)
    if len(page) < 1000: break
if offset < 5000: sys.exit(f'only {offset} streets, keeping the old file')
(data / 'streets-sintra.json').write_text(json.dumps(out, ensure_ascii=False, separators=(',', ':')))
print(offset, 'features', len(out), 'lines', len({n for n, _ in out}), 'names')
