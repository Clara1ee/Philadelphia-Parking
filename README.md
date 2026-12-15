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
  tools.js          Find a spot, My car, Scan, Alerts, reports, odds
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

The posted sign always wins, so double check it. The data was downloaded and the rules were checked on December 14, 2026. Some known gaps:

- Philadelphia doesn't publish sign data outside Center City, and its meter list is from 2015.
- Pittsburgh's meter hours were last updated in 2018, and the data doesn't say which side of the street the meters are on.
- Cities don't publish private garage prices, so the ones shown can be out of date.
