"""Download the open data that the NYC and Pittsburgh builders read, into raw/<city>/.

    python3 build/fetch.py phl      # Philadelphia: city ArcGIS layers, PPA Carto tables, SMART curb data
    python3 build/fetch.py nyc      # Manhattan: centerline, DOT signs, ParkNYC block faces
    python3 build/fetch.py pgh      # Pittsburgh: WPRDC streets, meters, permit areas

Every source is public; no keys are needed.
"""

import json, os, sys, urllib.parse, urllib.request

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))

# Philadelphia: city ArcGIS layers (paged GeoJSON), PPA tables on Carto, SMART-project data on Zenodo.
PHL_ARCGIS = 'https://services.arcgis.com/fLeGjb7u4uXqeF9q/arcgis/rest/services/'
PHL_LAYERS = {
    'centerline.json': (
        'Street_Centerline/FeatureServer/0',
        'seg_id,stname,l_hundred,r_hundred,l_f_add,l_t_add,r_f_add,r_t_add,class,oneway',
    ),
    'broom.json': ('Broom_Routes_SweepPHL/FeatureServer/0', 'SEG_ID,STNAME,Name,Day,Time,EVEN_SIDE_DAY,ODD_SIDE_DAY,L_HUNDRED'),
    'snow.json': ('SNOW_EMERGENCY_ROUTES/FeatureServer/0', 'seg_id,stname'),
    'closl.json': (
        'StreetSmartPHL/FeatureServer/1',
        'PermitType,OccupancyType,PermitNumber,EffectiveDate,ExpirationDate,Purpose,Status,SEG_ID,TYPE,PermitURL',
    ),
    'spruce.json': ('Loading_Parking_Zone_Spruce/FeatureServer/3', '*'),
    'pine.json': ('Loading_Parking_Zone_Pine/FeatureServer/7', '*'),
}
PHL_CARTO = {
    'permit.json': 'SELECT street, block, side, district_number, latitude, longitude FROM residential_parking_permit_blocks',
    'meters.json': 'SELECT meter_number, block_limits, street, side, rate, from_day, to_day, from_time, to_time, limit_hr, limit_min, timer, status FROM parking_meter_and_kiosk_inventory',
}
PHL_ZENODO = 'https://zenodo.org/api/records/20186590/files/ROWDS_data_prototype.json/content'

# NYC Open Data (Socrata). id -> (file, query)
NYC = 'https://data.cityofnewyork.us/resource/'
NYC_SETS = {
    'centerline.geojson': ('inkn-q76z.geojson', {'$where': "boroughcode='1'"}),
    'signs.json': ('nfid-uabd.json', {'$where': "borough='Manhattan' AND record_type='Current'"}),
    'faces.geojson': ('e7yp-wx55.geojson', {'$where': "borough='Manhattan'"}),
}

# Western Pennsylvania Regional Data Center (CKAN). dataset -> (file, resource format)
WPRDC = 'https://data.wprdc.org/api/3/action/package_show?id='
WPRDC_SEARCH = 'https://data.wprdc.org/api/3/action/datastore_search?'
PGH_ADDRESS_POINTS = 'ddc46dc5-65bf-42d2-b67d-dd45954b25da'  # Allegheny County address points (PA South feet)
PGH_SETS = {
    'centerline.geojson': ('pittsburgh-street-centerlines', 'GeoJSON'),
    'metered_streets.geojson': ('metered-streets-pittsburgh-parking-authority', 'GeoJSON'),
    'meter_areas.geojson': ('pittsburgh-parking-authority-meter-areas', 'GeoJSON'),
    'terminals.geojson': ('parking-meters-pittsburgh-parking-authority', 'GeoJSON'),
    'permits.geojson': ('residential-permit-parking-program-areas', 'GeoJSON'),
    'payment_points.csv': ('pittsburgh-parking-meters-and-payment-points', 'CSV'),
}


def get(url, out):
    print('GET', url, file=sys.stderr)
    with urllib.request.urlopen(url, timeout=300) as r, open(out, 'wb') as f:
        while chunk := r.read(1 << 20):
            f.write(chunk)


def fetch_phl(raw):
    for out, (layer, fields) in PHL_LAYERS.items():
        feats = []
        while True:
            q = urllib.parse.urlencode(
                {
                    'where': '1=1',
                    'outFields': fields,
                    'outSR': 4326,
                    'f': 'geojson',
                    'resultOffset': len(feats),
                    'resultRecordCount': 2000,
                    'geometryPrecision': 6,
                }
            )
            page = json.load(urllib.request.urlopen(PHL_ARCGIS + layer + '/query?' + q, timeout=300))
            feats += page.get('features', [])
            print(layer, len(feats), file=sys.stderr)
            if not page.get('features') or not page.get('properties', {}).get('exceededTransferLimit'):
                break
        with open(os.path.join(raw, out), 'w') as f:
            json.dump({'type': 'FeatureCollection', 'features': feats}, f)
    for out, sql in PHL_CARTO.items():
        get('https://phl.carto.com/api/v2/sql?' + urllib.parse.urlencode({'q': sql}), os.path.join(raw, out))
    os.makedirs(os.path.join(raw, 'zenodo'), exist_ok=True)
    get(PHL_ZENODO, os.path.join(raw, 'zenodo', 'rowds.json'))


def fetch_nyc(raw):
    for out, (res, q) in NYC_SETS.items():
        get(NYC + res + '?' + urllib.parse.urlencode({**q, '$limit': 500000}), os.path.join(raw, out))


def fetch_pgh(raw):
    for out, (pkg, fmt) in PGH_SETS.items():
        meta = json.load(urllib.request.urlopen(WPRDC + pkg, timeout=60))['result']
        # the first resource of the wanted format is the current one (later ones are archives)
        res = next(r for r in meta['resources'] if r['format'].lower() == fmt.lower())
        get(res['url'], os.path.join(raw, out))
    # Allegheny County address points for the hand-checked garages (build/pgh_garages.json)
    with open(os.path.join(os.path.dirname(__file__), 'pgh_garages.json')) as f:
        addresses = [g['geocode'] for g in json.load(f)['places'] if 'geocode' in g]
    found = {}
    for address in addresses:
        query = urllib.parse.urlencode(
            {'resource_id': PGH_ADDRESS_POINTS, 'filters': json.dumps({'FULL_ADDRE': address}), 'limit': 20}
        )
        rows = json.load(urllib.request.urlopen(WPRDC_SEARCH + query, timeout=60))['result']['records']
        found[address] = [r['geometry'] for r in rows if r['MUNICIPALI'] == 'CITY OF PITTSBURGH' and r['STATUS'] == 'ACTIVE']
    with open(os.path.join(raw, 'garage_addresses.json'), 'w') as f:
        json.dump(found, f, indent=1)


if __name__ == '__main__':
    city = sys.argv[1] if len(sys.argv) > 1 else ''
    fn = {'phl': fetch_phl, 'nyc': fetch_nyc, 'pgh': fetch_pgh}.get(city)
    if not fn:
        sys.exit(__doc__)
    raw = os.path.join(ROOT, 'raw', city)
    os.makedirs(raw, exist_ok=True)
    fn(raw)
