'use strict';
/* Start-up: draw the map as soon as streets arrive, colour it when rules arrive,
   add sign-level curbs and addresses as they land. Nothing here blocks the first paint. */

document.title = `Parking check · ${CITY.short}`;
$('brand').textContent = `${CITY.short} parking check`;
$('dt').setAttribute('aria-label', `Date and time in ${CITY.name}`);
legend();
setTime(new Date(), true);
initMap();

const whenMap = fn => (S.mapReady ? fn() : document.addEventListener('mapready', fn, { once: true }));

load.geo.then(() => whenMap(addStreets));
load.rules.then(() => {
  S.styled = true;
  restyle(true);
  if (S.mapReady) garageMarkers();
  intro();
});
load.zones.then(() => {
  restyle();
  if (S.mapReady) addZones();
  carbar();
  loadReports();
  if (S.sel) renderCurb();
});
load.details.then(() => {
  if (S.styled) restyle();
});
whenMap(drawReports);

Promise.all([load.geo, load.rules]).catch(e => {
  console.error(e);
  const l = $('load');
  if (l) l.innerHTML = '<div><b>Couldn’t load the street data.</b>Try reloading the page.</div>';
});
for (const p of [load.zones, load.details]) p.catch(e => console.error(e));
