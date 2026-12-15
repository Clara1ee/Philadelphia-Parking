# Parking check

**Can I park here, until when, and what does it cost?** Tap any curb, or search
an address, in Philadelphia, Manhattan or Pittsburgh. You get one plain answer,
a 36-hour schedule, and the city records behind it.

Live: <https://clara1ee.github.io/philly-parking/>. It installs to an iPhone home screen and works offline.

## What it does
- **Curb answer.** A yes or no for the curb you tap, with the time it changes, the price, and the rule that applies now. Every line says where it came from and how much to trust it.
- **Sign by sign** where the city publishes signs. That covers all of Manhattan (about 52,000 signs placed by pole position and arrow direction) and Center City Philadelphia between Broad and 6th. Elsewhere the answer comes from meter, permit, street-cleaning, snow-route and closure-permit data. Anything not in the data is marked unknown, never guessed.
- **Time travel.** Check any date and time. The app knows the PPA's nine free holidays, NYC's alternate-side and meter holidays for 2026 and 2027, and Pittsburgh's meter hours.
- **Find a spot.** Lists curbs that stay legal for your whole visit, ranked by walk time and cost, plus garage prices.
- **My car.** Gives a move-by time, a countdown and a calendar reminder.
- **Inside Claude only:** scan a sign photo, snow and event check, driver reports, and spot-finding odds. These hide themselves when the app runs on its own.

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
build/              open data → data/<city>/ (see build/README.md)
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

## Run locally
```sh
python3 -m http.server 8000     # then open http://localhost:8000/#nyc  (or #phl, #pgh)
```

## Accuracy
Posted signs always win. Data sources and their dates appear on every answer.
Data was downloaded and rules were rechecked on December 14, 2026. Known gaps:
- Philadelphia publishes no sign data outside Center City's SMART-project blocks, and its meter inventory dates from 2015.
- Pittsburgh's pay-station hours were last edited in 2018, and its data doesn't say which side of the street the meters are on.
- No city publishes private garage rates.
