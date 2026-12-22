#!/usr/bin/env python3
"""Refresh the Sintra farm reserve (RAN) and ecological reserve (REN) from the council server.

The council publishes the REN as separate parts (floods, slopes, dunes...) with its approved exclusions
already cut out. A layer that comes back empty or incomplete rejects the whole refresh.
Mafra (data/reserves-mafra.json) is a fixed copy: see README.
"""
import datetime, json, pathlib, sys, urllib.parse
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

def main():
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
    sys.exit(main())
