'use strict';
/* The side panel (bottom sheet on phones): curb answer card, garage card and the start screen. */

const ICON = {
  find: '<path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/>',
  car: '<path d="M4 16V11l2-5h12l2 5v5"/><path d="M3 16h18v3H3z"/><circle cx="7.5" cy="16" r="1.2"/><circle cx="16.5" cy="16" r="1.2"/>',
  scan: '<path d="M4 8V5h3M17 5h3v3M20 16v3h-3M7 19H4v-3"/><rect x="8" y="8" width="8" height="8" rx="1"/>',
  alert: '<path d="M12 3a6 6 0 0 0-6 6v4l-2 3h16l-2-3V9a6 6 0 0 0-6-6z"/><path d="M10 19a2 2 0 0 0 4 0"/>',
};
const ico = n =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;
const SYM = {
  x: '<svg viewBox="0 0 40 40"><circle cx="20" cy="20" r="16" fill="none" stroke="currentColor" stroke-width="4"/><text x="20" y="27" text-anchor="middle" font-size="20" font-weight="800" fill="currentColor">P</text><path d="M9 9l22 22" stroke="currentColor" stroke-width="4"/></svg>',
  l: '<svg viewBox="0 0 40 40"><rect x="5" y="12" width="20" height="14" rx="2" fill="currentColor"/><path d="M25 16h6l4 5v5H25z" fill="currentColor"/><circle cx="12" cy="29" r="3.5" fill="currentColor"/><circle cx="29" cy="29" r="3.5" fill="currentColor"/></svg>',
  u: '<svg viewBox="0 0 40 40"><text x="20" y="29" text-anchor="middle" font-size="26" font-weight="800" fill="currentColor">?</text></svg>',
  p: '<svg viewBox="0 0 40 40"><text x="20" y="31" text-anchor="middle" font-size="30" font-weight="800" fill="currentColor">P</text></svg>',
};
const HAS_CLAUDE = !!(window.claude && window.claude.use);
const mapsLink = (lat, lng) => `https://www.google.com/maps/search/?api=1&query=${(+lat).toFixed(5)},${(+lng).toFixed(5)}`;

function openSheet(size) {
  const sh = $('sheet');
  sh.classList.remove('min', 'peek');
  if (size) sh.classList.add(size);
}
function closeButton() {
  $('x').onclick = () => {
    if (S.back) {
      const b = S.back;
      S.back = null;
      b();
      return;
    }
    S.sel = null;
    setSelection(null);
    intro();
  };
}

/** Block number and parity for the selected side. */
function blockOf(s, side) {
  const lo = side === 'L' ? s.lf : s.rf,
    hi = side === 'L' ? s.lt : s.rt;
  return { blk: Math.floor((lo || hi || 0) / 100) * 100, par: lo ? (lo % 2 ? 'odd' : 'even') : '' };
}
function curbTitle(s, side) {
  const { blk } = blockOf(s, side);
  return `${blk ? blk + ' block, ' : ''}${title(D.names[s.nameId])}, ${CN[sideCmp(s, side)]} side`;
}

function verdict(R, c) {
  const now = R[0],
    state = now.state,
    nx = R[1],
    T = S.T,
    nextOk = R.find(r => r.kind === 'g' || r.kind === 'm' || r.kind === 'p');
  switch (now.kind) {
    case 'x':
      return [
        'No parking now',
        cap1(state.text.replace(/^No parking: /, '')) +
          '.' +
          (nextOk
            ? ` You can park from ${when(new Date(nextOk.start), T)}${nextOk.kind === 'm' ? ' (paid)' : ''}.`
            : ' No legal window in the next 36 hours.'),
      ];
    case 'l':
      return [
        state.text,
        'Regular cars can’t park here now.' + (nextOk ? ` Regular parking from ${when(new Date(nextOk.start), T)}.` : ''),
      ];
    case 'm':
      return [
        state.rate ? `Yes, paid: ${CITY.rate(c, state.rate).text}` : 'Yes, with a time limit',
        state.text + '.' + (nx ? ` Until ${when(new Date(now.end), T)}, then ${lc(nx.label)}.` : ''),
      ];
    case 'p':
      return ['Permit zone', CITY.permitVerdict(c.s) || state.text];
    case 'g':
      return [
        'Yes, free now',
        state.text +
          '.' +
          (nx ? ` Until ${when(new Date(now.end), T)}, then ${lc(nx.label)}.` : ' No change in the next 36 hours.'),
      ];
    default:
      return [
        'No sign rules on file',
        nx && nx.kind === 'x'
          ? `No city-data rule until ${when(new Date(now.end), T)}, then ${lc(nx.label)}. This block’s other signs aren’t published, so read them.`
          : 'The city doesn’t publish this block’s signs. Read the posted signs.',
      ];
  }
}

/** "Where this comes from": one line per data source that shaped the answer. */
function sourceLines(c, p) {
  const s = c.s,
    lines = [];
  const add = (color, heading, text, source, [level, trust]) =>
    lines.push(
      `<li><i style="background:${color}"></i><span><b>${esc(heading)}</b> ${esc(text)}` +
        `<span class="src"><span class="tag ${level}">${esc(trust)}</span>${esc(source)}</span></span></li>`,
    );

  if (c.zone) {
    const posted = c.zone[1]
      .map(i => D.pol[i])
      .sort((a, b) => a[0] - b[0])
      .map(P => `${ruleState(P[2][0]).text}: ${P[1].map(spanTxt).join('; ')}${P[3] ? ' (school days)' : ''}`);
    add(
      'var(--ink)',
      'Posted signs for this curb',
      (posted.length ? posted.join('. ') + '. ' : '') + 'Any other time: no posted rule.',
      CITY.signLine.src,
      CITY.signLine.tag,
    );
  }
  if (c.spz) {
    add(
      KC[(SPZ[c.spz[0]] || { kind: 'm' }).kind],
      'City curb map',
      `${c.spz[0]} on this stretch of ${c.spz[1]}.`,
      CITY.curbMap.src,
      CITY.curbMap.tag,
    );
  }
  if (c.meters && c.meters.length) {
    const hours = new Set(c.meters.map(b => `${daysTxt(b[0])} ${mt(b[1])} to ${mt(b[2])}${b[3] ? `, ${dur(b[3])} limit` : ''}`));
    const rate = CITY.rate(c, c.meters[0]),
      line = CITY.meterLine.forCurb ? CITY.meterLine.forCurb(c) : CITY.meterLine;
    add(
      'var(--amb)',
      line.heading || 'Meters on this side',
      `${[...hours].join('; ')}. Rate ${rate.text}. Free outside these hours.`,
      `${line.src} ${rate.src}`,
      line.tag,
    );
  } else if (!c.zone && CITY.meterLine.none) {
    const { text, src, tag } = CITY.meterLine.none;
    add('var(--st)', 'No meters on record', text, src, tag);
  }
  if (s.clean && CITY.cleaning) {
    const day = cleanDay(s, c.side),
      hours = D.times[s.clean[2]],
      w = win(hours),
      { par } = blockOf(s, c.side);
    const when = `${day ? DFULL[day] : 'Day not listed'} ${w ? mt(w[0]) + ' to ' + mt(w[1]) : hours} on this side${par ? ` (${par} numbers)` : ''}.`;
    add('var(--red)', 'Street cleaning', `${when} ${CITY.cleaning.note(cleaningInSeason(p))}`, CITY.cleaning.src, ['hi', 'High']);
  }
  if (s.permit) {
    const line = CITY.permitLine(s, c);
    if (line) add('var(--amb)', 'Residential permit parking', line.text, line.src, line.tag);
  }
  if (NOPARK.has(s.cls)) add('var(--red)', 'Highway or ramp', 'No parking.', 'City street centerlines', ['hi', 'High']);
  return lines;
}

const CLOSURE_KIND = { F: 'Full street closure', P: 'Partial street closure', W: 'Sidewalk closure' };

/** Closure permits on this block (up to three) and the snow-route note. */
function warnings(s) {
  const out = [],
    now = S.T.getTime();
  const date = ms => {
    const q = local(new Date(ms));
    return `${q.mo}/${q.d}/${String(q.y).slice(2)}`;
  };
  for (const [kind, start, end, permit, purpose, type] of (s.closures || []).slice(0, 3)) {
    if (end < now) continue;
    const link =
      permit && CITY.closurePermitUrl
        ? `<a href="${CITY.closurePermitUrl(permit)}" target="_blank" rel="noopener">Permit ${esc(permit)}</a>`
        : '';
    out.push(
      `<div class="warn"><b>${CLOSURE_KIND[kind] || CLOSURE_KIND.P} permit</b> ` +
        `${start <= now ? 'in effect' : 'starts ' + date(start)} through ${date(end)}: ${esc(title(type || 'work'))}${purpose ? ', ' + esc(purpose.toLowerCase()) : ''}. ` +
        `${kind === 'P' ? 'Temporary no-parking signs may be posted. ' : ''}${link}</div>`,
    );
  }
  if (s.snow && !S.snowOn) {
    out.push(
      '<div class="warn"><b>Snow emergency route.</b> When the city declares a snow emergency, no parking and cars are towed. Turn it on in the time menu if one is declared.</div>',
    );
  }
  return out;
}

/** Every sign-level stretch along this side of the block, in order. */
function alongList(c) {
  const s = c.s,
    zl = zside.get(s.id + c.side);
  if (!zl || zl.length < 2) return '';
  const a = s.co[0],
    e = s.co[s.co.length - 1],
    ux = (e[0] - a[0]) * K,
    uy = (e[1] - a[1]) * M,
    ul = Math.hypot(ux, uy) || 1,
    p = local(S.T);
  const items = zl
    .map(i => {
      const z = D.zones[i],
        m = mid(z[0]),
        state = stateAt({ ...c, zone: z }, S.T, p);
      return {
        i,
        pos: ((m[0] - a[0]) * K * ux + (m[1] - a[1]) * M * uy) / ul,
        len: z.len,
        state,
        label: state.text + (state.rate ? ' · ' + CITY.rate(c, state.rate).text : ''),
      };
    })
    .sort((x, y) => x.pos - y.pos);
  const okft = Math.round(items.filter(x => x.state.kind === 'g' || x.state.kind === 'm').reduce((t, x) => t + x.len, 0) * 3.281);
  return `<h4>Along this side of the block, right now</h4><p class="where" style="margin:0 0 6px">${okft ? `About ${okft} ft of this curb allows regular parking now.` : 'No stretch of this curb allows regular parking now.'} Tap a row to check it.</p>
  <ul class="sched">${items.map(x => `<li data-z="${x.i}" style="cursor:pointer;${D.zones[x.i] === c.zone ? 'background:var(--soft)' : ''}"><i style="background:${KC[x.state.kind === 'c' ? 'u' : x.state.kind]}"></i><span class="t">${Math.round(x.len * 3.281)} ft${D.zones[x.i] === c.zone ? '<small>you tapped here</small>' : ''}</span><span>${esc(x.label)}</span></li>`).join('')}</ul>`;
}

function hydrantNote(c) {
  if (!c.inRow || !D.hyd || !D.hyd.length) return '';
  let hd = 1e9;
  for (const h of D.hyd) hd = Math.min(hd, Math.hypot((h[0] - c.lng) * K, (h[1] - c.lat) * M));
  return hd < 40
    ? `<div class="box"><b>Fire hydrant about ${Math.round(hd * 3.281)} ft from where you tapped</b>No parking within 15 ft of it, sign or no sign.</div>`
    : '';
}

function renderCurb() {
  const c = S.sel,
    s = c.s,
    T = S.T,
    p = local(T),
    name = title(D.names[s.nameId]),
    { blk, par } = blockOf(s, c.side);
  const t0 = new Date(Math.floor(T.getTime() / 9e5) * 9e5),
    R = runs(c, t0, 36),
    now = R[0];
  const [big, sub] = verdict(R, c);
  const rows = R.slice(0, 8)
    .map(
      (r, i) =>
        `<li><i style="background:${KC[r.kind]}"></i><span class="t">${esc(i === 0 ? 'Now' : shortWhen(new Date(r.start), T))}<small>to ${esc(shortWhen(new Date(r.end), T))}</small></span><span>${esc(r.label)}</span></li>`,
    )
    .join('');
  const bar = R.map(r => `<i style="width:${(r.end - r.start) / 1296e3}%;background:${KC[r.kind]}"></i>`).join('');
  const ticks = [0, 9, 18, 27, 36].map(h => `<span>${esc(shortWhen(new Date(t0.getTime() + h * 3600e3), T))}</span>`).join('');
  const note = CITY.zoneNote(c),
    metered = R.some(r => r.state.rate) || c.meters;
  openSheet();
  $('panel').innerHTML = `<button class="close" id="x" type="button" aria-label="Close">×</button>
  <div class="where">${S.live ? 'Checking now' : 'Checking for ' + esc(when(T, new Date()))}</div>
  <div class="addr">${blk ? blk + ' block, ' : ''}${esc(name)}</div>
  <div class="zone">${cap1(CN[c.cmp])} side${par ? `, ${par} numbers` : ''}${note ? ' · ' + note : ''}${c.zone ? ' · sign-level data' : ''}</div>
  <div class="big v ${now.kind === 'c' ? 'u' : now.kind}"><span class="sym" aria-hidden="true">${SYM[now.kind] || (now.kind === 'c' ? SYM.u : SYM.p)}</span><span><b>${esc(big)}</b><small>${esc(sub)}</small></span></div>
  <div class="acts"><button type="button" class="pri" id="park">${ico('car')}I parked here</button>${HAS_CLAUDE ? `<button type="button" id="scanb">${ico('scan')}Scan the sign</button>` : ''}${metered ? `<a href="${CITY.pay.url}" target="_blank" rel="noopener">Pay with ${CITY.pay.name} ↗</a>` : ''}</div>
  ${warnings(s).join('')}
  <h4>When can I park here?</h4>
  <ul class="sched">${rows}</ul>
  <div class="bar">${bar}</div><div class="ticks">${ticks}</div>
  ${hydrantNote(c)}
  ${alongList(c)}
  <h4>Where this comes from</h4>
  <ul class="rules">${sourceLines(c, p).join('')}</ul>
  <div class="box"><b>Always illegal, sign or no sign</b>${CITY.law.text} <span class="src">${CITY.law.src}</span></div>
  <div class="box"><b>Not in public data for this spot</b>${esc(cap1(CITY.unknown(c).join(', ')))}. If a sign says something different, the sign wins.</div>
  <div id="xtra"></div><div id="repbox"></div>
  <div class="btns">${HAS_CLAUDE ? '<button type="button" id="repb">Report a problem</button>' : ''}<button type="button" id="cp">Copy summary</button><a href="${mapsLink(c.lat, c.lng)}" target="_blank" rel="noopener">Open in Maps</a></div>`;
  for (const li of $('panel').querySelectorAll('[data-z]'))
    li.onclick = () => {
      const z = D.zones[+li.dataset.z],
        m = mid(z[0]);
      S.sel = { ...S.sel, zone: z, lng: m[0], lat: m[1], spz: null };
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
      await navigator.clipboard.writeText(`${blk} block ${name}, ${CN[c.cmp]} side: ${big}. ${sub}`);
      toast('Copied.');
    } catch (e) {
      toast('Copy isn’t allowed here.');
    }
  };
  fillExtras();
  setSelection([lineF(c.zone ? c.zone[0] : s.co), pointF([c.lng, c.lat])]);
  $('sheet').scrollTop = 0;
}

function showGarage(g) {
  S.sel = null;
  setSelection([pointF(g[2])]);
  openSheet();
  $('panel').innerHTML = `<button class="close" id="x" type="button" aria-label="Close">×</button>
  <div class="where">${esc(CITY.garages[g[6]] || 'Parking')}</div><div class="addr">${esc(g[0])}</div><div class="zone">${esc(g[1])}${g[3] ? ' · ' + esc(g[3]) : ''}</div>
  ${g[4].length ? `<h4>Posted rates</h4><table class="rt">${g[4].map(r => `<tr><td>${esc(r[0])}${r[2] ? `<small>${esc(r[2])}</small>` : ''}</td><td>${esc(r[1])}</td></tr>`).join('')}</table>` : '<div class="box"><b>Rates aren’t listed here</b>This lot is listed without prices. Its own page may show them.</div>'}
  <p class="fine">${esc(CITY.garages.note)}</p>
  <div class="btns"><a href="${esc(g[5])}" target="_blank" rel="noopener">${esc(CITY.garages.link)}</a><a href="${mapsLink(g[2][1], g[2][0])}" target="_blank" rel="noopener">Directions</a></div>`;
  closeButton();
  $('sheet').scrollTop = 0;
}

const HERO = `<svg viewBox="0 0 340 150" role="img" aria-label="A pole with four confusing parking signs turns into one clear answer"><defs><linearGradient id="hg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfe3f5"/><stop offset="1" stop-color="#eef2f6"/></linearGradient></defs><rect width="340" height="150" fill="url(#hg)" opacity=".6"/><rect x="0" y="132" width="340" height="18" fill="#1e2226"/><rect x="0" y="128" width="340" height="5" fill="#b8bec6"/><rect x="66" y="8" width="7" height="124" rx="2" fill="#7c858f"/><rect x="72" y="8" width="2" height="124" fill="#a8b0b8"/><g font-family="Overpass,Arial,sans-serif" font-weight="800" text-anchor="middle"><rect x="22" y="10" width="94" height="28" rx="3" fill="#fff" stroke="#d42a2f" stroke-width="2.5"/><text x="69" y="23" font-size="10.5" fill="#d42a2f">NO PARKING</text><text x="69" y="33" font-size="8.5" fill="#d42a2f">7–9 AM MON–FRI</text><rect x="22" y="42" width="94" height="28" rx="3" fill="#fff" stroke="#13824a" stroke-width="2.5"/><text x="69" y="55" font-size="10.5" fill="#13824a">2 HR PARKING</text><text x="69" y="65" font-size="8.5" fill="#13824a">8 AM–6 PM PAY</text><rect x="22" y="74" width="94" height="24" rx="3" fill="#d42a2f"/><text x="69" y="90" font-size="10.5" fill="#fff">TOW ZONE</text><rect x="22" y="102" width="94" height="24" rx="3" fill="#fff" stroke="#15181c" stroke-width="2"/><text x="69" y="118" font-size="9.5" fill="#15181c">PERMIT AREA</text><path d="M132 70h44" stroke="#15181c" stroke-width="3" stroke-dasharray="5 5" stroke-linecap="round"/><path d="M172 62l10 8-10 8" fill="none" stroke="#15181c" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><rect x="196" y="18" width="128" height="104" rx="16" fill="#fff" stroke="#d6dbe0"/><rect x="206" y="28" width="108" height="56" rx="10" fill="#13824a"/><text x="260" y="52" font-size="15" fill="#fff">Yes, until</text><text x="260" y="72" font-size="15" fill="#fff">6 PM</text><rect x="206" y="92" width="64" height="8" rx="4" fill="#13824a"/><rect x="270" y="92" width="22" height="8" fill="#e2a400"/><rect x="292" y="92" width="22" height="8" rx="4" fill="#d42a2f"/><text x="260" y="114" font-size="9.5" font-weight="600" fill="#59606a">Paid · 2-hour limit</text></g></svg>`;

function intro() {
  if (S.sel || !D.garages) return;
  $('sheet').classList.add('min');
  const tries = CITY.tries
    .map(
      ([q, t, sub], i) =>
        `<button type="button" data-q="${esc(q)}"><span class="dot" style="background:${i ? 'var(--red)' : 'var(--grn)'}">${esc(t[0])}</span><span><b>${esc(t)}</b>${esc(sub)}</span></button>`,
    )
    .join('');
  $('panel').innerHTML = `<div class="intro"><div class="hero">${HERO}</div><h2>Can I park here? One tap, one clear answer.</h2>
  <p>Tap any curb on the map or search an address in ${esc(CITY.name)}. You get yes or no, until when, what it costs, and the rule behind it.${D.garages.length ? ' Blue P tags are public garages and lots.' : ''}</p>
  <div class="try" id="try">${tries}<button type="button" data-tool="nav-find">${ico('find')}<span><b>Find a spot</b>Legal for your whole visit</span></button>${HAS_CLAUDE ? `<button type="button" data-tool="nav-scan">${ico('scan')}<span><b>Scan a sign</b>Answer from a photo</span></button>` : `<button type="button" data-tool="nav-car">${ico('car')}<span><b>My car</b>Move-by time and reminder</span></button>`}</div>
  <div class="stat mini">${CITY.stats(D, segs)
    .map(([n, l]) => `<div><b>${esc(n)}</b><span>${esc(l)}</span></div>`)
    .join('')}</div>
  <details class="box"><summary>How exact is it?</summary><p>${esc(CITY.exact)}</p></details>
  <p class="fine">${esc(CITY.sources)}</p></div>`;
  $('try').onclick = e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (b.dataset.tool) {
      $(b.dataset.tool).click();
      return;
    }
    $('q').value = b.dataset.q;
    $('sf').requestSubmit();
  };
}
