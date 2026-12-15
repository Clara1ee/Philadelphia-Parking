"""Stage 1: street centerlines + SweepPHL cleaning, snow routes, permit blocks, transit curb map -> work/streets.json."""
import json,re,collections,math
from paths import RAW, WORK, OUT  # raw/phl/, build/phl/work/, data/phl/
R=RAW
cl=json.load(open(R+'centerline.json'))['features']
broom={f['properties']['SEG_ID']:f['properties'] for f in json.load(open(R+'broom.json'))['features']}
snow={f['properties']['seg_id'] for f in json.load(open(R+'snow.json'))['features']}
permit=json.load(open(R+'permit.json'))['rows']
norm=lambda s:re.sub(r'\s+',' ',(s or '').strip().upper())
pidx=collections.defaultdict(list)
for r in permit:
    try: b=int(r['block'])
    except: continue
    b=0 if b<100 else b//100*100
    side=(r['side'] or '').replace('/','').strip() or 'BS'
    pidx[(norm(r['street']),b)].append((r['district_number'],side[0]))
def core(n):
    t=[w for w in n.split() if w not in ('N','S','E','W','ST','AVE','RD','DR','PL','LN','TER','TERR','BLVD','WAY','PKWY','CT','SQ')]
    return ' '.join(re.sub(r'^0+(\d)',r'\1',w) for w in t)
# spatial snap permit points to centerline
grid=collections.defaultdict(list)
for f in cl:
    p=f['properties']
    if p['class'] in (14,15,18): continue
    for x,y in f['geometry']['coordinates']:
        grid[(int(x/0.002),int(y/0.002))].append(f)
def dseg(px,py,co):
    k=math.cos(math.radians(40));best=1e9
    for (x1,y1),(x2,y2) in zip(co,co[1:]):
        ax,ay=(x1-px)*k*111320,(y1-py)*111320;bx,by=(x2-px)*k*111320,(y2-py)*111320
        dx,dy=bx-ax,by-ay;L=dx*dx+dy*dy or 1e-9;t=max(0,min(1,-(ax*dx+ay*dy)/L))
        best=min(best,math.hypot(ax+t*dx,ay+t*dy))
    return best
pseg=collections.defaultdict(list);snapped=0
for r in permit:
    try: b=int(r['block'])
    except: continue
    b=0 if b<100 else b//100*100
    side=(r['side'] or '').replace('/','').strip() or 'BS'
    px,py=r['longitude'],r['latitude'];gx,gy=int(px/0.002),int(py/0.002)
    cands={id(f):f for i in (-1,0,1) for j in (-1,0,1) for f in grid[(gx+i,gy+j)]}.values()
    want=core(norm(r['street']));best=None
    for f in cands:
        q=f['properties'];d=dseg(px,py,f['geometry']['coordinates'])
        if core(norm(q['stname']))==want and d<80 and (best is None or d<best[0]): best=(d,f)
    if best:
        snapped+=1;q=best[1]['properties']
        pseg[(norm(q['stname']),q['l_hundred'] or q['r_hundred'] or 0)].append((r['district_number'],side[0]))
print('permit snapped',snapped,'of',len(permit))
names=[];nidx={}
def ni(s):
    if s not in nidx: nidx[s]=len(names);names.append(s)
    return nidx[s]
times=[];tidx={}
def ti(s):
    s=s or ''
    if s not in tidx: tidx[s]=len(times);times.append(s)
    return tidx[s]
DAYS={'MON':1,'TUE':2,'WED':3,'THU':4}
segs=[];pmatch=set();nb=0
for f in cl:
    p=f['properties']
    if p['class'] in (14,15,18): continue
    co=f['geometry']['coordinates']
    flat=[];px=py=0
    for x,y in co:
        X=round(x*1e5);Y=round(y*1e5)
        if flat and X==px and Y==py: continue
        flat+= [X-px,Y-py];px,py=X,Y
    name=norm(p['stname'])
    hund=p['l_hundred'] or p['r_hundred'] or 0
    pm=(pseg.get((name,hund)) or [])+(pidx.get((name,hund)) or [])
    perm=None
    if pm:
        perm=[pm[0][0],''.join(sorted({s for _,s in pm}))]
    b=broom.get(p['seg_id']);cln=None
    if b:
        nb+=1
        cln=[DAYS.get(b['EVEN_SIDE_DAY'] or '',0),DAYS.get(b['ODD_SIDE_DAY'] or '',0),ti(b['Time']),ti(b['Name'])]
    segs.append([p['seg_id'],ni(name),p['l_f_add'] or 0,p['l_t_add'] or 0,p['r_f_add'] or 0,p['r_t_add'] or 0,p['class'],perm,cln,1 if p['seg_id'] in snow else 0,flat])
tr=[]
for f in json.load(open(R+'transit.json'))['features']:
    p=f['properties'];g=f['geometry']
    if not g: continue
    co=g['coordinates'] if g['type']=='LineString' else g['coordinates'][0]
    tr.append([p['BLOCK_NUM'],norm(p['STREET_NAME']),norm(p['CROSS_NAME']),p['CORNER'],[[round(x,5),round(y,5)] for x,y in co]])
out=dict(fetched='2026-12-14',names=names,times=times,segs=segs,transit=tr)
json.dump(out,open(WORK+'streets.json','w'),separators=(',',':'))
print(len(segs),'segs; broom matched',nb,'of',len(broom),'; permit blocks matched',len(pmatch),'of',len(pidx),'; snow',sum(s[9] for s in segs),'; times',times)
