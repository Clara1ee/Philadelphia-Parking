"""Stage 0: download the city ArcGIS layers into raw/phl/."""
import json,urllib.request,urllib.parse,sys
from paths import RAW, WORK, OUT  # raw/phl/, build/phl/work/, data/phl/
B="https://services.arcgis.com/fLeGjb7u4uXqeF9q/arcgis/rest/services/"
def get(layer,fields,out):
    feats=[];off=0
    while True:
        q=urllib.parse.urlencode(dict(where="1=1",outFields=fields,outSR=4326,f="geojson",resultOffset=off,resultRecordCount=2000,geometryPrecision=5))
        d=json.load(urllib.request.urlopen(B+layer+"/query?"+q,timeout=120))
        fs=d.get("features",[]);feats+=fs;off+=len(fs)
        print(layer,off,file=sys.stderr)
        if not fs or not d.get("properties",{}).get("exceededTransferLimit") and len(fs)<2000: break
    json.dump({"type":"FeatureCollection","features":feats},open(out,"w"))
get("Street_Centerline/FeatureServer/0","seg_id,stname,l_hundred,r_hundred,l_f_add,l_t_add,r_f_add,r_t_add,class,oneway",RAW+"centerline.json")
get("Broom_Routes_SweepPHL/FeatureServer/0","SEG_ID,STNAME,Name,Day,Time,EVEN_SIDE_DAY,ODD_SIDE_DAY,L_HUNDRED",RAW+"broom.json")
get("SNOW_EMERGENCY_ROUTES/FeatureServer/0","seg_id,stname",RAW+"snow.json")
get("Transit_Priority_Protected_Curb_Map/FeatureServer/0","BLOCK_NUM,STREET_NAME,CROSS_NAME,CORNER,EFFECTIVE,MODE,NOTES",RAW+"transit.json")
