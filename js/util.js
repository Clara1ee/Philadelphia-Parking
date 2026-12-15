'use strict';
/* Small helpers shared by every file: DOM, text, local time, geometry. No app state here. */

const $ = id => document.getElementById(id);
const esc = s =>
  String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const lc = s => s.charAt(0).toLowerCase() + s.slice(1);
const cap1 = s => s.charAt(0).toUpperCase() + s.slice(1);
const title = s =>
  String(s)
    .toLowerCase()
    .replace(/\b([a-z])/g, c => c.toUpperCase())
    .replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (m, n, x) => n + x.toLowerCase());
const money = v => '$' + v.toFixed(2);

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.style.display = 'block';
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (t.style.display = 'none'), 5000);
}

/* localStorage that never throws (private mode, blocked storage) */
const LS = {
  get(k) {
    try {
      return JSON.parse(localStorage.getItem(k));
    } catch (e) {
      return null;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem(k, JSON.stringify(v));
    } catch (e) {}
  },
  del(k) {
    try {
      localStorage.removeItem(k);
    } catch (e) {}
  },
};

/* ---------- time: every city here is on New York time ---------- */
const DN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const DFULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TZ = 'America/New_York';
const FMT = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

/** Date -> {y, mo, d, h, mi, wd, ymd} in the city's time zone. */
function local(d) {
  const o = {};
  for (const p of FMT.formatToParts(d)) o[p.type] = p.value;
  return {
    y: +o.year,
    mo: +o.month,
    d: +o.day,
    h: +o.hour % 24,
    mi: +o.minute,
    wd: DN.indexOf(o.weekday),
    ymd: `${o.year}-${o.month}-${o.day}`,
  };
}
/** Local wall-clock time -> Date. */
function fromLocal(y, mo, d, h, mi) {
  let t = Date.UTC(y, mo - 1, d, h, mi) + 5 * 3600e3;
  for (let k = 0; k < 2; k++) {
    const p = local(new Date(t));
    t += Date.UTC(y, mo - 1, d, h, mi) - Date.UTC(p.y, p.mo - 1, p.d, p.h, p.mi);
  }
  return new Date(t);
}
const minutes = p => p.h * 60 + p.mi;
function hm(h, mi) {
  h = ((h % 24) + 24) % 24;
  const ap = h < 12 ? 'AM' : 'PM',
    hh = h % 12 || 12;
  return mi ? `${hh}:${String(mi).padStart(2, '0')} ${ap}` : `${hh} ${ap}`;
}
function mt(m) {
  return m >= 1440 || m === 0 ? 'midnight' : m === 720 ? 'noon' : hm(Math.floor(m / 60), m % 60);
}
function dayDiff(d, base) {
  const p = local(d),
    b = local(base);
  return Math.round((Date.UTC(p.y, p.mo - 1, p.d) - Date.UTC(b.y, b.mo - 1, b.d)) / 864e5);
}
function when(d, base) {
  const p = local(d),
    dd = dayDiff(d, base),
    t = p.h === 0 && p.mi === 0 ? 'midnight' : hm(p.h, p.mi);
  return dd === 0 ? t + ' today' : dd === 1 ? t + ' tomorrow' : dd < 7 && dd > 0 ? DFULL[p.wd] + ' ' + t : `${p.mo}/${p.d} ${t}`;
}
function shortWhen(d, base) {
  const p = local(d),
    dd = dayDiff(d, base),
    t = p.h === 0 && p.mi === 0 ? 'Midnight' : hm(p.h, p.mi);
  return dd === 0 ? t : `${DN[p.wd]} ${t}`;
}
function dur(m) {
  return m % 60 ? `${m} min` : `${m / 60}-hour`;
}
function daysTxt(mask) {
  if ((mask & 127) === 127) return 'every day';
  const runs = [];
  let a = null,
    b = null;
  for (const i of [1, 2, 3, 4, 5, 6, 0]) {
    if ((mask >> i) & 1) {
      if (a === null) a = i;
      b = i;
    } else if (a !== null) {
      runs.push([a, b]);
      a = null;
    }
  }
  if (a !== null) runs.push([a, b]);
  return runs.map(([a, b]) => (a === b ? DN[a] : `${DN[a]} to ${DN[b]}`)).join(', ');
}
function spanTxt(sp) {
  return `${daysTxt(sp[0])} ${sp[1] === 0 && sp[2] >= 1440 ? 'all day' : mt(sp[1]) + ' to ' + mt(sp[2])}`;
}
/** "9AM-3PM" -> [540, 900] */
function win(s) {
  const m = /(\d+)\s*(AM|PM)\s*-\s*(\d+)\s*(AM|PM)/i.exec(s || '');
  if (!m) return null;
  const c = (h, a) => (+h % 12) + (a.toUpperCase() === 'PM' ? 12 : 0);
  return [c(m[1], m[2]) * 60, c(m[3], m[4]) * 60];
}

/* ---------- geometry (metres, small-area approximation) ---------- */
const K = Math.cos((40 * Math.PI) / 180) * 111320,
  M = 111320;
const CN = { N: 'north', S: 'south', E: 'east', W: 'west' };
function inPoly(x, y, pts) {
  if (!pts || !pts.length) return false;
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i],
      [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}
/** Distance in metres from a point to a polyline. */
function dist(lng, lat, co) {
  let b = 1e9;
  for (let k = 0; k < co.length - 1; k++) {
    const ax = (co[k][0] - lng) * K,
      ay = (co[k][1] - lat) * M,
      dx = (co[k + 1][0] - lng) * K - ax,
      dy = (co[k + 1][1] - lat) * M - ay;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1e-9)));
    b = Math.min(b, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return b;
}
function lineLen(co) {
  let L = 0;
  for (let k = 0; k < co.length - 1; k++) L += Math.hypot((co[k + 1][0] - co[k][0]) * K, (co[k + 1][1] - co[k][1]) * M);
  return L;
}
function compass(dx, dy, side) {
  const nx = side === 'L' ? -dy : dy,
    ny = side === 'L' ? dx : -dx;
  return Math.abs(nx) > Math.abs(ny) ? (nx > 0 ? 'E' : 'W') : ny > 0 ? 'N' : 'S';
}
const mid = co => co[Math.floor(co.length / 2)];
