'use strict';
/* Header and sheet controls: time menu, address search, location, city switcher, sheet dragging. */

/* ---------- time ---------- */
function setTime(d, isLive) {
  S.T = d;
  S.live = isLive;
  const p = local(d);
  $('tbtn').textContent = isLive ? 'Now' : `${DN[p.wd]} ${p.mo}/${p.d}, ${hm(p.h, p.mi)}`;
  $('tbtn').classList.toggle('on', !isLive);
  $('dt').value = `${p.ymd}T${String(p.h).padStart(2, '0')}:${String(p.mi).padStart(2, '0')}`;
  if (S.styled) {
    restyle();
    if (S.sel) renderCurb();
  }
}
function presets() {
  const n = local(new Date()),
    noon = fromLocal(n.y, n.mo, n.d, 12, 0).getTime(),
    tp = local(new Date(noon + 864e5));
  const sat = local(new Date(noon + ((6 - n.wd + 7) % 7 || 7) * 864e5));
  return [
    ['Now', () => setTime(new Date(), true)],
    ['Tonight 8 PM', () => setTime(fromLocal(n.y, n.mo, n.d, 20, 0), false)],
    ['Tomorrow 8 AM', () => setTime(fromLocal(tp.y, tp.mo, tp.d, 8, 0), false)],
    ['Saturday noon', () => setTime(fromLocal(sat.y, sat.mo, sat.d, 12, 0), false)],
    ...CITY.presets.map(([l, f]) => [l, () => setTime(f(), false)]),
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
  .map(([l], i) => `<button type="button" data-i="${i}">${esc(l)}</button>`)
  .join('');
$('pre').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  presets()[+b.dataset.i][1]();
  closePop();
});
$('dt').addEventListener('change', e => {
  const m = /(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(e.target.value);
  if (m) setTime(fromLocal(+m[1], +m[2], +m[3], +m[4], +m[5]), false);
});
$('snowrow').hidden = !CITY.snow;
$('snow').checked = S.snowOn;
$('snow').addEventListener('change', e => {
  S.snowOn = e.target.checked;
  LS.set('pp-snow', S.snowOn ? 1 : 0);
  if (S.styled) {
    restyle();
    if (S.sel) renderCurb();
  }
});
setInterval(() => {
  if (S.live) setTime(new Date(), true);
}, 60e3);

/* ---------- city switcher: reloads into the other city's data ---------- */
$('city').innerHTML = Object.values(CITIES)
  .map(c => `<option value="${c.id}"${c.id === CITY.id ? ' selected' : ''}>${esc(c.short)}</option>`)
  .join('');
$('city').onchange = e => {
  LS.set('pp-city', e.target.value);
  location.hash = e.target.value;
  location.reload();
};
$('q').placeholder = `Address, like ${CITY.example}`;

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
function geocode(q) {
  const v = q.trim().toUpperCase().replace(/[.,]/g, ' ').replace(/\s+/g, ' ');
  if (!v) return null;
  const m = /^(\d+)\s+(.+)$/.exec(v),
    num = m ? +m[1] : null;
  const words = (m ? m[2] : v)
    .split(' ')
    .map(w => STREET_WORDS[w] || w)
    .map(w => w.replace(/^0+(\d)/, '$1').replace(/^(\d+)(ST|ND|RD|TH)$/, '$1'));
  const norm = n => ' ' + n.replace(/\b0+(\d)/g, '$1').replace(/\b(\d+)(ST|ND|RD|TH)\b/g, '$1') + ' ';
  const ok = n => {
    const h = norm(n);
    return words.every((w, i) => h.includes(' ' + w + ' ') || (i === words.length - 1 && h.includes(' ' + w)));
  };
  let best = null;
  for (const s of segs) {
    if (!ok(D.names[s.nameId])) continue;
    if (num == null) {
      best = best || { s, side: 'L', sc: 0 };
      continue;
    }
    for (const [sd, a, b] of [
      ['L', s.lf, s.lt],
      ['R', s.rf, s.rt],
    ]) {
      if (!a && !b) continue;
      const lo = Math.min(a, b),
        hi = Math.max(a, b),
        d = num < lo ? lo - num : num > hi ? num - hi : 0,
        sc = d * 2 + (a % 2 === num % 2 ? 0 : 1);
      if (!best || sc < best.sc) best = { s, side: sd, sc };
    }
  }
  if (!best || (num != null && best.sc > 400)) return null;
  const s = best.s,
    c = mid(s.co),
    a = s.co[0],
    b = s.co[s.co.length - 1],
    dx = (b[0] - a[0]) * K,
    dy = (b[1] - a[1]) * M,
    L = Math.hypot(dx, dy) || 1;
  // With sign-level curbs, land on the longest stretch of that side: it best describes the block.
  const zl = zside.get(s.id + best.side);
  if (zl && zl.length) {
    const z = zl.map(i => D.zones[i]).reduce((x, y) => (y.len > x.len ? y : x)),
      m = mid(z[0]);
    return { s, side: best.side, lng: m[0], lat: m[1] };
  }
  const nx = best.side === 'L' ? -dy : dy,
    ny = best.side === 'L' ? dx : -dx;
  return { s, side: best.side, lng: c[0] + (nx * 7) / L / K, lat: c[1] + (ny * 7) / L / M };
}
$('sf').addEventListener('submit', async e => {
  e.preventDefault();
  if (!segs.length) return;
  await allReady();
  const g = geocode($('q').value);
  if (!g) {
    toast(`Couldn’t find that address. Try a number and street, like ${CITY.example}.`);
    return;
  }
  pickCurb(g.s, g.side, g.lng, g.lat);
  if (S.map) S.map.flyTo({ center: [g.lng, g.lat], zoom: 17.3 });
  $('q').blur();
});
setTimeout(
  () =>
    load.geo.then(() => {
      $('names').innerHTML = [...new Set(D.names)]
        .sort()
        .map(n => `<option value="${esc(title(n))}">`)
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
        [[w, s], [e, n]] = CITY.bounds;
      if (lng < w || lng > e || lat < s || lat > n) {
        toast(`You look to be outside ${CITY.name}.`);
        return;
      }
      S.map && S.map.flyTo({ center: [lng, lat], zoom: 17.3 });
      pick(lng, lat, false);
    },
    () => toast('Location is blocked here. Tap the map or search an address instead.'),
    { enableHighAccuracy: true, timeout: 8000 },
  );
};

/* ---------- bottom sheet drag (phones) ---------- */
{
  const g = $('grab'),
    sh = $('sheet');
  let y0 = null;
  const set = c => {
    sh.classList.remove('full', 'peek');
    if (c) sh.classList.add(c);
  };
  g.addEventListener('pointerdown', e => {
    y0 = e.clientY;
    g.setPointerCapture(e.pointerId);
  });
  g.addEventListener('pointerup', e => {
    if (y0 == null) return;
    const dy = e.clientY - y0,
      full = sh.classList.contains('full'),
      peek = sh.classList.contains('peek');
    y0 = null;
    if (Math.abs(dy) < 8) set(full ? '' : 'full');
    else if (dy < 0) set(peek ? '' : 'full');
    else set(full ? '' : 'peek');
  });
}
