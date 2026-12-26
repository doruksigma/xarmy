"""Bake the local celestial survey maps used by cosmos.ts. Requires Pillow, NumPy, SciPy."""
from pathlib import Path
from urllib.request import urlretrieve
import sys
import numpy as np
from PIL import Image, ImageFilter
from scipy.ndimage import map_coordinates

root = Path(__file__).resolve().parents[2] / 'public/orbit/space'
cache = Path(sys.argv[1]) if len(sys.argv)>1 else Path('/tmp/orbit-nasa')
cache.mkdir(parents=True, exist_ok=True)
root.mkdir(parents=True, exist_ok=True)

def source(local, path):
    dest = cache / local
    if not dest.is_file():
        urlretrieve('https://assets.science.nasa.gov/content/dam/science/esd/eo/' + path, dest)
    return Image.open(dest)

def raster(a):
    return Image.fromarray(np.asarray((a*255).clip(0,255),np.uint8))

def export(name, image, width=3072, q=90):
    for mobile in (False,True):
        w = width // (2 if mobile else 1)
        copy = image.resize((w,w//2), Image.Resampling.LANCZOS)
        copy = copy.filter(ImageFilter.UnsharpMask(.9,86,3))
        path = root / (name + ('-lite' if mobile else '') + '.webp')
        copy.save(path,quality=q, method=5)
        print(path.name,path.stat().st_size,flush=True)

def earth():
    day = source('bm.jpg','images/bmng/bmng-topography-bathymetry/august/world.topo.bathy.200408.3x5400x2700.jpg')
    export('terra',day,3072,89)
    cloud = source('clouds.jpg','content-feature/bluemarble/images/cloud_combined_2048.jpg')
    # Fade the clear polar strips into the opposite hemisphere before
    # repeating the tile on smaller octaves.
    a = np.float32(cloud.convert('L'))/255
    a = a[104:-104,:]
    for dim,overlap in [(0,92),(1,22)]:
        a=np.moveaxis(a,dim,0)
        blend = .5+.5*np.cos(np.pi*np.arange(overlap)[:,None]/(overlap-1))
        a[:overlap]=blend*a[-overlap:]+(1-blend)*a[:overlap]
        a=np.moveaxis(a[:-overlap],0,dim)
    export('vapour',raster(a),2048,86)
    night = source('night1.jpg','images/imagerecords/144000/144898/BlackMarble_2016_3km.jpg')
    # Preserve the brightest sources when downsampling before antialiasing.
    light = night.getchannel('R').point(lambda v: max(0,min(255,(v-51)*1.42)))
    n = np.frombuffer(light.tobytes(),np.uint8).reshape(*light.size[::-1])
    n = n.reshape(n.shape[0]//3,3,n.shape[1]//3,3).max((1,3))
    export('lights',Image.fromarray(n),3072,95)

def stars():
    h,w = 1024,2048
    rng = np.random.default_rng(2230)
    y,x = np.mgrid[0:h,0:w].astype('f')
    x/=w
    y/=h
    def f(n,u=x,v=y):
        grid = rng.standard_normal((n,n*2)).astype('f')
        return map_coordinates(grid,[v*n,u*n*2],mode='grid-wrap',order=3 if n<120 else 1)
    def fbm(start=4,falloff=.65,u=x,v=y):
        return sum((falloff**i)*f(start*(1<<i),u,v) for i in range(8))
    # A diffuse galactic plane cut by cool absorbing dust and gas filaments.
    x1 = x+.009*fbm(5)
    y1 = y+.016*fbm(4)
    cloud = fbm(5,.7,x1,y1)
    cloud2 = fbm(8,.77,x1,y1)
    dust = np.exp(-(.42*cloud2+.48*cloud+.5)**2*2)
    mid = y1-.5+.01*cloud2
    knots = np.exp(-(mid/.103)**2) * np.exp(.29*cloud2+.24*cloud)
    filament = knots * (.62-dust*.42)*(.76+.14*cloud2)
    gold = np.exp(-(.54+.36*cloud)**2)*np.exp(-((mid-.02)/.073)**2)
    fog = np.exp(.22*cloud2)*np.exp(-(mid/.23)**2)
    fine = .13*rng.standard_normal((h,w)).astype('f') + .18*f(512)
    amount = np.clip(.42 + .41*filament + fine,.14,1.4)
    glow = np.clip(filament*amount,0,4)
    result = np.stack((.12*fog+.37*glow+gold*.4,.23*fog+.49*glow+gold*.21,.46*fog+.74*glow+gold*.15),axis=-1)
    result *= np.sin(np.pi*y[...,None])**1.8
    result = raster((result*.35).clip(0,1)**.79)
    result.save(root/'rift.webp',quality=89,method=5)
    # Exoplanet relief and wind-warped latitudes used for sectors 1–4.
    crag = fbm(7,.64,x1,y1)
    lat = y + .005*cloud + .0008*cloud2
    # Elliptic storm systems advect belts around their centres.
    for _ in range(65):
        cx=rng.uniform(.08,.92)
        cy=rng.uniform(.07,.94)
        r=rng.uniform(.005,.035)
        dx=(x-cx)*(1.29/r)
        dy=(y-cy)/r
        d = dx*dx+dy*dy
        theta=np.exp(-d*1.6)*rng.uniform(-5,5)
        lat += (np.sin(theta)*dx + (np.cos(theta)-1)*dy)*r
    zonal = np.clip((.55*f(17,x*.03,lat*3) + .41*f(46,x*.08,lat*2) + .25*f(71,x*.3,lat*5) + .28*cloud2)*.17+.5,.01,.99)
    relief = .48+.145*crag+.037*(.35-np.abs(cloud2))+.045*cloud
    fissure = np.minimum(np.abs(f(4,x1,y1)),np.abs(f(8,x1,y1)))
    light = .082*(crag-np.roll(crag,1,axis=0))+.094*(crag-np.roll(crag,1,axis=1))
    # Secondary crater field in blue. Small circles dominate by area;
    # offset wall illumination describes the relief under grazing light.
    impact=np.zeros((h,w),'f')
    for _ in range(5800):
        cx=rng.integers(0,w)
        cy=rng.integers(0,h)
        r=2+19*(rng.random()**6)
        e=int(1.75*r+2)
        dy,dx=np.mgrid[cy-e:cy+e,cx-e:cx+e]
        ax=(dx-cx)/r
        ay=(dy-cy)/r
        d=np.hypot(ax,ay)
        rim=np.exp(-((d-1.)/.18)**2)
        crater=-.09*np.exp(-(d**3)*1.87)+.062*rim
        crater+=(.78*ax+.49*ay)*(.29*np.exp(-((d-.78)/.24)**2)-.18*np.exp(-((d-1.2)/.19)**2))
        impact[dy%h,dx%w]+=crater*rng.uniform(.35,.96)
    impact+=np.clip(.47-.14*fissure+.087*cloud2+.11*crag+.05*rng.standard_normal((h,w)),.08,.94)
    # Repeat-safe edges for the strata projection.
    zonal[:34]*=np.linspace(0,1,34)[:,None]
    zonal[-34:]*=np.linspace(1,0,34)[:,None]
    zonal[:34]+=.5*np.linspace(1,0,34)[:,None]
    zonal[-34:]+=.5*np.linspace(0,1,34)[:,None]
    for i in range(40):
        t=(1+np.cos(i*np.pi/39))*.5
        mean=(zonal[:,i]+zonal[:,-1-i])*.5
        zonal[:,i]=zonal[:,i]*(1-t)+mean*t
        zonal[:,-1-i]=zonal[:,-1-i]*(1-t)+mean*t
    # Channels sampled separately by the planetary shader.
    world = raster(np.stack([relief+light,zonal,impact],axis=-1))
    world.save(root/'drift.webp',quality=91,method=5)

if __name__ == '__main__':
    earth()
    stars()
