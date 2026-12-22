#!/usr/bin/env python3
"""Refresh the zoning from the official servers. Standard library only.

Nothing is overwritten unless the new data passes every check, so a broken or
half-finished server answer can never replace good data. Exit code 1 = rejected.
"""
import datetime, json, math, pathlib, sys, time, urllib.parse, urllib.request
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from geo import normalise, rounded

DATA = pathlib.Path(__file__).parent.parent / 'data'
MAFRA = ('https://servicos.dgterritorio.pt/SDISNITWFSCRUS_1109_1/WFService.aspx?service=WFS&version=1.1.0'
         '&request=GetFeature&typeName=gmgml:CRUS_Mafra_V&outputFormat=application/vnd.geo%2Bjson&srsName=EPSG:4326')
SINTRA = 'https://sig.cm-sintra.pt/arcgis/rest/services/WMS_Inspire/WMS_PDM20_Ordenamento/MapServer/{}/query?'
OFFICIAL_HA = {'Sintra': 31922.7, 'Mafra': 29165.5}  # municipality areas, DGT CAOP

def get(url, tries=3):
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={'User-Agent': 'pdm-map-updater'})
            with urllib.request.urlopen(req, timeout=600) as r:
                return json.load(r)
        except Exception as e:
            if i == tries - 1: raise
            print('retry', i + 1, type(e).__name__, e); time.sleep(5 * 2 ** i)

def sintra():
    out = []
    for layer in (54, 55):  # 54 rural, 55 urban
        offset = 0
        while True:
            q = {'where': '1=1', 'outFields': 'Descricao', 'outSR': 4326, 'f': 'geojson', 'orderByFields': 'OBJECTID',
                 'resultOffset': offset, 'resultRecordCount': 500}
            page = get(SINTRA.format(layer) + urllib.parse.urlencode(q))
            if 'features' not in page: raise ValueError(f'Sintra layer {layer}: {str(page)[:200]}')
            out += page['features']; offset += len(page['features'])
            if len(page['features']) < 500: break
        count = get(SINTRA.format(layer) + urllib.parse.urlencode({'where': '1=1', 'returnCountOnly': 'true', 'f': 'json'}))['count']
        if offset != count: raise ValueError(f'Sintra layer {layer}: got {offset} of {count}')
    return out

PLANS = {46: 'uopg', 13: 'plan', 14: 'plan', 15: 'plan', 16: 'plan', 17: 'plan', 11: 'park'}

def sintra_plans():
    """Outlines of planned units (UOPG), detailed plans and the natural park."""
    out = []
    for layer, kind in PLANS.items():
        page = get(SINTRA.format(layer) + urllib.parse.urlencode({'where': '1=1', 'outFields': '*', 'outSR': 4326, 'f': 'geojson'}))
        if not page.get('features'): raise ValueError(f'Sintra layer {layer} is empty: {str(page)[:200]}')
        for f in page['features']:
            name = f['properties'].get('DESIGNACAO') or f['properties']['IGT']
            out.append({'type': 'Feature', 'properties': {'k': kind, 'l': layer, 'n': ' '.join(name.replace('-  ', '- ').replace('11-', '11 -').split())},
                        'geometry': {'type': f['geometry']['type'], 'coordinates': rounded(f['geometry']['coordinates'])}})
    return out

def ring_ha(r):  # equal-area on the GRS80 ellipsoid (authalic latitude), good to well under 0.01% here
    e2 = 0.00669438002290; e = math.sqrt(e2); a = 6378137.0
    q = lambda s: (1 - e2) * (s / (1 - e2 * s * s) - math.log((1 - e * s) / (1 + e * s)) / (2 * e))
    pts = [(a * math.radians(x), a * q(math.sin(math.radians(y))) / 2) for x, y in r]
    return abs(sum(p[0] * n[1] - n[0] * p[1] for p, n in zip(pts, pts[1:] + pts[:1]))) / 2e4

def area_ha(f):
    g = f['geometry']; ps = [g['coordinates']] if g['type'] == 'Polygon' else g['coordinates']
    return sum(ring_ha(p[0]) - sum(map(ring_ha, p[1:])) for p in ps)

def by_designation(fs):
    t = {}
    for f in fs: t[f['properties']['d']] = t.get(f['properties']['d'], 0) + area_ha(f)
    return t

def main():
    meta = json.loads((DATA / 'meta.json').read_text()); log = DATA / 'zoning-history.json'
    history = json.loads(log.read_text()) if log.exists() else []
    failed = False; today = datetime.date.today().isoformat()
    for name, load in (('Sintra', sintra), ('Mafra', lambda: get(MAFRA)['features'])):
        path = DATA / f'zoning-{name.lower()}.json'
        try:
            raw = load(); new = normalise(raw, name)
            old = json.loads(path.read_text())['features']
            total = sum(map(area_ha, new))
            if abs(total / OFFICIAL_HA[name] - 1) > .001: raise ValueError(f'zones cover {total:.1f} ha, expected {OFFICIAL_HA[name]}')
            if len(new) < .8 * len(old): raise ValueError(f'only {len(new)} zones, had {len(old)}')
        except Exception as e:
            print(f'REJECTED {name}: {type(e).__name__} {e}. Keeping the previous data.'); failed = True; continue
        a, b = by_designation(old), by_designation(new)
        diff = {k: round(b.get(k, 0) - a.get(k, 0), 2) for k in sorted(a.keys() | b.keys()) if abs(b.get(k, 0) - a.get(k, 0)) > .01}
        if diff: history.insert(0, {'date': today, 'municipality': name, 'hectares_changed': diff})
        path.write_text(json.dumps({'type': 'FeatureCollection', 'features': new}, ensure_ascii=False, separators=(',', ':')))
        meta['zoning'][name].update(fetched=today, features=len(new)); meta['zoning'][name].pop('via', None)
        if name == 'Mafra':
            dates = {f['properties'].get('Data_PublicacaoPDM', '')[:10] for f in raw}
            meta['zoning'][name]['planDate'] = max(dates)
        print(f'OK {name}: {len(new)} zones, {total:.1f} ha, {len(diff)} land types changed')
    try:
        plans = sintra_plans()
        (DATA / 'plans-sintra.json').write_text(json.dumps({'type': 'FeatureCollection', 'features': plans}, ensure_ascii=False, separators=(',', ':')))
        print('OK Sintra plans:', len(plans))
    except Exception as e:
        print(f'REJECTED Sintra plans: {type(e).__name__} {e}'); failed = True
    (DATA / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False, indent=1)); log.write_text(json.dumps(history, ensure_ascii=False, indent=1))
    return failed

if __name__ == '__main__':
    sys.exit(main())
