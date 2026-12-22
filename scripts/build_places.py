"""Cut Overture Maps buildings, streets and place names into small files for the map.
Usage: build_places.py <folder with building/segment/division.parquet> <data folder>"""
import collections, json, math, pathlib, re, sys
import numpy as np, pyarrow.parquet as pq, shapely
from shapely.geometry import box, shape
src, data = map(pathlib.Path, sys.argv[1:3]); out = data / 'places'; out.mkdir(exist_ok=True)
for f in out.glob('*.json'): f.unlink()
area = shapely.union_all([shape(f['geometry']).buffer(0) for f in json.load(open(data / 'parishes.json'))['features']]).buffer(.003).simplify(.0003); shapely.prepare(area)
U, CX, CY, X0, Y0 = 3e-6, .025, .02, -9.525, 38.72   # unit is about 0.3 m
def enc(c, ox, oy, u=U):
    q = np.rint((np.asarray(c)[:, :2] - [ox, oy]) / u).astype(int); d = np.diff(q, axis=0); d = d[np.any(d != 0, 1)]
    return q[0].tolist() + d.ravel().tolist() if len(d) else None
def load(n):
    t = pq.read_table(src / f'{n}.parquet'); g = shapely.from_wkb(t['geometry'].to_numpy(zero_copy_only=False)); k = shapely.intersects(area, g); return t.filter(k), g[k]
cells = collections.defaultdict(lambda: {'b': [], 'r': [], 'n': []}); org = lambda k: (X0 + k[0] * CX, Y0 + k[1] * CY)
t, g = load('building'); stats = collections.Counter(s[0]['dataset'] for s in t['sources'].to_pylist()); c = shapely.centroid(g)
for p, x, y in zip(g, shapely.get_x(c), shapely.get_y(c)):
    k = (int((x - X0) // CX), int((y - Y0) // CY))
    for q in shapely.get_parts(p):
        rings = [enc(r.coords, *org(k)) for r in (q.exterior, *q.interiors)]
        if rings[0]: cells[k]['b'].append(rings[0] if len(rings) == 1 else [r for r in rings if r])
print('buildings', len(g), dict(stats))
t, g = load('segment'); MAIN = {'motorway': 0, 'trunk': 0, 'primary': 1, 'secondary': 2, 'tertiary': 3}; SKIP = {'footway', 'steps', 'path', 'track', 'cycleway', 'bridleway', 'pedestrian'}
main, cl = [], collections.Counter()
for p, r in zip(g, t.select(['names', 'class', 'subtype']).to_pylist()):
    n = (r['names'] or {}).get('primary') or ''; k = r['class']; cl[(r['subtype'], k)] += 1
    if r['subtype'] == 'rail':
        if k == 'standard_gauge' or k == 'light_rail': main.append([4, '', enc(shapely.simplify(p, 1e-5).coords, 0, 0, 1e-5)])
    elif r['subtype'] == 'road' and k in MAIN: main.append([MAIN[k], n, enc(shapely.simplify(p, 1e-5).coords, 0, 0, 1e-5)])
    elif r['subtype'] == 'road':
        kind = 1 if k in SKIP else 0; b = p.bounds
        for i in range(int((b[0] - X0) // CX), int((b[2] - X0) // CX) + 1):
            for j in range(int((b[1] - Y0) // CY), int((b[3] - Y0) // CY) + 1):
                ox, oy = org((i, j)); cut = shapely.intersection(p, box(ox, oy, ox + CX, oy + CY)); ce = cells[(i, j)]
                for q in shapely.get_parts(cut):
                    if q.geom_type != 'LineString': continue
                    e = enc(q.coords, ox, oy)
                    if not e: continue
                    if n and n not in ce['n']: ce['n'].append(n)
                    ce['r'].append([kind, ce['n'].index(n) if n else -1, e])
print(cl)
main = [m for m in main if m[2]]
t, g = load('division'); names = []; dc = collections.Counter()
RANK = {'city': 0, 'town': 0, 'village': 1, 'hamlet': 2, 'neighborhood': 2, 'macrohood': 2, 'microhood': 2, 'locality': 1}
for p, r in zip(g, t.select(['names', 'subtype', 'class']).to_pylist()):
    dc[(r['subtype'], r['class'])] += 1; n = re.sub(r'\s*\(.*\)$', '', (r['names'] or {}).get('primary') or '')
    if n and r['subtype'] in ('locality', 'neighborhood', 'macrohood', 'microhood'): names.append([RANK.get(r['class'] or r['subtype'], 2), n, round(p.y, 5), round(p.x, 5)])
print(dc, names[:5]); seen = set(); names = [n for n in sorted(names) if not (n[1] in seen or seen.add(n[1]))]
W = lambda f, o: f.write_text(json.dumps(o, ensure_ascii=False, separators=(',', ':')))
packs = collections.defaultdict(dict)  # 3 x 4 cells per file, so the site stays at a few dozen files
for (i, j), v in sorted(cells.items()): packs[(i // 3, j // 4)][f'{i}-{j}'] = v
for (i, j), v in packs.items(): W(out / f'p{i}-{j}.json', v)
W(out / 'index.json', {'unit': U, 'cell': [CX, CY], 'origin': [X0, Y0], 'cells': sorted(f'{i}-{j}' for i, j in cells), 'main': main, 'names': names})
s = [f.stat().st_size for f in out.glob('*.json')]; print(len(s), 'files', sum(s) / 1e6, 'MB, largest', max(s) / 1e6, 'index', (out / 'index.json').stat().st_size / 1e6, 'names', len(names))
