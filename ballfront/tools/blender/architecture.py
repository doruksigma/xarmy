"""Ballfront scenery • Blender 3.6 --background --factory-startup --python architecture.py.
All meshes use baked vertex paint and one material, for hardware instancing.
Local axes: X east, Y north, Z up. Transforms only arrange the Blender contact sheet.
"""
from pathlib import Path
from math import cos, sin, pi, tau
from random import Random
import sys

import bpy
from mathutils import Vector, Euler

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from generate import export, require

BRICK = "a94930"
TERRA = "c96839"
MOSS = "6b7650"
GRAPHITE = "35404b"
SLATE = "465d6e"
INK = "202c36"
COPPER = "3c8983"
MINT = "75afa0"
STONE = "ac9882"
SAND = "dbb584"
IVORY = "f5e0b3"
PLASTER = "ffebc7"
OAK = "865539"
BRASS = "f1b556"
GLASS = "284553"
SKY = "8ac0c4"
FLAG = "c93727"
BEAM = "64463a"


def rgb(color):
    return [(int(color[i:i+2], 16) / 255) ** 2.2 for i in (0, 2, 4)]


class Model:
    def __init__(self, name, occlusion=.22):
        self.name, self.ao = name, occlusion
        self.points, self.polys, self.paint = [], [], []

    def face(self, points, color, normal=None, gain=1.):
        if normal is not None:
            a, b, c = map(Vector, points[:3])
            if (b-a).cross(c-a).dot(Vector(normal)) < 0:
                points = points[::-1]
        i = len(self.points)
        self.polys.append(tuple(range(i, i + len(points))))
        self.points.extend(points)
        r, g, b = rgb(color)
        for x, y, z in points:
            shade = 1. - max(0., min(1., 1. - z / self.ao)) * .43
            self.paint.append((min(1, r*gain*shade), min(1, g*gain*shade),
                               min(1, b*gain*(.16+.84*shade)), 1.))

    def box(self, color, x, y, z, w, d, h, bevel=0.):
        u, v = w/2, d/2
        if bevel:
            a, b = u - bevel, v - bevel
            shape = [(-a,-v),(a,-v),(u,-b),(u,b),(a,v),(-a,v),(-u,b),(-u,-b)]
        else:
            shape = [(-u,-v),(u,-v),(u,v),(-u,v)]
        self.skin(color, [[(x+i,y+j,k) for i,j in shape] for k in [z-h/2,z+h/2]])

    def skin(self, color, rings, closed=True):
        for a,b in zip(rings,rings[1:]):
            for i in range(len(a)):
                self.face([a[i-1],a[i],b[i],b[i-1]], color)
        if closed:
            self.face(rings[0][::-1], color)
            self.face(rings[-1], color)

    def turned(self, color, x, y, profile, n=10):
        self.skin(color, [[(x+r*cos(i*tau/n),y+r*sin(i*tau/n),h) for i in range(n)]
                          for h,r in profile])

    def beam(self, color, a, b, width):
        a,b = Vector(a),Vector(b)
        axis = (b-a).normalized()
        i = axis.orthogonal().normalized() * width/2
        j = axis.cross(i)
        self.skin(color, [[tuple(p + off) for off in (-i-j,i-j,i+j,-i+j)] for p in (a,b)])

    def front(self, color, side, u, depth, h, w, t):
        # Flat window decorations remain crisp on a screen-sized miniature.
        c,s = cos(side*pi/2),sin(side*pi/2)
        self.face([(c*x+s*depth,s*x-c*depth,z) for x,z in
                   [(u-w/2,h-t/2),(u+w/2,h-t/2),(u+w/2,h+t/2),(u-w/2,h+t/2)]],color)

    def hip(self, color, x, y, z, w, d, h, ridge):
        a,b = w/2,d/2
        self.skin(color, [[(x-i,y-j,k),(x+i,y-j,k),(x+i,y+j,k),(x-i,y+j,k)]
                  for i,j,k in [(a,b,z),(ridge/2,.009,z+h)]])

    def save(self, index, material, size):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.points, [], self.polys)
        mesh.materials.append(material)
        attr = mesh.color_attributes.new(name='Paint',type='BYTE_COLOR',domain='CORNER')
        for v,rgba in zip(attr.data, self.paint):
            v.color = rgba
        mesh.update()
        require(not mesh.validate(), 'Bad topology ' + self.name)
        obj = bpy.data.objects.new(self.name,mesh)
        bpy.context.collection.objects.link(obj)
        # A non-destructive grid makes the saved scene easy to edit.
        obj.location = (((index % 6)-2.5)*1.85, (index // 6 - 2)*1.85, 0)
        obj.scale = size
        print('Miniature',self.name,len(mesh.loop_triangles), 'triangles')


def townhouse(name, roof, wall, continental=False):
    m = Model(name,.37)
    m.box(STONE,0,0,.047,1.06,.94,.094,.026)
    m.box(wall,0,0,.403,1,.90,.646)
    m.box(BEAM,0,0,.706,1.10,.96,.055)
    m.box(IVORY,0,0,.373,1.024,.914,.026)
    for side in range(4):
        depth = .45 if side%2==0 else .5
        for row,z in enumerate([.223,.536]):
            for j in [-1,0,1]:
                u = j*.294
                if not row and not j and not side:
                    m.front(OAK,0,0,.458,.213,.192,.292)
                    m.front(BEAM,0,0,.467,.212,.129,.202)
                    m.box(IVORY,0,-.501,.067,.29,.153,.05)
                    continue
                m.front(BEAM,side,u,depth+.012,z,.183,.208)
                m.front(GLASS,side,u,depth+.016,z,.148,.178)
                m.front(SKY if j or side else BRASS,side,u,depth+.020,z+.042,.14,.061)
                m.front(IVORY,side,u,depth+.022,z-.103,.217,.021)
    if continental:
        def tier(w,d,z):
            return [(x*w,y*d,z) for x,y in [(-1,-1),(1,-1),(1,1),(-1,1)]]
        m.skin(roof,[tier(.553,.52,.731),tier(.378,.341,.952),tier(.282,.122,1.03)])
        m.box(GRAPHITE,0,0,.954,.794,.704,.024)
        for x in [-.23,.23]:
            m.box(PLASTER,x,-.456,.84,.179,.134,.127)
            m.box(INK,x,-.526,.84,.109,.012,.10)
            m.hip(SLATE,x,-.456,.9,.211,.177,.072,.031)
    else:
        m.hip(roof,0,0,.724,1.139,1.015,.274,.642)
        m.box(TERRA if roof == BRICK else SLATE,0,0,1.006,.699,.072,.048)
        for sign in [-1,1]:
            for i in range(1,4):
                t=i/4
                m.beam(roof,(-.557+t*.24,sign*.513*(1-t),.73+.274*t),
                       (.557-t*.24,sign*.513*(1-t),.73+.274*t),.014)
        if name=='Konak':
            m.box(BEAM,0,-.482,.438,.964,.052,.026)
            for x in [-.434,-.15,.15,.434]:
                m.box(BEAM,x,-.467,.545,.037,.055,.307)
    m.box(BRICK,.29,.16,.964,.135,.128,.324)
    m.box(STONE,.29,.16,1.124,.172,.17,.044)
    m.box(INK,.29,.16,1.147,.112,.103,.012)
    return m


def clocktower():
    m = Model('Campanile',.36)
    m.box(STONE,0,0,.1,.313,.302,.20,.022)
    m.box(SAND,0,0,.389,.244,.244,.521,.012)
    for s in range(4):
        for u in [-.05,.05]:
            m.front(GLASS,s,u,.125,.297,.037,.135)
        for u in [-.105,.105]:
            m.front(IVORY,s,u,.128,.39,.018,.493)
        c,si=cos(s*pi/2),sin(s*pi/2)
        for depth,r,color in [(.125,.092,INK),(.13,.078,BRASS),(.134,.069,IVORY)]:
            m.face([(si*depth+c*r*cos(i*tau/16),-c*depth+si*r*cos(i*tau/16),.536+r*sin(i*tau/16)) for i in range(16)],color)
        m.front(INK,s,0,.139,.553,.009,.048)
        m.front(INK,s,.017,.139,.536,.041,.009)
    for z in [.162,.407,.635,.782]:
        m.box(BEAM,0,0,z-.016,.274,.274,.021)
        m.box(IVORY,0,0,z,.296,.296,.019)
    m.box(GRAPHITE,0,0,.708,.201,.201,.136)
    for x in [-1,1]:
        for y in [-1,1]:
            m.box(IVORY,x*.111,y*.111,.708,.033,.033,.14)
    m.hip(COPPER,0,0,.786,.325,.325,.109,.022)
    m.turned(MINT,0,0,[(.865,.061),(.928,.051),(1.07,.006)],8)
    m.turned(BRASS,0,0,[(1.03,.022),(1.084,.018),(1.139,.006)],8)
    return m


def domed(name):
    mosque = name == 'Mosque'
    m = Model(name,.30)
    m.box(STONE,0,0,.054,.483,.395,.108,.018)
    m.box(IVORY,0,0,.198,.431,.353,.212,.021)
    m.box(BEAM,0,0,.304,.467,.371,.023)
    m.box(STONE,0,0,.33,.453,.376,.035,.042)
    for side in range(4):
        for i in range(-2,3):
            u=i*.064
            d=.179 if not side%2 else .218
            m.front(INK,side,u,d,.189,.039,.103)
            m.front(SKY,side,u,d+.003,.22,.021,.032)
    m.turned(PLASTER,0,0,[(.337,.182),(.415,.182)],16)
    for i in range(16):
        a=tau*i/16
        m.turned(GLASS,.174*cos(a),.174*sin(a),[(.359,.013),(.397,.013)],6)
    if mosque:
        m.turned(COPPER,0,0,[(.403,.194),(.44,.192),(.499,.168),(.54,.122),(.569,.067),(.581,.012)],16)
        for x,y in [(-.235,-.17),(.235,.17)]:
            m.turned(IVORY,x,y,[(0,.053),(.24,.053),(.296,.039),(.634,.025)],10)
            for z in [.451,.567]:
                m.turned(STONE,x,y,[(z-.031,.027),(z,.047),(z+.019,.047)],10)
                m.turned(PLASTER,x,y,[(z+.019,.049),(z+.036,.049)],10)
            m.turned(GRAPHITE,x,y,[(.635,.039),(.78,.005)],10)
            m.turned(BRASS,x,y,[(.755,.008),(.803,.003)],6)
    else:
        m.turned(COPPER,0,0,[(.405,.166),(.483,.191),(.54,.178),(.599,.144),(.67,.034),(.733,.013)],16)
        for x in [-.187,.187]:
            for y in [-.162,.162]:
                m.turned(SAND,x,y,[(0,.072),(.431,.053)],8)
                m.turned(BRASS,x,y,[(.419,.057),(.47,.079),(.503,.071),(.588,.007)],10)
    m.turned(BRASS,0,0,[(.573 if mosque else .711,.018),(.682 if mosque else .824,.004)],8)
    return m


def foundry():
    m = Model('Ironworks',.224)
    m.box(STONE,0,0,.037,.456,.314,.074,.023)
    m.box(BRICK,0,0,.142,.419,.296,.176,.008)
    for side in [0,2]:
        for i in range(-3,4):
            x=i*.054
            m.front(SAND,side,x,.151,.15,.042,.114)
            m.front(GLASS,side,x,.155,.15,.036,.103)
            m.front(SKY if i%3 else BRASS,side,x,.159,.178,.035,.028)
    for i in range(-1,2):
        x=i*.142
        # North-light shed roofs with glazed clerestories.
        m.box(GRAPHITE,x,0,.239,.148,.316,.026)
        m.box(SKY,x+.056,0,.268,.017,.316,.059)
        m.face([(x+u,y,z) for u,y,z in [(-.081,-.163,.249),(.073,-.163,.301),(.073,.163,.301),(-.081,.163,.249)]],SLATE)
    for x,h in [(-.099,.504),(.101,.425)]:
        m.turned(BRICK,x,.03,[(.231,.054),(h,.032)],12)
        for j in [0,1]:
            z=h-.035-j*.072
            m.turned(IVORY,x,.03,[(z-.023,.039+j*.007),(z,.038+j*.007)],12)
        m.turned(INK,x,.03,[(h-.013,.039),(h,.041)],12)
    m.box(GRAPHITE,.215,0,.104,.031,.133,.149)
    m.box(INK,.231,0,.104,.012,.106,.115)
    return m


def harbour():
    m=Model('Lighthouse',.128)
    m.box(BEAM,0,0,.041,.232,.786,.078)
    for i in range(17):
        m.box("b58a54" if i%3 else "9f7551",0,.044*(i-8),.081,.21,.042,.018)
    for side in [-1,1]:
        for i in range(-3,4):
            m.box(BEAM,.11*side,.118*i,.055,.034,.036,.121)
    for i in range(3):
        m.box(TERRA if i%2 else SAND,-.048,.235-i*.068,.121,.084,.06,.069)
    # Signal lantern and painted lower gallery.
    y=-.257
    m.turned(PLASTER,0,y,[(.083,.077),(.337,.046)],12)
    for z,r in [(.151,.072),(.246,.059)]:
        m.turned(FLAG,0,y,[(z,r),(z+.044,r-.006)],12)
    m.turned(GRAPHITE,0,y,[(.311,.049),(.326,.076),(.338,.076)],12)
    m.turned('ffc75b',0,y,[(.338,.048),(.403,.048)],8)
    for i in range(4):
        a=tau*i/4
        m.box(INK,.046*cos(a),y+.046*sin(a),.374,.009,.009,.072)
    m.turned(FLAG,0,y,[(.403,.067),(.451,.012)],10)
    m.turned(BRASS,0,y,[(.451,.008),(.488,.005)],6)
    # Harbour derrick, counterweight and hanging hook.
    m.turned(GRAPHITE,.045,.091,[(.081,.042),(.161,.033)],8)
    m.box(BRASS,.045,.091,.212,.054,.065,.127)
    m.beam(BRASS,(-.063,.091,.211),(.221,.091,.321),.031)
    m.beam(INK,(.048,.091,.352),(.218,.091,.321),.009)
    m.beam(INK,(.048,.091,.352),(.048,.091,.25),.014)
    m.beam(INK,(.215,.091,.318),(.215,.091,.165),.007)
    m.box(BRASS,.215,.091,.162,.031,.033,.028)
    return m


def airfield():
    m=Model('Aerodrome',.037)
    m.box(STONE,0,0,.011,.259,1.014,.022,.011)
    m.box('4b4c4d',0,0,.022,.21,.964,.014)
    for s in [-1,1]:
        m.box(IVORY,.099*s,0,.031,.009,.959,.005)
        for x in [-2,-1,0,1,2]:
            m.box(IVORY,x*.031,.414*s,.031,.016,.072,.005)
    for i in range(-4,5):
        m.box(SAND,0,i*.079,.032,.009,.051,.005)
    # Ribbed steel hangar.
    m.box(STONE,.255,-.091,.048,.205,.256,.096)
    m.box(INK,.255,-.219,.048,.166,.006,.088)
    for i in range(8):
        a=pi*i/8
        b=a+pi/8
        def arch(t,y):
            return (.255+.111*cos(t),y,.085+.09*sin(t))
        m.face([arch(a,-.225),arch(a,.044),arch(b,.044),arch(b,-.225)],SLATE if i%2 else GRAPHITE)
        for y in [-.224,.043]:
            m.face([(.255,y,.085),arch(a,y),arch(b,y)],SAND,(0,y,0))
    m.box(STONE,.214,.158,.095,.076,.079,.19)
    m.box(GLASS,.214,.158,.213,.112,.109,.06,.017)
    m.box(SAND,.214,.158,.243,.131,.124,.017)
    m.beam(INK,(.214,.158,.243),(.214,.158,.383),.008)
    for i in range(4):
        m.box(FLAG if i%2==0 else IVORY,.23+i*.027,.158,.367-i*.005,.028,.029-i*.004,.034-i*.006)
    return m


def barracks():
    m=Model('Barracks',.119)
    m.box(STONE,0,0,.014,.313,.266,.029)
    m.box(MOSS,0,0,.074,.251,.213,.099)
    for s in [-1,1]:
        m.face([(s*x,y,z) for x,y,z in [(.148,-.143,.113),(.148,.143,.113),(0,.143,.202),(0,-.143,.202)]],
               '8b944e',(s,0,1))
        for y in [-.128,0,.128]:
            m.beam(SAND,(s*.147,y,.112),(0,y,.202),.011)
        m.face([(-.13,.11*s,.103),(.13,.11*s,.103),(0,.11*s,.2)],MOSS,(0,s,0))
    m.box(INK,0,-.114,.085,.084,.011,.133)
    m.box(OAK,-.088,-.119,.052,.068,.065,.057)
    m.turned(BEAM,.144,.114,[(.012,.008),(.304,.006)],6)
    m.box(BRICK,.19,.114,.268,.092,.01,.059)
    m.box(IVORY,.182,.114,.265,.012,.011,.042)
    m.box(IVORY,.182,.114,.265,.042,.011,.012)
    return m


def bastion():
    m=Model('Bastion',.171)
    m.box('706c5b',0,0,.084,.443,.244,.167,.053)
    m.box(INK,0,0,.145,.425,.25,.038,.052)
    m.box('a69b7d',0,0,.188,.445,.278,.054,.063)
    for x in [-.113,.113]:
        m.turned(MOSS,x,.021,[(.212,.06),(.25,.055),(.271,.029)],8)
        m.beam(INK,(x,-.019,.238),(x,-.185,.238),.023)
    m.box(SAND,0,.133,.071,.12,.061,.124)
    m.box(INK,0,.164,.061,.068,.01,.11)
    return m


def bridge():
    m=Model('Viaduct',.074)
    m.box(STONE,0,0,.054,.511,.148,.033)
    m.box('846e5b',0,0,.07,.504,.126,.02)
    for s in [-1,1]:
        m.box(STONE,.159*s,0,.027,.062,.169,.054,.009)
        # Shallow steel tied arch with six suspension bars per side.
        def p(t):
            return (-.24*cos(t),.069*s,.081+.091*sin(t))
        m.beam(GRAPHITE,(-.25,.069*s,.08),(.25,.069*s,.08),.012)
        for i in range(8):
            a,b=p(pi*i/8),p(pi*(i+1)/8)
            m.beam(SLATE,a,b,.016)
            if i:
                m.beam(GRAPHITE,a,(a[0],a[1],.079),.008)
    return m


def spruce():
    m=Model('Fir',.48)
    m.turned(BEAM,0,0,[(0,.078),(.441,.053)],5)
    for j,(h,w) in enumerate([(.14,.49),(.34,.409),(.53,.31),(.695,.207)]):
        top=(.019,.02,h+.34)
        base=(0,0,h+.115)
        def tip(i):
            a=tau*i/12+j*1.66
            r=w*(1 if i%2 else .59)
            return (r*cos(a),r*sin(a),h+.091*(1-i%2)+.022*sin(14*a))
        for i in range(12):
            m.face([tip(i),tip(i+1),top],['204a47','28654f','388358','599556'][j],gain=.71+.28*(i%2))
            m.face([tip(i+1),tip(i),base],'1a4039')
    return m


def oak():
    m=Model('Orchard',.41)
    m.turned(BEAM,0,0,[(0,.069),(.571,.041)],5)
    for i in range(6):
        a=tau/5*i
        r=.259 if i<5 else .326
        x,y=(.226*cos(a),.226*sin(a)) if i<5 else (0.,0.)
        h=.503+.085*sin(i*2.7) if i<5 else .734
        c=['58864d','7d9f42','628336','739b39','376841','8cad45'][i]
        ring=[(x+r*cos(a+j*tau/6),y+r*sin(a+j*tau/6),h+.035*sin(j*5)) for j in range(6)]
        for j in range(6):
            m.face([ring[j-1],ring[j],(x,y,h+r*.94)],c,gain=.9+.14*cos(3*j))
            m.face([ring[j],ring[j-1],(x,y,h-r*.89)],'335537')
    return m


def mountain(snow):
    m=Model('Glacier' if snow else 'Foothills',.28)
    rng=Random(1815 if snow else 1890)
    # Alternating light and dark scree gullies engage the grazing key light.
    profile=[0,.162,.482,.639,.842,1.]
    n=20
    rings=[]
    for k,h in enumerate(profile):
        ring=[]
        for i in range(n):
            a=i*tau/n+.096*sin(3*i+5*k)
            r=(1-h)**.75*(.557 if i%2 else .357)*rng.uniform(.8,1.13)
            z=h+(0. if k in (0,5) else rng.uniform(-.073,.073)+.041*(1-i%2))
            ring.append((r*cos(a)+.096*h,r*sin(a)*.82-.032*h,z))
        rings.append(ring)
    for k in range(5):
        for i in range(n):
            a,b=rings[k][i-1],rings[k][i]
            c,d=rings[k+1][i],rings[k+1][i-1]
            color=['877d6c','8d8373','96958d','b0aa9a','c6bcad'][k]
            if k>=3 and snow: color='fffbef' if k==4 else 'd6e3e7'
            if k==0 and not snow: color='707a50'
            m.face([a,b,c],color,gain=rng.uniform(.76,1.09))
            if k<4:
                m.face([a,c,d],color,gain=rng.uniform(.77,1.05))
    return m


# The world campaign. Houses occupy one block, civic buildings use smaller
# ground plans and trees keep a particularly small triangle budget.
JADE = '286664'
VERMILION = 'c73a26'
CINNABAR = '9c3426'


def eaves(m,x,y,z,r,w,roof):
    # A curved four-sided pavilion roof. High corners, scooped centre.
    def ring(a,h,bend):
        return [(x+u*a,y+v*a,h+abs(u*v)*bend) for u,v in
                [(-1,-1),(0,-1),(1,-1),(1,0),(1,1),(0,1),(-1,1),(-1,0)]]
    m.skin(BRASS,[ring(r,z,.055),ring(r,z+.012,.055)],False)
    m.skin(roof,[ring(r,z+.012,.055),ring(r*.65,z+.041,.016),ring(w,z+.132,0)])


def pagoda():
    m=Model('Pagoda')
    m.box(STONE,0,0,.032,.57,.57,.064,.035)
    m.box(IVORY,0,0,.077,.5,.5,.038)
    for i in range(3):
        h=.094+.25*i
        a=.19-.034*i
        m.box(VERMILION,0,0,h+.09,a*2,a*2,.185)
        for side in range(4):
            m.front(BEAM,side,0,a+.002,h+.065,1.64*a,.123)
            for j in [-1,0,1]:
                m.front(IVORY,side,j*a*.53,a+.004,h+.078,a*.39,.07)
            m.front(BRASS,side,0,a+.008,h+.022,1.8*a,.012)
        m.box(CINNABAR,0,0,h+.157,2.32*a,2.32*a,.04)
        eaves(m,0,0,h+.16,a+.136,.047 if i==2 else a*.49,JADE)
    m.turned(BRASS,0,0,[(.86,.055),(.926,.035),(.952,.045),(.984,.023),
                           (1.014,.036),(1.034,.019),(1.16,.004)],8)
    return m


def machiya():
    m=Model('Machiya',.32)
    m.box(STONE,0,0,.045,1.04,.82,.09)
    m.box(PLASTER,0,0,.383,1,.78,.62)
    for side,d in enumerate([.39,.5,.39,.5]):
        for i in [-1,0,1]:
            for z in [.22,.558]:
                m.front(BEAM,side,i*d*.56,d+.002,z,d*.47,.22)
                m.front(SKY if z>.5 else GLASS,side,i*d*.56,d+.005,z,d*.34,.17)
                m.front(OAK,side,i*d*.56,d+.007,z,.019,.18)
    m.front(VERMILION,0,0,.403,.205,.207,.28)
    m.front(BRASS,0,0,.406,.205,.012,.28)
    for x in [-.49,.49]:
        for y in [-.39,.39]:
            m.box(BEAM,x,y,.371,.046,.046,.65)
    m.box(OAK,0,0,.345,1.08,.85,.06)
    m.hip(GRAPHITE,0,0,.36,1.24,1.08,.15,.79)
    m.hip(SLATE,0,0,.68,1.21,1.04,.31,.835)
    m.box(INK,0,0,.986,.982,.082,.094)
    return m


def stupa():
    m=Model('Stupa')
    for i in range(3):
        m.box(IVORY if i!=1 else TERRA,0,0,.037+.074*i,.65-i*.08,.65-i*.08,.074,.043)
    m.turned(BRASS,0,0,[(.22,.234),(.265,.236),(.29,.21),(.319,.224),
                        (.34,.18),(.378,.19),(.449,.142),(.56,.125),(.632,.07)],12)
    m.box(VERMILION,0,0,.655,.145,.145,.074)
    m.turned(BRASS,0,0,[(.69,.108),(.74,.079),(.766,.09),(.84,.051),(.863,.058),
                        (.934,.031),(.96,.045),(1,.02),(1.143,.003)],10)
    for i in [-1,1]:
        for j in [-1,1]:
            m.turned(COPPER,.233*i,.233*j,[(.109,.047),(.23,.052),(.315,.007)],6)
    return m


def durbar():
    m=Model('Durbar')
    m.box(IVORY,0,0,.052,.75,.64,.104)
    m.box(BRICK,0,0,.235,.6,.48,.286)
    m.box(IVORY,0,0,.392,.65,.533,.042)
    m.box(CINNABAR,0,0,.335,.31,.55,.4)
    for side in [0,2]:
        m.front(SAND,side,0,.277,.29,.234,.368)
        m.front(INK,side,0,.279,.242,.164,.27)
        for x in [-.224,.224]:
            m.front(PLASTER,side,x,.242,.222,.096,.184)
            m.front(GLASS,side,x,.244,.212,.06,.14)
    m.turned(IVORY,0,0,[(.502,.17),(.6,.151),(.665,.18),(.742,.15),(.823,.057),(.863,.019)],12)
    m.turned(BRASS,0,0,[(.804,.082),(.848,.047),(.893,.021),(.916,.032),(.987,.005)],8)
    for i in [-1,1]:
        for j in [-1,1]:
            m.turned(TERRA,i*.274,j*.214,[(.28,.061),(.446,.053),(.47,.079),(.556,.047)],8)
            m.turned(IVORY,i*.274,j*.214,[(.548,.073),(.597,.073),(.664,.019)],8)
    return m


def adobe():
    m=Model('Adobe',.4)
    m.box('d09561',0,0,.255,.98,.848,.51)
    m.box(SAND,0,0,.503,1,.868,.041)
    m.box('e7bf86',-.122,.09,.645,.73,.62,.288)
    m.box(IVORY,-.122,.09,.793,.738,.629,.042)
    m.box(BEAM,.074,-.43,.171,.227,.052,.34)
    for i in [-1,1]:
        m.front(GLASS,0,i*.32,.43,.307,.1,.134)
        for x in [-.24,0,.24]:
            m.front(OAK,i,x,.492,.26,.089,.157)
        m.front(GLASS,0,i*.158-.122,.224,.653,.106,.125)
    for x in [-.4,.171]:
        m.beam(OAK,(x,-.442,.038),(x,-.442,.42),.043)
    m.box(BEAM,-.115,-.47,.404,.75,.238,.037)
    for x in [-.404,-.118,.171]:
        m.box(TERRA,x,.327,.874,.102,.118,.167)
    return m


def kasbah():
    m=Model('Kasbah')
    m.box('cc8452',0,0,.171,.603,.522,.342)
    m.box(SAND,0,0,.36,.618,.544,.05)
    m.front(SAND,0,0,.264,.15,.219,.3)
    m.front(BEAM,0,0,.268,.131,.15,.262)
    for x in [-.25,.25]:
        for y in [-.208,.208]:
            m.skin('e3a564',[[(x+u*a,y+v*a,h) for u,v in [(-1,-1),(1,-1),(1,1),(-1,1)]]
                             for a,h in [(.11,0),(.079,.535)]])
            m.box(BRICK,x,y,.523,.184,.184,.032)
            m.box(IVORY,x,y,.551,.192,.19,.027)
            for i in [-.069,.069]:
                for j in [-.069,.069]:
                    m.box(SAND,x+i,y+j,.592,.048,.048,.072)
            m.front(BEAM,0 if y<0 else 2,x,.303,.433,.037,.074)
    m.box(SAND,0,.069,.492,.28,.261,.271)
    m.box(BRICK,0,.069,.639,.306,.272,.037)
    m.hip(JADE,0,.069,.655,.349,.309,.177,.084)
    return m


def mission():
    m=Model('Mission',.32)
    m.box('f1bc84',0,.065,.299,1,.73,.598)
    m.hip(BRICK,0,.065,.572,1.157,.909,.368,.849)
    m.box(TERRA,0,.065,.929,.996,.072,.073)
    m.box(STONE,0,-.429,.049,1.067,.376,.098)
    m.front(BEAM,0,0,.303,.254,.19,.4)
    for x in [-.307,.307]:
        m.front(COPPER,0,x,.307,.316,.172,.24)
        m.front(INK,0,x,.31,.316,.11,.195)
    for i in [-1,1]:
        for y in [-.12,.19]:
            m.front(GLASS,i,y,.502,.26,.108,.22)
    for x in [-.48,-.154,.154,.48]:
        m.box(PLASTER,x,-.53,.309,.046,.046,.53)
    m.box(IVORY,0,-.454,.529,1.12,.337,.058)
    m.hip(TERRA,0,-.35,.551,1.211,.62,.107,.929)
    m.box(SAND,-.359,.112,.795,.143,.129,.461)
    return m


def civic():
    m=Model('Capitol')
    for i in range(4):
        m.box(STONE if not i else SAND,0,0,i*.032+.016,.885-i*.07,.65-i*.045,.032)
    m.box(IVORY,0,0,.254,.573,.33,.264)
    for sign in [-1,1]:
        for i in range(-2,3):
            m.front(GLASS,sign+1,i*.113,.168,.243,.065,.146)
        for i in [-.28,-.17,-.074,.074,.17,.28]:
            m.turned(PLASTER,i,sign*.216,[(.123,.025),(.359,.021)],6)
    m.box(IVORY,0,0,.39,.706,.52,.055)
    m.hip(JADE,0,0,.408,.74,.57,.091,.501)
    m.turned(IVORY,0,0,[(.46,.148),(.53,.154),(.555,.146),(.626,.146),(.637,.173)],12)
    m.turned(COPPER,0,0,[(.636,.175),(.732,.151),(.798,.094),(.824,.044)],12)
    m.turned(BRASS,0,0,[(.816,.041),(.89,.04),(.935,.006)],8)
    return m


def deco():
    m=Model('Deco')
    for w,h,z in [(.521,.242,0),(.4,.408,.242),(.295,.228,.65),(.223,.132,.878)]:
        m.box('ddc6a4',0,0,z+h/2,w,w,h,.026)
        for side in range(4):
            for i in [-1,0,1]:
                m.front(GLASS,side,i*w*.286,w/2+.002,z+h*.463,w*.174,h*.8)
                m.front(SKY,side,i*w*.286,w/2+.003,z+h*.68,w*.114,h*.206)
        m.box(SAND,0,0,z+h-.018,w+.019,w+.019,.027)
    m.turned(COPPER,0,0,[(1.01,.126),(1.097,.073),(1.133,.064)],8)
    m.turned(BRASS,0,0,[(1.13,.038),(1.328,.006)],6)
    return m


def stilts():
    m=Model('Stilts',.36)
    for x in [-.413,.413]:
        for y in [-.342,.268]:
            m.box(BEAM,x,y,.246,.06,.069,.492)
    m.box('af7037',0,0,.365,1.069,.939,.105)
    m.box(SAND,0,.067,.55,.922,.688,.314)
    m.front(OAK,0,-.145,.279,.532,.246,.301)
    for s in [-1,1]:
        for x in [-.099,.159]:
            m.front(GLASS,s,x,.462,.552,.105,.134)
        m.beam(OAK,(s*.128-.144,-.694,.025),(s*.128-.144,-.428,.398),.046)
    for i in range(4):
        m.box(BEAM,-.144,-.652+i*.055,.071+i*.084,.29,.081,.028)
    m.hip('945639',0,.03,.686,1.244,1.059,.456,.97)
    m.box(BEAM,0,.03,1.134,1.142,.085,.083)
    return m


def tukul():
    m=Model('Tukul')
    m.turned('db8957',0,0,[(0,.426),(.51,.387)],10)
    m.turned('f6d9a6',0,0,[(.185,.419),(.291,.417)],10)
    m.box(BEAM,0,-.382,.204,.225,.144,.408)
    m.turned('a97539',0,0,[(.466,.574),(.542,.58),(.782,.276)],10)
    m.turned('dca758',0,0,[(.764,.329),(.942,.069),(.962,.04)],10)
    m.turned(OAK,0,0,[(.906,.066),(1.06,.025)],6)
    return m


def court():
    m=Model('GreatCourt')
    m.box('d68c59',0,0,.194,.71,.534,.388)
    m.box(SAND,0,0,.371,.723,.55,.041)
    for i in [-1,0,1]:
        x=i*.245
        h=.775-abs(i)*.215
        m.skin('ecab70',[[(x+u*a,-.201+v*a,z) for u,v in [(-1,-1),(1,-1),(1,1),(-1,1)]]
                         for a,z in [(.105,0),(.067,h)]])
        m.turned(IVORY,x,-.201,[(h,.052),(h+.099,.006)],6)
        m.front(BEAM,0,x,.307,.132,.102,.264)
        for j in range(1,4):
            m.box(BEAM,x,-.205,h-.115*j,.201,.205,.025)
    for i in range(-3,4):
        m.box('e9b572',i*.108,.224,.428,.047,.066,.17)
    return m


def palm():
    m=Model('Palm')
    m.skin('896042',[[(x+r*cos(i*tau/5),r*sin(i*tau/5),z) for i in range(5)]
                     for x,z,r in [(-.132,0,.066),(-.036,.424,.047),(0,.848,.041)]])
    for i in range(9):
        a=i*tau/9
        peak=.928+i%3*.059
        radius=.57-i%3*.061
        def p(u,v,z):
            return (u*cos(a)-v*sin(a),u*sin(a)+v*cos(a),z)
        tip=p(radius,0,peak-.289)
        ridge=p(radius*.54,0,peak)
        for s in [-1,1]:
            edge=p(radius*.54,s*.111,peak-.09)
            for triangle in [[p(0,0,.843),ridge,edge],[ridge,tip,edge]]:
                m.face(triangle,['608747','7c9d43','386e42'][i%3],(0,0,1))
                m.face(triangle,'42663d',(0,0,-1))
    return m


def acacia():
    m=Model('Acacia')
    m.turned(BEAM,0,0,[(0,.071),(.416,.038)],5)
    for i in range(3):
        a=i*tau/3
        x,y,h=.26*cos(a),.26*sin(a),.613+.083*i
        m.beam(BEAM,(0,0,.35),(x,y,h),.053)
        m.turned(['708936','879743','a0a44c'][i],x,y,[(h-.037,.11),(h+.026,.392),(h+.152,.236)],6)
    return m


def main():
    require(bpy.app.background and bpy.app.version[:2]==(3,6),'Use Blender 3.6 in background')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if 'io_scene_gltf2' not in bpy.context.preferences.addons:
        bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
    m=bpy.data.materials.new('Kiln-fired enamel')
    m.use_nodes=True
    nodes=m.node_tree
    paint=nodes.nodes.new('ShaderNodeVertexColor')
    paint.layer_name='Paint'
    bsdf=nodes.nodes.get('Principled BSDF')
    nodes.links.new(paint.outputs['Color'],bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value=.61
    rows=[
        (townhouse('Townhouse',BRICK,'eec384'),(1,1,1)),
        (townhouse('Mansard',SLATE,'e4ca9f',True),(1,1,1)),
        (townhouse('Konak',TERRA,PLASTER),(1,1,1)),
        (clocktower(),(1,1,1)),
        (domed('Mosque'),(1.7,1.7,1.7)),
        (domed('Cathedral'),(1.7,1.7,1.7)),
        (foundry(),(2.6,2.6,2.6)),
        (barracks(),(4,4,4)),
        (harbour(),(1.69,1.69,1.69)),
        (airfield(),(1.4,1.4,1.4)),
        (bridge(),(2.51,2.51,2.51)),
        (bastion(),(2.7,2.7,2.7)),
        (spruce(),(.72,.72,1.19)),
        (oak(),(1,1,1)),
        (mountain(False),(1.23,1.23,1)),
        (mountain(True),(1.23,1.23,1)),
        (pagoda(),(1.45,1.45,1.45)),
        (machiya(),(1,1,1)),
        (stupa(),(1.45,1.45,1.45)),
        (durbar(),(1.45,1.45,1.45)),
        (adobe(),(1,1,1)),
        (kasbah(),(1.45,1.45,1.45)),
        (mission(),(1,1,1)),
        (civic(),(1.45,1.45,1.45)),
        (deco(),(1.45,1.45,1.45)),
        (stilts(),(1,1,1)),
        (tukul(),(1,1,1)),
        (court(),(1.45,1.45,1.45)),
        (palm(),(1,1,1)),
        (acacia(),(1,1,1)),
    ]
    for i,(obj,s) in enumerate(rows):
        obj.save(i,m,s)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                v=area.spaces.active
                v.shading.color_type='VERTEX'
                v.overlay.show_overlays=False
                v.clip_start=.005
                v.region_3d.view_rotation=Euler((.88,0,.36)).to_quaternion()
                v.region_3d.view_distance=16.2
                v.region_3d.view_location=(0,0,.47)
    target=HERE.parents[1]/'src/models/assets/architecture.glb'
    out=HERE/'output'
    out.mkdir(exist_ok=True)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(out/'architecture.blend'),compress=True)
    export(target)
    print('Wrote',target,target.stat().st_size,'bytes')


if __name__=='__main__':
    main()
