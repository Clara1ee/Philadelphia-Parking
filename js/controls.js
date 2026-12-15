'use strict';
/* Header and sheet controls: time menu, address search, location, city switcher, sheet dragging. */

/* ---------- time ---------- */
function setTime(date, isLive) {
  appState.T = date;
  appState.live = isLive;
  const clock = cityClock(date);
  $('tbtn').textContent = isLive ? 'Now' : `${DAY_NAMES[clock.wd]} ${clock.mo}/${clock.d}, ${clockText(clock.h, clock.mi)}`;
  $('tbtn').classList.toggle('on', !isLive);
  $('dt').value = `${clock.ymd}T${String(clock.h).padStart(2, '0')}:${String(clock.mi).padStart(2, '0')}`;
  if (appState.styled) {
    restyle();
    if (appState.sel) renderCurb();
  }
}
function presets() {
  const today = cityClock(new Date()),
    noon = fromLocal(today.y, today.mo, today.d, 12, 0).getTime(),
    tomorrow = cityClock(new Date(noon + 864e5));
  const sat = cityClock(new Date(noon + ((6 - today.wd + 7) % 7 || 7) * 864e5));
  return [
    ['Now', () => setTime(new Date(), true)],
    ['Tonight 8 PM', () => setTime(fromLocal(today.y, today.mo, today.d, 20, 0), false)],
    ['Tomorrow 8 AM', () => setTime(fromLocal(tomorrow.y, tomorrow.mo, tomorrow.d, 8, 0), false)],
    ['Saturday noon', () => setTime(fromLocal(sat.y, sat.mo, sat.d, 12, 0), false)],
    ...CITY.presets.map(([label, at]) => [label, () => setTime(at(), false)]),
  ];
}
function closePop() {
  $('pop').style.display = 'none';
  $('tbtn').setAttribute('aria-expanded', 'false');
}
$('tbtn').onclick = () => {
  const open = $('pop').style.display !== 'block';
  $('pop').style.display = open ? 'block' : 'none';
  $('tbtn').setAttribute('aria-expanded', open);
};
$('pre').innerHTML = presets()
  .map(([label], i) => `<button type="button" data-i="${i}">${escapeHtml(label)}</button>`)
  .join('');
$('pre').addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button) return;
  presets()[+button.dataset.i][1]();
  closePop();
});
$('dt').addEventListener('change', event => {
  const match = /(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(event.target.value);
  if (match) setTime(fromLocal(+match[1], +match[2], +match[3], +match[4], +match[5]), false);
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
