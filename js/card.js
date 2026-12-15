'use strict';
/* The side panel (bottom sheet on phones): curb answer card, garage card and the start screen. */

const ICON_SVG = {
  find: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  car: '<path d="M4 16V11l2-5h12l2 5v5"/><path d="M3 16h18v3H3z"/><circle cx="7.5" cy="16" r="1.2"/><circle cx="16.5" cy="16" r="1.2"/>',
  scan: '<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  alert: '<path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
};
const icon = name =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_SVG[name]}</svg>`;
const KIND_SYMBOL = {
  x: '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" stroke-width="4"/><text x="20" y="27" text-anchor="middle" font-size="20" font-weight="800" fill="currentColor">P</text><path d="M9 9l22 22" stroke="currentColor" stroke-width="4"/></svg>',
  l: '<svg viewBox="0 0 40 40"><rect x="5" y="12" width="20" height="14" rx="2" fill="currentColor"/><path d="M25 16h6l4 5v5H25z" fill="currentColor"/><circle cx="12" cy="29" r="3.5" fill="currentColor"/><circle cx="29" cy="29" r="3.5" fill="currentColor"/></svg>',
  u: '<svg viewBox="0 0 40 40"><text x="20" y="29" text-anchor="middle" font-size="26" font-weight="800" fill="currentColor">?</text></svg>',
  p: '<svg viewBox="0 0 40 40"><text x="20" y="31" text-anchor="middle" font-size="30" font-weight="800" fill="currentColor">P</text></svg>',
};
const HAS_CLAUDE = !!(window.claude && window.claude.use);

/* Turn-by-turn directions are handed to the driver's own maps app through each app's public link format,
   so there are no API keys and nothing is sent to them until the driver taps. */
const DIRECTIONS_APPS = [
  ['Google Maps', at => `https://www.google.com/maps/dir/?api=1&destination=${at}`],
  ['Apple Maps', at => `https://maps.apple.com/?daddr=${at}&dirflg=d`],
  ['Waze', at => `https://www.waze.com/ul?ll=${at}&navigate=yes`],
];
/** "Directions in" with one button per maps app, all going to this exact point. */
function directionsRow(lat, lng) {
  const at = `${(+lat).toFixed(5)},${(+lng).toFixed(5)}`;
  const links = DIRECTIONS_APPS.map(([name, url]) => `<a href="${url(at)}" target="_blank" rel="noopener">${name}</a>`).join('');
  return `<div class="dirs"><span>Directions in</span><div>${links}</div></div>`;
}

function openSheet(size) {
  const sheet = $('sheet');
  sheet.classList.remove('min', 'peek', 'fit', 'closed');
  if (size) sheet.classList.add(size);
}
/** Phones: slide the sheet away so the map fills the screen (on wide screens the panel stays). */
function closeSheet() {
  $('sheet').classList.remove('min', 'peek', 'full', 'fit');
  $('sheet').classList.add('closed');
}
function closeButton() {
  $('x').onclick = () => {
    if (appState.back) {
      const back = appState.back;
      appState.back = null;
      back();
      return;
    }
    appState.sel = null;
    setSelection(null);
    intro();
  };
}

/** Block number and parity for the selected side. */
function blockOf(segment, side) {
  const low = side === 'L' ? segment.lf : segment.rf,
    high = side === 'L' ? segment.lt : segment.rt;
  return { blk: Math.floor((low || high || 0) / 100) * 100, par: low ? (low % 2 ? 'odd' : 'even') : '' };
}
function curbTitle(segment, side) {
  const { blk } = blockOf(segment, side);
  return `${blk ? blk + ' block, ' : ''}${titleCase(cityData.names[segment.nameId])}, ${COMPASS_NAMES[sideCmp(segment, side)]} side`;
}

function verdict(schedule, curb) {
  const now = schedule[0],
    state = now.state,
    next = schedule[1],
    checkedAt = appState.T,
    nextOk = schedule.find(run => run.kind === 'g' || run.kind === 'm' || run.kind === 'p');
  switch (now.kind) {
    case 'x':
      return [
        'No parking now',
        capitalize(state.text.replace(/^No parking: /, '')) +
          '.' +
          (nextOk
            ? ` You can park from ${when(new Date(nextOk.start), checkedAt)}${nextOk.kind === 'm' ? ' (paid)' : ''}.`
            : ' No legal window in the next 36 hours.'),
      ];
    case 'l':
      return [
        state.text,
        'Regular cars can’t park here now.' + (nextOk ? ` Regular parking from ${when(new Date(nextOk.start), checkedAt)}.` : ''),
      ];
    case 'm':
      return [
        state.rate ? `Yes, paid: ${CITY.rate(curb, state.rate).text}` : 'Yes, with a time limit',
        state.text + '.' + (next ? ` Until ${when(new Date(now.end), checkedAt)}, then ${lowerFirst(next.label)}.` : ''),
      ];
    case 'p':
      return ['Permit zone', CITY.permitVerdict(curb.s) || state.text];
    case 'g':
      return [
        'Yes, free now',
        state.text +
          '.' +
          (next
            ? ` Until ${when(new Date(now.end), checkedAt)}, then ${lowerFirst(next.label)}.`
            : ' No change in the next 36 hours.'),
      ];
    default:
      return [
        'No sign rules on file',
        next && next.kind === 'x'
          ? `No city-data rule until ${when(new Date(now.end), checkedAt)}, then ${lowerFirst(next.label)}. This block’s other signs aren’t published, so read them.`
          : 'The city doesn’t publish this block’s signs. Read the posted signs.',
      ];
  }
}

/** "Where this comes from": one line per data source that shaped the answer. */
function sourceLines(curb, clock) {
  const segment = curb.s,
    lines = [];
  const add = (color, heading, text, source, [level, trust]) =>
    lines.push(
      `<li><i style="background:${color}"></i><span><b>${escapeHtml(heading)}</b> ${escapeHtml(text)}` +
        `<span class="src"><span class="tag ${level}">${escapeHtml(trust)}</span>${escapeHtml(source)}</span></span></li>`,
    );

  if (curb.zone) {
    const posted = curb.zone[1]
      .map(i => cityData.pol[i])
      .sort((first, second) => first[0] - second[0])
      .map(
        policy => `${ruleState(policy[2][0]).text}: ${policy[1].map(spanText).join('; ')}${policy[3] ? ' (school days)' : ''}`,
      );
    add(
      'var(--ink)',
      'Posted signs for this curb',
      (posted.length ? posted.join('. ') + '. ' : '') + 'Any other time: no posted rule.',
      CITY.signLine.src,
      CITY.signLine.tag,
    );
  }
  if (curb.spz) {
    add(
      KIND_CSS_COLOR[(SPRUCE_PINE_ZONES[curb.spz[0]] || { kind: 'm' }).kind],
      'City curb map',
      `${curb.spz[0]} on this stretch of ${curb.spz[1]}.`,
      CITY.curbMap.src,
      CITY.curbMap.tag,
    );
  }
  if (curb.meters && curb.meters.length) {
    const hours = new Set(
      curb.meters.map(
        band =>
          `${daysText(band[0])} ${minuteText(band[1])} to ${minuteText(band[2])}${band[3] ? `, ${durationText(band[3])} limit` : ''}`,
      ),
    );
    const rate = CITY.rate(curb, curb.meters[0]),
      line = CITY.meterLine.forCurb ? CITY.meterLine.forCurb(curb) : CITY.meterLine;
    add(
      'var(--amb)',
      line.heading || 'Meters on this side',
      `${[...hours].join('; ')}. Rate ${rate.text}. Free outside these hours.`,
      `${line.src} ${rate.src}`,
      line.tag,
    );
  } else if (!curb.zone && CITY.meterLine.none) {
    const { text, src, tag } = CITY.meterLine.none;
    add('var(--st)', 'No meters on record', text, src, tag);
  }
  if (segment.clean && CITY.cleaning) {
    const day = cleanDay(segment, curb.side),
      hours = cityData.times[segment.clean[2]],
      window = hoursWindow(hours),
      { par } = blockOf(segment, curb.side);
    const when = `${day ? DAY_NAMES_FULL[day] : 'Day not listed'} ${window ? minuteText(window[0]) + ' to ' + minuteText(window[1]) : hours} on this side${par ? ` (${par} numbers)` : ''}.`;
    add('var(--red)', 'Street cleaning', `${when} ${CITY.cleaning.note(cleaningInSeason(clock))}`, CITY.cleaning.src, [
      'hi',
      'High',
    ]);
  }
  if (segment.permit) {
    const line = CITY.permitLine(segment, curb);
    if (line) add('var(--amb)', 'Residential permit parking', line.text, line.src, line.tag);
  }
  if (NOPARK.has(segment.cls)) add('var(--red)', 'Highway or ramp', 'No parking.', 'City street centerlines', ['hi', 'High']);
  return lines;
}

const CLOSURE_KIND = { F: 'Full street closure', P: 'Partial street closure', W: 'Sidewalk closure' };

/** Closure permits on this block (up to three) and the snow-route note. */
function warnings(segment) {
  const out = [],
    now = appState.T.getTime();
  const date = time => {
    const clock = cityClock(new Date(time));
    return `${clock.mo}/${clock.d}/${String(clock.y).slice(2)}`;
  };
  for (const [kind, start, end, permit, purpose, type] of (segment.closures || []).slice(0, 3)) {
    if (end < now) continue;
    const link =
      permit && CITY.closurePermitUrl
        ? `<a href="${CITY.closurePermitUrl(permit)}" target="_blank" rel="noopener">Permit ${escapeHtml(permit)}</a>`
        : '';
    out.push(
      `<div class="warn"><b>${CLOSURE_KIND[kind] || CLOSURE_KIND.P} permit</b> ` +
        `${start <= now ? 'in effect' : 'starts ' + date(start)} through ${date(end)}: ${escapeHtml(titleCase(type || 'work'))}${purpose ? ', ' + escapeHtml(purpose.toLowerCase()) : ''}. ` +
        `${kind === 'P' ? 'Temporary no-parking signs may be posted. ' : ''}${link}</div>`,
    );
  }
  if (segment.snow && !appState.snowOn) {
    out.push(
      '<div class="warn"><b>Snow emergency route.</b> When the city declares a snow emergency, no parking and cars are towed. Turn it on in the time menu if one is declared.</div>',
    );
  }
  return out;
}

/** Every sign-level stretch along this side of the block, in order. */
function alongList(curb) {
  const segment = curb.s,
    zoneIds = zonesBySide.get(segment.id + curb.side);
  if (!zoneIds || zoneIds.length < 2) return '';
  const start = segment.co[0],
    end = segment.co[segment.co.length - 1],
    unitX = (end[0] - start[0]) * METERS_PER_DEG_LNG,
    unitY = (end[1] - start[1]) * METERS_PER_DEG_LAT,
    unitLength = Math.hypot(unitX, unitY) || 1,
    clock = cityClock(appState.T);
  const items = zoneIds
    .map(i => {
      const zone = cityData.zones[i],
        middle = midpoint(zone[0]),
        state = stateAt({ ...curb, zone: zone }, appState.T, clock);
      return {
        i,
        pos:
          ((middle[0] - start[0]) * METERS_PER_DEG_LNG * unitX + (middle[1] - start[1]) * METERS_PER_DEG_LAT * unitY) /
          unitLength,
        len: zone.len,
        state,
        label: state.text + (state.rate ? ' · ' + CITY.rate(curb, state.rate).text : ''),
      };
    })
    .sort((x, y) => x.pos - y.pos);
  const okft = Math.round(
    items.filter(x => x.state.kind === 'g' || x.state.kind === 'm').reduce((total, x) => total + x.len, 0) * 3.281,
  );
  return `<h4>Along this side of the block, right now</h4><p class="where" style="margin:0 0 6px">${okft ? `About ${okft} ft of this curb allows regular parking now.` : 'No stretch of this curb allows regular parking now.'} Tap a row to check it.</p>
  <ul class="sched">${items.map(x => `<li data-z="${x.i}" style="cursor:pointer;${cityData.zones[x.i] === curb.zone ? 'background:var(--soft)' : ''}"><i style="background:${KIND_CSS_COLOR[x.state.kind === 'c' ? 'u' : x.state.kind]}"></i><span class="t">${Math.round(x.len * 3.281)} ft${cityData.zones[x.i] === curb.zone ? '<small>you tapped here</small>' : ''}</span><span>${escapeHtml(x.label)}</span></li>`).join('')}</ul>`;
}

function hydrantNote(curb) {
  if (!curb.inRow || !cityData.hyd || !cityData.hyd.length) return '';
  let nearest = 1e9;
  for (const hydrant of cityData.hyd)
    nearest = Math.min(
      nearest,
      Math.hypot((hydrant[0] - curb.lng) * METERS_PER_DEG_LNG, (hydrant[1] - curb.lat) * METERS_PER_DEG_LAT),
    );
  return nearest < 40
    ? `<div class="box"><b>Fire hydrant about ${Math.round(nearest * 3.281)} ft from where you tapped</b>No parking within 15 ft of it, sign or no sign.</div>`
    : '';
}

function renderCurb() {
  const curb = appState.sel,
    segment = curb.s,
    checkedAt = appState.T,
    clock = cityClock(checkedAt),
    name = titleCase(cityData.names[segment.nameId]),
    { blk, par } = blockOf(segment, curb.side);
  const start = new Date(Math.floor(checkedAt.getTime() / 9e5) * 9e5),
    schedule = runs(curb, start, 36),
    now = schedule[0];
  const [big, sub] = verdict(schedule, curb);
  const rows = schedule
    .slice(0, 8)
    .map(
      (run, i) =>
        `<li><i style="background:${KIND_CSS_COLOR[run.kind]}"></i><span class="t">${escapeHtml(i === 0 ? 'Now' : shortWhen(new Date(run.start), checkedAt))}<small>to ${escapeHtml(shortWhen(new Date(run.end), checkedAt))}</small></span><span>${escapeHtml(run.label)}</span></li>`,
    )
    .join('');
  const bar = schedule
    .map(run => `<i style="width:${(run.end - run.start) / 1296e3}%;background:${KIND_CSS_COLOR[run.kind]}"></i>`)
    .join('');
  const ticks = [0, 9, 18, 27, 36]
    .map(hour => `<span>${escapeHtml(shortWhen(new Date(start.getTime() + hour * 3600e3), checkedAt))}</span>`)
    .join('');
  const note = CITY.zoneNote(curb),
    metered = schedule.some(run => run.state.rate) || curb.meters;
  openSheet();
  $('panel').innerHTML = `<button class="close" id="x" type="button" aria-label="Close">×</button>
  <div class="where">${appState.live ? 'Checking now' : 'Checking for ' + escapeHtml(when(checkedAt, new Date()))}</div>
  <div class="addr">${blk ? blk + ' block, ' : ''}${escapeHtml(name)}</div>
  <div class="zone">${capitalize(COMPASS_NAMES[curb.cmp])} side${par ? `, ${par} numbers` : ''}${note ? ' · ' + note : ''}${curb.zone ? ' · sign-level data' : ''}</div>
  <div class="big v ${now.kind === 'c' ? 'u' : now.kind}"><span class="sym" aria-hidden="true">${KIND_SYMBOL[now.kind] || (now.kind === 'c' ? KIND_SYMBOL.u : KIND_SYMBOL.p)}</span><span><b>${escapeHtml(big)}</b><small>${escapeHtml(sub)}</small></span></div>
  <div class="acts"><button type="button" class="pri" id="park">${icon('car')}I parked here</button>${HAS_CLAUDE ? `<button type="button" id="scanb">${icon('scan')}Scan the sign</button>` : ''}${metered ? `<a href="${CITY.pay.url}" target="_blank" rel="noopener">Pay with ${CITY.pay.name} ↗</a>` : ''}</div>
  ${directionsRow(curb.lat, curb.lng)}
  ${warnings(segment).join('')}
  ${partnerNearCurb(curb, now.kind)}
  <h4>When can I park here?</h4>
  <ul class="sched">${rows}</ul>
  <div class="bar">${bar}</div><div class="ticks">${ticks}</div>
  ${hydrantNote(curb)}
  ${alongList(curb)}
  <h4>Where this comes from</h4>
  <ul class="rules">${sourceLines(curb, clock).join('')}</ul>
  <div class="box"><b>Always illegal, sign or no sign</b>${CITY.law.text} <span class="src">${CITY.law.src}</span></div>
  <div class="box"><b>Not in public data for this spot</b>${escapeHtml(capitalize(CITY.unknown(curb).join(', ')))}. If a sign says something different, the sign wins.</div>
  <div id="xtra"></div><div id="repbox"></div>
  <div class="btns">${HAS_CLAUDE ? '<button type="button" id="repb">Report a problem</button>' : ''}<button type="button" id="cp">Copy summary</button></div>`;
  wirePartnerRows($('panel'), renderCurb);
  for (const row of $('panel').querySelectorAll('[data-z]'))
    row.onclick = () => {
      const zone = cityData.zones[+row.dataset.z],
        middle = midpoint(zone[0]);
      appState.sel = { ...appState.sel, zone: zone, lng: middle[0], lat: middle[1], spz: null };
      renderCurb();
    };
  closeButton();
  $('park').onclick = parkHere;
  if (HAS_CLAUDE) {
    $('scanb').onclick = viewScan;
    $('repb').onclick = () => reportForm();
  }
  $('cp').onclick = async () => {
    try {
      await navigator.clipboard.writeText(`${blk} block ${name}, ${COMPASS_NAMES[curb.cmp]} side: ${big}. ${sub}`);
      toast('Copied.');
    } catch (error) {
      toast('Copy isn’t allowed here.');
    }
  };
  fillExtras();
  setSelection([lineFeature(curb.zone ? curb.zone[0] : segment.co), pointFeature([curb.lng, curb.lat])]);
  $('sheet').scrollTop = 0;
}

function showGarage(garage) {
  appState.sel = null;
  setSelection([pointFeature(garage[2])]);
  openSheet();
  $('panel').innerHTML = `<button class="close" id="x" type="button" aria-label="Close">×</button>
  <div class="where">${escapeHtml(CITY.garages[garage[6]] || 'Parking')}</div><div class="addr">${escapeHtml(garage[0])}</div><div class="zone">${escapeHtml(garage[1])}${garage[3] ? ' · ' + escapeHtml(garage[3]) : ''}</div>
  ${garage[4].length ? `<h4>Posted rates</h4><table class="rt">${garage[4].map(row => `<tr><td>${escapeHtml(row[0])}${row[2] ? `<small>${escapeHtml(row[2])}</small>` : ''}</td><td>${escapeHtml(row[1])}</td></tr>`).join('')}</table>` : '<div class="box"><b>Rates aren’t listed here</b>This lot is listed without prices. Its own page may show them.</div>'}
  ${directionsRow(garage[2][1], garage[2][0])}
  <p class="fine">${escapeHtml(CITY.garages.note)}</p>
  <div class="btns"><a href="${escapeHtml(garage[5])}" target="_blank" rel="noopener">${escapeHtml(CITY.garages.link)}</a></div>`;
  closeButton();
  $('sheet').scrollTop = 0;
}

const HERO_SVG = `<svg viewBox="0 0 340 150" role="img" aria-label="A pole with four confusing parking signs turns into one clear answer"><defs><linearGradient id="hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe3f5"/><stop offset="1" stop-color="#eef2f6"/></linearGradient></defs><rect width="340" height="150" fill="url(#hg)" opacity=".6"/><rect x="0" y="132" width="340" height="18" fill="#1e2226"/><rect x="0" y="128" width="340" height="5" fill="#b8bec6"/><rect x="66" y="8" width="7" height="124" rx="2" fill="#7c858f"/><rect x="72" y="8" width="2" height="124" fill="#a8b0b8"/><g font-family="Overpass,Arial,sans-serif" font-weight="800" text-anchor="middle"><rect x="22" y="10" width="94" height="28" rx="3" fill="#fff" stroke="#d42a2f" stroke-width="2.5"/><text x="69" y="23" font-size="10.5" fill="#d42a2f">NO PARKING</text><text x="69" y="33" font-size="8.5" fill="#d42a2f">7–9 AM MON–FRI</text><rect x="22" y="42" width="94" height="28" rx="3" fill="#fff" stroke="#13824a" stroke-width="2.5"/><text x="69" y="55" font-size="10.5" fill="#13824a">2 HR PARKING</text><text x="69" y="65" font-size="8.5" fill="#13824a">8 AM–6 PM PAY</text><rect x="22" y="74" width="94" height="24" rx="3" fill="#d42a2f"/><text x="69" y="90" font-size="10.5" fill="#fff">TOW ZONE</text><rect x="22" y="102" width="94" height="24" rx="3" fill="#fff" stroke="#15181c" stroke-width="2"/><text x="69" y="118" font-size="9.5" fill="#15181c">PERMIT AREA</text><path d="M132 70h44" stroke="#15181c" stroke-width="3" stroke-dasharray="5 5" stroke-linecap="round"/><path d="M172 62l10 8-10 8" fill="none" stroke="#15181c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="196" y="18" width="128" height="104" rx="16" fill="#fff" stroke="#d6dbe0"/><rect x="206" y="28" width="108" height="56" rx="10" fill="#13824a"/><text x="260" y="52" font-size="15" fill="#fff">Yes, until</text><text x="260" y="72" font-size="15" fill="#fff">6 PM</text><rect x="206" y="92" width="64" height="8" rx="4" fill="#13824a"/><rect x="270" y="92" width="22" height="8" fill="#e2a400"/><rect x="292" y="92" width="22" height="8" rx="4" fill="#d42a2f"/><text x="260" y="114" font-size="9.5" font-weight="600" fill="#59606a">Paid · 2-hour limit</text></g></svg>`;

const INTRO_OFF = 'pp-intro-off';
const PHONE = matchMedia('(max-width: 899px)'); // matches the phone layout in css/app.css

/**
 * The start card. Once someone closes it, later launches open straight onto the map;
 * the logo brings it back (show = true).
 */
function intro(show) {
  if (appState.sel || !cityData.garages) return;
  if (show) storage.del(INTRO_OFF);
  else if (storage.get(INTRO_OFF) && PHONE.matches) {
    closeSheet();
    return;
  }
  openSheet('fit');
  const examples = CITY.tries
    .map(
      ([question, target, sub], i) =>
        `<button type="button" data-q="${escapeHtml(question)}"><span class="dot" style="background:${i ? 'var(--red)' : 'var(--grn)'}">${escapeHtml(target[0])}</span><span><b>${escapeHtml(target)}</b>${escapeHtml(sub)}</span></button>`,
    )
    .join('');
  const stats = CITY.stats(cityData, segments)
    .map(([number, label]) => `<div><b>${escapeHtml(number)}</b><span>${escapeHtml(label)}</span></div>`)
    .join('');
  $('panel').innerHTML = `<div class="intro start"><button class="close" id="x" type="button" aria-label="Close">×</button>
  <div class="hero">${HERO_SVG}</div><h2>Can I park here? One tap, one clear answer.</h2>
  <p>Tap any curb on the map or search an address. You get yes or no, until when, what it costs, and the rule behind it.</p>
  <div class="try" id="try">${examples}</div>
  <details class="box"><summary>About the data</summary>
  <div class="stat mini">${stats}</div>
  <p>${escapeHtml(CITY.exact)}${cityData.garages.length ? ' Blue P tags are public garages and lots.' : ''}</p>
  <p class="fine">${escapeHtml(CITY.sources)}</p></details></div>`;
  $('x').onclick = dismissIntro;
  $('try').onclick = event => {
    const button = event.target.closest('button');
    if (!button) return;
    $('q').value = button.dataset.q;
    $('sf').requestSubmit();
  };
}
function dismissIntro() {
  storage.set(INTRO_OFF, true);
  closeSheet();
}
