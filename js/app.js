{
const C = window.PDM_CONFIG, $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const store = (k, v) => { try { return v === undefined ? localStorage.getItem(k) : localStorage.setItem(k, v); } catch { return null; } };
let lang = store('pdm-lang') || (navigator.language?.startsWith('pt') ? 'pt' : 'en'), t = window.PDM_TEXT[lang];
const num = (n, d = 0) => n.toLocaleString(lang === 'pt' ? 'pt-PT' : 'en-GB', {minimumFractionDigits: d, maximumFractionDigits: d, useGrouping: 'always'});
const eur = (n, d = 0) => lang === 'pt' ? num(n, d) + '\u00a0€' : '€' + num(n, d);
const day = iso => new Date(iso + 'T12:00:00').toLocaleDateString(lang === 'pt' ? 'pt-PT' : 'en-GB', {day: 'numeric', month: 'long', year: 'numeric'});
const G = {central: '#8f1d2c', housing: '#d9483b', lowdens: '#f29a86', tostructure: '#ff7a1a', economic: '#7a4fa3', econstructure: '#c04fd0', facility: '#3f7fb5',
  tourism: '#e58fb8', green: '#a5d86e', village: '#b98046', farm: '#f0dc82', forest: '#5b9a4a', nature: '#1f6f5c', quarry: '#8b8f94'};
const off = new Set(); let mode = 'zones', zones = [], parishes = [], prices, changes, meta, plans = [], pin;
const map = L.map('map', {preferCanvas: true, zoomControl: false, minZoom: 9, maxZoom: 20}).setView([38.87, -9.36], 11);
L.control.zoom({position: 'topright'}).addTo(map); L.control.scale({imperial: false}).addTo(map);
map.createPane('zones').style.zIndex = 350; map.createPane('lines').style.zIndex = 420;
const zoneDraw = L.canvas({pane: 'zones', padding: .3}), lineDraw = L.canvas({pane: 'lines', padding: .3});
map.getPane('lines').style.pointerEvents = 'none';

map.createPane('relief').style.zIndex = 210; map.createPane('contours').style.zIndex = 380;
map.getPane('contours').style.pointerEvents = 'none';
let view = 'photo'; const strengths = {photo: +store('pdm-strength-photo') || 30, relief: +store('pdm-strength') || 60};
const setStrength = () => map.getPane('zones').style.opacity = view === 'plan' ? 1 : strengths[view] / 100;

// Terrain: shaded relief plus contour lines, loaded the first time it is chosen.
const RELIEF_CREDIT = 'Terrain: Mapzen, EU-DEM (Copernicus, funded by the EU)';
const terrain = L.layerGroup([], {attribution: RELIEF_CREDIT}); let contours, contourText = L.layerGroup();
async function loadTerrain() {
  if (contours) return; contours = 'loading';
  try {
    const c = await get('contours.json');
    L.imageOverlay(asset('relief.jpg'), c.bounds, {pane: 'relief', attribution: RELIEF_CREDIT}).addTo(terrain);
    const draw = L.canvas({pane: 'contours', padding: .3});
    contours = L.geoJSON(c, {renderer: draw, interactive: false}).addTo(terrain); contourText.addTo(terrain); contourStyle();
  } catch (e) { contours = null; $('msg').textContent = t.terrainFail; console.error(e); }
}
function contourStyle() {
  if (!contours?.setStyle) return; const z = map.getZoom();
  contours.setStyle(f => { const main = f.properties.e % 100 === 0; return {color: '#5b4632', weight: main ? (z < 12 ? .5 : 1.3) : .6, opacity: main ? .75 : z >= 13 ? .55 : 0, fill: false}; });
  contourText.clearLayers(); if (z < 13) return;
  const box = map.getBounds(), used = [];  // height labels, spaced out on the lines in view
  contours.eachLayer(l => { const e = l.feature.properties.e; if (z < 15 && e % 100) return;
    for (const line of l.feature.geometry.coordinates) for (let i = 8; i < line.length; i += 12) { const q = L.latLng(line[i][1], line[i][0]); if (!box.contains(q)) continue;
      const p = map.latLngToContainerPoint(q); if (used.length > 40 || used.some(u => u.distanceTo(p) < 130)) continue; used.push(p);
      L.tooltip({permanent: true, direction: 'center', className: 'ct', interactive: false}).setLatLng(q).setContent(e + ' m').addTo(contourText); } });
}
map.on('moveend', () => map.hasLayer(terrain) && contourStyle());

// Houses, streets and place names: small files, fetched only for the part of the map in view.
map.createPane('places').style.zIndex = 400; map.getPane('places').style.pointerEvents = 'none';
let places; const cellData = new Map(), nameText = L.layerGroup();
const undo = (a, ox, oy, u) => { const o = new Float64Array(a.length); let x = a[0], y = a[1]; o[0] = ox + x * u; o[1] = oy + y * u;
  for (let i = 2; i < a.length; i += 2) { x += a[i]; y += a[i + 1]; o[i] = ox + x * u; o[i + 1] = oy + y * u; } return boxed({p: o}); };
const boxed = s => { let a = 180, b = 90, c = -180, d = -90; for (let i = 0; i < s.p.length; i += 2) { const x = s.p[i], y = s.p[i + 1]; if (x < a) a = x; if (x > c) c = x; if (y < b) b = y; if (y > d) d = y; } s.b = [a, b, c, d]; return s; };
const loadPlaces = () => places ??= get('places/index.json').then(d => { d.has = new Set(d.cells); d.main = d.main.map(([k, n, a]) => Object.assign(undo(a, 0, 0, 1e-5), {k, n})); return d; }).catch(e => { places = null; throw e; });
const packs = new Map(), pack = f => { if (!packs.has(f)) packs.set(f, get(f).catch(e => { packs.delete(f); throw e; })); return packs.get(f); };
function cell(d, key) {
  if (!cellData.has(key)) { const [i, j] = key.split('-'), ox = d.origin[0] + i * d.cell[0], oy = d.origin[1] + j * d.cell[1];
    cellData.set(key, pack('places/p' + Math.floor(i / 3) + '-' + Math.floor(j / 4) + '.json').then(k => k[key]).then(c => ({
      b: c.b.map(x => { const rings = (Array.isArray(x[0]) ? x : [x]).map(q => undo(q, ox, oy, d.unit)); return {rings, b: rings[0].b}; }),
      r: c.r.map(([k, n, a]) => Object.assign(undo(a, ox, oy, d.unit), {k, n: c.n[n] || ''}))})).catch(e => { cellData.delete(key); throw e; })); }
  return cellData.get(key);
}
const ROAD = [['#f2b544', '#9a6a12', 1.5], ['#ffd977', '#a07d2e', 1.25], ['#fff3b8', '#8d8252', 1.05], ['#fff', '#77736c', .9]];
const Places = L.GridLayer.extend({createTile(at, done) {
  const size = 256, dpr = Math.min(window.devicePixelRatio || 1, 2), cv = document.createElement('canvas'); cv.width = cv.height = size * dpr;
  this.paint(cv, at, dpr).then(() => done(null, cv), e => done(e, cv)); return cv;
}, async paint(cv, at, dpr) {
  const d = await loadPlaces(), z = at.z, w = 256 * 2 ** z, x0 = at.x * 256, y0 = at.y * 256;
  const px = lo => (lo + 180) / 360 * w - x0, py = la => (1 - Math.asinh(Math.tan(la * Math.PI / 180)) / Math.PI) / 2 * w - y0;
  const m = 24, lon = x => (x + x0) / w * 360 - 180, lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + y0) / w))) * 180 / Math.PI;
  const B = [lon(-m), lat(256 + m), lon(256 + m), lat(-m)], hit = s => s.b[0] < B[2] && s.b[2] > B[0] && s.b[1] < B[3] && s.b[3] > B[1];
  let homes = [], minor = [];
  if (z >= 14) { const want = [], I = v => Math.floor((v - d.origin[0]) / d.cell[0]), J = v => Math.floor((v - d.origin[1]) / d.cell[1]);
    for (let i = I(B[0]); i <= I(B[2]); i++) for (let j = J(B[1]); j <= J(B[3]); j++) if (d.has.has(i + '-' + j)) want.push(cell(d, i + '-' + j));
    for (const c of await Promise.all(want)) { minor.push(...c.r.filter(hit)); if (z >= 15) homes.push(...c.b.filter(hit)); } }
  const g = cv.getContext('2d'); g.scale(dpr, dpr); g.lineJoin = g.lineCap = 'round';
  const path = p => { for (let i = 0; i < p.length; i += 2) g[i ? 'lineTo' : 'moveTo'](px(p[i]), py(p[i + 1])); };
  const line = (list, color, width, dash = []) => { if (!list.length) return; g.beginPath(); list.forEach(s => path(s.p)); g.setLineDash(dash); g.strokeStyle = color; g.lineWidth = width; g.stroke(); g.setLineDash([]); };
  const big = d.main.filter(hit), tw = Math.max(1, (z - 10) * .95 + (z > 15 ? (z - 15) * 2.4 : 0)), street = minor.filter(s => !s.k), foot = z >= 16 ? minor.filter(s => s.k) : [];
  const sw = z < 15 ? 1.1 : z < 16 ? 2 : 3 + (z - 16) * 2.6;
  if (z < 15) line(street, '#ffffffd9', sw); else { line(street, '#6f6a64', sw + 1.6); line(street, '#fff', sw); }
  line(foot, '#5d5348', 1.2, [4, 3]);
  if (homes.length) { g.beginPath(); homes.forEach(h => h.rings.forEach(q => { path(q.p); g.closePath(); }));
    g.fillStyle = '#efe9e2'; g.fill('evenodd'); g.strokeStyle = '#3a3230'; g.lineWidth = z < 16 ? .5 : 1; g.stroke(); }
  for (const k of [3, 2, 1, 0]) { if (z < 11 && k > 1 || z < 12 && k > 2) continue; const l = big.filter(s => s.k === k), [c, e, f] = ROAD[k]; line(l, e, tw * f + 1.4); line(l, c, tw * f); }
  const rail = big.filter(s => s.k === 4); line(rail, '#333', z < 14 ? 1.4 : 2.4); if (z >= 14) line(rail, '#fff', 1.2, [6, 6]);
}});
const housesLayer = new Places({pane: 'places', updateWhenZooming: false, keepBuffer: 1, attribution: '© OpenStreetMap contributors, Overture, Microsoft, TomTom'});
housesLayer.on('tileerror', () => { $('msg').textContent = t.houseFail; });
// Street names run along the street, letter by letter, over the whole view (never cut at a tile edge).
map.createPane('names').style.zIndex = 640; map.getPane('names').style.pointerEvents = 'none';
let council; const loadCouncil = () => council ??= get('places/streets-sintra.json').then(a => a.map(([n, p]) => Object.assign(undo(p, 0, 0, 1e-5), {n, k: 0}))).catch(e => { council = null; throw e; });
const SHORT = [[/^Rua /, 'R. '], [/^Avenida /, 'Av. '], [/^Travessa /, 'Tv. '], [/^Estrada /, 'Estr. '], [/^Praceta /, 'Pct. '], [/^Largo /, 'Lg. '], [/^Praça /, 'Pç. '], [/^Beco /, 'Bc. ']];
const short = n => { n = n.replace(/\bVinte e Cinco de /i, '25 de ').replace(/\bCinco de Outubro/i, '5 de Outubro').replace(/\bPrimeiro de (Maio|Dezembro)/i, '1 de $1'); for (const [a, b] of SHORT) n = n.replace(a, b); return n.replace(/\b(Doutor|Dr) /g, 'Dr. ').replace(/\bProfessor /g, 'Prof. ').replace(/\bGeneral /g, 'Gen. '); };
const namesCanvas = L.DomUtil.create('canvas', 'leaflet-zoom-hide', map.getPane('names')); let nameRun = 0;
function chains(list) {  // join pieces of the same street end to end
  const out = [], left = list.slice(), near = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 3;
  while (left.length) { let c = left.pop(), grew = true;
    while (grew) { grew = false; for (let i = left.length - 1; i >= 0; i--) { const q = left[i], a = c[0], b = c[c.length - 1], e = q[0], f = q[q.length - 1];
      if (near(b, e)) c = c.concat(q.slice(1)); else if (near(b, f)) c = c.concat(q.slice(0, -1).reverse()); else if (near(a, f)) c = q.concat(c.slice(1)); else if (near(a, e)) c = q.slice(1).reverse().concat(c); else continue;
      left.splice(i, 1); grew = true; } }
    out.push(c); }
  return out;
}
async function streetNames() {
  const run = ++nameRun, z = map.getZoom(), g = namesCanvas.getContext('2d'); g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, namesCanvas.width, namesCanvas.height);
  if (z < 15 || !map.hasLayer(housesLayer)) return;
  const b = map.getBounds(), B = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()], hit = s => s.b[0] < B[2] && s.b[2] > B[0] && s.b[1] < B[3] && s.b[3] > B[1]; let d, streets = [], official = [];
  try { d = await loadPlaces(); const want = [], I = v => Math.floor((v - d.origin[0]) / d.cell[0]), J = v => Math.floor((v - d.origin[1]) / d.cell[1]);
    for (let i = I(B[0]); i <= I(B[2]); i++) for (let j = J(B[1]); j <= J(B[3]); j++) if (d.has.has(i + '-' + j)) want.push(cell(d, i + '-' + j));
    streets = (await Promise.all(want)).flatMap(c => c.r.filter(s => s.n && hit(s))); official = (await loadCouncil()).filter(hit); } catch { if (!d) return; }
  if (run !== nameRun) return;
  const size = map.getSize(), dpr = Math.min(window.devicePixelRatio || 1, 2); L.DomUtil.setPosition(namesCanvas, map.containerPointToLayerPoint([0, 0]));
  namesCanvas.width = size.x * dpr; namesCanvas.height = size.y * dpr; namesCanvas.style.width = size.x + 'px'; namesCanvas.style.height = size.y + 'px';
  const fs = z < 16 ? 11.5 : z < 17 ? 12.5 : z < 18 ? 13.5 : 15; g.scale(dpr, dpr); g.font = `600 ${fs}px "Nunito Sans", system-ui, sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle'; g.lineJoin = 'round';
  const w = 256 * 2 ** z, o = map.getPixelBounds().min, X = lo => (lo + 180) / 360 * w - o.x, Y = la => (1 - Math.asinh(Math.tan(la * Math.PI / 180)) / Math.PI) / 2 * w - o.y;
  const used = [], placed = new Map(), widths = new Map(), cw = c => { if (!widths.has(c)) widths.set(c, g.measureText(c).width); return widths.get(c); };
  nameText.eachLayer(l => { const p = map.latLngToContainerPoint(l.getLatLng()); for (let x = -40; x <= 40; x += 16) used.push([p.x + x, p.y]); });
  const put = (list, gap) => { const by = new Map(); for (const s of list) { const p = []; for (let i = 0; i < s.p.length; i += 2) p.push([X(s.p[i]), Y(s.p[i + 1])]); by.has(s.n) ? by.get(s.n).push(p) : by.set(s.n, [p]); }
    for (const [name, parts] of by) { const text = short(name), key = flat(text), letters = [...text], ws = letters.map(cw), W = ws.reduce((a, c) => a + c, 0) + letters.length * .3; if (!placed.has(key)) placed.set(key, []);
      for (const c of chains(parts)) { const L0 = [0]; for (let i = 1; i < c.length; i++) L0.push(L0[i - 1] + Math.hypot(c[i][0] - c[i - 1][0], c[i][1] - c[i - 1][1])); const T = L0[L0.length - 1]; if (T < W * (z >= 17 ? .6 : .85)) continue;
        const on = s => { let i = 1; while (i < c.length - 1 && L0[i] < s) i++; const f = (s - L0[i - 1]) / ((L0[i] - L0[i - 1]) || 1), a = c[i - 1], e = c[i]; return [a[0] + (e[0] - a[0]) * f, a[1] + (e[1] - a[1]) * f, Math.atan2(e[1] - a[1], e[0] - a[0])]; };
        const mids = [T / 2]; for (let k = 45; k < T / 2; k += 45) mids.push(T / 2 - k, T / 2 + k);
        for (const m of mids) { const mid = on(m); if (mid[0] < 0 || mid[1] < 0 || mid[0] > size.x || mid[1] > size.y || placed.get(key).some(q => Math.hypot(q[0] - mid[0], q[1] - mid[1]) < gap)) continue;
          if (T >= W && (m < W / 2 || m > T - W / 2)) continue;
          const back = on(m + W / 2)[0] < on(m - W / 2)[0], pos = []; let s = back ? m + W / 2 : m - W / 2, ok = true, last;
          for (let i = 0; i < letters.length && ok; i++) { const half = ws[i] / 2; s += back ? -half : half; const q = on(s); s += back ? -half - .3 : half + .3; if (back) q[2] += Math.PI;
            if (last !== undefined) { const turn = Math.abs(Math.atan2(Math.sin(q[2] - last), Math.cos(q[2] - last))); if (turn > .6) ok = false; } last = q[2];
            if (q[0] < 4 || q[1] < 4 || q[0] > size.x - 4 || q[1] > size.y - 4 || used.some(u => Math.abs(u[0] - q[0]) < fs * .95 && Math.abs(u[1] - q[1]) < fs * .95)) ok = false; pos.push(q); }
          if (!ok) continue; placed.get(key).push(mid); pos.forEach(q => used.push(q));
          for (const fill of [0, 1]) pos.forEach((q, i) => { g.save(); g.translate(q[0], q[1]); g.rotate(q[2]); if (fill) { g.fillStyle = view === 'photo' ? '#fff' : '#1d1d1d'; g.fillText(letters[i], 0, 0); } else { g.strokeStyle = view === 'photo' ? '#05080bd9' : '#fff'; g.lineWidth = 3.5; g.strokeText(letters[i], 0, 0); } g.restore(); });
        } } } };
  put(d.main.filter(s => s.n && s.k < 4 && hit(s)), 420); put(streets, 420); put(official, 420);
}
async function placeNames() {
  nameText.clearLayers(); if (!map.hasLayer(housesLayer) || mode === 'prices') return;
  const d = await loadPlaces().catch(() => null); if (!d) return; nameText.clearLayers(); const z = map.getZoom(), box = map.getBounds(), used = [];
  for (const [k, n, la, lo] of d.names) { if (z < [10, 12, 14][k] || z > 17 || !box.contains([la, lo])) continue; const p = map.latLngToContainerPoint([la, lo]);
    if (used.some(u => Math.abs(u.x - p.x) < 95 && Math.abs(u.y - p.y) < 26)) continue; used.push(p);
    L.tooltip({permanent: true, direction: 'center', className: 'pl pn' + k, interactive: false}).setLatLng([la, lo]).setContent(esc(n)).addTo(nameText); }
  nameText.addTo(map);
}
map.on('moveend', () => placeNames().then(streetNames));
housesLayer.on('add remove', () => { placeNames().then(streetNames); showLabels(); });

// Aerial photo, DGT 2018. Overview images are files of this site. Close up, the hosted site
// reads DGT's server live (25 cm per pixel), while the claude.ai copy uses its own images (about 0.9 m per pixel).
const asset = n => { const e = document.getElementById('file:' + n); return e ? 'data:image/' + (n.endsWith('.jpg') ? 'jpeg' : 'webp') + ';base64,' + e.textContent : 'data/' + n; }, LIVE = C.livePhotoFrom || 16;  // zoom from which photos come from DGT
const PHOTO = {pane: 'relief', attribution: 'Ortofotos 2018: DGT'}, N = 2560, shots = new Map(); let shotList;
function shot(z, i, j) { const k = z + '/' + i + '-' + j;
  if (!shots.has(k)) { if (shots.size > (innerWidth < 760 ? 7 : 11)) shots.delete(shots.keys().next().value); const im = new Image(); im.src = asset('photo/' + k + '.webp'); shots.set(k, im.decode().then(() => im, () => null)); }
  else { const v = shots.get(k); shots.delete(k); shots.set(k, v); } return shots.get(k); }
const Photo = L.GridLayer.extend({createTile(at, done) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), cv = document.createElement('canvas'), size = cv.width = cv.height = 256 * dpr, g = cv.getContext('2d'), z = at.z + (dpr > 1 ? 1 : 0), L0 = z > 15 && !C.onlineBasemaps ? 17 : z > 13 && LIVE > 14 ? 15 : 13;
  const s = 256 * 2 ** (L0 - at.z), x = at.x * s, y = at.y * s, jobs = []; g.imageSmoothingQuality = 'high';
  (shotList ??= get('photo/list.json').then(a => new Set(a)).catch(e => { shotList = null; throw e; })).then(has => {
  for (let i = Math.floor(x / N); i * N < x + s; i++) for (let j = Math.floor(y / N); j * N < y + s; j++) if (has.has(L0 + '/' + i + '-' + j)) jobs.push(shot(L0, i, j).then(im => { if (!im) return; const q = size / s, a = Math.max(x, i * N), b = Math.max(y, j * N), c = Math.min(x + s, (i + 1) * N), d = Math.min(y + s, (j + 1) * N);
    g.drawImage(im, a - i * N, b - j * N, c - a, d - b, (a - x) * q, (b - y) * q, (c - a) * q, (d - b) * q); }));
  return Promise.all(jobs);
  }).then(() => done(null, cv), e => done(e, cv)); return cv;
}});
const photo = L.layerGroup(C.onlineBasemaps ? [new Photo({...PHOTO, maxZoom: 20, keepBuffer: 1}), L.tileLayer.wms('https://cartografia.dgterritorio.gov.pt/wms/ortos2018', {...PHOTO, layers: 'Ortos2018-RGB', format: 'image/jpeg', minZoom: LIVE, maxZoom: 20})]
  : [new Photo({...PHOTO, updateWhenZooming: false, keepBuffer: 1})]);
const plain = L.layerGroup(), osm = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {maxZoom: 20, maxNativeZoom: 19, attribution: '© OpenStreetMap contributors'}); let viewControl;
function viewMenu() {  // rebuilt when the language changes
  viewControl?.remove(); const v = t.views, key = k => `<i class="hatch" style="--h:${RES[k]};--a:${k === 'ren' ? 45 : 135}deg"></i>${v[k]}`;
  viewControl = L.control.layers({[v.photo]: photo, [v.terrain]: terrain, [v.plain]: plain, ...(C.onlineBasemaps && !C.oneFile ? {[v.osm]: osm} : {})}, {[v.houses]: housesLayer, [v.parcels]: parcelLayer, [key('ran')]: resLayer.ran, [key('ren')]: resLayer.ren}, {collapsed: innerWidth < 760}).addTo(map);
  L.DomEvent.off(viewControl.getContainer(), 'mouseleave', viewControl.collapse, viewControl);  // stays open until the map is tapped
}
function basemaps() {
  photo.addTo(map); housesLayer.addTo(map); viewMenu();
  const look = () => { document.body.dataset.view = view; $('mix').hidden = view === 'plan'; if (view !== 'plan') $('strength').value = strengths[view]; map.getPane('places').style.opacity = view === 'photo' ? 0 : 1; setStrength(); edges?.setStyle({color: view === 'photo' ? '#e2cff8' : '#222'}); streetNames(); parcelLayer.redraw(); };
  map.on('baselayerchange', e => { view = e.layer === plain ? 'plan' : e.layer === photo ? 'photo' : 'relief'; $('msg').textContent = ''; look(); if (e.layer === terrain) loadTerrain(); }); look();
  $('strength').oninput = e => { strengths[view] = +e.target.value; setStrength(); store(view === 'photo' ? 'pdm-strength-photo' : 'pdm-strength', strengths[view]); };
}

// Exact point-in-polygon on the full coordinates (not on the simplified drawing), holes included.
const inRings = (x, y, rings) => { let on = false;
  for (const r of rings) for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
    const [a, b] = r[i], [c, d] = r[j]; if ((b > y) !== (d > y) && x < (c - a) * (y - b) / (d - b) + a) on = !on; }
  return on; };
const polys = g => g.type === 'Polygon' ? [g.coordinates] : g.coordinates;
const prep = f => { let x0 = 180, y0 = 90, x1 = -180, y1 = -90;
  for (const p of polys(f.geometry)) for (const [x, y] of p[0]) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  f.b = [x0, y0, x1, y1]; return f; };
const at = (list, x, y) => list.find(f => x >= f.b[0] && x <= f.b[2] && y >= f.b[1] && y <= f.b[3] && polys(f.geometry).some(p => inRings(x, y, p)));

const steps = [[2500,'#f6e3c5'],[2900,'#efb98a'],[3200,'#df7f5c'],[3600,'#b94a45'],[1e9,'#7a1f3d']];
const homePrice = f => prices.housing.parish[f.properties.id];
let zoneLayer, priceLayer, edges, labels, focus = L.layerGroup().addTo(map), pins = L.layerGroup();
const zoneStyle = f => { const h = off.has(f.properties.g); return {renderer: zoneDraw, stroke: !h, color: '#fff', weight: .4, fill: !h, fillColor: G[f.properties.g], fillOpacity: .92}; };
function draw() {
  labels?.remove();
  if (mode === 'prices') { zoneLayer.remove(); priceLayer.addTo(map); } else { priceLayer.remove(); zoneLayer.addTo(map); }
  mode === 'changes' ? pins.addTo(map) : pins.remove(); if (mode !== 'changes') focus.clearLayers();
  labels = L.layerGroup(parishes.map(f => { const v = homePrice(f), name = f.properties.n.split(',')[0];
    return L.tooltip({permanent: true, direction: 'center', className: 'pl', interactive: false}).setLatLng(f.properties.l)
      .setContent((mode === 'prices' && !v ? '' : esc(name)) + (mode === 'prices' ? (v ? '<br>' : '') + (v ? eur(v) : (prices.housing.parts[f.properties.id] || []).map(([n, w]) => esc(n) + ' ' + (w ? eur(w) : t.few)).join('<br>')) : '')); }));
  showLabels(); placeNames();
}
const showLabels = () => !(map.hasLayer(housesLayer) && mode !== 'prices') && map.getZoom() >= (innerWidth < 760 ? 11 : 12) ? labels?.addTo(map) : labels?.remove();
map.on('zoomend', showLabels);

const srcs = a => '<p class="src">' + a.map(([t, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(t)}</a>`).join('') + '</p>';
// Live card: zone and prices under the mouse. Leaving the map brings back the selected spot.
const row = (label, value, small) => `<dt>${esc(label)}</dt><dd>${value}${small ? `<small>${esc(small)}</small>` : ''}</dd>`;
const per = (v, d) => `${eur(v, d)}<span class="per">/m²</span>`;
function priceList(m, id) {
  const H = prices.housing, R = prices.rent, land = prices.land, pick = (set, d) => { const parts = id && set.parts[id], v = id && set.parish[id];
    return parts ? [parts.map(([n, x]) => esc(n) + ' ' + (x ? per(x, d) : t.few)).join('<br>')] : v ? [per(v, d)] : [per(set.municipality[m], d), t.all(m)]; };
  return `<dl class="list">${row(t.rows.sale, ...pick(H, 0))}${row(t.rows.fresh, per(H.newUsed[m][0]), t.all(m))}${row(t.rows.used, per(H.newUsed[m][1]), t.all(m))}${row(t.rows.rent, ...pick(R, 2))}` +
    t.rows.land.map((l, i) => { const p = id && land.parish[id]?.[i], v = p || land[m][i]; return row(l, per(v[0]), t.ads(v[3]) + (p ? '' : ', ' + t.all(m))); }).join('') + '</dl>';
}
let hereKey, sel;
// Phone: the map fills the screen and the panel opens from the bar at the bottom.
function sheet(open) { document.body.classList.toggle('open', open); $('toggle').setAttribute('aria-expanded', open); if (open) { const p = $('panel'); p.scrollTop = 0; if (sel || picks.size) p.scrollTop = $(picks.size ? 'picked' : 'here').getBoundingClientRect().top - p.getBoundingClientRect().top; } bar(); }
function bar() { const open = document.body.classList.contains('open'), z = wide() ? over?.z : sel?.z, i = $('toggle').querySelector('i'); i.hidden = !z; if (z) i.style.background = G[z.properties.g];
  $('toggle').querySelector('b').textContent = z ? (z.properties.c === 'U' ? t.U : t.R) + ': ' + t.groups[z.properties.g].replace(' (Mafra)', '').toLowerCase() : sel && !wide() ? t.outside : t.title;
  $('toggle').querySelector('small').textContent = open ? t.barShut : sel ? t.barMore : t.barOpen; if (picking || picks.size && !sel) { i.hidden = true; $('toggle').querySelector('b').textContent = t.pick.count(picks.size); if (!open) $('toggle').querySelector('small').textContent = t.pick.bar; } if (wide()) $('toggle').querySelector('small').textContent = z && over.p && !picking ? over.p.properties.n + ', ' + z.m : t.showPanel; $('toggle').title = wide() ? t.showPanel : ''; $('hide').title = $('hide').ariaLabel = t.hidePanel; $('finish2').textContent = t.drawDone; $('cancel2').textContent = t.drawCancel; }
$('toggle').onclick = () => wide() ? hidePanel(false) : sheet(!document.body.classList.contains('open'));
// Computer: the left panel can be hidden. A small card then names the zone under the mouse and brings the panel back.
const wide = () => innerWidth > 760 && document.body.classList.contains('wide'); let over;
function hidePanel(on) { document.body.classList.toggle('wide', on); store('pdm-panel', on ? 'hidden' : 'shown'); map.invalidateSize({animate: false}); bar(); if (innerWidth > 760) $(on ? 'toggle' : 'hide').focus({preventScroll: true}); }
$('hide').onclick = () => hidePanel(true); if (store('pdm-panel') === 'hidden') { document.body.classList.add('wide'); map.invalidateSize({animate: false}); }
addEventListener('resize', () => bar());
new MutationObserver(() => { $('toast').textContent = $('msg').textContent; }).observe($('msg'), {childList: true, characterData: true, subtree: true});
function here(z, p) {
  const key = (z ? zones.indexOf(z) : 'x') + '|' + (p?.properties.id || ''); if (key === hereKey) return; hereKey = key; over = {z, p}; if (wide()) bar();
  if (!z) { $('here').innerHTML = `<div class="head"><div><h2>${t.outside}</h2><p class="s">${t.outsideBody}</p></div></div>`; $('cost').innerHTML = ''; return; }
  const q = p?.properties;
  $('here').innerHTML = `<div class="head"><i style="background:${G[z.properties.g]}"></i><div><h2>${z.properties.c === 'U' ? t.U : t.R}: ${esc(t.groups[z.properties.g].replace(' (Mafra)', '').toLowerCase())}</h2><p class="s off" lang="pt" title="${esc(z.properties.d)}">${esc(z.properties.d)}</p><p class="where">${esc(q ? q.n + ', ' : '')}${z.m}</p></div></div>`;
  $('cost').innerHTML = `<h3>${t.pricesHere}</h3>${priceList(z.m, q?.id)}`;
}
const start = () => { hereKey = null; over = null; if (wide()) bar(); $('here').innerHTML = `<div class="facts"><p><b>${num(meta.parcels.count)}</b>${t.factParcels}</p><p><b>${num(zones.length)}</b>${t.factZones}</p></div>`;
  $('cost').innerHTML = ['Sintra', 'Mafra'].map(m => `<h3>${m}, ${t.whole.toLowerCase()}</h3><dl class="list">${row(t.rows.sale, per(prices.housing.municipality[m]))}${row(t.rows.rent, per(prices.rent.municipality[m], 2))}${row(t.rows.land[0], per(prices.land[m][0][0]))}</dl>`).join(''); };
const back = () => sel ? here(sel.z, sel.p) : start();

// Farm (RAN) and ecological (REN) reserves: hatching on the map, and an exact check for each selected spot.
map.createPane('reserves').style.zIndex = 390; map.getPane('reserves').style.pointerEvents = 'none';
const hatch = (color, down) => { const c = document.createElement('canvas'), g = c.getContext('2d'); c.width = c.height = 12; g.lineCap = 'square';
  for (const [w, ink] of [[4.6, '#ffffffb0'], [2.4, color]]) { g.strokeStyle = ink; g.lineWidth = w; g.beginPath(); for (const o of [-12, 0, 12]) { g.moveTo(o, down ? 0 : 12); g.lineTo(o + 12, down ? 12 : 0); } g.stroke(); }
  return g.createPattern(c, 'repeat'); };
const RES = {ran: '#6b3a00', ren: '#0a3fae'}, resDraw = L.canvas({pane: 'reserves', padding: .3}), resLayer = {ran: L.layerGroup(), ren: L.layerGroup()};
let reserves; const loadReserves = () => reserves ??= Promise.all(['sintra', 'mafra'].map(m => get('reserves-' + m + '.json'))).then(a => { const all = a.map(d => d.features.map(prep));
  for (const k of ['ran', 'ren']) L.geoJSON({type: 'FeatureCollection', features: all.flat().filter(f => (f.properties.k === 'ran') === (k === 'ran'))}, {renderer: resDraw, interactive: false, style: {stroke: false, fill: true, fillColor: hatch(RES[k], k === 'ren'), fillOpacity: 1}}).addTo(resLayer[k]);
  return {Sintra: all[0], Mafra: all[1]}; }).catch(e => { reserves = null; throw e; });
for (const k in resLayer) resLayer[k].on('add', () => loadReserves().catch(() => { $('msg').textContent = t.resFail; }));
const EDGE = 20;  // metres: closer than this to a reserve's edge, the answer is not safe
function edgeNear(list, x, y) { const kx = 111320 * Math.cos(y * Math.PI / 180), ky = 110990, mx = EDGE / kx, my = EDGE / ky;
  return list.some(f => x > f.b[0] - mx && x < f.b[2] + mx && y > f.b[1] - my && y < f.b[3] + my && polys(f.geometry).some(p => p.some(q => { for (let i = 1; i < q.length; i++) {
    const ax = (q[i - 1][0] - x) * kx, ay = (q[i - 1][1] - y) * ky, bx = (q[i][0] - x) * kx, by = (q[i][1] - y) * ky, dx = bx - ax, dy = by - ay, u = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1)));
    if (Math.hypot(ax + u * dx, ay + u * dy) < EDGE) return true; } return false; }))); }
const inAll = (list, x, y) => list.filter(f => x >= f.b[0] && x <= f.b[2] && y >= f.b[1] && y <= f.b[3] && polys(f.geometry).some(p => inRings(x, y, p)));
function reserveRows(all, m, x, y, f) {
  const whole = f && !f.properties.ref;
  const kinds = ['ran', 'ren'], lists = kinds.map(k => all[m].filter(q => (q.properties.k === 'ran') === (k === 'ran'))), part = f && shares(f, lists);
  return kinds.map((k, i) => { const hit = inAll(lists[i], x, y), why = [...new Set(hit.map(q => t.why[q.properties.k]).filter(Boolean))].join(', '), v = part?.[i] || 0;
    return row(t.res[k], whole ? (v ? t.yesPlot : t.no) : hit.length ? t.yes : v ? t.partly : t.no, [[whole ? '' : why, v ? pct(v) : ''].filter(Boolean).join(', '), !whole && edgeNear(lists[i], x, y) ? t.nearEdge : ''].filter(Boolean).join('. ')); }).join('');
}
function parcelRows(f, m) {
  if (!f) return `<p class="s">${t.noParcel}</p>`;
  const kinds = new Map(); for (const z of zones) if (z.m === m && meets(z.b, f.b)) kinds.has(z.properties.d) ? kinds.get(z.properties.d).push(z) : kinds.set(z.properties.d, [z]);
  const names = [...kinds.keys()], part = shares(f, [...kinds.values()]), mix = names.map((n, i) => [n, part[i]]).filter(q => q[1]).sort((a, b) => b[1] - a[1]);
  return `<dl class="list">${f.properties.ref ? row(t.parcelNo, esc(f.properties.ref)) : ''}${f.properties.m2 ? row(f.properties.ref ? t.parcelArea : t.drawnArea, num(f.properties.m2) + ' m²') : ''}${mix.map(([n, v], i) => row(i ? '' : t.parcelZones, esc(n), pct(v))).join('')}</dl>`;
}

// Land parcels from the national register: outlines when zoomed in, and the parcel under each selected spot.
map.createPane('parcels').style.zIndex = 415; map.getPane('parcels').style.pointerEvents = 'none';
let parcelIndex; const parcelCells = new Map(), loadParcels = () => parcelIndex ??= get('parcels/index.json').catch(e => { parcelIndex = null; throw e; });
function parcelCell(d, key) {
  if (!parcelCells.has(key)) { const [i, j] = key.split('-'), ox = d.origin[0] + i * d.cell, oy = d.origin[1] + j * d.cell;
    const ring = a => { const o = []; let x = 0, y = 0; for (let n = 0; n < a.length; n += 2) { x += a[n]; y += a[n + 1]; o.push([ox + x * d.unit, oy + y * d.unit]); } return o; };
    parcelCells.set(key, get('parcels/' + key + '.json').then(l => l.map(([ref, m2, g]) => prep({type: 'Feature', properties: {ref, m2}, geometry: {type: 'MultiPolygon', coordinates: g.map(q => q.map(ring))}}))).catch(e => { parcelCells.delete(key); throw e; })); }
  return parcelCells.get(key);
}
const meets = (a, b) => a[0] <= b[2] && a[2] >= b[0] && a[1] <= b[3] && a[3] >= b[1];
const parcelsIn = async B => { const d = await loadParcels(); return (await Promise.all(Object.keys(d.boxes).filter(k => meets(d.boxes[k], B)).map(k => parcelCell(d, k)))).flat().filter(f => meets(f.b, B)); };
const Parcels = L.GridLayer.extend({createTile(at, done) {
  const dpr = Math.min(window.devicePixelRatio || 1, 2), cv = document.createElement('canvas'), z = at.z, w = 256 * 2 ** z, x0 = at.x * 256, y0 = at.y * 256; cv.width = cv.height = 256 * dpr;
  const lon = x => (x + x0) / w * 360 - 180, lat = y => Math.atan(Math.sinh(Math.PI * (1 - 2 * (y + y0) / w))) * 180 / Math.PI;
  if (z < 14) { setTimeout(() => done(null, cv)); return cv; }
  parcelsIn([lon(-4), lat(260), lon(260), lat(-4)]).then(list => { const g = cv.getContext('2d'); g.scale(dpr, dpr); g.lineJoin = 'round'; g.beginPath();
    for (const f of list) for (const q of f.geometry.coordinates) for (const a of q) a.forEach(([lo, la], i) => g[i ? 'lineTo' : 'moveTo']((lo + 180) / 360 * w - x0, (1 - Math.asinh(Math.tan(la * Math.PI / 180)) / Math.PI) / 2 * w - y0));
    if (z > 15) { g.strokeStyle = view === 'photo' ? '#05080b90' : '#ffffffc0'; g.lineWidth = 3; g.stroke(); } g.strokeStyle = view === 'photo' ? '#e9dafa' : '#5a0f7d'; g.lineWidth = z > 15 ? 1.3 : .7; g.stroke(); done(null, cv); }, e => done(e, cv));
  return cv;
}});
const parcelLayer = new Parcels({pane: 'parcels', updateWhenZooming: false, keepBuffer: 1, attribution: 'Cadastro Predial: DGT, CC BY 4.0'}), chosen = L.layerGroup().addTo(map);
const zoomHint = () => { const m = $('msg'); if (map.hasLayer(parcelLayer) && map.getZoom() < 14) m.textContent = t.parcelZoom; else if (m.textContent === t.parcelZoom) m.textContent = ''; };
parcelLayer.on('add remove', () => setTimeout(zoomHint)); map.on('zoomend', zoomHint); parcelLayer.on('tileerror', () => { $('msg').textContent = t.parcelFail; });
function shares(f, lists) {  // share of the parcel inside each list of areas, from an even grid of up to about 1,500 points
  const [a, b, c, d] = f.b, ratio = (c - a) * Math.cos(b * Math.PI / 180) / (d - b || 1e-9), ny = Math.max(4, Math.min(300, Math.round(Math.sqrt(1500 / ratio)))), nx = Math.max(4, Math.min(300, Math.round(1500 / ny))); let n = 0;
  const near = lists.map(l => l.filter(q => meets(q.b, f.b))), hits = lists.map(() => 0);
  for (let i = 0; i < nx; i++) for (let j = 0; j < ny; j++) { const x = a + (i + .5) * (c - a) / nx, y = b + (j + .5) * (d - b) / ny; if (!polys(f.geometry).some(p => inRings(x, y, p))) continue;
    n++; near.forEach((l, k) => { if (l.length && at(l, x, y)) hits[k]++; }); }
  return hits.map(h => n ? h / n : 0);
}
const pct = v => v > .995 ? t.allOf : v < .01 ? t.under1 : t.about(Math.round(v * 100));

// Highlight: the zone (or the parish, in the price view) under the mouse gets lighter, with a stronger border.
map.createPane('hover').style.zIndex = 410; map.getPane('hover').style.pointerEvents = 'none';
const hoverDraw = L.svg({pane: 'hover', padding: .3}), glow = L.layerGroup().addTo(map); let lit;
function light(f) { if (f === lit) return; lit = f; glow.clearLayers(); if (!f) return;
  L.geoJSON(f, {interactive: false, style: {renderer: hoverDraw, color: '#fff', weight: 5, opacity: .9, fillColor: '#fff', fillOpacity: .22}}).addTo(glow); L.geoJSON(f, {interactive: false, style: {renderer: hoverDraw, color: '#521399', weight: 2.2, fill: false}}).addTo(glow); }
let frame, held = false; map.on('dragstart zoomstart', () => { held = true; }); map.on('dragend zoomend', () => { held = false; });
const canHover = matchMedia('(hover: hover)').matches;
map.on('mousemove', e => { if (!canHover || held || !zones.length) return; if (corners) { if (corners.length) sketchShow(e.latlng); return; } cancelAnimationFrame(frame); frame = requestAnimationFrame(() => { const {lat, lng} = e.latlng, z = at(zones, lng, lat), p = at(parishes, lng, lat); picking ? boxShape || pickHover(e.latlng) : light(mode === 'prices' ? p : z && !off.has(z.properties.g) ? z : null); here(z, p); }); });
map.on('mouseout', () => { cancelAnimationFrame(frame); hoverRun++; light(!picking && sel && mode !== 'prices' ? sel.z : null); if (zones.length) back(); });

function spot(lat, lng, drawn) {
  const z = at(zones, lng, lat), p = at(parishes, lng, lat), box = $('spot'); $('msg').textContent = ''; pin?.remove(); chosen.clearLayers(); sel = {z, p, lat, lng, drawn}; bar();
  pin = L.circleMarker([lat, lng], {pane: 'markerPane', radius: 8, color: '#fff', weight: 3, fillColor: '#111', fillOpacity: 1, interactive: false}).addTo(map); here(z, p); light(mode === 'prices' ? p : z);
  box.hidden = !z; if (!z) return;
  const m = z.m, id = p?.properties.id, inside = m === 'Sintra' ? plans.filter(f => at([f], lng, lat)) : [], ll = lat.toFixed(6) + ',' + lng.toFixed(6), G0 = 'https://www.google.com/maps/', q = [G0 + 'search/?api=1&query=' + ll, G0 + '@?api=1&map_action=map&center=' + ll + '&zoom=19&basemap=satellite', G0 + '@?api=1&map_action=pano&viewpoint=' + ll, meta.zoning[m].url];
  const near = changes.filter(c => c.id === m.toLowerCase() + '-revision' || c.parishes?.includes(id) || c.plans?.some(l => l !== 46 && inside.some(f => f.properties.l === l)));
  box.innerHTML = `<button id="shut">${t.close}</button><h2>${drawn ? t.drawnHead : t.spot}</h2><p class="s">${ll}</p>${inside.length ? `<dl class="list">${inside.map(f => row(t.inside[f.properties.k], f.properties.k === 'park' ? t.parkRule : esc(f.properties.n))).join('')}</dl>` : ''}
<h3>${drawn ? t.drawnPart : t.parcelHead}</h3><div id="parcel"><p class="s">${t.parcelCheck}</p></div><h3>${t.resHead}</h3><dl class="list" id="res"><dt>${t.checking}</dt><dd></dd></dl><h3>${t.mayChange}</h3><p>${near.map(c => esc(tr(c).title)).join('; ')}.</p><p class="s">${t.notChecked(m)}</p><p class="src">${q.map((u, i) => `<a href="${esc(u)}" target="_blank" rel="noopener">${t.links[i]}</a>`).join('')}</p>`;
  const mine = sel, on = () => sel === mine; let f = null;
  const ground = (drawn ? Promise.resolve([drawn]) : parcelsIn([lng, lat, lng, lat])).then(l => { if (!on()) return; f = drawn || at(l, lng, lat); $('parcel').innerHTML = parcelRows(f, m);
    if (f) for (const [color, weight] of [['#0f041c', 7], ['#a96eed', 3]]) L.geoJSON(f, {interactive: false, style: {renderer: hoverDraw, color, weight, className: weight === 3 ? 'halo' : '', fill: weight === 3, fillColor: '#a96eed', fillOpacity: .12}}).addTo(chosen); }, () => { if (on()) $('parcel').innerHTML = `<p class="s">${t.parcelFail}</p>`; });
  loadReserves().then(async a => { await ground; if (on()) $('res').innerHTML = reserveRows(a, m, lng, lat, f); }, () => { if (on()) $('res').innerHTML = `<dt>${t.resFail}</dt><dd></dd>`; });
  $('shut').onclick = () => { box.hidden = true; pin?.remove(); chosen.clearLayers(); sel = null; light(null); start(); sheet(false); };
}
// Draw a plot: click its corners, then finish. The same report then covers the drawn shape.
const sketch = L.layerGroup().addTo(map); let corners = null;
function sketchShow(tip) { sketch.clearLayers(); const pts = tip ? [...corners, tip] : corners; if (!pts.length) return;
  L.polygon(pts, {interactive: false, renderer: hoverDraw, className: 'halo', color: '#a96eed', weight: 3, fillColor: '#a96eed', fillOpacity: .15}).addTo(sketch);
  corners.forEach(c => L.circleMarker(c, {pane: 'markerPane', interactive: false, radius: 5, color: '#a96eed', weight: 2, fillColor: '#0f041c', fillOpacity: 1}).addTo(sketch)); }
function drawing(on) { if (on && picking) pickMode(null); corners = on ? [] : null; sketch.clearLayers(); document.body.classList.toggle('drawing', on); map.doubleClickZoom[on ? 'disable' : 'enable'](); $('draw').textContent = on ? t.drawDone : t.draw; $('cancel').hidden = !on; $('msg').textContent = on ? t.drawHelp : ''; light(null); sheet(false); }
const crosses = (a, b, c, d) => { const o = (p, q, r) => Math.sign((q.lng - p.lng) * (r.lat - p.lat) - (q.lat - p.lat) * (r.lng - p.lng)); return o(a, b, c) !== o(a, b, d) && o(c, d, a) !== o(c, d, b); };
function finish() {
  const c = corners.filter((p, i, a) => !i || !p.equals(a[i - 1])), n = c.length; if (n < 3) { $('msg').textContent = t.drawFew; return; }
  for (let i = 0; i < n; i++) for (let j = i + 2; j < n; j++) if ((i || j < n - 1) && crosses(c[i], c[i + 1], c[j], c[(j + 1) % n])) { $('msg').textContent = t.drawCross; return; }
  const y0 = c[0].lat, ky = 111132.95 - 559.85 * Math.cos(2 * y0 * Math.PI / 180), kx = 111412.88 * Math.cos(y0 * Math.PI / 180) - 93.5 * Math.cos(3 * y0 * Math.PI / 180);
  const m2 = Math.abs(c.reduce((a, p, i) => { const q = c[(i + 1) % n]; return a + (p.lng - c[0].lng) * (q.lat - y0) - (q.lng - c[0].lng) * (p.lat - y0); }, 0)) / 2 * kx * ky;
  const f = prep({type: 'Feature', properties: {m2: Math.round(m2)}, geometry: {type: 'Polygon', coordinates: [[...c, c[0]].map(p => [p.lng, p.lat])]}});
  let x = (f.b[0] + f.b[2]) / 2, y = (f.b[1] + f.b[3]) / 2; const g = f.geometry.coordinates;  // a point surely inside, for the parish and prices
  if (!inRings(x, y, g)) out: for (let i = 1; i < 60; i++) for (let j = 1; j < 60; j++) { const a = f.b[0] + (f.b[2] - f.b[0]) * i / 60, b = f.b[1] + (f.b[3] - f.b[1]) * j / 60; if (inRings(a, b, g)) { x = a; y = b; break out; } }
  drawing(false); spot(y, x, f);
}
$('draw').onclick = () => { if (!zones.length) return; corners ? finish() : drawing(true); }; $('cancel').onclick = $('cancel2').onclick = () => drawing(false); $('finish2').onclick = () => finish();
addEventListener('keydown', e => { if (corners && e.key === 'Escape') drawing(false); });
map.on('click', e => { if (!zones.length) return; if (document.body.classList.contains('open')) return sheet(false); if (picking) { if (!skipClick) pickAt(e.latlng); return; } if (!corners) return spot(e.latlng.lat, e.latlng.lng);
  if (corners.length > 2 && map.latLngToContainerPoint(corners[0]).distanceTo(e.containerPoint) < 14) return finish(); corners.push(e.latlng); $('msg').textContent = t.drawHelp; sketchShow(); });
// Select areas: click zones, parcels or reserves to collect them, or drag a box over several. The list shows each one and the total area.
const picks = new Map(), pickDraw = L.canvas({pane: 'hover', padding: .3}), pickRing = L.layerGroup().addTo(map), PICK_MAX = 500;
let picking = null, boxOn = canHover, boxFrom = null, boxShape = null, skipClick = false;
function areaOf(f) {  // square metres, holes taken out
  if (f.properties.m2) return f.properties.m2;
  return f.area ??= polys(f.geometry).reduce((sum, p) => sum + p.reduce((a, r, i) => { const y0 = r[0][1], x0 = r[0][0], c = y0 * Math.PI / 180, ky = 111132.95 - 559.85 * Math.cos(2 * c), kx = 111412.88 * Math.cos(c) - 93.5 * Math.cos(3 * c);
    let s = 0; for (let k = 1; k < r.length; k++) s += (r[k - 1][0] - x0) * (r[k][1] - y0) - (r[k][0] - x0) * (r[k - 1][1] - y0); return a + (i ? -1 : 1) * Math.abs(s) / 2 * kx * ky; }, 0), 0);
}
const areaText = v => v >= 1e5 ? num(v / 1e4, 1) + ' ha' : num(Math.round(v)) + ' m²';
async function candidates(kind, B) {
  if (kind === 'zone') return zones.filter(f => !off.has(f.properties.g) && meets(f.b, B));
  if (kind === 'parcel') return parcelsIn(B);
  const a = await loadReserves(); return [...a.Sintra, ...a.Mafra].filter(f => meets(f.b, B));
}
const size = f => (f.b[2] - f.b[0]) * (f.b[3] - f.b[1]);
const under = async (kind, {lng, lat}) => inAll(await candidates(kind, [lng, lat, lng, lat]), lng, lat).sort((a, b) => size(a) - size(b))[0];
function touches(f, [x0, y0, x1, y1]) {  // does the shape really meet the box, not just its bounding box
  if (f.b[0] >= x0 && f.b[2] <= x1 && f.b[1] >= y0 && f.b[3] <= y1) return true;
  const cut = (a, b) => { let u = 0, v = 1; const dx = b[0] - a[0], dy = b[1] - a[1]; for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) { if (!p) { if (q < 0) return false; } else { const r = q / p; if (p < 0) u = Math.max(u, r); else v = Math.min(v, r); if (u > v) return false; } } return true; };
  return polys(f.geometry).some(p => inRings(x0, y0, p) || p.some(r => { for (let i = 1; i < r.length; i++) if (cut(r[i - 1], r[i])) return true; return false; }));
}
const pickName = (k, f) => k === 'parcel' ? f.properties.ref : k === 'zone' ? f.properties.d : f.properties.k === 'ran' ? t.res.ran : t.res.ren + (t.why[f.properties.k] ? ', ' + t.why[f.properties.k] : '');
function addPick(kind, f) { if (picks.has(f)) return; picks.set(f, {kind, line: L.geoJSON(f, {interactive: false, style: {renderer: pickDraw, color: '#a96eed', weight: 3, fillColor: '#a96eed', fillOpacity: .4}}).addTo(pickRing)}); }
function dropPick(f) { const p = picks.get(f); if (p) { pickRing.removeLayer(p.line); picks.delete(f); } }
function pickSay(m) { const p = $('picker').querySelector('p'); if (p) p.textContent = m || (picking === 'parcel' && map.getZoom() < 14 ? t.pick.zoom : !canHover ? t.pick.helpTouch : boxOn ? t.pick.helpBox : t.pick.help); }
function pickList() {
  const box = $('picked'), all = [...picks]; box.hidden = !all.length; bar(); if (!all.length) { box.innerHTML = ''; return; }
  box.innerHTML = `<button id="pickclear">${t.pick.clear}</button><h2>${t.pick.count(num(all.length) === '1' ? 1 : num(all.length))}</h2>` + Object.keys(t.pick.kinds).map(k => { const l = all.map(([f, p], i) => [f, p, i]).filter(q => q[1].kind === k); if (!l.length) return '';
    return `<h3>${t.pick.kinds[k]} (${num(l.length)})</h3><ul>${l.slice(0, 60).map(([f, , i]) => `<li><button class="go" data-go="${i}" title="${t.pick.show}">${esc(pickName(k, f))}</button><span>${areaText(areaOf(f))}</span><button class="x" data-x="${i}" aria-label="${t.pick.remove}: ${esc(pickName(k, f))}">×</button></li>`).join('')}</ul>${l.length > 60 ? `<p class="s">${t.pick.more(num(l.length - 60))}</p>` : ''}${k === 'reserve' ? `<p class="s">${t.pick.overlap}</p>` : `<p class="sum"><span>${t.pick.total}</span><b>${areaText(l.reduce((a, q) => a + areaOf(q[0]), 0))}</b></p>`}`; }).join('') + `<p class="s">${t.pick.note}</p>`;
  box.onclick = e => { const b = e.target.closest('button'); if (!b) return; if (b.id === 'pickclear') { picks.clear(); pickRing.clearLayers(); return pickList(); }
    if (b.dataset.x) { dropPick(all[b.dataset.x][0]); return pickList(); } const f = all[b.dataset.go][0]; sheet(false); map.fitBounds([[f.b[1], f.b[0]], [f.b[3], f.b[2]]], {maxZoom: 18, padding: [60, 60]}); };
}
function picker() {  // the small toolbar on the map
  const box = $('picker'); box.hidden = !picking; $('pick').textContent = picking ? t.pick.done : t.pick.start; if (!picking) { box.innerHTML = ''; return; }
  box.ariaLabel = t.pick.group; box.innerHTML = `<div>${Object.entries(t.pick.kinds).map(([k, n]) => `<button data-k="${k}" aria-pressed="${k === picking}">${n}</button>`).join('')}<button data-end>${t.pick.done}</button></div>${canHover ? `<label><input type="checkbox"${boxOn ? ' checked' : ''}>${t.pick.box}</label>` : ''}<p role="status"></p>`; pickSay();
}
let shown = null;  // a layer this tool switched on, so it can switch it off again
function pickMode(kind) {
  shown?.forEach(l => l.remove()); shown = null; picking = kind; lit = undefined; light(null); document.body.classList.toggle('picking', !!kind);
  if (kind) { if (corners) drawing(false); if (mode !== 'zones') { mode = tab = 'zones'; tabs(); draw(); }
    shown = (kind === 'parcel' ? [parcelLayer] : kind === 'reserve' ? [resLayer.ran, resLayer.ren] : []).filter(l => !map.hasLayer(l)); shown.forEach(l => l.addTo(map)); }
  map.dragging[kind && boxOn ? 'disable' : 'enable'](); map.boxZoom[kind ? 'disable' : 'enable'](); map.doubleClickZoom[kind ? 'disable' : 'enable'](); picker(); bar();
}
$('pick').onclick = () => { if (!zones.length) return; const on = !picking; pickMode(on ? 'zone' : null); if (on) sheet(false); };
$('picker').onclick = e => { const b = e.target.closest('button'); if (b) pickMode(b.dataset.k || null); };
$('picker').onchange = e => { boxOn = e.target.checked; map.dragging[boxOn ? 'disable' : 'enable'](); document.body.classList.toggle('boxing', boxOn); pickSay(); };
document.body.classList.toggle('boxing', boxOn); map.on('zoomend', () => { if (picking) pickSay(); });
async function pickAt(ll) {
  const kind = picking; if (kind === 'parcel' && map.getZoom() < 14) return pickSay();
  pickSay(t.pick.wait); try { const f = await under(kind, ll); if (!f) return pickSay(t.pick.none(kind)); picks.has(f) ? dropPick(f) : addPick(kind, f); pickList(); pickSay(t.pick.count(picks.size)); } catch { pickSay(kind === 'parcel' ? t.parcelFail : t.resFail); }
}
async function pickBox(b) {
  const kind = picking, B = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]; if (kind === 'parcel' && map.getZoom() < 14) return pickSay();
  pickSay(t.pick.wait); try { const l = (await candidates(kind, B)).filter(f => touches(f, B)); if (!l.length) return pickSay(t.pick.none(kind)); if (l.length > PICK_MAX) return pickSay(t.pick.many(num(l.length)));
    l.forEach(f => addPick(kind, f)); pickList(); pickSay(t.pick.count(picks.size)); } catch { pickSay(kind === 'parcel' ? t.parcelFail : t.resFail); }
}
let hoverRun = 0;
async function pickHover(ll) { const run = ++hoverRun, kind = picking; if (kind === 'parcel' && map.getZoom() < 14) return light(null); const f = await under(kind, ll).catch(() => null); if (run === hoverRun && picking === kind) light(f || null); }
map.on('mousedown', e => { if (picking && boxOn && canHover && e.originalEvent.button === 0) { boxFrom = e.latlng; e.originalEvent.preventDefault(); } });
document.addEventListener('mousemove', e => { if (!boxFrom) return; const p = map.mouseEventToLatLng(e), a = map.latLngToContainerPoint(boxFrom), b = map.mouseEventToContainerPoint(e); if (!boxShape && a.distanceTo(b) < 6) return;
  boxShape ? boxShape.setBounds(L.latLngBounds(boxFrom, p)) : boxShape = L.rectangle(L.latLngBounds(boxFrom, p), {renderer: hoverDraw, interactive: false, color: '#fff', weight: 2, dashArray: '6 5', fillColor: '#a96eed', fillOpacity: .2}).addTo(map); });
document.addEventListener('mouseup', () => { if (!boxFrom) return; boxFrom = null; if (!boxShape) return; const b = boxShape.getBounds(); boxShape.remove(); boxShape = null; skipClick = true; setTimeout(() => { skipClick = false; }, 60); if (picking) pickBox(b); });
addEventListener('keydown', e => { if (e.key !== 'Escape' || !picking) return; if (boxFrom) { boxFrom = null; boxShape?.remove(); boxShape = null; } else pickMode(null); });
const tr = c => lang === 'pt' && c.pt ? c.pt : c;

let tab = 'zones';
function tabs() {
  const count = {}; zones.forEach(f => count[f.properties.g] = (count[f.properties.g] || 0) + 1);
  $('zones').innerHTML = `<h2>${t.colours}</h2>` + Object.entries(G).map(([k, c]) => `<label><input type="checkbox" id="z-${k}" data-g="${k}"${off.has(k) ? '' : ' checked'}><i style="background:${c}"></i><span>${t.groups[k]}</span><small>${count[k] || 0}</small></label>`).join('') + `<p class="s">${t.coloursNote}</p>`;
  $('zones').onchange = e => { const k = e.target.dataset.g; e.target.checked ? off.delete(k) : off.add(k); zoneLayer.setStyle(zoneStyle); };
  $('changes').innerHTML = `<h2>${t.changesHead}</h2><p class="s">${t.changesNote}</p>` + changes.map((c, i) => { const x = tr(c); return `<article><p class="tag ${c.status}">${t.tag[c.status]}, ${c.scope}</p><h3>${esc(x.title)}</h3><p>${esc(x.body)}</p><p class="s">${esc(x.date)}</p>${srcs(c.sources)}${c.parishes || c.points || c.plans ? `<button data-i="${i}">${t.show}</button>` : ''}</article>`; }).join('') + `<h3 style="margin-top:16px">${t.watchHead}</h3><p>${t.watch}</p>`;
  $('changes').onclick = e => { const c = changes[e.target.dataset.i]; if (!c) return; focus.clearLayers();
    const l = c.points ? L.featureGroup(c.points.map(p => L.circleMarker([p[1], p[2]], {pane: 'markerPane', radius: 10, color: '#fff', weight: 3, fillColor: '#6b3fa0', fillOpacity: 1}).bindTooltip(p[0])))
      : L.geoJSON({type: 'FeatureCollection', features: c.plans ? plans.filter(f => c.plans.includes(f.properties.l)) : parishes.filter(f => c.parishes.includes(f.properties.id))}, {renderer: lineDraw, interactive: false, style: {color: '#111', weight: c.id === 'uopg' ? 3 : 5, fill: false}, onEachFeature: (f, y) => c.id === 'uopg' && y.bindTooltip(f.properties.n.split(' - ')[0].replace('UOPG ', ''), {permanent: true, direction: 'center', className: 'pl'})});
    l.addTo(focus); sheet(false); map.fitBounds(l.getBounds().pad(.3)); };
  const H = prices.housing, R = prices.rent, A = prices.land, cell2 = (v, d) => v ? eur(v, d) : t.none;
  const rows = m => parishes.filter(f => f.properties.m === m).flatMap(f => { const id = f.properties.id, rent = Object.fromEntries(R.parts[id] || []), a = A.parish[id]?.[0];
    return H.parts[id] ? H.parts[id].map(([n, v]) => [n, v, rent[n], a]) : [[f.properties.n, H.parish[id], R.parish[id], a]]; }).sort((a, b) => (b[1] || 0) - (a[1] || 0))
    .map(([n, v, x, a]) => `<tr><td>${esc(n)}</td><td>${v ? eur(v) : t.few}</td><td>${cell2(x, 2)}</td><td>${a ? eur(a[0]) : ''}</td></tr>`).join('');
  $('prices').innerHTML = `<h2>${t.homesHead}</h2><p>${t.homesNote}</p>` + ['Sintra', 'Mafra'].map(m => `<table><tr><th>${m}</th>${t.th.map(h => `<th>${h}</th>`).join('')}</tr><tr class="sum"><td>${t.whole}</td><td>${eur(H.municipality[m])}</td><td>${eur(R.municipality[m], 2)}</td><td>${eur(A[m][0][0])}</td></tr>${rows(m)}</table><br>`).join('') + `<p class="s">${t.thNote}</p>` + srcs([...H.sources, ...R.sources]) +
    `<h2>${t.landHead}</h2><p>${t.landNote}</p>` + ['Sintra', 'Mafra'].map(m => `<table><tr><th>${m}</th>${t.lth.slice(1).map(h => `<th>${h}</th>`).join('')}</tr>${t.bands.map((b, i) => { const r = A[m][i]; return `<tr><td>${b}</td><td>${eur(r[0])}</td><td>${eur(r[1])} ${t.to} ${eur(r[2])}</td><td>${r[3]}</td></tr>`; }).join('')}</table><br>`).join('') + srcs(A.sources);
  $('about').innerHTML = `<h2>${t.srcHead}</h2>` + ['Sintra', 'Mafra'].map(m => { const z = meta.zoning[m]; return `<h3>${m}</h3><p>${t.src(m, {...z, planDate: z.planDate && day(z.planDate)}, num(z.features), day(z.fetched))}</p>`; }).join('') + `<h2>${t.trustHead}</h2>` + t.trust.map(x => `<p>${x.replace('{day}', day(meta.parcels.fetched)).replace('{ranDay}', day(meta.reserves.Mafra.fetched))}</p>`).join('');
  document.querySelectorAll('nav button').forEach(b => { b.textContent = t.tabs[b.dataset.t]; b.setAttribute('aria-selected', b.dataset.t === tab); });
  ['zones', 'changes', 'prices', 'about'].forEach(i => $(i).hidden = i !== tab);
}
document.querySelector('nav').onclick = e => { const k = e.target.dataset.t; if (!k || !zones.length) return; tab = k; mode = k === 'about' ? 'zones' : k; if (picking && mode !== 'zones') pickMode(null); light(null); tabs(); draw(); };
function words() {  // fixed text around the map
  t = window.PDM_TEXT[lang]; document.documentElement.lang = lang; document.title = t.title; $('title').textContent = t.title; $('intro').textContent = canHover ? t.intro : t.introTouch;
  $('draw').textContent = corners ? t.drawDone : t.draw; $('cancel').textContent = t.drawCancel; $('q').placeholder = t.ph; $('q').ariaLabel = t.findLabel; $('go').textContent = t.find; $('mixl').textContent = t.strength; document.querySelectorAll('nav button').forEach(b => { b.textContent = t.tabs[b.dataset.t]; });
  document.querySelectorAll('#lang button').forEach(b => b.setAttribute('aria-pressed', b.dataset.l === lang)); picker(); pickList();
}
$('lang').onclick = e => { const l = e.target.dataset.l; if (!l || l === lang) return; lang = l; store('pdm-lang', l); words(); viewMenu(); if (!zones.length) return; tabs(); draw(); hereKey = null; const s = sel; start(); if (s) $('spot').hidden ? here(s.z, s.p) : spot(s.lat, s.lng, s.drawn); };
function flat(s) { return s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim(); }
$('find').onsubmit = async e => { e.preventDefault(); const q = $('q').value, c = q.match(/(-?\d+\.\d+)\s*[, ]\s*(-?\d+\.\d+)/); $('msg').textContent = '';
  if (!flat(q) || !parishes.length) return;
  $('q').blur();
  if (c) { sheet(false); map.setView([+c[1], +c[2]], 16); spot(+c[1], +c[2]); return; }
  const f = parishes.find(f => flat(f.properties.n).includes(flat(q)));
  if (f) { sheet(false); map.fitBounds([[f.b[1], f.b[0]], [f.b[3], f.b[2]]]); return; }
  const d = await loadPlaces().catch(() => null), hit = d?.names.find(n => flat(n[1]) === flat(q)) || d?.names.find(n => flat(n[1]).includes(flat(q)));
  if (hit) { sheet(false); map.setView([hit[2], hit[3]], 16); return; }
  $('msg').textContent = t.notFound; };

// In the one-file version (scripts/build_single_file.py) the data sits inside the page, compressed.
async function get(n) {
  const e = document.getElementById('file:' + n);
  if (e) { const b = Uint8Array.from(atob(e.textContent), c => c.charCodeAt(0)); return new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).json(); }
  const r = await fetch('data/' + n); if (!r.ok) throw new Error(n + ' ' + r.status); return r.json(); }
(async () => {
  try {
    words(); basemaps(); let done = 0; const step = p => p.then(v => { $('load').textContent = t.loading(++done, 7); return v; });
    const [s, m, p, ...rest] = await Promise.all(['zoning-sintra.json', 'zoning-mafra.json', 'parishes.json', 'prices.json', 'changes.json', 'meta.json', 'plans-sintra.json'].map(n => step(get(n))));
    [prices, changes, meta] = rest; plans = rest[3].features.map(prep); parishes = p.features.map(prep);
    zones = [...s.features.map(f => (f.m = 'Sintra', prep(f))), ...m.features.map(f => (f.m = 'Mafra', prep(f)))];
    zoneLayer = L.geoJSON({type: 'FeatureCollection', features: zones}, {pane: 'zones', interactive: false, style: zoneStyle});
    priceLayer = L.geoJSON(p, {pane: 'zones', interactive: false, style: f => { const v = homePrice(f); return {renderer: zoneDraw, color: '#fff', weight: 1.5, fillColor: v ? steps.find(x => v < x[0])[1] : '#b9bfbb', fillOpacity: .9}; }});
    edges = L.geoJSON(p, {renderer: lineDraw, interactive: false, style: {color: view === 'photo' ? '#e2cff8' : '#222', weight: 1.1, fill: false}}).addTo(map);
    changes.forEach(c => c.points?.forEach(q => L.circleMarker([q[1], q[2]], {pane: 'markerPane', radius: 9, color: '#fff', weight: 3, fillColor: '#6b3fa0', fillOpacity: 1}).bindTooltip(q[0]).addTo(pins)));
    $('plist').innerHTML = parishes.map(f => `<option value="${esc(f.properties.n)}">`).join(''); tabs(); start(); draw(); map.fitBounds(edges.getBounds()); $('load').hidden = true;
  } catch (e) { $('load').textContent = t.loadFail + ' (' + (e.message || e) + ')'; console.error(e); }
})();
}
