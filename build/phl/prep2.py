"""Stage 2: add 2015 meter inventory, closure permits, SMART-project sign-level curb zones (Zenodo) and Spruce/Pine curb zones -> work/streets2.json."""
import json,re,collections,math,time
from paths import RAW, WORK, OUT  # raw/phl/, build/phl/work/, data/phl/
R=RAW
S=json.load(open(WORK+'streets.json'))
segs=S['segs'];names=S['names']
cl=json.load(open(R+'centerline.json'))['features']
geo={f['properties']['seg_id']:f['geometry']['coordinates'] for f in cl}
TYPES={'ST','AVE','RD','DR','PL','LN','TER','TERR','BLVD','WAY','PKWY','CT','SQ','STREET','AVENUE'}
def key(n,keepdir=True):
    w=[x for x in n.upper().split() if x not in TYPES]
    if not keepdir: w=[x for x in w if x not in ('N','S','E','W')]
    return ' '.join(re.sub(r'^0*(\d+)(ST|ND|RD|TH)?$',r'\1',x) for x in w)
byname=collections.defaultdict(list)   # (key,hundred)->segs
byname2=collections.defaultdict(list)
for s in segs:
    n=names[s[1]];h=(min([a for a in (s[2],s[4]) if a] or [0])//100)*100
    byname[(key(n),h)].append(s);byname2[(key(n,False),h)].append(s)
# ---- meters
DAY=['SUN','MON','TUE','WED','THU','FRI','SAT']
def tmin(t):
    m=re.match(r'(\d\d)(\d\d)([AP])',t or '');
    if not m: return None
    h=int(m[1])%12+(12 if m[3]=='P' else 0);mi=int(m[2])
    if t=='1159P': return 1440
    return h*60+mi
def mask(a,b):
    if a not in DAY or b not in DAY: return 0
    i=DAY.index(a);j=DAY.index(b);m=0
    while True:
        m|=1<<i
        if i==j:break
        i=(i+1)%7
    return m
mrows=json.load(open(R+'meters.json'))['rows'];mm=collections.defaultdict(set);unm=0
for r in mrows:
    try: b=int(r['block_limits'])//100*100
    except: continue
    st=key(r['street'] or '');side=(r['side'] or '').strip()[:1]
    a=tmin(r['from_time']);z=tmin(r['to_time']);mk=mask(r['from_day'],r['to_day'])
    if a is None or z is None or not mk or side not in 'NSEW': continue
    lim=(r['limit_hr'] or 0)*60+(r['limit_min'] or 0)
    rate=int(round(float((r['rate'] or '$0').replace('$',''))*100))
    tgt=byname.get((st,b)) or byname2.get((key(r['street'] or '',False),b))
    if not tgt: unm+=1;continue
    for s in tgt: mm[(s[0],side)].add((mk,a,z,lim,rate))
print('meter rows unmatched',unm,'of',len(mrows),'; seg-sides with meters',len(mm))
# ---- closures
now=time.time()*1000
clos=collections.defaultdict(list)
TY={'Full Street Closure':'F','Partial Street Closure':'P','Sidewalk Closure':'W'}
for f in json.load(open(R+'closl.json'))['features']:
    p=f['properties']
    if not p['ExpirationDate'] or p['ExpirationDate']<now: continue
    clos[p['SEG_ID']].append([TY.get(p['OccupancyType'],'P'),p['EffectiveDate'],p['ExpirationDate'],p['PermitNumber'],(p['Purpose'] or '').strip()[:90],(p['PermitType'] or '').strip()])
n=0
for s in segs:
    m={sd:sorted(mm[(s[0],sd)]) for sd in 'NSEW' if (s[0],sd) in mm}
    s.append(m or 0)
    c=clos.get(s[0]);s.append(c or 0)
    if c:n+=1
print('segs with closures',n)
# ---- ROWDS
Z=json.load(open(RAW+'zenodo/rowds.json'))['data']
DW=['sun','mon','tue','wed','thu','fri','sat']
pol=[];pidx={}
def hm(s):
    h,m=map(int,s.split(':'));return h*60+m+(1 if (h,m)==(23,59) else 0)
for p in Z['curb_policies']:
    spans=[[sum(1<<DW.index(d) for d in (t['days_of_week'] or DW)),hm(t['time_of_day_start'] or '00:00'),hm(t['time_of_day_end'] or '23:59'),t.get('months')] for t in p['time_spans']]
    rules=[[r['activity'],','.join(u for u in (r.get('user_classes') or []) if u) if not (r.get('user_classes') and all(len(u or '')==1 for u in r['user_classes'])) else ''.join(r['user_classes']),r.get('max_stay')] for r in p['rules']]
    pidx[p['curb_policy_id']]=len(pol);pol.append([p['priority'],spans,rules])
zones=[]
for z in Z['curb_zones']:
    co=[[round(x,6),round(y,6)] for x,y in z['geometry']['coordinates']]
    zones.append([co,[pidx[i] for i in z['curb_policy_ids'] if i in pidx],z['street_name'] or '',z.get('parking_angle') or ''])
hyd=[[round(o['geometry']['coordinates'][0],6),round(o['geometry']['coordinates'][1],6)] for o in Z['objects'] if o['object_type']=='fire_hydrant']
print('months used',collections.Counter(str(s[3]) for p in pol for s in p[1]))
# ---- Spruce/Pine
sp=[]
for fn,st in (('pine.json','Pine St'),('spruce.json','Spruce St')):
    for f in json.load(open(R+fn))['features']:
        g=f['geometry'];rings=g['coordinates'] if g['type']=='Polygon' else [r for poly in g['coordinates'] for r in poly]
        sp.append([f['properties']['Description'],st,[[[round(x,6),round(y,6)] for x,y in r] for r in rings]])
print('spruce/pine',collections.Counter(x[0] for x in sp))
# ---- center city rate polygons from intersections
def segsof(n):return [s for s in segs if names[s[1]]==n]
def inter(a,b):
    A={tuple(map(lambda v:round(v,5),p)) for s in segsof(a) for p in (s_co(s)[0],s_co(s)[-1])}
    for s in segsof(b):
        for p in (s_co(s)[0],s_co(s)[-1]):
            if tuple(map(lambda v:round(v,5),p)) in A: return [round(p[0],5),round(p[1],5)]
    raise Exception('no inter '+a+' '+b)
def s_co(s):return geo[s[0]]
core=[inter('ARCH ST','N 4TH ST'),inter('ARCH ST','N 20TH ST'),inter('LOCUST ST','S 20TH ST'),inter('LOCUST ST','S 4TH ST')]
def ends(n):
    pts=[p for s in segsof(n) for p in s_co(s)];return min(pts),max(pts)
sgw,sge=ends('SPRING GARDEN ST');bw,be=ends('BAINBRIDGE ST')
area=[[round(sgw[0],5),round(sgw[1],5)],[round(sge[0],5),round(sge[1],5)],[round(be[0],5),round(be[1],5)],[round(bw[0],5),round(bw[1],5)]]
print('core',core,'area',area)
S.update(pol=pol,zones=zones,hyd=hyd,sp=sp,core=core,area=area,rowdsArea=[[-75.1632,39.9612],[-75.1505,39.9612],[-75.1505,39.9417],[-75.1632,39.9417]])
json.dump(S,open(WORK+'streets2.json','w'),separators=(',',':'))
