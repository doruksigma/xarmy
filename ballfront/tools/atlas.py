"""Regenerate src/atlas.json with Python 3.12 and shapely==2.1.2."""
import json, random, math, re, hashlib, sys
from collections import defaultdict, Counter
from pathlib import Path
import shapely as sh
from shapely import Polygon, Point, MultiPoint, LineString, box
from shapely.ops import polygonize, nearest_points, transform
from shapely.algorithms.polylabel import polylabel

GAME = Path(__file__).resolve().parents[1]
source_atlas = GAME / 'tools/world-data.json'
if not source_atlas.exists():
    source_atlas = GAME.parent / 'app/games/dot-front/world/world-data.json'
DATA = json.loads(source_atlas.read_text())
OUT = GAME / 'src/atlas.json'
W, H, EPS = 145, 100, .001
FIELD = box(0, 0, W, H)
RNG = random.Random(19360101)
COUNTRIES = {c['id']: c for c in DATA['countries']}
EN = dict(zip(list(COUNTRIES)[:29], ('Turkey|Germany|France|United Kingdom|Italy|Soviet Union|Poland|Czechoslovakia|Yugoslavia|Spain|Portugal|Romania|Hungary|Bulgaria|Greece|Albania|Austria|Switzerland|Belgium|Netherlands|Luxembourg|Denmark|Norway|Sweden|Finland|Estonia|Latvia|Lithuania|Ireland').split('|')))
EN.update(iceland='Iceland', egypt='Egypt', iran='Iran', iraq='Iraq', transjordan='Transjordan',saudi='Saudi Arabia')
COLORS = ('df655a 73959d 669ddd e18278 8ebe72 c57968 e494b1 a78fda 67b9bb e8b960 68ad86 eacb71 '
          'd99474 c0cc6c 81c8e1 ae7067 e2bf96 e67e94 f1c577 e99d5d 9dd9bf e88072 83bcb6 80abdb '
          'b4cfed 89c8d0 b88898 b8b075 80b56d 8eabc6 d8bc75 b0a361 b2c38a b89677 dfa668').split()
FLAGS = dict(ussr='☭',germany='🇩🇪',yugoslavia='YU',spain='🇪🇸')

def project(lon, lat):
    return ((lon + 25) * W / 84, (72 - lat) * H / 44)

def atlas(x, y):
    return project(x / 1.5 - 180, 85 - y / 2.2)

def polys(geom):
    if geom.geom_type == 'Polygon':
        if not geom.is_empty: yield geom
    elif hasattr(geom, 'geoms'):
        for part in geom.geoms: yield from polys(part)

def source(code):
    parts = []
    # Country SVGs use even-odd fill, including exclaves and lakes.
    for ring in COUNTRIES[code]['path'].split('Z'):
        values = list(map(float, re.findall(r'-?[0-9.]+', ring)))
        coords = [atlas(a,b) for a,b in zip(values[::2], values[1::2])]
        if len(coords) < 3: continue
        p = Polygon(coords)
        if not p.intersects(FIELD): continue
        parts.extend(polys(p.buffer(0).intersection(FIELD)))
    result = Polygon()
    for part in parts: result = result.symmetric_difference(part)
    return sh.set_precision(result,EPS)

def coastline(file):
    # Restore Turkish coastal detail simplified in the original game map.
    raw=Path(file).read_bytes()
    assert hashlib.sha256(raw).hexdigest()=='3e458fc036ad0a66411f2c1e6cac49c5d7bfb81cb1123bc513b22511a2b7fdeb'
    return {f['properties']['ADM0_A3']:transform(project,sh.geometry.shape(f['geometry'])).simplify(.012)
            for f in json.loads(raw)['features'] if f['properties']['ADM0_A3'] in ('TUR','SYR','GRC','ALB','EGY','ISR','PSX','JOR','SAU','KWT','IRQ','LBN','IRN')}

def outlines(file):
    raw = {code:source(code) for code in EN}
    ne=coastline(file)
    hatay=Polygon([project(x,y) for x,y in [(35.75,36.95),(36.16,36.93),(36.74,36.76),(36.62,36.27),(36.37,35.67),(35.7,35.69)]])
    raw['turkey']=ne['TUR'].difference(hatay)
    raw['greece']=ne['GRC']
    raw['albania']=ne['ALB']
    raw['france']=raw['france'].difference(box(96,74,119,92)).union(ne['SYR']).union(ne['LBN']).union(ne['TUR'].intersection(hatay))
    raw['uk']=raw['uk'].difference(box(97,86,130,100)).union(ne['PSX']).union(ne['ISR']).union(ne['KWT'])
    raw['transjordan']=ne['JOR']
    raw['iraq']=ne['IRQ']
    raw['iran']=ne['IRN']
    raw['saudi']=ne['SAU']
    raw['egypt']=ne['EGY'].difference(LineString(suez).buffer(.08))
    # The Petsamo corridor gave Finland access to the Arctic until 1944.
    petsamo = Polygon([project(x,y) for x,y in [(28.7,68.4),(28.7,69.3),(31.6,70.0),(32.25,69.4),(30.2,68)]])
    raw['finland']=raw['finland'].union(raw['ussr'].intersection(petsamo))
    raw['ussr']=raw['ussr'].difference(petsamo)
    # A small piece of the old Soviet Caucasus path crosses the new coast.
    raw['ussr']=raw['ussr'].difference(raw['turkey'])
    # Tiny states are represented inside the surrounding country. The
    # southern map cutoff omits Riyadh and the Arabian peninsula's interior.
    for code, owner in {'andorra':'spain','liechtenstein':'switzerland','sanmarino':'italy','vatican':'italy',
                        'monaco':'france','kuwait':'uk','afghanistan':'iran'}.items():
        raw[owner] = raw[owner].union(source(code))
    # Rejoin Subcarpathian Ruthenia's historical land connection, and
    # eastern Galicia, which are split into slivers in the source outlines.
    ruthenia = Polygon([(79.1,52.0),(81.5,51.9),(82.8,52.5),(84.8,53.6),(84.7,54.9),
                        (82.6,54.6),(81.3,53.8),(79.4,53.5)])
    for k in ['hungary','poland','ussr','romania']: raw[k] = raw[k].difference(ruthenia)
    raw['czechoslovakia'] = raw['czechoslovakia'].union(ruthenia)
    galicia = box(84.7,53.25,89.3,55.25)
    raw['poland'] = raw['poland'].union(raw['ussr'].intersection(galicia))
    raw['ussr'] = raw['ussr'].difference(galicia)
    covered = Polygon()
    shapes = {}
    for code in sorted(raw,key=lambda c:raw[c].area):
        geom = raw[code].buffer(.019,quad_segs=1).buffer(-.019,quad_segs=1).difference(covered)
        parts = [Polygon(p.exterior, [r for r in p.interiors if Polygon(r).area>.12]) for p in polys(geom)
                 if p.area>.12 or code=='uk' and p.area>.035]
        geom = sh.set_precision(sh.union_all(parts,grid_size=EPS).difference(covered).intersection(FIELD),EPS)
        covered = covered.union(geom)
        shapes[code]=geom
    # Fill inland seams from the source atlas without closing real straits.
    for p in polys(FIELD.difference(covered)):
        if p.area > 1: continue
        owner = max(shapes,key=lambda k:shapes[k].intersection(p).length)
        shapes[owner] = shapes[owner].union(p)
    return {k:sh.set_precision(p,EPS) for k,p in shapes.items()}

def point(p):
    return {'x':round(p[0],3),'y':round(p[1],3)}

channel = [project(x,y) for x,y in [(26.12,40.01),(26.32,40.08),(26.54,40.28),(26.78,40.45),(27.15,40.55),(27.64,40.71),(28.45,40.8),(28.96,40.928),(29.005,41.022),(29.08,41.218),(29.2,41.47)]]
suez = [project(x,y) for x,y in [(32.31,31.74),(32.31,30.75),(32.34,30.53),(32.56,30.21),(32.56,29.65)]]
dardanelles = LineString(channel[:4])
channel += [(103.37,96.90),(103.158,97.73),(103.047,98.38),(102.86,99.14),(102.75,99.83)]
channel += suez + [(59.65,18.927),(59.95,18.976),(60.341,19.384),(60.575,19.42),(61.313,19.226)]
def sites(shapes):
    # Retain the original placement of navigable sea cells. Land samples
    # in this pass are discarded after coast reconciliation.
    land = sh.union_all(list(shapes.values()),grid_size=EPS)
    sh.prepare(land)
    points, cities = [], []
    bins = defaultdict(list)
    def place(x,y,r):
        col,row = int(x/4),int(y/4)
        for a in range(col-1,col+2):
            for b in range(row-1,row+2):
                for u,v in bins[(a,b)]:
                    if (x-u)**2+(y-v)**2<r*r: return False
        bins[(col,row)].append((x,y))
        points.append((x,y))
        return True
    for c in sorted(DATA['cities'],key=lambda c:c['id'] != COUNTRIES[c['country']]['capital']):
        k = c['country']
        if k not in EN: continue
        capital = c['id'] == COUNTRIES[k]['capital']
        p=Point(atlas(c['x'],c['y']))
        name = c['name']
        if capital and k=='saudi':
            p=Point(project(36.57,28.38)); name='Tabuk'
        if not FIELD.contains(p) or shapes[k].distance(p)>.35: continue
        if not shapes[k].contains(p):
            p=nearest_points(shapes[k].buffer(-.07),p)[0]
        if place(p.x,p.y,.05 if capital else 1.52):
            cities.append((k,p,name,capital,c['port']))
    # Denser navigation through the Bosporus, Danish Straits and Gibraltar.
    for lon,lat in [(28.8,41.07),(28.95,41.2),(28.93,40.93),(28.21,40.71),
                    (27.18,40.43),(26.53,40.26),(26.24,40.04), (10.9,55.6),(11.25,55.03),
                    (11.2,55.92),(11.35,56.37),(10.8,56.03),(10.4,57.67),
                    (-5.45,35.97),(-5.65,35.95),(-5.96,35.82),(-5.35,35.93),(-4.8,36.0)]:
        p=project(lon,lat)
        if not land.contains(Point(p)): place(*p,.10)
    for _ in range(28000):
        x=RNG.random()*W
        y=RNG.random()*H
        onland=sh.contains_xy(land,x,y)
        dense = 25<x<97 and 25<y<83
        place(x,y,(1.35 if dense else 1.66) if onland else (2.25 if dense else 3.0))
    # The narrow Dardanelles and Bosporus each need several explicit
    # channel turns. Seed a short chain of navigation cells along the water.
    for p in channel:
        assert not land.contains(Point(p)),p
        place(*p,0)
    return points,cities

def navigation_mesh(shapes):
    points,cities = sites(shapes)
    # Node the entire overlay once so a shared edge has exactly identical
    # coordinates on both its owners, even at triple junctions and shorelines.
    lines=sh.voronoi_polygons(MultiPoint(points),extend_to=FIELD,only_edges=True)
    layers = [FIELD.boundary,lines.intersection(FIELD)]+[s.boundary for s in shapes.values()]
    polygons = list(polygonize(sh.union_all(layers, grid_size=EPS)))
    keys = list(shapes)
    geoms = list(shapes.values())
    lookup = sh.STRtree(geoms)
    def owner(p):
        candidates = lookup.query(p.representative_point(),predicate='within')
        return keys[candidates[0]] if len(candidates) else ''
    pieces = []
    for p in polygons:
        if not p.interiors: pieces.append(p); continue
        # A sea cell encircling an island must remain navigable on either
        # side. Split at the island latitude instead of painting over it.
        for ring in p.interiors:
            mid=round(Polygon(ring).representative_point().y,3)
            line=LineString([(0,mid),(W,mid)])
            layers.append(line.intersection(box(*p.bounds).buffer(.01)))
    if len(pieces)!=len(polygons):
        pieces=list(polygonize(sh.union_all(layers,grid_size=EPS)))
    owners = [owner(p) for p in pieces]
    # Absorb thin sampling fragments into the neighbor with the longest
    # common edge. No piece ever crosses a country or coastline to merge.
    lookup = sh.STRtree(pieces)
    for i,p in enumerate(pieces):
        if owners[i] or p.area>.04 or dardanelles.intersects(p) or any(p.covers(Point(c)) for c in channel): continue
        adj=lookup.query(p,predicate='touches')
        if all(owners[j] or pieces[j].area<.04 for j in adj):
            owner_edges=[(p.intersection(pieces[j]).length,owners[j]) for j in adj if owners[j]]
            if owner_edges:owners[i]=max(owner_edges)[1]
    parent = list(range(len(pieces)))
    for i in sorted(parent,key=lambda k:pieces[k].area):
        p=pieces[i]
        if p.area >= .58: break
        if not owners[i] and any(p.covers(Point(c)) for c in channel): continue
        choices=[]
        for j in lookup.query(p,predicate='touches'):
            if owners[i]!=owners[j] or (pieces[j].area,j)<=(p.area,i): continue
            length = p.intersection(pieces[j]).length
            if length>.001: choices.append((length,j))
        if choices: parent[i]=max(choices)[1]
    groups=defaultdict(list)
    for i,p in enumerate(pieces):
        while i!=parent[i]: i=parent[i]
        groups[i].append(p)
    result=[]
    for k,group in groups.items():
        p = sh.coverage_union_all(group) if len(group)>1 else group[0]
        candidates = [p] if p.geom_type=='Polygon' and not p.interiors and p.is_valid else group
        for cell in candidates:
            if cell.area>.0001: result.append((owners[k],cell))
    result.sort(key=lambda g: (not g[0],g[0],g[1].centroid.y,g[1].centroid.x))
    return result,cities

def subdivisions(filename):
    """Generalize connected ADM1 outlines together so shared arcs stay identical."""
    raw = Path(filename).read_bytes()
    assert hashlib.sha256(raw).hexdigest() == '22d0e3ad85eb3e27f17cabf8ba2d50e554fbc27a87796ff891d958185da62fb5'
    names = json.loads((GAME / 'tools/turkey-1936.json').read_text())
    names.update(json.loads((GAME / 'tools/period-names.json').read_text()))
    groups = defaultdict(list)
    for f in json.loads(raw)['features']:
        p = f['properties']
        if not (-40 < p['longitude'] < 95 and 14 < p['latitude'] < 83): continue
        g = sh.geometry.shape(f['geometry'])
        if not g.intersects(box(-25,28,59,72)): continue
        country, code = p['adm0_a3'],p['iso_3166_2']
        name = names.get(code, p['name'] or p['name_en'] or p['gn_name'])
        if not name: continue
        g = sh.transform(g, project, interleaved=False)
        groups[country, name].extend(polys(g.buffer(0)))
    geoms, labels = [], []
    for key,group in groups.items():
        for piece in polys(sh.union_all(group)):
            if piece.area > .007:
                geoms.append(piece)
                labels.append(key)
    result = sh.coverage_simplify(geoms,.052)
    return labels, [sh.set_precision(g,EPS) for g in result]

def reconcile_districts(districts):
    # Coasts, country outlines and ADM1 are published at different scales.
    # Rejoin unplayably small mainland fragments along their longest common edge.
    lookup = sh.STRtree([p for _,_,p in districts])
    parent = list(range(len(districts)))
    for i,(k,name,p) in enumerate(districts):
        if p.area>=.034 or k=='turkey':continue
        choices=[]
        for j in lookup.query(p,predicate='touches'):
            home,other,q=districts[j]
            if home!=k or (q.area,j)<=(p.area,i):continue
            length=p.intersection(q).length
            if length>0:choices.append((length,j))
        if choices:parent[i]=max(choices)[1]
    groups=defaultdict(list)
    for i,(_,_,p) in enumerate(districts):
        while i!=parent[i]:i=parent[i]
        groups[i].append(p)
    return [(districts[i][0],districts[i][1],p)
            for i,group in groups.items() for p in polys(sh.union_all(group,grid_size=EPS))]

def encoded_line(points):
    # Zig-zagged 5-bit deltas, 1/1000 world-unit precision. The same format
    # for renderer, hit-testing, border graph and local/online simulation.
    out=[]
    last=[0,0]
    for p in points:
        for i,key in enumerate(('x','y')):
            v=round(p[key]*1000)
            n=v-last[i]
            last[i]=v
            n=2*abs(n) - (n<0)
            while n>=32:
                out.append(chr(95+(n & 31)))
                n>>=5
            out.append(chr(63+n))
    return ''.join(out)

def pack(data):
    # Each border arc is a contiguous run on a polygon we already ship.
    # A signed vertex count records the drawing direction and wraps at zero.
    regions = data['regions']
    strokes = []
    for e in data['borders']:
        ring = regions[e['a']]['polygon']
        path = e['points']
        start = ring.index(path[0])
        step = 1 if ring[(start+1)%len(ring)] == path[1] else -1
        assert all(ring[(start+i*step)%len(ring)] == pt for i,pt in enumerate(path))
        strokes.extend([e['a'],e['b'],start,step*len(path)])
    data['strokes'] = strokes
    del data['borders']
    # Only split districts need a parent. Don't repeat its name, country
    # and European status across thousands of entries.
    terrain_codes = ['plain','forest','desert','mountain']
    data['terrains'] = terrain_codes
    data['districts'] = []
    data['rings'] = []
    data['adjacent'] = []
    for r in regions:
        geom = encoded_line(r['polygon'])
        if 'parent' in r:
            data['districts'].extend([r['parent'],r['x'],r['y'],terrain_codes.index(r['terrain']),int('river' in r)])
            data['rings'].append(geom)
            data['adjacent'].append(r['neighbors'])
        else: r['polygon']=geom
    data['regions'] = [r for r in regions if 'parent' not in r]
    data['rivers'] = list(map(encoded_line,data['rivers']))
    return data


def provinces(parts,filename):
    """Only water navigation uses sampling. Land borders are administrative arcs
    clipped at the 1936 frontiers, including former colonies and exclaves."""
    coast = defaultdict(list)
    for k,p in parts:
        if k: coast[k].append(p)
    shapes = {k:sh.union_all(pp,grid_size=EPS) for k,pp in coast.items()}
    keys = list(shapes)
    countries = sh.STRtree(list(shapes.values()))
    labels,admin = subdivisions(filename)
    tree = sh.STRtree(admin)
    # Clip the provincial coverage to the theatre. Misalignments between
    # coastlines of different scales are reconciled inside each country.
    lines = [p.boundary for p in shapes.values()]
    lines += [g.boundary for g in admin]
    cells, tags = [], []
    for p in polygonize(sh.union_all(lines,grid_size=EPS)):
        q=p.representative_point()
        idx=countries.query(q,predicate='within')
        if len(idx)==0: continue
        k=keys[idx[0]]
        hits=tree.query(q,predicate='within')
        name=None
        if len(hits):
            j=hits[0]
            code, label=labels[j]
            if (k=='turkey') == (code=='TUR' and label!='İskenderun Sancağı') and (p.area>.11 or p.area>admin[j].area*.7):
                name=label
        cells.append(p)
        tags.append((k,name))
    lookup=sh.STRtree(cells)
    # Close coastal gaps and thin slivers by shared edge length. Never
    # merge two distinct named provinces or cross a 1936 country border.
    remaining={i for i,t in enumerate(tags) if not t[1]}
    while remaining:
        new={}
        for i in remaining:
            k=tags[i][0]
            edges=[]
            for j in lookup.query(cells[i],predicate='touches'):
                if tags[j][0]!=k or not tags[j][1]: continue
                d=cells[i].intersection(cells[j]).length
                if d: edges.append((d,tags[j]))
            if edges:new[i]=max(edges)[1]
        if not new:break
        for i,t in new.items(): tags[i]=t
        remaining.difference_update(new)
    for i in remaining:
        j=tree.nearest(cells[i].representative_point())
        tags[i]=(tags[i][0],labels[j][1])
    aliases=json.loads((GAME / 'tools/provincial-names.json').read_text())
    by_name=defaultdict(list)
    for (k,name),p in zip(tags,cells):
        label=aliases.get(k,{}).get(name,name)
        if k=='czechoslovakia' and label not in ('Čechy','Slovensko','Morava a Slezsko'):
            label='Podkarpatská Rus' if p.centroid.x>81.7 else 'Slovensko'
        by_name[k,label].append(p)
    districts=[]
    for (k,name),group in by_name.items():
        geom = sh.union_all(group,grid_size=EPS)
        for p in polys(geom):districts.append((k,name,p))
    # A district with an enclave is split along one internal navigation
    # seam. Both sides retain its administrative name and outline.
    districts=reconcile_districts(districts)
    pieces = [('',None,p) for k,p in parts if not k]
    pieces.extend(districts)
    lines=[p.boundary for _,_,p in pieces]
    for k,name,p in districts:
        for hole in p.interiors:
            y=round(Polygon(hole).representative_point().y,3)
            lines.append(LineString([(0,y),(W,y)]).intersection(p))
    all_parts=sh.STRtree([p for _,_,p in pieces])
    result=[]
    for cell in polygonize(sh.union_all(lines,grid_size=EPS)):
        if cell.area<.0001:continue
        q=cell.representative_point()
        hits=all_parts.query(q,predicate='within')
        j=hits[0] if len(hits) else all_parts.nearest(q)
        k,name,_=pieces[j]
        result.append((k,name,cell))
    result.sort(key=lambda g: (not g[0],g[0],g[2].centroid.y,g[2].centroid.x))
    print('Land sectors',sum(bool(k) for k,_,p in result),'provinces',len({(k,n) for k,n,p in result if k}),'vertices',sum(len(p.exterior.coords) for _,_,p in result))
    print(Counter(k for k,_,p in result))
    turkish={name for k,name,_ in result if k=='turkey'}
    assert len(turkish)==57 and 'İskenderun Sancağı' not in turkish
    return result


def center(cell):
    c=cell.centroid
    if not cell.contains(c) or c.distance(cell.boundary) < .17:
        c=polylabel(cell,tolerance=.04)
    if not cell.contains(Point(round(c.x,3),round(c.y,3))):
        c=polylabel(cell,tolerance=.0001)
        return {"x":c.x,"y":c.y}
    return point((c.x,c.y))

def terrain(x,y,rng=RNG):
    lon = x*84/W -25
    lat = 72-y*44/H
    if lat<33.5 and lon<52: return 'desert'
    if 41.7<lat<47.3 and 5<lon<14.3 or 42<lat<43.45 and -1<lon<3.25 or 64<lat<68 and 13<lon<19: return 'mountain'
    if 38<lat<41.1 and 39<lon<46 or 42<lat<43.9 and 41<lon<48: return 'mountain'
    if 55<lat<65 and 14<lon<31 and rng.random()<.68: return 'forest'
    index=math.floor((85-lat)*4.4)*1080+math.floor((lon+180)*3)
    return ['plain','plain','forest','mountain','desert','plain'][TERRAIN[index]]

TERRAIN = bytearray()
for t,c in zip(DATA['terrainRuns'][::2],DATA['terrainRuns'][1::2]): TERRAIN.extend([t]*c)
def rivers(file):
    raw=Path(file).read_bytes()
    assert hashlib.sha256(raw).hexdigest()=='f286e0ce978fde999ca2d7a78c764be08542e19b63cded52b05c12d5173ccc51'
    for feature in json.loads(raw)['features']:
        if feature['properties']['scalerank']>5 and feature['properties']['name_en'] not in {'Thames','Po','Don','Sakarya','Dniester','Kızılırmak','Kama','Garonne','Rhône','Maritsa','Prut'}: continue
        g = sh.geometry.shape(feature['geometry'])
        for segment in sh.get_parts(g):
            ln=LineString([project(*c[:2]) for c in segment.coords]).intersection(FIELD)
            for l in sh.get_parts(ln):
                if l.length>.4: yield l.simplify(.075)

def edges(parts):
    seen={}
    grouped=defaultdict(list)
    for i,(_,p) in enumerate(parts):
        pts=list(p.exterior.coords)
        for a,b in zip(pts,pts[1:]):
            key=(a,b) if a<b else (b,a)
            if key in seen: grouped[(seen.pop(key),i)].append((a,b))
            else: seen[key]=i
    for (a,b),segments in grouped.items():
        if sum(math.dist(*s) for s in segments)<.006: continue
        yield a,b,sh.get_parts(sh.line_merge(sh.MultiLineString(segments)))

def connect(parts,regions):
    borders=[]
    water=sh.union_all([p for k,p in parts if not k], grid_size=EPS).buffer(.0001)
    sh.prepare(water)
    def pos(i): return regions[i]['x'],regions[i]['y']
    def ocean(i,j): return water.covers(LineString([pos(i),pos(j)]))
    def link(i,j):
        if j not in regions[i]['neighbors']: regions[i]['neighbors'].append(j)
        if i not in regions[j]['neighbors']: regions[j]['neighbors'].append(i)
    for a,b,segments in edges(parts):
        if not parts[a][0] and not parts[b][0]:
            if ocean(a,b): link(a,b)
            continue
        link(a,b)
        for seg in segments:
            borders.append(dict(a=a,b=b,points=list(map(point,seg.coords))))
    # Coastal navigation is a visibility graph. Connect around concave bays
    # using nearby sea centers only when the whole segment stays on water.
    sea=[i for i,(k,_) in enumerate(parts) if not k]
    index=sh.STRtree([Point(pos(i)) for i in sea])
    for i in sea:
        near=index.query(Point(pos(i)),predicate='dwithin',distance=6)
        for j in near:
            if i<sea[j] and ocean(i,sea[j]): link(i,sea[j])
    # Historically established ferry links, treated as land connectors for
    # operations within Turkey and Denmark. No ocean neighbor crosses land.
    def ferry(k,a,b):
        idx=[i for i,(c,p) in enumerate(parts) if k==c]
        first,second=[min(idx,key=lambda i:parts[i][1].distance(Point(project(*e)))) for e in [a,b]]
        if first!=second: link(first,second)
    ferry('turkey',(28.98,41.02),(29.14,40.98))
    ferry('turkey',(26.26,40.20),(26.49,40.08))
    ferry('denmark',(9.71,55.64),(9.93,55.44))
    ferry('denmark',(10.71,55.30),(11.25,55.27))
    ferry('egypt',(32.1,30.64),(32.64,30.64))
    for r in regions: r['neighbors'].sort()
    return borders

LAND_COUNT = 9365
# These operation objectives need a direct border even after subdivision.
OBJECTIVES = {'Edirne':'bulgaria', 'Kars':'ussr', 'Saarbrücken':'france',
              'Poznań':'germany', 'Trieste':'yugoslavia', 'Narvik':'sweden',
              'Odessa':'romania', 'Arnhem':'germany', 'Badajoz':'portugal'}

def surface(ring):
    # Integrate on a sphere instead of treating northern and southern
    # degrees as the same area. Common constants cancel in the ratios.
    return abs(math.fsum((u-x)*(math.sin(math.radians(72-y*44/H)) +
                                math.sin(math.radians(72-v*44/H)))
                         for (x,y),(u,v) in zip(ring, ring[1:]+ring[:1])))

def country_targets(groups, weight):
    # Webster apportionment: preserve the original administrative cells,
    # then assign each additional sector to the most underrepresented
    # country. Square root leaves room for manoeuvre in smaller countries.
    # No starting country gets more than a tenth of the tactical map.
    result = {k:len(ids) for k,ids in groups.items()}
    scores = {k:math.sqrt(math.fsum(weight(i) for i in ids)) for k,ids in groups.items()}
    limit = LAND_COUNT // 10
    for _ in range(LAND_COUNT - sum(result.values())):
        key = max((k for k,n in result.items() if n < limit),
                  key=lambda k:(scores[k]/(result[k]+.5),k))
        result[key] += 1
    return result

def refine(data):
    """Subdivide the largest land parcels, retaining original IDs, cities and
    shipping lanes. These are gameplay sectors inside administrative borders.
    Store each cut vertex once so a neighbour gets the identical joined edge.
    """
    import heapq
    from bisect import bisect_left

    regions = data['regions']
    rings = [[(p['x'],p['y']) for p in r['polygon']] for r in regions]
    original = len(regions)
    coast = {(a,b) for r,ring in zip(regions,rings) if not r['home']
             for a,b in zip(ring,ring[1:]+ring[:1])}
    def coastal(a,b): return (a,b) in coast or (b,a) in coast
    navigable = {(a,b) for r,ring in zip(regions,rings)
                 if not r['home'] and any(not regions[j]['home'] for j in r['neighbors'])
                 for a,b in zip(ring,ring[1:]+ring[:1])}
    def seafront(ring):
        return any(((a,b) in navigable or (b,a) in navigable) and math.dist(a,b) >= .006
                   for a,b in zip(ring,ring[1:]+ring[:1]))

    # Record shared segments, not just adjacent vertices: corner contact
    # is not a legal land route. Track their descendants as cuts are added.
    frontier = {}
    for r in regions:
        enemy = OBJECTIVES.get(r.get('city'))
        if enemy:
            frontier[r['id']] = {(a,b) for j in r['neighbors'] if regions[j]['home']==enemy
                                   for a,b in zip(rings[j], rings[j][1:]+rings[j][:1])}

    cuts = {}
    def expand(a,b):
        m = cuts.get((a,b))
        return expand(a,m) + expand(m,b) if m else [a]
    def joined(ring):
        return [p for a,b in zip(ring, ring[1:]+ring[:1]) for p in expand(a,b)]

    def divide(i):
        # Evaluate short, balanced chords across this parcel. A small bend
        # keeps the interior front organic. All seams must be legal on the
        # same 1/1000-unit grid that the game uses.
        ring = joined(rings[i])
        r = regions[i]
        fixed = Point(r['x'], r['y']) if i < original else None
        poly = Polygon(ring)
        edge = None
        if i in frontier:
            edge = set()
            for u,v in frontier[i]:
                points = expand(u,v)+[v]
                for pair in zip(points,points[1:]):
                    edge.update((pair,pair[::-1]))
        scale = math.sqrt(poly.area)
        added = {}
        pts = []
        for a,b in zip(ring,ring[1:]+ring[:1]):
            pts.append(a)
            if math.dist(a,b) > scale*.24 and not coastal(a,b):
                m = tuple(round((x+y)/2,3) for x,y in zip(a,b))
                if m not in (a,b) and poly.boundary.distance(Point(m)) < .001:
                    added[m]=(a,b)
                    pts.append(m)
        n = len(pts)
        if n < 4: return None
        lengths = [0]
        areas = [0]
        for a,b in zip(pts,pts[1:]+pts[:1]):
            lengths.append(lengths[-1]+math.dist(a,b))
            areas.append(areas[-1]+a[0]*b[1]-b[0]*a[1])
        total = lengths[-1]
        sample = {bisect_left(lengths,total*j/32)%n for j in range(32)}
        choices = []
        for l in sorted(sample):
            a = pts[l]
            for fraction in (.37,.44,.5,.56,.63):
                h = bisect_left(lengths,lengths[l]+total*fraction)
                if not l+2 <= h <= min(n-1,n+l-2): continue
                b = pts[h]
                share = (areas[h]-areas[l]+b[0]*a[1]-a[0]*b[1])/areas[-1]
                if .19 < share < .81:
                    score = math.dist(a,b)/scale + abs(.5-share)*1.65
                    choices.append((score,l,h))
        for _,l,h in sorted(choices):
            a,b = pts[l], pts[h]
            def bend(t,k):
                return (round(a[0]+(b[0]-a[0])*t+(a[1]-b[1])*k,3),
                        round(a[1]+(b[1]-a[1])*t+(b[0]-a[0])*k,3))
            direction = 1 if (i+l)%2 else -1
            mid = [bend(.36,.085*direction),bend(.68,-.047*direction)]
            if fixed and LineString([a,*mid,b]).distance(fixed) < min(.20,scale*.12): continue
            keep = {a,b}
            left = [p for p in pts[l:h+1] if p in keep or p not in added] + mid[::-1]
            right = [p for p in pts[h:]+pts[:l+1] if p in keep or p not in added] + mid
            parts = [Polygon(left),Polygon(right)]
            if any(not p.is_valid or p.area < .12*poly.area for p in parts): continue
            if abs(sum(p.area for p in parts)-poly.area) > .002*poly.length: continue
            if fixed:
                if parts[1].contains(fixed): left,right = right,left
                elif not parts[0].contains(fixed): continue
                if r.get('port') and not seafront(left): continue
                # Leave room to muster the initial ten land units in a capital.
                if r.get("capital") and Polygon(left).area < 1.6: continue
                if edge and not any((u,v) in edge and math.dist(u,v)>=.006
                                    for u,v in zip(left,left[1:]+left[:1])): continue
            for v in (a,b):
                if v in added:
                    x,y = added[v]
                    cuts[(x,y)] = cuts[(y,x)] = v
            return left,right

    groups = defaultdict(list)
    for i,r in enumerate(regions):
        if r['home']: groups[r['home']].append(i)
    # The European victory theatre gets twice the sampling density of
    # peripheral holdings. Only split large parcels inside national borders.
    def weight(i):
        return surface(rings[i]) * (2 if regions[i].get('europe') else 1)
    targets = country_targets(groups, weight)
    for group,ids in groups.items():
        queue = [(-weight(i),i) for i in ids]
        heapq.heapify(queue)
        for _ in range(targets[group]-len(ids)):
            while queue:
                _,i = heapq.heappop(queue)
                split = divide(i)
                if split: break
            else: raise ValueError(('No viable split',group))
            rings[i],new = split
            j = len(rings)
            rings.append(new)
            r = regions[i]
            child = dict(id=j,parent=r.get('parent',i),home=r['home'],province=r['province'])
            if r.get('europe'): child['europe']=True
            regions.append(child)
            for idx in (i,j):
                heapq.heappush(queue,(-weight(idx),idx))

    # Make sector forest cover reproducible independently of how many
    # random samples the base map needed for its sea navigation mesh.
    sector_rng = random.Random(19360101)
    river_index = sh.STRtree([LineString([(p['x'],p['y']) for p in line]) for line in data['rivers']])
    parts = []
    for i,r in enumerate(regions):
        ring = joined(rings[i])
        p = Polygon(ring)
        assert p.is_valid, (i,sh.is_valid_reason(p))
        parts.append((r['home'],p))
        r['polygon'] = list(map(point,ring))
        r['neighbors'] = []
        if 'parent' in r:
            r.update(center(p))
            r['terrain'] = terrain(r['x'],r['y'],sector_rng)
        if r['home']:
            r.pop('river',None)
            if len(river_index.query(p,predicate='crosses')): r['river']=True
    data['borders'] = connect(parts,regions)
    assert Counter(r['home'] for r in regions if r['home']) == targets
    for i in frontier:
        assert OBJECTIVES[regions[i]['city']] in {regions[j]['home'] for j in regions[i]['neighbors']}, i


def validate(data):
    regions, nations = data['regions'], data['nations']
    assert sum(bool(r['home']) for r in regions) == LAND_COUNT
    assert len(nations) >= 30
    assert all(bool(r.get('province')) == bool(r['home']) for r in regions)
    assert len({n['color'] for n in nations}) == len(nations)
    caps = {n['id']: n['capital'] for n in nations}
    for key, cap in caps.items():
        r = regions[cap]
        assert r['capital'] and r['city'] and r['home'] == key
    assert regions[caps['portugal']]['province']=='Lisboa'
    assert regions[caps['turkey']]['province']=='Ankara'
    for i,r in enumerate(regions):
        assert r['id'] == i and r['neighbors']
        ring = Polygon([(p['x'],p['y']) for p in r['polygon']])
        assert ring.is_valid and ring.contains(Point(r['x'],r['y'])),i
        assert all(i in regions[j]['neighbors'] for j in r['neighbors']), i
    def reach(start, allow):
        stack, seen = [start], {start}
        while stack:
            for j in regions[stack.pop()]['neighbors']:
                if j not in seen and allow(regions[j]):
                    seen.add(j)
                    stack.append(j)
        return seen
    assert len(reach(0, lambda r: True)) == len(regions)
    turkey = reach(caps['turkey'], lambda r:r['home']=='turkey')
    assert any(regions[j]['home']=='bulgaria' for i in turkey for j in regions[i]['neighbors'])
    # Keep port spawn points navigable. Some coves are deliberately dead
    # ends, so the naval simulation chooses the largest adjacent basin.
    seas = {}
    for i,r in enumerate(regions):
        if not r['home'] and i not in seas:
            basin = reach(i, lambda t:not t['home'])
            for j in basin: seas[j] = basin
    for r in regions:
        if r.get('port'):
            assert any(j in seas and len(seas[j]) > 1 for j in r['neighbors']), r['city']
    coast = {regions[j]['home'] for i in max(seas.values(),key=len) for j in regions[i]['neighbors']}
    assert {'ireland','egypt','greece','romania','norway','estonia'} <= coast

def write(named_parts,cities,river_lines):
    parts=[(k,p) for k,name,p in named_parts]
    regions=[]
    waterlines = sh.STRtree(river_lines)
    for i,(k,p) in enumerate(parts):
        assert not p.interiors,(k,p.bounds)
        c=center(p)
        if not k:
            for xy in channel:
                if p.contains(Point(xy)): c=point(xy); break
        r=dict(id=i,home=k,polygon=list(map(point,list(p.exterior.coords)[:-1])),**c,neighbors=[],terrain=terrain(**c) if k else 'sea')
        if k:
            r['province']=named_parts[i][1]
            lon=c['x']*84/W-25
            lat=72-c['y']*44/H
            # Europe objective excludes colonial holdings, Anatolia and the
            # Asian Caucasus. An island belongs to its geographic theater.
            if ((lat >= 35.91 and lon < 26) or (lat >= 42 and lon < 58)
                or k in ('greece','bulgaria','romania') or k == 'turkey' and lon < 29 and lat >= 40.6):
                r['europe']=True
            if len(waterlines.query(p,predicate='crosses')):r['river']=True
            if any(math.dist(project(*pt),(c['x'],c['y']))<1.75 for pt in [(26,45),(49.8,40.5),(43.6,43.35),(24,49.1),(44.4,35.4),(49.2,31.5),(49,53.3),(9.8,52.8),(19.4,47.2)]): r['oil']=True
        regions.append(r)
    borders=connect(parts,regions)
    capitals={}
    for k,p,name,cap,port in sorted(cities,key=lambda c:(not c[3],not c[4])):
        # The source pin for Lisbon was inland, east of the Tagus.
        if cap and k=='portugal':p=Point(project(-9.14,38.72))
        idx=[i for i,(h,_) in enumerate(parts) if h==k]
        if cap and k=='portugal':
            idx=[i for i in idx if regions[i]['province']=='Lisboa']
            p=nearest_points(parts[idx[0]][1].buffer(-.04),p)[0]
        def dist(i):return (parts[i][1].distance(p),math.dist((p.x,p.y),(regions[i]['x'],regions[i]['y'])))
        def coastal(i): return any(not regions[j]['home'] for j in regions[i]['neighbors'])
        if not idx:continue
        i=min(idx,key=dist)
        if 'city' in regions[i]:
            # Several towns can lie in one province. Do not transfer a town
            # to a neighbouring province just because its slot is occupied.
            if parts[i][1].contains(p):
                regions[i].setdefault('towns',[]).append(dict(name=name,**point(p.coords[0])))
            continue
        regions[i]['city']=name
        # Keep the actual city position when possible. Give units a little
        # space to assemble on the landward side of coasts and river mouths.
        if parts[i][1].contains(p):
            inside=parts[i][1].buffer(-.24)
            centerline=nearest_points(inside,p)[0] if not inside.is_empty else None
            if centerline is not None and p.distance(centerline)<.4:
                loc=point(centerline.coords[0])
                if parts[i][1].contains(Point(loc['x'],loc['y'])):regions[i].update(loc)
        if cap:
            capitals[k]=i
            regions[i]['capital']=True
            if k=='uk':regions[i]['province']='London'
        if coastal(i) and (port or cap):regions[i]['port']=True
    nations=[]
    for k,color in zip(EN,COLORS,strict=True):
        c=COUNTRIES[k]
        nations.append(dict(id=k,tr=c['name'],en=EN[k],flag=FLAGS.get(k,c['flag']),color='#'+color,capital=capitals[k]))
        coast=[r for r in regions if r['home']==k and any(not regions[j]['home'] for j in r['neighbors'])]
        if coast and not any('port' in r for r in coast):
            max(coast,key=lambda r:('city' in r,parts[r['id']][1].area))['port']=True
    data=dict(width=W,height=H,regions=regions,borders=borders,nations=nations,rivers=[list(map(point,s.coords)) for s in river_lines])
    refine(data)
    validate(data)
    boundary_count = len(data["borders"])
    OUT.write_text(json.dumps(pack(data),ensure_ascii=False,separators=(',',':'))+'\n')
    print(len(regions),boundary_count,Counter(r['terrain'] for r in regions),OUT.stat().st_size)

if __name__=='__main__':
    shapes=outlines(sys.argv[2])
    parts,cities=navigation_mesh(shapes)
    write(provinces(parts,sys.argv[3]),cities,list(rivers(sys.argv[1])))
