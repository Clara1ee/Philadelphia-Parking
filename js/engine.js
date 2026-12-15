'use strict';
/* Rules engine: given a curb and a time, what may a regular car do there?

   A curb context (ctx) is { s: segment, side: 'L'|'R', cmp: compass, zone?, spz?, meters?, perm?, inCore?, inArea? }.
   stateAt(ctx, date) returns { kind, text, rate? } where kind is one of
     x no parking · l loading or special use only · m paid or time-limited · p permit area
     g free · c cleaning route, not now · u no rule in city data
   Segments are objects made by newSegment() in data.js; the file formats are in build/README.md. */

const KIND_RANK = { x: 6, l: 5, m: 4, p: 4, g: 3, c: 2, u: 1 };

const USER_CLASS_TEXT = {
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
const SPRUCE_PINE_ZONES = {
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
function ruleState(rule) {
  const [activity, userClass, maxStay] = rule,
    lim = maxStay ? `, ${durationText(maxStay)} limit` : '';
  if (activity === 'parking') {
    if (userClass === 'metered') return { kind: 'm', text: `Metered parking${lim}`, metered: true };
    if (!userClass || userClass === 'car')
      return maxStay ? { kind: 'm', text: `Parking${lim}` } : { kind: 'g', text: 'Parking, no time limit' };
    return { kind: 'l', text: (USER_CLASS_TEXT[userClass] || userClass) + lim };
  }
  if (activity === 'undesignated') return { kind: 'g', text: 'No posted restriction' };
  if (activity === 'standing') return { kind: 'l', text: (USER_CLASS_TEXT[userClass] || 'Standing only') + lim };
  if (/^no /.test(activity)) {
    if (userClass === 'accessible parking') return { kind: 'l', text: USER_CLASS_TEXT[userClass] + lim };
    if (userClass === 'ev parking') return { kind: 'l', text: USER_CLASS_TEXT[userClass] };
    if (userClass === 'no truck parking') return { kind: 'g', text: 'Parking (no trucks)' };
    const what =
      { 'no stopping': 'No stopping', 'no standing': 'No standing', 'no parking': 'No parking' }[activity] || 'No parking';
    if (userClass === 'street cleaning' || userClass === 'rush hour')
      return { kind: 'x', text: `${what}: ${USER_CLASS_TEXT[userClass]}` };
    return {
      kind: 'x',
      text: userClass && USER_CLASS_TEXT[userClass] ? `${what}: ${USER_CLASS_TEXT[userClass].toLowerCase()}` : what,
    };
  }
  return { kind: 'u', text: activity };
}

const spanOn = (span, clock, minute) => (span[0] >> clock.wd) & 1 && minute >= span[1] && minute < span[2];

/** The highest-priority sign policy of a zone that is in force at clock (skipping suspended ones). */
function zonePolicy(zone, clock) {
  const minute = minutes(clock);
  let best = null;
  for (const policyIndex of zone[1]) {
    const policy = cityData.pol[policyIndex],
      flag = policy[2][0][3];
    if (flag && CITY.suspended(flag, clock)) continue;
    if (policy[1].some(span => spanOn(span, clock, minute)) && (!best || policy[0] < best[0])) best = policy;
  }
  return best;
}
function meterAt(bands, clock) {
  const minute = minutes(clock);
  return bands.find(band => spanOn(band, clock, minute)) || null;
}
function closureAt(segment, time) {
  if (!segment.closures) return null;
  let found = null;
  for (const closure of segment.closures)
    if (closure[1] <= time && time <= closure[2] && (!found || closure[0] === 'F')) found = closure;
  return found;
}
function cleanDay(segment, side) {
  if (!segment.clean) return 0;
  const even = side === 'L' ? segment.lf % 2 === 0 : segment.rf % 2 === 0;
  return segment.clean[even ? 0 : 1];
}
/** Is clock inside the city's street-cleaning season for that year? */
function cleaningInSeason(clock) {
  const season = CITY.cleaning && CITY.cleaning.seasons[clock.y];
  return !!season && clock.ymd >= season[0] && clock.ymd <= season[1];
}
function cleanAt(segment, side, clock) {
  const cleaning = segment.clean;
  if (!cleaning || !cleaningInSeason(clock)) return false;
  const window = hoursWindow(cityData.times[cleaning[2]]);
  if (!window) return false;
  const minute = minutes(clock),
    days = side ? [cleanDay(segment, side)] : [cleaning[0], cleaning[1]];
  return days.includes(clock.wd) && minute >= window[0] && minute < window[1];
}
const paid = meterBand => ({
  kind: 'm',
  text: `Paid parking${meterBand[3] ? `, ${durationText(meterBand[3])} limit` : ''}`,
  rate: meterBand,
  metered: true,
});

/** What a regular car may do at curb ctx at time date (clock = date's local time parts), before holidays.
    Checks run from strongest to weakest: no-parking roads, closures, snow, cleaning, posted signs,
    the Spruce/Pine curb map, meters, then permit areas. */
function rawState(ctx, date, clock) {
  const segment = ctx.s,
    time = date.getTime();
  if (NOPARK.has(segment.cls)) return { kind: 'x', text: 'No parking: highway or ramp' };
  const closure = closureAt(segment, time);
  if (closure && closure[0] === 'F') return { kind: 'x', text: 'No parking: street closed by permit' };
  if (appState.snowOn && segment.snow) return { kind: 'x', text: 'No parking: snow emergency, towing' };
  if (cleanAt(segment, ctx.side, clock)) return { kind: 'x', text: 'No parking: street cleaning' };
  const meterBands = ctx.meters,
    meterBand = meterBands ? meterAt(meterBands, clock) : null;
  if (ctx.zone) {
    const policy = zonePolicy(ctx.zone, clock);
    if (!policy) return meterBand ? paid(meterBand) : { kind: 'g', text: 'Free: no posted rule' };
    const posted = ruleState(policy[2][0]);
    if ((posted.kind === 'm' || posted.kind === 'g') && meterBand)
      return {
        ...paid(meterBand),
        text:
          posted.kind === 'm'
            ? `Paid parking, ${posted.text.split(', ')[1] || durationText(meterBand[3]) + ' limit'}`
            : paid(meterBand).text,
      };
    return posted;
  }
  if (ctx.spz) {
    const spruceZone = SPRUCE_PINE_ZONES[ctx.spz[0]];
    if (spruceZone) return spruceZone;
  }
  if (meterBand) return paid(meterBand);
  if (ctx.perm) {
    const policy = segment.permit,
      spans = policy[2];
    if (spans && spans.length)
      return spans.some(span => spanOn(span, clock, minutes(clock)))
        ? {
            kind: 'p',
            text: `Permit area ${policy[0]}: ${policy[3] ? durationText(policy[3]) + ' limit' : 'posted limit'} without a permit`,
          }
        : { kind: 'g', text: 'Free: permit rules aren’t in effect now' };
    return { kind: 'p', text: 'Permit zone: visitors follow the posted limit' };
  }
  if (meterBands && meterBands.length) return { kind: 'g', text: 'Free: meters are off' };
  return { kind: segment.clean ? 'c' : 'u', text: 'No rule in city data' };
}

/** State of a curb at a time, after city holidays (e.g. free meters on Christmas). */
function stateAt(ctx, date, clock) {
  clock = clock || cityClock(date);
  const state = rawState(ctx, date, clock);
  if (state.kind === 'm' || state.kind === 'p') {
    const free = CITY.holiday(clock, state);
    if (free) return { kind: 'g', text: free };
  }
  return state;
}

/** The curb's schedule from `from`, in 15-minute steps merged into runs of equal rules. */
function runs(ctx, from, hours) {
  const out = [],
    step = 9e5;
  for (let time = from.getTime(); time < from.getTime() + hours * 3600e3; time += step) {
    const state = stateAt(ctx, new Date(time)),
      label = state.text + (state.rate ? ' · ' + CITY.rate(ctx, state.rate).text : ''),
      last = out[out.length - 1];
    if (last && last.label === label) last.end = time + step;
    else out.push({ kind: state.kind === 'c' ? 'u' : state.kind, label, state, start: time, end: time + step });
  }
  return out;
}

function sideCmp(segment, side) {
  if (!segment._c) {
    const start = segment.co[0],
      end = segment.co[segment.co.length - 1],
      dx = (end[0] - start[0]) * METERS_PER_DEG_LNG,
      dy = (end[1] - start[1]) * METERS_PER_DEG_LAT;
    segment._c = { L: compass(dx, dy, 'L'), R: compass(dx, dy, 'R') };
  }
  return segment._c[side];
}

/** Build a curb context for a segment, side, optional sign zone and point. */
function curbCtx(segment, side, zone, lng, lat) {
  const cmp = sideCmp(segment, side);
  return {
    s: segment,
    side,
    cmp,
    zone,
    lng,
    lat,
    spz: zone ? null : nearSp(lng, lat, segment, side),
    meters: segment.meters ? segment.meters[cmp] || null : null,
    perm: segment.permit && (segment.permit[1].includes('B') || segment.permit[1].includes(cmp)),
    inCore: insidePolygon(lng, lat, cityData.core),
    inArea: insidePolygon(lng, lat, cityData.area),
    inRow: insidePolygon(lng, lat, cityData.rowdsArea),
  };
}
function limitOf(state) {
  if (state.rate) return state.rate[3];
  const hours = /(\d+)-hour limit/.exec(state.text);
  if (hours) return +hours[1] * 60;
  const mins = /(\d+) min limit/.exec(state.text);
  return mins ? +mins[1] : 0;
}
