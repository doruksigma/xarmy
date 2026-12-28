"""Ballfront • Dawn in the Alps. Original miniature environment, Blender 3.6.
Run blender -b -t 4 -P dawn.py [-- draft]. Everything is generated locally.
The web build uses the Cycles colour pass for the distant scenery and renders
the animated foreground (flags, vehicles and characters) in Three.
"""
from pathlib import Path
import sys
from math import atan, atan2, cos, pi, sin, exp, sqrt
from random import Random

import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).resolve().parent
DRAFT = 'draft' in sys.argv
OUT = HERE / 'output'
OUT.mkdir(exist_ok=True)
rng = Random(1936)
rand = rng.uniform
np.random.seed(1936)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.name = 'Dawn at the pass'
scene.render.engine = 'CYCLES'
scene.cycles.samples = 2 if DRAFT else 10
scene.cycles.use_denoising = False
scene.cycles.max_bounces = 0
scene.cycles.use_adaptive_sampling = True
scene.cycles.adaptive_threshold = .05
scene.render.resolution_x = 1280 if DRAFT else 2880
scene.render.resolution_y = scene.render.resolution_x // 2
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'Standard'
scene.render.image_settings.file_format = 'PNG'
scene.render.dither_intensity = .95
scene.world = bpy.data.worlds.new('Northern sky')
scene.world.use_nodes = True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value=(.48,.63,.83,1)
scene.world.cycles.sampling_method = 'NONE'
bpy.context.preferences.filepaths.save_version = 0

def make(name, data):
    item = bpy.data.objects.new(name, data)
    scene.collection.objects.link(item)
    return item

cam = scene.camera = make('Vista • 23 mm', bpy.data.cameras.new('Plate camera'))
cam.location = (0,0,18)
tilt = .083
cam.rotation_euler.x = pi/2-tilt
cam.data.lens = 22.5
cam.data.clip_end = 6200
sun = make('Amber sun',bpy.data.lights.new('Sun • morning','SUN'))
sun.rotation_euler=Vector((-.56,-.89,-.34)).to_track_quat('-Z','Y').to_euler()
sun.data.energy=6.5
sun.data.angle=.075
sun.data.color=(1,.61,.29)

def noise(x,y,seed=0):
    v = np.random.RandomState(seed).rand(256,256).astype('f')
    i,j=np.floor(x).astype('i'),np.floor(y).astype('i')
    fx,fy=x-i,y-j
    fx*=fx*(3-2*fx)
    fy*=fy*(3-2*fy)
    a,b,c,d=i%256,j%256,(i+1)%256,(j+1)%256
    return (v[b,a]*(1-fx)+v[b,c]*fx)*(1-fy)+(v[d,a]*(1-fx)+v[d,c]*fx)*fy

def fbm(x,y,layers=6,seed=1):
    out=0.
    for i in range(layers):
        out+=(noise(x,y,i+seed)-.5)*.52**i
        x,y=1.94*x-.57*y,.57*x+1.94*y
    return out

sat=lambda x:np.clip(x,0,1)
def ease(x):
    x=sat(x)
    return x*x*(3-2*x)

def mix(a,b,t):
    t=np.expand_dims(t,-1)
    return a*(1-t)+b*t

def linear(hexcolor):
    return tuple((int(hexcolor[i:i+2],16)/255)**2.2 for i in (0,2,4))
def scale(col,k):
    return tuple(c*k for c in col)

def sky():
    # Procedural wind-shaped cloud layers. Project rays to two cloud decks,
    # then integrate the illuminated contours along the rising sun vector.
    w=1536 if DRAFT else 3072
    h=w//2
    art=bpy.data.images.new('Aurora • painted sky',width=w,height=h,float_buffer=True)
    buf=np.ones((h,w,4),'f')
    for j in range(0,h,64):
        y,x=np.mgrid[j:j+64,:w].astype('f')
        x=(x+.5)/w
        y=1-(y+.5)/h
        dist=np.sqrt(((x-.646)*2)**2+(y-.189)**2)
        sky=mix(linear('234766'),linear('82b0c6'),ease((y+.09)*3.05))
        sky=mix(sky,linear('ffbf80'),ease((y-.09)*4.3))
        sky+=np.exp(-dist[:,:,None]*5.3)*np.array([1.31,.49,.13])
        for k in (0,1):
            alt=np.maximum(.030,.385-y)
            u=(x-.5)*2/(alt+.13)
            v=.58/(alt+.12)
            u=u*2.3+75*k
            v=v*1.4+7.3*k
            field=fbm(u,v,7,149)
            n=field+.23*fbm(u*5,v*4,4)
            amp=ease((n+.04-.17*k)*5.)*ease((.385-y)*26)
            q=n-.16*noise(6*u,6*v)
            light=sat(.47-.8*q+(.646-x)*3-np.gradient(field,axis=0)*34)
            dark=mix(linear('37445e'),linear('ba7770'),ease((y-.03)*3.6))
            glow=mix(linear('f5b489'),linear('fff4b6'),sat(.38-dist))
            cloud=mix(dark,glow,light**2.6)
            cloud+=np.exp(-dist[:,:,None]*5.)*np.array([.88,.23,.035])
            sky=mix(sky,cloud,amp*(.69+.26*k))
        tau=np.arctan2(y-.189,(x-.646)*2)
        rays=fbm(np.cos(tau)*9,np.sin(tau)*9,4)
        light=np.exp(-dist*17)*1.13+np.exp(-dist*6)*(.32+.25*rays)
        sky+=light[:,:,None]*np.array([1,.73,.36])
        sky=mix(sky,np.array([2,2,1.6]),ease((.029-dist)/.003))
        buf[j:j+64,:,:3]=sky
    art.pixels.foreach_set(buf.ravel())
    art.pack()
    # The sky is painted onto a far plane so it does not affect exposure.
    material=bpy.data.materials.new('Cloud atlas')
    material.use_nodes=True
    nt=material.node_tree
    win=nt.nodes.new('ShaderNodeTexCoord')
    tex=nt.nodes.new('ShaderNodeTexImage')
    tex.image=art
    nt.links.new(win.outputs['Window'],tex.inputs['Vector'])
    em=nt.nodes.new('ShaderNodeEmission')
    nt.links.new(tex.outputs['Color'],em.inputs[0])
    nt.links.new(em.outputs[0],nt.nodes.get('Material Output').inputs[0])
    mesh=bpy.data.meshes.new('Cloud veil')
    mesh.from_pydata([(-3600,3400,-3200),(3600,3400,-3200),(3600,3400,2800),(-3600,3400,2800)],[],[(0,1,2,3)])
    plane=make('Eastern skies',mesh)
    plane.visible_camera=True
    plane.visible_shadow=plane.visible_diffuse=plane.visible_glossy=False
    mesh.materials.append(material)

def surface():
    # Vertex paint and atmospheric scattering stay editable in the .blend.
    mat=bpy.data.materials.new('Oil pigments · atmospheric perspective')
    mat.use_nodes=True
    nt=mat.node_tree
    out=nt.nodes.get('Material Output')
    bs=nt.nodes.new('ShaderNodeBsdfDiffuse')
    emit=nt.nodes.new('ShaderNodeEmission')
    add=nt.nodes.new('ShaderNodeAddShader')
    for name,shader in [('Pigment',bs),('Air',emit)]:
        a=nt.nodes.new('ShaderNodeVertexColor')
        a.layer_name=name
        nt.links.new(a.outputs['Color'],shader.inputs[0])
    nt.links.new(bs.outputs[0],add.inputs[0])
    nt.links.new(emit.outputs[0],add.inputs[1])
    nt.links.new(add.outputs[0],out.inputs[0])
    mat.cycles.emission_sampling='NONE'
    return mat

def geo(name,pts,faces,color,fog=1):
    pts=np.asarray(pts,'f').reshape(-1,3)
    faces=np.asarray(faces,'i').reshape(-1,3)
    mesh=bpy.data.meshes.new(name)
    mesh.vertices.add(len(pts))
    mesh.vertices.foreach_set('co',pts.ravel())
    mesh.loops.add(faces.size)
    mesh.loops.foreach_set('vertex_index',faces.ravel())
    mesh.polygons.add(len(faces))
    mesh.polygons.foreach_set('loop_start',np.arange(0,faces.size,3,dtype='i'))
    mesh.polygons.foreach_set('loop_total',np.full(len(faces),3,dtype='i'))
    mesh.update(calc_edges=True)
    obj=make(name,mesh)
    x,d,z=pts.T
    col=np.broadcast_to(np.asarray(color,'f'),(len(pts),3))
    a=1-np.exp(-np.maximum(d-9,0)*.0022*fog)
    low=ease((54-z)/44)
    glow=np.exp(-np.abs(x/d-.233)*5.6)
    air=mix(linear('4a6688'),linear('c29283'),sat(.1*low+.56*glow+.3*a))
    air+=(glow*(.16+.68*low))[:,None]*np.array([1,.57,.22])
    mist=sat(a+low*ease((d-28)/120)*.26)
    pigment=col*(1-mist[:,None])**1.56
    air=air*mist[:,None]+col*np.array([.43,.54,.72])*(1-mist[:,None])*.86
    flare=(.04*glow**3*sat((d-8)/15))[:,None]
    air+=flare*np.array([1,.39,.085])
    for layer,rgb in [('Pigment',pigment),('Air',air)]:
        buf=np.ones((len(pts),4),'f')
        buf[:,:3]=rgb
        a=mesh.color_attributes.new(layer,'FLOAT_COLOR','POINT')
        a.data.foreach_set('color',buf.ravel())
    mesh.materials.append(PAINT)
    return obj

def grid(name,x,y,z,c,fog=1):
    pts=np.stack([x,y,z],-1).reshape(-1,3)
    ind=np.arange(x.size,dtype='i').reshape(x.shape)[:-1,:-1].ravel()
    k=x.shape[1]
    f=np.stack((ind,ind+1,ind+k,ind+1,ind+k+1,ind+k),axis=-1)
    return geo(name,pts,f,c.reshape(-1,3),fog)

def ranges():
    for n,(depth,upper,lower,width,fog) in enumerate([(1080,210,94,1950,.48),(635,130,38,1150,.6),(315,47,11,575,1.1),(170,22,4,324,1.3)]):
        m=570 if DRAFT else 950
        a,b=np.mgrid[-.19:.27:m//4*1j,-.5:.5:m*1j].astype('f')
        x=b*width
        y=depth*(1+a)
        u=b*10.5+n*13
        v=a*6
        crag=fbm(u,v,8,12+n*41)
        ridge=1.-abs(fbm(u*2.46,v*2.46,7,4+n*53))
        h=crag*.63+ridge*.5+.27
        h*=1.-.54*np.exp(-((b-.132)/.079)**2)
        h*=1.-.83*sat(np.abs(a-.053)*5.)
        z=lower+upper*h+18*(1-n/2.)
        z+=upper*.022*fbm(58*u,29*v)
        z[0,:]=-5
        dy,dx=np.gradient(z,y[1,0]-y[0,0],x[0,1]-x[0,0])
        if n<2:
            stone=mix(linear('333749'),linear('8e7c76'),sat(ridge+crag-.3))
            snow=ease((z/depth-(.151+n*.022))*14. - .69*np.hypot(dx,dy)+.32+fbm(16*u,9*v))
            c=mix(stone,linear('d8dde4'),snow)
        else:
            c=mix(linear('173739'),linear('728064'),sat(.34+crag+fbm(18*u,14*v)*.6))
        grid('Alpine range %02d'%n,x,y,z,c,fog)

class Paintbox:
    def __init__(self):
        self.v,self.f,self.c=[],[],[]
    def add(self,vs,fs,color):
        base=len(self.v)
        self.v.extend(vs)
        self.f.extend([(a+base,b+base,c+base) for a,b,c in fs])
        self.c.extend([color]*len(vs))
    def box(self,x,y,z,w,d,h,c):
        pts=[(x+s*w/2,y+t*d/2,z+b*h) for b in (0,1) for s,t in [(-1,-1),(1,-1),(1,1),(-1,1)]]
        self.add(pts,[(0,2,1),(2,0,3),(4,5,6),(6,7,4)]+[(i,(i+1)%4,(i+1)%4+4) for i in range(4)]+[(i,(i+1)%4+4,i+4) for i in range(4)],c)
    def spire(self,x,y,z,r,h,c,k=8):
        v=[(x+cos(a*2*pi/k)*r,y+sin(a*2*pi/k)*r,z) for a in range(k)]
        self.add(v+[(x,y,z+h)],[(i,(i+1)%k,k) for i in range(k)],c)
    def tree(self,x,y,z,h,far=False):
        w=h*rand(.13,.22)
        tint=rand(.55,1.25)
        if not far:self.box(x,y,z,.016*h,.016*h,.977*h,linear('402822'))
        if not far and y<30:
            # Split boughs with serrated edges. Thin silhouettes against the lake.
            for i in range(17):
                t=i/17
                for j in range(8):
                    a=2*pi*(j/8+t*3.1)+rand(-.17,.17)
                    l=w*rand(.67,1.21)*(1-t)**.68
                    base=z+(.18+t*.81+rand(-.016,.016))*h
                    c=scale(linear('365943'),tint*(.47+t*.8)*rand(.75,1.17))
                    v=[(x,y,base+h*(.09-t*.044)),(x,y,base)]
                    for k in range(11):
                        d=a+.102*(k-5)
                        radius=l*(1-.11*abs(k-5))*rand(.79,1.1)
                        v.append((x+radius*cos(d),y+radius*sin(d),base+rand(-.19,.02)*l))
                    self.add(v,[(0,k,k+1) for k in range(2,12)]+[(1,k+1,k) for k in range(2,12)],c)
            return
        for i in range(3 if far else 6):
            t=i/(3 if far else 6)
            length=w*(1.-t*.85)
            c=scale(linear('20433b'),tint*(.51+.94*t))
            if far:
                self.spire(x,y,z+(.12+t*.68)*h,length,(.51-.2*t)*h,c,5)
                continue
            for j in range(7):
                a=2*pi*j/7+rand(-.3,.3)
                l=length*rand(.66,1.23)
                top=z+(.56+t*.49)*h
                base=z+(.105+t*.818+rand(-.038,.04))*h
                p=[(x,y,top),(x,y,base+.066*h)]
                for f in range(7):
                    d=a+.24*(f-3)
                    radius=l*(1-abs(f-3)*.10)*rand(.72,1.09)
                    p.append((x+radius*cos(d),y+radius*sin(d),base+rand(-.036,.031)*h))
                self.add(p,[(0,k,k+1) for k in range(2,8)]+[(1,k+1,k) for k in range(2,8)],scale(c,rand(.67,1.24)))
    def build(self,name,fog=1):
        return geo(name,self.v,self.f,self.c,fog)

def valley():
    # The gorge opens up around a lake. Build three receding bands of firs.
    for k,(d,bottom,height,offset) in enumerate([(128,3,28,.12),(77,-2,23,.26),(40,-8,24,.16)]):
        def altitude(x,y):
            u=x/d
            h=.095+ease((abs(u-offset)-.11)*1.6)
            wiggle=.25*fbm(u*5,y/d*6,6,111+k)
            return bottom+(h+wiggle)*height*ease((y/d-.66)*3.)-8*sat((.96-y/d)*2)
        a,b=np.mgrid[.55:1.18:112j,-1.25:1.25:562j].astype('f')
        x,y=b*d,a*d
        z=altitude(x,y)
        tone=sat(.47+fbm(x/d*15,y/d*9,5,812+k))
        ink=mix(linear('193837'),linear('797146'),tone)
        grid('Lake bank %d'%k,x,y,z,ink,1.62)
        trees=Paintbox()
        points=np.random.rand(3400,2)
        xs=(points[:,0]-.5)*d*1.94
        ys=d*(.75+points[:,1]*.37)
        zs=altitude(xs,ys)
        for tx,ty,tz in zip(xs,ys,zs):
            if tz<.03 or (k==1 and tx>35):continue
            trees.tree(tx,ty,tz-.19,rand(.007,.032)*d+.36,True)
        trees.build('Fir silhouettes %d'%k,1.54)
    # Cloud-coloured breaks in the lake surface.
    a,b=np.mgrid[0:1:310j,-1:1:532j].astype('f')
    y=17+120*a**1.8
    x=b*y
    ref=fbm(x*.41,y*2.7,4,444)
    hot=np.exp(-abs(b-.234+ref*.075)*12)
    color=mix(linear('1f4b58'),linear('b6c3bf'),sat(.27+ref*.42))
    color+=np.array([1.5,.79,.24])*(hot*sat(.69+ref))[:,:,None]
    grid('Light across the lake',x,y,ref*.011,color,.6)
    bridge=Paintbox()
    stone=linear('8c694e')
    rail=linear('2c2d33')
    for j in range(16):
        x= -24+j*5.
        y=66.+x*.16
        bridge.box(x,y,-1,1.18,1.64,8.77,stone)
        bridge.box(x,y,.14,1.6,2.1,1.3,stone)
        bridge.box(x,y,7.4,1.47,1.94,.31,scale(stone,1.3))
        # Cut circular arches between masonry piers.
        for i in range(18):
            p=[]
            for t in (i,i+1):
                q=pi*t/18
                dx=2.5-2.01*cos(q)
                for dy in (-.73,.73):
                    for z in (7.52+2.55*sin(q),10.7):
                        p.append((x+dx,y+dy+dx*.16,z))
            bridge.add(p,[(0,4,1),(4,5,1),(2,3,6),(3,7,6),(0,2,4),(4,2,6)],scale(stone,rand(.78,1.15)))
        for i in range(10):
            bridge.box(x+i*.5,y+i*.08,10.5,.63,1.89,.46,rail)
            bridge.box(x+i*.5,y+i*.08-.88,10.9,.054,.045,.36,rail)
            bridge.box(x+i*.5,y+i*.08-.88,11.25,.53,.065,.055,rail)
    bridge.build('Peninsula • masonry railway viaduct',2.)
    village=Paintbox()
    for _ in range(120):
        x=rand(-47,54)
        if -5<x<29:continue
        y=rand(65,79)
        h=rand(1.6,5.6)
        village.box(x,y,4,2.1,1.9,h,scale(linear('c79872'),rand(.76,1.6)))
        village.spire(x,y,4+h,1.64,1.6,linear('813024'),4)
    for x,y,h in [(-17,71,14),(39,68,13),(36,67,14),(41,71,12),(40,69,19)]:
        village.box(x,y,3,2.7,2.7,h,linear('b99876'))
        village.spire(x,y,3+h,2.4,6.8,linear('2f3e46'),4)
        village.box(x,y,h+8,.095,.095,2.4,rail)
        for j in (-1,0,1):
            village.box(x+j*.61,y-1.38,h+.5,.31,.1,1.47,rail)
    village.build('Lakeside township',1.74)

def foreground():
    def floor(x,y):
        m=fbm(x*.63,y*.88,6,113)
        trail=ease((abs(x-1.)-2.7)*.72)
        return 15.57 + .16*m + trail*(.26+.49*m) - .71*sat((y-9.1)*.68)**1.51
    y,x=np.mgrid[3.9:11.2:179j,-10:10:498j].astype('f')
    z=floor(x,y)
    n=fbm(x*.41,y*.51,7,133)
    c=mix(linear('584737'),linear('b59365'),sat(.5+n))
    c=mix(c,linear('575730'),ease((abs(x-1.1)-3.2)*.84))
    tracks=abs(abs(x-4.7+.33*(y-5))-1.)
    c*=1-.28*(tracks<.36)[:,:,None]*ease(np.sin(44*y-2*x))[:,:,None]
    grid('Gravel track',x,y,z,c)
    trees=Paintbox()
    for j in range(360):
        x=rand(-23,24)
        if -.065<x/20<.58:continue
        y=rand(12,28)
        z=6.48
        trees.tree(x,y,z,rand(4.2,10.7)+2.6*abs(x/20),False)
    for x,h in [(7.6,6.4),(-2.7,6.6),(-1.7,3),(6.6,3.8),(-.8,1.55)]:
        trees.tree(x,10.4,14.6,h,False)
    trees.build('Pines • near',2.)
    details=Paintbox()
    xx=np.random.uniform(-8,8,9750)
    yy=np.random.uniform(4.35,10.78,len(xx))
    zz=floor(xx,yy)
    for x,y,z in zip(xx,yy,zz):
        outer=abs(x-1.42) > 3. + .48*(y-6) or (y<5.9 and rand(0,1)>.84)
        if outer and rng.random()>.37:
            col=scale(linear(rng.choice(['b17b38','928342','483416','d49039','737232'])),rand(.57,1.29))
            for j in range(5):
                dx,dy=rand(-.11,.11),rand(-.11,.11)
                h=rand(.055,.31)
                details.add([(x+dx*.2-.009,y+dy*.2,z-.036),(x+dx*.2+.011,y+dy*.2,z-.036),(x+dx,y+dy,z+h)],[(0,1,2)],col)
        else:
            r=.008+.067*rng.random()**4
            if outer and rng.random()<.15:r*=4.8
            c=scale(linear(rng.choice(['453d34','8f7361','baa179','73655b'])),rand(.68,1.21))
            pts=[(x+r*cos(a*1.257)*rand(.74,1.32),y+r*sin(a*1.257),z-.018) for a in range(5)]
            details.add(pts+[(x+r*.11,y-r*.23,z+rand(.27,.86)*r)],[(i,(i+1)%5,5) for i in range(5)],c)
    details.build('Pebbles and meadow • ochre',1.)

if __name__ == '__main__':
    PAINT=surface()
    sky()
    ranges()
    valley()
    foreground()
    if not DRAFT:
        bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'dawn.blend'),compress=True)
    scene.render.filepath=str(OUT/('dawn-study.png' if DRAFT else 'dawn.png'))
    bpy.ops.render.render(write_still=True)
