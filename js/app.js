'use strict';
/* Start-up: draw the map as soon as streets arrive, colour it when rules arrive,
   add sign-level curbs and addresses as they land. Nothing here blocks the first paint. */

document.title = `Parking check · ${CITY.short}`;
$('brand').textContent = `${CITY.short} parking check`;
$('logo').onclick = () => {
  appState.sel = null;
  setSelection(null);
  intro(true);
};
$('dt').setAttribute('aria-label', `Date and time in ${CITY.name}`);
legend();

/* header tools */
for (const [id, name, open] of [
  ['nav-find', 'find', viewFind],
  ['nav-car', 'car', viewCar],
  ['nav-scan', 'scan', viewScan],
  ['nav-alerts', 'alert', viewAlerts],
]) {
  $(id).insertAdjacentHTML('afterbegin', icon(name));
  $(id).onclick = open;
}
$('nav-scan').hidden = $('nav-alerts').hidden = !HAS_CLAUDE;

setTime(new Date(), true);
initMap();

const whenMap = callback => (appState.mapReady ? callback() : document.addEventListener('mapready', callback, { once: true }));

load.geo.then(() => whenMap(addStreets));
load.rules.then(() => {
  appState.styled = true;
  restyle(true);
  if (appState.mapReady) garageMarkers();
  intro();
});
load.zones.then(() => {
  restyle();
  if (appState.mapReady) addZones();
  carbar();
  loadReports();
  if (appState.sel) renderCurb();
});
load.details.then(() => {
  if (appState.styled) restyle();
});
whenMap(drawReports);

Promise.all([load.geo, load.rules]).catch(error => {
  console.error(error);
  const loading = $('load');
  if (loading) loading.innerHTML = '<div><b>Couldn’t load the street data.</b>Try reloading the page.</div>';
});
for (const promise of [load.zones, load.details]) promise.catch(error => console.error(error));
