"""Pittsburgh: street centerlines, metered streets, meter-area rates, pay stations and
residential permit parking (RPP) areas, all from WPRDC (data.wprdc.org).

Pittsburgh publishes no sign-by-sign data, so a curb's answer comes from:
- metered street + its meter area's rate (areas updated Nov 2026) + the nearest pay station's
  hours, time limit and rush-hour restriction (pay-station records were last edited in 2018);
- the RPP area it sits in (hours and the limit for cars without a permit).
Everything else is left unknown in the app.
"""

import os, json, re, sys, collections
from common import K, M, dump, simplify, encode, seg_compass, SegIndex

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
IX = SegIndex([s['co'] for s in segs])

# ---------- meter areas (rates) ----------
areas = json.load(open(f'{RAW}/meter_areas.geojson'))['features']


def area_of(pt):
    for a in areas:
        if inside(pt, a['geometry']):
            return a['properties']
    return None


# ---------- pay stations (hours, limits, rush-hour rules) ----------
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
                d = ((t['longitude'] - pt[0]) * K) ** 2 + ((t['latitude'] - pt[1]) * M) ** 2
                same = street.split(' ')[0] in norm(t.get('location'))
                if d < 150**2 and same and (best is None or d < best[0]):
                    best = (d, t)
    return best[1] if best else None


def limit_min(txt):
    m = re.search(r'(\d+)\s*H', (txt or '').upper())
    return int(m.group(1)) * 60 if m else 0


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
    rate = (a or {}).get('rates') or (t or {}).get('rate') or ''
    cents = round(float(re.search(r'\d+(?:\.\d+)?', rate).group()) * 100) if re.search(r'\d', rate) else 0
    label = f"{rate.strip()}/hr" if cents else 'Dynamic pricing' if 'ynamic' in rate else ''
    src = (a or {}).get('pghdb_sde_ParkingAuthorityAreas') or ''
    bands = []
    if t and days_mask(t.get('date1')) and time_range(t.get('time1')):
        lim = limit_min(t.get('maxhours'))
        for dk, tk in (('date1', 'time1'), ('date2', 'time2')):
            mask, tr = days_mask(t.get(dk)), time_range(t.get(tk))
            if mask and tr:
                bands.append([mask, tr[0], tr[1], lim, cents, label, 'station'])
        stat['hours from pay station'] += 1
        rx = (t.get('restrictio') or '').upper()
        if rx.strip():
            spans = []
            for a1, b1 in re.findall(r'(\d{1,2}(?::\d\d)?\s*[AP]?M?)\s*-\s*(\d{1,2}(?::\d\d)?\s*[AP]M)', rx):
                if not re.search(r'[AP]M', a1):
                    a1 += b1[-2:]
                spans.append([0b0111110, hm(a1), hm(b1), 0])
            if spans:
                s['rush'] = spans
    elif a:
        tr = time_range(a.get('hours'))
        mask = days_mask(a.get('days'))
        lim = limit_min(a.get('parkinglen')) if 'nlimited' not in (a.get('parkinglen') or '') else 0
        if tr and mask:
            bands.append([mask, tr[0], tr[1], lim, cents, label, 'area'])
        stat['hours from meter area'] += 1
    else:
        stat['no hours found'] += 1
    if bands:
        for side in ('L', 'R'):
            s['meters'][seg_compass(s['co'], side)] = bands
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
R = [[i, s['perm'], 0, 0, s['meters'] or 0, 0] for i, s in enumerate(segs) if s['perm'] or s['meters']]
dump({'names': names, 'g': [[s['n'], s['cls'], encode(simplify(s['co'], 1.0))] for s in segs]}, f'{OUT}/geo.json')
dump({'times': [], 'r': R, 'garages': list(lots.values())}, f'{OUT}/rules.json')
dump({'pol': POL, 'zones': ZONES, 'hyd': [], 'sp': [], 'core': [], 'area': [], 'rowdsArea': []}, f'{OUT}/zones.json')
dump({'addr': [s['addr'] for s in segs], 'clos': {}, 'fetched': '2026-12-14'}, f'{OUT}/details.json')
