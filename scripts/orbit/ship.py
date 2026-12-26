"""Build the Kestrel 07 orbital rescue craft. Blender 3.6.x, no extra packages.

blender --background --factory-startup --python-exit-code 1 --python scripts/orbit/ship.py
To save a layered .blend too, append -- --source /tmp/ship.blend
Options after --: --quick skips baked occlusion, --raw skips buffer compaction.
Meters, +Y nose, +Z up. The glTF exporter converts this to -Z nose, +Y up.
"""
from collections import defaultdict
from math import cos, radians, sin, sqrt, tau
from pathlib import Path
import argparse
import json
import struct
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

BASE = Path(__file__).resolve().parents[2]
DRAW = defaultdict(lambda: [[], []])
section = 'Airframe'
SHELL = 'Pale ceramic'
PAINT = 'Enamel'
IRON = 'Iron'
GLASS = 'Flight deck'
INK = 'Insignia'
HOT = 'Engine'
LAMP = 'Light'
ALLOYS = {
    SHELL: (.38, .22), PAINT: (.31, .34), IRON: (.44, .74),
    GLASS: (.12, .7), INK: (.6, .15), HOT: (.57, .36), LAMP: (.21, .05),
}
white = SHELL, 'e9e5d8'
ivory = SHELL, 'd2d5cd'
grey = SHELL, '98a5a7'
navy = PAINT, '193040'
orange = PAINT, 'ff5720'
gold = PAINT, 'fdbf38'
steel = IRON, '778491'
bright = IRON, 'b7c0c1'
brass = IRON, 'bb8656'
blue = IRON, '38455a'
graphite = IRON, '343d45'
dark = IRON, '20252d'
black = INK, '0c141b'
decal = INK, 'f5edd6'
glass = GLASS, '683c24'
jet = HOT, '0098e8'
ice = HOT, '57eeff'
red = LAMP, 'ff3210'
amber = LAMP, 'ff9921'
green = LAMP, '00ffc3'
led = LAMP, 'b0f9ff'


def add(color, vertices, faces, bevel=0):
    verts, polys = DRAW[(section, color, bevel)]
    k = len(verts)
    verts.extend(vertices)
    polys.extend(tuple(i + k for i in face) for face in faces)


def skin(color, rings, bevel=0, closed=False):
    n = len(rings[0])
    faces = []
    for j in range(len(rings) - (0 if closed else 1)):
        a, b = n*j, n*((j+1) % len(rings))
        for i in range(n):
            nxt = (i+1) % n
            faces.append((a+i, a+nxt, b+nxt, b+i))
    if not closed:
        faces.extend([tuple(reversed(range(n))), tuple(range(n*(len(rings)-1), n*len(rings)))])
    add(color, [v for ring in rings for v in ring], faces, bevel)


def plate(color, coords, thickness, bevel=0):
    skin(color, [coords, [tuple(Vector(p) + Vector(thickness)) for p in coords]], bevel)


def wing(color, xy, z, h, bevel=0):
    plate(color, [(x,y,z) for x,y in xy], (0,0,h), bevel)


def block(color, p, size, bevel=0):
    x,y,z = p
    u,v,w = (s/2 for s in size)
    wing(color, [(x-u,y-v),(x+u,y-v),(x+u,y+v),(x-u,y+v)],z-w,2*w,bevel)


def rod(color, start, end, r, n=8, end_radius=None):
    a,b = Vector(start),Vector(end)
    axis = (b-a).normalized()
    u = axis.orthogonal().normalized()
    v = axis.cross(u)
    ray = [u*cos(tau*i/n)+v*sin(tau*i/n) for i in range(n)]
    skin(color, [[tuple(center+normal*size) for normal in ray]
                 for center,size in [(a,r),(b,end_radius or r)]])


def tube(color, x, y0, y1, z, radius, end_radius=None, n=16):
    rod(color, (x,y0,z), (x,y1,z), radius, n, end_radius)


def cross(x,y,z,rx,rz,trim=.26):
    return [(x+rx*u,y,z+rz*v) for u,v in [
        (-1,1-trim),(-1+trim,1),(1-trim,1),(1,1-trim),
        (1,-1+trim),(1-trim,-1),(-1+trim,-1),(-1,-1+trim)]]


def fuselage(color, slices, bevel=.012, trim=.26):
    skin(color,[cross(*s, trim) for s in slices],bevel)


def band(color, x, z, profile, start=0, end=360, n=32):
    """Wrap a folded sheet around a cylindrical section, angles from top."""
    angles = [radians(start+(end-start)*i/n) for i in range(n+(end-start < 360))]
    rings = [[(x+sin(a)*r,y,z+cos(a)*r) for y,r in profile] for a in angles]
    skin(color, rings, closed=end-start == 360)


def collar(color, x, y0, y1, r, h=.022, z=0, n=32):
    band(color, x,z, [(y0,r-h),(y0,r),(y1,r),(y1,r-h)], n=n)


def stripe(color, x, y0, y1, r, angle, arc, h=.026, z=0, n=6):
    band(color, x,z, [(y0,r-h),(y0,r),(y1,r),(y1,r-h)],angle-arc/2,angle+arc/2,n)


def radial_box(color, x, z, a, r, y0, y1, width, height, skew=0):
    u,v=sin(a),cos(a)
    skin(color,[[(x+u*(rd+h)+v*w,y,z+v*(rd+h)-u*w)
                 for w,h in [(-width,0),(width,0),(width,height),(-width,height)]]
                for y,rd in [(y0,r),(y1,r+skew)]])


def label(color, text, origin, axis_x, axis_y, size):
    """Hand-drawn stencils oriented on a planar surface."""
    dx = Vector(axis_x).normalized()*size
    dy = Vector(axis_y).normalized()*size
    # Numerals are cut from whole plates, with small breaks for stencil ties.
    if text == "07":
        for polygon in [
            [(-5.55,-2.5),(-4.55,-3.5),(-3.42,-3.5),(-3.42,-2.25),(-3.94,-2.25),(-4.25,-1.94),
             (-4.25,1.94),(-3.94,2.25),(-3.42,2.25),(-3.42,3.5),(-4.55,3.5),(-5.55,2.5)],
            [(-.51,-2.5),(-1.51,-3.5),(-2.59,-3.5),(-2.59,-2.25),(-2.12,-2.25),(-1.81,-1.94),
             (-1.81,1.94),(-2.12,2.25),(-2.59,2.25),(-2.59,3.5),(-1.51,3.5),(-.51,2.5)],
            [(.5,3.5),(5.55,3.5),(5.55,2.15),(2.595,-3.5),(1.072,-3.5),(4.13,2.24),(.5,2.24)]
        ]:
            add(color,[tuple(Vector(origin)+dx*x+dy*y) for x,y in polygon],[tuple(range(len(polygon)))])
        return
    if text != '+':
        raise ValueError('Unknown stencil')
    # Five bars, the centre one extended across the fin.
    start = Vector(origin) - dx*2.5 - dy*3.5
    for row in range(1,6):
        x0,width = (0,5) if row == 3 else (2,1)
        p = start + dx*x0 + dy*row
        add(color,[tuple(p+dx*x+dy*y) for x,y in
                   [(0,0),(width,0),(width,1),(0,1)]],[(0,1,2,3)])


def hull():
    global section
    section='01 • Pressure hull'
    fuselage(graphite, [
        (0,5.4,.05,.16,.11),(0,4.86,.05,.43,.225),
        (0,2.4,.028,.78,.488),(0,.62,.06,1.137,.59),
        (0,-1.96,.02,1.09,.61),(0,-3.36,0,.847,.455),
        (0,-3.81,0,.574,.278)], .025)
    fuselage(white,[(0,5.305,.069,.23,.146),(0,4.83,.117,.479,.212),
                    (0,3.1,.152,.696,.312),(0,2.4,.18,.794,.38)],.024)
    fuselage(orange, [(0,4.52,.138,.545,.23),(0,4.26,.138,.579,.256)], .006)
    fuselage(blue,[(0,5.4,.06,.166,.117),(0,5.264,.063,.276,.164)])
    block(black,(0,5.394,.088),(.246,.05,.084),.011)
    block(led,(0,5.424,.087),(.153,.01,.021))
    # Forward scatter shield, rangefinder glass, latches and a rescue emblem.
    def nose(color, points, offset=.006):
        plate(color,[(x,y,.464+(3.1-y)*.078+offset) for x,y in points],(0,0,.009))
    nose(ivory,[(-.291,3.209),(-.392,3.901),(-.259,4.127),(.259,4.127),(.392,3.901),(.291,3.209)])
    nose(navy,[(-.191,3.467),(-.191,3.648),(0,3.824),(.191,3.648),(.191,3.467),(0,3.643)],.019)
    nose(orange,[(-.133,3.337),(0,3.468),(.133,3.337)],.019)
    for s in (-1,1):
        for y in (3.331,3.935):
            z=.493+(3.1-y)*.078
            rod(steel,(s*.26,y,z-.012),(s*.26,y,z),.024,6)
        # Heat insulation seams trace both sides of the nose.
        rod(steel,(s*.295,4.873,.307),(s*.529,3.106,.446),.012)
        rod(white,(s*.293,4.991,.311),(s*.463,4.849,.235),.022)
        p=[(.364,4.817,.014),(.641,3.652,.045),(.633,3.651,.211),(.42,4.799,.16)]
        plate(graphite,[(s*x,y,z) for x,y,z in p],(-s*.056,0,0),.009)
        # Cinched cheek plates below the windscreen.
        fuselage(ivory,[(.551*s,3.11,.126,.176,.155),(.768*s,1.45,.123,.248,.362),
                         (.85*s,-.985,.107,.324,.438)],.024)
        fuselage(orange,[(.881*s,1.76,.071,.112,.228),(.992*s,.34,.112,.147,.273)],.018)
        fuselage(navy,[(.47*s,3.17,-.091,.198,.135),(.72*s,1.12,-.095,.28,.25),
                       (.72*s,-1.78,-.155,.462,.287)],.016)
        fuselage(ivory,[(.41*s,2.98,-.175,.218,.138),(.535*s,1.56,-.265,.287,.231),
                         (.625*s,-1.717,-.286,.365,.27)],.022)
        rod(bright,(s*.614,2.92,.33),(s*.84,.54,.412),.031)
        # The darkest window seals are lined with gold emergency latches.
        for i in range(6):
            y=2.137+i*.139
            x=(.923-(y-2.103)*.142)*s
            block(blue,(x,y,.185),(.025,.051,.177),.005)
        # Folded foreplanes and swept high-visibility tips.
        points=[(.67,2.46),(.798,2.54),(1.72,1.71),(1.76,1.304),(1.28,1.257),(.67,1.109)]
        wing(graphite, [(s*x,y) for x,y in points],-.123,.158,.027)
        wing(white, [(s*x,y) for x,y in [( .715,2.409),(.8,2.425),(1.66,1.666),(1.66,1.349),(.81,1.32)]],.006,.082,.023)
        wing(orange,[(s*x,y) for x,y in [(1.445,1.901),(1.663,1.7),(1.663,1.339),(1.445,1.339)]],.061,.042,.011)
        for i in range(3):
            block(navy,(s*(1.179+i*.071),1.612,.089),(.042,.309,.015))
    # Landing skid bays and armoured keel.
    fuselage(dark, [(0,3.4,-.201,.34,.14),(0,.815,-.384,.655,.283),(0,-2.88,-.33,.62,.235)])
    for x in (-.205,.205):
        block(steel,(x,-.412,-.662),(.381,2.13,.053),.02)
        for i in range(3):
            block(black,(x,i*.074-1.31,-.687),(.244,.046,.011))

    section='02 • Cockpit'
    fuselage(navy, [(0,3.19,.353,.437,.137),(0,1.38,.446,.709,.248),
                     (0,.194,.434,.773,.342),(0,-.644,.412,.773,.333)],.02)

    def glass_section(y,w,h):
        return [(w*u,y,.434+h*v) for u,v in [
            (-.9,0),(-1,.24),(-.865,.671),(-.52,.932),(-.26,1),
            (.26,1),(.52,.932),(.865,.671),(1,.24),(.9,0)]]
    stations=[(2.88,.366,.063),(2.31,.497,.45),(1.34,.61,.824),(.54,.668,.94),(-.17,.695,.916),(-.55,.705,.783)]
    skin(glass,[glass_section(*s) for s in stations])
    for y,w,h in [stations[2],stations[3],stations[4]]:
        skin(navy,[glass_section(y+.036,w+.019,h+.015),glass_section(y-.044,w+.019,h+.033)])
        skin(bright,[glass_section(y+.035,w+.02,h+.017),glass_section(y+.015,w+.021,h+.025)])
    for s in (-1,1):
        for a,b in zip(stations,stations[1:]):
            for u,v,r in [(.865,.671,.026),(1,.24,.047)]:
                rod(navy,(s*a[1]*u,a[0],.434+a[2]*v),(s*b[1]*u,b[0],.434+b[2]*v),r)
        plate(white,[(s*x,y,z) for x,y,z in [(.809,.31,.42),(.616,1.89,.34),(.481,2.76,.388),(.471,2.41,.524),(.683,1.033,.641),(.77,.28,.659)]],(-s*.102,0,0),.012)
        rod(gold,(s*.755,.28,.663),(s*.656,1.078,.655),.012)
        for i in range(3):
            y=1.717+.15*i
            x=.692-.022*i
            block(graphite,(s*x,y,.503),(.034,.089,.05),.009)

    section='03 • Dorsal heat exchanger'
    # The nacelle saddle widens into a central rescue capsule and radiator.
    fuselage(graphite, [(0,-.135,.582,.719,.722),(0,-1.25,.55,.792,.58),
                         (0,-2.43,.44,.841,.42),(0,-3.573,.149,.679,.351)],.036)
    fuselage(white,[(0,-.178,.658,.755,.728),(0,-.709,.697,.815,.661),
                    (0,-1.562,.652,.808,.452)],.034)
    fuselage(orange,[(0,-.435,.749,.822,.647),(0,-.766,.739,.815,.641)],.018)
    up=(0,1,.297)
    label(navy,'07',(0,-1.132,1.236),(1,0,0),up,.062)
    for s in (-1,1):
        rod(steel,(s*.636,-1.538,.986),(s*.653,-2.94,.604),.047)
        rod(brass,(s*.582,-1.538,1.006),(s*.571,-2.92,.623),.019)
        # Quick release handles on inset maintenance doors.
        rod(steel,(s*.559,-.8,1.366),(s*.567,-1.568,1.127),.015)
        block(red if s<0 else green,(s*.481,-.683,1.389),(.11,.081,.027),.009)
        # Ribbed ducts, thermal strips and cargo frame.
        for i in range(7):
            y=-1.773-i*.152
            z=.973-i*.043
            p=[(.069,y,z),(.437,y,z),(.568,y+.027,z-.081),(.437,y-.117,z-.012),(.069,y-.117,z-.012)]
            plate(steel if i%3==0 else graphite,[(s*x,yy,zz) for x,yy,zz in p],(0,0,.058),.008)
            if i<6:
                block(amber,(s*.32,y-.124,z+.011),(.27,.021,.014))
        rod(bright,(s*.407,-.901,1.33),(s*.44,-1.394,1.199),.022)
    rod(steel,(0,-1.53,1.058),(0,-2.874,.722),.057)
    fuselage(ivory, [(0,-2.854,.412,.649,.324),(0,-3.41,.337,.66,.238),
                      (0,-3.682,.272,.525,.151)],.018)
    plate(orange,[(-.101,-2.917,.724),(.101,-2.917,.724),(.101,-3.528,.548),(-.101,-3.528,.548)],(0,0,.018))
    for s in (-1,1):
        for i in range(3):
            x=s*(.211+i*.094)
            rod(graphite,(x,-3.071,.692),(x,-3.416,.592),.024)
    fuselage(navy,[(0,-3.38,-.054,.713,.352),(0,-3.97,-.082,.51,.21)],.019)
    block(steel,(0,-3.957,-.073),(.883,.139,.31),.032)
    block(black,(0,-4.022,-.073),(.799,.069,.231),.028)
    for s in (-1,1):
        for i in range(4):
            block(led,(s*(.061+i*.086),-4.059,-.059),(.05,.015,.108))
        block(orange,(s*.567,-3.674,.088),(.154,.235,.194),.022)
        # Aft docking latch, titanium shrouds and cable arc.
        fuselage(blue,[(s*.642,-3.268,.069,.165,.337),(s*.707,-3.719,.018,.182,.273),
                        (s*.492,-3.923,.024,.123,.208)],.021)
        rod(brass,(s*.773,-3.328,.37),(s*.731,-3.749,.299),.039)
        rod(brass,(s*.731,-3.749,.299),(s*.452,-3.929,.203),.037)
        rod(steel,(s*.452,-3.929,.203),(s*.297,-3.951,.186),.05)
        block(black,(s*.244,-3.722,.341),(.355,.103,.094),.012)
        block(red,(s*.244,-3.79,.349),(.272,.032,.031))
        for i in range(3):
            block(gold,(s*(.082+i*.065),-4.015,.122),(.035,.04,.037))
    # Belly RCS clusters and the main tow winch.
    for s in (-1,1):
        for i in range(3):
            x=s*(.326+i*.202)
            rod(steel,(x,-2.578,-.441),(x,-2.578,-.632),.103,10)
            rod(black,(x,-2.578,-.622),(x,-2.578,-.644),.078,10)
    rod(black,(0,-1.853,-.638),(0,-1.853,-.714),.32,16)
    rod(orange,(0,-1.853,-.712),(0,-1.853,-.721),.25,16)
    rod(steel,(0,-1.853,-.716),(0,-1.853,-.77),.165,16)
    rod(black,(0,-1.853,-.759),(0,-1.853,-.796),.133,12)


def motor(s):
    global section
    x=1.52*s
    side='port' if s<0 else 'starboard'
    section='04 • '+side+' turbine'
    # Ducted, octagonal fan inlet and thrust-bearing spar.
    fuselage(graphite,[(x,1.216,.011,.429,.384),(x,.196,.015,.607,.554),
        (x,-1.74,.008,.697,.678),(x,-2.887,0,.683,.674)],.018,trim=.433)
    tube(dark,x,-3.551,.461,0,.656,.524,32)
    tube(bright,x,1.187,1.252,0,.436,.419,24)
    tube(black,x,1.215,1.264,0,.357,None,24)
    for i in range(10):
        a=tau*i/10
        p=(x+.112*sin(a),1.285,.112*cos(a))
        q=(x+.336*sin(a+.452),1.272,.336*cos(a+.452))
        rod(steel,p,q,.022,4)
    tube(blue,x,1.257,1.469,0,.122,.034)
    band(white,x,0,[(1.223,.379),(1.263,.418),(.443,.611),(-.66,.627),(-.66,.564),(.443,.529)])
    band(orange,x,0,[(1.237,.409),(1.25,.431),(1.121,.462),(1.107,.436)])
    band(navy,x,0,[(.772,.511),(.761,.556),(.69,.569),(.686,.521)])
    # Scalloped enamel armour castings. Narrow gaps expose the underframe.
    for angle in (3,93,183,273):
        band(white if angle != 183 else grey,x,0,
             [(.348,.586),(.323,.649),(-.129,.683),(-1.26,.699),(-1.26,.656)],
             angle-43,angle+43,10)
        for offset in [-28,28]:
            stripe(bright,x,-1.107,-.225,.705,angle+offset,3,.023,n=2)
    # High contrast diagonal identification sash around cowling.
    collar(navy,x,-1.984,-1.283,.718,.069)
    collar(orange,x,-1.824,-1.331,.743,.05)
    collar(gold,x,-1.932,-1.876,.735)
    for a in [0,90,180,270]:
        stripe(blue,x,-1.823,-1.339,.751,a,9,n=3)
    band(ivory,x,0,[(-1.992,.675),(-2.007,.753),(-2.459,.766),(-2.744,.726),(-2.742,.677)])
    for angle in [0,90,180,270]:
        stripe(dark,x,-2.655,-2.012,.773,angle,12,.055,n=3)
        for i in range(4):
            stripe(grey,x,-2.19-i*.102,-2.143-i*.102,.781,angle,10,n=2)
    # Exposed longitudinal compression rods and quick release fittings.
    collar(graphite,x,-3.519,-2.76,.672,.087)
    for y in [-3.286,-3.181,-3.063,-2.834]:
        collar(blue if y>-3 else steel,x,y-.044,y,.703,.052)
    for i in range(12):
        a = i*tau/12
        radial_box(brass if i%3==0 else graphite,x,0,a,.688,-3.437,-2.794,.049,.045)
        radial_box(steel,x,0,a,.688,-3.037,-2.946,.072,.059)
    for i in range(4):
        y=-.045-i*.186
        stripe(graphite,x,y-.138,y,.714,0,37,.047,n=7)
        stripe(steel,x,y-.143,y-.112,.725,0,37,.033,n=7)
    for offset in [-.449,.449]:
        a=offset*1.412
        p=x+sin(a)*.702
        z=cos(a)*.702
        rod(blue,(p,.124,z-.029),(p,-1.224,z+.026),.038)
    section='05 • '+side+' exhaust'
    # Nested heat shields; the viewer sees deep circular aperture rings from aft.
    collar(dark,x,-3.623,-3.272,.731,.12)
    collar(brass,x,-3.515,-3.425,.752,.035)
    collar(led,x,-3.665,-3.594,.731,.038)
    band(blue,x,0,[(-3.63,.592),(-3.644,.738),(-4.181,.619),(-4.532,.634),
                    (-4.594,.603),(-4.6,.461),(-4.412,.416),(-4.26,.412)])
    # Vanes and individual nozzle petals catch the backlight at oblique angles.
    for i in range(16):
        angle=i*22.5
        band(steel if i%2 else graphite,x,0,
             [(-3.668,.704),(-3.668,.773),(-4.151,.664),(-4.246,.60)],
             angle-10,angle+10,3)
        band(blue if i%2 else steel,x,0,
             [(-4.132,.609),(-4.166,.68),(-4.539,.691),(-4.624,.623),
              (-4.624,.539),(-4.565,.532),(-4.48,.596)],
             angle-9.4,angle+9.4,3)
        stripe(brass,x,-4.563,-4.494,.701,angle,12,.056,n=3)
        radial_box(steel,x,0,radians(angle),.701,-3.952,-3.311,.033,.042,.038)
    collar(dark,x,-4.585,-4.427,.534,.081)
    collar(jet,x,-4.622,-4.562,.513,.042)
    collar(steel,x,-4.615,-4.49,.455,.038)
    tube(jet,x,-4.446,-4.392,0,.422,None,32)
    tube(ice,x,-4.466,-4.429,0,.264,None,32)
    collar(black,x,-4.478,-4.46,.299,.021)
    for i in range(8):
        a=i*45
        stripe(ice,x,-4.49,-4.44,.374,a,26,.027,n=5)
        stripe(black,x,-4.494,-4.468,.347,a,4,.041,n=2)
    for i in range(16):
        a=tau*i/16
        if i % 2 == 0:
            radial_box(steel,x,0,a,.464,-4.642,-4.565,.026,.085)
        radial_box(blue,x,0,a,.379,-4.502,-4.44,.021,.039)
    section='06 • '+side+' shoulder'
    # External fasteners and ceramic lift fairings.
    for sign in [-1,1]:
        p=x+sign*.508
        fuselage(white, [(p,-.966,.449,.085,.07),(p,-1.674,.539,.132,.079),
                         (p,-2.409,.493,.163,.098),(p,-2.827,.401,.159,.076)],.012)
        rod(bright,(p,-1.601,.629),(p,-2.462,.591),.016)
    block(black,(x,-.984,.699),(.262,.204,.039),.012)
    for dx in [-.066,.066]:
        block(led,(x+dx,-.984,.72),(.067,.108,.021))
    # Wing root fairing and recognition lamp.
    fuselage(ivory, [(s*2.06,.425,.056,.081,.064),(s*2.193,-.766,.133,.302,.184),
                     (s*2.208,-2.377,.143,.277,.214),(s*2.12,-3.266,.103,.12,.11)])
    block(black,(s*2.231,-1.183,.328),(.277,.567,.093),.019)
    for i in range(4):
        block(steel,(s*2.231,-.97-i*.137,.373),(.263,.052,.057),.006)
    for i in range(3):
        block(amber,(s*2.267,-1.731-.105*i,.376),(.091,.052,.021))


def wings(s):
    global section
    side='port' if s<0 else 'starboard'
    section='07 • '+side+' aerofoil'

    def panel(color,z,height,points,bevel=.012):
        wing(color,[(s*x,y) for x,y in points],z,height,bevel)
    # Cranked delta aerofoils with a clearly outlined spar and segmented flaps.
    profile=[(1.663,.767),(2.131,.414),(4.558,-2.329),(4.682,-2.898),
             (4.621,-3.023),(3.099,-2.876),(2.593,-3.228),(1.841,-3.15)]
    panel(dark,-.132,.218,profile,.048)
    panel(steel,-.081,.14,[(2.102,.445),(4.549,-2.289),(4.592,-2.492),(2.057,.38)],.018)
    panels=[
        (white,[(1.909,.361),(2.031,.347),(3.058,-.833),(2.882,-1.49),(2.054,-1.339)]),
        (orange,[(3.09,-.873),(3.355,-1.164),(3.063,-2.419),(2.751,-2.508)]),
        (white,[(3.389,-1.209),(4.291,-2.232),(4.335,-2.538),(3.121,-2.409)]),
        (ivory,[(2.284,-1.415),(2.884,-1.534),(2.71,-2.517),(2.278,-2.753)]),
        (navy,[(2.748,-2.549),(3.081,-2.47),(4.372,-2.608),(4.408,-2.914),(3.067,-2.788),(2.718,-3.05)]),
        (white,[(2.2,-2.791),(2.687,-2.584),(2.619,-3.096),(2.131,-3.123)]),
    ]
    for color,poly in panels:
        panel(color,.068,.087,poly)
        panel(color if color != white else grey,-.168,.058,poly)
    panel(gold,.156,.005,[(3.379,-1.209),(3.431,-1.263),(3.16,-2.389),(3.114,-2.38)],0)
    for i in range(3):
        x=3.141+i*.403
        panel(steel,.131,.056,[(x,-2.49-.048*i),(x+.358,-2.52-.048*i),
                              (x+.353,-2.77-.048*i),(x,-2.724-.048*i)],.009)
    # Geometric rescue chevron and serial number, visible from both sides.
    label(navy,'07',(s*3.672,-2.124,.16),(1,0,0),(0,1,0),.044)
    for i in range(3):
        y=-1.442-.147*i
        panel(black,.144,.02,[(3.195+.158*i,y),(3.27+.15*i,y-.075),(3.21+.15*i,y-.076),(3.135+.15*i,y)],0)
    for i in range(4):
        block(steel,(s*2.584,-2.626-i*.113,.151),(.131,.032,.032))
    for x,y in [(3.212,-2.369),(3.372,-1.362),(4.179,-2.338),(3.504,-1.41)]:
        rod(steel,(s*x,y,.157),(s*x,y,.172),.015,6)
    # Wingtip signal pod.
    fuselage(graphite, [(s*4.491,-2.114,.032,.037,.049),(s*4.501,-2.593,.036,.191,.162),
                        (s*4.504,-3.137,.041,.169,.16),(s*4.487,-3.35,.067,.112,.121)])
    fuselage(orange, [(s*4.488,-2.045,.083,.043,.05),(s*4.499,-2.583,.088,.176,.138),
                      (s*4.504,-2.861,.082,.189,.147)])
    block(red if s<0 else green,(s*4.666,-2.961,.154),(.072,.165,.066),.018)
    block(led,(s*4.49,-3.348,.071),(.135,.022,.063))
    # Twin articulated forward equipment rails.
    p=2.63*s
    fuselage(navy,[(p,.182,-.133,.123,.134),(p,-.95,-.124,.206,.198),
                    (p,-2.383,-.158,.174,.158),(p,-2.843,-.15,.112,.107)])
    fuselage(white,[(p,.242,-.112,.157,.133),(p,-.559,-.121,.221,.207),
                     (p,-1.542,-.099,.221,.199)],.018)
    tube(steel,p,.156,.927,-.14,.112,.067,12)
    tube(black,p,.94,.994,-.14,.086,None,12)
    tube(orange,p,.813,.954,-.14,.103,None,12)
    tube(dark,p,.154,.505,-.14,.14,.123,12)
    for i in range(3):
        tube(bright,p,.367+i*.058,.402+i*.058,-.14,.142,None,12)

    # Inset de-icing seams, yellow warning bars and hatch diagonals.
    panel(dark,.155,.009,[(3.486,-1.412),(3.968,-1.955),(3.94,-1.996),(3.458,-1.453)],0)
    panel(steel,.155,.009,[(3.292,-1.793),(3.4,-1.353),(3.446,-1.404),(3.353,-1.787)],0)
    panel(graphite,.155,.009,[(4.088,-2.396),(4.243,-2.221),(4.294,-2.484),(4.088,-2.472)],0)
    for i in range(4):
        block(gold,(s*(3.599+.046*i),-2.358,.161),(.029,.062,.009))
    for i in range(3):
        y=-1.53-.183*i
        panel(black,.155,.009,[(2.91,y),(2.98,y),(2.94,y-.109),(2.871,y-.109)],0)
    section='08 • '+side+' stabilizer'
    # Twin splayed fins, orange rescue panels and a contrasting white cross.
    def fin(color,offset,width,points,bevel=.009):
        plate(color,[(s*(2.012+.403*z+offset),y,z) for y,z in points],(s*width,0,0),bevel)
    fin(graphite,-.082,.164,[(-1.493,.244),(-3.492,1.611),(-4.174,1.604),(-4.069,1.382),
                                  (-3.274,.24)],.029)
    for sign in [-1,1]:
        fin(white,sign*.048,sign*.065,[(-1.635,.27),(-3.147,1.307),(-3.651,.883),(-3.184,.26)])
        fin(orange,sign*.059,sign*.057,[(-3.173,1.334),(-3.517,1.565),(-4.062,1.567),
                                        (-3.964,1.351),(-3.677,.928)])
        fin(navy,sign*.093,sign*.036,[(-2.466,.35),(-3.02,.724),(-3.346,.722),(-3.094,.35)])
        for i in range(3):
            y=-2.803-i*.102
            fin(steel,sign*.124,sign*.024,[(y,.387),(y-.196,.657),(y-.138,.657),(y+.051,.387)],0)
        z=1.304
        label(decal,'+',(s*(2.012+.403*z+sign*.121),-3.634,z),(0,sign*s,0),(.403*s,0,1),.067)
    block(red if s<0 else green,(s*(2.012+.403*1.612),-3.948,1.608),(.116,.21,.036),.007)


def grain():
    """Power-of-two, periodic paint grain with finer marks along panel grain."""
    rng = np.random.default_rng(7036)
    n=512
    x,y=np.meshgrid(np.arange(n,dtype=np.float32),np.arange(n,dtype=np.float32))

    def frost(w,h):
        q=rng.standard_normal((h,w))
        u,v=x*w/n,y*h/n
        i,j=u.astype(int),v.astype(int)
        a,b=u-i,v-j
        return ((1-b)*((1-a)*q[j,i]+a*q[j,(i+1)%w])+
                b*((1-a)*q[(j+1)%h,i]+a*q[(j+1)%h,(i+1)%w]))

    base=.846+frost(12,6)*.033+frost(52,64)*.046+frost(450,128)*.041+frost(264,15)*.026
    base-=np.clip(frost(512,512)-1.95,0,1)*.418
    base-=np.clip(frost(445,24)-1.82,0,1)*.285
    pixels=np.ones((n,n,4),dtype=np.float32)
    pixels[:,:,:3]=np.clip(base,.12,1)[:,:,None]
    tex=bpy.data.images.new('Ablative coating',width=n,height=n,alpha=False)
    tex.pixels.foreach_set(pixels.ravel())
    tex.update()
    tex.pack()
    return tex


def palette():
    tex=grain()
    mats={}
    for finish,(rough,metal) in ALLOYS.items():
        mat=bpy.data.materials.new(finish)
        mat.use_nodes=True
        tree=mat.node_tree
        shader=tree.nodes.get('Principled BSDF')
        shader.inputs['Roughness'].default_value=rough
        shader.inputs['Metallic'].default_value=metal
        color=tree.nodes.new('ShaderNodeVertexColor')
        color.layer_name='Finish'
        color.location=(-820,420)
        connect=tree.links.new
        if finish in (SHELL,PAINT,IRON):
            mix=tree.nodes.new('ShaderNodeMixRGB')
            mix.blend_type='MULTIPLY'
            mix.inputs[0].default_value=1
            mix.location=(-515,555)
            grain_tex=tree.nodes.new('ShaderNodeTexImage')
            grain_tex.image=tex
            grain_tex.location=(-890,790)
            connect(grain_tex.outputs[0],mix.inputs[1])
            connect(color.outputs[0],mix.inputs[2])
            connect(mix.outputs[0],shader.inputs['Base Color'])
        else:
            connect(color.outputs[0],shader.inputs['Base Color'])
        mats[finish]=mat
    for (finish,hexcode) in [ice,jet,red,green,amber,led]:
        mat=mats[finish].copy()
        mat.name=finish+' '+hexcode
        shader=mat.node_tree.nodes.get('Principled BSDF')
        shader.inputs['Emission'].default_value=(*linear(hexcode),1)
        shader.inputs['Emission Strength'].default_value=1.487 if finish==HOT else 1.7
        mats[hexcode]=mat
    return mats


def linear(hexcode):
    return [((v/255+.055)/1.055)**2.4 for v in bytes.fromhex(hexcode)]


def finish_surfaces(objects, use_ao):
    """Bake short-range obstruction into vertex colours, retaining metalness."""
    points,polys=[],[]
    for obj in objects:
        data=obj.data
        offset=len(points)
        points.extend(v.co[:] for v in data.vertices)
        polys.extend(tuple(i+offset for i in p.vertices) for p in data.polygons)
    scene=BVHTree.FromPolygons(points,polys,all_triangles=True)
    samples=24
    dirs=[]
    for i in range(samples):
        r=sqrt((i+.5)/samples)
        a=i*2.399963
        dirs.append((r*cos(a),r*sin(a),sqrt(1-r*r)))
    for obj in objects:
        data=obj.data
        rgba=data.color_attributes['Finish']
        if not use_ao:
            continue
        for i,v in enumerate(data.vertices):
            if v.normal.length_squared < .5:
                continue
            d = rgba.data[i]
            if d.color[3]<.5:
                d.color=(*d.color[:3],1)
                continue
            origin=v.co+v.normal*.008
            side=v.normal.orthogonal().normalized()
            up=v.normal.cross(side)
            hits=0
            for x,y,z in dirs:
                dist=scene.ray_cast(origin, side*x+up*y+v.normal*z,.298)[-1]
                if dist is not None:
                    hits+=1.-dist/.298
            ao=1-.802*min(1,hits/samples)**.68
            d.color=(*(c*ao for c in d.color[:3]),1)
        data.update()


def assemble(use_ao):
    mats=palette()
    groups=defaultdict(lambda: [[],[],[],[]])
    for (part,(finish,hexcode),bevel),(points,faces) in DRAW.items():
        data=bpy.data.meshes.new('Unfinished')
        data.from_pydata(points,[],faces)
        if data.validate():
            raise ValueError('Invalid input '+part+' '+hexcode)
        bm=bmesh.new()
        bm.from_mesh(data)
        bpy.data.meshes.remove(data)
        if finish != INK or hexcode not in ('f5edd6',):
            bmesh.ops.recalc_face_normals(bm,faces=list(bm.faces))
        if bevel:
            bmesh.ops.bevel(bm,geom=list(bm.edges)+list(bm.verts),offset=bevel,
                            segments=1,clamp_overlap=True,affect='EDGES')
        bmesh.ops.triangulate(bm,faces=list(bm.faces))
        bm.verts.index_update()
        verts,polys,colors,slots=groups[part]
        k=len(verts)
        verts.extend(v.co[:] for v in bm.verts)
        color=(*linear(hexcode),float(finish not in (HOT,LAMP) or not use_ao))
        colors.extend([color]*len(bm.verts))
        polys.extend(tuple(v.index+k for v in f.verts) for f in bm.faces)
        slots.extend([mats[hexcode if finish in (HOT,LAMP) else finish]]*len(bm.faces))
        bm.free()
    objects=[]
    for part,(verts,polys,colors,slots) in groups.items():
        mesh=bpy.data.meshes.new(part)
        mesh.from_pydata(verts,[],polys)
        mesh.update()
        if mesh.validate():
            raise ValueError('Invalid assembled mesh '+part)
        idx={m:i for i,m in enumerate(dict.fromkeys(slots))}
        for mat in idx:
            mesh.materials.append(mat)
        ink=mesh.color_attributes.new(name='Finish',type='BYTE_COLOR',domain='POINT')
        ink.data.foreach_set('color',[c for color in colors for c in color])
        uv=mesh.uv_layers.new(name='Panels')
        for p in mesh.polygons:
            p.material_index=idx[slots[p.index]]
            axis=max(range(3),key=lambda k: abs(p.normal[k]))
            for j in p.loop_indices:
                x,y,z=verts[mesh.loops[j].vertex_index]
                u,v=[(z,y),(x,z),(x,y)][axis]
                uv.data[j].uv=(u*.463,v*.463)
        obj=bpy.data.objects.new(part,mesh)
        bpy.context.collection.objects.link(obj)
        objects.append(obj)
    finish_surfaces(objects,use_ao)
    return objects



def compact(path):
    """Repack this static binary glTF without requiring a geometry decoder.

    Positions, indices and attachment points are untouched. Store signed,
    normalized byte normals, RGBA8 paint and normalized ushort UVs. Our UV
    tile repeats every unit, so an integer offset preserves its phase.
    """
    raw = path.read_bytes()
    json_size = struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:20+json_size])
    binary = raw[28+json_size:]
    attributes = {}
    for primitive in doc['meshes'][0]['primitives']:
        for key, accessor in primitive['attributes'].items():
            a = doc['accessors'][accessor]
            attributes[a['bufferView']] = (key, a)
    result = bytearray()
    for i, view in enumerate(doc['bufferViews']):
        start = view.get('byteOffset', 0)
        values = binary[start:start+view['byteLength']]
        if i in attributes:
            key, acc = attributes[i]
            if 'byteStride' in view or acc.get('byteOffset', 0):
                raise ValueError('Expected Blender 3.6 tightly packed buffers')
            if key == 'NORMAL' and acc['componentType'] == 5126:
                normals = np.frombuffer(values, '<f4').reshape((-1,3))
                packed = np.zeros((len(normals),4),dtype=np.int8)
                packed[:,:3] = np.rint(normals*127)
                values = packed.tobytes()
                view['byteStride'] = 4
                acc.update(componentType=5120,normalized=True)
            elif key == 'TEXCOORD_0' and acc['componentType'] == 5126:
                uv = (np.frombuffer(values,'<f4') + 4) / 8
                if uv.min()<0 or uv.max()>1:
                    raise ValueError('UVs exceed tile transform bounds')
                values = np.rint(uv*65535).astype('<u2').tobytes()
                acc.update(componentType=5123,normalized=True)
            elif key == 'COLOR_0' and acc['componentType'] == 5123:
                values = np.rint(np.frombuffer(values,'<u2') / 257).astype(np.uint8).tobytes()
                acc.update(componentType=5121,normalized=True)
        view.update(byteOffset=len(result),byteLength=len(values))
        result.extend(values)
        result.extend(bytes(-len(result) % 4))
    for mat in doc['materials']:
        texture = mat['pbrMetallicRoughness'].get('baseColorTexture')
        if texture:
            texture['extensions'] = {'KHR_texture_transform':{'scale':[8,8]}}
    for key in ('extensionsUsed','extensionsRequired'):
        doc.setdefault(key,[]).extend(['KHR_mesh_quantization','KHR_texture_transform'])
    doc['buffers'][0]['byteLength'] = len(result)
    meta = json.dumps(doc,separators=(',',':')).encode()
    meta += b' '*(-len(meta) % 4)
    header = struct.pack('<4sIII4s',b'glTF',2,28+len(meta)+len(result),len(meta),b'JSON')
    path.write_bytes(header+meta+struct.pack('<I4s',len(result),b'BIN\0')+result)


def main():
    if not bpy.app.background:
        raise ValueError('Use background mode')
    p=argparse.ArgumentParser()
    p.add_argument('--source',type=Path)
    p.add_argument('--raw',action='store_true')
    p.add_argument('--quick',action='store_true')
    p.add_argument('--out',type=Path,default=BASE/'public/orbit/ship.glb')
    opts=p.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.preferences.filepaths.save_version=0
    if 'io_scene_gltf2' not in bpy.context.preferences.addons:
        bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
    hull()
    for sign in (-1,1):
        motor(sign)
        wings(sign)
    parts=assemble(not opts.quick)
    if opts.source:
        opts.source.parent.mkdir(exist_ok=True,parents=True)
        bpy.ops.wm.save_as_mainfile(filepath=str(opts.source.resolve()),compress=True)
    # One draw call per physical surface family. Layered source above remains editable.
    bpy.context.view_layer.objects.active=parts[0]
    for obj in parts:
        obj.select_set(True)
    bpy.ops.object.join()
    obj=bpy.context.object
    obj.name=obj.data.name='Kestrel 07'
    obj['engineLeft']=[-1.52,0,4.60]
    obj['engineRight']=[1.52,0,4.60]
    print('TRIANGLES',len(obj.data.polygons),'MATERIALS',len(obj.material_slots))
    if len(obj.data.polygons)>100000:
        raise ValueError('Exceeded triangle budget')
    opts.out.parent.mkdir(exist_ok=True,parents=True)
    result=bpy.ops.export_scene.gltf(
        filepath=str(opts.out.resolve()),export_format='GLB',export_yup=True,
        export_apply=True,export_normals=True,export_materials='EXPORT',
        export_extras=True,export_cameras=False,export_lights=False,
        export_animations=False,export_draco_mesh_compression_enable=False)
    if 'FINISHED' not in result:
        raise RuntimeError('Export failed')
    if not opts.raw:
        compact(opts.out)
    print('EXPORTED', opts.out, opts.out.stat().st_size)


if __name__=='__main__':
    main()
