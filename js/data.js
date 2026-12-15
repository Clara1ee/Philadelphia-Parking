'use strict';
/* Loads the city's four data files progressively and builds lookup indexes.
   geo.json (streets) draws the map; rules.json colours it; zones.json adds sign-level curbs;
   details.json adds addresses and closure permits. index.html starts the downloads early (window.__pf). */

const cityData = {}; // the city's data
const segments = []; // street segments, see engine.js for the layout
const segmentGrid = new Map(); // 0.004° cells -> segments
const zoneGrid = new Map(); // 0.002° cells -> zone indexes
const zonesBySide = new Map(); // segment index + side -> zone indexes
const appState = {
  T: new Date(),
  live: true,
  snowOn: !!storage.get('pp-snow') && CITY.snow,
  sel: null,
  back: null,
  map: null,
  mapReady: false,
  styled: false,
};

/** A street segment. Rules and addresses are filled in as rules.json and details.json arrive. */
const newSegment = (id, nameId, cls) => ({
  id, // index in geo.json, also the map feature id
  nameId, // index into cityData.names
  cls, // road class (NOPARK classes never allow parking)
  lf: 0,
  lt: 0,
  rf: 0,
  rt: 0, // address range, left side from/to and right side from/to
  permit: 0, // [district or area, sides, ...] or 0
  clean: 0, // street cleaning [even-side weekday, odd-side weekday, times index, ...] or 0
  snow: 0, // 1 on a snow emergency route
  meters: 0, // { N|S|E|W: [[dayMask, start, end, limitMin, cents, label?]] } or 0
  closures: 0, // [[type, startMs, endMs, permitNo, purpose, permitType]] or 0
  co: null, // [[lng, lat], ...]
});

const cellAdd = (cells, cell, item) => {
  let list = cells.get(cell);
  if (!list) cells.set(cell, (list = []));
  if (list[list.length - 1] !== item) list.push(item);
};
const fetchJSON = file =>
  ((window.__pf && window.__pf[file]) || fetch(`data/${CITY.id}/${file}`)).then(response => {
    if (!response.ok) throw new Error(file);
    return response.json();
  });

const load = {};
load.geo = fetchJSON('geo.json').then(geo => {
  cityData.names = geo.names;
  geo.g.forEach(([name, cls, flat], i) => {
    const segment = newSegment(i, name, cls),
      line = [];
    for (let k = 0, x = 0, y = 0; k < flat.length; k += 2) {
      x += flat[k];
      y += flat[k + 1];
      line.push([x / 1e5, y / 1e5]);
    }
    segment.co = line;
    segments.push(segment);
    for (const [lng, lat] of line) cellAdd(segmentGrid, Math.floor(lng / 0.004) + ',' + Math.floor(lat / 0.004), segment);
  });
});
load.rules = Promise.all([load.geo, fetchJSON('rules.json')]).then(([, rules]) => {
  cityData.times = rules.times;
  cityData.garages = rules.garages;
  for (const [i, perm, clean, snow, meters, fullClosures] of rules.r) {
    const segment = segments[i];
    segment.permit = perm;
    segment.clean = clean;
    segment.snow = snow;
    segment.meters = meters;
    if (fullClosures && !segment.closures) segment.closures = fullClosures.map(x => ['F', x[0], x[1]]);
  }
});
load.zones = Promise.all([load.rules, fetchJSON('zones.json')]).then(([, zones]) => {
  Object.assign(cityData, zones);
  cityData.zones.forEach((zone, i) => {
    for (const [lng, lat] of zone[0]) cellAdd(zoneGrid, Math.floor(lng / 0.002) + ',' + Math.floor(lat / 0.002), i);
    if (zone[2] >= 0) {
      const sideKey = zone[2] + zone[3];
      let list = zonesBySide.get(sideKey);
      if (!list) zonesBySide.set(sideKey, (list = []));
      list.push(i);
    }
    zone.len = lineLen(zone[0]);
  });
});
load.details = Promise.all([load.rules, fetchJSON('details.json')]).then(([, details]) => {
  cityData.fetched = details.fetched;
  details.addr.forEach((range, i) => {
    const segment = segments[i];
    segment.lf = range[0];
    segment.lt = range[1];
    segment.rf = range[2];
    segment.rt = range[3];
  });
  for (const segmentId in details.clos) segments[+segmentId].closures = details.clos[segmentId];
});
const allReady = () => Promise.all([load.rules, load.zones, load.details]);

/* ---------- colour state for every street and curb stretch at time appState.T ---------- */
const segmentKind = [],
  zoneKind = [];
const mapKind = kind => (kind === 'u' || kind === 'c' ? 'n' : kind === 'p' ? 'm' : kind);

function zoneCtx(i) {
  const zone = cityData.zones[i];
  if (zone[2] < 0) return null;
  const segment = segments[zone[2]],
    middle = midpoint(zone[0]);
  return {
    s: segment,
    side: zone[3],
    cmp: zone[4],
    zone: zone,
    meters: segment.meters ? segment.meters[zone[4]] || null : null,
    perm: segment.permit,
    inCore: insidePolygon(middle[0], middle[1], cityData.core),
    inArea: insidePolygon(middle[0], middle[1], cityData.area),
  };
}
/** Recompute curb-stretch colours. Returns indexes that changed. */
function zoneStates(clock) {
  const changed = [];
  if (!cityData.zones) return changed;
  cityData.zones.forEach((zone, i) => {
    if (zone.ctx === undefined) zone.ctx = zoneCtx(i);
    const kind = zone.ctx ? mapKind(stateAt(zone.ctx, appState.T, clock).kind) : 'n';
    if (kind !== zoneKind[i]) {
      zoneKind[i] = kind;
      changed.push(i);
    }
  });
  return changed;
}
/** A street's colour: from its curb stretches when it has them (the state covering most curb length),
    otherwise the most restrictive side from street-level rules. */
function segState(segment, clock) {
  const zoneIds = (zonesBySide.get(segment.id + 'L') || []).concat(zonesBySide.get(segment.id + 'R') || []);
  if (zoneIds.length) {
    const len = {};
    for (const i of zoneIds) len[zoneKind[i]] = (len[zoneKind[i]] || 0) + cityData.zones[i].len;
    return Object.keys(len).reduce((kindA, kindB) => (len[kindA] >= len[kindB] ? kindA : kindB));
  }
  if (!segment.permit && !segment.clean && !segment.snow && !segment.meters && !segment.closures && !NOPARK.has(segment.cls))
    return 'n';
  let best = null;
  for (const side of ['L', 'R']) {
    const cmp = sideCmp(segment, side),
      state = stateAt(
        { s: segment, side, meters: segment.meters ? segment.meters[cmp] || null : null, perm: segment.permit },
        appState.T,
        clock,
      );
    if (!best || KIND_RANK[state.kind] > KIND_RANK[best.kind]) best = state;
  }
  let kind = best.kind;
  if ((kind === 'u' || kind === 'c') && segment.permit) kind = 'p';
  return mapKind(kind);
}
function segStates(clock) {
  const changed = [];
  for (const segment of segments) {
    const kind = segState(segment, clock);
    if (kind !== segmentKind[segment.id]) {
      segmentKind[segment.id] = kind;
      changed.push(segment.id);
    }
  }
  return changed;
}
