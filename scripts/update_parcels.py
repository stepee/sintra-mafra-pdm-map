#!/usr/bin/env python3
"""Refresh the land parcels (cadastro predial) from DGT's open server, CC BY 4.0. Standard library only.

Writes data/parcels/index.json and one file per grid square. Coordinates are whole steps of 1e-6 degree
(about 0.1 m), each stored as the difference from the one before. Every parcel is counted before anything
is replaced, so an incomplete download never overwrites good data.
"""
import datetime, json, pathlib, sys, urllib.parse
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from update_zoning import get

DATA = pathlib.Path(__file__).parent.parent / 'data'
WFS = 'https://snicws.dgterritorio.gov.pt/geoserver/inspire/ows?'
CELL, UNIT, PAGE = .05, 1e-6, 4000

def parcels(code):
    out, want = {}, None
    while want is None or len(out) < want:
        q = {'service': 'WFS', 'version': '2.0.0', 'request': 'GetFeature', 'typeNames': 'inspire:cadastralparcel', 'srsName': 'EPSG:4326',
             'propertyName': 'geometry,nationalcadastralreference,areavalue', 'sortBy': 'id', 'startIndex': len(out), 'count': PAGE,
             'outputFormat': 'application/json', 'cql_filter': f"administrativeunit LIKE '{code}%'"}
        page = get(WFS + urllib.parse.urlencode(q)); want = page['numberMatched']
        if not page['features']: break
        before = len(out); out.update((f['id'], f) for f in page['features'])
        if len(out) - before != len(page['features']): raise ValueError('pages overlap')
    if not want or len(out) != want: raise ValueError(f'{code}: got {len(out)} of {want}')
    return list(out.values())

def steps(ring, ox, oy):
    a, px, py = [], 0, 0
    for x, y in ring:
        x, y = round((x - ox) / UNIT), round((y - oy) / UNIT); a += [x - px, y - py]; px, py = x, y
    return a

def main():
    folder = DATA / 'parcels'; index = folder / 'index.json'
    try:
        got = {m: parcels(c) for m, c in (('Sintra', '1111'), ('Mafra', '1109'))}
        if index.exists():
            for m, n in json.loads(index.read_text())['count'].items():
                if len(got[m]) < .9 * n: raise ValueError(f'{m}: only {len(got[m])} parcels, had {n}')
    except Exception as e:
        print(f'REJECTED parcels: {type(e).__name__} {e}. Keeping the previous data.'); return True
    cells = {}
    for fs in got.values():
        for f in fs:
            if not f['geometry']: continue
            polys = f['geometry']['coordinates']; x0 = min(p[0] for q in polys for p in q[0]); y0 = min(p[1] for q in polys for p in q[0])
            i, j = int((x0 + 9.6) / CELL), int((y0 - 38.7) / CELL); ox, oy = -9.6 + i * CELL, 38.7 + j * CELL
            cells.setdefault(f'{i}-{j}', []).append([f['properties']['nationalcadastralreference'], round(f['properties']['areavalue'] or 0), [[steps(r, ox, oy) for r in q] for q in polys]])
    folder.mkdir(exist_ok=True)
    boxes = {}
    for k, list_ in cells.items():
        i, j = map(int, k.split('-')); X, Y = [], []
        for _, _, polys in list_:
            for q in polys:
                x = y = 0
                for n, v in enumerate(q[0]):
                    if n % 2: y += v; Y.append(y)
                    else: x += v; X.append(x)
        boxes[k] = [round(-9.6 + i * CELL + min(X) * UNIT, 6), round(38.7 + j * CELL + min(Y) * UNIT, 6), round(-9.6 + i * CELL + max(X) * UNIT, 6), round(38.7 + j * CELL + max(Y) * UNIT, 6)]
        (folder / f'{k}.json').write_text(json.dumps(list_, separators=(',', ':')))
    for old in folder.glob('*-*.json'):
        if old.stem not in cells: old.unlink()
    index.write_text(json.dumps({'fetched': datetime.date.today().isoformat(), 'count': {m: len(v) for m, v in got.items()}, 'origin': [-9.6, 38.7], 'cell': CELL, 'unit': UNIT, 'boxes': boxes}, separators=(',', ':')))
    meta = json.loads((DATA / 'meta.json').read_text()); meta['parcels'] = {'fetched': datetime.date.today().isoformat(), 'count': sum(map(len, got.values()))}
    (DATA / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    print('OK parcels:', {m: len(v) for m, v in got.items()}, len(cells), 'files'); return False

if __name__ == '__main__':
    sys.exit(main())
