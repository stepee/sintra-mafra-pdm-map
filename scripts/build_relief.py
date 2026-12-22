"""Build data/relief.jpg and data/contours.json from the open Terrain Tiles elevation set (AWS Open Data)."""
import io, json, math, pathlib, sys, urllib.request
from concurrent.futures import ThreadPoolExecutor
import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, zoom
from contourpy import contour_generator
Z=13; W,S,E,N=-9.56,38.70,-9.14,39.09; n=2**Z; out=pathlib.Path(sys.argv[1])
X=lambda lo:(lo+180)/360*n
Y=lambda la:(1-math.asinh(math.tan(math.radians(la)))/math.pi)/2*n
LO=lambda x:x/n*360-180
LA=lambda y:math.degrees(math.atan(math.sinh(math.pi*(1-2*y/n))))
x0,x1,y0,y1=int(X(W)),int(X(E)),int(Y(N)),int(Y(S))
def t(k):
    x,y=k;b=urllib.request.urlopen(f'https://s3.amazonaws.com/elevation-tiles-prod/terrarium/{Z}/{x}/{y}.png',timeout=40).read()
    a=np.asarray(Image.open(io.BytesIO(b)).convert('RGB')).astype(np.float32);return k,a[...,0]*256+a[...,1]+a[...,2]/256-32768
h=np.zeros(((y1-y0+1)*256,(x1-x0+1)*256),np.float32)
with ThreadPoolExecutor(8) as ex:
    for (x,y),a in ex.map(t,[(x,y) for x in range(x0,x1+1) for y in range(y0,y1+1)]): h[(y-y0)*256:(y-y0+1)*256,(x-x0)*256:(x-x0+1)*256]=a
print(h.shape,'max',h.max(),[(round(LA(y0+i/256),4),round(LO(x0+j/256),4)) for i,j in [np.unravel_index(h.argmax(),h.shape)]])
g=gaussian_filter(h,1.2); px=40075016.7*math.cos(math.radians(38.9))/n/256
dy,dx=np.gradient(g,px); zf=1.7
def shade(az,alt):
    a,b=math.radians(az),math.radians(alt); nx,ny=-dx*zf,dy*zf
    return np.clip((nx*math.sin(a)*math.cos(b)+ny*math.cos(a)*math.cos(b)+math.sin(b))/np.sqrt(1+nx*nx+ny*ny),0,1)
s=.75*shade(315,45)+.25*shade(20,55)
flat=.75*math.sin(math.radians(45))+.25*math.sin(math.radians(55)); k=np.clip(1+(s-flat)*1.5,.35,1.25)[...,None]
stops=[0,60,150,260,400,530]; col=np.array([[226,234,214],[233,235,212],[238,231,206],[230,216,188],[216,199,172],[238,234,228]],float)
rgb=np.stack([np.interp(g,stops,col[:,i]) for i in range(3)],-1)*k
sea=gaussian_filter((h>.3).astype(np.float32),.7)[...,None]; rgb=rgb*sea+np.array([170,205,224.])*(1-sea)
Image.fromarray(np.clip(rgb,0,255).astype(np.uint8)).save(out/'relief.jpg',quality=86)
from shapely.geometry import LineString
f=[];c=contour_generator(z=gaussian_filter(h,2.2))
for lv in range(25,526,25):
    L=[]
    for ln in c.lines(lv):
        q=LineString(ln).simplify(.35) if len(ln)>25 else None
        if q is None: continue
        L.append([[round(LO(x0+(a+.5)/256),5),round(LA(y0+(b+.5)/256),5)] for a,b in q.coords])
    if L:f.append({'type':'Feature','properties':{'e':lv},'geometry':{'type':'MultiLineString','coordinates':L}})
json.dump({'type':'FeatureCollection','bounds':[[LA(y1+1),LO(x0)],[LA(y0),LO(x1+1)]],'features':f},open(out/'contours.json','w'),separators=(',',':'))
