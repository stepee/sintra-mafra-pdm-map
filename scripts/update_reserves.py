#!/usr/bin/env python3
"""Refresh the Sintra farm reserve (RAN) and ecological reserve (REN) from the council server,
and the Mafra RAN from the national server (DGT).

The council publishes the REN as separate parts (floods, slopes, dunes...) with its approved exclusions
already cut out. A layer that comes back empty or incomplete rejects the whole refresh.
The Mafra REN is a fixed copy, because DGT serves it only as a picture: see README.
"""
import datetime, json, pathlib, sys, time, urllib.parse, urllib.request
import xml.etree.ElementTree as ET
sys.path.insert(0, str(pathlib.Path(__file__).parent))
from geo import rounded
from update_zoning import get, area_ha

DATA = pathlib.Path(__file__).parent.parent / 'data'
BASE = 'https://sig.cm-sintra.pt/arcgis/rest/services/WMS_Inspire/{}/MapServer/{}/query?'
PDM, REN = 'WMS_PDM20_Condicionantes', 'WMS_SRUP_REN_CMS'
LAYERS = [(PDM, 264, 'ran'), (REN, 10, 'flood'), (PDM, 271, 'sea'), (PDM, 272, 'slope'), (PDM, 273, 'erosion'),
          (PDM, 275, 'coast'), (PDM, 276, 'coast'), (PDM, 278, 'coast'), (PDM, 279, 'dunes'), (PDM, 280, 'cliff'), (PDM, 281, 'cliff'),
          (REN, 16, 'water'), (PDM, 285, 'water'), (REN, 19, 'water'), (REN, 20, 'water'), (REN, 21, 'water'),
          (REN, 22, 'water'), (REN, 23, 'water'), (REN, 24, 'water'), (PDM, 287, 'aquifer')]

def layer(service, number, kind):
    url = BASE.format(service, number); out = []
    want = get(url + urllib.parse.urlencode({'where': '1=1', 'returnCountOnly': 'true', 'f': 'json'}))['count']
    while len(out) < want:
        page = get(url + urllib.parse.urlencode({'where': '1=1', 'outFields': 'OBJECTID', 'orderByFields': 'OBJECTID', 'outSR': 4326,
              'geometryPrecision': 6, 'maxAllowableOffset': .00001, 'resultOffset': len(out), 'resultRecordCount': 500, 'f': 'geojson'}))['features']
        if not page: break
        out += page
    if not want or len(out) != want: raise ValueError(f'layer {number}: got {len(out)} of {want}')
    return [{'type': 'Feature', 'properties': {'k': kind}, 'geometry': {'type': f['geometry']['type'], 'coordinates': rounded(f['geometry']['coordinates'])}}
            for f in out if f['geometry'] and f['geometry']['coordinates']]

FILTER = '<Filter xmlns="http://www.opengis.net/ogc"><PropertyIsEqualTo><PropertyName>CONCELHO</PropertyName><Literal>MAFRA</Literal></PropertyIsEqualTo></Filter>'
MAFRA_RAN = ('https://servicos.dgterritorio.pt/SDISNITWFSSRUP_RAN_PT1/WFService.aspx?service=WFS&version=1.1.0&request=GetFeature'
             '&typeName=gmgml:RAN&srsName=EPSG:4326&filter=' + urllib.parse.quote(FILTER))
GML = '{http://www.opengis.net/gml}'

def read_mafra_ran(xml):
    """GML from DGT -> (features, date of the plan change it reflects). The server writes latitude first."""
    root = ET.fromstring(xml); tag = lambda e: e.tag.split('}')[-1]
    towns = {e.text for e in root.iter() if tag(e) == 'CONCELHO'}
    if towns != {'MAFRA'}: raise ValueError(f'expected only Mafra, got {towns or "nothing"}')
    def ring(e):
        n = [float(x) for x in e.find(f'.//{GML}posList').text.split()]
        r = rounded([[n[i + 1], n[i]] for i in range(0, len(n), 2)])
        if len(r) < 4 or r[0] != r[-1] or not all(-9.6 < x < -9 and 38.7 < y < 39.2 for x, y in r): raise ValueError('bad outline')
        return r
    out = [{'type': 'Feature', 'properties': {'k': 'ran'}, 'geometry': {'type': 'Polygon',
            'coordinates': [ring(p.find(GML + 'exterior'))] + [ring(h) for h in p.findall(GML + 'interior')]}} for p in root.iter(GML + 'Polygon')]
    return out, max(e.text[:10] for e in root.iter() if tag(e) == 'DATA')

def mafra():
    path = DATA / 'reserves-mafra.json'
    try:
        for i in range(3):
            try:
                with urllib.request.urlopen(urllib.request.Request(MAFRA_RAN, headers={'User-Agent': 'pdm-map-updater'}), timeout=120) as r: xml = r.read()
                break
            except Exception as e:
                if i == 2: raise
                print('retry', i + 1, type(e).__name__, e); time.sleep(5 * 2 ** i)
        new, plan = read_mafra_ran(xml); ran = sum(map(area_ha, new)); old = json.loads(path.read_text())['features']
        before = sum(area_ha(f) for f in old if f['properties']['k'] == 'ran')
        if abs(ran / before - 1) > .2: raise ValueError(f'RAN went from {before:.0f} to {ran:.0f} ha, check by hand')
    except Exception as e:
        print(f'REJECTED Mafra RAN: {type(e).__name__} {e}. Keeping the previous data.'); return True
    path.write_text(json.dumps({'type': 'FeatureCollection', 'features': new + [f for f in old if f['properties']['k'] != 'ran']}, separators=(',', ':')))
    meta = json.loads((DATA / 'meta.json').read_text())
    meta.setdefault('reserves', {})['Mafra'] = {'fetched': datetime.date.today().isoformat(), 'ranHa': round(ran), 'ranPlan': plan}
    (DATA / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    print(f'OK Mafra RAN: {len(new)} areas, {ran:.0f} ha, plan of {plan}'); return False

def sintra():
    path = DATA / 'reserves-sintra.json'
    try:
        new = [f for args in LAYERS for f in layer(*args)]
        ran = sum(area_ha(f) for f in new if f['properties']['k'] == 'ran')
        if path.exists():
            old = sum(area_ha(f) for f in json.loads(path.read_text())['features'] if f['properties']['k'] == 'ran')
            if abs(ran / old - 1) > .2: raise ValueError(f'RAN went from {old:.0f} to {ran:.0f} ha, check by hand')
    except Exception as e:
        print(f'REJECTED Sintra reserves: {type(e).__name__} {e}. Keeping the previous data.'); return True
    path.write_text(json.dumps({'type': 'FeatureCollection', 'features': new}, separators=(',', ':')))
    meta = json.loads((DATA / 'meta.json').read_text())
    meta.setdefault('reserves', {})['Sintra'] = {'fetched': datetime.date.today().isoformat(), 'ranHa': round(ran)}
    (DATA / 'meta.json').write_text(json.dumps(meta, ensure_ascii=False, indent=1))
    print(f'OK Sintra reserves: {len(new)} areas, RAN {ran:.0f} ha'); return False

if __name__ == '__main__':
    sys.exit(any([sintra(), mafra()]))
