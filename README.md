# Sintra and Mafra PDM map

An interactive map of the municipal master plans (Plano Diretor Municipal) of Sintra and Mafra, Portugal. Click any spot to see its official zone, parish, home and land prices per m², and published plan changes. It is not an official document.

**Open the map: https://stepee.github.io/sintra-mafra-pdm-map/**

## Run it

    python3 -m http.server 8080

Open http://localhost:8080. There is no build step.

## Run it on an always-on computer

    python scripts/serve.py

On Windows, double-click `start-map.bat`. It needs Python 3 and nothing else. Everyone on the same network can open the map at the address it prints (add `--local` to keep it to that computer). Once a week it refreshes the data: with `git pull` if the copy has a remote, otherwise from the official servers. Only the map's own files are served. Do not open the port to the internet; use GitHub Pages for a public site.

## Publish it

Push to a GitHub repository, then set Settings > Pages > Source to "GitHub Actions". The workflow publishes the site and refreshes the zoning every Monday.

## Hide the panel

The arrow on the panel's edge hides it, and the card at the top left brings it back. The choice is remembered in the browser. On phones the panel opens from the bottom bar.

## Select areas

**Select areas** collects zones, parcels or reserves by clicking them or by dragging a box, up to 500 per box. The list shows each area and the total. Parcel areas come from the register, the others are measured from the map outlines. Nothing is saved after the page closes.

## Share it as one file

    python scripts/build_single_file.py mapa-pdm-sintra-mafra.html

This makes one HTML file (about 24 MB) that opens with a double click. Only close-up aerial photos and the font need the internet. Rebuild it after each data update.

## Terrain

The Terrain view uses shaded relief and 25 m contours made by `scripts/build_relief.py` (needs numpy, scipy, pillow, contourpy, shapely) from the open [Terrain Tiles](https://registry.opendata.aws/terrain-tiles/) set. It needs no key and rarely needs rebuilding.

## Houses and streets

`data/places/` holds building outlines, streets and place names cut from [Overture Maps](https://overturemaps.org) (ODbL; keep the credit to OpenStreetMap contributors, Microsoft and TomTom). To refresh them (needs pyarrow, numpy, shapely), check that the release date in `scripts/get_places.py` still exists, then:

    python scripts/get_places.py buildings building id,geometry,sources,class
    python scripts/get_places.py transportation segment id,geometry,names,class,subtype,sources
    python scripts/get_places.py divisions division id,geometry,names,subtype,class
    python scripts/build_places.py ov data
    python scripts/get_sintra_streets.py

The last step adds the Sintra council's own street names.

## Satellite, parcels and reserves

- Aerial photos: DGT Ortofotos 2018, open. Overview images are in `data/photo`; from zoom 16 the site reads DGT's server live. Set `onlineBasemaps: false` in `js/config.js` only for a copy that ships its own close-up images.
- Land parcels: DGT Cadastro Predial, CC BY 4.0. `python scripts/update_parcels.py`
- Sintra RAN and REN (council map server) and Mafra RAN (DGT, `SDISNITWFSSRUP_RAN_PT1`): `python scripts/update_reserves.py`
- Mafra REN: a fixed copy, dated July 2026, of the Lisbon metropolitan area server that has since closed (via tcctr/pdm-map), simplified to about 10 m. DGT publishes it only as a picture (`SDISNITWMSREN_1109_1`). Compared with that picture on 29 December 2026 over the western nine tenths of the municipality: outlines agree, and the larger differences are the officially excluded areas, which the copy leaves out.

## Languages

All interface text is in `js/text.js`, in English and Portuguese. Entries in `data/changes.json` carry their Portuguese version under `pt`.

## Data

| File | Source | How it is updated |
|---|---|---|
| `data/zoning-sintra.json` | Câmara Municipal de Sintra map server, PDM 2020 | `scripts/update_zoning.py`, weekly |
| `data/zoning-mafra.json` | DGT, Carta do Regime de Uso do Solo, CC BY 4.0 | `scripts/update_zoning.py`, weekly |
| `data/plans-sintra.json` | Câmara Municipal de Sintra: planning units, detailed plans, natural park | `scripts/update_zoning.py`, weekly |
| `data/parishes.json` | DGT, Carta Administrativa Oficial de Portugal, before the 2025 parish splits | by hand |
| `data/prices.json` | INE medians (sale and rent); sample of adverts (land) | by hand, when INE publishes a quarter |
| `data/changes.json` | Official notices and news, linked in each entry | by hand |

The updater rejects new data when a zone type is unknown, the zones do not cover the municipality's area to within 0.1%, or many zones disappear. The previous data then stays and the workflow fails visibly. Changes in hectares per zone type are logged in `data/zoning-history.json`.

`data/land-asking-sample.csv` holds the asking prices and areas behind the land medians.

## Not covered

RAN, REN, coast, fire and heritage limits, Mafra's detailed plans, and the building rules of any plan. Any of them can block building.

## Similar projects

- [tcctr/pdm-map](https://github.com/tcctr/pdm-map): PDM zones for all 18 Lisbon-area municipalities. It inspired the click-for-zone view and the weekly refresh. No code was copied, since it states no licence.
- [explorador.pt](https://explorador.pt/en/pdm/lisboa/mafra): lists each plan's legal acts.

## Licence

Code: MIT. Data: under each source's own terms.
