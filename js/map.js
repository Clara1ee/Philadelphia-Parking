'use strict';
/* The map: MapLibre with no base tiles. Streets and curb stretches are drawn from our own data and
   recoloured through feature-state when the time changes, so a time change never re-uploads geometry. */

const KIND_MAP_COLOR = { x: '#d42a2f', l: '#7b45d6', m: '#e2a400', g: '#13824a', c: '#2a6fd6' };
const KIND_CSS_COLOR = {
  x: 'var(--red)',
  l: 'var(--pur)',
  m: 'var(--amb)',
  p: 'var(--amb)',
  g: 'var(--grn)',
  c: 'var(--gry)',
  u: 'var(--gry)',
};
const MAP_STATE_EXPR = ['coalesce', ['feature-state', 's'], ['get', 's']];
const show = { x: 1, l: 1, m: 1, g: 1, c: 1, n: 1 };
const EMPTY = { type: 'FeatureCollection', features: [] };
let streetsFC = null,
  zonesFC = null;

const probe = document.createElement('i');
probe.style.display = 'none';
document.body.appendChild(probe);
function cssVar(name) {
  probe.style.color = `var(${name})`;
  return getComputedStyle(probe).color;
}
const colorExpr = () => [
  'match',
  MAP_STATE_EXPR,
  'x',
  KIND_MAP_COLOR.x,
  'l',
  KIND_MAP_COLOR.l,
  'm',
  KIND_MAP_COLOR.m,
  'g',
  KIND_MAP_COLOR.g,
  'c',
  KIND_MAP_COLOR.c,
  cssVar('--st'),
];
function opExpr() {
  const hid = Object.keys(show).filter(kind => !show[kind]);
  return hid.length ? ['match', MAP_STATE_EXPR, hid, 0, 1] : 1;
}

/* ---------- legend ---------- */
function legend() {
  const items = [
    ['x', 'No parking', KIND_MAP_COLOR.x],
    ['l', 'Loading or special use only', KIND_MAP_COLOR.l],
    ['m', 'Paid, permit or time limit', KIND_MAP_COLOR.m],
    ['g', 'Free now', KIND_MAP_COLOR.g],
  ];
  if (CITY.cleaning) items.push(['c', 'Cleaning route, not now', KIND_MAP_COLOR.c]);
  items.push(['n', 'No rule in city data', cssVar('--st')]);
  $('legend').innerHTML = items
    .map(
      ([kind, label, color]) =>
        `<button type="button" data-k="${kind}" aria-pressed="${show[kind] ? 'true' : 'false'}"><i style="background:${color}"></i>${label}</button>`,
    )
    .join('');
}
$('legend').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  show[button.dataset.k] = show[button.dataset.k] ? 0 : 1;
  legend();
  for (const id of ['st', 'zn'])
    if (appState.map && appState.map.getLayer(id)) appState.map.setPaintProperty(id, 'line-opacity', opExpr());
});

/* ---------- colouring ---------- */
function applyStates(source, collection, keys, changed, full) {
  const src = appState.mapReady && appState.map.getSource(source);
  if (!collection) return;
  if (full) {
    for (const feature of collection.features) feature.properties.s = keys[feature.id];
    if (src) {
      appState.map.removeFeatureState({ source });
      src.setData(collection);
    }
  } else if (src) for (const i of changed) appState.map.setFeatureState({ source, id: i }, { s: keys[i] });
}
/** Recolour everything for appState.T. full=true re-sends data (first paint), otherwise only changed ids. */
function restyle(full) {
  if (!segments.length) return;
  const clock = cityClock(appState.T);
  const zoneChanges = zoneStates(clock),
    segmentChanges = segStates(clock);
  applyStates('zn', zonesFC, zoneKind, zoneChanges, full);
  applyStates('st', streetsFC, segmentKind, segmentChanges, full);
}

/* ---------- layers ---------- */
function addStreets() {
  if (appState.map.getSource('st') || !segments.length) return;
  streetsFC = {
    type: 'FeatureCollection',
    features: segments.map(segment => ({
      type: 'Feature',
      id: segment.id,
      properties: { s: segmentKind[segment.id] || 'n' },
      geometry: { type: 'LineString', coordinates: segment.co },
    })),
  };
  appState.map.addSource('st', { type: 'geojson', data: streetsFC, tolerance: 0.3, buffer: 32 });
  appState.map.addLayer(
    {
      id: 'stc',
      type: 'line',
      source: 'st',
      minzoom: 13,
      filter: ['!=', ['get', 's'], 'n'],
      layout: { 'line-cap': 'round', 'line-join': 'round' },
      paint: {
        'line-color': cssVar('--bg'),
        'line-opacity': opExpr(),
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          13,
          ['match', MAP_STATE_EXPR, 'n', 0, 4],
          18,
          ['match', MAP_STATE_EXPR, 'n', 0, 15],
        ],
      },
    },
    'selc',
  );
  appState.map.addLayer(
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
          ['match', MAP_STATE_EXPR, 'n', 0.5, 0.9],
          14,
          ['match', MAP_STATE_EXPR, 'n', 1.8, 3],
          18,
          ['match', MAP_STATE_EXPR, 'n', 6, 10],
        ],
      },
    },
    'selc',
  );
  const loading = $('load');
  if (loading) loading.remove();
  labels();
}
function addZones() {
  if (appState.map.getSource('zn') || !cityData.zones) return;
  zonesFC = {
    type: 'FeatureCollection',
    features: cityData.zones.map((zone, i) => ({
      type: 'Feature',
      id: i,
      properties: { s: zoneKind[i] || 'n' },
      geometry: { type: 'LineString', coordinates: zone[0] },
    })),
  };
  appState.map.addSource('zn', { type: 'geojson', data: zonesFC });
  if (cityData.sp && cityData.sp.length) {
    appState.map.addSource('sp', {
      type: 'geojson',
      data: {
        type: 'FeatureCollection',
        features: cityData.sp.map(spruceZone => ({
          type: 'Feature',
          properties: { s: (SPRUCE_PINE_ZONES[spruceZone[0]] || { kind: 'm' }).kind },
          geometry: { type: 'Polygon', coordinates: spruceZone[2] },
        })),
      },
    });
    appState.map.addLayer(
      {
        id: 'sp',
        type: 'fill',
        source: 'sp',
        minzoom: 15,
        paint: {
          'fill-color': ['match', ['get', 's'], 'x', KIND_MAP_COLOR.x, 'l', KIND_MAP_COLOR.l, KIND_MAP_COLOR.m],
          'fill-opacity': 0.85,
        },
      },
      'selc',
    );
  }
  appState.map.addLayer(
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
  if (appState.mapReady) appState.map.getSource('sel').setData(features ? { type: 'FeatureCollection', features } : EMPTY);
}
const lineFeature = line => ({ type: 'Feature', properties: {}, geometry: { type: 'LineString', coordinates: line } });
const pointFeature = point => ({ type: 'Feature', properties: {}, geometry: { type: 'Point', coordinates: point } });

function initMap() {
  if (!window.maplibregl) {
    $('load').innerHTML = '<div><b>The map library didn’t load.</b>Try reloading the page.</div>';
    return;
  }
  try {
    appState.map = new maplibregl.Map({
      container: 'map',
      style: {
        version: 8,
        sources: {},
        layers: [{ id: 'bg', type: 'background', paint: { 'background-color': cssVar('--map') } }],
      },
      center: CITY.center,
      zoom: CITY.zoom,
      minZoom: 9.5,
      maxZoom: 19.5,
      attributionControl: false,
      maxBounds: CITY.bounds,
      // Show new detail as soon as it is ready instead of cross-fading it in for 300 ms after every zoom.
      fadeDuration: 0,
      // iPhones draw at 3x. 2x looks the same for these lines and is a much smaller canvas to repaint.
      pixelRatio: Math.min(window.devicePixelRatio || 1, 2),
    });
  } catch (error) {
    $('load').innerHTML = '<div><b>This browser can’t draw the map.</b>It needs WebGL turned on.</div>';
    return;
  }
  const map = appState.map;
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
        'line-color': cssVar('--ink'),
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
    appState.mapReady = true;
    addStreets();
    if (appState.styled) {
      addZones();
      restyle(true);
      garageMarkers();
    }
    document.dispatchEvent(new Event('mapready'));
  });
  map.on('click', event => pick(event.lngLat.lng, event.lngLat.lat, true));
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
  if (markers.length || !cityData.garages || !appState.mapReady) return;
  for (const garage of cityData.garages) {
    const marker = document.createElement('button'),
      // the marker shows the shortest stay's price: the 1-hour or per-hour rate, else the first non-monthly rate
      first = garage[4].find(row => /1 hour|per hour/i.test(row[0])) || garage[4].find(row => !/monthly/i.test(row[0]));
    marker.type = 'button';
    marker.className = 'gm' + (garage[6] === 'l' ? ' l' : '');
    marker.innerHTML =
      '<b>P</b>' + (first ? escapeHtml(String(first[1]).replace(/\.00$/, '')) : garage[6] === 'g' ? 'Monthly' : '');
    marker.setAttribute('aria-label', `${garage[0]}, ${garage[1]}`);
    marker.addEventListener('click', event => {
      event.stopPropagation();
      showGarage(garage);
    });
    markers.push([new maplibregl.Marker({ element: marker }).setLngLat(garage[2]).addTo(appState.map), marker, garage]);
  }
  garageVisibility();
}
function garageVisibility() {
  const zoom = appState.map.getZoom();
  for (const [, marker, garage] of markers) marker.style.display = zoom >= (garage[6] === 'g' ? 12.5 : 13.5) ? '' : 'none';
}

/* ---------- street name labels (HTML, longest stretch of each name in view) ---------- */
function labels() {
  const box = $('labels'),
    map = appState.map;
  if (!map || map.getZoom() < 15.2) {
    box.innerHTML = '';
    return;
  }
  const bounds = map.getBounds(),
    seen = new Map(),
    width = map.getCanvas().clientWidth,
    height = map.getCanvas().clientHeight;
  for (let i = Math.floor(bounds.getWest() / 0.004); i <= Math.floor(bounds.getEast() / 0.004); i++)
    for (let j = Math.floor(bounds.getSouth() / 0.004); j <= Math.floor(bounds.getNorth() / 0.004); j++)
      for (const segment of segmentGrid.get(i + ',' + j) || []) {
        const start = segment.co[0],
          end = segment.co[segment.co.length - 1],
          middle = [(start[0] + end[0]) / 2, (start[1] + end[1]) / 2];
        if (!bounds.contains(middle)) continue;
        const startPx = map.project(start),
          endPx = map.project(end),
          len = Math.hypot(endPx.x - startPx.x, endPx.y - startPx.y),
          middlePx = map.project(middle);
        if (middlePx.x < 30 || middlePx.y < 30 || middlePx.x > width - 30 || middlePx.y > height - 30) continue;
        const prev = seen.get(segment.nameId);
        if (!prev || len > prev.len)
          seen.set(segment.nameId, {
            len,
            pm: middlePx,
            ang: (Math.atan2(endPx.y - startPx.y, endPx.x - startPx.x) * 180) / Math.PI,
            n: cityData.names[segment.nameId],
          });
      }
  box.innerHTML = [...seen.values()]
    .sort((x, y) => y.len - x.len)
    .slice(0, 30)
    .filter(label => label.len >= 90)
    .map(label => {
      let angle = label.ang;
      if (angle > 90) angle -= 180;
      if (angle < -90) angle += 180;
      return `<div class="lbl" style="transform:translate(${label.pm.x}px,${label.pm.y}px) translate(-50%,-50%) rotate(${angle}deg)">${escapeHtml(titleCase(label.n))}</div>`;
    })
    .join('');
}

function retheme() {
  if (!appState.mapReady) return;
  appState.map.setPaintProperty('bg', 'background-color', cssVar('--map'));
  for (const id of ['st', 'zn']) if (appState.map.getLayer(id)) appState.map.setPaintProperty(id, 'line-color', colorExpr());
  if (appState.map.getLayer('stc')) appState.map.setPaintProperty('stc', 'line-color', cssVar('--bg'));
  appState.map.setPaintProperty('selc', 'line-color', cssVar('--ink'));
  legend();
}
new MutationObserver(retheme).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', retheme);

/* ---------- picking a curb ---------- */
function nearSeg(lng, lat, maxm) {
  const cellX = Math.floor(lng / 0.004),
    cellY = Math.floor(lat / 0.004);
  let best = null;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const segment of segmentGrid.get(cellX + i + ',' + (cellY + j)) || []) {
        const line = segment.co;
        for (let k = 0; k < line.length - 1; k++) {
          const ax = (line[k][0] - lng) * METERS_PER_DEG_LNG,
            ay = (line[k][1] - lat) * METERS_PER_DEG_LAT,
            dx = (line[k + 1][0] - lng) * METERS_PER_DEG_LNG - ax,
            dy = (line[k + 1][1] - lat) * METERS_PER_DEG_LAT - ay;
          const along = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1e-9))),
            distance = Math.hypot(ax + along * dx, ay + along * dy);
          if (distance <= maxm && (!best || distance < best.d))
            best = { s: segment, d: distance, side: dx * (-ay - along * dy) - dy * (-ax - along * dx) > 0 ? 'L' : 'R' };
        }
      }
  return best;
}
function nearZone(lng, lat, segment, side) {
  const cellX = Math.floor(lng / 0.002),
    cellY = Math.floor(lat / 0.002);
  let best = null;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const zoneId of zoneGrid.get(cellX + i + ',' + (cellY + j)) || []) {
        const zone = cityData.zones[zoneId];
        if (zone[2] !== segment.id || zone[3] !== side) continue;
        const distance = distanceToLine(lng, lat, zone[0]);
        if (distance <= 18 && (!best || distance < best.d)) best = { zi: zoneId, d: distance };
      }
  return best ? cityData.zones[best.zi] : null;
}
function nearSp(lng, lat, segment, side) {
  let best = null;
  for (const spruceZone of cityData.sp || []) {
    if (spruceZone[3] !== segment.id || spruceZone[4] !== side) continue;
    const ring = spruceZone[2][0],
      distance = insidePolygon(lng, lat, ring) ? 0 : distanceToLine(lng, lat, ring);
    if (distance <= 10 && (!best || distance < best.d)) best = { z: spruceZone, d: distance };
  }
  return best ? best.z : null;
}
function pick(lng, lat, tap) {
  if (!segments.length) return;
  const nearest = nearSeg(lng, lat, tap ? 45 : 120);
  if (!nearest) {
    toast('No street right there. Tap closer to a street line.');
    return;
  }
  pickCurb(nearest.s, nearest.side, lng, lat);
}
async function pickCurb(segment, side, lng, lat) {
  appState.back = null;
  if (!cityData.zones || !cityData.fetched) {
    openSheet();
    $('panel').innerHTML = '<div class="where">Loading this block’s rules…</div>';
    await allReady();
  }
  appState.sel = curbCtx(segment, side, nearZone(lng, lat, segment, side), lng, lat);
  renderCurb();
}
