"""Philadelphia: street centerlines plus every public curb rule the city publishes.

Inputs (download with: python3 build/fetch.py phl), all in raw/phl/:
  centerline.json   Streets Dept. street centerlines (ArcGIS)
  broom.json        SweepPHL street-cleaning routes, by segment
  snow.json         snow emergency routes, by segment
  permit.json       PPA residential permit blocks (Carto)
  meters.json       meter and kiosk inventory, 2015: hours and limits per block side (Carto)
  closl.json        StreetSmartPHL street-closure permits, by segment
  spruce.json, pine.json   Spruce and Pine St curb zones (no hours)
  zenodo/rowds.json SMART-project sign-level curb data, Broad-6th x Spring Garden-South
Hand-checked: build/phl_garages.json (PPA garage and lot pages, with rates).
Closure permits count if not expired when closl.json was downloaded (its file time).
Output: data/phl/*.json in the shared format (build/README.md).
"""

import collections, json, os, re, sys
from common import K, M, dump, simplify, encode, seg_compass, SegIndex

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
RAW = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'raw', 'phl')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'data', 'phl')
FETCHED = '2026-12-14'

SKIP_CLASSES = {14, 15, 18}  # centerline classes that aren't public streets
CLEAN_DAYS = {'MON': 1, 'TUE': 2, 'WED': 3, 'THU': 4}
WEEK = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT']
STREET_TYPES = {'ST', 'AVE', 'RD', 'DR', 'PL', 'LN', 'TER', 'TERR', 'BLVD', 'WAY', 'PKWY', 'CT', 'SQ', 'STREET', 'AVENUE'}

# PPA rate areas and the SMART-project data area, traced from the PPA rate map and the project report.
CENTER_CITY_AREA = [[-75.1825, 39.9625], [-75.1372, 39.9602], [-75.1443, 39.9401], [-75.1857, 39.9453]]
ROWDS_AREA = [[-75.1632, 39.9612], [-75.1505, 39.9612], [-75.1505, 39.9417], [-75.1632, 39.9417]]


def load(name):
    with open(os.path.join(RAW, name)) as f:
        return json.load(f)


def norm(s):
    return re.sub(r'\s+', ' ', (s or '').strip().upper())


def street_key(name, keep_direction=True):
    """'S 20TH ST' -> 'S 20' (or '20'): drops street types, ordinals and leading zeros so sources line up."""
    words = [w for w in norm(name).split() if w not in STREET_TYPES]
    if not keep_direction:
        words = [w for w in words if w not in ('N', 'S', 'E', 'W')]
    return ' '.join(re.sub(r'^0*(\d+)(ST|ND|RD|TH)?$', r'\1', w) for w in words)


def hundred(n):
    return 0 if n < 100 else n // 100 * 100


class Table:
    """A list of unique strings referenced by index (street names, cleaning times)."""

    def __init__(self):
        self.items, self.index = [], {}

    def __call__(self, s):
        if s not in self.index:
            self.index[s] = len(self.items)
            self.items.append(s)
        return self.index[s]


# ---------------------------------------------------------------- streets
def read_streets():
    """Every public street segment with its points (deduplicated at 1e-5 degrees)."""
    out = []
    for f in load('centerline.json')['features']:
        p = f['properties']
        if p['class'] in SKIP_CLASSES:
            continue
        pts = []
        for x, y in f['geometry']['coordinates']:
            q = (round(x * 1e5), round(y * 1e5))
            if not pts or q != pts[-1]:
                pts.append(q)
        out.append(
            {
                'p': p,
                'raw': f['geometry']['coordinates'],
                'co': [(x / 1e5, y / 1e5) for x, y in pts],
                'name': norm(p['stname']),
                'hundred': p['l_hundred'] or p['r_hundred'] or 0,
                'addr': [p['l_f_add'] or 0, p['l_t_add'] or 0, p['r_f_add'] or 0, p['r_t_add'] or 0],
            }
        )
    return out


def permit_blocks(streets):
    """(street, hundred) -> [(district, side letter)]: by the block's listed street and number,
    and again by snapping its point to the nearest same-named street within 80 m."""
    by_block, by_snap = collections.defaultdict(list), collections.defaultdict(list)
    index = SegIndex([s['raw'] for s in streets], cell=0.002)
    for r in load('permit.json')['rows']:
        try:
            block = hundred(int(r['block']))
        except (TypeError, ValueError):
            continue
        entry = (r['district_number'], ((r['side'] or '').replace('/', '').strip() or 'BS')[0])
        by_block[(norm(r['street']), block)].append(entry)
        want = street_key(r['street'], keep_direction=False)
        hit = index.nearest(r['longitude'], r['latitude'], 80, ok=lambda i: street_key(streets[i]['name'], False) == want)
        if hit:
            s = streets[hit[1]]
            by_snap[(s['name'], s['hundred'])].append(entry)
    return lambda key: by_snap.get(key, []) + by_block.get(key, [])


def meter_bands(streets):
    """(segment index, compass side) -> sorted [[dayMask, start, end, limitMin, cents]]."""

    def minutes(t):
        m = re.match(r'(\d\d)(\d\d)([AP])', t or '')
        if not m:
            return None
        return 1440 if t == '1159P' else (int(m[1]) % 12 + (12 if m[3] == 'P' else 0)) * 60 + int(m[2])

    def day_mask(a, b):
        if a not in WEEK or b not in WEEK:
            return 0
        i, j, mask = WEEK.index(a), WEEK.index(b), 0
        while True:
            mask |= 1 << i
            if i == j:
                return mask
            i = (i + 1) % 7

    by_key = collections.defaultdict(list)
    for i, s in enumerate(streets):
        a = s['addr']
        block = min([n for n in (a[0], a[2]) if n] or [0]) // 100 * 100
        by_key[(street_key(s['name']), block)].append(i)
        by_key[('~' + street_key(s['name'], False), block)].append(i)

    bands, unmatched = collections.defaultdict(set), 0
    for r in load('meters.json')['rows']:
        try:
            block = int(r['block_limits']) // 100 * 100
        except (TypeError, ValueError):
            continue
        side, start, end = (r['side'] or '').strip()[:1], minutes(r['from_time']), minutes(r['to_time'])
        mask = day_mask(r['from_day'], r['to_day'])
        if start is None or end is None or not mask or not side or side not in 'NSEW':
            continue
        target = by_key.get((street_key(r['street']), block)) or by_key.get(('~' + street_key(r['street'], False), block))
        if not target:
            unmatched += 1
            continue
        limit = (r['limit_hr'] or 0) * 60 + (r['limit_min'] or 0)
        cents = int(round(float((r['rate'] or '$0').replace('$', '')) * 100))
        for i in target:
            bands[(i, side)].add((mask, start, end, limit, cents))
    print(f'meter rows not matched to a block: {unmatched}')
    return {k: sorted(v) for k, v in bands.items()}


def closures(streets):
    """segment index -> [[type, startMs, endMs, permitNo, purpose, permitType]] for permits not yet expired
    when the file was downloaded."""
    as_of = os.path.getmtime(os.path.join(RAW, 'closl.json')) * 1000
    kind = {'Full Street Closure': 'F', 'Partial Street Closure': 'P', 'Sidewalk Closure': 'W'}
    by_seg = collections.defaultdict(list)
    for f in load('closl.json')['features']:
        p = f['properties']
        if p['ExpirationDate'] and p['ExpirationDate'] >= as_of:
            by_seg[p['SEG_ID']].append(
                [
                    kind.get(p['OccupancyType'], 'P'),
                    p['EffectiveDate'],
                    p['ExpirationDate'],
                    p['PermitNumber'],
                    (p['Purpose'] or '').strip()[:90],
                    (p['PermitType'] or '').strip(),
                ]
            )
    return {i: by_seg[s['p']['seg_id']] for i, s in enumerate(streets) if s['p']['seg_id'] in by_seg}


# ---------------------------------------------------------------- sign-level curbs
def rowds_curbs():
    """SMART-project curb policies and zones, plus fire hydrants."""
    Z = load('zenodo/rowds.json')['data']
    days = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat']

    def hm(s):
        h, m = map(int, s.split(':'))
        return h * 60 + m + (1 if (h, m) == (23, 59) else 0)

    def users(r):
        u = r.get('user_classes') or []
        return ''.join(u) if u and all(len(x or '') == 1 for x in u) else ','.join(x for x in u if x)

    pol, pidx = [], {}
    for p in Z['curb_policies']:
        spans = [
            [
                sum(1 << days.index(d) for d in (t['days_of_week'] or days)),
                hm(t['time_of_day_start'] or '00:00'),
                hm(t['time_of_day_end'] or '23:59'),
                t.get('months'),
            ]
            for t in p['time_spans']
        ]
        pidx[p['curb_policy_id']] = len(pol)
        pol.append([p['priority'], spans, [[r['activity'], users(r), r.get('max_stay')] for r in p['rules']]])
    zones = [
        [
            [[round(x, 6), round(y, 6)] for x, y in z['geometry']['coordinates']],
            [pidx[i] for i in z['curb_policy_ids'] if i in pidx],
        ]
        for z in Z['curb_zones']
    ]
    hydrants = [
        [round(o['geometry']['coordinates'][0], 6), round(o['geometry']['coordinates'][1], 6)]
        for o in Z['objects']
        if o['object_type'] == 'fire_hydrant'
    ]
    return pol, zones, hydrants


def spruce_pine():
    """[description, street, rings] for the Spruce and Pine curb-zone polygons."""
    out = []
    for fn, street in (('pine.json', 'Pine St'), ('spruce.json', 'Spruce St')):
        for f in load(fn)['features']:
            g = f['geometry']
            rings = g['coordinates'] if g['type'] == 'Polygon' else [r for poly in g['coordinates'] for r in poly]
            out.append([f['properties']['Description'], street, [[[round(x, 6), round(y, 6)] for x, y in r] for r in rings]])
    return out


def core_rate_area(streets):
    """PPA's $4 core, Arch to Locust and 4th to 20th, from the four corner intersections."""

    def ends(name):
        return [tuple(round(v, 5) for v in pt) for s in streets if s['name'] == name for pt in (s['raw'][0], s['raw'][-1])]

    def meet(a, b):
        pts = set(ends(a))
        return next(list(p) for p in ends(b) if p in pts)

    return [
        meet('ARCH ST', 'N 4TH ST'),
        meet('ARCH ST', 'N 20TH ST'),
        meet('LOCUST ST', 'S 20TH ST'),
        meet('LOCUST ST', 'S 4TH ST'),
    ]


# ---------------------------------------------------------------- garages
def garages():
    """PPA garages and lots, hand-checked against philapark.org (build/phl_garages.json)."""
    with open(os.path.join(os.path.dirname(__file__), 'phl_garages.json')) as f:
        places = json.load(f)['places']
    return [[g['name'], g['address'], g['at'], g['hours'], g['rates'], g['url'], g['type']] for g in places]


# ---------------------------------------------------------------- assemble
def main():
    streets = read_streets()
    names, times = Table(), Table()
    permits = permit_blocks(streets)
    broom = {f['properties']['SEG_ID']: f['properties'] for f in load('broom.json')['features']}
    snow = {f['properties']['seg_id'] for f in load('snow.json')['features']}
    meters, closed = meter_bands(streets), closures(streets)

    geo, rules = [], []
    for i, s in enumerate(streets):
        p = s['p']
        pm = permits((s['name'], s['hundred']))
        permit = [pm[0][0], ''.join(sorted({side for _, side in pm}))] if pm else 0
        b = broom.get(p['seg_id'])
        clean = (
            [
                CLEAN_DAYS.get(b['EVEN_SIDE_DAY'] or '', 0),
                CLEAN_DAYS.get(b['ODD_SIDE_DAY'] or '', 0),
                times(b['Time'] or ''),
                times(b['Name'] or ''),
            ]
            if b
            else 0
        )
        geo.append([names(s['name']), p['class'], encode(simplify(s['co'], 1.0))])
        m = {side: meters[(i, side)] for side in 'NSEW' if (i, side) in meters} or 0
        full = [[c[1], c[2]] for c in closed.get(i, []) if c[0] == 'F'] or 0
        on_snow = 1 if p['seg_id'] in snow else 0
        if permit or clean or on_snow or m or full:
            rules.append([i, permit, clean, on_snow, m, full])

    # snap each curb zone (by its midpoint) and Spruce/Pine polygon (by its centroid) to a street side
    index = SegIndex([s['co'] for s in streets], cell=0.004)

    def snap(lng, lat):
        hit = index.nearest(lng, lat, 30)
        if not hit:
            return [-1, 'L', 'N']
        _, si, side, _ = hit
        return [si, side, seg_compass(streets[si]['co'], side)]

    pol, zones, hydrants = rowds_curbs()
    zones = [z + snap(*z[0][len(z[0]) // 2]) for z in zones]
    sp = []
    for z in spruce_pine():
        ring = z[2][0]
        sp.append(z + snap(sum(p[0] for p in ring) / len(ring), sum(p[1] for p in ring) / len(ring)))

    dump({'names': names.items, 'g': geo}, f'{OUT}/geo.json')
    dump({'times': times.items, 'r': rules, 'garages': garages()}, f'{OUT}/rules.json')
    dump(
        {
            'pol': pol,
            'zones': zones,
            'hyd': hydrants,
            'sp': sp,
            'core': core_rate_area(streets),
            'area': CENTER_CITY_AREA,
            'rowdsArea': ROWDS_AREA,
        },
        f'{OUT}/zones.json',
    )
    dump({'addr': [s['addr'] for s in streets], 'clos': closed, 'fetched': FETCHED}, f'{OUT}/details.json')


if __name__ == '__main__':
    main()
