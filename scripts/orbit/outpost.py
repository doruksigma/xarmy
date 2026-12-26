"""Original procedural orbital hardware. Run with Blender 3.6.23:

blender -b --factory-startup --python-exit-code 1 -P scripts/orbit/outpost.py -- --preview

No external textures, fonts or modules. Source .blends and optional Cycles
turntable stills are written outside the project, multi-material GLBs to the site.
The drone looks toward Blender +Y (Three.js -Z). One unit is a metre.
"""
from argparse import ArgumentParser
from math import cos, sin, pi, tau, sqrt
from pathlib import Path
from functools import lru_cache
import sys

import bpy
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from ship import compact

PROJECT = Path(__file__).resolve().parents[2]
PUBLIC = PROJECT / 'public' / 'orbit'
args = ArgumentParser()
args.add_argument('--work', type=Path, default=PROJECT.parent / 'orbit-build')
args.add_argument('--preview', action='store_true')
args.add_argument('--quick', action='store_true', help='Skip baking vertex contact shadows')
args.add_argument('--raw', action='store_true', help='Omit the glTF packing pass')
args.add_argument('assets', nargs='*')
job = args.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
job.work = job.work.resolve()

# Dark joints, titanium ribs and sun-bleached composite panels.
ICE, PEARL, PALE = '#e6eeef', '#bac9d2', '#8299ad'
NIGHT, COAL, DEEP = '#111922', '#273341', '#354653'
GUN, STEEL, ASH = '#516475', '#98a8ba', '#687887'
GOLD, BRASS, BRONZE = '#ee9b34', '#d69658', '#996135'
RUST, INK, BLUE = '#dc5419', '#243049', '#326494'
RED, CYAN, AMBER = 'ruby', 'ice', 'gold'
rects = {
    'liner': (0, 0, 256, 256), 'plate': (256, 0, 256, 256),
    'pv': (0, 256, 256, 128), 'fins': (256, 256, 256, 128),
    'decal': (0, 384, 256, 64), 'hazard': (256, 384, 256, 64),
    'grit': (0, 448, 256, 64), 'plain': (256, 448, 256, 64),
}
glyphs = {
    '0': ['1111','1001','1001','1001','1001','1001','1111'],
    '4': ['1000','1001','1001','1111','0001','0001','0001'],
    'A': ['0110','1001','1001','1111','1001','1001','1001'],
    'R': ['1110','1001','1001','1110','1100','1010','1001'],
    'K': ['1001','1001','1010','1100','1010','1001','1001'],
    'C': ['0111','1000','1000','1000','1000','1000','0111'],
    'I': ['1111','0110','0110','0110','0110','0110','1111'],
    'V': ['1001','1001','1001','1001','1001','1001','0110'],
    'O': ['0110','1001','1001','1001','1001','1001','0110'],
    'X': ['1001','1001','1001','0110','1001','1001','1001'],
}


def atlas(name):
    """Wear, anisotropic scoring, seams, radiators, cells and stencil paint."""
    k = 2 if name in ('station', 'boss') else 1
    n = 512*k
    rng = np.random.default_rng(4598)
    y, x = np.mgrid[:n,:n] / k
    a = np.full((n,n), 241.0, dtype=np.float32)
    def box(u, v, w, h, c):
        a[round(v*k):round((v+h)*k),round(u*k):round((u+w)*k)] = c
    def panel(u,v,w,h,base):
        box(u,v,w,h,97)
        box(u+1,v+2,w-2,h-3,184)
        box(u+2,v+3,w-4,h-5,base)
        box(u+2,v+h-2,w-4,.85,253)
        box(u+2,v+2,w-4,.9,134)
        if min(w,h)>=18:
            for p in [u+4,u+w-6]:
                for q in [v+4,v+h-6]:
                    box(p,q,1.5,1.5,80)
                    box(p,q+1.5,1.5,.6,242)
        if min(w,h)>=32:
            box(u+8,v+h-9,12,3,122)
            for b in range(4):
                box(u+10+b*2,v+h-7,1,1,245)
    for i,w in [(0,48),(48,76),(124,56),(180,76)]:
        for j,h in [(0,62),(62,46),(108,93),(201,55)]:
            panel(i,j,w,h,int(rng.integers(204,245)))
            if rng.random()<.33:
                box(i+10,j+8,20,10,79)
                for v in (j+9,j+12,j+15):
                    box(i+10,v,20,1,180)
    for i,j,w,h in [(256,0,114,186),(256,186,114,70),(370,0,142,62),(370,62,142,194)]:
        panel(i,j,w,h,int(rng.integers(217,250)))
        for v in (j+5,j+h-8):
            for p in range(5):
                box(i+w-32+p*4,v,2,2,116)
    # Photovoltaic cells with cut corners, fine traces and interconnects.
    u, v = x % 16, y % 16
    edge = np.minimum(u,16-u) + np.minimum(v,16-v)
    cells = (x<256)&(y>=256)&(y<384)
    a[cells] = (124+8*np.sin(u*np.pi)+21*np.cos(x//16+y//16*1.17))[cells]
    a[cells&((u<.7)|(v<.7)|(edge<2))] = 249
    a[cells&((x%64<1)|(y%64<1))] = 27
    baffle = (x>=256)&(y>=256)&(y<384)
    a[baffle] = (95+66*np.sin(y*.79))[baffle]
    a[baffle&((x%32)<3)] = 226
    box(0,384,256,64,238)
    chars = dict(station='ARK 04', drone='VX 04', cargo='CR 04', beacon='ARC 04', boss='VX 04')[name]
    start = 128 - int((5*len(chars)-1)*7/2)
    for i,c in enumerate(chars):
        for row,bits in enumerate(glyphs.get(c,())):
            for j,ink in enumerate(bits):
                if ink=='1':
                    box(start+i*35+j*7,396+(6-row)*6,7,6,24)
    a[(x>=256)&(y>=384)&(y<448)&((x-2*y)%78<30)] = 22
    a[(y>=448)&(x<256)] = 215.0
    # Sparse scars and brushed metal grain. Quanta limit PNG decoder traffic.
    for _ in range(1480*k):
        r = int(rng.integers(0,n))
        s = int(rng.integers(0,n))
        a[r,s:s+int(rng.integers(2,29))] -= int(rng.integers(-15,42))
    for _ in range(23):
        # Irregular faded paint patches with a soft windward edge.
        s,t=rng.uniform(0,512,2)
        a -= rng.uniform(7,23) * np.exp(-((x-s)**2 + (y-t)**2)/rng.uniform(250,1200))
    a += rng.normal(0,1.3,(n,1))
    a += rng.normal(0,1.55,(n,n))
    rgba = np.ones((n,n,4),dtype=np.float32)
    rgba[:,:,:3] = (np.clip(np.round(a/8)*8,0,255)/255)[...,None]
    image = bpy.data.images.new(name + '-shipyard',width=n,height=n,alpha=False)
    image.pixels.foreach_set(rgba.ravel())
    image.update()
    image.pack()
    return image


@lru_cache(None)
def color(c):
    def linear(n):
        x=n/255
        return x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4
    return tuple(linear(n) for n in bytes.fromhex(c[1:]))+(1.,)


def materials(image):
    mats = []
    for label,metal,rough,tint in (
        ('Ablative ceramic',.19,.43,None),
        ('Machined alloy',.66,.32,None),
        ('Thermal glass',.45,.19,None),
        ('Plasma',.16,.27,'#44eaff'),
        ('Beacon',.12,.31,'#ff830c'),
        ('Fault',.15,.24,'#ff0915'),
    ):
        mat = bpy.data.materials.new(label)
        mat.use_backface_culling=True
        mat.use_nodes=True
        graph=mat.node_tree
        shader=graph.nodes.get('Principled BSDF')
        shader.inputs['Metallic'].default_value=metal
        shader.inputs['Roughness'].default_value=rough
        if tint:
            shader.inputs['Base Color'].default_value=color(tint)
            shader.inputs['Emission'].default_value=color(tint)
            shader.inputs['Emission Strength'].default_value=1.78
        else:
            tex=graph.nodes.new('ShaderNodeTexImage')
            tex.image=image
            tex.location=(-740,-100)
            ink=graph.nodes.new('ShaderNodeVertexColor')
            ink.layer_name='Livery'
            ink.location=(-740,190)
            mix=graph.nodes.new('ShaderNodeMixRGB')
            mix.location=(-425,140)
            mix.blend_type='MULTIPLY'
            mix.inputs['Fac'].default_value=1.0
            graph.links.new(tex.outputs['Color'],mix.inputs[1])
            graph.links.new(ink.outputs['Color'],mix.inputs[2])
            graph.links.new(mix.outputs[0],shader.inputs['Base Color'])
        mats.append(mat)
    return mats


def rot(a,axis='Z'):
    return Matrix.Rotation(a,4,axis)


def frame(p=(0,0,0),r=None):
    return Matrix.Translation(p) @ (r if r is not None else Matrix.Identity(4))


def patch(tile):
    x,y,w,h=rects[tile]
    x,y,r,t=(x+2)/512,(y+2)/512,(x+w-2)/512,(y+h-2)/512
    return [(x,y),(r,y),(r,t),(x,t)]


class Shape:
    """Assemble tightly batched primitives in local frames with outward winding."""
    def __init__(self):
        self.verts=[]
        self.faces=[]
        self.indices=[]
        self.inks=[]
        self.uvs=[]
        self.m=Matrix.Identity(4)
    def face(self,vs,c,tile='plain',mat=None):
        start=len(self.verts)
        self.verts.extend(tuple(self.m@Vector(v)) for v in vs)
        self.faces.append(tuple(range(start,start+len(vs))))
        lamp = {CYAN:3,AMBER:4,RED:5}.get(c)
        self.indices.append(lamp or (mat if mat is not None else int(c in (NIGHT,COAL,DEEP,ASH,GUN,STEEL,GOLD,BRONZE,BRASS))))
        self.inks.extend((color(c) if not lamp else (1.,)*4)*len(vs))
        uv=patch(tile)
        if len(vs)>4:
            # Local planar projection retains the plate markings on chamfers.
            xs,ys,_=zip(*vs)
            left,low=uv[0]
            right,high=uv[2]
            x0,y0=min(xs),min(ys)
            u=(right-left)/max(.0001,max(xs)-x0)
            v=(high-low)/max(.0001,max(ys)-y0)
            uv=[(left+u*(x-x0),low+v*(y-y0)) for x,y,z in vs]
        self.uvs.extend(a for point in uv[:len(vs)] for a in point)
    def occlusion(self,mesh,distance):
        # Trace a cosine-weighted cone per exposed corner. Bake only small
        # obstructions, keeping direct lighting responsive to the orbit.
        index=BVHTree.FromPolygons(self.verts,self.faces)
        count=16
        samples=[]
        for i in range(count):
            r=sqrt((i+.5)/count)
            a=i*2.39996323
            samples.append((r*cos(a),r*sin(a),sqrt(1-r*r)))
        for poly in mesh.polygons:
            if self.indices[poly.index]>=3:
                continue
            n=poly.normal
            t=n.orthogonal().normalized()
            b=n.cross(t)
            rays=[t*x+b*y+n*z for x,y,z in samples]
            for loop in poly.loop_indices:
                origin=Vector(self.verts[mesh.loops[loop].vertex_index])+n*(distance*.018)
                light=0
                for ray in rays:
                    d=index.ray_cast(origin,ray,distance)[3]
                    if d is not None:
                        light+=1-d/distance
                shadow=1-.855*(light/count)**.727
                for channel in range(3):
                    self.inks[4*loop+channel]*=shadow

    def save(self,name):
        mesh=bpy.data.meshes.new(name)
        mesh.from_pydata(self.verts,[],self.faces)
        mesh.update()
        if mesh.validate():
            raise RuntimeError('Invalid geometry '+name)
        if not job.quick:
            self.occlusion(mesh,dict(station=1.18,cargo=.37,beacon=.32,boss=.81,drone=.34)[name])
        tex=atlas(name)
        mat=materials(tex)
        used=sorted(set(self.indices))
        for i in used:
            mesh.materials.append(mat[i])
        idx={v:i for i,v in enumerate(used)}
        mesh.polygons.foreach_set('material_index',[idx[i] for i in self.indices])
        uv=mesh.uv_layers.new(name='Atlas')
        uv.data.foreach_set('uv',self.uvs)
        attr=mesh.color_attributes.new(name='Livery',type='BYTE_COLOR',domain='CORNER')
        attr.data.foreach_set('color',self.inks)
        mesh.update()
        obj=bpy.data.objects.new(name,mesh)
        bpy.context.collection.objects.link(obj)
        bpy.context.view_layer.objects.active=obj
        obj.select_set(True)
        return obj
    def loft(self,loops,c,tile='plain',mat=None,cap=True):
        if cap:
            self.face(list(reversed(loops[0])),c,'plain',mat)
            self.face(loops[-1],c,'plain',mat)
        for lo,hi in zip(loops,loops[1:]):
            for i in range(len(lo)):
                j=(i+1)%len(lo)
                self.face([lo[i],lo[j],hi[j],hi[i]],c,tile,mat)
    def plate(self,p,z0,z1,c,tile='plain',mat=None,lip=0):
        xy=list(p)
        if sum(x*v-y*u for (x,y),(u,v) in zip(xy,xy[1:]+xy[:1]))<0:
            xy.reverse()
        lo=[(x,y,z0) for x,y in xy]
        hi=[(x,y,z1-lip) for x,y in xy]
        self.loft([lo,hi],c,tile,mat,False)
        self.face(lo[::-1],c,tile,mat)
        if lip:
            x0=sum(x for x,y in p)/len(p)
            y0=sum(y for x,y in p)/len(p)
            small=[(x0+(x-x0)*.934,y0+(y-y0)*.934,z1) for x,y in xy]
            self.loft([hi,small],c,'plain',mat,False)
            hi=small
        self.face(hi,c,tile,mat)
    def box(self,p,size,c,tile='plain',mat=None,bevel=0,r=None):
        old=self.m
        self.m=self.m@frame(p,r)
        a,b,h=[v/2 for v in size]
        if bevel:
            t=min(a*.9,b*.9,bevel)
            corners=[(-a+t,-b),(a-t,-b),(a,-b+t),(a,b-t),(a-t,b),(-a+t,b),(-a,b-t),(-a,-b+t)]
        else:
            corners=[(-a,-b),(a,-b),(a,b),(-a,b)]
        self.plate(corners,-h,h,c,tile,mat,min(bevel*.28,h*.6))
        self.m=old
    def spool(self,p,profile,c,n=12,tile='plain',mat=None,r=None,cap=True):
        old=self.m
        self.m=self.m@frame(p,r)
        loops=[[(rad*cos(tau*i/n),rad*sin(tau*i/n),z) for i in range(n)] for rad,z in profile]
        self.loft(loops,c,tile,mat,cap)
        self.m=old
    def tube(self,a,b,r,c,n=7,tile='plain',mat=None):
        d=Vector(b)-Vector(a)
        self.spool(a,[(r,0),(r,d.length)],c,n,tile,mat,d.to_track_quat('Z','Y').to_matrix().to_4x4())
    def arc(self,lo,hi,z0,z1,a,b,c,n=4,tile='plain',mat=None):
        # Rotational sweep. An open quadrilateral profile also allows sloping bands.
        for i in range(n):
            t=a+(b-a)*i/n
            u=a+(b-a)*(i+1)/n
            def loop(h):
                return [(r*cos(h),r*sin(h),z) for r,z in ((lo,z0),(lo,z1),(hi,z1),(hi,z0))]
            self.loft([loop(t),loop(u)],c,tile,mat,False)
            if i==0 and b-a<tau-.0001:
                self.face(loop(t)[::-1],c,tile,mat)
            if i==n-1 and b-a<tau-.0001:
                self.face(loop(u),c,tile,mat)


def station(s):
    # Modular annular habitat ARK 04. The airlock faces an approaching pilot.
    s.m=base=rot(pi/2,'X')
    box,tube,spool,arc=s.box,s.tube,s.spool,s.arc
    # Central spine, torque rings and deepset iris.
    spool((0,0,0),[(2.8,-12.3),(3.6,-11.5),(3.6,-5.8),(5.3,-3.2),(5.3,3.8),(4.8,5),(4.8,8.5)],GUN,24,'plate')
    for r,z,h,c in [(3.95,-10,.75,ICE),(4.3,-8,.24,CYAN),(4.3,-7.5,.34,BRASS),
                     (6.1,-3.2,.95,PALE),(6.1,2.8,.99,ASH),(5.05,5.6,.25,BRASS)]:
        spool((0,0,z),[(r,-h/2),(r,h/2)],c,24)
    for r,h,z,c in [(4.42,.76,8.6,COAL),(4.57,.45,9.2,ICE),(4.3,.26,9.49,GUN),
                     (4.3,.24,9.8,CYAN),(4.48,.25,10.1,STEEL),(4.22,.15,10.34,NIGHT)]:
        arc(r-.55,r,z-h/2,z+h/2,0,tau,c,32)
    spool((0,0,0),[(3.95,8.45),(3.95,8.57)],NIGHT,32)
    for i in range(12):
        a=i*tau/12
        s.m=base@rot(a)
        box((0,4.83,6.19),(2.24,1.1,4.37),PEARL if i%3 else GOLD,'liner',bevel=.22)
        box((0,4.54,8.49),(1.55,1.15,.39),DEEP,'fins')
        box((0,4.81,8.73),(.9,.13,.13),CYAN if i%3 else AMBER)
        box((0,4.33,9.92),(.62,.63,1.22),COAL,'plate',bevel=.12)
        tube((0,4.33,10.5),(0,4.33,10.77),.19,BRASS,8)
        box((0,5.69,-.2),(2.74,1.4,4.59),ICE if i%2 else ASH,'plate')
        arc(2,3.97,8.6,8.71,.012,.505,ASH if i%2 else COAL,2,'plate')
        arc(1.67,1.82,8.58,8.75,.03,.49,CYAN,2)
    s.m=base
    spool((0,0,0),[(1.51,8.51),(1.32,8.75)],COAL,12,'fins')
    box((0,0,8.8),(1.89,.49,.06),ICE,'decal')
    # Six triangulated spokes with sheltered lift trunks.
    for i in range(6):
        s.m=base@rot(i*tau/6)
        box((0,13.6,0),(2.02,16,2.23),PALE,'liner')
        for side in (-1,1):
            x=side*1.32
            tube((x,5,1.31),(x,21,1.31),.195,STEEL,8)
            tube((x,5,-1.08),(x,21,-1.08),.17,BRONZE,6)
            tube((x*1.13,5,1.83),(x*1.97,20,1.83),.067,PEARL,5)
            for j in range(6):
                y=5+j*2.65
                tube((x,y,1.23 if j%2 else -1.13),(x,y+2.65,-1.13 if j%2 else 1.23),.127,GUN,5)
        for j in range(5):
            y=7.77+j*2.91
            box((0,y,1.34),(2.09,2.74,.82),ICE if j!=2 else GOLD,'plate')
            box((0,y,1.77),(1.35,1.27,.11),GUN,'fins')
            box((0,y+1,1.773),(1.61,.19,.121),CYAN)
            box((0,y+1.36,0),(3.18,.19,3.13),DEEP)
        for y in (7.3,18.88):
            box((0,y,.35),(4.4,2.9,4.15),PEARL,'liner',bevel=.42)
            box((0,y,2.47),(3.24,1.25,.26),INK,'fins')
            box((0,y+.92,2.53),(2.6,.28,.15),AMBER)
    s.m=base
    # Structural bands visible in the gaps between habitation sections.
    arc(21.58,24.87,-1.7,1.77,0,tau,DEEP,96,'liner')
    arc(20.19,21.65,-1.27,1.26,0,tau,COAL,96,'fins')
    arc(20.19,20.48,1.28,1.62,0,tau,BRASS,96)
    arc(25.07,25.59,-.69,.69,0,tau,STEEL,96)
    for i in range(18):
        t=tau*i/18
        s.m=base@rot(t)
        a,b=pi/2-.154,pi/2+.154
        arc(20.36,26.5,-2.53,2.51,a,b,PEARL if i%3 else PALE,5,'liner')
        arc(19.93,20.68,-1.8,2.71,a,b,NIGHT,5,'fins')
        arc(25.54,26.88,-1.85,2.68,a,b,GUN,5,'plate')
        arc(21.73,25.37,2.31,3.08,a+.009,b-.009,ICE,5,'plate')
        arc(24.81,25.18,3.079,3.16,a+.01,b-.01,RUST if i%3 else GOLD,5)
        arc(20.65,21.54,2.44,2.82,a+.004,b-.004,COAL,5)
        for j in range(8):
            arc(20.84,21.18,2.81,2.87,a+.008+j*.038,a+.034+j*.038,CYAN if i%3 else AMBER,1)
        # Modules and exposed supply pipes where the pressure hulls join.
        box((3.97,22.58,0),(.69,3.96,4.22),GUN,'liner')
        box((3.985,22.58,2.19),(.56,3.9,.16),GOLD,'hazard')
        for j in (-1,1):
            tube((3.56,22.46+j*.92,2.39),(4.55,22.46+j*.92,2.39),.11,STEEL,7)
            box((j*2.23,23.27,3.17),(1.68,2.15,.31),PALE,'fins',r=rot(-j*.098))
        arc(20.68,21.17,-2.713,-2.511,a+.009,b-.009,GUN,5)
        for j in range(4):
            arc(21.28,21.67,-2.697,-2.521,a+.009+.076*j,a+.068+.076*j,
                AMBER if i%3==0 else CYAN,1)
        box((0,23.41,-2.677),(5.99,2.836,.36),ASH,'liner')
        for j in (-1,1):
            box((j*1.864,23.32,-2.884),(2.058,2.04,.154),PEARL,'fins')
        box((0,23.467,-2.937),(1.121,2.11,.32),ICE,'plate')
        box((0,23.467,-3.116),(.597,1.977,.091),RUST)
        # Service rails on the dark side of each residential pressure pod.
        arc(26.818,27.022,-1.219,-.958,a+.018,b-.018,BRASS,5)
        arc(26.819,27.107,1.113,1.519,a+.011,b-.011,PALE,5)
        if i%3:
            box((0,23.07,3.23),(2.97,2.06,.36),PEARL,'liner',bevel=.13)
            box((0,23.02,3.46),(2.56,.75,.108),ICE,'decal')
        else:
            tower(s)
    # Buoyant panels wired in pairs at four distinct elevations.
    for i,t in enumerate((1,5,10,14)):
        s.m=base@rot(t*tau/18)
        box((0,26.25,0),(4.66,3.18,3.54),INK,'liner',bevel=.41)
        box((0,26.86,1.76),(3.33,1.79,.51),PEARL,'plate')
        for j in (-1,1):
            tube((j*1.2,26.2,0),(j*.27,38,0),.23,STEEL)
            tube((j*.89,26.2,-1.2),(j*.54,35.4,0),.12,BRASS)
        for j in (0,1):
            y=30.65+5.46*j
            tube((-6.75,y,-.27),(6.75,y,-.27),.26,DEEP,8)
            box((0,y,0),(2.39,1.51,1.39),PEARL,'plate')
            box((0,y,.75),(.8,.86,.21),BRASS)
            for side in (-1,1):
                m=s.m
                s.m=m@frame((side*6.33,y,0),rot(.11 if i%2 else -.23,'X'))
                box((0,0,0),(9.25,5.05,.19),ASH)
                box((0,0,0),(9.07,4.88,.25),'#445592','pv',2)
                for h in (-1.52,1.52):
                    box((h,0,0),(.064,4.99,.35),STEEL)
                box((side*4.61,2.4,0),(.29,.3,.26),AMBER)
                s.m=m
    # Deep-space dish and antenna arrays balance the ring silhouette.
    for i in (2,8,11,17):
        s.m=base@rot(tau*i/18)
        box((0,27.07,0),(3.5,2.39,3.15),STEEL,'liner')
        tube((0,27,0),(0,32.2,0),.77,COAL,10,'fins')
        box((0,30.3,0),(1.17,2.7,1.69),PEARL,'plate')
        dish=s.m@frame((0,32.3,0),rot(.68 if i%2 else -.44,'Y')@rot(-.59,'X'))
        s.m=dish
        spool((0,0,0),[(.26,-.4),(1.24,-.22),(2.34,.36),(2.38,.49),
                       (2.33,.54),(1.19,-.1),(.22,-.26)],ICE,16)
        for j in range(3):
            t=j*tau/3
            tube((1.86*cos(t),1.86*sin(t),.21),(0,0,1.59),.044,GUN,5)
        tube((0,0,1.54),(0,0,1.96),.24,BRASS)
        tube((0,0,1.96),(0,0,2.07),.16,CYAN)
    s.m=base


def tower(s):
    box,tube=s.box,s.tube
    box((0,23.18,3.87),(3.13,2.79,1.82),ASH,'plate',bevel=.27)
    box((0,23.18,5.25),(2.43,2.12,1.17),ICE,'liner')
    box((0,23.18,5.88),(2.98,2.49,.52),COAL,bevel=.23)
    box((0,23.18,6.28),(2.77,2.26,.23),PEARL,'plate')
    box((0,22.037,5.32),(1.95,.2,.34),CYAN)
    for i,x in enumerate((-.81,0,.83)):
        h=(8,10.4,9.12)[i]
        tube((x,23.14,6.28),(x,23.14,h),.09,STEEL)
        tube((x,23.14,h),(x,23.14,h+.34),.139,AMBER)


def drone(s):
    # Needle interceptor. Layered forward rakes, two counter-swept tail
    # stabilisers and separated weapon pods frame a single optical sensor.
    box,tube,spool,plate=s.box,s.tube,s.spool,s.plate
    front=rot(-pi/2,'X')
    rear=rot(pi/2,'X')
    spool((0,-.25,0),[(.25,-1.76),(.47,-1.5),(.51,-.43),(.69,.42),(.63,1.18),(.41,1.67)],COAL,12,'liner',r=front)
    # The sensor sits inside a tapered steel cage, visibly separate from
    # the surrounding black armour even at a shallow approach angle.
    for r,y,d,ink in [(.47,1.22,.28,GUN),(.45,1.48,.07,RED),(.43,1.55,.13,NIGHT),
                      (.365,1.68,.05,STEEL),(.306,1.73,.072,'#ff2609'),(.242,1.8,.095,RED),
                      (.135,1.895,.047,AMBER)]:
        spool((0,y,0),[(r,0),(r*.965,d)],ink,16,r=front)
    for i in range(8):
        s.m=rot(i*pi/4,'Y')
        box((0,1.41,.435),(.15,.58,.178),DEEP,'plate',bevel=.032)
        box((0,1.678,.482),(.082,.151,.051),RED)
    s.m=Matrix.Identity(4)
    for j in (-1,1):
        left=j
        def blade(points,lower,upper,ink,lip=.035,tile='plain',mat=None):
            plate([(left*x,y) for x,y in points],lower,upper,ink,tile,mat,lip)
        # Aggressive angular cheek guards around the forward array.
        s.m=rot(-j*.25,'Y')
        blade([(.32,1.27),(.18,.48),(.24,-.82),(.86,-1.26),(1.19,-.65),(.89,.78)],.13,.525,ASH,.105,'plate')
        blade([(.31,1.03),(.25,.24),(.44,-.72),(.79,-.91),(.88,-.56),(.74,.69)],.49,.577,COAL,.029,'liner')
        blade([(.43,1.02),(.68,.788),(.78,.24),(.59,.64)],.507,.59,RED,.01)
        blade([(.28,-.63),(.32,-1.06),(1.25,-1.88),(1.16,-1.05)],.143,.327,GUN,.055)
        s.m=Matrix.Identity(4)
        # Paired engines, radiators and aft-facing exhaust details.
        x=j*.73
        spool((x,0,-.04),[(.201,-.62),(.405,-.32),(.42,1.35),(.302,1.72)],GUN,10,'plate',r=rear)
        for r,y,d,ink in [(.37,1.28,.13,BRONZE),(.334,1.49,.17,COAL),(.322,1.67,.07,STEEL),
                          (.26,1.74,.035,RED),(.185,1.78,.056,AMBER)]:
            spool((x,-y,-.04),[(r,0),(r,d)],ink,10,r=rear)
        for i in range(5):
            box((j*.81,-.76-i*.116,.34),(.47,.074,.115),GUN,'plain',r=rot(-j*.29))
        # Fingers anchored at a wide armoured flying bridge.
        s.m=rot(j*.165,'Y')
        blade([(.5,.22),(.79,-1.37),(1.78,-1.82),(2.29,-1.04),(1.9,-.306)],-.13,.21,DEEP,.065,'plate')
        blade([(.71,-.23),(1.06,-1.06),(1.83,-1.54),(2.05,-.905)],.193,.24,INK,.019,'liner')
        tube((j*1.07,-.03,.12),(j*2.03,-.693,.118),.053,BRASS)
        tube((j*1.07,-.13,.194),(j*2.03,-.793,.194),.035,RED)
        # Scythe blades climb toward the nose. Bright edges help tracking
        # when the interceptor banks against an unlit hemisphere.
        s.m=s.m@frame((j*1.86,-.18,0),rot(j*.08,'Y')@rot(.087,'X'))
        blade([(-.42,-.72),(-.18,-1.94),(.23,-2.8),(.47,.61),(.16,2.81),(-.19,.65)],-.12,.167,COAL,.033,'plate')
        blade([(-.17,-.968),(.19,-1.37),(.279,.77),(.157,2.34),(-.21,.58)],.14,.273,ASH,.06,'liner')
        blade([(.15,2.67),(.16,1.68),(.41,.301),(.27,1.98)],.12,.183,RED,.009)
        blade([(.121,2.79),(.281,1.62),(.475,.521),(.437,.949)],-.115,-.09,RED,.008)
        blade([(.16,-1.85),(.422,-.69),(1.14,-2.71),(.476,-1.94)],-.073,.064,GUN,.035)
        blade([(.36,-1.27),(.442,-.97),(.98,-2.415)],.056,.084,RED,.003)
        for i in range(7):
            box((0,-.19-i*.135,.283),(.404,.072,.055),COAL,r=rot(j*.132))
        box((-.205*j,-.11,-.107),(.21,1.09,.28),NIGHT,'fins',bevel=.04)
        tube((-.2*j,.12,-.14),(-.2*j,1.18,-.14),.088,STEEL,8)
        tube((-.2*j,1.09,-.14),(-.2*j,1.28,-.14),.067,RED,8)
        for n in range(4):
            tube((-.2*j,.46+n*.141,-.14),(-.2*j,.512+n*.141,-.14),.104,GUN,8)
        for u in (-.176,.182):
            box((u,-.631,.294),(.038,1.178,.047),STEEL)
        box((j*.069,.91,.271),(.236,.168,.028),RUST)
        # Tall, canted directional fins.
        s.m=frame((j*.62,-1.12,.21),rot(j*.624,'Y')@rot(pi/2,'Y'))
        plate([(.1,.64),(-.034,-.74),(-1.054,-1.3),(-.916,-.64)],-.067,.069,DEEP,'plate',lip=.022)
        box((-.63,-.705,0),(.119,.564,.155),RED,r=rot(j*.11))
    s.m=Matrix.Identity(4)
    plate([(-.1,1.129),(-.357,.25),(-.232,-1),(.232,-1),(.357,.25),(.1,1.129)],.42,.677,NIGHT,'plate',lip=.106)
    plate([(-.174,.444),(0,1.086),(.174,.444),(0,-.67)],.666,.739,'#74182b','plain',2,.023)
    box((0,.24,.738),(.036,.782,.027),RED)
    for i in range(4):
        box((0,-.525-i*.117,.694),(.466,.069,.05),STEEL)
    spool((0,-1.76,0),[(.391,0),(.28,.37)],DEEP,12,'plate',r=rear)
    tube((0,-2.12,0),(0,-2.24,0),.186,RED,12)


def cargo(s):
    # Octagonal cryogenic freight case with corner bumpers, side rails,
    # clamp teeth and four opposed utility latches.
    box,tube,spool=s.box,s.tube,s.spool
    axis=rot(pi/2,'Y')
    spool((0,0,0),[(1.44,-1.97),(1.66,-1.72),(1.66,1.72),(1.44,1.97)],DEEP,8,'plate',r=axis@rot(pi/8))
    for side in (-1,1):
        s.m=rot(0 if side==1 else pi)
        spool((1.72,0,0),[(1.67,0),(1.67,.172),(1.473,.286)],ASH,8,'plate',r=axis@rot(pi/8))
        for r,x,h,c in [(1.33,1.964,.054,GOLD),(.89,2.019,.045,COAL),(.73,2.069,.106,STEEL),
                          (.621,2.16,.045,CYAN),(.48,2.21,.064,NIGHT)]:
            spool((x,0,0),[(r,0),(r,h)],c,8,'fins' if c==GOLD else 'plain',r=axis@rot(pi/8))
        box((2.29,0,0),(.07,.39,.20),CYAN)
    for i in range(8):
        s.m=rot(i*pi/4,'X')
        alt=i%2
        box((0,0,1.51),(3.53,1.162,.19),GOLD if alt else '#eca822','plate',bevel=.1)
        box((0,0,1.625),(2.19,.947,.172),COAL,'fins',bevel=.096)
        if alt:
            for j in range(6):
                box((-.82+.327*j,0,1.717),(.126,.876,.13),RUST)
        else:
            box((0,0,1.707),(1.87,.65,.054),ICE,'decal')
            for j in (-1,1):
                box((0,j*.418,1.727),(1.79,.064,.06),CYAN)
        for j in (-1,1):
            for y in (-.39,.39):
                spool((j*1.22,y,1.77),[(.079,0),(.063,.064)],COAL,6)
                box((j*1.22,y,1.832),(.077,.021,.015),STEEL)
            box((1.22*j,0,1.673),(.203,1.166,.196),STEEL)
            box((1.513*j,0,1.644),(1.096,.317,.095),GOLD,'hazard',r=rot(pi/2))
            box((1.79*j,0,1.587),(.326,1.167,.284),DEEP,'plate',bevel=.078)
            box((.964*j,0,1.756),(.119,.681,.122),PALE)
            for y in (-.276,.281):
                tube((j*.962,y,1.773),(j*1.048,y,1.879),.049,GUN)
            tube((j*1.048,-.281,1.879),(j*1.048,.281,1.879),.039,BRASS)
            box((1.824*j,0,1.734),(.193,.728,.034),CYAN if not alt else GOLD)
        tube((-1.929,.656,1.569),(1.931,.656,1.569),.094,GUN,7)
        for j in (-1,1):
            tube((1.66*j,.656,1.569),(1.971*j,.656,1.569),.142,NIGHT,8)


def beacon(s):
    # Crew escape module, thermal bell at the stern and triple rescue
    # markings. The broad amber strobe distinguishes it from cargo.
    box,arc,spool,tube=s.box,s.arc,s.spool,s.tube
    s.m=base=rot(-pi/2,'X')
    spool((0,0,0),[(1.23,-2.36),(1.61,-2.021),(1.66,-1.64),(1.46,.86),(.93,1.67),
                   (.752,1.86),(.71,2.01)],PEARL,24,'plate')
    for r,z,h,c in [(1.34,-2.5,.21,COAL),(1.62,-2.12,.15,BLUE),(1.718,-1.859,.15,NIGHT),
                    (1.71,-1.69,.147,AMBER),(1.69,-1.44,.214,BLUE),(1.645,-1.16,.123,ASH),
                    (1.54,.41,.218,BLUE),(1.496,.729,.15,COAL),(.915,1.754,.149,BRASS)]:
        spool((0,0,z),[(r*.977,-h*.5),(r,-h*.34),(r,h*.42),(r*.977,h*.5)],c,24)
    for i in range(8):
        s.m=base@rot(i*pi/4)
        m=s.m
        s.m=m@frame((0,1.557,-.312),rot(.078,'X'))
        box((0,0,0),(1.056,.22,1.32),ICE if i%2 else BLUE,'plate',bevel=.036)
        if i%2:
            box((0,.127,0),(.79,.069,1.13),PEARL,'liner')
            box((0,.169,0),(.635,.038,.22),RUST)
            box((0,.173,0),(.22,.046,.636),RUST)
        else:
            box((0,.168,0),(.762,.16,.924),NIGHT,'plate',bevel=.061)
            box((0,.274,0),(.614,.077,.742),'#174375','plain',2,bevel=.062)
            box((0,.211,-.492),(.53,.064,.064),AMBER)
        if i%2:
            box((0,.212,.428),(.561,.046,.171),ICE,'decal',r=rot(-pi/2,'X'))
        else:
            for j in (-1,1):
                box((j*.326,.298,0),(.056,.042,.756),STEEL)
                box((0,.297,j*.31),(.622,.04,.034),GUN)
        s.m=m
        tube((.618,1.571,-1.779),(.546,1.375,.956),.077,STEEL)
        tube((.617,1.571,-1.724),(.603,1.513,-.996),.116,BRASS)
        s.m=m@frame((0,1.176,1.248),rot(.57,'X'))
        box((0,0,0),(.724,.222,.798),BLUE if i%2 else PALE,'liner',bevel=.04)
        box((0,.117,0),(.54,.067,.421),COAL,'fins')
        box((0,.162,.27),(.49,.057,.081),AMBER)
        s.m=m
        box((0,1.437,-1.986),(.796,.467,.663),DEEP,'plate',bevel=.14)
        for j in (-1,1):
            spool((j*.188,1.47,-2.251),[(.169,-.125),(.126,.036)],STEEL,8)
            tube((j*.188,1.47,-2.361),(j*.188,1.47,-2.413),.105,NIGHT)
        if not i%2:
            box((0,.915,-2.27),(.81,.284,.861),ASH,'fins',bevel=.081)
            box((0,.93,-2.718),(.62,.171,.081),AMBER)
    s.m=base
    for r,z,d,c in [(.86,1.87,.14,STEEL),(.715,2,.124,COAL),(.691,2.12,.277,AMBER),
                    (.723,2.399,.059,BRASS),(.514,2.46,.193,AMBER),(.902,-2.593,.096,PEARL),
                    (.674,-2.71,.141,COAL),(.56,-2.764,.064,AMBER)]:
        spool((0,0,z),[(r,0),(r,d)],c,16)
    for j in range(6):
        s.m=base@rot(j*tau/6)
        tube((0,.678,1.83),(0,.679,2.426),.049,STEEL,6)
    s.m=base
    box((0,0,-2.818),(.574,.177,.13),ICE)
    box((0,0,-2.821),(.177,.574,.13),ICE)


def boss(s):
    # VAULT. A split prow around a magnetically suspended reactor ring.
    # The silhouette and glowing bore should remain legible nose-on.
    box,tube,arc,plate,spool=s.box,s.tube,s.arc,s.plate,s.spool
    front=rot(-pi/2,'X')
    rear=rot(pi/2,'X')
    shroud='#222432'
    shell='#787589'
    oxide='#7e2533'
    ribs='#403c53'
    spool((0,-3,0),[(1.54,-3.12),(2.28,-2.17),(2.56,.46),(2.67,2.51),(2.23,4.35),(1.88,5.48)],
          shroud,16,'liner',r=front)
    # The accelerator iris. Exposed red generator segments break up as
    # viewing angle changes; the aft face has a similar engine cluster.
    s.m=front
    for r,z,h,c in [(2.15,2.12,.53,ASH),(2.02,2.68,.17,RED),(2.03,2.95,.44,ribs),
                    (1.96,3.34,.25,STEEL),(1.74,3.57,.11,RED),(1.55,3.68,.18,NIGHT)]:
        arc(r-.32,r,z-h/2,z+h/2,0,tau,c,32)
    for r,z,h,c in [(1.66,2.46,.22,COAL),(1.24,2.66,.09,RED),(.94,2.72,.12,oxide),
                    (.77,2.81,.23,RED),(.42,3.04,.19,AMBER)]:
        spool((0,0,z),[(r,0),(r*.88,h)],c,24,'fins')
    for j in range(12):
        s.m=front@rot(j*tau/12)
        box((0,2.187,1.61),(1.03,.76,3.45),shell if j%2 else GUN,'liner',bevel=.197)
        box((0,2.32,3.21),(.93,.74,1.11),ribs,'plate',bevel=.17)
        box((0,2.36,3.808),(.62,.14,.14),RED)
        tube((0,2.71,.84),(0,2.71,2.64),.13,BRONZE,8)
        box((0,1.99,3.57),(.35,.53,.73),COAL,'plate',bevel=.107)
    s.m=Matrix.Identity(4)
    # Rear cone, central vector jet, and dorsal communications bridge.
    for radius,depth,h,c in [(1.55,5.9,.56,NIGHT),(1.26,6.46,.166,STEEL),(1.23,6.67,.51,COAL),
                            (1.04,7.22,.17,RED),(.71,7.415,.142,AMBER)]:
        spool((0,-depth,0),[(radius,0),(radius*.91,h)],c,16,'liner',r=rear)
    plate([(-.27,2.16),(-1.166,-.37),(-1.57,-3.8),(0,-5.795),(1.57,-3.8),(1.166,-.37),(.27,2.16)],
          1.53,2.91,GUN,'plate',lip=.39)
    plate([(-.17,1.16),(-.889,-.94),(-.922,-3.42),(0,-4.731),(.922,-3.42),(.889,-.94),(.17,1.16)],
          2.84,3.49,shroud,'liner',lip=.28)
    plate([(-.751,-1.93),(0,.59),(.751,-1.93),(0,-2.18)],3.477,3.54,'#9e2635','plate',2,.026)
    for i in range(5):
        box((0,-2.44-i*.226,3.52),(1.433-i*.135,.145,.163),ASH if i%2 else oxide)
    for side in (-1,1):
        x=side
        def rake(points,lower,upper,color,lip=.071,tile='plain'):
            plate([(x*u,v) for u,v in points],lower,upper,color,tile,lip=lip)
        s.m=rot(x*.108,'Y')
        # The broad centre plates are deliberately separated by shadow cuts.
        rake([(1.3,1.81),(2.7,3.43),(5.34,.48),(6.46,-3.71),(4.17,-5.94),(1.5,-4.25)],
             -1.31,1.77,ribs,.361,'liner')
        rake([(1.92,1.92),(2.68,2.63),(4.96,.15),(5.48,-3.31),(4.37,-4.71),(1.938,-3.48)],
             1.63,2.14,shell,.23,'plate')
        rake([(2.11,2.28),(2.433,1.82),(2.65,-2.678),(1.633,-3.983)],
             1.932,2.234,GUN,.121,'fins')
        rake([(2.26,.4),(2.41,.27),(2.54,-2.361),(2.14,-2.722)],2.219,2.264,RED,.014)
        # Turret and paired rail emitters, mirrored on each shoulder.
        for r,z,h,c in [(1.03,2.031,.31,NIGHT),(.912,2.31,.16,RED),(.883,2.47,.43,DEEP),(.72,2.91,.18,ASH)]:
            spool((x*3.749,-1.668,z),[(r,0),(r*.9,h)],c,12,'plate')
        for dy in (-1,1):
            u=x*3.749+dy*.33
            tube((u,-1.63,2.85),(u,.63,2.85),.158,NIGHT,8)
            tube((u,-.18,2.85),(u,.592,2.85),.195,ASH,8)
            tube((u,.632,2.85),(u,.74,2.85),.113,RED,8)
        # Longitudinal drive pods.
        x1=3.92*x
        spool((x1,0,0),[(.99,2.47),(1.394,3.92),(1.417,5.8),(1.227,6.37)],STEEL,12,'liner',r=rear)
        for r,y,d,c in [(1.46,4.75,.72,DEEP),(1.389,5.56,.36,oxide),(1.32,6.14,.25,GUN),
                        (1.27,6.42,.174,RED),(1.229,6.62,.49,NIGHT),(.951,7.144,.14,RED),
                        (.679,7.27,.17,AMBER)]:
            spool((x1,-y,0),[(r,0),(r,d)],c,12,'plate',r=rear)
        for j in range(4):
            box((x1,-4.13-j*.47,1.313),(1.628,.216,.273),ASH,r=rot(.19*x))
        # Outboard assault wings. Long teeth bracket a second set of
        # radiator petals, each joined to the reactor by two live conduits.
        s.m=rot(-x*.174,'Y')
        rake([(3.1,1.94),(5.56,2.96),(8.042,1.14),(7.648,-3.145),(6.228,-5.21),(3.4,-2.51)],
             -.99,.725,GUN,.284,'liner')
        rake([(4.53,1.01),(5.762,1.93),(7.416,.87),(7.322,-3.51),(6.137,-4.24),(4.011,-2.24)],
             .648,.978,shroud,.133,'plate')
        for j in range(5):
            box((x*(5.84+j*.074),.273-j*.417,1.101),(1.737,.229,.288),oxide if j==0 else ASH,r=rot(x*.273))
        for z,c in ((-.89,RED),(.91,BRONZE)):
            tube((x*3.92,1.32,z),(x*6.63,2.156,z),.143,c,8)
        for u,v in [(3.92,1.32),(6.63,2.156)]:
            box((x*u,v,0),(.61,.65,2.12),GUN,'plate',bevel=.133)
            box((x*u,v,1.078),(.348,.374,.116),RUST)
        # Swept inner and outer fins extend the outline in the axial view.
        s.m=frame((x*5.82,-2.52,.58),rot(-x*.423,'Y')@rot(pi/2,'Y'))
        plate([(0,.83),(-.167,-.67),(-2.81,-2.6),(-2.46,-.94)],-.124,.198,GUN,'plate',lip=.07)
        plate([(-1.86,-.54),(-2.42,-.954),(-2.49,-2.168),(-2.06,-1.83)],-.167,.217,oxide,lip=.07)
        s.m=rot(x*.066,'Y')
        rake([(4.63,1.11),(4.31,2.32),(5.58,5.34),(6.22,7.64),(7.29,2.91),(6.99,-.67)],
             -.472,1.136,shroud,.334,'liner')
        rake([(4.664,2.65),(4.874,2.34),(6.299,5.413),(6.2,7.42),(5.54,5.07)],
             1.019,1.221,RED,.093)
        rake([(5.02,2.97),(5.867,1.64),(6.998,1.37),(6.276,6.007),(5.946,5.31)],
             1.127,1.379,shell,.113,'plate')
        rake([(6.734,1.88),(7.79,3.39),(9.93,1.067),(9.11,-2.514),(7.79,-5.616),(6.364,-1.821)],
             -1.276,.884,GUN,.272,'plate')
        rake([(7.395,1.25),(7.959,2.599),(9.479,.877),(8.919,-2.11),(7.973,-3.497),(7.026,-1.415)],
             .827,1.166,ribs,.172,'liner')
        rake([(7.371,.788),(7.871,1.986),(8.812,.785),(7.972,.233)],1.147,1.247,oxide,.032)
        rake([(8.111,2.55),(9.792,1.023),(9.602,.27),(9.044,.857)],
             .75,.967,RED,.073)
        rake([(7.271,-2.72),(7.631,-3.782),(7.829,-5.49),(7.098,-4.32)],.11,.72,RED,.182)
        for j in range(5):
            box(((7.821+j*.11)*x,-.21-j*.42,1.196),(1.285,.267,.179),ASH if j%2 else DEEP,r=rot(-x*.35))
        # Aft strake and bright outer running lights.
        s.m=Matrix.Identity(4)
        tube((x*7.445,-2.44,-.61),(x*6.94,-5.94,-.8),.334,COAL)
        tube((x*6.94,-5.94,-.8),(x*6.87,-6.74,-.852),.181,RED)
        for j in range(3):
            u=x*(2.907+j*.731)
            tube((u,1.42,-.67),(u,3.57-j*.368,-.67),.221,ASH)
            tube((u,3.57-j*.368,-.67),(u,3.696-j*.368,-.67),.194,RED)
    s.m=Matrix.Identity(4)


def render(name,obj):
    scene=bpy.context.scene
    scene.render.engine='CYCLES'
    scene.cycles.samples=5
    scene.cycles.use_denoising=True
    scene.cycles.max_bounces=3
    scene.render.resolution_x=1000
    scene.render.resolution_y=780
    scene.render.resolution_percentage=100
    scene.view_settings.view_transform='Filmic'
    scene.view_settings.look='Medium High Contrast'
    scene.world=bpy.data.worlds.new('Test bay')
    scene.world.color=(.029,.046,.077)
    camera=bpy.data.cameras.new('Camera')
    cam=bpy.data.objects.new('Camera',camera)
    bpy.context.collection.objects.link(cam)
    scene.camera=cam
    camera.type='ORTHO'
    camera.ortho_scale=max(obj.dimensions)*1.37
    cam.location=Vector((.45,1 if name in ('drone','boss') else -1,.24 if name=='station' else .67))*100
    cam.rotation_euler=(-cam.location).to_track_quat('-Z','Y').to_euler()
    for pos,energy,tint in (
        ((4,-7,6),5,(1,.86,.68)),
        ((-3,3,4),6,(.4,.74,1)),
        ((-6,-3,1),2,(.81,.93,1)),
    ):
        light=bpy.data.lights.new('Sun','SUN')
        light.energy=energy
        light.color=tint
        light.angle=.1
        l=bpy.data.objects.new('Sun',light)
        bpy.context.collection.objects.link(l)
        l.rotation_euler=(-Vector(pos)).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath=str(job.work/(name+'.png'))
    bpy.ops.render.render(write_still=True)


def write(name):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if 'io_scene_gltf2' not in bpy.context.preferences.addons:
        bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
    shape=Shape()
    globals()[name](shape)
    obj=shape.save(name)
    bpy.context.view_layer.update()
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(job.work/(name+'.blend')),compress=True)
    target=PUBLIC/(name+'.glb')
    result=bpy.ops.export_scene.gltf(filepath=str(target),export_format='GLB',export_yup=True,
                                      export_normals=True,export_texcoords=True,export_colors=True,
                                      export_materials='EXPORT',export_animations=False,
                                      export_lights=False,export_cameras=False)
    if 'FINISHED' not in result:
        raise RuntimeError('glTF export failed for '+name)
    if not job.raw:
        compact(target)
    tris=sum(len(f)-2 for f in shape.faces)
    print('Ready', name, tris, 'triangles', tuple(round(d,2) for d in obj.dimensions), target.stat().st_size,flush=True)
    if job.preview:
        render(name,obj)


if __name__=='__main__':
    PUBLIC.mkdir(parents=True,exist_ok=True)
    job.work.mkdir(parents=True,exist_ok=True)
    for asset in job.assets or ['station','drone','beacon','cargo','boss']:
        write(asset)
