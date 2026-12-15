'use strict';
/* Small helpers shared by every file: DOM, text, local time, geometry. No app state here. */

const $ = id => document.getElementById(id);
const escapeHtml = value =>
  String(value ?? '').replace(
    /[&<>"']/g,
    char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char],
  );
const lowerFirst = text => text.charAt(0).toLowerCase() + text.slice(1);
const capitalize = text => text.charAt(0).toUpperCase() + text.slice(1);
const titleCase = text =>
  String(text)
    .toLowerCase()
    .replace(/\b([a-z])/g, letter => letter.toUpperCase())
    .replace(/\b(\d+)(St|Nd|Rd|Th)\b/g, (whole, number, suffix) => number + suffix.toLowerCase());
const money = dollars => '$' + dollars.toFixed(2);

function toast(msg) {
  const box = $('toast');
  box.textContent = msg;
  box.style.display = 'block';
  clearTimeout(toast.t);
  toast.t = setTimeout(() => (box.style.display = 'none'), 5000);
}

/* localStorage that never throws (private mode, blocked storage) */
const storage = {
  get(key) {
    try {
      return JSON.parse(localStorage.getItem(key));
    } catch (error) {
      return null;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {
      // Storage can be full or blocked (private browsing); the app works without saving.
    }
  },
  del(key) {
    try {
      localStorage.removeItem(key);
    } catch {
      // Same as set(): blocked storage has nothing to remove.
    }
  },
};

/* ---------- time: every city here is on New York time ---------- */
const DAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY_NAMES_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const TIME_ZONE = 'America/New_York';
const CITY_CLOCK = new Intl.DateTimeFormat('en-US', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
  weekday: 'short',
});

/** Date -> {y, mo, d, h, mi, wd, ymd} in the city's time zone. */
function cityClock(date) {
  const parts = {};
  for (const part of CITY_CLOCK.formatToParts(date)) parts[part.type] = part.value;
  return {
    y: +parts.year,
    mo: +parts.month,
    d: +parts.day,
    h: +parts.hour % 24,
    mi: +parts.minute,
    wd: DAY_NAMES.indexOf(parts.weekday),
    ymd: `${parts.year}-${parts.month}-${parts.day}`,
  };
}
/** Local wall-clock time -> Date. */
function fromLocal(y, month, day, hour, minute) {
  let ms = Date.UTC(y, month - 1, day, hour, minute) + 5 * 3600e3;
  for (let pass = 0; pass < 2; pass++) {
    const clock = cityClock(new Date(ms));
    ms += Date.UTC(y, month - 1, day, hour, minute) - Date.UTC(clock.y, clock.mo - 1, clock.d, clock.h, clock.mi);
  }
  return new Date(ms);
}
const minutes = clock => clock.h * 60 + clock.mi;
function clockText(hour, minute) {
  hour = ((hour % 24) + 24) % 24;
  const meridiem = hour < 12 ? 'AM' : 'PM',
    hour12 = hour % 12 || 12;
  return minute ? `${hour12}:${String(minute).padStart(2, '0')} ${meridiem}` : `${hour12} ${meridiem}`;
}
function minuteText(minuteOfDay) {
  return minuteOfDay >= 1440 || minuteOfDay === 0
    ? 'midnight'
    : minuteOfDay === 720
      ? 'noon'
      : clockText(Math.floor(minuteOfDay / 60), minuteOfDay % 60);
}
function dayDiff(date, base) {
  const dayParts = cityClock(date),
    baseParts = cityClock(base);
  return Math.round(
    (Date.UTC(dayParts.y, dayParts.mo - 1, dayParts.d) - Date.UTC(baseParts.y, baseParts.mo - 1, baseParts.d)) / 864e5,
  );
}
function when(date, base) {
  const clock = cityClock(date),
    days = dayDiff(date, base),
    time = clock.h === 0 && clock.mi === 0 ? 'midnight' : clockText(clock.h, clock.mi);
  return days === 0
    ? time + ' today'
    : days === 1
      ? time + ' tomorrow'
      : days < 7 && days > 0
        ? DAY_NAMES_FULL[clock.wd] + ' ' + time
        : `${clock.mo}/${clock.d} ${time}`;
}
function shortWhen(date, base) {
  const clock = cityClock(date),
    days = dayDiff(date, base),
    time = clock.h === 0 && clock.mi === 0 ? 'Midnight' : clockText(clock.h, clock.mi);
  return days === 0 ? time : `${DAY_NAMES[clock.wd]} ${time}`;
}
function durationText(length) {
  return length % 60 ? `${length} min` : `${length / 60}-hour`;
}
function daysText(mask) {
  if ((mask & 127) === 127) return 'every day';
  const runs = [];
  let first = null,
    last = null;
  for (const i of [1, 2, 3, 4, 5, 6, 0]) {
    if ((mask >> i) & 1) {
      if (first === null) first = i;
      last = i;
    } else if (first !== null) {
      runs.push([first, last]);
      first = null;
    }
  }
  if (first !== null) runs.push([first, last]);
  return runs
    .map(([first, last]) => (first === last ? DAY_NAMES[first] : `${DAY_NAMES[first]} to ${DAY_NAMES[last]}`))
    .join(', ');
}
function spanText(span) {
  return `${daysText(span[0])} ${span[1] === 0 && span[2] >= 1440 ? 'all day' : minuteText(span[1]) + ' to ' + minuteText(span[2])}`;
}
/** "9AM-3PM" -> [540, 900] */
function hoursWindow(text) {
  const match = /(\d+)\s*(AM|PM)\s*-\s*(\d+)\s*(AM|PM)/i.exec(text || '');
  if (!match) return null;
  const toHour24 = (hour, meridiem) => (+hour % 12) + (meridiem.toUpperCase() === 'PM' ? 12 : 0);
  return [toHour24(match[1], match[2]) * 60, toHour24(match[3], match[4]) * 60];
}

/* ---------- geometry (metres, small-area approximation) ---------- */
const METERS_PER_DEG_LNG = Math.cos((40 * Math.PI) / 180) * 111320,
  METERS_PER_DEG_LAT = 111320;
const COMPASS_NAMES = { N: 'north', S: 'south', E: 'east', W: 'west' };
function insidePolygon(x, y, pts) {
  if (!pts || !pts.length) return false;
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const [xi, yi] = pts[i],
      [xj, yj] = pts[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
/** Distance in metres from a point to a polyline. */
function distanceToLine(lng, lat, line) {
  let best = 1e9;
  for (let k = 0; k < line.length - 1; k++) {
    const ax = (line[k][0] - lng) * METERS_PER_DEG_LNG,
      ay = (line[k][1] - lat) * METERS_PER_DEG_LAT,
      dx = (line[k + 1][0] - lng) * METERS_PER_DEG_LNG - ax,
      dy = (line[k + 1][1] - lat) * METERS_PER_DEG_LAT - ay;
    const along = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / (dx * dx + dy * dy || 1e-9)));
    best = Math.min(best, Math.hypot(ax + along * dx, ay + along * dy));
  }
  return best;
}
function lineLen(line) {
  let total = 0;
  for (let k = 0; k < line.length - 1; k++)
    total += Math.hypot((line[k + 1][0] - line[k][0]) * METERS_PER_DEG_LNG, (line[k + 1][1] - line[k][1]) * METERS_PER_DEG_LAT);
  return total;
}
function compass(dx, dy, side) {
  const normalX = side === 'L' ? -dy : dy,
    normalY = side === 'L' ? dx : -dx;
  return Math.abs(normalX) > Math.abs(normalY) ? (normalX > 0 ? 'E' : 'W') : normalY > 0 ? 'N' : 'S';
}
const midpoint = line => line[Math.floor(line.length / 2)];
