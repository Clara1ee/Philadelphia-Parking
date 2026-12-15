#!/usr/bin/env node
/* Rules-engine tests: real city data, real curbs, fixed times -> the answer a driver would get.

     node tests/engine.test.js          # all three cities
     node tests/engine.test.js nyc      # one city

   The app's own files (js/util.js, cities.js, engine.js, data.js) run unchanged inside a sandbox
   that stands in for the browser: no DOM, and fetch() reads data/<city>/ from disk. */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const ROOT = path.join(__dirname, '..');

/** Load the app for one city and return its globals once all four data files are in. */
async function loadCity(city) {
  const sandbox = {
    console,
    Intl,
    location: { hash: '#' + city },
    localStorage: { getItem: () => null, setItem() {}, removeItem() {} },
    fetch: async file => {
      const body = fs.readFileSync(path.join(ROOT, file), 'utf8');
      return { ok: true, json: async () => JSON.parse(body) };
    },
    nearSp: () => null, // map.js helper used by curbCtx (Spruce/Pine curb polygons); not under test here
  };
  sandbox.window = sandbox;
  vm.createContext(sandbox);
  for (const file of ['util', 'cities', 'engine', 'data']) {
    vm.runInContext(fs.readFileSync(path.join(ROOT, 'js', file + '.js'), 'utf8'), sandbox, { filename: file + '.js' });
  }
  const app = vm.runInContext(
    '({ CITY, cityData, appState, segments, zonesBySide, PPA_HOLIDAYS, NYC_ASP, NYC_MLH, easter, fromLocal, cityClock, stateAt, runs, curbCtx, cleanDay, cleaningInSeason, NOPARK, allReady })',
    sandbox,
  );
  await app.allReady();
  return app;
}

/** The curb in front of house `number` on `street`: segment, side and a point on that side. */
function curbAt(app, street, number) {
  for (const s of app.segments) {
    if (app.cityData.names[s.nameId].replace(/\s+/g, ' ') !== street) continue; // NYC names can hold double spaces
    for (const [side, from, to] of [
      ['L', s.lf, s.lt],
      ['R', s.rf, s.rt],
    ]) {
      if (!from && !to) continue;
      const low = Math.min(from, to),
        high = Math.max(from, to);
      if (number >= low && number <= high && number % 2 === from % 2) return curbOnSide(app, s, side);
    }
  }
  throw new Error(`no curb at ${number} ${street}`);
}

/** Curb context for one side of a segment; with sign-level data, the longest stretch on that side. */
function curbOnSide(app, s, side) {
  const zones = (app.zonesBySide.get(s.id + side) || []).map(i => app.cityData.zones[i]);
  const zone = zones.length ? zones.reduce((a, b) => (b.len > a.len ? b : a)) : null;
  const point = (zone ? zone[0] : s.co)[Math.floor((zone ? zone[0] : s.co).length / 2)];
  return app.curbCtx(s, side, zone, point[0], point[1]);
}

/** State at a local (city) time: at(app, ctx, 2026, 12, 15, 10, 0). */
const at = (app, ctx, ...time) => app.stateAt(ctx, app.fromLocal(...time));

/** First local date in a month that falls on weekday `wd` (0 = Sunday). */
function firstWeekday(app, y, mo, wd) {
  for (let d = 1; d <= 7; d++) if (app.cityClock(app.fromLocal(y, mo, d, 12, 0)).wd === wd) return d;
}

const tests = [];
const test = (city, name, fn) => tests.push({ city, name, fn });

/* ------------------------------------------------------------ Philadelphia */
test('phl', 'calendar: the nine PPA free holidays, with Easter computed', app => {
  assert.deepEqual([...app.easter(2027)], [3, 28]);
  const days = [...app.PPA_HOLIDAYS(2026).keys()];
  assert.equal(days.length, 9);
  assert.ok(days.includes('2026-11-26'), 'Thanksgiving 2026');
  assert.ok(days.includes('2026-04-05'), 'Easter Sunday 2026');
});

test('phl', '1700 Walnut St: core meter rate on a weekday', app => {
  const curb = curbAt(app, 'WALNUT ST', 1700);
  const state = at(app, curb, 2026, 12, 15, 10, 0);
  assert.equal(state.kind, 'm');
  assert.equal(app.CITY.rate(curb, state.rate).text, '$4.00/hr');
});

test('phl', '1700 Walnut St: free on Christmas Day', app => {
  const state = at(app, curbAt(app, 'WALNUT ST', 1700), 2026, 12, 25, 12, 0);
  assert.equal(state.kind, 'g');
  assert.match(state.text, /Christmas Day/);
});

test('phl', '1800 Spruce St: permit zone after meter hours, paid during them', app => {
  const curb = curbAt(app, 'SPRUCE ST', 1800);
  assert.equal(at(app, curb, 2026, 12, 15, 22, 0).kind, 'p');
  assert.equal(at(app, curb, 2026, 12, 15, 10, 0).kind, 'm');
});

test('phl', 'street cleaning: no parking in season on the route day, not in winter', app => {
  const s = app.segments.find(x => x.clean && x.lf && /AM|PM/.test(app.cityData.times[x.clean[2]]));
  const curb = curbOnSide(app, s, 'L');
  const day = app.cleanDay(s, 'L');
  const hour = /(\d+)\s*AM/.test(app.cityData.times[s.clean[2]])
    ? +RegExp.$1
    : 12 + (+/(\d+)\s*PM/.exec(app.cityData.times[s.clean[2]])[1] % 12);
  const july = firstWeekday(app, 2026, 7, day) + 7;
  assert.equal(at(app, curb, 2026, 7, july, hour, 30).text, 'No parking: street cleaning');
  assert.notEqual(at(app, curb, 2026, 12, firstWeekday(app, 2026, 12, day), hour, 30).text, 'No parking: street cleaning');
});

test('phl', 'snow emergency routes are no parking only when an emergency is on', app => {
  const curb = curbOnSide(
    app,
    app.segments.find(x => x.snow && !app.NOPARK.has(x.cls)),
    'L',
  );
  app.appState.snowOn = false;
  assert.notEqual(at(app, curb, 2026, 12, 15, 12, 0).text, 'No parking: snow emergency, towing');
  app.appState.snowOn = true;
  assert.equal(at(app, curb, 2026, 12, 15, 12, 0).text, 'No parking: snow emergency, towing');
  app.appState.snowOn = false;
});

test('phl', 'highways and ramps are never parking', app => {
  const curb = curbOnSide(
    app,
    app.segments.find(x => app.NOPARK.has(x.cls)),
    'R',
  );
  assert.equal(at(app, curb, 2026, 12, 20, 3, 0).kind, 'x');
});

test('phl', 'schedule: runs merge equal 15-minute steps and cover the window', app => {
  const curb = curbAt(app, 'WALNUT ST', 1700);
  const from = app.fromLocal(2026, 12, 15, 6, 0);
  const plan = app.runs(curb, from, 36);
  assert.equal(plan[0].start, +from);
  assert.equal(plan[plan.length - 1].end, +from + 36 * 3600e3);
  for (let i = 1; i < plan.length; i++) {
    assert.equal(plan[i].start, plan[i - 1].end);
    assert.notEqual(plan[i].label, plan[i - 1].label);
  }
});

/* ------------------------------------------------------------ New York */
test('nyc', '200 W 57 St: a bus stop, then curbs free at night, no standing at 8 AM, commercial at noon', app => {
  const { s, side } = curbAt(app, 'W 57 ST', 200);
  const stretches = app.zonesBySide.get(s.id + side).map(i => app.cityData.zones[i]);
  const curbs = stretches.map(z => app.curbCtx(s, side, z, ...z[0][0]));
  const answers = curbs.map(c =>
    [12 * 60 + 0, 8 * 60, 22 * 60].map(m => at(app, c, 2026, 12, 15, Math.floor(m / 60), m % 60).text),
  );
  assert.ok(
    answers.some(a => a.every(t => t === 'No standing: bus stop')),
    'a bus stop stretch',
  );
  assert.ok(
    answers.some(
      ([noon, morning, night]) =>
        noon === 'Commercial vehicles only, 3-hour limit' && morning === 'No standing' && night === 'Free: no posted rule',
    ),
    'a stretch with the 7-10 AM no-standing and commercial rules',
  );
});

test('nyc', 'calendar: alternate side parking and meter holidays', app => {
  assert.equal(app.NYC_ASP.get('2026-12-25'), 'Christmas Day');
  assert.ok(app.NYC_MLH.has('2026-11-26'));
  assert.ok(!app.NYC_ASP.has('2026-12-15'));
});

test('nyc', 'street cleaning signs are suspended on ASP holidays', app => {
  // a curb whose only active rule at the test time is a street-cleaning sign
  const isCleaning = P => P[2][0][3] === 'asp';
  const z = app.cityData.zones.find(z => z[2] >= 0 && z[1].some(i => isCleaning(app.cityData.pol[i])));
  const policy = app.cityData.pol[z[1].find(i => isCleaning(app.cityData.pol[i]))];
  const [mask, start] = policy[1][0];
  const wd = [1, 2, 3, 4, 5, 6, 0].find(d => (mask >> d) & 1);
  const curb = app.curbCtx(app.segments[z[2]], z[3], z, ...z[0][0]);
  const hour = Math.floor(start / 60),
    min = start % 60;
  const normal = at(app, curb, 2026, 12, firstWeekday(app, 2026, 12, wd) + 7, hour, min);
  assert.match(normal.text, /street cleaning/);
  // Christmas 2026 is a Friday; pick a cleaning sign that runs on Fridays for the holiday check
  const zFri = app.cityData.zones.find(
    z => z[2] >= 0 && z[1].some(i => isCleaning(app.cityData.pol[i]) && (app.cityData.pol[i][1][0][0] >> 5) & 1),
  );
  const pFri = app.cityData.pol[zFri[1].find(i => isCleaning(app.cityData.pol[i]) && (app.cityData.pol[i][1][0][0] >> 5) & 1)];
  const curbFri = app.curbCtx(app.segments[zFri[2]], zFri[3], zFri, ...zFri[0][0]);
  const startFri = pFri[1][0][1];
  const holiday = at(app, curbFri, 2026, 12, 25, Math.floor(startFri / 60), startFri % 60);
  assert.doesNotMatch(holiday.text, /street cleaning/);
});

test('nyc', 'meters are free on major legal holidays', app => {
  const z = app.cityData.zones.find(
    z => z[2] >= 0 && z[1].some(i => app.cityData.pol[i][2][0][3] === 'meter' && (app.cityData.pol[i][1][0][0] >> 5) & 1),
  );
  const policy = app.cityData.pol[z[1].find(i => app.cityData.pol[i][2][0][3] === 'meter')];
  const curb = app.curbCtx(app.segments[z[2]], z[3], z, ...z[0][0]);
  const start = policy[1][0][1] + 30;
  const state = at(app, curb, 2026, 12, 25, Math.floor(start / 60), start % 60);
  assert.notEqual(state.kind, 'm');
});

test('nyc', 'NYC charges more for the second hour', app => {
  const band = [126, 480, 1320, 120, 550, '$5.50 1st hr / $9.00 2nd hr / $5.50 more'];
  assert.equal(app.CITY.stayCost(null, band, 60), 5.5);
  assert.equal(app.CITY.stayCost(null, band, 120), 14.5);
  assert.equal(app.CITY.stayCost(null, band, 150), 17.25);
});

/* ------------------------------------------------------------ Pittsburgh */
test('pgh', '3700 Forbes Ave: $3 meters in the day, free at night, not a highway', app => {
  const curb = curbAt(app, 'FORBES AVE', 3700);
  const day = at(app, curb, 2026, 12, 15, 10, 0);
  assert.equal(day.kind, 'm');
  assert.equal(app.CITY.rate(curb, day.rate).text, '$3.00/hr');
  assert.equal(at(app, curb, 2026, 12, 15, 21, 45).text, 'Free: meters are off');
});

test('pgh', 'residential permit areas apply only in their posted hours', app => {
  const s = app.segments.find(x => x.permit && x.permit[2] && x.permit[2].length && !x.meters && !app.NOPARK.has(x.cls));
  const curb = curbOnSide(app, s, 'L');
  const [mask, start, end] = s.permit[2][0];
  const wd = [1, 2, 3, 4, 5, 6, 0].find(d => (mask >> d) & 1),
    day = firstWeekday(app, 2026, 12, wd) + 7;
  const inside = Math.floor((start + end) / 2);
  assert.equal(at(app, curb, 2026, 12, day, Math.floor(inside / 60), inside % 60).kind, 'p');
  if (end <= 23 * 60) assert.equal(at(app, curb, 2026, 12, day, 23, 30).kind, 'g');
});

test('pgh', 'South Side meters run late Thursday to Saturday and Sunday evening (Parking Authority policy)', app => {
  const curb = curbAt(app, 'E CARSON ST', 1800);
  assert.equal(curb.meters[0][6], 'south-side');
  assert.equal(at(app, curb, 2026, 12, 17, 23, 0).kind, 'm'); // Thursday 11 PM
  assert.equal(at(app, curb, 2026, 12, 19, 2, 0).kind, 'm'); // Saturday 2 AM, Friday night
  assert.equal(at(app, curb, 2026, 12, 19, 4, 0).kind, 'g'); // Saturday 4 AM
  assert.equal(at(app, curb, 2026, 12, 15, 20, 0).kind, 'g'); // Tuesday 8 PM
  assert.equal(at(app, curb, 2026, 12, 20, 19, 0).kind, 'm'); // Sunday 7 PM
});

test('pgh', 'Butler St in Lawrenceville is paid until midnight, and 2 AM after Friday and Saturday', app => {
  const curb = curbAt(app, 'BUTLER ST', 4000);
  assert.equal(curb.meters[0][6], 'lawrenceville');
  assert.equal(at(app, curb, 2026, 12, 16, 23, 30).kind, 'm'); // Wednesday 11:30 PM
  assert.equal(at(app, curb, 2026, 12, 19, 1, 30).kind, 'm'); // Saturday 1:30 AM
  assert.equal(at(app, curb, 2026, 12, 17, 1, 30).kind, 'g'); // Thursday 1:30 AM
});

test('pgh', 'meters are free on the Parking Authority holidays, permit areas are not', app => {
  const curb = curbAt(app, 'FORBES AVE', 3700);
  assert.match(at(app, curb, 2026, 11, 27, 10, 0).text, /day after Thanksgiving/);
  assert.match(at(app, curb, 2026, 12, 26, 10, 0).text, /day after Christmas/);
  assert.equal(at(app, curb, 2026, 12, 28, 10, 0).kind, 'm');
});

test('pgh', 'a current payment point names the side of the block: 4100 Penn Ave, even side', app => {
  const even = curbAt(app, 'PENN AVE', 4110),
    odd = curbAt(app, 'PENN AVE', 4111);
  assert.equal(even.meters[0][7], 'even');
  assert.equal(app.CITY.meterLine.forCurb(even).heading, 'Meters on this side');
  assert.equal(odd.meters[0][7], '');
  assert.equal(app.CITY.meterLine.forCurb(odd).heading, 'Meters on this block');
});

/* ------------------------------------------------------------ runner */
(async () => {
  const only = process.argv[2];
  let passed = 0,
    failed = 0;
  for (const city of ['phl', 'nyc', 'pgh']) {
    if (only && only !== city) continue;
    const app = await loadCity(city);
    console.log(`\n${app.CITY.name}`);
    for (const t of tests.filter(t => t.city === city)) {
      try {
        await t.fn(app);
        passed++;
        console.log(`  ✓ ${t.name}`);
      } catch (e) {
        failed++;
        console.log(`  ✗ ${t.name}\n      ${e.message.split('\n').join('\n      ')}`);
      }
    }
  }
  console.log(`\n${passed} passed, ${failed} failed`);
  process.exitCode = failed ? 1 : 0;
})();
