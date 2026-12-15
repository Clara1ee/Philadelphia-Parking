"""Stage 3: add PPA garages and lots with posted rates (checked Dec 14 2026) and the Center City rate polygons -> work/streets2.json."""
import json,re
from paths import RAW, WORK, OUT  # raw/phl/, build/phl/work/, data/phl/
S=json.load(open(WORK+'streets2.json'));names=S['names']
S['area']=[[-75.1825,39.9625],[-75.1372,39.9602],[-75.1443,39.9401],[-75.1857,39.9453]]
def geocode(num,street):
    best=None
    for s in S['segs']:
        if names[s[1]]!=street: continue
        f=s[10];co=[];x=y=0
        for i in range(0,len(f),2): x+=f[i];y+=f[i+1];co.append((x/1e5,y/1e5))
        for a,b in ((s[2],s[3]),(s[4],s[5])):
            if not a and not b: continue
            lo,hi=min(a,b),max(a,b);d=0 if lo<=num<=hi else min(abs(num-lo),abs(num-hi))
            if best is None or d<best[0]:
                t=0.5 if hi==lo else max(0,min(1,(num-lo)/(hi-lo)))
                if a>b: t=1-t
                # interpolate along polyline by index fraction
                k=t*(len(co)-1);i=min(int(k),len(co)-2);u=k-i
                p=(co[i][0]+(co[i+1][0]-co[i][0])*u,co[i][1]+(co[i+1][1]-co[i][1])*u)
                best=(d,p)
    if not best or best[0]>200: raise Exception('geocode fail %s %s %s'%(num,street,best and best[0]))
    return [round(best[1][0],5),round(best[1][1],5)]
G=[
 ['Parkade on 8th','8th & Filbert St',(30,'N 8TH ST'),'24 hours, 7 days',[['Up to 1 hour','$16'],['Up to 2 hours','$23'],['Up to 12 hours','$29'],['Up to 24 hours','$32'],['Early bird (Mon to Fri)','$17','Enter 5 to 8 AM, exit by 5 PM'],['Evening','$12','Enter after 5 PM, exit by 3 AM'],['Monthly','$285']],'parkade-on-8th'],
 ['Autopark at Fashion District','44 N 9th St',(44,'N 9TH ST'),'6 AM to midnight, 7 days',[['Up to 1 hour','$14'],['Up to 2 hours','$24'],['Up to 12 hours','$30'],['Up to 24 hours','$35'],['Early bird','$16','Enter 5 to 8 AM, exit by 5 PM'],['Evening','$10','Enter after 5 PM, exit by 3 AM'],['Monthly','$265']],'autopark-at-fashion-district'],
 ['Philadelphia Gateway Garage','1540 Vine St',(1540,'VINE ST'),'24 hours, 7 days',[['Up to 30 min','$8'],['Up to 1 hour','$16'],['Up to 2 hours','$24'],['Up to 12 hours','$27'],['Up to 24 hours','$30'],['Early bird (Mon to Fri)','$18','Enter before 9 AM, exit by 6 PM'],['Evening','$12','Enter after 5 PM, exit by 9 AM'],['Weekend','$12','Per day, Sat and Sun'],['Monthly','$300']],'gateway-parking-garage'],
 ['Family Courthouse Garage','1503-11 Arch St',(1507,'ARCH ST'),'Mon to Fri 5 AM to 11 PM; weekends 7 AM to 7 PM',[['Up to 1 hour','$18'],['Up to 2 hours','$29'],['Up to 12 hours','$34'],['Up to 24 hours','$42'],['Early bird (weekdays)','$21','Enter 5 to 9 AM, exit by 5:30 PM'],['Evening','$15','Enter after 5 PM, exit by 3 AM'],['Weekend','$18','Per day'],['Holiday','$16','Per day'],['Monthly','$350']],'family-courthouse-garage'],
 ['Autopark at Jefferson','14-18 S 10th St',(16,'S 10TH ST'),'5 AM to 11 PM, 7 days',[['Up to 1 hour','$18'],['Up to 2 hours','$27'],['Up to 10 hours','$32'],['Up to 24 hours','$36'],['Early bird','$16','Enter 5 to 8 AM, exit by 5 PM'],['Evening','$12','Enter after 5 PM, exit by 3 AM'],['Monthly','$265 to $295']],'autopark-at-jefferson'],
 ['Autopark at Ben Franklin Bridge','224 N 3rd St',(224,'N 3RD ST'),'24 hours, 7 days',[['Monthly only','$295']],'autopark-at-ben-franklin-bridge'],
 ['Autopark at Independence Mall','41 N 6th St',(41,'N 6TH ST'),'24 hours, 7 days',[['Up to 1 hour','$14'],['Up to 2 hours','$24'],['Up to 12 hours','$28'],['Up to 24 hours','$32'],['Early bird','$15','Enter 5 to 8 AM, exit by 5 PM'],['Evening','$10','Enter after 5 PM, exit by 3 AM'],['Monthly','$300']],'autopark-at-independence-mall'],
 ['Autopark at Olde City','125 S 2nd St',(125,'S 2ND ST'),'24 hours, 7 days',[['Up to 1 hour','$13'],['Up to 2 hours','$22'],['Up to 10 hours','$25'],['Up to 24 hours','$30'],['Early bird (Mon to Fri)','$13','Enter 5 to 8 AM, exit by 5 PM'],['Monthly','$300']],'autopark-at-olde-city'],
 ['19th & Callowhill','1901 Callowhill St',(1901,'CALLOWHILL ST'),'24 hours, 7 days',[['Up to 1 hour','$12'],['Up to 2 hours','$16'],['Up to 12 hours','$24'],['Up to 24 hours','$34'],['Early bird (Mon to Fri)','$18','Enter 5 to 8 AM, exit by 5 PM'],['Evening (Mon to Fri)','$15','Enter after 5 PM, exit by 3 AM'],['Weekend','$28','Per day'],['Monthly','$260']],'19th-callowhill'],
 ['Broad & Wood','1416 Wood St',(1416,'WOOD ST'),'24 hours, 7 days',[['Up to 1 hour','$7'],['Up to 2 hours','$14'],['Up to 10 hours','$18'],['Up to 24 hours','$22'],['Early bird (Mon to Fri)','$11','Enter 5 to 10 AM, exit by 7 PM'],['Evening (Mon to Fri)','$12','Enter after 5 PM, exit by 5 AM'],['Weekend','$13','Per day'],['Monthly','$200']],'broad-wood'],
]
L=[['22nd & Turner Street Lot',2200,'TURNER ST','22nd-turner-street-lot'],['West Somerset Street Lot',401,'W SOMERSET ST','west-somerset-street-lot'],['5th & Indiana Street Lot',3000,'N 5TH ST','5th-indiana-street-lot'],['32nd & West Lehigh Avenue Lot',3250,'W LEHIGH AVE','32nd-west-lehigh-avenue-lot'],['East Huntingdon Street Lot',301,'E HUNTINGDON ST','east-huntingdon-street-lot'],['6th & Marshall Street Lot',982,'N 6TH ST','6th-and-marshall-street'],['North Broad Street Lot',4850,'N BROAD ST','north-broad-street-lot'],['Fern Rock Rail Station Lot',901,'NEDRO AVE','fern-rock-rail-station-lot'],['Fairhill Street Lot',5541,'FAIRHILL ST','fairhill-street-lot'],['Thompson St & Frankford Ave Lot',1300,'FRANKFORD AVE','thompson-st-frankford-avenue-lot'],['Ruth & Clearfield Lot',1804,'E CLEARFIELD ST','ruth-clearfield'],['Hancock & Somerset Street Lot',181,'W SOMERSET ST','hancock-somerset-street-lot'],['Vincent St & Frankford Ave Lot',7143,'FRANKFORD AVE','vincent-street-frankford-avenue-lot'],['Arrott & Griscom Street Lot',4667,'GRISCOM ST','arrott-griscom'],['Fox Chase Rail Station Lot',500,'RHAWN ST','fox-chase-railroad-station-lot'],['Torresdale Rail Station Lot',4900,'GRANT AVE','torresdale-railroad-station-lot'],['Rising Sun Avenue Lot',6413,'RISING SUN AVE','rising-sun-avenue-lot'],['Umbria Street Lot',4712,'UMBRIA ST','umbria-street-lot'],['Manayunk Avenue Lot',4418,'MANAYUNK AVE','manayunk-avenue-lot'],['Durham St & Germantown Ave Lot',7142,'GERMANTOWN AVE','durham-street-germantown-avenue-lot'],['Highland Station Lot',8400,'SEMINOLE ST','highland-station-lot'],['West Armat St & Germantown Ave Lot',5526,'GERMANTOWN AVE','west-armat-st-germantown-avenue-lot'],['Greene Street Lot',5525,'GREENE ST','greene-street-lot'],['Maplewood Mall Lot',58,'W MAPLEWOOD MALL','maplewood-mall-lot'],['Germantown & Venango',3601,'GERMANTOWN AVE','germantown-venango'],['Market & South Front',17,'S FRONT ST','south-front'],['South 9th Street Lot',1401,'S 9TH ST','south-9th-street-lot'],['12th & Passyunk Lot',1628,'E PASSYUNK AVE','passyunk-avenue'],['South 12th Street Lot',1339,'S 12TH ST','south-12th-street-lot'],['8th & Passyunk Lot',1012,'E PASSYUNK AVE','8th-passyunk-lot'],['7th & Christian Street Lot',719,'CHRISTIAN ST','7th-christian-street-lot'],['South 7th Street Lot',738,'S 7TH ST','south-7th-street-lot'],['South 28th Street Lot',1345,'S 28TH ST','south-28th-street-lot'],['63rd & Woodland Avenue Lot',2132,'S 63RD ST','63rd-woodland'],['47th & Baltimore Avenue Lot',4716,'BALTIMORE AVE','47th-baltimore-avenue-lot']]
out=[]
for g in G:
    out.append([g[0],g[1],geocode(*g[2]),g[3],g[4],'https://philapark.org/'+g[5]+'/','g'])
for l in L:
    try: p=geocode(l[1],l[2])
    except Exception as e: print('skip',e);continue
    out.append([l[0],f"{l[1]} {l[2].title()}",p,'',[],'https://philapark.org/'+l[3]+'/','l'])
S['garages']=out;print(len(out))
json.dump(S,open(WORK+'streets2.json','w'),separators=(',',':'))
