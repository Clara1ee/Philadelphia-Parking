"""Download the open data that the NYC and Pittsburgh builders read, into raw/<city>/.

    python3 build/fetch.py nyc      # Manhattan: centerline, DOT signs, ParkNYC block faces
    python3 build/fetch.py pgh      # Pittsburgh: WPRDC streets, meters, permit areas

Philadelphia has its own staged pipeline in build/phl/ (see build/README.md).
Every source is public; no keys are needed.
"""
import json, os, sys, urllib.parse, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))

# NYC Open Data (Socrata). id -> (file, query)
NYC = 'https://data.cityofnewyork.us/resource/'
NYC_SETS = {
    'centerline.geojson': ('inkn-q76z.geojson', {'$where': "boroughcode='1'"}),
    'signs.json':         ('nfid-uabd.json',    {'$where': "borough='Manhattan' AND record_type='Current'"}),
    'faces.geojson':      ('e7yp-wx55.geojson', {'$where': "borough='Manhattan'"}),
}

# Western Pennsylvania Regional Data Center (CKAN). dataset -> (file, resource format)
WPRDC = 'https://data.wprdc.org/api/3/action/package_show?id='
PGH_SETS = {
    'centerline.geojson':      ('pittsburgh-street-centerlines', 'GeoJSON'),
    'metered_streets.geojson': ('metered-streets-pittsburgh-parking-authority', 'GeoJSON'),
    'meter_areas.geojson':     ('pittsburgh-parking-authority-meter-areas', 'GeoJSON'),
    'terminals.geojson':       ('parking-meters-pittsburgh-parking-authority', 'GeoJSON'),
    'permits.geojson':         ('residential-permit-parking-program-areas', 'GeoJSON'),
    'payment_points.csv':      ('pittsburgh-parking-meters-and-payment-points', 'CSV'),
}


def get(url, out):
    print('GET', url, file=sys.stderr)
    with urllib.request.urlopen(url, timeout=300) as r, open(out, 'wb') as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)


def fetch_nyc(raw):
    for out, (res, q) in NYC_SETS.items():
        get(NYC + res + '?' + urllib.parse.urlencode({**q, '$limit': 500000}), os.path.join(raw, out))


def fetch_pgh(raw):
    for out, (pkg, fmt) in PGH_SETS.items():
        meta = json.load(urllib.request.urlopen(WPRDC + pkg, timeout=60))['result']
        # the first resource of the wanted format is the current one (later ones are archives)
        res = next(r for r in meta['resources'] if r['format'].lower() == fmt.lower())
        get(res['url'], os.path.join(raw, out))


if __name__ == '__main__':
    city = sys.argv[1] if len(sys.argv) > 1 else ''
    fn = {'nyc': fetch_nyc, 'pgh': fetch_pgh}.get(city)
    if not fn:
        sys.exit(__doc__)
    raw = os.path.join(ROOT, 'raw', city)
    os.makedirs(raw, exist_ok=True)
    fn(raw)
