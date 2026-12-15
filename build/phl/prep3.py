"""Stage 4: split into the four app files in the shared format (build/README.md) -> data/phl/."""
import json,math
from paths import RAW, WORK, OUT  # raw/phl/, build/phl/work/, data/phl/
S=json.load(open(WORK+'streets2.json'))
segs=S['segs'];O=OUT
dump=lambda o,f:json.dump(o,open(O+f,'w'),separators=(',',':'))
idx={s[0]:i for i,s in enumerate(segs)}
def dp(pts,tol):
    if len(pts)<3: return pts
    a,b=pts[0],pts[-1];K_=0.7660*111320;M_=111320
    ax,ay=a[0]*K_,a[1]*M_;bx,by=b[0]*K_,b[1]*M_;dx,dy=bx-ax,by-ay;L=(dx*dx+dy*dy)**.5 or 1e-9
    i,dm=0,-1
    for k in range(1,len(pts)-1):
        px,py=pts[k][0]*K_,pts[k][1]*M_;d=abs(dy*(px-ax)-dx*(py-ay))/L
        if d>dm: i,dm=k,d
    if dm<=tol: return [a,b]
    return dp(pts[:i+1],tol)[:-1]+dp(pts[i:],tol)
def simp(flat):
    pts=[];x=y=0
    for k in range(0,len(flat),2): x+=flat[k];y+=flat[k+1];pts.append((x,y))
    q=dp([(p[0]/1e5,p[1]/1e5) for p in pts],1.0)
    out=[];px=py=0
    for X,Y in q:
        X=round(X*1e5);Y=round(Y*1e5);out+=[X-px,Y-py];px,py=X,Y
    return out
dump({'names':S['names'],'g':[[s[1],s[6],simp(s[10])] for s in segs]},'geo.json')
R=[]
for i,s in enumerate(segs):
    F=[[c[1],c[2]] for c in (s[12] or []) if c[0]=='F']
    if s[7] or s[8] or s[9] or s[11] or F: R.append([i,s[7] or 0,s[8] or 0,s[9],s[11] or 0,F or 0])
dump({'times':S['times'],'r':R,'garages':S['garages']},'rules.json')
# precompute nearest seg+side for zones and spruce/pine polys
co=[]
for s in segs:
    f=s[10];c=[];x=y=0
    for k in range(0,len(f),2): x+=f[k];y+=f[k+1];c.append((x/1e5,y/1e5))
    co.append(c)
K=math.cos(math.radians(40))*111320;M=111320
grid={}
for i,c in enumerate(co):
    for x,y in c: grid.setdefault((int(x//0.004),int(y//0.004)),set()).add(i)
def compass(dx,dy,side):
    nx,ny=(-dy,dx) if side=='L' else (dy,-dx)
    return ('E' if nx>0 else 'W') if abs(nx)>abs(ny) else ('N' if ny>0 else 'S')
def near(lng,lat,maxm=30):
    gx,gy=int(lng//0.004),int(lat//0.004);best=None
    for i in range(-1,2):
        for j in range(-1,2):
            for si in grid.get((gx+i,gy+j),()):
                c=co[si]
                for k in range(len(c)-1):
                    ax,ay=(c[k][0]-lng)*K,(c[k][1]-lat)*M;bx,by=(c[k+1][0]-lng)*K,(c[k+1][1]-lat)*M
                    dx,dy=bx-ax,by-ay;L=dx*dx+dy*dy or 1e-9;t=max(0,min(1,-(ax*dx+ay*dy)/L));qx,qy=ax+t*dx,ay+t*dy;d=math.hypot(qx,qy)
                    if d<=maxm and (best is None or d<best[0]):
                        cr=dx*(-ay-t*dy)-dy*(-ax-t*dx)
                        best=(d,si,'L' if cr>0 else 'R')
    if not best: return None
    si,side=best[1],best[2];c=co[si];a,b=c[0],c[-1]
    return [si,side,compass((b[0]-a[0])*K,(b[1]-a[1])*M,side)]
Z=[]
for z in S['zones']:
    m=z[0][len(z[0])//2];n=near(*m)
    Z.append([z[0],z[1]]+(n or [-1,'L','N']))
SP=[]
for z in S['sp']:
    r=z[2][0];c=[sum(p[0] for p in r)/len(r),sum(p[1] for p in r)/len(r)];n=near(*c)
    SP.append(z+(n or [-1,'L','N']))
dump({'pol':S['pol'],'zones':Z,'hyd':S['hyd'],'sp':SP,'core':S['core'],'area':S['area'],'rowdsArea':S['rowdsArea']},'zones.json')
dump({'addr':[[s[2],s[3],s[4],s[5]] for s in segs],'clos':{i:s[12] for i,s in enumerate(segs) if s[12]},'fetched':S['fetched']},'details.json')
import os
for f in sorted(os.listdir(O)): print(f,os.path.getsize(O+f))
