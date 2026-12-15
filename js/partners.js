'use strict';
/* Garage partners: a preview of what a paid partner listing could look like.

   It only turns on when the page is opened with ?demo=partners, so the public app never shows it.
   Every partner below is made up: the names, places, prices and deals are samples for a pitch, not
   real garages or offers. A real version would load signed-up partners from a file or the database
   instead of DEMO_PARTNERS, and keep the same three places in the app:
   - a gold pin on the map,
   - a featured row in Find a spot,
   - a "can't park here?" suggestion on curbs where you can't park.
   Partner listings are always labelled, and never change the curb answers. */

const PARTNER_DEMO = new URLSearchParams(location.search).get('demo') === 'partners';
const PARTNER_RADIUS_METERS = 1200; // how far away a partner can be and still be suggested (about 15 minutes' walk)

const DEMO_PARTNERS = {
  phl: [
    {
      name: 'Sample Garage, Rittenhouse',
      at: [-75.1718, 39.9487],
      hours: '24 hours, 7 days',
      features: ['Covered', 'EV charging', 'Valet'],
      rates: [
        ['Up to 1 hour', '$14'],
        ['Up to 3 hours', '$22'],
        ['Evening', '$12', 'In after 5 PM, out by 2 AM'],
      ],
      deal: {
        title: '$3 off any evening stay',
        detail: 'Book through Parking Check and show the code at the gate.',
        code: 'DEMO-PC3',
      },
    },
    {
      name: 'Sample Lot, Chinatown',
      at: [-75.1552, 39.9543],
      hours: '6 AM to midnight',
      features: ['Open-air', 'Attendant on site'],
      rates: [
        ['Up to 2 hours', '$15'],
        ['All day', '$24'],
      ],
      deal: { title: 'First 30 minutes free', detail: 'For stays of 2 hours or more booked in the app.', code: 'DEMO-30FREE' },
    },
  ],
  nyc: [
    {
      name: 'Sample Garage, West 56th',
      at: [-73.9806, 40.7648],
      hours: '24 hours, 7 days',
      features: ['Covered', 'SUV surcharge waived'],
      rates: [
        ['Up to 1 hour', '$28'],
        ['Up to 3 hours', '$42'],
        ['Early bird', '$35', 'In 6 to 9 AM, out by 7 PM'],
      ],
      deal: { title: '15% off the posted rate', detail: 'Reserved in the app, paid at the garage.', code: 'DEMO-PC15' },
    },
  ],
  pgh: [
    {
      name: 'Sample Garage, Oakland',
      at: [-79.9534, 40.4426],
      hours: '24 hours, 7 days',
      features: ['Covered', 'EV charging'],
      rates: [
        ['Up to 1 hour', '$5'],
        ['Up to 4 hours', '$10'],
        ['Event night', '$15'],
      ],
      deal: { title: '$2 off game and event nights', detail: 'Book ahead in the app to hold a space.', code: 'DEMO-PGH2' },
    },
    {
      name: 'Sample Lot, Strip District',
      at: [-79.9783, 40.4521],
      hours: '7 AM to 11 PM',
      features: ['Open-air'],
      rates: [
        ['Up to 2 hours', '$6'],
        ['All day', '$12'],
      ],
      deal: {
        title: 'Free Saturday morning before 10 AM',
        detail: 'For market shoppers who book in the app.',
        code: 'DEMO-STRIP',
      },
    },
  ],
};

const partners = PARTNER_DEMO ? DEMO_PARTNERS[CITY.id] || [] : [];

const PARTNER_FINE_PRINT =
  'Demo partner: made up to show what a partner listing would look like. It is not a real garage or offer. ' +
  'In a real version, partners pay a fee or commission for bookings made through the app, listings are always marked, ' +
  'and they never change whether a curb is legal.';

function metersTo(partner, lng, lat) {
  return Math.hypot((partner.at[0] - lng) * METERS_PER_DEG_LNG, (partner.at[1] - lat) * METERS_PER_DEG_LAT) * 1.25;
}
function nearestPartner(lng, lat) {
  let best = null;
  for (const partner of partners) {
    const meters = metersTo(partner, lng, lat);
    if (meters <= PARTNER_RADIUS_METERS && (!best || meters < best.meters)) best = { partner, meters };
  }
  return best;
}

/** A partner row that opens the partner card; used in Find a spot and on the curb card. */
function partnerRow(partner, meters, heading) {
  return `<h4>${escapeHtml(heading)} <span class="sponsor">Partner · demo</span></h4>
  <button type="button" class="partner-row" data-partner="${partners.indexOf(partner)}">
    <span class="star" aria-hidden="true">★</span>
    <span><b>${escapeHtml(partner.name)}</b><small>${escapeHtml(walkText(meters))} · ${escapeHtml(partner.rates[0][0])} ${escapeHtml(partner.rates[0][1])}</small><em>${escapeHtml(partner.deal.title)}</em></span>
  </button>`;
}
function wirePartnerRows(container, back) {
  for (const row of container.querySelectorAll('[data-partner]'))
    row.onclick = () => {
      const partner = partners[+row.dataset.partner];
      showPartner(partner);
      appState.back = back;
      if (appState.map) appState.map.flyTo({ center: partner.at, zoom: 16.5 });
    };
}

/** Curb card: when a regular car can't park here now, suggest the nearest partner. */
function partnerNearCurb(curb, kind) {
  if (!partners.length || (kind !== 'x' && kind !== 'l')) return '';
  const near = nearestPartner(curb.lng, curb.lat);
  return near ? partnerRow(near.partner, near.meters, 'Can’t park here? Nearby partner') : '';
}

/** Find a spot: the nearest partner to the destination, above the public garages. */
function partnerInFind(place) {
  const near = partners.length ? nearestPartner(place.lng, place.lat) : null;
  return near ? partnerRow(near.partner, near.meters, 'Featured garage') : '';
}

function showPartner(partner) {
  appState.sel = null;
  setSelection([pointFeature(partner.at)]);
  openSheet();
  $('panel').innerHTML = `<button class="close" id="x" type="button" aria-label="Close">×</button>
  <div class="where">Partner garage <span class="sponsor">Demo</span></div>
  <div class="addr">${escapeHtml(partner.name)}</div>
  <div class="zone">${escapeHtml(partner.hours)} · ${partner.features.map(escapeHtml).join(' · ')}</div>
  <div class="box deal"><b>${escapeHtml(partner.deal.title)}</b>${escapeHtml(partner.deal.detail)} Code <code>${escapeHtml(partner.deal.code)}</code></div>
  <div class="acts"><button type="button" class="pri" id="reserve">Reserve a space</button><a href="${mapsLink(partner.at[1], partner.at[0])}" target="_blank" rel="noopener">Directions</a></div>
  <h4>Rates</h4><table class="rt">${partner.rates.map(row => `<tr><td>${escapeHtml(row[0])}${row[2] ? `<small>${escapeHtml(row[2])}</small>` : ''}</td><td>${escapeHtml(row[1])}</td></tr>`).join('')}</table>
  <p class="fine">${escapeHtml(PARTNER_FINE_PRINT)}</p>`;
  $('reserve').onclick = () =>
    toast('Demo only: a real partner listing would open the garage’s booking page here, with the deal applied.');
  closeButton();
  $('sheet').scrollTop = 0;
}

function partnerMarkers() {
  for (const partner of partners) {
    const marker = document.createElement('button');
    marker.type = 'button';
    marker.className = 'gm partner';
    marker.innerHTML = `<b aria-hidden="true">★</b>${escapeHtml(partner.rates[0][1])}`;
    marker.setAttribute('aria-label', `${partner.name}, demo partner garage`);
    marker.addEventListener('click', event => {
      event.stopPropagation();
      showPartner(partner);
    });
    new maplibregl.Marker({ element: marker }).setLngLat(partner.at).addTo(appState.map);
  }
}

if (partners.length) {
  document.body.classList.add('partner-demo');
  $('map').insertAdjacentHTML('beforeend', '<div class="demo-ribbon">Partner preview · sample garages</div>');
  if (appState.mapReady) partnerMarkers();
  else document.addEventListener('mapready', partnerMarkers, { once: true });
}
