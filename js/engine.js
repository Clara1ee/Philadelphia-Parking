'use strict';
/* Rules engine: given a curb and a time, what may a regular car do there?

   A curb context (ctx) is { s: segment, side: 'L'|'R', cmp: compass, zone?, spz?, meters?, perm?, inCore?, inArea? }.
   stateAt(ctx, date) returns { k, t, rate? } where k is one of
     x no parking · l loading or special use only · m paid or time-limited · p permit area
     g free · c cleaning route, not now · u no rule in city data
   Segment layout (data/<city>/*.json, see build/README.md):
     s[0] index, s[1] name index, s[2..5] address ranges (left lo/hi, right lo/hi), s[6] road class,
     s[7] permit, s[8] street cleaning, s[9] snow route, s[11] meters by compass side, s[12] closures, s.co coords. */

const RANK = { x: 6, l: 5, m: 4, p: 4, g: 3, c: 2, u: 1 };

const UC = {
  'loading': 'Loading only', 'passenger loading': 'Passenger pickup and drop-off only', 'valet parking': 'Valet only',
  'truck loading': 'Truck loading only', 'paid loading': 'Paid loading only', 'hotel loading': 'Hotel loading only',
  'taxi': 'Taxi stand', 'motorcycle parking': 'Motorcycles only', 'special user': 'Reserved for permitted vehicles',
  'accessible parking': 'Accessible parking only (placard or plate)', 'ev parking': 'EV charging only', 'bus zone': 'Bus stop',
  'driveway': 'Driveway', 'curb cut': 'Curb cut', 'fire hydrant': 'Fire hydrant', 'bicycle infrastructure': 'Bike lane or bike parking',
  'authorized vehicles only': 'Authorized vehicles only', 'no truck parking': 'No truck parking', 'commercial': 'Commercial vehicles only',
  'street cleaning': 'street cleaning', 'rush hour': 'rush hour',
};

/* Spruce and Pine curb polygons (Philadelphia) carry a description but no hours. */
const SPZ = {
  'No Stopping Anytime': { k: 'x', t: 'No stopping anytime' }, 'Loading Only': { k: 'l', t: 'Loading only (hours not in the data)' },
  'Bus Zone': { k: 'x', t: 'Bus stop' }, 'Curb Cut': { k: 'x', t: 'Curb cut' }, 'Consul': { k: 'l', t: 'Consular vehicles only' },
  'Handicap': { k: 'l', t: 'Accessible parking only' }, 'Electric': { k: 'l', t: 'EV charging only' }, 'Valet': { k: 'l', t: 'Valet only (hours not in the data)' },
};

/** One sign rule [activity, userClass, maxStayMin, suspendFlag] -> state. */
function ruleState(r) {
  const [a, uc, ms] = r, lim = ms ? `, ${dur(ms)} limit` : '';
  if (a === 'parking') {
    if (uc === 'metered') return { k: 'm', t: `Metered parking${lim}`, metered: true };
    if (!uc || uc === 'car') return ms ? { k: 'm', t: `Parking${lim}` } : { k: 'g', t: 'Parking, no time limit' };
    return { k: 'l', t: (UC[uc] || uc) + lim };
  }
  if (a === 'undesignated') return { k: 'g', t: 'No posted restriction' };
  if (a === 'standing') return { k: 'l', t: (UC[uc] || 'Standing only') + lim };
  if (/^no /.test(a)) {
    if (uc === 'accessible parking') return { k: 'l', t: UC[uc] + lim };
    if (uc === 'ev parking') return { k: 'l', t: UC[uc] };
    if (uc === 'no truck parking') return { k: 'g', t: 'Parking (no trucks)' };
    const what = { 'no stopping': 'No stopping', 'no standing': 'No standing', 'no parking': 'No parking' }[a] || 'No parking';
    if (uc === 'street cleaning' || uc === 'rush hour') return { k: 'x', t: `${what}: ${UC[uc]}` };
    return { k: 'x', t: uc && UC[uc] ? `${what}: ${UC[uc].toLowerCase()}` : what };
  }
  return { k: 'u', t: a };
}

const spanOn = (sp, p, m) => (sp[0] >> p.wd & 1) && m >= sp[1] && m < sp[2];

/** The highest-priority sign policy of a zone that is in force at p (skipping suspended ones). */
function zonePolicy(z, p) {
  const m = minutes(p); let best = null;
  for (const pi of z[1]) {
    const P = D.pol[pi], flag = P[2][0][3];
    if (flag && CITY.suspended(flag, p)) continue;
    if (P[1].some(sp => spanOn(sp, p, m)) && (!best || P[0] < best[0])) best = P;
  }
  return best;
}
function meterAt(bands, p) { const m = minutes(p); return bands.find(b => spanOn(b, p, m)) || null }
function closureAt(s, ms) { if (!s[12]) return null; let r = null; for (const c of s[12]) if (c[1] <= ms && ms <= c[2] && (!r || c[0] === 'F')) r = c; return r }
function cleanDay(s, side) { if (!s[8]) return 0; const even = side === 'L' ? (s[2] % 2 === 0) : (s[4] % 2 === 0); return s[8][even ? 0 : 1] }
function cleanAt(s, side, p) {
  const c = s[8]; if (!c || !CITY.cleaningSeason) return false;
  const se = CITY.cleaningSeason[p.y]; if (!se || p.ymd < se[0] || p.ymd > se[1]) return false;
  const w = win(D.times[c[2]]); if (!w) return false;
  const m = minutes(p), days = side ? [cleanDay(s, side)] : [c[0], c[1]];
  return days.includes(p.wd) && m >= w[0] && m < w[1];
}
const paid = mb => ({ k: 'm', t: `Paid parking${mb[3] ? `, ${dur(mb[3])} limit` : ''}`, rate: mb, metered: true });

function rawState(ctx, d, p) {
  const s = ctx.s, ms = d.getTime();
  if (NOPARK.has(s[6])) return { k: 'x', t: 'No parking: highway or ramp' };
  const cz = closureAt(s, ms); if (cz && cz[0] === 'F') return { k: 'x', t: 'No parking: street closed by permit' };
  if (S.snowOn && s[9]) return { k: 'x', t: 'No parking: snow emergency, towing' };
  if (cleanAt(s, ctx.side, p)) return { k: 'x', t: 'No parking: street cleaning' };
  const bands = ctx.meters, mb = bands ? meterAt(bands, p) : null;
  if (ctx.zone) {
    const P = zonePolicy(ctx.zone, p);
    if (!P) return mb ? paid(mb) : { k: 'g', t: 'Free: no posted rule' };
    const st = ruleState(P[2][0]);
    if ((st.k === 'm' || st.k === 'g') && mb) return { ...paid(mb), t: st.k === 'm' ? `Paid parking, ${st.t.split(', ')[1] || dur(mb[3]) + ' limit'}` : paid(mb).t };
    return st;
  }
  if (ctx.spz) { const z = SPZ[ctx.spz[0]]; if (z) return z }
  if (mb) return paid(mb);
  if (ctx.perm) {
    const P = s[7], spans = P[2];
    if (spans && spans.length) return spans.some(sp => spanOn(sp, p, minutes(p))) ? { k: 'p', t: `Permit area ${P[0]}: ${P[3] ? dur(P[3]) + ' limit' : 'posted limit'} without a permit` } : { k: 'g', t: 'Free: permit rules aren’t in effect now' };
    return { k: 'p', t: 'Permit zone: visitors follow the posted limit' };
  }
  if (bands && bands.length) return { k: 'g', t: 'Free: meters are off' };
  return { k: s[8] ? 'c' : 'u', t: 'No rule in city data' };
}

/** State of a curb at a time, after city holidays (e.g. free meters on Christmas). */
function stateAt(ctx, d, p) {
  p = p || local(d);
  const st = rawState(ctx, d, p);
  if (st.k === 'm' || st.k === 'p') { const free = CITY.holiday(p, st); if (free) return { k: 'g', t: free } }
  return st;
}

/** The curb's schedule from `from`, in 15-minute steps merged into runs of equal rules. */
function runs(ctx, from, hours) {
  const out = [], step = 9e5;
  for (let t = from.getTime(); t < from.getTime() + hours * 3600e3; t += step) {
    const st = stateAt(ctx, new Date(t)), lab = st.t + (st.rate ? ' · ' + CITY.rate(ctx, st.rate).t : ''), last = out[out.length - 1];
    if (last && last.lab === lab) last.end = t + step; else out.push({ k: st.k === 'c' ? 'u' : st.k, lab, st, start: t, end: t + step });
  }
  return out;
}

function sideCmp(s, side) {
  if (!s._c) { const a = s.co[0], b = s.co[s.co.length - 1], dx = (b[0] - a[0]) * K, dy = (b[1] - a[1]) * M; s._c = { L: compass(dx, dy, 'L'), R: compass(dx, dy, 'R') } }
  return s._c[side];
}

/** Build a curb context for segment s, side, optional sign zone and point. */
function curbCtx(s, side, zone, lng, lat) {
  const cmp = sideCmp(s, side);
  return {
    s, side, cmp, zone, lng, lat, spz: zone ? null : nearSp(lng, lat, s, side),
    meters: s[11] ? s[11][cmp] || null : null,
    perm: s[7] && (s[7][1].includes('B') || s[7][1].includes(cmp)),
    inCore: inPoly(lng, lat, D.core), inArea: inPoly(lng, lat, D.area), inRow: inPoly(lng, lat, D.rowdsArea),
  };
}
function limitOf(st) { if (st.rate) return st.rate[3]; const m = /(\d+)-hour limit/.exec(st.t); if (m) return +m[1] * 60; const n = /(\d+) min limit/.exec(st.t); return n ? +n[1] : 0 }
