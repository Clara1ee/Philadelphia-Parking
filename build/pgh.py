"""Pittsburgh: street centerlines, metered streets, meter-area rates, pay stations and
residential permit parking (RPP) areas, all from WPRDC (data.wprdc.org).

Pittsburgh publishes no sign-by-sign data, so a curb's answer comes from:
- metered street + its meter area's rate (areas updated Nov 2026);
- meter hours from the Parking Authority's published enforcement policy (see ENFORCEMENT below),
  including the late-night South Side and Lawrenceville districts;
- the side of the street, where a current payment point is filed under the block's odd or even side;
- the nearest pay station's time limit and rush-hour restriction (those records were last edited in 2018);
- the RPP area it sits in (hours and the limit for cars without a permit).
Everything else is left unknown in the app.
"""

import os, csv, json, re, sys, collections
from pyproj import Transformer
from common import METERS_PER_DEG_LNG, METERS_PER_DEG_LAT, dump, simplify, encode, seg_compass

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
RAW = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'raw', 'pgh')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'data', 'pgh')


def inpoly(x, y, ring):
    c, j = False, len(ring) - 1
    for i in range(len(ring)):
        xi, yi = ring[i][:2]
        xj, yj = ring[j][:2]
        if (yi > y) != (yj > y) and x < (xj - xi) * (y - yi) / (yj - yi) + xi:
            c = not c
        j = i
    return c


def rings(geom):
    if not geom:
        return []
    polys = [geom['coordinates']] if geom['type'] == 'Polygon' else geom['coordinates']
    return [p[0] for p in polys]


def inside(pt, geom):
    return any(inpoly(pt[0], pt[1], r) for r in rings(geom))


DAY = {'SUN': 0, 'MON': 1, 'TUE': 2, 'WED': 3, 'THU': 4, 'FRI': 5, 'SAT': 6, 'M': 1, 'F': 5}


def days_mask(txt):
    m = re.match(r'\s*(\w+)\s*-\s*(\w+)\s*$', (txt or '').upper())
    if not m:
        return 0
    a, b = DAY.get(m.group(1)[:3], DAY.get(m.group(1))), DAY.get(m.group(2)[:3], DAY.get(m.group(2)))
    if a is None or b is None:
        return 0
    mask, i = 0, a
    while True:
        mask |= 1 << i
        if i == b:
            break
        i = (i + 1) % 7
    return mask


def hm(t):
    m = re.match(r'\s*(\d{1,2})(?::(\d\d))?\s*(AM|PM)', t.upper())
    h = int(m.group(1)) % 12 + (12 if m.group(3) == 'PM' else 0)
    return h * 60 + int(m.group(2) or 0)


def time_range(txt):
    m = re.findall(r'\d{1,2}(?::\d\d)?\s*[AP]M', (txt or '').upper())
    if len(m) < 2:
        return None
    a, b = hm(m[0]), hm(m[1])
    return a, (b or 1440)


def norm(s):
    return re.sub(r'\s+', ' ', re.sub(r'[^A-Z0-9 ]', ' ', (s or '').upper())).strip()


# ---------- streets ----------
cl = json.load(open(f'{RAW}/centerline.geojson'))['features']
names, nidx, segs, byid = [], {}, [], {}
for f in cl:
    p, g = f['properties'], f['geometry']
    if not g:
        continue
    lines = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
    co = [tuple(pt[:2]) for pt in max(lines, key=len)]
    if len(co) < 2:
        continue
    nm = (p.get('streetname') or '').strip()
    if nm not in nidx:
        nidx[nm] = len(names)
        names.append(nm)
    # No parking on interstates and ramps. cfcc A1x also covers city arterials like Forbes Ave, so it isn't used alone.
    cf = (p.get('cfcc') or '').strip()
    cls = 1 if p.get('route_type') == 'I' or nm.startswith('I-') else 10 if cf.startswith('A6') or nm.endswith(' RAMP') else 0
    s = {
        'co': co,
        'n': nidx[nm],
        'name': norm(nm),
        'cls': cls,
        'addr': [int(p.get('lleft') or 0), int(p.get('hleft') or 0), int(p.get('lrgt') or 0), int(p.get('hrgt') or 0)],
        'meters': {},
        'perm': 0,
        'rush': None,
    }
    byid[p.get('streetcl_i')] = len(segs)
    segs.append(s)
print('segments', len(segs))

# ---------- meter areas (rates) ----------
areas = json.load(open(f'{RAW}/meter_areas.geojson'))['features']


def area_of(pt):
    for a in areas:
        if inside(pt, a['geometry']):
            return a['properties']
    return None


# ---------- meter hours: the Parking Authority's enforcement policy ----------
# Source: pittsburghparking.com > Enforcement and Metered Parking > Meter Policies, checked 2026-12-14.
# Bands are [day mask (bit 0 = Sunday), start minute, end minute]; a night that runs past midnight is
# split into its evening part and an early-morning part on the next day.
def days(*names):
    return sum(1 << DAY[n] for n in names)


ENFORCEMENT = {
    # On-street meters: 8:00am to 6:00pm, Monday through Saturday.
    'standard': [[days('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'), 480, 1080]],
    # South Side Parking Enhancement District (the South Side Flats meter zone): Mon-Wed 8am-6pm,
    # Thu-Sat 8am to 3am the next day, Sunday 6pm to 3am Monday.
    'south-side': [
        [days('MON', 'TUE', 'WED'), 480, 1080],
        [days('THU', 'FRI', 'SAT'), 480, 1440],
        [days('SUN'), 1080, 1440],
        [days('FRI', 'SAT', 'SUN', 'MON'), 0, 180],
    ],
    # Lawrenceville Mobility Enhancement District (Butler St, 3400-4600 blocks): 8am to midnight
    # Mon-Thu, 8am to 2am the next day Fri and Sat.
    'lawrenceville': [
        [days('MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'), 480, 1440],
        [days('SAT', 'SUN'), 0, 120],
    ],
}


def enforcement_district(seg, area):
    """Which ENFORCEMENT schedule a metered block follows."""
    if area and area.get('pghdb_sde_ParkingAuthorityAreas') == 'South Side':
        return 'south-side'
    numbers = [n for n in seg['addr'] if n]
    if seg['name'] == 'BUTLER ST' and numbers and 3400 <= min(numbers) and max(numbers) < 4600:
        return 'lawrenceville'
    return 'standard'


# ---------- pay stations (time limits and rush-hour rules, last edited 2018) ----------
terms = [f['properties'] for f in json.load(open(f'{RAW}/terminals.geojson'))['features']]
TGRID = collections.defaultdict(list)
for t in terms:
    if t.get('longitude'):
        TGRID[(int(t['longitude'] // 0.003), int(t['latitude'] // 0.003))].append(t)


def near_terminal(pt, street):
    best = None
    gx, gy = int(pt[0] // 0.003), int(pt[1] // 0.003)
    for i in (-1, 0, 1):
        for j in (-1, 0, 1):
            for t in TGRID[(gx + i, gy + j)]:
                if (t.get('lot') or '').strip():
                    continue
                d = ((t['longitude'] - pt[0]) * METERS_PER_DEG_LNG) ** 2 + ((t['latitude'] - pt[1]) * METERS_PER_DEG_LAT) ** 2
                same = street.split(' ')[0] in norm(t.get('location'))
                if d < 150**2 and same and (best is None or d < best[0]):
                    best = (d, t)
    return best[1] if best else None


def limit_min(txt):
    m = re.search(r'(\d+)\s*H', (txt or '').upper())
    return int(m.group(1)) * 60 if m else 0


def rush_spans(t):
    """Weekday no-parking spans from a pay station's restriction text, e.g. 'M-F, 7AM-9AM'."""
    spans = []
    for a1, b1 in re.findall(
        r'(\d{1,2}(?::\d\d)?\s*[AP]?M?)\s*-\s*(\d{1,2}(?::\d\d)?\s*[AP]M)', (t.get('restrictio') or '').upper()
    ):
        if not re.search(r'[AP]M', a1):
            a1 += b1[-2:]
        spans.append([0b0111110, hm(a1), hm(b1), 0])
    return spans


# ---------- which side of the street: current payment points ----------
# The Parking Authority's current payment-point list files its pay-by-plate meters under a block and
# a side, e.g. "2100 PENN AVE (Odd)". That says this side of that block is paid parking.
SUFFIX = {'ST', 'AVE', 'BLVD', 'WAY', 'RD', 'DR', 'DRIVE', 'PL', 'ALY', 'TER', 'SQ', 'CT', 'LN', 'PKWY', 'HWY', 'EXT', 'THE'}
NUMBERED = {
    'FIRST': '1ST',
    'SECOND': '2ND',
    'THIRD': '3RD',
    'FOURTH': '4TH',
    'FIFTH': '5TH',
    'SIXTH': '6TH',
    'SEVENTH': '7TH',
    'EIGHTH': '8TH',
    'NINTH': '9TH',
    'TENTH': '10TH',
    'ELEVENTH': '11TH',
}
DIRECTIONS = {'N', 'S', 'E', 'W'}


def street_key(name):
    """Street name without suffix words, with the direction last ('W GENERAL ROBINSON ST' == 'GENERAL ROBINSON ST W')."""
    words = [NUMBERED.get(w, w) for w in norm(name).split() if w not in SUFFIX]
    return tuple(sorted(w for w in words if w in DIRECTIONS)) + tuple(w for w in words if w not in DIRECTIONS)


SIDED = collections.defaultdict(lambda: collections.defaultdict(set))  # street key -> block -> {'odd', 'even'}
for row in csv.DictReader(open(f'{RAW}/payment_points.csv')):
    m = re.match(r'\s*(\d+)\s+(.+?)\s*\((odd|even)\)\s*$', row['location'], re.I)
    if m and row['status'] in ('Active', 'Created'):
        SIDED[street_key(m.group(2))][int(m.group(1)) // 100 * 100].add(m.group(3).lower())


def recorded_sides(seg):
    """{'L': 'odd'|'even', ...} for the sides of seg that a current payment point names."""
    blocks = SIDED.get(street_key(seg['name']))
    if not blocks:
        return {}
    lo_l, hi_l, lo_r, hi_r = seg['addr']
    out = {}
    for side, lo, hi in (('L', lo_l, hi_l), ('R', lo_r, hi_r)):
        if not (lo or hi):
            continue
        lo, hi = min(lo or hi, hi or lo), max(lo or hi, hi or lo)
        parity = 'odd' if lo % 2 else 'even'
        if any(parity in blocks[b] for b in range(lo // 100 * 100, hi + 1, 100) if b in blocks):
            out[side] = parity
    return out


def meter_rate(a, t):
    """(cents per hour, label) from the meter area, or else the nearest pay station."""
    rate = (a or {}).get('rates') or (t or {}).get('rate') or ''
    cents = round(float(re.search(r'\d+(?:\.\d+)?', rate).group()) * 100) if re.search(r'\d', rate) else 0
    return cents, f"{rate.strip()}/hr" if cents else 'Dynamic pricing' if 'ynamic' in rate else ''


def set_meters(s, sides, limit, cents, label, district, only_recorded=False):
    for side in ('L', 'R'):
        if only_recorded and side not in sides:
            continue
        # band: [day mask, start, end, limit minutes, cents, label, hours district, side record]
        s['meters'][seg_compass(s['co'], side)] = [
            [mask, start, end, limit, cents, label, district, sides.get(side, '')] for mask, start, end in ENFORCEMENT[district]
        ]
        stat['sides named by a payment point'] += side in sides


ms = json.load(open(f'{RAW}/metered_streets.geojson'))['features']
stat = collections.Counter()
for f in ms:
    si = byid.get(f['properties'].get('STREETCL_I'))
    if si is None:
        stat['metered street not in centerline'] += 1
        continue
    s = segs[si]
    mid = s['co'][len(s['co']) // 2]
    a = area_of(mid)
    t = near_terminal(mid, s['name'])
    cents, label = meter_rate(a, t)
    if t:
        limit = limit_min(t.get('maxhours'))
        s['rush'] = rush_spans(t) or None
        stat['limit from pay station'] += 1
    else:
        limit = limit_min(a.get('parkinglen')) if a and 'nlimited' not in (a.get('parkinglen') or '') else 0
    district = enforcement_district(s, a)
    stat[f'hours: {district}'] += 1
    set_meters(s, recorded_sides(s), limit, cents, label, district)

# Blocks missing from the metered-streets layer (last updated Jan 2024) that a current payment point
# names: meters on the named side only.
for s in segs:
    if s['meters'] or s['cls']:
        continue
    sides = recorded_sides(s)
    if not sides:
        continue
    mid = s['co'][len(s['co']) // 2]
    a = area_of(mid)
    cents, label = meter_rate(a, None)
    district = enforcement_district(s, a)
    set_meters(s, sides, 0, cents, label or 'See the meter for the rate', district, only_recorded=True)
    stat['blocks added from payment points'] += 1
print(dict(stat))

# ---------- residential permit parking ----------
WD = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
permits = json.load(open(f'{RAW}/permits.geojson'))['features']
pstat = collections.Counter()
for s in segs:
    mid = s['co'][len(s['co']) // 2]
    for a in permits:
        p = a['properties']
        if p.get('status') != 'Approved' or not inside(mid, a['geometry']):
            continue
        spans = {}
        for i, d in enumerate(WD):
            tr = time_range(p.get(d))
            if tr:
                spans.setdefault(tr, 0)
                spans[tr] |= 1 << i
        grace = limit_min(p.get('grace_period'))
        s['perm'] = [
            p.get('code'),
            'B',
            [[m, a0, b0, 0] for (a0, b0), m in spans.items()],
            grace,
            (p.get('neighborho') or '').strip().title(),
        ]
        pstat['in permit area'] += 1
        break
print(dict(pstat))


# ---------- garages (hand-checked against pittsburghparking.com, build/pgh_garages.json) ----------
def along(seg, number):
    """Point on seg at house number, by the centerline's address ranges."""
    lo, hi = min(n for n in seg['addr'] if n), max(seg['addr'])
    t = 0.5 if hi == lo else min(1, max(0, (number - lo) / (hi - lo)))
    co = seg['co']
    k = min(int(t * (len(co) - 1)), len(co) - 2)
    f = t * (len(co) - 1) - k
    return [round(co[k][0] + f * (co[k + 1][0] - co[k][0]), 6), round(co[k][1] + f * (co[k + 1][1] - co[k][1]), 6)]


ADDRESS_POINTS = json.load(open(f'{RAW}/garage_addresses.json'))
TO_LNG_LAT = Transformer.from_crs('EPSG:2272', 'EPSG:4326', always_xy=True)  # PA South (feet) -> lng/lat


def geocode(text):
    """'600 1ST AVE' -> [lng, lat]: the county address point(s) for it, or else a point on the
    centerline segment whose address range holds the number."""
    points = [TO_LNG_LAT.transform(*map(float, re.findall(r'[-\d.]+', wkt)[:2])) for wkt in ADDRESS_POINTS.get(text, [])]
    if points:
        return [round(sum(p[0] for p in points) / len(points), 6), round(sum(p[1] for p in points) / len(points), 6)]
    number, street = text.split(' ', 1)
    key, number = street_key(street), int(number)
    for s in segs:
        nums = [n for n in s['addr'] if n]
        if nums and street_key(s['name']) == key and min(nums) <= number <= max(nums):
            return along(s, number)
    sys.exit(f'garage address not found on the centerline: {text}')


def between(street, cross_a, cross_b):
    """Middle of `street` between its corners with two cross streets (closest segment ends)."""

    def ends(name):
        return [pt for s in segs if street_key(s['name']) == street_key(name) for pt in (s['co'][0], s['co'][-1])]

    def corner(cross):
        return min(
            ((a, b) for a in ends(street) for b in ends(cross)),
            key=lambda ab: ((ab[0][0] - ab[1][0]) * METERS_PER_DEG_LNG) ** 2 + ((ab[0][1] - ab[1][1]) * METERS_PER_DEG_LAT) ** 2,
        )[0]

    a, b = corner(cross_a), corner(cross_b)
    return [round((a[0] + b[0]) / 2, 6), round((a[1] + b[1]) / 2, 6)]


with open(os.path.join(os.path.dirname(__file__), 'pgh_garages.json')) as f:
    GARAGES = [
        [
            g['name'],
            g['address'],
            between(*g['near']) if 'near' in g else geocode(g['geocode']),
            g['hours'],
            g['rates'],
            g['url'],
            'g',
        ]
        for g in json.load(f)['places']
    ]
print('garages', len(GARAGES))

# ---------- lots (from pay stations) ----------
lots = {}
for t in terms:
    if not (t.get('lot') or '').strip():
        continue
    key = norm(t.get('location'))
    if key in lots:
        continue
    hours = ' / '.join(
        x
        for x in [
            f"{t.get('date1', '').strip()} {t.get('time1', '').strip(' ~')}".strip(),
            f"{t.get('date2', '').strip()} {t.get('time2', '').strip(' ~')}".strip(),
        ]
        if x
    )
    rate = (t.get('rate') or '').strip()
    rows = (
        [['Per hour', rate.replace(' Per Hour', ''), f"Max {t['maxhours'].strip()}" if (t.get('maxhours') or '').strip() else '']]
        if rate
        else []
    )
    lots[key] = [
        t['location'].title().replace(' Lot', ' lot'),
        t.get('node_1') or '',
        [t['longitude'], t['latitude']],
        hours,
        rows,
        'https://www.pittsburghparking.com/',
        'l',
    ]
print('lots', len(lots))

# ---------- zones: rush-hour no-parking on metered blocks ----------
POL, ZONES = [], []
for i, s in enumerate(segs):
    if not s['rush']:
        continue
    POL.append([3, s['rush'], [['no parking', 'rush hour', 0, None]]])
    for side in ('L', 'R'):
        ZONES.append([[list(p) for p in simplify(s['co'], 1.0)], [len(POL) - 1], i, side, seg_compass(s['co'], side)])

# ---------- write ----------
rule_rows = [[i, s['perm'], 0, 0, s['meters'] or 0, 0] for i, s in enumerate(segs) if s['perm'] or s['meters']]
dump({'names': names, 'g': [[s['n'], s['cls'], encode(simplify(s['co'], 1.0))] for s in segs]}, f'{OUT}/geo.json')
dump({'times': [], 'r': rule_rows, 'garages': GARAGES + list(lots.values())}, f'{OUT}/rules.json')
dump({'pol': POL, 'zones': ZONES, 'hyd': [], 'sp': [], 'core': [], 'area': [], 'rowdsArea': []}, f'{OUT}/zones.json')
dump({'addr': [s['addr'] for s in segs], 'clos': {}, 'fetched': '2026-12-14'}, f'{OUT}/details.json')
