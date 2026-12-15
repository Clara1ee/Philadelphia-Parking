'use strict';
/* Find a spot: every curb near a destination that is legal for the whole visit, ranked by walk and cost. */

/** Posted garage price for a stay of `mins`: the smallest "Up to N hours" tier that covers it,
    or an hourly rate times the hours (within any "Max N hours" note). */
function garagePrice(garage, mins) {
  let best = null;
  for (const [label, price, note] of garage[4]) {
    const dollars = parseFloat(String(price).replace(/[^0-9.]/g, ''));
    if (!dollars) continue;
    const upTo = /Up to (\d+)\s*(hours?|min)/i.exec(label);
    if (upTo) {
      const minutesCovered = +upTo[1] * (/min/i.test(upTo[2]) ? 1 : 60);
      if (minutesCovered >= mins && (!best || minutesCovered < best.t)) best = { t: minutesCovered, v: dollars };
    } else if (/per hour/i.test(label)) {
      const maxMatch = /Max (\d+) Hours?/i.exec(note || '');
      if (!maxMatch || +maxMatch[1] * 60 >= mins) best = best || { t: mins, v: dollars * Math.ceil(mins / 60) };
    }
  }
  return best ? best.v : null;
}
/** Is this curb legal for every 15 minutes of the stay? Returns cost, or why not. */
function evalStay(ctx, steps, mins) {
  const paid = new Map(); // meter band -> minutes paid at it
  for (const [date, clock, len] of steps) {
    const state = stateAt(ctx, date, clock);
    if (state.kind === 'x' || state.kind === 'l') return null;
    if (state.kind === 'u' || state.kind === 'c') return { unknown: 1 };
    if (state.kind === 'p') return { permit: 1 };
    if (state.kind === 'm') {
      const limit = limitOf(state);
      if (limit && limit < mins) return null;
      if (state.rate) paid.set(state.rate, (paid.get(state.rate) || 0) + len);
    }
  }
  let cost = 0;
  for (const [band, minutesPaid] of paid)
    cost += CITY.stayCost ? CITY.stayCost(ctx, band, minutesPaid) : (CITY.rate(ctx, band).perHour * minutesPaid) / 60;
  return { ok: 1, cost };
}
let findState = storage.get('pp-find') || {};
if (findState.city !== CITY.id) findState = { city: CITY.id };
function viewFind() {
  const clock = cityClock(new Date()),
    saved = findState;
  openView(`<div class="intro"><h2>${icon('find')} Find a spot</h2><p>Where are you going, when, and for how long? You get the closest curbs that stay legal for your whole visit, with the cost, plus garage prices.</p></div>
  <form id="ff" class="form"><label>Destination<input id="fq" list="names" required placeholder="Address, like ${escapeHtml(CITY.example)}" value="${escapeHtml(saved.q || '')}" autocomplete="off"></label>
  <div class="row2"><label>Arriving<input type="datetime-local" id="fa" value="${escapeHtml(saved.a || `${clock.ymd}T${String(clock.h).padStart(2, '0')}:${String(clock.mi).padStart(2, '0')}`)}"></label>
  <label>Staying<select id="fdur">${[
    [60, '1 hour'],
    [120, '2 hours'],
    [180, '3 hours'],
    [240, '4 hours'],
    [480, '8 hours'],
    [720, 'Overnight, 12 hours'],
  ]
    .map(([minutes, label]) => `<option value="${minutes}" ${+(saved.d || 120) === minutes ? 'selected' : ''}>${label}</option>`)
    .join('')}</select></label></div>
  <button class="pri wide" type="submit">Find legal spots</button></form><div id="fout"></div>`);
  navOn('nav-find');
  $('ff').onsubmit = async event => {
    event.preventDefault();
    await allReady();
    findState = { city: CITY.id, q: $('fq').value, a: $('fa').value, d: $('fdur').value };
    storage.set('pp-find', findState);
    runFind();
  };
  if (saved.res) allReady().then(runFind);
}
/** Every curb side within ~550 m of the destination, scored by walk time plus cost. */
function findCurbs(place, steps, mins) {
  const res = [],
    seen = new Set(),
    cellX = Math.floor(place.lng / 0.004),
    cellY = Math.floor(place.lat / 0.004);
  let unknown = 0,
    permit = 0;
  for (let i = -1; i <= 1; i++)
    for (let j = -1; j <= 1; j++)
      for (const segment of segmentGrid.get(cellX + i + ',' + (cellY + j)) || []) {
        if (seen.has(segment) || NOPARK.has(segment.cls)) continue;
        seen.add(segment);
        if (distanceToLine(place.lng, place.lat, segment.co) > 550) continue;
        for (const side of ['L', 'R']) {
          const zoneIds = zonesBySide.get(segment.id + side),
            opts = zoneIds && zoneIds.length ? zoneIds.map(i => cityData.zones[i]).filter(zone => zone.len >= 6) : [null];
          let best = null;
          for (const zone of opts) {
            const middle = midpoint(zone ? zone[0] : segment.co),
              ctx = curbCtx(segment, side, zone, middle[0], middle[1]),
              result = evalStay(ctx, steps, mins);
            if (!result) continue;
            if (result.unknown) {
              unknown++;
              break;
            }
            if (result.permit) {
              permit++;
              break;
            }
            const walkMeters =
              Math.hypot((middle[0] - place.lng) * METERS_PER_DEG_LNG, (middle[1] - place.lat) * METERS_PER_DEG_LAT) * 1.25;
            if (!best || walkMeters + result.cost * 40 < best.w + best.cost * 40)
              best = { ...result, w: walkMeters, s: segment, side, z: zone, lng: middle[0], lat: middle[1] };
          }
          if (best) res.push(best);
        }
      }
  res.sort((first, second) => first.w - second.w);
  const titles = new Set(),
    top = res
      .filter(result => {
        const name = curbTitle(result.s, result.side);
        if (titles.has(name)) return false;
        titles.add(name);
        return true;
      })
      .slice(0, 8);
  return { top, unknown, permit };
}
function runFind() {
  const out = $('fout'),
    saved = findState,
    place = geocode(saved.q || '');
  if (!place) {
    out.innerHTML = infoBox('Couldn’t find that address', `Try a number and street, like ${escapeHtml(CITY.example)}.`);
    return;
  }
  const match = /(\d+)-(\d+)-(\d+)T(\d+):(\d+)/.exec(saved.a || ''),
    arr = match ? fromLocal(+match[1], +match[2], +match[3], +match[4], +match[5]) : new Date(),
    mins = +saved.d || 120;
  // Rules change on quarter hours, so check the arrival moment, then every quarter hour after it, weighting each by its length.
  const steps = [],
    end = +arr + mins * 60e3;
  for (let time = +arr; time < end;) {
    const next = Math.min(end, (Math.floor(time / 9e5) + 1) * 9e5),
      date = new Date(time);
    steps.push([date, cityClock(date), (next - time) / 60e3]);
    time = next;
  }
  const { top, unknown, permit } = findCurbs(place, steps, mins);
  const gar = cityData.garages
    .map(x => ({
      x,
      w: Math.hypot((x[2][0] - place.lng) * METERS_PER_DEG_LNG, (x[2][1] - place.lat) * METERS_PER_DEG_LAT) * 1.25,
      p: garagePrice(x, mins),
    }))
    .filter(option => option.w < 1800)
    .sort((first, second) => (first.p ?? 999) - (second.p ?? 999) || first.w - second.w)
    .slice(0, 3);
  findState.res = 1;
  storage.set('pp-find', findState);
  out.innerHTML = `<h4>Curbs legal for your whole stay</h4><p class="where" style="margin:0 0 6px">Arriving ${escapeHtml(when(arr, new Date()))}, staying ${mins >= 60 ? mins / 60 + ' h' : mins + ' min'}, near ${escapeHtml(curbTitle(place.s, place.side).replace(/, \w+ side$/, ''))}.</p>
  ${top.length ? `<ul class="sched res">${top.map((result, i) => `<li data-r="${i}"><i style="background:${result.cost ? 'var(--amb)' : 'var(--grn)'}"></i><span class="t">${escapeHtml(walkText(result.w))}<small>${result.cost ? escapeHtml(money(result.cost)) : 'Free'}</small></span><span>${escapeHtml(curbTitle(result.s, result.side))}${result.z ? '<small class="where"> · exact curb</small>' : ''}</span></li>`).join('')}</ul>` : infoBox('No curb in city data stays legal for that whole stay', 'Try a shorter stay or a different time, or use a garage below.')}
  ${unknown || permit ? `<p class="where" style="margin-top:8px">${unknown ? `${unknown} nearby block sides have no published signs and might also work; check them in person. ` : ''}${permit ? `${permit} are permit blocks with visitor limits that aren’t in the data.` : ''}</p>` : ''}
  ${partnerInFind(place)}
  <h4>Garages and lots nearby</h4>${gar.length ? `<ul class="sched res">${gar.map((option, i) => `<li data-g="${i}"><i style="background:#15181c"></i><span class="t">${escapeHtml(walkText(option.w))}<small>${option.p != null ? '$' + option.p + ' posted' : 'see rates'}</small></span><span>${escapeHtml(option.x[0])}<small class="where"> · ${escapeHtml(option.x[1])}</small></span></li>`).join('')}</ul>` : '<p class="where">No public garage or lot in our data within about 20 minutes’ walk.</p>'}
  <div class="acts">${CITY.book.map(([name, url]) => `<a href="${url}" target="_blank" rel="noopener">Book on ${name} ↗</a>`).join('')}</div>
  <p class="fine">Costs use the city’s meter rates for each 15 minutes you’d be paying. Private garages aren’t in public data; the booking sites list many of them.</p>`;
  showFindOnMap(top, place);
  for (const row of out.querySelectorAll('[data-r]'))
    row.onclick = () => {
      const result = top[+row.dataset.r];
      setTime(arr, false);
      appState.sel = curbCtx(result.s, result.side, result.z, result.lng, result.lat);
      appState.sel.spz = null;
      appState.back = viewFind;
      renderCurb();
      appState.map.flyTo({ center: [result.lng, result.lat], zoom: 17.3 });
    };
  wirePartnerRows(out, viewFind);
  for (const row of out.querySelectorAll('[data-g]'))
    row.onclick = () => {
      const option = gar[+row.dataset.g];
      showGarage(option.x);
      appState.back = viewFind;
      appState.map.flyTo({ center: option.x[2], zoom: 16.5 });
    };
}
function showFindOnMap(top, place) {
  if (!appState.mapReady) return;
  const map = appState.map,
    features = {
      type: 'FeatureCollection',
      features: top
        .map(result => lineFeature(result.z ? result.z[0] : result.s.co))
        .concat([pointFeature([place.lng, place.lat])]),
    };
  if (map.getSource('fd')) map.getSource('fd').setData(features);
  else {
    map.addSource('fd', { type: 'geojson', data: features });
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
  const pts = top.map(result => [result.lng, result.lat]).concat([[place.lng, place.lat]]);
  const bounds = pts.reduce(
    (extent, point) => [
      Math.min(extent[0], point[0]),
      Math.min(extent[1], point[1]),
      Math.max(extent[2], point[0]),
      Math.max(extent[3], point[1]),
    ],
    [180, 90, -180, -90],
  );
  map.fitBounds(
    [
      [bounds[0], bounds[1]],
      [bounds[2], bounds[3]],
    ],
    {
      padding: { top: 60, bottom: matchMedia('(max-width:899px)').matches ? innerHeight * 0.55 : 60, left: 40, right: 40 },
      maxZoom: 17,
      duration: 600,
    },
  );
}

/* =================== Snow and event alerts (web search through Claude) =================== */
