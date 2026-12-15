'use strict';
/* Crowd data, shared through Claude: problem reports at a curb and the odds of finding a spot,
   from check-ins. Without Claude these stay empty and hidden. */

/* =================== Odds of finding a spot (from check-ins) =================== */
const oddsCache = new Map();
async function oddsHTML(lng, lat) {
  const db = await capability('db');
  if (!db) return '';
  const cell = cellOf(lng, lat),
    hit = oddsCache.get(cell);
  let docs;
  if (hit && Date.now() - hit.at < 120e3) docs = hit.docs;
  else {
    try {
      docs = (await db.collection('checkins').where('cell', '==', cell).limit(500).get()).docs.map(doc => doc.data());
      oddsCache.set(cell, { at: Date.now(), docs });
    } catch (error) {
      return '';
    }
  }
  const clock = cityClock(appState.T),
    weekend = isWeekend(clock) ? 1 : 0;
  const near = docs.filter(
      checkin => checkin.we === weekend && Math.min(Math.abs(checkin.h - clock.h), 24 - Math.abs(checkin.h - clock.h)) <= 2,
    ),
    count = near.length;
  if (count < 5)
    return infoBox(
      'Odds of finding a spot',
      `Not enough check-ins near here around this time yet (${count} of 5 needed). When you park, tell us how long it took.`,
    );
  const pct = Math.round((near.filter(checkin => checkin.wait <= 1).length / count) * 100);
  return infoBox(
    `Odds of finding a spot: ${pct}% within 5 minutes`,
    `Based on ${count} drivers who parked near here on ${weekend ? 'weekends' : 'weekdays'} around this time.`,
  );
}

/* =================== Driver reports =================== */
const KINDS = [
  'Temporary No Parking sign',
  'Sign says something different',
  'New or changed sign',
  'Meter or kiosk broken',
  'Sign reading from a photo',
  'Other',
];
let reports = [];
async function loadReports() {
  const db = await capability('db');
  if (!db) return;
  try {
    db.collection('reports')
      .orderBy('ts', 'desc')
      .limit(300)
      .onSnapshot(
        snap => {
          reports = snap.docs
            .map(doc => ({ id: doc.id, ...doc.data() }))
            .filter(
              report =>
                typeof report.lng === 'number' &&
                typeof report.lat === 'number' &&
                (!report.cell || report.cell.startsWith(CITY.id + ':') || !report.cell.includes(':')) &&
                inBounds(report.lng, report.lat),
            );
          drawReports();
          if (appState.sel && $('xtra')) fillExtras();
        },
        () => {},
      );
  } catch {
    // Shared reports are optional: without the database the map just shows none.
  }
}
const inBounds = (lng, lat) => {
  const [[west, south], [east, north]] = CITY.bounds;
  return lng >= west && lng <= east && lat >= south && lat <= north;
};
const liveReports = () => {
  const now = Date.now();
  return reports.filter(report => (report.until ? Date.parse(report.until + 'T23:59:59') >= now : now - report.ts < 60 * 864e5));
};
function drawReports() {
  if (!appState.mapReady) return;
  const data = { type: 'FeatureCollection', features: liveReports().map(report => pointFeature([report.lng, report.lat])) };
  if (appState.map.getSource('rp')) {
    appState.map.getSource('rp').setData(data);
    return;
  }
  appState.map.addSource('rp', { type: 'geojson', data });
  appState.map.addLayer(
    {
      id: 'rp',
      type: 'circle',
      source: 'rp',
      minzoom: 13,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 4, 18, 9],
        'circle-color': '#ff6f00',
        'circle-stroke-color': '#fff',
        'circle-stroke-width': 2,
      },
    },
    'selp',
  );
}
function reportsHTML(lng, lat) {
  const near = liveReports().filter(
    report => Math.hypot((report.lng - lng) * METERS_PER_DEG_LNG, (report.lat - lat) * METERS_PER_DEG_LAT) < 60,
  );
  if (!near.length) return '';
  return `<h4>From drivers nearby</h4><ul class="rules">${near
    .slice(0, 6)
    .map(report => {
      const clock = cityClock(new Date(report.ts));
      return `<li><i style="background:#ff6f00"></i><span><b>${escapeHtml(report.kind || 'Report')}</b> ${escapeHtml(report.text || '')}<span class="src">${clock.mo}/${clock.d}/${String(clock.y).slice(2)}${report.until ? ' · until ' + escapeHtml(report.until) : ''} · not checked by the city</span></span></li>`;
    })
    .join('')}</ul>`;
}
/** Crowd data under a curb card: nearby reports and odds. */
async function fillExtras() {
  const curb = appState.sel;
  if (!curb || !HAS_CLAUDE) return;
  const odds = await oddsHTML(curb.lng, curb.lat);
  if (appState.sel === curb && $('xtra')) $('xtra').innerHTML = reportsHTML(curb.lng, curb.lat) + odds;
}
async function saveReport(kind, text, until, lng, lat) {
  const db = await capability('db');
  if (!db) throw new Error('no-db');
  await db
    .doc('reports/' + crypto.randomUUID())
    .set({ kind, text, until, lng: +lng.toFixed(6), lat: +lat.toFixed(6), cell: cellOf(lng, lat), ts: Date.now() });
}
function reportForm() {
  const curb = appState.sel;
  if (!curb) return;
  const reportBox = $('repbox');
  let kind = '';
  reportBox.innerHTML = `<div class="form"><h4>Report a problem at this curb</h4><div class="chips" id="rk">${KINDS.map((reportKind, i) => `<button type="button" data-i="${i}">${reportKind}</button>`).join('')}</div>
  <label>Details<textarea id="rt" maxlength="280" rows="3" placeholder="For example: Temporary No Parking 7 AM to 5 PM for a move"></textarea></label>
  <label>Valid until (optional)<input type="date" id="ru"></label>
  <p class="where">Reports are shared with everyone who uses this app, without your name.</p><div class="acts"><button type="button" class="pri" id="rs">Send report</button><button type="button" id="rc">Cancel</button></div></div>`;
  $('rk').onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    kind = KINDS[+button.dataset.i];
    for (const x of $('rk').children) x.classList.toggle('on', x === button);
  };
  $('rc').onclick = () => (reportBox.innerHTML = '');
  $('rs').onclick = async () => {
    if (!kind) {
      toast('Pick what kind of problem it is.');
      return;
    }
    $('rs').disabled = true;
    try {
      await saveReport(kind, $('rt').value.trim().slice(0, 280), $('ru').value || null, curb.lng, curb.lat);
      reportBox.innerHTML = '<p class="where">Thanks. Your report is on the map.</p>';
    } catch (error) {
      $('rs').disabled = false;
      toast(
        error && error.code === 'permission-denied'
          ? 'You can view reports but not add them with your access.'
          : 'Couldn’t send the report. Try again.',
      );
    }
  };
  reportBox.scrollIntoView({ block: 'nearest' });
}

/* =================== Scan a sign =================== */
