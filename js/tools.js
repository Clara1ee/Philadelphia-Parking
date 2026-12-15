'use strict';
/* The four tools in the header (Find a spot, My car, Scan a sign, Alerts) and the shared crowd data
   (reports and "how long did it take" check-ins). Anything that needs Claude (shared data, photo
   reading, web search) hides itself when the page runs outside Claude, e.g. as the installed web app. */

/* ---------- Claude capabilities, loaded once and only when needed ---------- */
const caps = {};
function cap(n) {
  if (caps[n]) return caps[n];
  if (!HAS_CLAUDE) return Promise.resolve(null);
  return (caps[n] = Promise.race([claude.use(n).catch(() => null), new Promise(r => setTimeout(() => r(null), 12000))]));
}

/* ---------- shared view helpers ---------- */
const EMPTY_FC = { type: 'FeatureCollection', features: [] };
function openView(html, keepSel) {
  if (!keepSel) {
    S.sel = null;
    setSelection(null);
  }
  if (S.mapReady && S.map.getSource('fd')) S.map.getSource('fd').setData(EMPTY_FC);
  S.back = null;
  openSheet();
  $('panel').innerHTML = `<button class="close" id="x" type="button" aria-label="Close">×</button>${html}`;
  $('x').onclick = () => {
    navOn(null);
    intro();
  };
  $('sheet').scrollTop = 0;
  navOn(null);
}
function navOn(id) {
  for (const b of document.querySelectorAll('#tools button')) b.classList.toggle('on', b.id === id);
}
const cellOf = (lng, lat) => `${CITY.id}:${Math.floor(lng / 0.004)}_${Math.floor(lat / 0.004)}`;
const walk = m => `${Math.max(1, Math.round(m / 80))} min walk`;
const box = (t, x) => `<div class="box"><b>${t}</b>${x}</div>`;
const isWeekend = p => p.wd === 0 || p.wd === 6;

/* =================== My car =================== */
let car = LS.get('pp-car');
if (car && car.city && car.city !== CITY.id) car = null; // a car saved in another city stays there
let confirmBad = false;

/** When must a car parked now move? Walks the next 48 hours of this curb's schedule. */
function moveBy(ctx, at) {
  const R = runs(ctx, new Date(Math.floor(at / 9e5) * 9e5), 48),
    cur = R[0],
    paid = R.find(r => r.state.rate);
  if (cur.kind === 'x' || cur.kind === 'l') return { bad: cur.label };
  for (const r of R) {
    if (r.kind === 'x' || r.kind === 'l') return { mb: Math.max(at, r.start), why: lc(r.label) + ' starts' };
    if (r.kind === 'm') {
      const lim = limitOf(r.state);
      if (!lim) continue;
      const t = Math.max(at, r.start) + lim * 60e3;
      if (t < r.end)
        return {
          pay: paid && paid.start < t ? Math.max(at, paid.start) : null,
          mb: t,
          why: `the ${dur(lim)} limit${r.start > at ? ' that starts ' + when(new Date(r.start), new Date()) : ''} runs out`,
        };
    }
  }
  return { mb: null, why: '' };
}
function parkHere() {
  const c = S.sel;
  if (!c) return;
  const at = Date.now(),
    mv = moveBy(c, at);
  if (mv.bad && !confirmBad) {
    confirmBad = true;
    toast(`Careful: ${mv.bad} here right now. Tap again to save anyway.`);
    return;
  }
  confirmBad = false;
  car = {
    city: CITY.id,
    lng: c.lng,
    lat: c.lat,
    si: c.s.id,
    side: c.side,
    zi: c.zone ? D.zones.indexOf(c.zone) : -1,
    at,
    title: curbTitle(c.s, c.side),
    mb: mv.mb,
    pay: mv.pay || null,
    why: mv.why || '',
    bad: mv.bad || '',
    warned: false,
    asked: false,
  };
  LS.set('pp-car', car);
  carbar();
  viewCar();
}
function leftCar() {
  car = null;
  LS.del('pp-car');
  carbar();
  viewCar();
}
function gcal(ms, ttl, loc) {
  const f = d =>
    new Date(d)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(ttl)}&dates=${f(ms - 15 * 60e3)}/${f(ms)}&details=${encodeURIComponent('Reminder from Parking check. Posted signs always win.')}&location=${encodeURIComponent(loc)}`;
}
function timeLeft(ms) {
  const m = Math.round((ms - Date.now()) / 60e3);
  if (m <= 0) return 'time’s up';
  const h = Math.floor(m / 60);
  return h ? `${h} h ${m % 60} min left` : `${m} min left`;
}
function carbar() {
  const b = $('carbar');
  if (!car) {
    b.hidden = true;
    return;
  }
  b.hidden = false;
  b.classList.toggle('late', !!(car.mb && Date.now() >= car.mb - 15 * 60e3));
  b.textContent = car.mb
    ? `Your car: move by ${when(new Date(car.mb), new Date())} · ${timeLeft(car.mb)}`
    : 'Your car: no move-by time in city data';
}
setInterval(() => {
  if (!car) return;
  carbar();
  if (car.mb && !car.warned && Date.now() >= car.mb - 15 * 60e3) {
    car.warned = true;
    LS.set('pp-car', car);
    toast(`Move your car by ${when(new Date(car.mb), new Date())}: ${car.why}.`);
  }
}, 30e3);

function viewCar() {
  if (!car) {
    openView(
      `<div class="intro"><h2>${ico('car')} My car</h2><p>Tap the curb where you parked, then press <b>I parked here</b>. You get a move-by time, a countdown, and a calendar reminder.</p>${box('Saved on this device only', 'Where you park stays on your phone.')}</div>`,
    );
    navOn('nav-car');
    return;
  }
  const c = car,
    now = new Date();
  openView(`<div class="where">Parked ${esc(when(new Date(c.at), now))}</div><div class="addr">${esc(c.title)}</div>
  <div class="big ${c.bad ? 'x' : c.mb ? 'm' : 'g'}"><b>${c.mb ? 'Move by ' + esc(when(new Date(c.mb), now)) : 'No move-by time found'}</b><small>${c.bad ? 'Warning: ' + esc(c.bad) + ' when you parked. ' : ''}${c.mb ? esc(timeLeft(c.mb)) + ', when ' + esc(c.why) + '.' : 'City data shows no limit or restriction in the next 48 hours. Check the signs for anything else.'}</small></div>
  ${c.pay ? `<div class="warn"><b>Pay the meter${c.pay > Date.now() ? ' from ' + esc(when(new Date(c.pay), now)) : ''}.</b> The move-by time assumes you pay.</div>` : ''}
  <div class="acts">${c.mb ? `<a class="pri" href="${gcal(c.mb, 'Move your car', c.title + ', ' + CITY.name)}" target="_blank" rel="noopener">Add reminder to Google Calendar</a>` : ''}<button type="button" id="cshow">Show on map</button><button type="button" id="cleft">I left</button></div>
  <a class="ext" href="${CITY.pay.url}" target="_blank" rel="noopener">Pay or extend in ${esc(CITY.pay.name)} ↗</a><p class="where" style="margin:4px 0 0">${esc(CITY.pay.note)}</p>
  <div id="ckin"></div>
  ${box('About alerts', 'While this page is open you’ll get a warning 15 minutes before your move-by time. A web page can’t notify you once it’s closed, so add the calendar reminder.')}`);
  navOn('nav-car');
  $('cshow').onclick = () => {
    S.map && S.map.flyTo({ center: [c.lng, c.lat], zoom: 17.3 });
    const s = segs[c.si];
    if (!s) return;
    S.sel = curbCtx(s, c.side, c.zi >= 0 ? D.zones[c.zi] : null, c.lng, c.lat);
    S.sel.spz = null;
    S.back = viewCar;
    renderCurb();
  };
  $('cleft').onclick = leftCar;
  if (!c.asked) askCheckin();
}
async function askCheckin() {
  const el = $('ckin'),
    db = await cap('db');
  if (!el || !db || !car || car.asked) return;
  el.innerHTML = `<h4>How long did it take to find this spot?</h4><p class="where" style="margin:0 0 8px">Your answer, without your name, helps show other drivers their odds near here.</p><div class="chips">${['Right away', 'Under 5 min', '5 to 15 min', 'Over 15 min'].map((l, i) => `<button type="button" data-w="${i}">${l}</button>`).join('')}<button type="button" data-w="-1">Skip</button></div>`;
  el.onclick = async e => {
    const b = e.target.closest('button');
    if (!b) return;
    const w = +b.dataset.w;
    car.asked = true;
    LS.set('pp-car', car);
    if (w < 0) {
      el.innerHTML = '';
      return;
    }
    const p = local(new Date(car.at));
    try {
      oddsCache.clear();
      await db
        .doc('checkins/' + crypto.randomUUID())
        .set({ cell: cellOf(car.lng, car.lat), we: isWeekend(p) ? 1 : 0, h: p.h, wait: w, ts: car.at });
      el.innerHTML = '<p class="where">Thanks. Your answer is saved.</p>';
    } catch (x) {
      el.innerHTML = '<p class="where">Couldn’t save that right now.</p>';
    }
  };
}
$('carbar').onclick = viewCar;

/* =================== Odds of finding a spot (from check-ins) =================== */
const oddsCache = new Map();
async function oddsHTML(lng, lat) {
  const db = await cap('db');
  if (!db) return '';
  const cell = cellOf(lng, lat),
    hit = oddsCache.get(cell);
  let docs;
  if (hit && Date.now() - hit.at < 120e3) docs = hit.docs;
  else {
    try {
      docs = (await db.collection('checkins').where('cell', '==', cell).limit(500).get()).docs.map(d => d.data());
      oddsCache.set(cell, { at: Date.now(), docs });
    } catch (e) {
      return '';
    }
  }
  const p = local(S.T),
    we = isWeekend(p) ? 1 : 0;
  const near = docs.filter(d => d.we === we && Math.min(Math.abs(d.h - p.h), 24 - Math.abs(d.h - p.h)) <= 2),
    n = near.length;
  if (n < 5)
    return box(
      'Odds of finding a spot',
      `Not enough check-ins near here around this time yet (${n} of 5 needed). When you park, tell us how long it took.`,
    );
  const pct = Math.round((near.filter(d => d.wait <= 1).length / n) * 100);
  return box(
    `Odds of finding a spot: ${pct}% within 5 minutes`,
    `Based on ${n} drivers who parked near here on ${we ? 'weekends' : 'weekdays'} around this time.`,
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
  const db = await cap('db');
  if (!db) return;
  try {
    db.collection('reports')
      .orderBy('ts', 'desc')
      .limit(300)
      .onSnapshot(
        snap => {
          reports = snap.docs
            .map(d => ({ id: d.id, ...d.data() }))
            .filter(
              r =>
                typeof r.lng === 'number' &&
                typeof r.lat === 'number' &&
                (!r.cell || r.cell.startsWith(CITY.id + ':') || !r.cell.includes(':')) &&
                inBounds(r.lng, r.lat),
            );
          drawReports();
          if (S.sel && $('xtra')) fillExtras();
        },
        () => {},
      );
  } catch (e) {}
}
const inBounds = (lng, lat) => {
  const [[w, s], [e, n]] = CITY.bounds;
  return lng >= w && lng <= e && lat >= s && lat <= n;
};
const liveReports = () => {
  const now = Date.now();
  return reports.filter(r => (r.until ? Date.parse(r.until + 'T23:59:59') >= now : now - r.ts < 60 * 864e5));
};
function drawReports() {
  if (!S.mapReady) return;
  const data = { type: 'FeatureCollection', features: liveReports().map(r => pointF([r.lng, r.lat])) };
  if (S.map.getSource('rp')) {
    S.map.getSource('rp').setData(data);
    return;
  }
  S.map.addSource('rp', { type: 'geojson', data });
  S.map.addLayer(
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
  const near = liveReports().filter(r => Math.hypot((r.lng - lng) * K, (r.lat - lat) * M) < 60);
  if (!near.length) return '';
  return `<h4>From drivers nearby</h4><ul class="rules">${near
    .slice(0, 6)
    .map(r => {
      const d = local(new Date(r.ts));
      return `<li><i style="background:#ff6f00"></i><span><b>${esc(r.kind || 'Report')}</b> ${esc(r.text || '')}<span class="src">${d.mo}/${d.d}/${String(d.y).slice(2)}${r.until ? ' · until ' + esc(r.until) : ''} · not checked by the city</span></span></li>`;
    })
    .join('')}</ul>`;
}
/** Crowd data under a curb card: nearby reports and odds. */
async function fillExtras() {
  const c = S.sel;
  if (!c || !HAS_CLAUDE) return;
  const o = await oddsHTML(c.lng, c.lat);
  if (S.sel === c && $('xtra')) $('xtra').innerHTML = reportsHTML(c.lng, c.lat) + o;
}
async function saveReport(kind, text, until, lng, lat) {
  const db = await cap('db');
  if (!db) throw new Error('no-db');
  await db
    .doc('reports/' + crypto.randomUUID())
    .set({ kind, text, until, lng: +lng.toFixed(6), lat: +lat.toFixed(6), cell: cellOf(lng, lat), ts: Date.now() });
}
function reportForm() {
  const c = S.sel;
  if (!c) return;
  const el = $('repbox');
  let kind = '';
  el.innerHTML = `<div class="form"><h4>Report a problem at this curb</h4><div class="chips" id="rk">${KINDS.map((k, i) => `<button type="button" data-i="${i}">${k}</button>`).join('')}</div>
  <label>Details<textarea id="rt" maxlength="280" rows="3" placeholder="For example: Temporary No Parking 7 AM to 5 PM for a move"></textarea></label>
  <label>Valid until (optional)<input type="date" id="ru"></label>
  <p class="where">Reports are shared with everyone who uses this app, without your name.</p><div class="acts"><button type="button" class="pri" id="rs">Send report</button><button type="button" id="rc">Cancel</button></div></div>`;
  $('rk').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    kind = KINDS[+b.dataset.i];
    for (const x of $('rk').children) x.classList.toggle('on', x === b);
  };
  $('rc').onclick = () => (el.innerHTML = '');
  $('rs').onclick = async () => {
    if (!kind) {
      toast('Pick what kind of problem it is.');
      return;
    }
    $('rs').disabled = true;
    try {
      await saveReport(kind, $('rt').value.trim().slice(0, 280), $('ru').value || null, c.lng, c.lat);
      el.innerHTML = '<p class="where">Thanks. Your report is on the map.</p>';
    } catch (e) {
      $('rs').disabled = false;
      toast(
        e && e.code === 'permission-denied'
          ? 'You can view reports but not add them with your access.'
          : 'Couldn’t send the report. Try again.',
      );
    }
  };
  el.scrollIntoView({ block: 'nearest' });
}

/* =================== Scan a sign =================== */
let scanCtx = null;
function viewScan() {
  scanCtx = S.sel ? { ...S.sel } : null;
  openView(
    `<div class="intro"><h2>${ico('scan')} Scan a sign</h2><p>Take a photo of the whole sign stack. Claude reads it and tells you, in plain words, whether you can park here right now and until when.</p></div>
  <div class="zone" style="margin-bottom:8px">${scanCtx ? 'For ' + esc(curbTitle(scanCtx.s, scanCtx.side)) : 'Tip: tap the curb on the map first, so the answer also uses city data and can be shared there.'}</div>
  <label class="file pri" for="sfile">Take or choose a photo</label><input type="file" id="sfile" accept="image/*" capture="environment" hidden>
  <div id="scanout"></div>
  ${box('How it works', 'The photo goes to Claude to be read and isn’t stored. Always check the answer against the sign.')}`,
    true,
  );
  S.sel = null;
  navOn('nav-scan');
  $('sfile').onchange = e => {
    const f = e.target.files && e.target.files[0];
    if (f) scan(f);
  };
}
async function shrink(file) {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((res, rej) => {
      const i = new Image();
      i.onload = () => res(i);
      i.onerror = rej;
      i.src = url;
    });
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight)),
      cv = document.createElement('canvas');
    cv.width = Math.round(img.naturalWidth * k);
    cv.height = Math.round(img.naturalHeight * k);
    cv.getContext('2d').drawImage(img, 0, 0, cv.width, cv.height);
    return await new Promise(r => cv.toBlob(r, 'image/jpeg', 0.85));
  } finally {
    URL.revokeObjectURL(url);
  }
}
async function scan(file) {
  const out = $('scanout'),
    say = (t, x) => (out.innerHTML = box(t, x));
  say('Reading the sign…', 'This takes a few seconds.');
  const sample = await cap('sample');
  if (!sample)
    return say('Sign reading isn’t available here', 'It needs you signed in to Claude in a browser or the Claude app.');
  let lim = {};
  try {
    lim = await sample.limits();
  } catch (e) {}
  if (!lim.images) return say('Photo reading isn’t available in this view', 'Try the Claude app or claude.ai in a browser.');
  let blob;
  try {
    blob = await shrink(file);
  } catch (e) {
    return say('Couldn’t open that photo', 'Try a JPEG or PNG.');
  }
  const p = local(new Date()),
    sc = scanCtx;
  const known = sc
    ? runs(sc, new Date(Math.floor(Date.now() / 9e5) * 9e5), 24)
        .slice(0, 4)
        .map(r => `${shortWhen(new Date(r.start), new Date())}: ${r.label}`)
        .join('; ')
    : '';
  const prompt = `You read street parking signs in ${CITY.name}. The photo shows a parking sign stack. Right now it is ${DFULL[p.wd]} ${p.mo}/${p.d}/${p.y}, ${hm(p.h, p.mi)} local time.${sc ? ` The driver is at ${curbTitle(sc.s, sc.side)}. City data for this curb says: ${known}.` : ''}
Read every sign exactly. Decide if a regular passenger car without permits may park right now, and until when. Do not guess text you cannot read. If the photo is not a parking sign or is unreadable, say so.
Reply with JSON only: {"readable":true|false,"verdict":"yes"|"no"|"limited"|"unclear","headline":"under 60 characters, e.g. Yes, 2-hour limit until 6 PM","detail":"one or two plain sentences","until":"time text or null","signs":["each sign transcribed in plain words"],"confidence":"high"|"medium"|"low"}`;
  let r;
  try {
    r = await sample.json(prompt, { images: [blob], modelTier: 'default' });
  } catch (e) {
    return e && e.code === 'rate_limited'
      ? say('Too many scans right now', 'Wait a minute and try again.')
      : say('Couldn’t read the sign', 'Try again with a closer, sharper photo.');
  }
  if (!r || r.readable === false)
    return say('Couldn’t read a parking sign', 'Get closer so the whole sign stack fills the photo, and avoid glare.');
  const k = { yes: 'g', no: 'x', limited: 'm' }[r.verdict] || 'u',
    signs = Array.isArray(r.signs) ? r.signs.map(String).slice(0, 8) : [];
  out.innerHTML = `<div class="big ${k}"><b>${esc(r.headline || 'Read the details below')}</b><small>${esc(r.detail || '')}</small></div>
  <p class="conf">Claude’s read, confidence ${esc(r.confidence || 'unknown')}. Double-check it against the sign.</p>
  ${signs.length ? `<h4>What the signs say</h4><ul class="rules">${signs.map(x => `<li><i style="background:var(--ink)"></i><span>${esc(x)}</span></li>`).join('')}</ul>` : ''}
  ${sc && signs.length ? '<div class="acts"><button type="button" class="pri" id="ssave">Share these signs on the map</button></div>' : ''}`;
  if ($('ssave'))
    $('ssave').onclick = async () => {
      try {
        await saveReport('Sign reading from a photo', signs.join(' · ').slice(0, 280), null, sc.lng, sc.lat);
        $('ssave').disabled = true;
        $('ssave').textContent = 'Shared on the map';
      } catch (e) {
        toast('Couldn’t share it right now.');
      }
    };
}

/* =================== Find a spot =================== */
/** Posted garage price for a stay of `mins`: the smallest "Up to N hours" tier that covers it,
    or an hourly rate times the hours (within any "Max N hours" note). */
function garagePrice(g, mins) {
  let best = null;
  for (const [label, price, note] of g[4]) {
    const v = parseFloat(String(price).replace(/[^0-9.]/g, ''));
    if (!v) continue;
    const up = /Up to (\d+)\s*(hours?|min)/i.exec(label);
    if (up) {
      const t = +up[1] * (/min/i.test(up[2]) ? 1 : 60);
      if (t >= mins && (!best || t < best.t)) best = { t, v };
    } else if (/per hour/i.test(label)) {
      const mx = /Max (\d+) Hours?/i.exec(note || '');
      if (!mx || +mx[1] * 60 >= mins) best = best || { t: mins, v: v * Math.ceil(mins / 60) };
    }
  }
  return best ? best.v : null;
}
/** Is this curb legal for every 15 minutes of the stay? Returns cost, or why not. */
function evalStay(ctx, steps, mins) {
  const paid = new Map(); // meter band -> minutes paid at it
  for (const [d, p, len] of steps) {
    const state = stateAt(ctx, d, p);
    if (state.kind === 'x' || state.kind === 'l') return null;
    if (state.kind === 'u' || state.kind === 'c') return { unknown: 1 };
    if (state.kind === 'p') return { permit: 1 };
    if (state.kind === 'm') {
      const l = limitOf(state);
      if (l && l < mins) return null;
      if (state.rate) paid.set(state.rate, (paid.get(state.rate) || 0) + len);
    }
  }
  let cost = 0;
  for (const [band, m] of paid) cost += CITY.stayCost ? CITY.stayCost(ctx, band, m) : (CITY.rate(ctx, band).perHour * m) / 60;
  return { ok: 1, cost };
}
let findState = LS.get('pp-find') || {};
if (findState.city !== CITY.id) findState = { city: CITY.id };
function viewFind() {
  const p = local(new Date()),
    v = findState;
  openView(`<div class="intro"><h2>${ico('find')} Find a spot</h2><p>Where are you going, when, and for how long? You get the closest curbs that stay legal for your whole visit, with the cost, plus garage prices.</p></div>
  <form id="ff" class="form"><label>Destination<input id="fq" list="names" required placeholder="Address, like ${esc(CITY.example)}" value="${esc(v.q || '')}" autocomplete="off"></label>
  <div class="row2"><label>Arriving<input type="datetime-local" id="fa" value="${esc(v.a || `${p.ymd}T${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`)}"></label>
  <label>Staying<select id="fdur">${[
    [60, '1 hour'],
    [120, '2 hours'],
    [180, '3 hours'],
    [240, '4 hours'],
    [480, '8 hours'],
    [720, 'Overnight, 12 hours'],
  ]
    .map(([m, l]) => `<option value="${m}" ${+(v.d || 120) === m ? 'selected' : ''}>${l}</option>`)
    .join('')}</select></label></div>
  <button class="pri wide" type="submit">Find legal spots</button></form><div id="fout"></div>`);
  navOn('nav-find');
  $('ff').onsubmit = async e => {
    e.preventDefault();
    await allReady();
    findState = { city: CITY.id, q: $('fq').value, a: $('fa').value, d: $('fdur').value };
    LS.set('pp-find', findState);
    runFind();
  };
  if (v.res) allReady().then(runFind);
}
/** Every curb side within ~550 m of the destination, scored by walk time plus cost. */
function findCurbs(g, steps, mins) {
  const res = [],
    seen = new Set(),
    gx = Math.floor(g.lng / 0.004),
    gy = Math.floor(g.lat / 0.004);
  let unknown = 0,
    permit = 0;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const s of grid.get(gx + i + ',' + (gy + j)) || []) {
        if (seen.has(s) || NOPARK.has(s.cls)) continue;
        seen.add(s);
        if (dist(g.lng, g.lat, s.co) > 550) continue;
        for (const side of ['L', 'R']) {
          const zl = zside.get(s.id + side),
            opts = zl && zl.length ? zl.map(i => D.zones[i]).filter(z => z.len >= 6) : [null];
          let best = null;
          for (const z of opts) {
            const m = mid(z ? z[0] : s.co),
              ctx = curbCtx(s, side, z, m[0], m[1]),
              r = evalStay(ctx, steps, mins);
            if (!r) continue;
            if (r.unknown) {
              unknown++;
              break;
            }
            if (r.permit) {
              permit++;
              break;
            }
            const w = Math.hypot((m[0] - g.lng) * K, (m[1] - g.lat) * M) * 1.25;
            if (!best || w + r.cost * 40 < best.w + best.cost * 40) best = { ...r, w, s, side, z, lng: m[0], lat: m[1] };
          }
          if (best) res.push(best);
        }
      }
  res.sort((a, b) => a.w - b.w);
  const titles = new Set(),
    top = res
      .filter(r => {
        const t = curbTitle(r.s, r.side);
        if (titles.has(t)) return false;
        titles.add(t);
        return true;
      })
      .slice(0, 8);
  return { top, unknown, permit };
}
function runFind() {
  const out = $('fout'),
    v = findState,
    g = geocode(v.q || '');
  if (!g) {
    out.innerHTML = box('Couldn’t find that address', `Try a number and street, like ${esc(CITY.example)}.`);
    return;
  }
  const m = /(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(v.a || ''),
    arr = m ? fromLocal(+m[1], +m[2], +m[3], +m[4], +m[5]) : new Date(),
    mins = +v.d || 120;
  // Rules change on quarter hours, so check the arrival moment, then every quarter hour after it, weighting each by its length.
  const steps = [],
    end = +arr + mins * 60e3;
  for (let t = +arr; t < end;) {
    const nx = Math.min(end, (Math.floor(t / 9e5) + 1) * 9e5),
      d = new Date(t);
    steps.push([d, local(d), (nx - t) / 60e3]);
    t = nx;
  }
  const { top, unknown, permit } = findCurbs(g, steps, mins);
  const gar = D.garages
    .map(x => ({ x, w: Math.hypot((x[2][0] - g.lng) * K, (x[2][1] - g.lat) * M) * 1.25, p: garagePrice(x, mins) }))
    .filter(o => o.w < 1800)
    .sort((a, b) => (a.p ?? 999) - (b.p ?? 999) || a.w - b.w)
    .slice(0, 3);
  findState.res = 1;
  LS.set('pp-find', findState);
  out.innerHTML = `<h4>Curbs legal for your whole stay</h4><p class="where" style="margin:0 0 6px">Arriving ${esc(when(arr, new Date()))}, staying ${mins >= 60 ? mins / 60 + ' h' : mins + ' min'}, near ${esc(curbTitle(g.s, g.side).replace(/, \w+ side$/, ''))}.</p>
  ${top.length ? `<ul class="sched res">${top.map((r, i) => `<li data-r="${i}"><i style="background:${r.cost ? 'var(--amb)' : 'var(--grn)'}"></i><span class="t">${esc(walk(r.w))}<small>${r.cost ? esc(money(r.cost)) : 'Free'}</small></span><span>${esc(curbTitle(r.s, r.side))}${r.z ? '<small class="where"> · exact curb</small>' : ''}</span></li>`).join('')}</ul>` : box('No curb in city data stays legal for that whole stay', 'Try a shorter stay or a different time, or use a garage below.')}
  ${unknown || permit ? `<p class="where" style="margin-top:8px">${unknown ? `${unknown} nearby block sides have no published signs and might also work; check them in person. ` : ''}${permit ? `${permit} are permit blocks with visitor limits that aren’t in the data.` : ''}</p>` : ''}
  <h4>Garages and lots nearby</h4>${gar.length ? `<ul class="sched res">${gar.map((o, i) => `<li data-g="${i}"><i style="background:#15181c"></i><span class="t">${esc(walk(o.w))}<small>${o.p != null ? '$' + o.p + ' posted' : 'see rates'}</small></span><span>${esc(o.x[0])}<small class="where"> · ${esc(o.x[1])}</small></span></li>`).join('')}</ul>` : '<p class="where">No public garage or lot in our data within about 20 minutes’ walk.</p>'}
  <div class="acts">${CITY.book.map(([n, u]) => `<a href="${u}" target="_blank" rel="noopener">Book on ${n} ↗</a>`).join('')}</div>
  <p class="fine">Costs use the city’s meter rates for each 15 minutes you’d be paying. Private garages aren’t in public data; the booking sites list many of them.</p>`;
  showFindOnMap(top, g);
  for (const li of out.querySelectorAll('[data-r]'))
    li.onclick = () => {
      const r = top[+li.dataset.r];
      setTime(arr, false);
      S.sel = curbCtx(r.s, r.side, r.z, r.lng, r.lat);
      S.sel.spz = null;
      S.back = viewFind;
      renderCurb();
      S.map.flyTo({ center: [r.lng, r.lat], zoom: 17.3 });
    };
  for (const li of out.querySelectorAll('[data-g]'))
    li.onclick = () => {
      const o = gar[+li.dataset.g];
      showGarage(o.x);
      S.back = viewFind;
      S.map.flyTo({ center: o.x[2], zoom: 16.5 });
    };
}
function showFindOnMap(top, g) {
  if (!S.mapReady) return;
  const map = S.map,
    fd = { type: 'FeatureCollection', features: top.map(r => lineF(r.z ? r.z[0] : r.s.co)).concat([pointF([g.lng, g.lat])]) };
  if (map.getSource('fd')) map.getSource('fd').setData(fd);
  else {
    map.addSource('fd', { type: 'geojson', data: fd });
    map.addLayer(
      {
        id: 'fdl',
        type: 'line',
        source: 'fd',
        filter: ['==', ['geometry-type'], 'LineString'],
        paint: {
          'line-color': '#00b3a4',
          'line-width': ['interpolate', ['linear'], ['zoom'], 12, 4, 18, 14],
          'line-opacity': 0.55,
        },
      },
      'selc',
    );
    map.addLayer(
      {
        id: 'fdp',
        type: 'circle',
        source: 'fd',
        filter: ['==', ['geometry-type'], 'Point'],
        paint: { 'circle-radius': 9, 'circle-color': '#00b3a4', 'circle-stroke-color': '#fff', 'circle-stroke-width': 3 },
      },
      'selc',
    );
  }
  const pts = top.map(r => [r.lng, r.lat]).concat([[g.lng, g.lat]]);
  const b = pts.reduce(
    (a, p) => [Math.min(a[0], p[0]), Math.min(a[1], p[1]), Math.max(a[2], p[0]), Math.max(a[3], p[1])],
    [180, 90, -180, -90],
  );
  map.fitBounds(
    [
      [b[0], b[1]],
      [b[2], b[3]],
    ],
    {
      padding: { top: 60, bottom: matchMedia('(max-width:899px)').matches ? innerHeight * 0.55 : 60, left: 40, right: 40 },
      maxZoom: 17,
      duration: 600,
    },
  );
}

/* =================== Snow and event alerts (web search through Claude) =================== */
function viewAlerts() {
  const c = LS.get('pp-alerts-' + CITY.id);
  openView(
    `<div class="intro"><h2>${ico('alert')} Snow and event check</h2><p>Searches the web now for snow emergencies or parking suspensions in ${esc(CITY.name)}, and for big games and events in the next week.</p></div>
  <div class="acts"><button type="button" class="pri" id="achk">${c ? 'Check again' : 'Check now'}</button></div><div id="aout"></div>
  ${box('About alerts', 'This checks when you ask. A web page can’t send alerts once it’s closed.')}`,
    true,
  );
  navOn('nav-alerts');
  $('achk').onclick = checkAlerts;
  if (c) showAlerts(c);
}
async function checkAlerts() {
  const out = $('aout');
  out.innerHTML = box('Searching…', 'This can take 20 to 40 seconds.');
  const sample = await cap('sample');
  let lim = {};
  try {
    lim = sample ? await sample.limits() : {};
  } catch (e) {}
  if (!sample || !lim.webSearch) {
    out.innerHTML = box('Web search isn’t available in this view', 'Try claude.ai in a browser or the Claude app.');
    return;
  }
  const p = local(new Date()),
    A = CITY.alerts;
  const prompt = `Today is ${DFULL[p.wd]} ${p.ymd}, local time ${hm(p.h, p.mi)}. Search the web and answer two questions with current, sourced facts only:
1) ${A.snow}
2) ${A.events}
Reply with JSON only: {"snow":{"declared":true|false,"summary":"one sentence"},"events":[{"date":"YYYY-MM-DD","time":"7:30 PM or TBD","what":"e.g. home team vs visitor","venue":"venue name"}],"sources":[{"title":"...","url":"https://..."}]}. Use an empty events list if none. Never invent events.`;
  try {
    const c = { at: Date.now(), r: await sample.json(prompt, { webSearch: true, modelTier: 'default' }) };
    LS.set('pp-alerts-' + CITY.id, c);
    showAlerts(c);
  } catch (e) {
    out.innerHTML = box(
      e && e.code === 'rate_limited' ? 'Too many checks right now' : 'The check didn’t finish',
      'Try again in a minute.',
    );
  }
}
function showAlerts(c) {
  const out = $('aout');
  if (!out) return;
  const r = c.r || {},
    sn = r.snow || {},
    ev = Array.isArray(r.events) ? r.events.slice(0, 12) : [],
    A = CITY.alerts;
  const src = Array.isArray(r.sources) ? r.sources.filter(x => x && /^https:\/\//.test(String(x.url))).slice(0, 6) : [];
  const day = s => {
    const m = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(s || ''));
    return m ? `${DN[new Date(Date.UTC(+m[1], m[2] - 1, +m[3])).getUTCDay()]} ${+m[2]}/${+m[3]}` : String(s || '');
  };
  out.innerHTML = `<p class="where">Checked ${esc(when(new Date(c.at), new Date()))}</p>
  <div class="big ${sn.declared ? 'x' : 'g'}"><b>${sn.declared ? 'Snow emergency or suspension in effect' : 'No snow emergency found'}</b><small>${esc(sn.summary || '')}</small></div>
  ${sn.declared && A.pastStorms ? `<div class="warn"><b>What happened in past storms.</b> ${esc(A.pastStorms)}</div>` : ''}
  ${sn.declared && CITY.snow && !S.snowOn ? '<div class="acts"><button type="button" class="pri" id="snowon">Show snow routes as no parking</button></div>' : ''}
  <h4>Games and events, next 7 days</h4>${ev.length ? `<ul class="sched">${ev.map(x => `<li><i style="background:var(--pur)"></i><span class="t">${esc(day(x.date))}<small>${esc(x.time || '')}</small></span><span>${esc(x.what || '')}<small class="where"> · ${esc(x.venue || '')}</small></span></li>`).join('')}</ul><p class="where">${esc(A.venueNote)}</p>` : '<p class="where">None found.</p>'}
  ${src.length ? `<h4>Sources</h4><ul class="srcs">${src.map(x => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title || x.url)}</a></li>`).join('')}</ul>` : ''}`;
  if ($('snowon'))
    $('snowon').onclick = () => {
      $('snow').checked = true;
      $('snow').dispatchEvent(new Event('change'));
      toast('Snow routes now show as no parking.');
      showAlerts(c);
    };
}

/* =================== header wiring =================== */
for (const [id, n, fn] of [
  ['nav-find', 'find', viewFind],
  ['nav-car', 'car', viewCar],
  ['nav-scan', 'scan', viewScan],
  ['nav-alerts', 'alert', viewAlerts],
]) {
  $(id).insertAdjacentHTML('afterbegin', ico(n));
  $(id).onclick = fn;
}
$('nav-scan').hidden = $('nav-alerts').hidden = !HAS_CLAUDE;
