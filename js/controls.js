'use strict';
/* Header and sheet controls: time menu, address search, location, city switcher, sheet dragging. */

/* ---------- time ---------- */
const DAYS_AHEAD = 30,
  MINUTE_STEP = 5,
  ROW_HEIGHT = 40; // must match .wheel li height in css/app.css

/** Calendar day `offset` days from today in the city, as a clock (noon avoids DST edges). */
function dayFromToday(offset) {
  const today = cityClock(new Date());
  return cityClock(new Date(fromLocal(today.y, today.mo, today.d, 12, 0).getTime() + offset * 864e5));
}
function dayLabel(offset, clock) {
  if (offset === 0) return 'Today';
  if (offset === 1) return 'Tomorrow';
  return `${DAY_NAMES[clock.wd]}, ${MONTH_NAMES[clock.mo - 1]} ${clock.d}`;
}

function setTime(date, isLive) {
  appState.T = date;
  appState.live = isLive;
  const clock = cityClock(date),
    offset = daysBetween(dayFromToday(0), clock);
  const day = offset >= 0 && offset < 7 ? (offset < 2 ? dayLabel(offset) : DAY_NAMES[clock.wd]) : `${clock.mo}/${clock.d}`;
  $('tbtn').textContent = isLive ? 'Now' : `${day} ${clockText(clock.h, clock.mi)}`;
  $('tbtn').classList.toggle('on', !isLive);
  if (appState.styled) {
    restyle();
    if (appState.sel) renderCurb();
  }
}
const daysBetween = (from, to) => Math.round((Date.UTC(to.y, to.mo - 1, to.d) - Date.UTC(from.y, from.mo - 1, from.d)) / 864e5);

/**
 * A scroll wheel like the iOS and Google Maps time pickers: a list that snaps to a row,
 * with the row in the middle band being the value. Arrow keys work too.
 */
function wheel(label, items) {
  const list = document.createElement('ul');
  list.className = 'wheel';
  list.tabIndex = 0;
  list.setAttribute('role', 'listbox');
  list.setAttribute('aria-label', label);
  list.innerHTML = items.map(text => `<li role="option">${escapeHtml(text)}</li>`).join('');
  const control = {
    el: list,
    get index() {
      return Math.max(0, Math.min(items.length - 1, Math.round(list.scrollTop / ROW_HEIGHT)));
    },
    set index(i) {
      list.scrollTop = i * ROW_HEIGHT;
      mark();
    },
  };
  const mark = () => {
    const selected = control.index;
    list.querySelectorAll('li').forEach((row, i) => row.setAttribute('aria-selected', i === selected));
  };
  let settle;
  list.addEventListener('scroll', () => {
    clearTimeout(settle);
    settle = setTimeout(mark, 80);
  });
  list.addEventListener('click', event => {
    const row = event.target.closest('li');
    if (row) list.scrollTo({ top: [...list.children].indexOf(row) * ROW_HEIGHT, behavior: 'smooth' });
  });
  list.addEventListener('keydown', event => {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    control.index = control.index + step;
  });
  return control;
}

const timeWheels = {
  day: wheel(
    'Day',
    Array.from({ length: DAYS_AHEAD }, (_, i) => dayLabel(i, dayFromToday(i))),
  ),
  hour: wheel(
    'Hour',
    Array.from({ length: 12 }, (_, i) => String(i + 1)),
  ),
  minute: wheel(
    'Minute',
    Array.from({ length: 60 / MINUTE_STEP }, (_, i) => String(i * MINUTE_STEP).padStart(2, '0')),
  ),
  meridiem: wheel('AM or PM', ['AM', 'PM']),
};
$('wheels').append(...Object.values(timeWheels).map(control => control.el));

function openPop() {
  $('pop').hidden = $('scrim').hidden = false;
  $('tbtn').setAttribute('aria-expanded', 'true');
  // Day names are relative ("Today"), so refresh them in case the date has turned over.
  timeWheels.day.el.querySelectorAll('li').forEach((row, i) => (row.textContent = dayLabel(i, dayFromToday(i))));
  const clock = cityClock(appState.T),
    offset = daysBetween(dayFromToday(0), clock);
  timeWheels.day.index = Math.max(0, Math.min(DAYS_AHEAD - 1, offset));
  timeWheels.hour.index = (clock.h % 12 || 12) - 1;
  timeWheels.minute.index = Math.round(clock.mi / MINUTE_STEP) % (60 / MINUTE_STEP);
  timeWheels.meridiem.index = clock.h < 12 ? 0 : 1;
  timeWheels.day.el.focus({ preventScroll: true });
}
function closePop() {
  $('pop').hidden = $('scrim').hidden = true;
  $('tbtn').setAttribute('aria-expanded', 'false');
}
$('tbtn').onclick = () => ($('pop').hidden ? openPop() : closePop());
$('scrim').onclick = closePop;
$('tnow').onclick = () => {
  setTime(new Date(), true);
  closePop();
};
$('tdone').onclick = () => {
  const day = dayFromToday(timeWheels.day.index),
    hour = ((timeWheels.hour.index + 1) % 12) + timeWheels.meridiem.index * 12;
  setTime(fromLocal(day.y, day.mo, day.d, hour, timeWheels.minute.index * MINUTE_STEP), false);
  closePop();
};
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !$('pop').hidden) closePop();
});
$('snowrow').hidden = !CITY.snow;
$('snow').checked = appState.snowOn;
$('snow').addEventListener('change', event => {
  appState.snowOn = event.target.checked;
  storage.set('pp-snow', appState.snowOn ? 1 : 0);
  if (appState.styled) {
    restyle();
    if (appState.sel) renderCurb();
  }
});
setInterval(() => {
  if (appState.live) setTime(new Date(), true);
}, 60e3);

/* ---------- city switcher: reloads into the other city's data ---------- */
$('city').innerHTML = Object.values(CITIES)
  .map(city => `<option value="${city.id}"${city.id === CITY.id ? ' selected' : ''}>${escapeHtml(city.short)}</option>`)
  .join('');
$('city').onchange = event => {
  storage.set('pp-city', event.target.value);
  location.hash = event.target.value;
  location.reload();
};

/* ---------- address search ---------- */
const STREET_WORDS = {
  STREET: 'ST',
  AVENUE: 'AVE',
  ROAD: 'RD',
  PLACE: 'PL',
  BOULEVARD: 'BLVD',
  DRIVE: 'DR',
  WEST: 'W',
  EAST: 'E',
  NORTH: 'N',
  SOUTH: 'S',
};
/** "1800 Spruce St" -> { s, side, lng, lat } on the right side of the block, or null. */
function geocode(query) {
  const text = query.trim().toUpperCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ');
  if (!text) return null;
  const match = /^(\d+)\s+(.+)$/.exec(text),
    num = match ? +match[1] : null;
  const words = (match ? match[2] : text)
    .split(' ')
    .map(word => STREET_WORDS[word] || word)
    .map(word => word.replace(/^0+(\d)/, '$1').replace(/^(\d+)(ST|ND|RD|TH)$/, '$1'));
  const norm = name => ' ' + name.replace(/\b0+(\d)/g, '$1').replace(/\b(\d+)(ST|ND|RD|TH)\b/g, '$1') + ' ';
  const matches = name => {
    const padded = norm(name);
    return words.every((word, i) => padded.includes(' ' + word + ' ') || (i === words.length - 1 && padded.includes(' ' + word)));
  };
  let best = null;
  for (const segment of segments) {
    if (!matches(cityData.names[segment.nameId])) continue;
    if (num == null) {
      best = best || { s: segment, side: 'L', sc: 0 };
      continue;
    }
    for (const [side, from, to] of [
      ['L', segment.lf, segment.lt],
      ['R', segment.rf, segment.rt],
    ]) {
      if (!from && !to) continue;
      const low = Math.min(from, to),
        high = Math.max(from, to),
        off = num < low ? low - num : num > high ? num - high : 0,
        score = off * 2 + (from % 2 === num % 2 ? 0 : 1);
      if (!best || score < best.sc) best = { s: segment, side: side, sc: score };
    }
  }
  if (!best || (num != null && best.sc > 400)) return null;
  const segment = best.s,
    middle = midpoint(segment.co),
    start = segment.co[0],
    end = segment.co[segment.co.length - 1],
    dx = (end[0] - start[0]) * METERS_PER_DEG_LNG,
    dy = (end[1] - start[1]) * METERS_PER_DEG_LAT,
    length = Math.hypot(dx, dy) || 1;
  // With sign-level curbs, land on the longest stretch of that side: it best describes the block.
  const zoneIds = zonesBySide.get(segment.id + best.side);
  if (zoneIds && zoneIds.length) {
    const zone = zoneIds.map(i => cityData.zones[i]).reduce((x, y) => (y.len > x.len ? y : x)),
      zoneMiddle = midpoint(zone[0]);
    return { s: segment, side: best.side, lng: zoneMiddle[0], lat: zoneMiddle[1] };
  }
  const normalX = best.side === 'L' ? -dy : dy,
    normalY = best.side === 'L' ? dx : -dx;
  return {
    s: segment,
    side: best.side,
    lng: middle[0] + (normalX * 7) / length / METERS_PER_DEG_LNG,
    lat: middle[1] + (normalY * 7) / length / METERS_PER_DEG_LAT,
  };
}
$('sf').addEventListener('submit', async event => {
  event.preventDefault();
  if (!segments.length) return;
  await allReady();
  const found = geocode($('q').value);
  if (!found) {
    toast(`Couldn’t find that address. Try a number and street, like ${CITY.example}.`);
    return;
  }
  pickCurb(found.s, found.side, found.lng, found.lat);
  if (appState.map) appState.map.flyTo({ center: [found.lng, found.lat], zoom: 17.3 });
  $('q').blur();
});
setTimeout(
  () =>
    load.geo.then(() => {
      $('names').innerHTML = [...new Set(cityData.names)]
        .sort()
        .map(name => `<option value="${escapeHtml(titleCase(name))}">`)
        .join('');
    }),
  1500,
);

/* ---------- location ---------- */
$('loc').onclick = () => {
  if (!navigator.geolocation) {
    toast('Location isn’t available here. Tap the map or search an address.');
    return;
  }
  navigator.geolocation.getCurrentPosition(
    pos => {
      const { longitude: lng, latitude: lat } = pos.coords,
        [[west, south], [east, north]] = CITY.bounds;
      if (lng < west || lng > east || lat < south || lat > north) {
        toast(`You look to be outside ${CITY.name}.`);
        return;
      }
      appState.map && appState.map.flyTo({ center: [lng, lat], zoom: 17.3 });
      pick(lng, lat, false);
    },
    () => toast('Location is blocked here. Tap the map or search an address instead.'),
    { enableHighAccuracy: true, timeout: 8000 },
  );
};

/* ---------- bottom sheet drag (phones) ---------- */
{
  const grip = $('grab'),
    sheet = $('sheet');
  let startY = null;
  const set = mode => {
    sheet.classList.remove('full', 'peek', 'fit');
    if (mode) sheet.classList.add(mode);
  };
  grip.addEventListener('pointerdown', event => {
    startY = event.clientY;
    grip.setPointerCapture(event.pointerId);
  });
  grip.addEventListener('pointerup', event => {
    if (startY == null) return;
    const dy = event.clientY - startY,
      full = sheet.classList.contains('full'),
      peek = sheet.classList.contains('peek');
    startY = null;
    if (Math.abs(dy) < 8) set(full ? '' : 'full');
    else if (dy < 0) set(peek ? '' : 'full');
    else if (full) set('');
    else if ($('panel').querySelector('.intro.start')) dismissIntro();
    else if (peek)
      $('x').click(); // a second swipe down closes the card
    else set('peek');
  });
}
