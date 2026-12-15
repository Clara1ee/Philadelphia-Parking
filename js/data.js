'use strict';
/* Loads the city's four data files progressively and builds lookup indexes.
   geo.json (streets) draws the map; rules.json colours it; zones.json adds sign-level curbs;
   details.json adds addresses and closure permits. index.html starts the downloads early (window.__pf). */

const D = {}; // the city's data
const segs = []; // street segments, see engine.js for the layout
const grid = new Map(); // 0.004° cells -> segments
const zgrid = new Map(); // 0.002° cells -> zone indexes
const zside = new Map(); // segment index + side -> zone indexes
const S = {
  T: new Date(),
  live: true,
  snowOn: !!LS.get('pp-snow') && CITY.snow,
  sel: null,
  back: null,
  map: null,
  mapReady: false,
  styled: false,
};

/** A street segment. Rules and addresses are filled in as rules.json and details.json arrive. */
const newSegment = (id, nameId, cls) => ({
  id, // index in geo.json, also the map feature id
  nameId, // index into D.names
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

const cellAdd = (g, k, v) => {
  let a = g.get(k);
  if (!a) g.set(k, (a = []));
  if (a[a.length - 1] !== v) a.push(v);
};
const fetchJSON = f =>
  ((window.__pf && window.__pf[f]) || fetch(`data/${CITY.id}/${f}`)).then(r => {
    if (!r.ok) throw new Error(f);
    return r.json();
  });

const load = {};
load.geo = fetchJSON('geo.json').then(g => {
  D.names = g.names;
  g.g.forEach(([name, cls, flat], i) => {
    const s = newSegment(i, name, cls),
      co = [];
    for (let k = 0, x = 0, y = 0; k < flat.length; k += 2) {
      x += flat[k];
      y += flat[k + 1];
      co.push([x / 1e5, y / 1e5]);
    }
    s.co = co;
    segs.push(s);
    for (const [px, py] of co) cellAdd(grid, Math.floor(px / 0.004) + ',' + Math.floor(py / 0.004), s);
  });
});
load.rules = Promise.all([load.geo, fetchJSON('rules.json')]).then(([, R]) => {
  D.times = R.times;
  D.garages = R.garages;
  for (const [i, perm, clean, snow, meters, F] of R.r) {
    const s = segs[i];
    s.permit = perm;
    s.clean = clean;
    s.snow = snow;
    s.meters = meters;
    if (F && !s.closures) s.closures = F.map(x => ['F', x[0], x[1]]);
  }
});
load.zones = Promise.all([load.rules, fetchJSON('zones.json')]).then(([, Z]) => {
  Object.assign(D, Z);
  D.zones.forEach((z, i) => {
    for (const [px, py] of z[0]) cellAdd(zgrid, Math.floor(px / 0.002) + ',' + Math.floor(py / 0.002), i);
    if (z[2] >= 0) {
      const k = z[2] + z[3];
      let a = zside.get(k);
      if (!a) zside.set(k, (a = []));
      a.push(i);
    }
    z.len = lineLen(z[0]);
  });
});
load.details = Promise.all([load.rules, fetchJSON('details.json')]).then(([, X]) => {
  D.fetched = X.fetched;
  X.addr.forEach((a, i) => {
    const s = segs[i];
    s.lf = a[0];
    s.lt = a[1];
    s.rf = a[2];
    s.rt = a[3];
  });
  for (const k in X.clos) segs[+k].closures = X.clos[k];
});
const allReady = () => Promise.all([load.rules, load.zones, load.details]);

/* ---------- colour state for every street and curb stretch at time S.T ---------- */
const segK = [],
  zoneK = [];
const mapK = k => (k === 'u' || k === 'c' ? 'n' : k === 'p' ? 'm' : k);

function zoneCtx(i) {
  const z = D.zones[i];
  if (z[2] < 0) return null;
  const s = segs[z[2]],
    m = mid(z[0]);
  return {
    s,
    side: z[3],
    cmp: z[4],
    zone: z,
    meters: s.meters ? s.meters[z[4]] || null : null,
    perm: s.permit,
    inCore: inPoly(m[0], m[1], D.core),
    inArea: inPoly(m[0], m[1], D.area),
  };
}
/** Recompute curb-stretch colours. Returns indexes that changed. */
function zoneStates(p) {
  const ch = [];
  if (!D.zones) return ch;
  D.zones.forEach((z, i) => {
    if (z.ctx === undefined) z.ctx = zoneCtx(i);
    const k = z.ctx ? mapK(stateAt(z.ctx, S.T, p).kind) : 'n';
    if (k !== zoneK[i]) {
      zoneK[i] = k;
      ch.push(i);
    }
  });
  return ch;
}
/** A street's colour: from its curb stretches when it has them (the state covering most curb length),
    otherwise the most restrictive side from street-level rules. */
function segState(s, p) {
  const zl = (zside.get(s.id + 'L') || []).concat(zside.get(s.id + 'R') || []);
  if (zl.length) {
    const len = {};
    for (const i of zl) len[zoneK[i]] = (len[zoneK[i]] || 0) + D.zones[i].len;
    return Object.keys(len).reduce((a, b) => (len[a] >= len[b] ? a : b));
  }
  if (!s.permit && !s.clean && !s.snow && !s.meters && !s.closures && !NOPARK.has(s.cls)) return 'n';
  let best = null;
  for (const side of ['L', 'R']) {
    const cmp = sideCmp(s, side),
      state = stateAt({ s, side, meters: s.meters ? s.meters[cmp] || null : null, perm: s.permit }, S.T, p);
    if (!best || RANK[state.kind] > RANK[best.kind]) best = state;
  }
  let k = best.kind;
  if ((k === 'u' || k === 'c') && s.permit) k = 'p';
  return mapK(k);
}
function segStates(p) {
  const ch = [];
  for (const s of segs) {
    const k = segState(s, p);
    if (k !== segK[s.id]) {
      segK[s.id] = k;
      ch.push(s.id);
    }
  }
  return ch;
}
