'use strict';
/* Shared pieces of the four header tools (Find a spot in find.js, My car in car.js, Scan a sign in
   scan.js, Alerts in alerts.js) and the crowd data in reports.js. Anything that needs Claude (shared
   data, photo reading, web search) hides itself when the page runs outside Claude, e.g. as the
   installed web app. */

/* ---------- Claude capabilities, loaded once and only when needed ---------- */
const capabilities = {};
function capability(name) {
  if (capabilities[name]) return capabilities[name];
  if (!HAS_CLAUDE) return Promise.resolve(null);
  return (capabilities[name] = Promise.race([
    claude.use(name).catch(() => null),
    new Promise(resolve => setTimeout(() => resolve(null), 12000)),
  ]));
}

/* ---------- shared view helpers ---------- */
const EMPTY_FC = { type: 'FeatureCollection', features: [] };
function openView(html, keepSel) {
  if (!keepSel) {
    appState.sel = null;
    setSelection(null);
  }
  if (appState.mapReady && appState.map.getSource('fd')) appState.map.getSource('fd').setData(EMPTY_FC);
  appState.back = null;
  openSheet();
  $('panel').innerHTML = `<button class="close" id="x" type="button" aria-label="Close">×</button>${html}`;
  $('x').onclick = () => {
    navOn(null);
    intro();
  };
  $('sheet').scrollTop = 0;
  navOn(null);
}
function navOn(id) {
  for (const button of document.querySelectorAll('#tools button')) button.classList.toggle('on', button.id === id);
}
const cellOf = (lng, lat) => `${CITY.id}:${Math.floor(lng / 0.004)}_${Math.floor(lat / 0.004)}`;
const walkText = meters => `${Math.max(1, Math.round(meters / 80))} min walk`;
const infoBox = (heading, body) => `<div class="box"><b>${heading}</b>${body}</div>`;
const isWeekend = clock => clock.wd === 0 || clock.wd === 6;
