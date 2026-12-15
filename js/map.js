'use strict';
/* The map: MapLibre with no base tiles. Streets and curb stretches are drawn from our own data and
   recoloured through feature-state when the time changes, so a time change never re-uploads geometry. */

const COL = { x: '#d42a2f', l: '#7b45d6', m: '#e2a400', g: '#13824a', c: '#2a6fd6' };
const KC = {
  x: 'var(--red)',
  l: 'var(--pur)',
  m: 'var(--amb)',
  p: 'var(--amb)',
  g: 'var(--grn)',
  c: 'var(--gry)',
  u: 'var(--gry)',
};
const SX = ['coalesce', ['feature-state', 's'], ['get', 's']];
const show = { x: 1, l: 1, m: 1, g: 1, c: 1, n: 1 };
const EMPTY = { type: 'FeatureCollection', features: [] };
let streetsFC = null,
  zonesFC = null;

const probe = document.createElement('i');
probe.style.display = 'none';
document.body.appendChild(probe);
function css(v) {
  probe.style.color = `var(${v})`;
  return getComputedStyle(probe).color;
}
const colorExpr = () => ['match', SX, 'x', COL.x, 'l', COL.l, 'm', COL.m, 'g', COL.g, 'c', COL.c, css('--st')];
function opExpr() {
  const hid = Object.keys(show).filter(k => !show[k]);
  return hid.length ? ['match', SX, hid, 0, 1] : 1;
}

/* ---------- legend ---------- */
function legend() {
  const items = [
    ['x', 'No parking', COL.x],
    ['l', 'Loading or special use only', COL.l],
    ['m', 'Paid, permit or time limit', COL.m],
    ['g', 'Free now', COL.g],
  ];
  if (CITY.cleaning) items.push(['c', 'Cleaning route, not now', COL.c]);
  items.push(['n', 'No rule in city data', css('--st')]);
  $('legend').innerHTML = items
    .map(
      ([k, l, c]) =>
        `<button type="button" data-k="${k}" aria-pressed="${show[k] ? 'true' : 'false'}"><i style="background:${c}"></i>${l}</button>`,
    )
    .join('');
}
$('legend').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  show[b.dataset.k] = show[b.dataset.k] ? 0 : 1;
  legend();
  for (const id of ['st', 'zn']) if (S.map && S.map.getLayer(id)) S.map.setPaintProperty(id, 'line-opacity', opExpr());
});

/* ---------- colouring ---------- */
function applyStates(source, fc, keys, changed, full) {
  const src = S.mapReady && S.map.getSource(source);
  if (!fc) return;
  if (full) {
    for (const f of fc.features) f.properties.s = keys[f.id];
    if (src) {
      S.map.removeFeatureState({ source });
      src.setData(fc);
    }
  } else if (src) for (const i of changed) S.map.setFeatureState({ source, id: i }, { s: keys[i] });
}
/** Recolour everything for S.T. full=true re-sends data (first paint), otherwise only changed ids. */
function restyle(full) {
  if (!segs.length) return;
  const p = local(S.T);
  const zc = zoneStates(p),
    sc = segStates(p);
  applyStates('zn', zonesFC, zoneK, zc, full);
  applyStates('st', streetsFC, segK, sc, full);
}

/* ---------- layers ---------- */
function addStreets() {
  if (S.map.getSource('st') || !segs.length) return;
  streetsFC = {
    type: 'FeatureCollection',
    features: segs.map(s => ({
      type: 'Feature',
      id: s.id,
      properties: { s: segK[s.id] || 'n' },
      geometry: { type: 'LineString', coordinates: s.co },
    })),
  };
  S.map.addSource('st', { type: 'geojson', data: streetsFC, tolerance: 0.3, buffer: 32 });
  S.map.addLayer(
    {
      id: 'stc',
      type: 'line',
      source: 'st',
      minzoom: 13,
      filter: ['!=', ['get', 's'], 'n'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': css('--bg'),
        'line-opacity': opExpr(),
        'line-width': ['interpolate', ['linear'], ['zoom'], 13, ['match', SX, 'n', 0, 4], 18, ['match', SX, 'n', 0, 15]],
      },
    },
    'selc',
  );
  S.map.addLayer(
    {
      id: 'st',
      type: 'line',
      source: 'st',
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
        'line-sort-key': ['match', ['get', 's'], 'x', 6, 'l', 5, 'm', 4, 'g', 3, 'c', 2, 1],
      },
      paint: {
        'line-color': colorExpr(),
        'line-opacity': opExpr(),
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          10,
          ['match', SX, 'n', 0.5, 0.9],
          14,
          ['match', SX, 'n', 1.8, 3],
          18,
          ['match', SX, 'n', 6, 10],
        ],
      },
    },
    'selc',
  );
  const l = $('load');
  if (l) l.remove();
  labels();
}
function addZones() {
  if (S.map.getSource('zn') || !D.zones) return;
  zonesFC = {
    type: 'FeatureCollection',
    features: D.zones.map((z, i) => ({
      type: 'Feature',
      id: i,
      properties: { s: zoneK[i] || 'n' },
      geometry: { type: 'LineString', coordinates: z[0] },
    })),
  };
  S.map.addSource('zn', { type: 'geojson', data: zonesFC });
  if (D.sp && D.sp.length) {
    S.map.addSource('sp', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: D.sp.map(z => ({
          type: 'Feature',
          properties: { s: (SPZ[z[0]] || { kind: 'm' }).kind },
          geometry: { type: 'Polygon', coordinates: z[2] },
        })),
      },
    });
    S.map.addLayer(
      {
        id: 'sp',
        type: 'fill',
        source: 'sp',
        minzoom: 15,
        paint: { 'fill-color': ['match', ['get', 's'], 'x', COL.x, 'l', COL.l, COL.m], 'fill-opacity': 0.85 },
      },
      'selc',
    );
  }
  S.map.addLayer(
    {
      id: 'zn',
      type: 'line',
      source: 'zn',
      minzoom: 15.3,
      layout: { 'line-cap': 'butt' },
      paint: {
        'line-color': colorExpr(),
        'line-opacity': opExpr(),
        'line-width': ['interpolate', ['linear'], ['zoom'], 15, 2, 18, 7, 19.5, 12],
      },
    },
    'selc',
  );
}
function setSelection(features) {
  if (S.mapReady) S.map.getSource('sel').setData(features ? { type: 'FeatureCollection', features } : EMPTY);
}
const lineF = co => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: co } });
const pointF = c => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: c } });

function initMap() {
  if (!window.maplibregl) {
    $('load').innerHTML = '<div><b>The map library didn’t load.</b>Try reloading the page.</div>';
    return;
  }
  try {
    S.map = new maplibregl.Map({
      container: 'map',
      style: { version: 8, sources: {}, layers: [{ id: 'bg', type: 'background', paint: { 'background-color': css('--map') } }] },
      center: CITY.center,
      zoom: CITY.zoom,
      minZoom: 9.5,
      maxZoom: 19.5,
      attributionControl: false,
      maxBounds: CITY.bounds,
    });
  } catch (e) {
    $('load').innerHTML = '<div><b>This browser can’t draw the map.</b>It needs WebGL turned on.</div>';
    return;
  }
  const map = S.map;
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-left');
  new ResizeObserver(() => map.resize()).observe($('map'));
  map.on('load', () => {
    map.addSource('sel', { type: 'geojson', data: EMPTY });
    map.addLayer({
      id: 'selc',
      type: 'line',
      source: 'sel',
      filter: ['==', ['geometry-type'], 'LineString'],
      paint: {
        'line-color': css('--ink'),
        'line-width': ['interpolate', ['linear'], ['zoom'], 12, 3, 18, 13],
        'line-opacity': 0.85,
      },
    });
    map.addLayer({
      id: 'selp',
      type: 'circle',
      source: 'sel',
      filter: ['==', ['geometry-type'], 'Point'],
      paint: { 'circle-radius': 8, 'circle-color': '#fff', 'circle-stroke-color': '#15181c', 'circle-stroke-width': 3 },
    });
    S.mapReady = true;
    addStreets();
    if (S.styled) {
      addZones();
      restyle(true);
      garageMarkers();
    }
    document.dispatchEvent(new Event('mapready'));
  });
  map.on('click', e => pick(e.lngLat.lng, e.lngLat.lat, true));
  map.on('moveend', labels);
  map.on('move', () => {
    if (map.getZoom() < 15.2) $('labels').innerHTML = '';
    else labels();
  });
  map.on('zoomend', garageVisibility);
}

/* ---------- garage and lot markers ---------- */
const markers = [];
function garageMarkers() {
  if (markers.length || !D.garages || !S.mapReady) return;
  for (const g of D.garages) {
    const el = document.createElement('button'),
      // the marker shows the shortest stay's price: the 1-hour or per-hour rate, else the first non-monthly rate
      first = g[4].find(r => /1 hour|per hour/i.test(r[0])) || g[4].find(r => !/monthly/i.test(r[0]));
    el.type = 'button';
    el.className = 'gm' + (g[6] === 'l' ? ' l' : '');
    el.innerHTML = '<b>P</b>' + (first ? esc(String(first[1]).replace(/\.00$/, '')) : g[6] === 'g' ? 'Monthly' : '');
    el.setAttribute('aria-label', `${g[0]}, ${g[1]}`);
    el.addEventListener('click', ev => {
      ev.stopPropagation();
      showGarage(g);
    });
    markers.push([new maplibregl.Marker({ element: el }).setLngLat(g[2]).addTo(S.map), el, g]);
  }
  garageVisibility();
}
function garageVisibility() {
  const z = S.map.getZoom();
  for (const [, el, g] of markers) el.style.display = z >= (g[6] === 'g' ? 12.5 : 13.5) ? '' : 'none';
}

/* ---------- street name labels (HTML, longest stretch of each name in view) ---------- */
function labels() {
  const box = $('labels'),
    map = S.map;
  if (!map || map.getZoom() < 15.2) {
    box.innerHTML = '';
    return;
  }
  const b = map.getBounds(),
    seen = new Map(),
    W = map.getCanvas().clientWidth,
    H = map.getCanvas().clientHeight;
  for (let i = Math.floor(b.getWest() / 0.004); i <= Math.floor(b.getEast() / 0.004); i++)
    for (let j = Math.floor(b.getSouth() / 0.004); j <= Math.floor(b.getNorth() / 0.004); j++)
      for (const s of grid.get(i + ',' + j) || []) {
        const a = s.co[0],
          z = s.co[s.co.length - 1],
          m = [(a[0] + z[0]) / 2, (a[1] + z[1]) / 2];
        if (!b.contains(m)) continue;
        const pa = map.project(a),
          pz = map.project(z),
          len = Math.hypot(pz.x - pa.x, pz.y - pa.y),
          pm = map.project(m);
        if (pm.x < 30 || pm.y < 30 || pm.x > W - 30 || pm.y > H - 30) continue;
        const prev = seen.get(s.nameId);
        if (!prev || len > prev.len)
          seen.set(s.nameId, { len, pm, ang: (Math.atan2(pz.y - pa.y, pz.x - pa.x) * 180) / Math.PI, n: D.names[s.nameId] });
      }
  box.innerHTML = [...seen.values()]
    .sort((x, y) => y.len - x.len)
    .slice(0, 30)
    .filter(v => v.len >= 90)
    .map(v => {
      let an = v.ang;
      if (an > 90) an -= 180;
      if (an < -90) an += 180;
      return `<div class="lbl" style="transform:translate(${v.pm.x}px,${v.pm.y}px) translate(-50%,-50%) rotate(${an}deg)">${esc(title(v.n))}</div>`;
    })
    .join('');
}

function retheme() {
  if (!S.mapReady) return;
  S.map.setPaintProperty('bg', 'background-color', css('--map'));
  for (const id of ['st', 'zn']) if (S.map.getLayer(id)) S.map.setPaintProperty(id, 'line-color', colorExpr());
  if (S.map.getLayer('stc')) S.map.setPaintProperty('stc', 'line-color', css('--bg'));
  S.map.setPaintProperty('selc', 'line-color', css('--ink'));
  legend();
}
new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);

/* ---------- picking a curb ---------- */
function nearSeg(lng, lat, maxm) {
  const gx = Math.floor(lng / 0.004),
    gy = Math.floor(lat / 0.004);
  let best = null;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const s of grid.get(gx + i + ',' + (gy + j)) || []) {
        const co = s.co;
        for (let k = 0; k < co.length - 1; k++) {
          const ax = (co[k][0] - lng) * K,
            ay = (co[k][1] - lat) * M,
            dx = (co[k + 1][0] - lng) * K - ax,
            dy = (co[k + 1][1] - lat) * M - ay;
          const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1e-9))),
            d = Math.hypot(ax + t * dx, ay + t * dy);
          if (d <= maxm && (!best || d < best.d))
            best = { s, d, side: dx * (-ay - t * dy) - dy * (-ax - t * dx) > 0 ? 'L' : 'R' };
        }
      }
  return best;
}
function nearZone(lng, lat, s, side) {
  const gx = Math.floor(lng / 0.002),
    gy = Math.floor(lat / 0.002);
  let best = null;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const zi of zgrid.get(gx + i + ',' + (gy + j)) || []) {
        const z = D.zones[zi];
        if (z[2] !== s.id || z[3] !== side) continue;
        const d = dist(lng, lat, z[0]);
        if (d <= 18 && (!best || d < best.d)) best = { zi, d };
      }
  return best ? D.zones[best.zi] : null;
}
function nearSp(lng, lat, s, side) {
  let best = null;
  for (const z of D.sp || []) {
    if (z[3] !== s.id || z[4] !== side) continue;
    const r = z[2][0],
      d = inPoly(lng, lat, r) ? 0 : dist(lng, lat, r);
    if (d <= 10 && (!best || d < best.d)) best = { z, d };
  }
  return best ? best.z : null;
}
function pick(lng, lat, tap) {
  if (!segs.length) return;
  const n = nearSeg(lng, lat, tap ? 45 : 120);
  if (!n) {
    toast('No street right there. Tap closer to a street line.');
    return;
  }
  pickCurb(n.s, n.side, lng, lat);
}
async function pickCurb(s, side, lng, lat) {
  S.back = null;
  if (!D.zones || !D.fetched) {
    openSheet();
    $('panel').innerHTML = '<div class="where">Loading this block’s rules…</div>';
    await allReady();
  }
  S.sel = curbCtx(s, side, nearZone(lng, lat, s, side), lng, lat);
  renderCurb();
}
