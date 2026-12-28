"""Ballfront ceremonial and field equipment, generated in Blender 3.6.

All measurements use a sphere of radius .43. The local frame has +Y up,
+Z forward and the origin at the centre of the countryball. Surface strips
run in their own tangent frames so the trim wraps the underlying fabric.
"""
from collections import defaultdict
from math import cos, pi, sin, sqrt, tau
import bpy
from mathutils import Vector as V
from recipes.sentry import material

# For painted metal, carry the material roughness into the runtime polish
# attribute. Keep each dye in a separate group for national colour variants.
PAINT = {
    'Serge': ('#25415c', .76, .03),
    'Midnight': ('#15273f', .69, .09),
    'Satin': ('#426282', .54, .12),
    'Patent': ('#131b29', .24, .32),
    'Leather': ('#74412f', .55, .06),
    'Edge': ('#c48052', .49, .08),
    'Welt': ('#3f2923', .6, .04),
    'Steel': ('#556676', .34, .5),
    'DullGold': ('#bb7028', .39, .51),
    'Bullion': ('#ffbd43', .31, .56),
    'Lustre': ('#ffeb87', .25, .55),
    'Porcelain': ('#fff4cc', .39, .12),
    'Cockade': ('#b32135', .29, .18),
    'Canvas': ('#85875e', .74, .02),
    'Binding': ('#545537', .72, .02),
    'Wood': ('#99542e', .46, .03),
}


def circle(radius, y, n=48):
    return [(radius*sin(tau*i/n), y, radius*cos(tau*i/n)) for i in range(n)]


def sphere(a, y, lift):
    r = sqrt((.43+lift)**2-y*y)
    return V((r*sin(a), y, r*cos(a)))


class Piece:
    def __init__(self):
        self.meshes = defaultdict(lambda: ([], [], []))

    def add(self, dye, points, faces, smooth=True):
        xyz, polys, flags = self.meshes[dye]
        base = len(xyz)
        xyz.extend(points)
        for face in faces:
            polys.append([k+base for k in face])
            flags.append(smooth)

    def rows(self, dye, rows, cap=False):
        n = len(rows[0])
        faces = []
        for j in range(1, len(rows)):
            for i in range(n):
                a = (j-1)*n + i
                b = (j-1)*n + (i+1)%n
                faces.append((a,b,b+n,a+n))
        if cap:
            faces.extend((list(reversed(range(n))), list(range(n*(len(rows)-1),n*len(rows)))))
        self.add(dye, [p for row in rows for p in row], faces)

    def lathe(self, dye, profile, reshape=lambda p: p, n=48, cap=True):
        self.rows(dye, [[reshape(V(v)) for v in circle(r,y,n)] for r,y in profile],cap)

    def tube(self, dye, points, r, n=6, cap=True):
        points = list(map(V,points))
        rows = []
        alt = V((0,1,0))
        for i,p in enumerate(points):
            t = (points[min(i+1,len(points)-1)]-points[max(0,i-1)]).normalized()
            if abs(t.dot(alt))>.98:
                alt = V((0,0,1)) if abs(t.z)<.9 else V((1,0,0))
            a = t.cross(alt).normalized()
            alt = a.cross(t).normalized()
            rows.append([p+(alt*cos(tau*j/n) + a*sin(tau*j/n))*r for j in range(n)])
        self.rows(dye, rows, cap)

    def faceplate(self, dye, origin, radius, thickness, n=20):
        x,y,z = origin
        self.lathe(dye,[(radius,-thickness*.5),(radius,0),(radius*.87,thickness*.5)],
                   lambda p:(x+p.x,y-p.z,z+p.y),n)

    def star(self, dye, origin, radius, height):
        x,y,z = origin
        ring = [(x + sin(a*pi/5)*radius*(.46 if a%2 else 1),
                 y + cos(a*pi/5)*radius*(.46 if a%2 else 1),z) for a in range(10)]
        self.add(dye,[(x,y,z+height)]+ring,[(0,(i+1)%10+1,i+1) for i in range(10)],False)

    def block(self, dye, position, size, radius=.006, turn=0):
        x,y,z = position
        w,h,d = (s/2 for s in size)
        r = min(w*.96,h*.96,d*.96,radius)
        faces = []
        for dz, bevel in [(-d,.16),(-d+r,1),(d-r,1),(d,.16)]:
            row = []
            for j in range(4):
                for i in range(3):
                    t = j*pi/2+i*pi/4
                    u = (w-r)*(1 if j in (0,3) else -1) + cos(t)*r*bevel
                    v = (h-r)*(1 if j<2 else -1) + sin(t)*r*bevel
                    row.append((x+cos(turn)*u-sin(turn)*v,y+sin(turn)*u+cos(turn)*v,z+dz))
            faces.append(row)
        self.rows(dye,faces,True)

    def store(self,root,prefix):
        for dye,(coords,faces,smooth) in self.meshes.items():
            name = prefix+'_'+dye
            mat = bpy.data.materials.get(dye) or material(dye,*PAINT[dye])
            data = bpy.data.meshes.new(name)
            data.from_pydata([(x,-z,y+.43) for x,y,z in coords],[],faces)
            data.materials.append(mat)
            data.polygons.foreach_set('use_smooth',smooth)
            data.update()
            obj = bpy.data.objects.new(name,data)
            bpy.context.scene.collection.objects.link(obj)
            obj.parent = root


def peaked_cap(root):
    cap = Piece()
    # Higher at the brow, pinched between the band and flared crown. A
    # shallow stitched recess and seven radial seams catch the raking light.
    def shape(p):
        return (p.x, p.y+.142*p.z+.003*sin(11*p.x), p.z+.014)
    cap.lathe('Midnight',[(.354,.171),(.395,.171),(.406,.18),(.408,.282),(.385,.295)],n=64)
    cap.lathe('Serge',[(.38,.261),(.418,.292),(.454,.323),(.484,.347),
                       (.502,.372),(.508,.393),(.505,.406),(.488,.424),
                       (.453,.438),(.398,.447),(.318,.45),(.24,.456),
                       (.178,.468),(.137,.48),(.084,.485),(.02,.486)],shape,64)
    cap.lathe('Bullion',[(.5,.38),(.512,.383),(.512,.397),(.507,.401)],shape,64,False)
    cap.lathe('Satin',[(.439,.441),(.434,.446),(.421,.447),(.414,.443)],shape,64,False)
    for i in range(7):
        a = tau*(i+.5)/7
        cap.tube('Satin', [shape(V((r*sin(a),y,r*cos(a))))
                           for r,y in [(.048,.486),(.09,.484),(.136,.48),(.185,.469),
                                       (.236,.457),(.316,.452),(.398,.447),(.418,.445)]],.004,5)
    cap.lathe('DullGold',[(.051,.477),(.054,.493),(.041,.50)],shape,22)
    cap.lathe('Bullion',[(.041,.5),(.032,.506),(.026,.507)],shape,22)
    # Patent peak with a curved cutaway, brass lip and two stitched bands.
    def visor(a,q,h=0):
        r = .383 + q*(.035+.164*cos(a*1.26)**2)
        return (r*sin(a), .212 - q*.036-.029*sin(a)**2+h, r*cos(a))
    cap.rows('Patent',[[visor(1.26*(i/20-1),q,h)
                        for q,h in [(0,0),(.45,0),(.95,.002),(1,.01),(1,.021),(.96,.027),(.4,.027),(0,.027)]]
                       for i in reversed(range(41))],True)
    cap.tube('Bullion',[visor(1.22*(i/18-1),.986,.022) for i in range(37)],.0065)
    cap.tube('Steel',[visor(1.10*(i/16-1),.84,.029) for i in range(33)],.0035,5)
    cap.lathe('DullGold',[(.408,.192),(.414,.195),(.412,.207),(.407,.209)],n=56,cap=False)
    cap.lathe('Bullion',[(.403,.282),(.415,.282),(.415,.294),(.407,.297)],n=56,cap=False)
    # Twisted gold chin braid tied to domed buttons at the temples.
    for offset,dye in [(0,'Bullion'),(pi,'Lustre')]:
        cord = []
        for i in range(97):
            a = (i/48-1)*1.36
            phase = i*.95+offset
            radius = .421+.005*sin(phase)
            cord.append((radius*sin(a),.241+.017*a*a+.005*cos(phase),radius*cos(a)))
        cap.tube(dye,cord,.009,5)
    for side in (-1,1):
        cap.lathe('Bullion',[(.034,-.018),(.035,.014),(.029,.023),(.012,.029)],
                  lambda p: (side*(.411+p.y),.261-p.x*side,.097+p.z),16)
    # Rosette, raised star and paired chased wings with stepped feathers.
    for dye,r,z in [('Patent',.092,.466),('DullGold',.085,.48),
                    ('Bullion',.078,.49),('Cockade',.065,.501)]:
        cap.faceplate(dye,(0,.385,z),r,.026,28)
    cap.star('DullGold',(0,.385,.514),.058,.009)
    cap.star('Lustre',(0,.388,.518),.052,.016)
    wings = Piece()
    for side in (-1,1):
        for i in range(3):
            t = .139 + i*.026
            w = .094+i*.055
            wings.block('DullGold',(side*t, .342+i*.036,.447),(.108+i*.056,.032,.036),.01,.155*side)
            wings.block('Bullion',(side*t, .347+i*.036,.458),(.108+i*.056,.025,.031),.01,.155*side)
            wings.tube('Lustre',[(side*(t-w*.5),.355+i*.036-.08*w,.474),
                              (side*(t+w*.5),.355+i*.036+.08*w,.474)],.003,4)
        # The visor carries a discreet embroidered oak spray on each side.
        for i in range(5):
            a = (.16+i*.142)*side
            cap.tube('Bullion',[visor(a-.048*side,.53,.032),visor(a+.065*side,.69,.032)],.006,5)
    # Mould the wings to the bell. A straight projecting insignia would
    # appear to float when seen from the side.
    for dye,(pts,polys,flags) in wings.meshes.items():
        cap.add(dye,[(x, y, z - x*x*.88 + .02 + (y-.38)*.36) for x,y,z in pts],polys)
    cap.store(root,'Officer')


def dress(root):
    tunic = Piece()
    def coat(a,t,inset=0):
        # Deep central opening: flag crest remains visible below the eyes.
        y = -.403 + t*(.291-.206*max(0,cos(a))**4)
        return sphere(a,y,.014+inset)
    tunic.rows('Midnight',[[coat(tau*i/64,t) for i in range(64)]
                           for t in [-.083, -.054,0,.06,.16,.32,.54,.72,.88,1]])
    tunic.lathe('Midnight',[(.061,-.428),(.142,-.425),(.174,-.406)],n=48)
    tunic.tube('Bullion',[coat(tau*i/60,1,.003) for i in range(61)],.008,6,False)
    tunic.tube('Satin',[coat(tau*i/60,.87,.004) for i in range(61)],.0055,5,False)
    # Twin shoulder cords and small striped campaign medals on the lapel.
    for j in range(2):
        tunic.tube('Bullion',[sphere(1.15+i*.075,-.123-.076*sin(i*pi/15)-.03*j,.026) for i in range(16)],.009)
    for i in range(2):
        a = -.815-.265*i
        medal = Piece()
        medal.block('Cockade' if i == 0 else 'Satin',(0,0,0),(.062,.073,.022))
        for side in (-1,1):
            medal.block('Porcelain',(side*.016,0,.012),(.008,.070,.006))
        medal.block('DullGold',(0,.039,.012),(.075,.016,.011))
        medal.faceplate('DullGold',(0,-.061,.014),.039,.019)
        medal.faceplate('Bullion',(0,-.061,.026),.033,.012)
        medal.star('Lustre',(0,-.061,.033),.025,.008)
        for dye,(pts,polys,flags) in medal.meshes.items():
            center = -.253 + .037*i
            tunic.add(dye,[sphere(a+x/.38,center+y*.83,z+.031) for x,y,z in pts],polys)
    tunic.store(root,'OfficerCoat')


def infantry(root):
    field = Piece()
    # Leather ear protection and system of straps over the enamel sphere.
    for side in (-1,1):
        for dye,width,lift in [('Welt',.154,.021),('Leather',.112,.028)]:
            field.rows(dye,[[sphere(side*1.43+da,y,lift+h)
                             for da,h in [(-width,0),(0,0),(width,0),(width,-.029),(-width,-.029)]]
                            for y in [-.215,-.176,-.119,-.06,0,.062,.118,.175]])
        field.lathe('Bullion',[(.029,-.011),(.029,.008),(.022,.014)],
                    lambda p:(side*(.45+p.y),.044-p.x*side,.06+p.z),12)
        for j in range(4):
            a = side*(.16+j*.066)
            field.tube('Edge',[(sin(t)*.407,.237,cos(t)*.407) for t in [a-.018,a+.018]],.004,4)
        field.tube('Bullion',[(sin(a)*.419,.241,cos(a)*.419)
                              for a in [side*(.176+i*.053) for i in range(7)]],.006,5)
        for i in range(3):
            a=side*(.23+i*.106)
            field.tube('Bullion',[(sin(a)*.422,.234,cos(a)*.422),
                                  (sin(a+side*.051)*.419,.263,cos(a+side*.051)*.419)],.009,5)
    field.store(root,'Kit')

    sling = Piece()
    # Canvas knapsack with flap, stitched edge and blanket roll.
    sling.block('Binding',(0,-.046,-.438),(.437,.331,.185),.034)
    sling.block('Canvas',(0,-.012,-.484),(.438,.226,.113),.032)
    sling.lathe('Canvas',[(.053,-.289),(.073,-.26),(.077,.26),(.053,.289)],
                lambda p:(p.y,.102-p.x,-.447+p.z),16)
    for side in (-1,1):
        sling.block('Leather',(side*.14,-.044,-.53),(.041,.297,.034))
        sling.lathe('Welt',[(.08,-.022),(.083,-.019),(.083,.019),(.08,.022)],
                    lambda p:(p.y+.14*side,.102-p.x,-.447+p.z),16,False)
        sling.block('Bullion',(side*.14,-.083,-.549),(.053,.056,.014))
    # Field belt with cartridge pouches. The opening frames the flag device.
    # Wrap with the upper and lower edges of the strap following the ball.
    sling.rows('Welt',[[sphere(.947+i*.11,y,lift)
                        for y,lift in [(-.22,.012),(-.169,.012),(-.165,.005),(-.222,.005)]]
                        for i in range(41)],True)
    sling.tube('Edge',[sphere(.94+i*.11,-.165,.013) for i in range(41)],.004,5)
    for i in range(2):
        a = -1.03 - i*.385
        satchel = Piece()
        satchel.block('Welt',(0,0,0),(.121,.142,.063),.017)
        satchel.block('Leather',(0,.032,.032),(.123,.078,.024),.009)
        satchel.faceplate('Bullion',(0,.015,.044),.012,.012,10)
        for dye,(pts,polys,flags) in satchel.meshes.items():
            sling.add(dye,[sphere(a+x/.38,y-.187,z+.04) for x,y,z in pts],polys)
    # A miniature walnut-stock service rifle. The dark metal and warm
    # stock stay distinguishable at board scale.
    arm = Piece()
    arm.block('Wood',(0,-.191,0),(.111,.231,.133),.018)
    arm.block('Welt',(0,-.293,0),(.125,.036,.146),.009)
    arm.block('Wood',(0,.111,0),(.085,.428,.121),.015)
    arm.block('Patent',(0,.198,.035),(.079,.302,.071),.01)
    arm.lathe('Steel',[(.026,.31),(.027,.49),(.021,.616)],n=12)
    arm.lathe('Patent',[(.029,.584),(.029,.631),(.023,.637)],n=12)
    arm.block('Steel',(0,.574,.015),(.066,.033,.077))
    arm.block('Steel',(0,.128,.075),(.016,.117,.016))
    arm.tube('Bullion',[(0,.09,.077),(.051,.09,.078)],.011,8)
    for y in [-.236,-.107,.28,.35]:
        arm.block('Welt',(0,y,0),(.115,.025,.147) if y < 0 else (.096,.028,.126),.004)
    arm.tube('Leather',[(0,-.223,-.056),(0,-.114,-.114),(0,.124,-.145),(0,.292,-.06)],.017)
    arm.block('Leather',(0,-.008,.023),(.123,.108,.164),.026)
    for dye,(pts,polys,flags) in arm.meshes.items():
        sling.add(dye,[(.437+x+.211*y,-.106+.977*y,.179+z) for x,y,z in pts],polys)
    sling.store(root,'Infantry')


def fittings(root):
    standard_bearer(root)
    peaked_cap(root)
    dress(root)
    infantry(root)


def standard_bearer(root):
    """Turned brass ferrules and a stacked lance head for the menu colours."""
    pole = Piece()
    pole.lathe('Wood', [(.007, 0), (.006, .64), (.0056, .987)], n=16)
    pole.lathe('Steel',[(.009, 0),(.009,.018),(.007,.06)],n=16)
    for y in (.33,.38,.693,.707,.96,.972,.984):
        pole.lathe('Bullion',[(.0067,y),(.0083,y+.001),(.0083,y+.005),(.0067,y+.006)], n=16)
    pole.lathe('DullGold',[(.008,.99),(.018,.995),(.018,1),(.009,1.007),(.009,1.015)])
    pole.lathe('Lustre',[(.008,1.013),(.021,1.027),(.014,1.045),(.0008,1.092)], n=8)
    pole.faceplate('Bullion',(0,1.01,0),.018,.018)
    pole.star('Cockade',(0,1.01,.01),.015,.004)
    for side in (-1,1):
        pole.tube('Bullion',[(side*(.009+.008*sin(t*pi)),.983-t*.16,.006*t) for t in [i/10 for i in range(11)]], .0017)
        pole.lathe('DullGold',[(.007,.798),(.005,.816),(.003,.824)],lambda p:(p.x+side*.009,p.y,p.z+.006),n=10)
    pole.store(root,'Standard')
