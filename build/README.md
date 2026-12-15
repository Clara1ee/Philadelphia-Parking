# Data builds

Each city has a builder that turns public open data into the same four files in
`data/<city>/`. The app (`js/`) reads only those files plus the city's entry in
`js/cities.js`. So to add a city you write a builder and a config entry, and you
don't touch the engine, the map or the UI.

| City | Builder | Inputs (`raw/<city>/`) | Sign-level curbs |
|---|---|---|---|
| Philadelphia | `build/phl.py` | City ArcGIS layers (centerlines, SweepPHL, snow routes, closure permits, Spruce/Pine curb zones), PPA permit blocks and 2015 meter inventory (Carto), SMART-project curb data (Zenodo 20186590); garages hand-checked in `build/phl_garages.json` | Broad–6th, Spring Garden–South |
| Manhattan | `build/nyc.py` | NYC Open Data: centerline `inkn-q76z`, parking signs `nfid-uabd`, ParkNYC block faces `e7yp-wx55` | All of Manhattan |
| Pittsburgh | `build/pgh.py` | WPRDC: street centerlines, metered streets, meter areas, pay stations, RPP areas | None published |

```sh
pip install pyproj                 # NYC signs use NY State Plane coordinates
python3 build/fetch.py phl && python3 build/phl.py
python3 build/fetch.py nyc && python3 build/nyc.py
python3 build/fetch.py pgh && python3 build/pgh.py
```

`raw/` isn't committed. It holds about 110 MB of downloads, and `build/fetch.py`
recreates it. `build/common.py` holds the shared helpers: Douglas–Peucker
simplification in metres, delta encoding, a segment index that snaps points to
the nearest street and side, and curb offsetting.

## The data contract

Coordinates are delta-encoded integers of 1e-5 degrees, about 1 m:
`[x0, y0, dx1, dy1, …]`. Sides are `L` and `R` relative to the line's drawing
direction. Compass sides are `N`, `S`, `E` and `W`. A day mask is a 7-bit number
with Sunday as bit 0 (`127` means every day). Times are minutes after midnight,
local time.

### `geo.json`: streets (loaded first, draws the map)
```js
{ names: ["SPRUCE ST", …],
  g: [[nameIndex, roadClass, flatCoords], …] }        // array index = segment id
```
`roadClass` 1, 9 and 10 mean highway, ramp or bridge. Those are always no parking.

### `rules.json`: street-level rules (colours the map)
```js
{ times: ["9AM-3PM", …],                                // shared strings used by cleaning entries
  r: [[segId, permit, cleaning, snowRoute, meters, fullClosures], …],
  garages: [[name, address, [lng, lat], hours, [[label, price, note?], …], url, "g"|"l"], …] }
```
- `permit` is `0` or `[district, sides, …]`, for example `[31, "N"]`. Sides are `"B"` for both, or compass letters. Pittsburgh's entries are `[code, "B", spans, graceMinutes, neighborhood]`.
- `cleaning` is `0` or `[evenSideWeekday, oddSideWeekday, timesIndex, …]`.
- `meters` is `0` or `{N|S|E|W: [[dayMask, start, end, limitMin, cents, label?, src?], …]}`.
- `fullClosures` is `0` or `[[startMs, endMs], …]`.

### `zones.json`: sign-level curb stretches (optional; empty arrays are fine)
```js
{ pol:   [[priority, [[dayMask, start, end, months?], …], [[activity, userClass, maxStayMin, flag?]], schoolDays?], …],
  zones: [[coords, [policyIndex, …], segId, side, compass], …],
  hyd: [[lng, lat], …],  sp: [[desc, street, polygon], …],
  core: polygon, area: polygon, rowdsArea: polygon }
```
A zone's rule at a moment is the lowest-priority policy whose span is active.
`flag` ties a rule to a calendar that can switch it off. `asp` is NYC street
cleaning, which is suspended on ASP holidays. `meter` marks meter rules, which
are off on meter holidays.

### `details.json`: addresses and closures (loaded last)
```js
{ addr: [[leftFrom, leftTo, rightFrom, rightTo], …],   // by segment id
  clos: { segId: [[type, startMs, endMs, permitNo, purpose, detail], …] },
  fetched: "2026-12-14" }
```

## Adding a city
1. Write `build/<city>.py` that emits the four files. Use `common.py`.
2. Add an entry to `CITIES` in `js/cities.js`. It holds the name, bounds, payment app, holiday rules, rate text, the source lines shown on the card, and the questions used by alerts.
3. Add the id to the list in the `<head>` script of `index.html`, which starts downloads early.
