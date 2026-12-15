# Parking check

Tap a curb and find out if you can park there, until when, and how much it costs. Works in Philadelphia, Manhattan and Pittsburgh.

**Try it:** https://clara1ee.github.io/Philadelphia-Parking/

<p>
  <img src="docs/curb.png" width="250" alt="Tapping a curb on Arch St shows: Yes, free now, until 8 AM, then $4/hr">
  <img src="docs/nyc.png" width="250" alt="Manhattan streets colored by what's allowed right now">
  <img src="docs/find.png" width="250" alt="Find a spot: enter where you're going, when, and for how long">
</p>

On an iPhone, open the link in Safari, tap Share, then Add to Home Screen. It works like an app after that, even with no signal.

## Why

Parking signs are confusing, and getting a ticket because you misread one is the worst. Cities already publish a lot of the rules as open data (meters, permit zones, street cleaning, snow routes, and in some places every single sign), so this puts it all on one map and gives you a straight answer.

## What you can do

- Tap any curb to get a yes or no, when that changes, the price, and which rule applies. You can see where each answer comes from.
- Check a different day or time, like tomorrow morning or a holiday. Free holidays and street cleaning days are built in.
- Use Find a spot to see curbs where you can stay for your whole visit, sorted by walking distance and cost, plus nearby garage prices.
- Tap I parked here to save where your car is and when you have to move it, with a calendar reminder.

Manhattan and Center City Philly (Broad to 6th) are mapped sign by sign. Everywhere else uses meter, permit, cleaning and snow route data. If something isn't in the data, the app says it doesn't know instead of guessing.

A few extras (reading a photo of a sign, snow and game day alerts, driver reports) only work when the app runs inside Claude, so they're hidden here for now.

## How it's built

```
index.html          markup only; starts the city's data downloads in <head>
css/app.css         one stylesheet; light and dark; phone bottom sheet
js/
  util.js           DOM, text, New York time, geometry helpers (no state)
  cities.js         ← everything city-specific: bounds, holidays, rates, sources, copy
  engine.js         rules engine: (curb, time) → state; schedules ("runs")
  data.js           progressive loader + spatial indexes; map colour per street/curb
  map.js            MapLibre layers, feature-state recolouring, tap → curb
  card.js           curb answer card, garage card, start screen
  controls.js       time menu, city switcher, address search, location, sheet drag
  tools.js          what the tools share: Claude capabilities, panels, small helpers
  car.js            My car: move-by time, reminder, check-in
  reports.js        crowd reports and odds of finding a spot
  scan.js           Scan a sign from a photo
  find.js           Find a spot for a whole visit
  alerts.js         snow emergencies and big events
  partners.js       garage partner preview, only with ?demo=partners (sample garages)
  app.js            boot order
lib/                MapLibre GL 4.7.1 (bundled; no map tiles needed)
data/<city>/        geo.json · rules.json · zones.json · details.json
build/              open data → data/<city>/: fetch.py, phl.py, nyc.py, pgh.py (see build/README.md)
tests/              rules-engine tests on the real city data
```

**One engine, many cities.** The engine, map and UI never name a city. Each
city is four data files in a shared format (documented in
[build/README.md](build/README.md)) plus one entry in `js/cities.js`. That entry
holds hooks for holidays, rate text and suspended rules. Adding a city means
writing one builder and one config entry.

**Fast on a phone.** There are no tile servers. Streets draw from about 1 MB
of delta-encoded geometry as soon as it lands. Rules, curbs and addresses
stream in after that, and each one improves the map without blocking it.
Changing the time recolours the map through MapLibre feature-state, so only
the streets that changed are updated, in about 50 ms. A coloured map appears
in under a second on a laptop.

**Plain files.** The app is static HTML, CSS and JS with relative paths, so it
runs from GitHub Pages, any static host, or as a Claude artifact. The scripts
are classic `<script>` tags that share one global scope, loaded in dependency
order. There is no bundler and no build step for the front end.

**Readable on purpose.** Street segments are objects with named fields
(`s.meters`, `s.permit`, `s.clean`), and every answer is a `{ kind, text }`
state. One formatter config (Prettier for JS, Black for Python) keeps the style
consistent.

## Run locally
```sh
python3 -m http.server 8000     # then open http://localhost:8000/#nyc  (or #phl, #pgh)
npm install && pip install -r requirements.txt   # only for tests, lint and rebuilding data
```

## Tests
```sh
node tests/engine.test.js       # or: node tests/engine.test.js nyc
```
The tests load the app's own `js/` files with the real data for each city and
check the answers a driver would get. They cover meters and their rates, the
PPA's free holidays, Philadelphia street cleaning in and out of season, snow
routes, highways, NYC sign schedules, Alternate Side Parking and meter holidays,
NYC's higher second-hour price, and Pittsburgh's meters and permit-area hours.
They need nothing but Node.

## Accuracy

The posted sign always wins, so double check it. The data was downloaded and the rules were checked on December 14, 2026.

What changed in December 2026:

- Pittsburgh meter hours now come from the Parking Authority's current meter policy instead of 2018 pay-station records. That adds the late-night hours on the South Side and on Butler Street in Lawrenceville, and the Authority's list of holidays with free meters.
- Pittsburgh now knows the side of the street for about 1,000 metered curbs, from the Authority's current payment points, which are filed by block and odd or even side. It also picked up 339 metered blocks that the older metered-streets map was missing.
- The 12 Pittsburgh Parking Authority garages are on the map with the rates from their own pages.

Gaps that are still open, and why:

- **Philadelphia signs outside Center City.** The only sign-level data is the city's SMART project survey of the 112 blocks between Broad and 6th. The same dataset has an INRIX inventory covering all of greater Center City, including Rittenhouse, but where both exist they agree on only about 55% of the curb. INRIX marks most curbs the city calls unrestricted as no parking, so it stays out of the answers. The city plans a citywide version (about $10 million, no date yet).
- **Philadelphia meter list from 2015.** The PPA hasn't published a newer one. Center City rates use the PPA's July 2025 schedule, but meter hours and time limits everywhere, and rates outside Center City, still come from 2015.
- **Pittsburgh time limits and rush-hour bans** still come from pay-station records last edited in 2018. The Authority doesn't publish them anywhere newer. About a third of Pittsburgh's metered curbs still don't say which side the meters are on.
- **Private garage prices** aren't published as open data in any of the three cities. Philadelphia and Pittsburgh show only the parking authorities' own garages, and NYC shows none.

What would close them: a Right-to-Know request to the PPA for its current meter and kiosk inventory, the same to the Pittsburgh Parking Authority for time limits, the city's citywide curb data when it ships, a feed from a booking service like SpotHero or ParkWhiz for private garages, and people logging signs in the app.
