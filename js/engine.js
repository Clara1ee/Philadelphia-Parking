'use strict';
/* Rules engine: given a curb and a time, what may a regular car do there?

   A curb context (ctx) is { s: segment, side: 'L'|'R', cmp: compass, zone?, spz?, meters?, perm?, inCore?, inArea? }.
   stateAt(ctx, date) returns { k, t, rate? } where k is one of
     x no parking · l loading or special use only · m paid or time-limited · p permit area
     g free · c cleaning route, not now · u no rule in city data
   Segments are objects made by newSegment() in data.js; the file formats are in build/README.md. */

const RANK = { x: 6, l: 5, m: 4, p: 4, g: 3, c: 2, u: 1 };

const UC = {
  loading: 'Loading only',
  'passenger loading': 'Passenger pickup and drop-off only',
  'valet parking': 'Valet only',
  'truck loading': 'Truck loading only',
  'paid loading': 'Paid loading only',
  'hotel loading': 'Hotel loading only',
  taxi: 'Taxi stand',
  'motorcycle parking': 'Motorcycles only',
  'special user': 'Reserved for permitted vehicles',
  'accessible parking': 'Accessible parking only (placard or plate)',
  'ev parking': 'EV charging only',
  'bus zone': 'Bus stop',
  driveway: 'Driveway',
  'curb cut': 'Curb cut',
  'fire hydrant': 'Fire hydrant',
  'bicycle infrastructure': 'Bike lane or bike parking',
  'authorized vehicles only': 'Authorized vehicles only',
  'no truck parking': 'No truck parking',
  commercial: 'Commercial vehicles only',
  'street cleaning': 'street cleaning',
  'rush hour': 'rush hour',
};

/* Spruce and Pine curb polygons (Philadelphia) carry a description but no hours. */
const SPZ = {
  'No Stopping Anytime': { kind: 'x', text: 'No stopping anytime' },
  'Loading Only': { kind: 'l', text: 'Loading only (hours not in the data)' },
  'Bus Zone': { kind: 'x', text: 'Bus stop' },
  'Curb Cut': { kind: 'x', text: 'Curb cut' },
  Consul: { kind: 'l', text: 'Consular vehicles only' },
  Handicap: { kind: 'l', text: 'Accessible parking only' },
  Electric: { kind: 'l', text: 'EV charging only' },
  Valet: { kind: 'l', text: 'Valet only (hours not in the data)' },
};

/** One sign rule [activity, userClass, maxStayMin, suspendFlag] -> state. */
function ruleState(r) {
  const [a, uc, ms] = r,
    lim = ms ? `, ${dur(ms)} limit` : '';
  if (a === 'parking') {
    if (uc === 'metered') return { kind: 'm', text: `Metered parking${lim}`, metered: true };
    if (!uc || uc === 'car') return ms ? { kind: 'm', text: `Parking${lim}` } : { kind: 'g', text: 'Parking, no time limit' };
    return { kind: 'l', text: (UC[uc] || uc) + lim };
  }
  if (a === 'undesignated') return { kind: 'g', text: 'No posted restriction' };
  if (a === 'standing') return { kind: 'l', text: (UC[uc] || 'Standing only') + lim };
  if (/^no /.test(a)) {
    if (uc === 'accessible parking') return { kind: 'l', text: UC[uc] + lim };
    if (uc === 'ev parking') return { kind: 'l', text: UC[uc] };
    if (uc === 'no truck parking') return { kind: 'g', text: 'Parking (no trucks)' };
    const what = { 'no stopping': 'No stopping', 'no standing': 'No standing', 'no parking': 'No parking' }[a] || 'No parking';
    if (uc === 'street cleaning' || uc === 'rush hour') return { kind: 'x', text: `${what}: ${UC[uc]}` };
    return { kind: 'x', text: uc && UC[uc] ? `${what}: ${UC[uc].toLowerCase()}` : what };
  }
  return { kind: 'u', text: a };
}

const spanOn = (sp, p, m) => (sp[0] >> p.wd) & 1 && m >= sp[1] && m < sp[2];

/** The highest-priority sign policy of a zone that is in force at p (skipping suspended ones). */
function zonePolicy(z, p) {
  const m = minutes(p);
  let best = null;
  for (const pi of z[1]) {
    const P = D.pol[pi],
      flag = P[2][0][3];
    if (flag && CITY.suspended(flag, p)) continue;
    if (P[1].some(sp => spanOn(sp, p, m)) && (!best || P[0] < best[0])) best = P;
  }
  return best;
}
function meterAt(bands, p) {
  const m = minutes(p);
  return bands.find(b => spanOn(b, p, m)) || null;
}
function closureAt(s, ms) {
  if (!s.closures) return null;
  let r = null;
  for (const c of s.closures) if (c[1] <= ms && ms <= c[2] && (!r || c[0] === 'F')) r = c;
  return r;
}
function cleanDay(s, side) {
  if (!s.clean) return 0;
  const even = side === 'L' ? s.lf % 2 === 0 : s.rf % 2 === 0;
  return s.clean[even ? 0 : 1];
}
/** Is p inside the city's street-cleaning season for that year? */
function cleaningInSeason(p) {
  const season = CITY.cleaning && CITY.cleaning.seasons[p.y];
  return !!season && p.ymd >= season[0] && p.ymd <= season[1];
}
function cleanAt(s, side, p) {
  const c = s.clean;
  if (!c || !cleaningInSeason(p)) return false;
  const w = win(D.times[c[2]]);
  if (!w) return false;
  const m = minutes(p),
    days = side ? [cleanDay(s, side)] : [c[0], c[1]];
  return days.includes(p.wd) && m >= w[0] && m < w[1];
}
const paid = meterBand => ({
  kind: 'm',
  text: `Paid parking${meterBand[3] ? `, ${dur(meterBand[3])} limit` : ''}`,
  rate: meterBand,
  metered: true,
});

/** What a regular car may do at curb ctx at time d (p = d's local time parts), before holidays.
    Checks run from strongest to weakest: no-parking roads, closures, snow, cleaning, posted signs,
    the Spruce/Pine curb map, meters, then permit areas. */
function rawState(ctx, d, p) {
  const s = ctx.s,
    ms = d.getTime();
  if (NOPARK.has(s.cls)) return { kind: 'x', text: 'No parking: highway or ramp' };
  const closure = closureAt(s, ms);
  if (closure && closure[0] === 'F') return { kind: 'x', text: 'No parking: street closed by permit' };
  if (S.snowOn && s.snow) return { kind: 'x', text: 'No parking: snow emergency, towing' };
  if (cleanAt(s, ctx.side, p)) return { kind: 'x', text: 'No parking: street cleaning' };
  const meterBands = ctx.meters,
    meterBand = meterBands ? meterAt(meterBands, p) : null;
  if (ctx.zone) {
    const policy = zonePolicy(ctx.zone, p);
    if (!policy) return meterBand ? paid(meterBand) : { kind: 'g', text: 'Free: no posted rule' };
    const posted = ruleState(policy[2][0]);
    if ((posted.kind === 'm' || posted.kind === 'g') && meterBand)
      return {
        ...paid(meterBand),
        text:
          posted.kind === 'm'
            ? `Paid parking, ${posted.text.split(', ')[1] || dur(meterBand[3]) + ' limit'}`
            : paid(meterBand).text,
      };
    return posted;
  }
  if (ctx.spz) {
    const z = SPZ[ctx.spz[0]];
    if (z) return z;
  }
  if (meterBand) return paid(meterBand);
  if (ctx.perm) {
    const policy = s.permit,
      spans = policy[2];
    if (spans && spans.length)
      return spans.some(sp => spanOn(sp, p, minutes(p)))
        ? {
            kind: 'p',
            text: `Permit area ${policy[0]}: ${policy[3] ? dur(policy[3]) + ' limit' : 'posted limit'} without a permit`,
          }
        : { kind: 'g', text: 'Free: permit rules aren’t in effect now' };
    return { kind: 'p', text: 'Permit zone: visitors follow the posted limit' };
  }
  if (meterBands && meterBands.length) return { kind: 'g', text: 'Free: meters are off' };
  return { kind: s.clean ? 'c' : 'u', text: 'No rule in city data' };
}

/** State of a curb at a time, after city holidays (e.g. free meters on Christmas). */
function stateAt(ctx, d, p) {
  p = p || local(d);
  const state = rawState(ctx, d, p);
  if (state.kind === 'm' || state.kind === 'p') {
    const free = CITY.holiday(p, state);
    if (free) return { kind: 'g', text: free };
  }
  return state;
}

/** The curb's schedule from `from`, in 15-minute steps merged into runs of equal rules. */
function runs(ctx, from, hours) {
  const out = [],
    step = 9e5;
  for (let t = from.getTime(); t < from.getTime() + hours * 3600e3; t += step) {
    const state = stateAt(ctx, new Date(t)),
      label = state.text + (state.rate ? ' · ' + CITY.rate(ctx, state.rate).text : ''),
      last = out[out.length - 1];
    if (last && last.label === label) last.end = t + step;
    else out.push({ kind: state.kind === 'c' ? 'u' : state.kind, label, state, start: t, end: t + step });
  }
  return out;
}

function sideCmp(s, side) {
  if (!s._c) {
    const a = s.co[0],
      b = s.co[s.co.length - 1],
      dx = (b[0] - a[0]) * K,
      dy = (b[1] - a[1]) * M;
    s._c = { L: compass(dx, dy, 'L'), R: compass(dx, dy, 'R') };
  }
  return s._c[side];
}

/** Build a curb context for segment s, side, optional sign zone and point. */
function curbCtx(s, side, zone, lng, lat) {
  const cmp = sideCmp(s, side);
  return {
    s,
    side,
    cmp,
    zone,
    lng,
    lat,
    spz: zone ? null : nearSp(lng, lat, s, side),
    meters: s.meters ? s.meters[cmp] || null : null,
    perm: s.permit && (s.permit[1].includes('B') || s.permit[1].includes(cmp)),
    inCore: inPoly(lng, lat, D.core),
    inArea: inPoly(lng, lat, D.area),
    inRow: inPoly(lng, lat, D.rowdsArea),
  };
}
function limitOf(state) {
  if (state.rate) return state.rate[3];
  const m = /(\d+)-hour limit/.exec(state.text);
  if (m) return +m[1] * 60;
  const n = /(\d+) min limit/.exec(state.text);
  return n ? +n[1] : 0;
}
