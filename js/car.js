'use strict';
/* My car: where you parked, when to move, a calendar reminder, and the "how long did it take" check-in. */

/* =================== My car =================== */
let car = storage.get('pp-car');
if (car && car.city && car.city !== CITY.id) car = null; // a car saved in another city stays there
let confirmBad = false;

/** When must a car parked now move? Walks the next 48 hours of this curb's schedule. */
function moveBy(ctx, at) {
  const schedule = runs(ctx, new Date(Math.floor(at / 9e5) * 9e5), 48),
    cur = schedule[0],
    paid = schedule.find(run => run.state.rate);
  if (cur.kind === 'x' || cur.kind === 'l') return { bad: cur.label };
  for (const run of schedule) {
    if (run.kind === 'x' || run.kind === 'l') return { mb: Math.max(at, run.start), why: lowerFirst(run.label) + ' starts' };
    if (run.kind === 'm') {
      const lim = limitOf(run.state);
      if (!lim) continue;
      const deadline = Math.max(at, run.start) + lim * 60e3;
      if (deadline < run.end)
        return {
          pay: paid && paid.start < deadline ? Math.max(at, paid.start) : null,
          mb: deadline,
          why: `the ${durationText(lim)} limit${run.start > at ? ' that starts ' + when(new Date(run.start), new Date()) : ''} runs out`,
        };
    }
  }
  return { mb: null, why: '' };
}
function parkHere() {
  const curb = appState.sel;
  if (!curb) return;
  const at = Date.now(),
    move = moveBy(curb, at);
  if (move.bad && !confirmBad) {
    confirmBad = true;
    toast(`Careful: ${move.bad} here right now. Tap again to save anyway.`);
    return;
  }
  confirmBad = false;
  car = {
    city: CITY.id,
    lng: curb.lng,
    lat: curb.lat,
    si: curb.s.id,
    side: curb.side,
    zi: curb.zone ? cityData.zones.indexOf(curb.zone) : -1,
    at,
    title: curbTitle(curb.s, curb.side),
    mb: move.mb,
    pay: move.pay || null,
    why: move.why || '',
    bad: move.bad || '',
    warned: false,
    asked: false,
  };
  storage.set('pp-car', car);
  carbar();
  viewCar();
}
function leftCar() {
  car = null;
  storage.del('pp-car');
  carbar();
  viewCar();
}
function calendarLink(time, ttl, loc) {
  const stamp = date =>
    new Date(date)
      .toISOString()
      .replace(/[-:]/g, '')
      .replace(/\.\d{3}/, '');
  return `https://calendar.google.com/calendar/render?action=TEMPLATE&text=${encodeURIComponent(ttl)}&dates=${stamp(time - 15 * 60e3)}/${stamp(time)}&details=${encodeURIComponent('Reminder from Parking check. Posted signs always win.')}&location=${encodeURIComponent(loc)}`;
}
function timeLeft(time) {
  const minutesLeft = Math.round((time - Date.now()) / 60e3);
  if (minutesLeft <= 0) return 'time’s up';
  const hoursLeft = Math.floor(minutesLeft / 60);
  return hoursLeft ? `${hoursLeft} h ${minutesLeft % 60} min left` : `${minutesLeft} min left`;
}
function carbar() {
  const bar = $('carbar');
  if (!car) {
    bar.hidden = true;
    return;
  }
  bar.hidden = false;
  bar.classList.toggle('late', !!(car.mb && Date.now() >= car.mb - 15 * 60e3));
  bar.textContent = car.mb
    ? `Your car: move by ${when(new Date(car.mb), new Date())} · ${timeLeft(car.mb)}`
    : 'Your car: no move-by time in city data';
}
setInterval(() => {
  if (!car) return;
  carbar();
  if (car.mb && !car.warned && Date.now() >= car.mb - 15 * 60e3) {
    car.warned = true;
    storage.set('pp-car', car);
    toast(`Move your car by ${when(new Date(car.mb), new Date())}: ${car.why}.`);
  }
}, 30e3);

function viewCar() {
  if (!car) {
    openView(
      `<div class="intro"><h2>${icon('car')} My car</h2><p>Tap the curb where you parked, then press <b>I parked here</b>. You get a move-by time, a countdown, and a calendar reminder.</p>${infoBox('Saved on this device only', 'Where you park stays on your phone.')}</div>`,
    );
    navOn('nav-car');
    return;
  }
  const saved = car,
    now = new Date();
  openView(`<div class="where">Parked ${escapeHtml(when(new Date(saved.at), now))}</div><div class="addr">${escapeHtml(saved.title)}</div>
  <div class="big ${saved.bad ? 'x' : saved.mb ? 'm' : 'g'}"><b>${saved.mb ? 'Move by ' + escapeHtml(when(new Date(saved.mb), now)) : 'No move-by time found'}</b><small>${saved.bad ? 'Warning: ' + escapeHtml(saved.bad) + ' when you parked. ' : ''}${saved.mb ? escapeHtml(timeLeft(saved.mb)) + ', when ' + escapeHtml(saved.why) + '.' : 'City data shows no limit or restriction in the next 48 hours. Check the signs for anything else.'}</small></div>
  ${saved.pay ? `<div class="warn"><b>Pay the meter${saved.pay > Date.now() ? ' from ' + escapeHtml(when(new Date(saved.pay), now)) : ''}.</b> The move-by time assumes you pay.</div>` : ''}
  <div class="acts">${saved.mb ? `<a class="pri" href="${calendarLink(saved.mb, 'Move your car', saved.title + ', ' + CITY.name)}" target="_blank" rel="noopener">Add reminder to Google Calendar</a>` : ''}<button type="button" id="cshow">Show on map</button><button type="button" id="cleft">I left</button></div>
  <a class="ext" href="${CITY.pay.url}" target="_blank" rel="noopener">Pay or extend in ${escapeHtml(CITY.pay.name)} ↗</a><p class="where" style="margin:4px 0 0">${escapeHtml(CITY.pay.note)}</p>
  <div id="ckin"></div>
  ${infoBox('About alerts', 'While this page is open you’ll get a warning 15 minutes before your move-by time. A web page can’t notify you once it’s closed, so add the calendar reminder.')}`);
  navOn('nav-car');
  $('cshow').onclick = () => {
    appState.map && appState.map.flyTo({ center: [saved.lng, saved.lat], zoom: 17.3 });
    const segment = segments[saved.si];
    if (!segment) return;
    appState.sel = curbCtx(segment, saved.side, saved.zi >= 0 ? cityData.zones[saved.zi] : null, saved.lng, saved.lat);
    appState.sel.spz = null;
    appState.back = viewCar;
    renderCurb();
  };
  $('cleft').onclick = leftCar;
  if (!saved.asked) askCheckin();
}
async function askCheckin() {
  const checkinBox = $('ckin'),
    db = await capability('db');
  if (!checkinBox || !db || !car || car.asked) return;
  checkinBox.innerHTML = `<h4>How long did it take to find this spot?</h4><p class="where" style="margin:0 0 8px">Your answer, without your name, helps show other drivers their odds near here.</p><div class="chips">${['Right away', 'Under 5 min', '5 to 15 min', 'Over 15 min'].map((label, i) => `<button type="button" data-w="${i}">${label}</button>`).join('')}<button type="button" data-w="-1">Skip</button></div>`;
  checkinBox.onclick = async event => {
    const button = event.target.closest('button');
    if (!button) return;
    const waitMinutes = +button.dataset.w;
    car.asked = true;
    storage.set('pp-car', car);
    if (waitMinutes < 0) {
      checkinBox.innerHTML = '';
      return;
    }
    const parkedAt = cityClock(new Date(car.at));
    try {
      oddsCache.clear();
      await db
        .doc('checkins/' + crypto.randomUUID())
        .set({ cell: cellOf(car.lng, car.lat), we: isWeekend(parkedAt) ? 1 : 0, h: parkedAt.h, wait: waitMinutes, ts: car.at });
      checkinBox.innerHTML = '<p class="where">Thanks. Your answer is saved.</p>';
    } catch (x) {
      checkinBox.innerHTML = '<p class="where">Couldn’t save that right now.</p>';
    }
  };
}
$('carbar').onclick = viewCar;
