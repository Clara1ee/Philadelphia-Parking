"""Manhattan: street centerlines + every current DOT parking sign + ParkNYC meter block faces.

Inputs (download with: python3 build/fetch.py nyc): raw/nyc/centerline.geojson, raw/nyc/signs.json,
raw/nyc/faces.geojson. Output: data/nyc/*.json in the shared format (build/README.md).

How a curb gets its rules: each sign is placed on its street segment and side from its
coordinates. NYC sign arrows say which way a rule runs from the pole, so the curb between two
poles carries the rules pointing forward from the first pole and backward from the next.
"""

import os, json, math, re, sys, collections
from pyproj import Transformer
from common import METERS_PER_DEG_LNG, METERS_PER_DEG_LAT, dump, simplify, encode, compass, seg_compass, SegIndex, length, subline, ALL

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
RAW = sys.argv[1] if len(sys.argv) > 1 else os.path.join(ROOT, 'raw', 'nyc')
OUT = sys.argv[2] if len(sys.argv) > 2 else os.path.join(ROOT, 'data', 'nyc')

# ---------- street names ----------
WORDS = {
    'STREET': 'ST',
    'AVENUE': 'AVE',
    'PLACE': 'PL',
    'BOULEVARD': 'BLVD',
    'DRIVE': 'DR',
    'ROAD': 'RD',
    'SQUARE': 'SQ',
    'LANE': 'LN',
    'TERRACE': 'TER',
    'PLAZA': 'PLZ',
    'PARKWAY': 'PKWY',
    'WEST': 'W',
    'EAST': 'E',
    'NORTH': 'N',
    'SOUTH': 'S',
    'SAINT': 'ST',
    'FREDERICK': 'FREDERICK',
    'HIGHWAY': 'HWY',
}


def norm(s):
    s = re.sub(r'[^A-Z0-9 ]', ' ', (s or '').upper())
    s = re.sub(r'\b(\d+)(ST|ND|RD|TH)\b', r'\1', s)
    return ' '.join(WORDS.get(w, w) for w in s.split())


# ---------- sign text -> rules ----------
SKIP = re.compile(
    r'PANEL|LOCATOR|INFORMATION|DELINEATOR|IDLING|REAL TIME|DAY - DAY|METERS ARE NOT|NOT AVAILABLE|'
    r'ANGLE PARKING|DEG PARKING|OPEN STREETS|ROUTE|DESTINATION|ARROW ONLY|^\s*$'
)
DAYN = {'SUN': 0, 'MON': 1, 'TUE': 2, 'WED': 3, 'THU': 4, 'FRI': 5, 'SAT': 6}
DAYRE = r'(SUNDAY|MONDAY|TUESDAY|WEDNESDAY|THURSDAY|FRIDAY|SATURDAY|SUN|MON|TUES?|WED|THURS?|FRI|SAT)'
TIME = r'(?:(\d{1,2})(?::(\d\d))?\s*(AM|PM)|MIDNIGHT|NOON)'
TOK = re.compile(
    rf'(?P<range>{DAYRE}\s*(?:-|THRU|TO)\s*{DAYRE})|(?P<day>{DAYRE})|(?P<except>EXCEPT\s+SUNDAY)|'
    rf'(?P<all>ALL DAYS|ANYTIME|7 DAYS)|(?P<school>SCHOOL DAYS)|(?P<t>{TIME}\s*-\s*{TIME})'
)


def dnum(s):
    return DAYN[s[:3]]


def tmin(h, m, ap, word):
    if word == 'MIDNIGHT':
        return 0
    if word == 'NOON':
        return 720
    h = int(h) % 12 + (12 if ap == 'PM' else 0)
    return h * 60 + int(m or 0)


def parse_spans(txt):
    """Sign text -> ([[daysMask, startMin, endMin, 0]], schoolDaysOnly).

    Days may come before or after their times ("MON-FRI 7AM-10AM", "7AM-7PM EXCEPT SUNDAY"),
    and one sign may hold several groups ("MON-FRI 6PM-MIDNIGHT SATURDAY 8AM-MIDNIGHT")."""
    spans, days, times, school, last = [], None, [], False, None
    for m in TOK.finditer(txt):
        if m.group('t'):
            a, b = re.split(r'\s*-\s*', m.group('t'), maxsplit=1)
            times.append((tm(a), tm(b)))
            last = 't'
            continue
        if m.group('range'):
            a, b = re.split(r'\s*(?:-|THRU|TO)\s*', m.group('range'))
            d, i = 0, dnum(a)
            while True:
                d |= 1 << i
                if i == dnum(b):
                    break
                i = (i + 1) % 7
        elif m.group('day'):
            d = 1 << dnum(m.group('day'))
        elif m.group('except'):
            d = ALL & ~1
        elif m.group('all'):
            d = ALL
        else:
            d, school = 0b0111110, True
        if times and days is None:  # days written after their times
            flush(spans, times, d)
            days, last = None, 'd'
            continue
        if times:  # a new group starts
            flush(spans, times, days)
            days = d
        else:
            days = (days | d) if (last == 'd' and days is not None) else d
        last = 'd'
    if times:
        flush(spans, times, days)
    if not spans:
        spans = [[days if days is not None else ALL, 0, 1440, 0]]
    return spans, school


def tm(s):
    s = s.strip()
    if s.startswith('MIDNIGHT'):
        return 0
    if s.startswith('NOON'):
        return 720
    m = re.match(r'(\d{1,2})(?::(\d\d))?\s*(AM|PM)', s)
    return tmin(m.group(1), m.group(2), m.group(3), None)


def flush(spans, times, days):
    d = ALL if days is None else days
    for start, end in times:
        end = end or 1440
        if end > start:
            spans.append([d, start, end, 0])
        else:  # overnight: split at midnight
            spans.append([d, start, 1440, 0])
            spans.append([((d << 1) | (d >> 6)) & ALL, 0, end, 0])
    times.clear()


def classify(txt):
    """Sign text -> (priority, rule [activity, userClass, maxStayMin, suspendFlag]) or None."""
    if SKIP.search(txt):
        return None
    hmp = re.search(r'\b(\d+)\s*HMP\b', txt)
    hp = re.search(r'\b(\d+)\s*(?:HOUR|HR) PARKING', txt)
    if 'NO STOPPING' in txt:
        return 1, ['no stopping', None, 0, None]
    if 'BUS STOP' in txt or 'BUS (SYMBOL)' in txt:
        return 2, ['no standing', 'bus zone', 0, None]
    if 'TAXI' in txt and 'STAND' in txt:
        return 2, ['no standing', 'taxi', 0, None]
    if 'NO STANDING' in txt:
        uc = 'hotel loading' if 'HOTEL' in txt else 'truck loading' if 'TRUCK' in txt else None
        return 2, ['no standing', uc, 0, None]
    if 'NO PARKING' in txt and 'BROOM' in txt:
        return 3, ['no parking', 'street cleaning', 0, 'asp']
    if 'NO PARKING' in txt:
        return 3, ['no parking', None, 0, None]
    if hmp and 'COMMERCIAL' in txt:
        return 4, ['parking', 'commercial', int(hmp.group(1)) * 60, 'meter']
    if 'TRUCK LOADING' in txt or 'COMMERCIAL VEHICLES ONLY' in txt:
        return 4, ['parking', 'truck loading', 0, None]
    if re.search(r'AVO|AUTHORIZED VEHICLES|LICENSE PLATES ONLY|NYP |CONSUL|DIPLOMAT|AMBULETTE|DOCTOR', txt):
        return 4, ['parking', 'authorized vehicles only', 0, None]
    if 'CARSHARE' in txt:
        return 4, ['parking', 'special user', 0, None]
    if 'ELECTRIC' in txt or ' EV ' in txt:
        return 4, ['parking', 'ev parking', 0, None]
    if 'HANDICAP' in txt or 'DISABILIT' in txt:
        return 4, ['parking', 'accessible parking', 0, None]
    if hmp:
        return 5, ['parking', 'metered', int(hmp.group(1)) * 60, 'meter']
    if hp:
        return 5, ['parking', None, int(hp.group(1)) * 60, None]
    return None


def arrows(txt):
    """'f' forward, 'b' backward, 'both' for <->, None when the sign has no arrow."""
    if '<->' in txt or '<-->' in txt or '<----->' in txt:
        return 'both'
    if '-->' in txt or '->' in txt:
        return 'one'
    return 'both'


# ---------- load ----------
cl = json.load(open(f'{RAW}/centerline.geojson'))['features']
NOPARK_RW = {'2': 1, '3': 9, '4': 9, '9': 10, '7': 9, '5': 9}  # highway, bridge, tunnel, ramp, ...
names, nidx, segs = [], {}, []
for f in cl:
    p, g = f['properties'], f['geometry']
    if not g or p.get('rw_type') in ('6', '8', '10', '11', '12', '13', '14'):  # paths, ferries, etc.
        continue
    lines = g['coordinates'] if g['type'] == 'MultiLineString' else [g['coordinates']]
    co = [tuple(pt[:2]) for pt in max(lines, key=len)]
    if len(co) < 2:
        continue
    nm = p.get('full_street_name') or p.get('stname_label') or ''
    if nm not in nidx:
        nidx[nm] = len(names)
        names.append(nm)
    num = lambda k: int(re.sub(r'\D', '', p.get(k) or '') or 0)
    segs.append(
        {
            'co': co,
            'n': nidx[nm],
            'norm': norm(nm),
            'cls': NOPARK_RW.get(p.get('rw_type'), 0),
            'addr': [num('l_low_hn'), num('l_high_hn'), num('r_low_hn'), num('r_high_hn')],
        }
    )
print('segments', len(segs))
street_index = SegIndex([s['co'] for s in segs])

tr = Transformer.from_crs('EPSG:2263', 'EPSG:4326', always_xy=True)
signs = json.load(open(f'{RAW}/signs.json'))
placed = collections.defaultdict(list)  # (seg, side) -> [(t, arrowMode, arrowDir, ruleIdx...)]
stats = collections.Counter()
POL, polkey = [], {}
for sg in signs:
    txt = (sg.get('sign_description') or '').upper()
    c = classify(txt)
    if not c:
        stats['not a parking rule'] += 1
        continue
    if not sg.get('sign_x_coord'):
        stats['no coordinates'] += 1
        continue
    lng, lat = tr.transform(float(sg['sign_x_coord']), float(sg['sign_y_coord']))
    want = norm(sg.get('on_street'))
    hit = street_index.nearest(lng, lat, 30, ok=lambda si: segs[si]['norm'] == want) or street_index.nearest(lng, lat, 12)
    if not hit:
        stats['no street nearby'] += 1
        continue
    d, si, side, t = hit
    s = segs[si]
    # trust the sign's recorded side of street when geometry is ambiguous
    sos = sg.get('side_of_street')
    if sos and seg_compass(s['co'], side) != sos and seg_compass(s['co'], 'R' if side == 'L' else 'L') == sos:
        side = 'R' if side == 'L' else 'L'
    spans, school = parse_spans(txt)
    pri, rule = c
    key = json.dumps([pri, spans, rule])
    if key not in polkey:
        polkey[key] = len(POL)
        POL.append([pri, spans, [rule]] + ([1] if school else []))
    mode = arrows(txt)
    fwd = True
    if mode == 'one':
        ad = {'North': (0, 1), 'South': (0, -1), 'East': (1, 0), 'West': (-1, 0)}.get(sg.get('arrow_direction'))
        a, b = s['co'][0], s['co'][-1]
        if ad:
            fwd = ad[0] * (b[0] - a[0]) * METERS_PER_DEG_LNG + ad[1] * (b[1] - a[1]) * METERS_PER_DEG_LAT >= 0
        else:
            mode = 'both'
    placed[(si, side)].append((t, mode, fwd, polkey[key]))
    stats['placed'] += 1
print(dict(stats))

# ---------- curb stretches ----------
ZONES = []
for (si, side), lst in placed.items():
    s = segs[si]
    L = length(s['co'])
    lst.sort()
    poles = []  # merge signs on one pole (within 1.5 m)
    for t, mode, fwd, pi in lst:
        if poles and t - poles[-1][0] < 1.5:
            poles[-1][1].append((mode, fwd, pi))
        else:
            poles.append([t, [(mode, fwd, pi)]])
    bounds = [0.0] + [p[0] for p in poles] + [L]
    cmp = seg_compass(s['co'], side)
    for k in range(len(bounds) - 1):
        t0, t1 = bounds[k], bounds[k + 1]
        if t1 - t0 < 1:
            continue
        pols = set()
        if k > 0:  # pole behind this stretch: rules pointing forward
            pols |= {pi for mode, fwd, pi in poles[k - 1][1] if mode == 'both' or fwd}
        if k < len(poles):  # pole ahead: rules pointing backward
            pols |= {pi for mode, fwd, pi in poles[k][1] if mode == 'both' or not fwd}
        co = subline(s['co'], t0, t1, 5.0, side)
        if len(co) >= 2:
            ZONES.append([[list(p) for p in simplify(co, 0.5)], sorted(pols), si, side, cmp])
print('curb stretches', len(ZONES), 'policies', len(POL))

# ---------- meters (ParkNYC block faces, passenger rates) ----------
faces = json.load(open(f'{RAW}/faces.geojson'))['features']
DAYW = {'Monday': 1, 'Tuesday': 2, 'Wednesday': 3, 'Thursday': 4, 'Friday': 5, 'Saturday': 6, 'Sunday': 0}


def band_spans(txt):
    out = []
    for part in txt.split(','):
        m = re.match(r'\s*(\w+)(?:-(\w+))?\s+(\d{1,2})(?::(\d\d))?\s*(AM|PM)-(\d{1,2})(?::(\d\d))?\s*(AM|PM)', part)
        if not m:
            continue
        a, b = DAYW[m.group(1)], DAYW[m.group(2) or m.group(1)]
        mask, i = 0, a
        while True:
            mask |= 1 << i
            if i == b:
                break
            i = (i + 1) % 7
        st, en = tmin(m.group(3), m.group(4), m.group(5), None), tmin(m.group(6), m.group(7), m.group(8), None)
        out.append([mask, st, en or 1440])
    return out


meters = collections.defaultdict(dict)
fstat = collections.Counter()
for f in faces:
    p = f['properties']
    if p.get('vehicle_ty', '').startswith('Commercial Only') or p.get('all_vehicl') in (None, 'N/A'):
        fstat['commercial only'] += 1
        continue
    g = f['geometry']['coordinates']
    line = max(g, key=len) if f['geometry']['type'] == 'MultiLineString' else g
    mid = line[len(line) // 2]
    want = norm(p.get('on_street'))
    hit = street_index.nearest(mid[0], mid[1], 25, ok=lambda si: segs[si]['norm'] == want)
    if not hit:
        fstat['unmatched'] += 1
        continue
    _, si, side, _ = hit
    cmp = seg_compass(segs[si]['co'], side)
    lim = int(re.sub(r'\D', '', p['all_vehicl']) or 0) * 60
    rate = p.get('all_vehi_2') or ''
    first = re.search(r'\$(\d+\.\d\d)', rate)
    cents = round(float(first.group(1)) * 100) if first else 0
    label = rate.replace(' Hour', ' hr').replace("Add'l hrs", 'more').replace(" Add'l", ' each extra')
    for mask, st, en in band_spans(p.get('all_vehi_1') or ''):
        meters[si].setdefault(cmp, []).append([mask, st, en, lim, cents, label])
    fstat['matched'] += 1
print('meter faces', dict(fstat))

# ---------- write ----------
rule_rows = [[i, 0, 0, 0, meters[i], 0] for i in sorted(meters)]
dump({'names': names, 'g': [[s['n'], s['cls'], encode(simplify(s['co'], 1.0))] for s in segs]}, f'{OUT}/geo.json')
dump({'times': [], 'r': rule_rows, 'garages': []}, f'{OUT}/rules.json')
dump({'pol': POL, 'zones': ZONES, 'hyd': [], 'sp': [], 'core': [], 'area': [], 'rowdsArea': []}, f'{OUT}/zones.json')
dump({'addr': [s['addr'] for s in segs], 'clos': {}, 'fetched': '2026-12-14'}, f'{OUT}/details.json')
