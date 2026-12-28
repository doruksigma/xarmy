"""Ballfront's motor pool, air wing and flotilla. Blender 3.6 LTS.
Run blender -b --factory-startup --python-exit-code 1 -P tools/blender/arsenal.py
The design coordinates are Three's X-right Y-up Z-forward. Mesh data is
built with Blender coordinates, in local space for each animated part.
"""
from pathlib import Path
from math import pi, sin, cos, sqrt, radians
from functools import lru_cache
import sys
import json
import struct
import numpy as np

import bpy
from mathutils import Vector, Euler
from mathutils.bvhtree import BVHTree

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from generate import export, require

# enamel, painted steel, metal edges, instruments, leather, teak and rubber
DARK, IRON, METAL, EDGE = '17222a', '364650', '75858c', 'bcc7c1'
BRASS, LIGHT, IVORY = 'e7ac48', 'fffcc1', 'ece4c8'
RUBBER, LEATHER, WOOD = '20272e', '69432f', 'b48051'
RED, SKY, JADE, INK = 'c0372c', '74d4e5', '43e1ac', '101922'
MOSS, LEAF, OLIVE = '43513d', '97a06e', '748255'
SEA, BLUE, ALLOY = '23354a', '577487', '9eb5bd'
GLOSS = {METAL:.75, EDGE:.84, BRASS:.87, SKY:.94, LIGHT:.93, JADE:.85,
         WOOD:.17, RUBBER:.09, LEATHER:.22, DARK:.52, RED:.47, ALLOY:.58}
BOTH = (-1, 1)
Y = Vector((0, 1, 0))
Z = Vector((0, 0, 1))
X = Vector((1, 0, 0))


def begin():
    global vertices, facets, inks
    vertices, facets, inks = [], [], []


def face(ids, ink):
    facets.append(ids)
    inks.append(ink)


def loft(ink, rows, capped=True):
    """Clockwise on the back of the part, counterclockwise on its front."""
    n = len(rows[0])
    base = len(vertices)
    for row in rows:
        vertices.extend((x, -z, y) for x, y, z in row)
    for j in range(len(rows) - 1):
        root = base + j * n
        for i in range(n):
            a, b = root + i, root + (i + 1) % n
            face((a, b, b+n, a+n), ink)
    if capped:
        face(tuple(reversed(range(base, base+n))), ink)
        face(tuple(range(len(vertices)-n, len(vertices))), ink)


def slab(ink, center, dims, cut=0, bevel=0, rotation=(0, 0, 0)):
    """Extruded armor with cropped corners and a machined edge."""
    w, h, d = [t/2 for t in dims]
    b = min(bevel, w*.75, h*.75, d*.75)
    rot = Euler(rotation).to_matrix()
    def loop(y, inset):
        a, f = w-inset, d-inset
        s = min(cut, a*.85, f*.85)
        if s:
            poly = [(a,-f+s), (a-s,-f), (-a+s,-f), (-a,-f+s),
                    (-a,f-s), (-a+s,f), (a-s,f), (a,f-s)]
        else:
            poly = [(a,-f), (-a,-f), (-a,f), (a,f)]
        return [Vector(center) + rot @ Vector((x,y,z)) for x,z in poly]
    loops = [loop(-h,b),loop(h,b)]
    if b:
        loops[1:1] = [loop(-h+b,0),loop(h-b,0)]
    loft(ink, loops)


def pipe(ink, a, b, r, tip=None, n=8, capped=True):
    a, b = Vector(a), Vector(b)
    axis = (b-a).normalized()
    i = axis.cross(Y if abs(axis.y) < .8 else X).normalized()
    j = axis.cross(i)
    shape = [i*cos(t*2*pi/n) + j*sin(t*2*pi/n) for t in range(n)]
    loft(ink, [[a+v*r for v in shape], [b+v*(tip or r) for v in shape]], capped)


def hub(ink, pos, radius, depth, axis=Y, n=12):
    d = axis*(depth/2)
    pipe(ink, Vector(pos)-d, Vector(pos)+d, radius, n=n)


def shell(ink, x, profile, n=16):
    """Fair ellipses through transverse frames of a fuselage or a boat."""
    loft(ink, [[(x+rx*cos(i*2*pi/n), y+ry*sin(i*2*pi/n), z) for i in range(n)]
               for z,y,rx,ry in profile])


def insignia(x, z, y, r):
    for i, c in enumerate((SEA, IVORY, RED)):
        hub(c, (x,y+.002*i,z), r*(1-i*.32), .003, n=16)


def tire(x, y, z, r, width, ink, bolts=5):
    s = 1 if x > 0 else -1
    # Stepped sidewall and recessed hub
    loft(RUBBER, [[(x+width*t, y+r*a*cos(k*pi/8), z+r*a*sin(k*pi/8)) for k in range(16)]
                  for t,a in ((-.5,.85),(-.38,1),(.38,1),(.5,.85))])
    edge = x+s*width*.5
    for t, radius, paint in ((.003,.72,ink),(.009,.53,IRON),(.014,.32,ink),(.02,.15,BRASS)):
        hub(paint,(edge+s*t,y,z),radius*r,.009,X,10)
    for i in range(bolts):
        a = 2*pi*i/bolts
        hub(EDGE,(edge+s*.015,y+r*.43*cos(a),z+r*.43*sin(a)),.005,.005,X,5)


def tank(heavy):
    w = .32 if heavy else .274
    ink, top, shadow = (OLIVE, LEAF, MOSS) if heavy else (BLUE, ALLOY, SEA)
    slab(IRON,(0,.177,0),(w*2,.21,.871),.04,.022)
    # Sloping glacis, angular side armour and turret ring
    loft(ink,[[(x*a,h,z*b) for x,z in ((1,-.84),(.83,-1),(-.83,-1),(-1,-.84),
                                        (-1,.80),(-.69,1),(.69,1),(1,.80))]
              for a,b,h in ((w*.84,.461,.17),(w,.505,.267),(w*.85,.404,.393),(w*.81,.39,.405))])
    hub(DARK,(0,.402,0),.224,.036,n=20)
    hub(METAL,(0,.42,0),.218,.013,n=20)
    for s in BOTH:
        x = w*s
        slab(RUBBER,(x,.144,0),(.189,.252,.75),.02)
        for z in (-.375,.375):
            hub(RUBBER,(x,.14,z),.127,.19,X,16)
        for i in range(6 if heavy else 5):
            z = -.37 + i*.74/(5 if heavy else 4)
            tire(x+s*.099,.132,z,.073 if heavy else .087,.048,ink,4)
        slab(top,(x,.274,0),(.23,.033,1.004),.027,.008)
        # Independent skirt sections with hinged tabs and fasteners
        for i in range(5):
            z = -.38 + i*.19
            slab(ink if i%2 else shadow,(x+s*.119,.242,z),(.022,.105 if heavy else .066,.182),.006,.004)
            slab(METAL,(x+s*.129,.274,z),(.018,.029,.082))
            for dz in BOTH:
                hub(EDGE,(x+s*.139,.275,z+dz*.025),.007,.007,X,6)
        slab(shadow,(x,.328,-.24),(.173,.079,.335),.017,.01)
        slab(top,(x,.367,-.24),(.172,.016,.323),.016)
        for z in (-.327,-.148):
            slab(LEATHER,(x,.337,z),(.177,.087,.023))
            slab(BRASS,(x,.383,z),(.036,.006,.026))
        # Screened headlamps
        for z,r,d,c in ((.367,.058,.117,DARK),(.427,.049,.021,BRASS),(.441,.039,.013,LIGHT)):
            hub(c,(x,.348,z),r,d,Z,16)
        for dx in BOTH:
            pipe(METAL,(x+.051*dx,.292,.421),(x+.05*dx,.407,.421),.005)
        pipe(EDGE,(x-.055,.406,.421),(x+.055,.406,.421),.006)
        # Spare links, brake lights, exhaust pipes, top access hatches
        for i in range(4):
            slab(IRON,(x,.304,.006+.051*i),(.139,.021,.032))
            slab(METAL,(x,.316,.006+.051*i),(.105,.006,.012))
        slab(RED,(x,.311,-.452),(.096,.055,.039),.008)
        hub(IRON,(s*.159,.33,-.457),.032,.174)
        hub(RUBBER,(s*.159,.417,-.457),.022,.004)
        slab(shadow,(s*.164,.399,.287),(.135,.035,.095),.016,.008)
        slab(EDGE,(s*.164,.422,.287),(.067,.013,.016))
        for i in range(4):
            hub(EDGE,(s*(.046+i*.047),.304,.479),.008,.016,Z,6)
        # Ribbed front shackle
        for a in (.118,.171):
            pipe(IRON,(s*a,.224,.434),(s*a,.245,.519),.012)
        pipe(METAL,(s*.118,.245,.519),(s*.171,.245,.519),.015)
    slab(DARK,(0,.408,-.316),(.32,.017,.138),.01)
    for i in range(-4,5):
        slab(METAL,(.035*i,.418,-.316),(.018,.01,.143))
    slab(IVORY,(0,.339,.444),(.067,.155,.009), rotation=(-.651,0,0))
    slab(BRASS,(0,.342,.449),(.036,.151,.008), rotation=(-.651,0,0))
    slab(IRON,(0,.404,.382),(.135,.058,.054),.011,.007)
    slab(SKY,(0,.404,.411),(.098,.021,.008))


def turret(heavy):
    w = .255 if heavy else .23
    ink, top, shadow = (OLIVE, LEAF, MOSS) if heavy else (BLUE, ALLOY, SEA)
    # Cast cupola, riveted turret cheeks, articulated hatch
    slab(shadow,(0,.481,-.018),(2*w,.133,.421),.091,.012)
    slab(ink,(0,.516,-.018),(2*w+.008,.148,.422),.098,.023)
    slab(top,(0,.586,-.018),(2*w-.029,.027,.392),.088,.006)
    slab(IRON,(.036,.485,.18),(.203,.153,.112),.034,.016)
    hub(DARK,(.036,.485,.223),.079,.055,Z,16)
    for c,h,r in ((DARK,.596,.168),(METAL,.609,.159),(RUBBER,.618,.144)):
        hub(c,(-.041,h,-.047),r,.023,n=20)
    for col,r,y in ((IRON,.14,.675),(ink,.126,.691)):
        pipe(col,(-.041,y-.008,-.195),(-.041,y+.01,-.215),r,n=16)
    for s in BOTH:
        slab(shadow,(s*w,.511,-.024),(.022,.105,.19),.01)
        for j in range(3):
            slab(IVORY,(s*(w+.012),.511,.014-j*.038),(.007,.084,.019),rotation=(.22,0,0))
        for z in (-.103,.05):
            for y in (.47,.549):
                hub(BRASS,(s*(w+.017),y,z),.007,.01,X,6)
        for j in range(6):
            hub(METAL,(s*(w-.048),.604,-.117+j*.041),.009,.012,Y,6)
        slab(ink,(s*.162,.508,.169),(.104,.123,.068),.015,.01)
        hub(METAL,(s*.16,.506,.206),.028,.02,Z)
        hub(SKY if s>0 else DARK,(s*.16,.506,.218),.021,.007,Z)
    pipe(IRON,(.164,.56,-.143),(.188,.918,-.168),.009,.003)
    hub(BRASS,(.188,.918,-.168),.011,.022)
    slab(IRON,(.154,.632,.073),(.065,.103,.061),.006,.006)
    slab(SKY,(.154,.661,.105),(.047,.027,.008))
    slab(shadow,(0,.494,-.25),(.328,.113,.092),.019,.013)
    for x in (-.12,.12):
        slab(LEATHER,(x,.493,-.251),(.018,.127,.099))


def cannon(heavy):
    x, y, r = .036,.485,.056 if heavy else .042
    z = .86 if heavy else .731
    for a,b,m,c in ((.206,z-.053,1,IRON),(.231,.312,1.5,METAL),(.312,.353,1.27,DARK),
                    (.353,.367,1.28,BRASS),(z-.142,z-.126,1.18,METAL),
                    (z-.111,z,1.42,DARK),(z-.108,z-.089,1.45,BRASS),
                    (z-.018,z+.009,1.36,METAL),(z+.009,z+.012,.98,INK)):
        hub(c,(x,y,(a+b)/2),r*m,b-a,Z,18)
    for j in range(3):
        slab(INK,(x,y+r*1.394,z-.077+j*.02),(r*.72,.009,.012))


def motor():
    # Canvas field truck. Two rear axles, ribbed tilt, inset cabin, hood,
    # louvres, tread blocks and the spare mounted across the tailgate.
    slab(IRON,(0,.152,0),(.409,.105,1.024),.026,.01)
    for s in BOTH:
        for z in (.321,-.141,-.383):
            tire(.233*s,.12,z,.114,.117,OLIVE)
            for j in range(13):
                a = j*2*pi/13
                slab(RUBBER,(.232*s,.12+.112*cos(a),z+.112*sin(a)),(.097,.014,.024),rotation=(a,0,0))
        for z,d in ((-.259,.474),(.321,.353)):
            slab(OLIVE,(.216*s,.245,z),(.158,.036,d),.025,.007)
        slab(IRON,(.223*s,.18,.059),(.135,.029,.169),.012)
        slab(LEAF,(.198*s,.31,.113),(.024,.119,.19),.014,.01)
        slab(METAL,(.212*s,.348,.054),(.015,.013,.039))
        for z in (.018,.202):
            pipe(MOSS,(.195*s,.341,z),(.19*s,.506,z-.014),.012)
        # Mirror and running light on the frame
        pipe(IRON,(.191*s,.391,.17),(.276*s,.451,.156),.006)
        slab(DARK,(.276*s,.461,.152),(.042,.072,.017),.006,.005)
        slab(EDGE,(.276*s,.461,.142),(.035,.056,.012))
        for i in range(5):
            slab(MOSS,(.168*s,.324,.278+.027*i),(.011,.057,.012),rotation=(-.25,0,0))
        for z,r,c in ((.457,.049,IRON),(.481,.043,BRASS),(.493,.033,LIGHT)):
            hub(c,(s*.204,.30,z),r,.021,Z)
        slab(RED,(.191*s,.233,-.509),(.058,.043,.022),.006)
    slab(OLIVE,(0,.306,.11),(.414,.151,.253),.016,.01)
    slab(MOSS,(0,.429,.096),(.372,.152,.211),.009,.009)
    slab(SKY,(0,.431,.1),(.38,.121,.207),.01,.007)
    slab(OLIVE,(0,.506,.106),(.434,.045,.257),.022,.012)
    slab(MOSS,(0,.429,.203),(.022,.121,.014))
    slab(OLIVE,(0,.291,.343),(.335,.174,.268),.038,.022)
    slab(LEAF,(0,.383,.343),(.295,.012,.227),.014)
    slab(IRON,(0,.288,.48),(.242,.168,.03),.013,.008)
    slab(INK,(0,.291,.501),(.205,.141,.016))
    for i in range(-4,5):
        slab(METAL,(i*.022,.291,.509),(.011,.145,.008))
    slab(BRASS,(0,.332,.515),(.095,.024,.013))
    slab(MOSS,(0,.185,.509),(.55,.069,.067),.014,.008)
    slab(DARK,(0,.192,.548),(.194,.039,.012))
    for j in range(5):
        slab(IVORY,(-.065+j*.032,.192,.555),(.015,.024,.004))
    slab(OLIVE,(0,.28,-.267),(.468,.122,.475),.015,.008)
    for i in range(3):
        slab(LEAF,(0,.246+.037*i,-.269),(.47,.009,.468))
    # Arched canvas ribs, slight weight between hoops
    for i in range(3):
        z = -.497+i*.157
        for x in BOTH:
            slab(BRASS,(x*.241,.316,z+.015),(.011,.042,.029))
        def hood(d,h):
            return [(x*.233,y*h+.333,d) for x,y in ((1,.0),(.965,.64),(.8,.85),(.47,.966),
                    (0,1),(-.47,.966),(-.8,.85),(-.965,.64),(-1,.0))]
        loft('aa9466',[hood(z,.231),hood(z+.076,.222),hood(z+.157,.231)])
        loft(LEATHER,[hood(z,.236),hood(z+.013,.236)],False)
    hub(RUBBER,(0,.351,-.53),.113,.06,Z,16)
    hub(MOSS,(0,.351,-.565),.074,.018,Z,16)
    hub(EDGE,(0,.351,-.574),.033,.018,Z,8)


def artillery():
    slope = .468
    direction = Vector((0,sin(slope),cos(slope)))
    elev = Vector((0,cos(slope),-sin(slope)))
    origin = Vector((0,.312,.067))
    pipe(IRON,(-.363,.20,0),(.363,.20,0),.044)
    for s in BOTH:
        tire(s*.29,.203,0,.188,.131,OLIVE,8)
        for j in range(16):
            t=j*2*pi/16
            slab(IRON,(s*.29,.203+.187*cos(t),.187*sin(t)),(.133,.017,.035),rotation=(t,0,0))
        # Split trail, shoe and towbar
        pipe(MOSS,(s*.086,.222,0),(s*.241,.071,-.63),.069,.036,n=6)
        pipe(LEAF,(s*.086,.273,0),(s*.241,.11,-.63),.018,.011)
        slab(IRON,(s*.241,.041,-.635),(.161,.057,.104),.013,.007)
        for j in range(3):
            slab(METAL,(s*.241+(j-1)*.039,.026,-.692),(.016,.046,.028))
        # Faceted shields, turnbuckles and sight slot
        slab(OLIVE,(s*.172,.342,.141),(.192,.298,.05),.019,.011,(-.201,s*.093,0))
        slab(LEAF,(s*.177,.346,.17),(.166,.243,.018),.013,.006,(-.201,s*.093,0))
        slab(BRASS,(s*.175,.465,.153),(.187,.026,.018),rotation=(-.201,s*.093,0))
        slab(IRON,(s*.177,.39,.179),(.109,.043,.022))
        slab(DARK,(s*.177,.392,.193),(.079,.019,.005))
        for k in BOTH:
            for j in range(4):
                hub(METAL,(s*.177+k*.066,.24+j*.065,.21-j*.013),.007,.009,Z,6)
    slab(MOSS,(0,.272,-.049),(.182,.148,.309),.016,.02)
    for off in (-.19,-.016):
        p = origin + direction*off
        slab(IRON,p,(.137,.138,.159),.011,.014,(-slope,0,0))
    # Handwheel and pressure cylinder
    for j in range(10):
        a, b = j*pi*.2,(j+1)*pi*.2
        p = (.144,.336+.058*cos(a),-.099+.058*sin(a))
        q = (.144,.336+.058*cos(b),-.099+.058*sin(b))
        pipe(BRASS,p,q,.008,n=5,capped=False)
        if j%2==0:
            pipe(METAL,p,(.144,.336,-.099),.004,n=5)
    pipe(METAL,(.051,.336,-.099),(.161,.336,-.099),.013)
    pipe(IRON,origin-elev*.084,origin-elev*.084+direction*.49,.029)
    for a,b,r,c in ((.001,.665,.054,METAL),(.01,.255,.073,IRON),(.21,.255,.076,EDGE),
                    (.31,.333,.058,IRON),(.483,.505,.061,BRASS),(.52,.66,.083,DARK),
                    (.54,.566,.087,BRASS),(.64,.67,.087,IRON),(.668,.673,.061,INK)):
        pipe(c,origin+direction*a,origin+direction*b,r,n=16)


def wing(span, bomber):
    # Elliptic wing plan with a shallow dihedral. Build the zero-thickness
    # control-surface, paint and panel inlays directly on the airfoil.
    profile = [(0,.216,.044,.21),(.21,.218,.053,.184),(.41,.228,.047,.155),
               (.64,.24,.04,.127),(.81,.251,.033,.106),(.921,.255,.018,.084),
               (.98,.256,.015,.049),(1,.256,.012,.019)]
    foil = [(0,-1),(.7,-.47),(.98,.014),(1,.36),(.78,.74),(.28,.982),
            (0,1),(-.33,.94),(-.55,.64),(-.49,.11),(-.25,-.59)]
    def frame(s,ax,y,z,d,raiseby=0):
        return [(s*span*ax,y+d*.203*v+raiseby,z+d*u) for v,u in foil]
    for s in BOTH:
        rows = [frame(s,*section) for section in profile]
        loft('91926b' if bomber else 'aabfc3', rows[::s])
        def band(ink,l,r):
            cuts=[]
            for a,b in zip(profile, profile[1:]):
                if a[0]>r or b[0]<l: continue
                for t in (max(a[0],l),min(r,b[0])):
                    if cuts and cuts[-1][0]==t: continue
                    cuts.append((t,*[a[i]+(b[i]-a[i])*(t-a[0])/(b[0]-a[0]) for i in (1,2,3)]))
            painted = [frame(s,x,y,z,d*1.018,.00082) for x,y,z,d in cuts]
            loft(ink,painted[::s],False)
        for x in (.222,.395,.62,.829,.966):
            band(METAL,x,x+.006)
        for a,b,c in ((.446,.478,IVORY),(.478,.53,SEA),(.53,.562,IVORY),(.919,.955,BRASS)):
            band(c,a,b)
        x = s*span*.704
        # Country decals are applied by the renderer over this mount.
        insignia(x,.066,.277,.071)
        for a,b in zip(profile[2:-1],profile[3:-1]):
            pipe(IRON,(s*span*a[0],a[1]+.125*a[3],a[2]-.5*a[3]),
                 (s*span*b[0],b[1]+.125*b[3],b[2]-.5*b[3]),.0024,n=5)
        hub(RED if s<0 else JADE,(s*span*.991,.258,.038),.012,.025,Z)
        if not bomber:
            for dx in (.275,.314):
                hub(IRON,(s*dx,.227,.221),.009,.105,Z,8)


def plane(bomber):
    ink = OLIVE if bomber else BLUE
    body = [(-.571,.276,.013,.018),(-.51,.27,.031,.036),(-.364,.256,.053,.061),
            (-.18,.245,.084,.096),(-.07,.237,.103,.106),(.051,.223,.113,.117),
            (.184,.219,.114,.12),(.255,.218,.107,.113),(.333,.217,.097,.105)]
    shell(ink,0,body)
    wing(.843 if bomber else .696,bomber)
    for i in (1,2,3,6):
        z,y,x,h=body[i]
        shell(IVORY if i==2 else IRON,0,[(z+j*.006,y,x+.002,h+.002) for j in (-1,1)])
    # Horizontal stabilizers and clipped rudder fins
    w = .352 if bomber else .271
    shell(LEAF if bomber else ALLOY,0,[(-.548,.273,w*.31,.006),(-.496,.275,w,.014),
             (-.453,.275,w,.021),(-.392,.272,w*.64,.017),(-.346,.268,.031,.004)])
    for x in ((-.263,.263) if bomber else (0,)):
        def fin(y,z,d):
            return [(x+i*.018,y,z+j*d) for i,j in ((1,0),(0,-1),(-1,0),(0,1))]
        loft(ink,[fin(.184 if bomber else .238,-.47,.082),fin(.305,-.454,.119),
                  fin(.4,-.493,.082),fin(.438,-.51,.058)])
        loft(IVORY,[fin(.438,-.51,.058),fin(.452,-.511,.053)])
        loft(RED,[fin(.452,-.511,.053),fin(.473,-.517,.028)])
    # Glazed cockpit made of five curved transverse arches
    offset = .113 if bomber else 0
    arches = [[(w*cos(j*pi/8),.289+h*sin(j*pi/8),z+offset) for j in range(9)]
              for z,w,h in ((-.219,.047,.049),(-.108,.074,.118),(-.023,.086,.146),
                            (.053,.086,.147),(.111,.078,.117),(.18,.07,.046))]
    loft(SKY,arches)
    for j,a in enumerate(arches):
        if j:
            for i in (1,4,7):
                pipe(IRON,arches[j-1][i],a[i],.004,n=5,capped=False)
        for p,q in zip(a,a[1:]):
            pipe(SEA,p,q,.006,n=5,capped=False)
    mast = (0,.472,offset-.151)
    pipe(DARK,(0,.337,offset-.139),mast,.01,.005)
    pipe(DARK,mast,(.26 if bomber else 0,.448,-.504),.0018,n=5)
    if bomber:
        shell(SKY,0,[(.317,.217,.105,.106),(.368,.218,.093,.097),(.41,.218,.067,.077),
                     (.441,.218,.034,.043),(.45,.218,.007,.012)])
        hub(IRON,(0,.218,.34),.109,.014,Z,16)
        for i in range(6):
            a = i*pi/3
            p = (.108*cos(a),.218+.108*sin(a),.33)
            q = (.066*cos(a),.218+.079*sin(a),.409)
            pipe(IRON,p,q,.005)
            pipe(IRON,q,(0,.218,.456),.004)
        hub(DARK,(0,.337,-.197),.065,.047)
        hub(SKY,(0,.371,-.197),.053,.037)
        hub(IRON,(0,.358,-.28),.009,.144,Z)
    else:
        slab(SEA,(0,.126,.24),(.121,.084,.173),.018,.009)
        slab(INK,(0,.123,.329),(.089,.052,.008))
    for x in ((-.304,.304) if bomber else (0,)):
        if x:
            shell(ink,x,[(-.218,.214,.009,.011),(-.102,.208,.059,.071),
                         (.176,.217,.105,.109),(.343,.217,.098,.101)])
        for z,r,d,c in ((.315,.104,.109,ink),(.352,.109,.038,IRON),(.369,.106,.018,BRASS),
                        (.382,.096,.012,IVORY),(.388,.085,.011,DARK),(.397,.045,.043,METAL)):
            hub(c,(x,.217,z),r,d,Z,20)
        for i in range(10):
            a = i*pi*.2
            slab(METAL,(x+.063*sin(a),.217+.063*cos(a),.399),(.012,.041,.012),rotation=(0,0,-a))
        for s in BOTH:
            for j in range(4):
                z = .283-j*.032
                pipe(LEATHER,(x+s*.093,.241,z),(x+s*.119,.245,z-.026),.013,.009)


def propeller():
    for i in range(3):
        a = i*2*pi/3
        def section(d,r,yaw):
            x = Vector((sin(a),cos(a),0))
            y = Vector((cos(a),-sin(a),0))
            return [x*d + y*(cos(t*pi/4)*r+yaw) - Z*(sin(t*pi/4)*.006)
                    for t in range(8)]
        loft(DARK,[section(.022,.01,0),section(.076,.024,.006),
                   section(.154,.018,.013),section(.173,.016,.015)])
        loft(BRASS,[section(.173,.016,.015),section(.194,.012,.016),section(.198,.006,.016)])
    shell(RED,0,[(-.013,0,.048,.048),(.021,0,.046,.046),(.058,0,.023,.023),(.066,0,.007,.007)])
    hub(IVORY,(0,0,.022),.046,.009,Z,16)


def deck(ink, beam, bottom, top, scale=1):
    loft(ink, [[(w,top,z),(-w,top,z),(-w*scale,bottom,z*scale),(w*scale,bottom,z*scale)]
               for z,w in beam])


def rail(beam,y,h):
    for s in BOTH:
        for i in range(1,len(beam)):
            z,w = beam[i]
            z0,w0 = beam[i-1]
            p = (s*w,y+h,z)
            pipe(EDGE,p,(s*w0,y+h,z0),.0025,n=5,capped=False)
            pipe(METAL,p,(s*w,y,z),.0029,n=5,capped=False)


def submarine():
    profile = [(-.615,.012),(-.48,.062),(-.36,.091),(-.178,.101),(.16,.107),(.34,.098),(.494,.072),(.568,.037),(.607,.007)]
    shell(DARK,0,[(z,.053,r,r) for z,r in profile])
    for z,r in profile[2:-1]:
        shell(IRON,0,[(z+d,.053,r+.003,r+.003) for d in (-.004,.004)])
    beam = [(-.561,.01),(-.38,.052),(-.191,.078),(.225,.078),(.412,.055),(.562,.02),(.61,.003)]
    deck(IRON,beam,.075,.161)
    deck(METAL,beam,.161,.168)
    rail(beam[1:-2],.168,.031)
    for i in range(-3,4):
        slab(DARK,(i*.014,.169,0),(.003,.003,.76))
    for z in (-.372,-.278,.345,.428):
        hub(INK,(0,.169,z),.032,.009)
        hub(EDGE,(0,.177,z),.026,.009)
        slab(LEATHER,(0,.184,z),(.034,.007,.013))
    for s in BOTH:
        slab(IRON,(0,.098,s*.475),(.291,.017,.079),.024,.005)
        for i in range(13):
            z = (i-6)*.057
            slab(INK,(s*(.078-max(0,abs(z)-.19)*.139),.139,z),(.011,.016,.034))
        pipe(INK,(s*.062,.293,s*.064),(s*.013,.178,s*.519),.0026,n=5)
        high = .461 if s>0 else .412
        hub(IRON,(.006*s,.34,s*.047),.015,.089)
        pipe(EDGE,(.006*s,.358,s*.047),(.006*s,high,s*.047),.009)
        slab(DARK,(.006*s,high,s*.047+.013),(.023,.024,.051))
        slab(SKY,(.006*s,high,s*.047+.04),(.013,.012,.003))
    # Conning tower, stepped sail and hydroplanes
    slab(METAL,(0,.218,.01),(.12,.133,.211),.039,.012)
    slab(IRON,(0,.274,.01),(.105,.047,.209),.042,.012)
    slab(DARK,(0,.279,.01),(.111,.021,.215),.047)
    slab(EDGE,(0,.303,.012),(.119,.018,.222),.051)
    slab(INK,(0,.313,.011),(.094,.011,.191),.034)
    slab(IRON,(0,.081,-.531),(.017,.196,.095),.006,rotation=(-.35,0,0))
    hub(BRASS,(0,.222,.118),.017,.014,Z,8)
    hub(IRON,(0,.199,.217),.033,.049)
    pipe(DARK,(0,.22,.222),(0,.241,.343),.014,.009)
    for s in BOTH:
        slab(IVORY,(s*.061,.23,.018),(.003,.022,.057))


def battery(z,h,big):
    d = 1 if z>0 else -1
    size = .1 if big else .065
    hub(IRON,(0,(h+.164)/2,z),size,h-.164)
    hub(DARK,(0,h,z),size*.98,.022)
    slab(METAL,(0,h+.047,z),(size*2.1,.083,size*1.83),size*.43,.013)
    slab(ALLOY,(0,h+.085,z),(size*1.78,.016,size*1.48),size*.29,.005)
    slab(IRON,(0,h+.046,z+d*size*.84),(size*1.54,.041,.025))
    for x in ((-.053,0,.053) if big else (-.025,.025)):
        muzzle = z + d*(.304 if big else .218)
        a,b=(x,h+.044,z+d*size*.77),(x,h+.079,muzzle)
        pipe(DARK,a,b,size*.165,size*.116,n=8)
        pipe(IRON,a,(x,h+.058,z+d*size*1.53),size*.218,size*.19,n=8)
        hub(INK,b,size*.145,.023,Z,8)


def battleship(big):
    w, length = (.201,.751) if big else (.135,.606)
    beam = [(length*z, w*r) for z,r in ((-1,.29),(-.941,.59),(-.787,.8),(-.59,.945),
             (-.321,1),(.21,1),(.519,.89),(.714,.69),(.872,.405),(.96,.172),(1,.018))]
    deck('a64833',beam,-.049,.045,.858)
    deck(SEA,beam,.045,.063,.963)
    deck('4a6170',beam,.063,.147,.991)
    deck(ALLOY,beam,.147,.161)
    deck('ba9562',[(z*.972,t*.921) for z,t in beam],.161,.166)
    rail(beam,.161,.035)
    for j in range(-4,5):
        x = j*w*.175
        slab('94734a',(x,.166,0),(.003,.002,length*(1.63-.069*abs(j))))
    width = .239 if big else .153
    slab(METAL,(0,.204,.018),(width,.084,.462),.051,.013)
    slab(ALLOY,(0,.247,.023),(width*.946,.016,.448),.049)
    slab(METAL,(0,.289,.126),(width*.78,.09,.171),.026,.014)
    slab(EDGE,(0,.332,.126),(width*1.07,.016,.158),.031)
    slab(SEA,(0,.359,.124),(width*.92,.043,.121),.022)
    slab(ALLOY,(0,.383,.122),(width*1.025,.018,.151),.022,.005)
    for j in range(-3,4):
        slab(SKY,(j*width*.106,.359,.187),(width*.08,.023,.009))
    hub(IRON,(0,.408,.122),.044,.038)
    slab(ALLOY,(0,.428,.142),(width*.63,.022,.036),.009)
    # Bipod mast, signal flags, rigging
    high = .632 if big else .56
    pipe(IRON,(0,.246,.048),(0,high,.048),.018,.006)
    slab(EDGE,(0,high-.079,.048),(.229,.011,.013))
    slab(BRASS,(.048,high-.033,.048),(.098,.041,.005))
    slab(SEA,(.05,high-.036,.048),(.094,.012,.007))
    for z in ((-.156,-.046) if big else (-.091,)):
        pipe(IRON,(0,.248,z),(0,.344,z),.058,.043)
        for y,c in ((.338,RED),(.359,IVORY),(.382,DARK)):
            hub(c,(0,y,z),.045,.021)
        hub(INK,(0,.394,z),.034,.004)
    for s in BOTH:
        battery(s*(.455 if big else .326),.182,big)
        if big:
            battery(s*.287,.269,True)
        for i in range(1,len(beam)):
            za,wa=beam[i-1]
            zb,wb=beam[i]
            pipe(IRON,(s*wa,.118,za),(s*wb,.118,zb),.004,n=5)
            for t in (.22,.73):
                z = za + t*(zb-za)
                x = s*(wa+t*(wb-wa))
                hub(INK,(x,.095,z),.009,.009,X,6)
        # Lifeboats with benches and davits
        x = s*w*.739
        shell(IVORY,x,[(z,.222,r,h) for z,r,h in ((-.128,.008,.011),(-.094,.027,.023),
                           (-.05,.032,.024),(.009,.026,.019),(.041,.007,.007))],10)
        for z in (-.086,-.047,-.009):
            slab(WOOD,(x,.246,z),(.038,.011,.016))
        for z in (-.094,.006):
            pipe(METAL,(s*width*.479,.184,z),(x,.279,z),.006)
            pipe(IRON,(x,.279,z),(x,.249,z),.004)
        for z in (-.187,.121):
            hub(IRON,(x,.201,z),.034,.065)
            hub(ALLOY,(x,.236,z),.038,.018)
            pipe(INK,(x,.237,z),(s*w*1.24,.284,z),.008,.006)
        for i in range(6):
            slab(DARK,(s*width*.501,.219,.164-i*.054),(.006,.018,.021))
        pipe(METAL,(s*width*.381,.254,-.078),(0,high-.14,.048),.009)
        pipe(INK,(0,high,.048),(s*.094,high-.079,.048),.002,n=5)
        for z in (-.442,.29):
            pipe(DARK,(s*.094,high-.079,.048),(s*.088,.196,z),.0019,n=5)
        pipe(INK,(s*.017,.17,length*.914),(s*.049,.17,length*.747),.006)
        hub(IRON,(s*.049,.171,length*.747),.017,.018)
        slab(RED if s<0 else JADE,(s*width*.512,.343,.166),(.016,.021,.026))


@lru_cache(None)
def rgb(ink):
    values = (i/255 for i in bytes.fromhex(ink))
    return tuple(v/12.92 if v<.04045 else ((v+.055)/1.055)**2.4 for v in values)


def paint(mesh):
    # Bake contact shadows in local space, so no camera-relative depth maps
    # or screen-space passes are needed for a column of animated vehicles.
    tree = BVHTree.FromPolygons([v.co for v in mesh.vertices],facets)
    rays = []
    for i in range(18):
        r = sqrt((i+.5)/18)
        rays.append(Vector((cos(i*2.39996)*r,sin(i*2.39996)*r,sqrt(1-r*r))))
    def occlusion(p,n):
        start = p+n*.00032
        rotation = n.to_track_quat('Z','Y')
        light = 0.
        for d in rays:
            distance = tree.ray_cast(start,rotation @ d,.092)[3]
            if distance is not None:
                light += 1-distance/.092
        return light/len(rays)
    mesh.color_attributes.new(name='Paint',type='FLOAT_COLOR',domain='CORNER')
    mesh.use_auto_smooth = True
    mesh.auto_smooth_angle = radians(47)
    mesh.calc_normals_split()
    shades, rgba = {}, []
    for poly,ink in zip(mesh.polygons,inks):
        for i in poly.loop_indices:
            v = mesh.loops[i]
            p = mesh.vertices[v.vertex_index].co
            key = (v.vertex_index,*[round(j,3) for j in v.normal])
            if key not in shades:
                shades[key]=occlusion(p,v.normal)
            shade = shades[key]
            rough = .5+.5*sin(81*p.x+137*p.y+99*p.z)
            gloss = GLOSS.get(ink,.37)
            intensity = 1.075-.59*shade+(.034-.068*rough)*(1-gloss)
            rgba.extend([min(1.,f*intensity) for f in rgb(ink)])
            rgba.append(gloss)
    # Calculating split normals can relocate the attribute data in 3.6.
    mesh.color_attributes['Paint'].data.foreach_set('color',rgba)
    mesh.free_normals_split()
    mesh.update()


def create(name, location, builder, *args):
    begin()
    builder(*args)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(vertices,[],facets)
    mesh.update()
    require(not mesh.validate(), 'Invalid geometry '+name)
    for poly in mesh.polygons:
        poly.use_smooth = True
    paint(mesh)
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name,mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = location
    print(name,len(vertices),'vertices',sum(len(face)-2 for face in facets),'triangles',flush=True)


def compact(target):
    """Pack normalized attributes in a standard, decoder-free web GLB.

    Each component is authored in local [-1,1] coordinates, so signed 16-bit
    positions retain submillimetre detail without changing object transforms.
    """
    src = target.read_bytes()
    text_len = struct.unpack_from('<I', src, 12)[0]
    doc = json.loads(src[20:20+text_len])
    raw = memoryview(src)[28+text_len:]
    data = bytearray()
    encodings = {
        'POSITION': ('<i2', 5122, 32767),
        'NORMAL': ('i1', 5120, 127),
        'COLOR_0': ('u1', 5121, 255),
    }
    by_view = {}
    for mesh in doc['meshes']:
        for prim in mesh['primitives']:
            for name, idx in prim['attributes'].items():
                acc = doc['accessors'][idx]
                require(acc['componentType'] == 5126 and name in encodings,
                        'Expected floating point Blender paint and geometry')
                by_view[acc['bufferView']] = name, acc
    for index, view in enumerate(doc['bufferViews']):
        start = view.get('byteOffset', 0)
        blob = raw[start:start+view['byteLength']]
        if index in by_view:
            name, acc = by_view[index]
            dtype, component, scale = encodings[name]
            values = np.frombuffer(blob, '<f4').reshape(acc['count'], -1)
            require(values.shape[1] == (4 if name == 'COLOR_0' else 3)
                    and np.abs(values).max() <= 1.00001, 'Unexpected range: '+name)
            packed = np.zeros((acc['count'], 4), dtype=dtype)
            packed[:, :values.shape[1]] = np.rint(values * scale)
            if name == 'POSITION':
                acc.update(min=packed[:,:3].min(axis=0).tolist(),
                           max=packed[:,:3].max(axis=0).tolist())
            acc.update(componentType=component, normalized=True)
            view['byteStride'] = packed.strides[0]
            blob = packed.tobytes()
        view.update(byteOffset=len(data), byteLength=len(blob))
        data.extend(blob)
        data.extend(bytes(-len(data) % 4))
    for key in ('extensionsUsed', 'extensionsRequired'):
        doc.setdefault(key, []).append('KHR_mesh_quantization')
    doc['buffers'][0]['byteLength'] = len(data)
    text = json.dumps(doc, separators=(',', ':')).encode('utf-8')
    text += b' ' * (-len(text) % 4)
    target.write_bytes(struct.pack('<4sIII4s', b'glTF', 2, 28+len(data)+len(text),
                                   len(text), b'JSON') + text +
                       struct.pack('<I4s', len(data), b'BIN\0') + data)


def main():
    global material
    require(bpy.app.background and bpy.app.version[:2] == (3,6), 'Run in Blender 3.6 background mode')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if 'io_scene_gltf2' not in bpy.context.preferences.addons:
        bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
    material = bpy.data.materials.new('Baked enamel')
    material.use_nodes = True
    tree = material.node_tree
    color = tree.nodes.new('ShaderNodeVertexColor')
    color.layer_name = 'Paint'
    color.location = (-540,120)
    tree.links.new(color.outputs['Color'],tree.nodes['Principled BSDF'].inputs['Base Color'])
    create('motor',(-1.56,-1.71,0),motor)
    create('artillery',(0,-1.71,0),artillery)
    for heavy in (False,True):
        loc = (1.56,0 if heavy else -1.71,0)
        suffix = 'Heavy' if heavy else ''
        create('heavy' if heavy else 'tank',loc,tank,heavy)
        create('turret'+suffix,loc,turret,heavy)
        create('tankCannon'+suffix,loc,cannon,heavy)
    create('fighter',(-1.68,0,.16),plane,False)
    create('propeller',(-1.68,-.419,.377),propeller)
    create('bomber',(-.02,0,.16),plane,True)
    create('battleship',(0,1.74,0),battleship,True)
    create('destroyer',(-1.56,1.74,0),battleship,False)
    create('submarine',(1.56,1.74,0),submarine)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                view = area.spaces.active
                view.shading.color_type = 'VERTEX'
                view.overlay.show_overlays = False
                view.clip_start = .005
                view.region_3d.view_rotation = Euler((.69,0,.24)).to_quaternion()
                view.region_3d.view_distance = 7
                view.region_3d.view_location = (0,0,.23)
    output = HERE/'output'
    output.mkdir(exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(output/'arsenal.blend'),compress=True)
    # The game places its own countries, turrets and propeller instances.
    for obj in bpy.context.scene.objects:
        obj.location=(0,0,0)
    target = HERE.parents[1]/'src/models/assets/arsenal.glb'
    target.parent.mkdir(parents=True,exist_ok=True)
    export(target)
    compact(target)
    print('Wrote',target,target.stat().st_size,'bytes')


if __name__=='__main__':
    main()
