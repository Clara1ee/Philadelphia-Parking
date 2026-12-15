'use strict';
/* Alerts: snow emergencies and big events that change parking, looked up with Claude's web search. */

function viewAlerts() {
  const cached = storage.get('pp-alerts-' + CITY.id);
  openView(
    `<div class="intro"><h2>${icon('alert')} Snow and event check</h2><p>Searches the web now for snow emergencies or parking suspensions in ${escapeHtml(CITY.name)}, and for big games and events in the next week.</p></div>
  <div class="acts"><button type="button" class="pri" id="achk">${cached ? 'Check again' : 'Check now'}</button></div><div id="aout"></div>
  ${infoBox('About alerts', 'This checks when you ask. A web page can’t send alerts once it’s closed.')}`,
    true,
  );
  navOn('nav-alerts');
  $('achk').onclick = checkAlerts;
  if (cached) showAlerts(cached);
}
async function checkAlerts() {
  const out = $('aout');
  out.innerHTML = infoBox('Searching…', 'This can take 20 to 40 seconds.');
  const sample = await capability('sample');
  let lim = {};
  try {
    lim = sample ? await sample.limits() : {};
  } catch {
    // Older hosts lack limits(); treat that as no web search, which the next lines report.
  }
  if (!sample || !lim.webSearch) {
    out.innerHTML = infoBox('Web search isn’t available in this view', 'Try claude.ai in a browser or the Claude app.');
    return;
  }
  const clock = cityClock(new Date()),
    alerts = CITY.alerts;
  const prompt = `Today is ${DAY_NAMES_FULL[clock.wd]} ${clock.ymd}, local time ${clockText(clock.h, clock.mi)}. Search the web and answer two questions with current, sourced facts only:
1) ${alerts.snow}
2) ${alerts.events}
Reply with JSON only: {"snow":{"declared":true|false,"summary":"one sentence"},"events":[{"date":"YYYY-MM-DD","time":"7:30 PM or TBD","what":"e.g. home team vs visitor","venue":"venue name"}],"sources":[{"title":"...","url":"https://..."}]}. Use an empty events list if none. Never invent events.`;
  try {
    const cached = { at: Date.now(), r: await sample.json(prompt, { webSearch: true, modelTier: 'default' }) };
    storage.set('pp-alerts-' + CITY.id, cached);
    showAlerts(cached);
  } catch (error) {
    out.innerHTML = infoBox(
      error && error.code === 'rate_limited' ? 'Too many checks right now' : 'The check didn’t finish',
      'Try again in a minute.',
    );
  }
}
function showAlerts(cached) {
  const out = $('aout');
  if (!out) return;
  const result = cached.r || {},
    snow = result.snow || {},
    events = Array.isArray(result.events) ? result.events.slice(0, 12) : [],
    alerts = CITY.alerts;
  const src = Array.isArray(result.sources) ? result.sources.filter(x => x && /^https:\/\//.test(String(x.url))).slice(0, 6) : [];
  const day = text => {
    const match = /^(\d{4})-(\d\d)-(\d\d)$/.exec(String(text || ''));
    return match
      ? `${DAY_NAMES[new Date(Date.UTC(+match[1], match[2] - 1, +match[3])).getUTCDay()]} ${+match[2]}/${+match[3]}`
      : String(text || '');
  };
  out.innerHTML = `<p class="where">Checked ${escapeHtml(when(new Date(cached.at), new Date()))}</p>
  <div class="big ${snow.declared ? 'x' : 'g'}"><b>${snow.declared ? 'Snow emergency or suspension in effect' : 'No snow emergency found'}</b><small>${escapeHtml(snow.summary || '')}</small></div>
  ${snow.declared && alerts.pastStorms ? `<div class="warn"><b>What happened in past storms.</b> ${escapeHtml(alerts.pastStorms)}</div>` : ''}
  ${snow.declared && CITY.snow && !appState.snowOn ? '<div class="acts"><button type="button" class="pri" id="snowon">Show snow routes as no parking</button></div>' : ''}
  <h4>Games and events, next 7 days</h4>${events.length ? `<ul class="sched">${events.map(x => `<li><i style="background:var(--pur)"></i><span class="t">${escapeHtml(day(x.date))}<small>${escapeHtml(x.time || '')}</small></span><span>${escapeHtml(x.what || '')}<small class="where"> · ${escapeHtml(x.venue || '')}</small></span></li>`).join('')}</ul><p class="where">${escapeHtml(alerts.venueNote)}</p>` : '<p class="where">None found.</p>'}
  ${src.length ? `<h4>Sources</h4><ul class="srcs">${src.map(x => `<li><a href="${escapeHtml(x.url)}" target="_blank" rel="noopener">${escapeHtml(x.title || x.url)}</a></li>`).join('')}</ul>` : ''}`;
  if ($('snowon'))
    $('snowon').onclick = () => {
      $('snow').checked = true;
      $('snow').dispatchEvent(new Event('change'));
      toast('Snow routes now show as no parking.');
      showAlerts(cached);
    };
}
