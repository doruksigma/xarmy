"""Ballfront global 1936 atlas. Run as documented in WORLD-SOURCES.md."""
from collections import Counter, defaultdict
import colorsys
import json
import math
import random
import sys

import shapely as sh
from shapely import Point, Polygon, MultiPoint, LineString, box
from shapely.ops import nearest_points, polygonize

import atlas as eu

WIDTH, HEIGHT = 360, 150
FIELD = box(0, 0, WIDTH, HEIGHT)
EPS = .001
OUT = eu.GAME / 'src/world-atlas.json'


def project(lon, lat):
    return lon + 180, 85 - lat


def unproject(x, y):
    return x - 180, 85 - y


def from_eu(x, y):
    return x * 84 / 145 + 155, y * 44 / 100 + 13


def dotfront(x, y):
    return x / 1.5, y / 2.2


# Reuse the European atlas' polygon reader, river filter, graph and codec.
eu.W, eu.H, eu.FIELD, eu.atlas, eu.project = WIDTH, HEIGHT, FIELD, dotfront, project
EN = {**eu.EN, **dict(zip(list(eu.COUNTRIES)[29:], (
    'United States|Canada|Newfoundland|Mexico|Cuba|Haiti|Dominican Republic|Guatemala|Honduras|El Salvador|Nicaragua|Costa Rica|Panama|Colombia|Venezuela|Ecuador|Peru|Brazil|Bolivia|Paraguay|Chile|Argentina|Uruguay|'
    'Japan|China|Manchukuo|Mongolia|Tannu Tuva|Tibet|Xinjiang|Siam|Iran|Iraq|Afghanistan|Nepal|Bhutan|Saudi Arabia|Yemen|Oman|Kuwait|Bahrain|Qatar|Trucial States|Transjordan|British India|British Malaya|Brunei|French Indochina|Dutch East Indies|Philippines|'
    'Ethiopia|Liberia|Egypt|South Africa|Australia|New Zealand|Tonga|Iceland|Andorra|Monaco|San Marino|Vatican City|Liechtenstein'
).split('|'), strict=True))}

# Free City under League of Nations protection. Keep a separate controller,
# not a German/Polish military occupation at the start of the campaign.
eu.COUNTRIES['danzig'] = dict(name='Özgür Danzig Şehri', flag='DAN', capital='danzig', path='')
EN['danzig'] = 'Free City of Danzig'

# Locations absent from the source's strategic city list. Some islands are
# too small at the source scale for a hull or a tappable marker.
ISLANDS = [
    ('usa', 'Midway', -177.37, 28.21), ('usa', 'Attu', 173.05, 52.85),
    ('usa', 'Kiska', 177.6, 51.97), ('usa', 'Wake', 166.62, 19.29),
    ('japan', 'Iwo Jima', 141.32, 24.76), ('uk', 'Tarawa', 172.98, 1.35),
    ('japan', 'Peleliu', 134.24, 7.0), ('usa', 'Johnston', -169.53, 16.73),
    ('japan', 'Eniwetok', 162.34, 11.35), ('japan', 'Kwajalein', 167.73, 8.72),
    ('uk', 'Tulagi', 160.15, -9.1), ('france', 'Fort-de-France', -61.07, 14.60),
    ('france', 'Basse-Terre', -61.73, 15.99), ('france', 'Saint-Denis', 55.45, -20.88),
    ('uk', 'Georgetown (Ascension)', -14.42, -7.93),
]
EXTRA = [
    ('france', 'Antakya', 36.16, 36.2), ('france', 'Vichy', 3.43, 46.13),
    ('france', 'Dunkerque', 2.37, 51.04), ('france', 'Dieppe', 1.08, 49.92),
    ('belgium', 'Bastogne', 5.72, 50.0), ('france', 'Sedan', 4.94, 49.7),
    ('czechoslovakia', 'Užhorod', 22.3, 48.62), ('czechoslovakia', 'Karlovy Vary', 12.87, 50.23),
    ('czechoslovakia', 'Český Těšín', 18.62, 49.75), ('romania', 'Cernăuți', 25.94, 48.29),
    ('romania', 'Silistra', 27.27, 44.12), ('egypt', 'El Alameyn', 28.96, 30.84),
    ('uk', 'Berbera', 45.02, 10.44), ('india', 'Imphal', 93.94, 24.82),
    ('india', 'Kohima', 94.11, 25.67), ('mongolia', 'Halhin Gol', 118.4, 47.6),
    ('japan', 'Kaijō', 126.55, 37.97), ('finland', 'Petsamo', 31.2, 69.55),
    ('germany', 'Torgau', 13.0, 51.56), ('germany', 'Remagen', 7.23, 50.58),
    ('italy','Rodos',28.22,36.42), ('italy','İstanköy',27.29,36.89),
    ('japan','Dairen',121.64,38.92), ('portugal','Makao',113.54,22.19),
    ('portugal','Goa',73.83,15.49), ('france','Pondichéry',79.83,11.93),
    ('romania','Cetatea Albă',30.35,46.2), ('romania','Bazargic',27.83,43.57),
    ('spain','Sidi Ifni',-10.17,29.38), ('uk','Buea',9.24,4.15),
    ('indochina','Huế',107.59,16.46), ('indochina','Da Nang',108.2,16.06),
    ('malaya','Malakka',102.25,2.19),('spain','Melilla',-2.94,35.29),
    ('usa','Pearl Harbor',-157.96,21.36), ('australia','Lae',146.99,-6.73),
    ('ussr','Yalta',34.16,44.49), ('ussr','Kerç',36.47,45.36),
    ('usa','Dutch Harbor',-166.54,53.9),
    ('japan','Genzan',127.43,39.15),
]
PIN = {
    'İstanbul': (28.97, 41.01), 'Lizbon': (-9.14, 38.72), 'Roma': (12.51, 41.89),
    'Bastogne': (5.72, 50.0),
}

PERIOD_NAMES = {
    'Güney Sudan': 'Equatoria', 'Britanya Hint Okyanusu Toprakları': 'Chagos',
    'Tuvalu': 'Ellice Adaları', 'Australian Indian Ocean Territories':'Christmas Adası',
    'Fransız Güney ve Antarktika Toprakları':'Kerguelen', 'Honiara':'Guadalcanal',
    'Iqaluit':'Frobisher Bay', 'Alert':'Ellesmere',
    'Portekiz':'Ponta Delgada', 'Hollanda':'Bonaire', 'Siachen Buzulu':'Siachen'
}
PROVINCES = {
    'Český Těšín':'Morava a Slezsko', 'Ostrava':'Morava a Slezsko', 'Zlín':'Morava a Slezsko',
    'Bratislava':'Slovensko', 'Košice':'Slovensko', 'Prešov':'Slovensko', 'Užhorod':'Podkarpatská Rus',
    'Antakya':'İskenderun Sancağı', 'Petsamo':'Petsamo', 'Viipuri':'Viipuri', 'Cernăuți':'Cernăuți',
    'Klaipėda':'Klaipėda', 'Silistra':'Durostor', 'Bazargic':'Caliacra', 'Cetatea Albă':'Cetatea Albă',
    'Lwów':'Lwów', 'Brest-Litovsk':'Polesie','Gibraltar':'Gibraltar',
}
# Navigation corridors, in longitude and latitude. Keep both the canal and
# the adjacent friendly land connected via distinct water and ferry edges.
CHANNELS = [
    [(26.1, 39.98), (26.28, 40.05), (26.4, 40.14), (26.62, 40.32), (26.84, 40.47),
     (27.25, 40.58), (28.0, 40.75), (28.83, 40.87), (29.022, 41.04),
     (29.062, 41.18), (29.22, 41.54)],
    [(32.31, 31.76), (32.31, 30.75), (32.34, 30.53), (32.56, 30.21), (32.56, 29.56)],
    [(-79.94, 9.43), (-79.85, 9.21), (-79.67, 9.08), (-79.56, 8.92), (-79.49, 8.76)],
]
WATER = [project(*pt) for path in CHANNELS for pt in path]


def outlines():
    raw = {k:eu.source(k) for k in eu.COUNTRIES}
    # Corrections used by the existing European atlas.
    def transfer(to, sources, hull):
        for k in sources:
            raw[to] = raw[to].union(raw[k].intersection(hull))
            raw[k] = raw[k].difference(hull)
    def since(points):
        return Polygon([project(*pt) for pt in points])
    transfer('france', ['turkey'], since([(35.75,36.95),(36.16,36.93),(36.74,36.76),
                                        (36.62,36.27),(36.37,35.67),(35.7,35.69)]))
    transfer('finland', ['ussr'], since([(28.7,68.4),(28.7,69.3),(31.6,70.0),(32.25,69.4),(30.2,68)]))
    transfer('czechoslovakia', ['hungary','poland','ussr','romania'], Polygon(
        [from_eu(x,y) for x,y in [(79.1,52.0),(81.5,51.9),(82.8,52.5),(84.8,53.6),
                                 (84.7,54.9),(82.6,54.6),(81.3,53.8),(79.4,53.5)]]))
    transfer('poland', ['ussr'], box(*from_eu(84.7,53.25), *from_eu(89.3,55.25)))
    # Strategic enclaves, prewar leases and widely separated island groups.
    # Only transfer source land; the free city is clipped to the bay.
    transfer('danzig', ['poland','germany'], since([(18.35,54.40),(18.62,54.48),
        (19.53,54.38),(19.26,54.13),(18.81,53.94),(18.49,54.08)]))
    transfer('italy', ['greece'], since([(26.17,37.38),(26.88,37.47),(28.60,36.98),
                                     (30,36.20),(29.8,35.1),(26.8,35.1)]))
    # Avoid accidentally giving the Japanese army any of mainland Siberia
    # or the tip of Kamchatka along with Karafuto and the Kurils.
    transfer('ussr',['japan'],box(*project(139.9,50), *project(141.76,46.3)))
    transfer('ussr',['japan'],box(*project(156.5,52.2), *project(159.2,50.9)))
    transfer('japan',['manchukuo','china'],since([(121.02,38.67),(121.46,39.26),
                                           (122.32,39.17),(122.43,38.82)]))
    transfer('uk',['france'],since([(8.6,4),(9.75,3.97),(9.79,5.04),(10.75,6.17),
                                     (10.87,6.62),(10.43,7.12),(9.11,6.52)]))
    transfer('spain',['france'],since([(-17.18,21.34),(-17,26.04),(-13.42,27.67),
         (-8.67,27.67),(-8.67,26),(-12,26),(-12,23.5),(-13,22.76),(-13,21.34)]))
    transfer('spain',['france'],since([(-11.99,27.67),(-8.67,27.67),(-8.67,28.78),
                                     (-10.13,28.64),(-10.7,28.99)]))
    transfer('romania',['ussr'],since([(28.16,45.52),(29.71,46.57),(30.43,46.29),
                                      (30.58,45.71),(29.77,45.18),(28.62,45.22)]))
    transfer('romania',['bulgaria'],since([(26.57,44.14),(27.05,43.81),(28.66,43.27),
                                          (28.92,44.21),(27.36,44.33)]))
    transfer('romania',['poland','czechoslovakia'],since([(23.32,47.72),(23.46,47.94),
      (24.1,47.98),(24.66,47.94),(25.4,48.13),(25.82,48.48),(26.26,48.58),
      (26.68,48.5),(26.65,47.9),(24.92,47.61)]))
    transfer('finland',['ussr'],since([(28.83,66.2),(29.82,67.68),(30.11,67.34),(29.75,66.4)]))
    transfer('finland',['ussr'],since([(29.44,61.1),(31.94,62.79),(32.94,61.77),(31.94,60.98)]))
    transfer('germany',['poland'],since([(16.08,54.60),(17.59,54.46),(17.83,54.14),
             (17.37,53.79),(17.27,53.41),(16.5,53.22)]))
    transfer('germany',['poland'],since([(16.75,51.56),(17.76,51.18),
            (17.81,50.74),(18.35,50.44),(18.13,50.14),(17.25,50.33)]))
    transfer('poland',['germany'],since([(15.92,52.90),(16.09,52.20),(16.64,51.91),
             (17.5,52.38),(16.91,52.93)]))
    transfer('poland',['ussr'],since([(26.48,55.7),(27.53,55.76),(27.53,55.08),
              (26.92,54.72),(26.94,52.05),(27.52,51.63),(27.15,50.74),(26.38,50.15)]))
    transfer('ussr',['poland'],since([(26.87,54.13),(27.25,54.22),(27.35,52.98),(26.99,52.40)]))
    # Very small dependencies disappear when a hull rounds to a line at
    # this scale. Retain their coastal markers on the correct continent.
    for k,lon,lat,radius in [('uk',-5.35,36.14,.046),('uk',179.21,-8.52,.066),
                            ('portugal',113.54,22.19,.05),('portugal',73.85,15.46,.19),
                            ('france',79.83,11.93,.056),('spain',-10.17,29.38,.16)]:
        hull = Point(project(lon,lat)).buffer(radius,quad_segs=4)
        for owner,parts in raw.items():
            if owner != k and parts.intersects(hull):raw[owner]=parts.difference(hull)
        raw[k]=raw[k].union(hull)
    # At this scale the Vatican is narrower than a screen pixel.
    for k, name, lon, lat in ISLANDS + [('vatican','Vatikan',12.454,41.903)]:
        pin = Point(project(lon,lat))
        if k=='vatican' or raw[k].distance(pin) > .15:
            raw[k] = raw[k].union(pin.buffer(.018 if k=='vatican' else .10, quad_segs=3))
    cuts = sh.union_all([LineString([project(*pt) for pt in path]).buffer(.029,quad_segs=1)
                         for path in CHANNELS])
    # Retain the full island chain wherever there are settlements.
    pins = defaultdict(list)
    for c in eu.DATA['cities']:
        pins[c['country']].append(Point(dotfront(c['x'],c['y'])))
    for k,_,lon,lat in ISLANDS:
        pins[k].append(Point(project(lon,lat)))
    for k,_,lon,lat in EXTRA:
        pins[k].append(Point(project(lon,lat)))
    pins['danzig'].append(Point(project(18.65,54.35)))
    for k,p in raw.items():
        tree = sh.STRtree(pins[k])
        keep = [shape for shape in eu.polys(p) if shape.area > .12 or
                len(tree.query(shape, predicate='dwithin', distance=.05))]
        raw[k] = sh.set_precision(sh.union_all(list(eu.polys(sh.union_all(keep).difference(cuts).intersection(FIELD)))), EPS)
        assert not raw[k].is_empty, k
    return dict(sorted(raw.items(), key=lambda t:t[1].area))


def sites(shapes):
    locations = [(c['country'], c['name'], PIN.get(c['name'],unproject(*dotfront(c['x'],c['y']))),
                  c['id'] == eu.COUNTRIES[c['country']]['capital'], c['port'])
                 for c in eu.DATA['cities']]
    locations += [('danzig','Danzig',(18.65,54.35),True,True)]
    locations += [(k, n, (x,y), False, True) for k,n,x,y in ISLANDS]
    locations += [(k,n,(x,y),False,n in {'Rodos','İstanköy','Makao','Dairen','Goa','Pondichéry',
                   'Melilla','Pearl Harbor','Dutch Harbor','Genzan','Lae','Da Nang'}) for k,n,x,y in EXTRA]
    cities, seeds = [], list(WATER)
    occupied = defaultdict(list)
    def insert(pt, radius):
        x, y = pt
        i, j = int(x/5), int(y/5)
        for a in range(i-1,i+2):
            for b in range(j-1,j+2):
                if any(math.dist(pt,p) < radius for p in occupied[a,b]):
                    return False
        occupied[i,j].append(pt)
        seeds.append(pt)
        return True
    for k, name, coord, capital, port in sorted(locations,key=lambda t:not t[3]):
        name=PERIOD_NAMES.get(name,name)
        p = Point(project(*coord))
        if shapes[k].distance(p) > .45:
            raise ValueError(f'Unplaced city {k} {name} {coord}')
        if not shapes[k].contains(p) or shapes[k].boundary.distance(p)<.004:
            piece = min(eu.polys(shapes[k]),key=lambda part:part.distance(p))
            interior = piece.buffer(-.01)
            p = nearest_points(interior,p)[0] if not interior.is_empty else piece.representative_point()
        if insert((p.x,p.y),.006):
            cities.append((k,p,name,capital,port))
    land = sh.union_all(list(shapes.values()), grid_size=EPS)
    sh.prepare(land)
    rng = random.Random(19360101)
    for _ in range(110000):
        x, y = rng.uniform(0,WIDTH), rng.uniform(0,HEIGHT)
        dense = 168<x<225 and 25<y<51
        if sh.contains_xy(land,x,y):
            radius = .59 if dense else 1.14 if 250<x<324 and 40<y<90 else 2.45 if y<23 else 1.60
        else:
            radius = 1.32 if dense else 4.65
        insert((x,y),radius)
    print('Seeds', len(seeds), 'cities',len(cities))
    return seeds, cities


def cells(shapes):
    seeds, cities = sites(shapes)
    lines = sh.voronoi_polygons(MultiPoint(seeds),extend_to=FIELD,only_edges=True)
    layers = [FIELD.boundary, lines.intersection(FIELD)] + [s.boundary for s in shapes.values()]
    # Polygonize once for precise shared vertices, including island cells.
    for _ in range(4):
        pieces = list(polygonize(sh.union_all(layers,grid_size=EPS)))
        holes = [(p, ring) for p in pieces for ring in p.interiors]
        if not holes:
            break
        for p, ring in holes:
            y = round(Polygon(ring).representative_point().y,3)
            layers.append(LineString([(0,y),(WIDTH,y)]).intersection(box(*p.bounds).buffer(.01)))
    # At the output precision sub-tile slivers are smaller than a legal
    # sector. No navigable or playable district may end up inside a hole.
    assert all(Polygon(ring).area <= .0001 for _,ring in holes)
    keys = list(shapes)
    tree = sh.STRtree(list(shapes.values()))
    owners = []
    for p in pieces:
        matches = tree.query(p.representative_point(),predicate='within')
        owners.append(keys[min(matches)] if len(matches) else '')
    lookup = sh.STRtree(pieces)
    fixed = set()
    for k,pt,*_ in cities:
        fixed.update(i for i in lookup.query(pt,predicate='within') if owners[i]==k)
    for xy in WATER:
        fixed.update(lookup.query(Point(xy),predicate='within'))
    parent = list(range(len(pieces)))
    for i in sorted(parent, key=lambda j:pieces[j].area):
        p = pieces[i]
        if i in fixed or p.area > (.09 if owners[i] else .49):
            continue
        options = []
        for j in lookup.query(p,predicate='touches'):
            if owners[i]!=owners[j] or (pieces[j].area,j)<=(p.area,i):
                continue
            edge = p.intersection(pieces[j]).length
            if edge>.001:
                options.append((edge,j))
        if options:
            parent[i] = max(options)[1]
    groups = defaultdict(list)
    for i,p in enumerate(pieces):
        while parent[i]!=i:
            i = parent[i]
        groups[i].append(p)
    result = []
    for i, group in groups.items():
        cell = sh.coverage_union_all(group) if len(group)>1 else group[0]
        use = [cell] if cell.geom_type=='Polygon' and cell.is_valid and not cell.interiors else group
        for part in use:
            if part.area>.0001:
                result.append((owners[i], part))
    print('Areas',len(result),Counter('land' if k else 'sea' for k,p in result))
    result.sort(key=lambda item:(not item[0], item[0],item[1].centroid.y,item[1].centroid.x))
    return result, cities



def terrain(x, y):
    lon, lat = unproject(x,y)
    if 41.7<lat<47.3 and 5<lon<14.3 or 42<lat<43.45 and -1<lon<3.25:
        return 'mountain'
    index = math.floor(y*4.4)*1080 + math.floor(x*3)
    return ['plain','plain','forest','mountain','desert','plain'][eu.TERRAIN[index]]


def assign_names(parts, regions, cities):
    # Use European campaign names on the corresponding side of the border.
    # Elsewhere sectors are named after their closest same-country town.
    europe = json.loads(eu.OUT.read_text())
    labels = defaultdict(list)
    for r in europe['regions']:
        if r['home']:
            labels[r['home']].append((Point(from_eu(r['x'],r['y'])),r['province']))
    towns = defaultdict(list)
    for k,p,name,_,_ in cities:
        towns[k].append((p,name))
    def anchors(points):
        return {k:(sh.STRtree([p for p,_ in vals]), [s for _,s in vals]) for k,vals in points.items()}
    local, global_map = anchors(labels), anchors(towns)
    by_country = defaultdict(list)
    for i,(k,p) in enumerate(parts):
        if not k:
            continue
        by_country[k].append(i)
        center = Point(regions[i]['x'],regions[i]['y'])
        tree, names = global_map[k]
        regions[i]['province'] = names[tree.nearest(center)]
        if k in local:
            tree, names = local[k]
            j = tree.nearest(center)
            if tree.geometries[j].distance(center)<2.25:
                regions[i]['province'] = names[j]
    capitals = {}
    for k,p,name,capital,port in cities:
        idx = by_country[k]
        i = min(idx, key=lambda i:parts[i][1].distance(p))
        r = regions[i]
        assert parts[i][1].distance(p)<.005,(k,p,name)
        r['province']=PROVINCES.get(name,r['province'])
        if 'city' in r:
            assert not capital
            r.setdefault('towns',[]).append(dict(name=name, **eu.point(p.coords[0])))
            print('Town',k,name,r['city'])
            continue
        r['city'] = name
        if capital:
            r['capital'] = True
            capitals[k] = i
        if port or capital or name in {'Gibraltar','Burgaz','Brest','Dieppe','Hong Kong','Süveyş','Dunkerque','Sevastopol','Trieste','Petsamo','Malakka','Antakya','Tarawa'}:
            r['port'] = True
    return capitals


def get_nations(capitals):
    nations = []
    for idx,(k,c) in enumerate(eu.COUNTRIES.items()):
        # Existing palette in Europe, distinguish repeated overseas swatches.
        if idx < 29:
            color = '#' + eu.COLORS[idx]
        else:
            rgb = colorsys.hls_to_rgb((idx*.618033989)%1,.53+.05*(idx%4),.32+.05*(idx%3))
            color = '#' + ''.join(f'{round(v*255):02x}' for v in rgb)
        nation = dict(id=k, tr=c['name'], en=EN[k], flag=eu.FLAGS.get(k,c['flag']),
                      color=color, capital=capitals[k])
        if c.get('subjectOf'):
            nation['subjectOf'] = c['subjectOf']
        nations.append(nation)
    return nations


def reachable(regions, start, allow):
    queue, visited = [start], {start}
    while queue:
        for j in regions[queue.pop()]['neighbors']:
            if j not in visited and allow(regions[j]):
                queue.append(j)
                visited.add(j)
    return visited


def pacific_routes(parts, regions):
    # Link the two Pacific edges only where the complete shipping lane
    # lies on water on BOTH halves of the equirectangular chart.
    water = sh.union_all([p for k,p in parts if not k],grid_size=EPS).buffer(.0001)
    sh.prepare(water)
    west = [r for r in regions if not r['home'] and r['x']<8]
    east = [r for r in regions if not r['home'] and r['x']>WIDTH-8]
    count=0
    for a in west:
        for b in east:
            dx=WIDTH+a['x']-b['x']
            dy=a['y']-b['y']
            if math.hypot(dx,dy)>8:
                continue
            y=a['y']-dy*a['x']/dx
            if (water.covers(LineString([(a['x'],a['y']),(0,y)])) and
                water.covers(LineString([(b['x'],b['y']),(WIDTH,y)]))):
                a['neighbors'].append(b['id'])
                b['neighbors'].append(a['id'])
                count+=1
    for r in west+east:
        r['neighbors'].sort()
    assert count
    print("Pacific lanes",count)


def export(parts, cities, rivers):
    river_index = sh.STRtree(rivers)
    regions = []
    print('Assigning terrain')
    for i,(k,p) in enumerate(parts):
        loc = eu.center(p)
        if not k:
            for xy in WATER:
                if p.contains(Point(xy)):
                    loc = eu.point(xy)
                    break
        r = dict(id=i,home=k,polygon=list(map(eu.point,list(p.exterior.coords)[:-1])),
                 **loc,neighbors=[],terrain=terrain(**loc) if k else 'sea')
        if k:
            r['europe'] = True
            if len(river_index.query(p, predicate='crosses')):
                r['river'] = True
        regions.append(r)
    print('Connecting')
    borders = eu.connect(parts, regions)
    print('Connected',len(borders))
    pacific_routes(parts,regions)
    capitals = assign_names(parts, regions, cities)
    nations = get_nations(capitals)
    ocean = reachable(regions, max((i for i,(k,p) in enumerate(parts) if not k),
                                   key=lambda i:parts[i][1].area), lambda r:not r['home'])
    for r in regions:
        if r.get('port') and not ocean.intersection(r['neighbors']):
            del r['port']
    for k in capitals:
        shore = [r for r in regions if r['home']==k and ocean.intersection(r['neighbors'])]
        if shore and not any(r.get('port') for r in shore):
            max(shore,key=lambda r:('city' in r,parts[r['id']][1].area))['port'] = True
    reachable_ids = reachable(regions,0,lambda _:True)
    assert len(reachable_ids)==len(regions)
    for n in nations:
        assert regions[n['capital']]['home']==n['id'] and regions[n['capital']]['capital']
    assert all(r['id'] in regions[i]['neighbors'] for r in regions for i in r['neighbors'])
    for path in CHANNELS:
        for lon,lat in path:
            x,y=project(lon,lat)
            assert any(r['id'] in ocean and abs(x-r['x'])<EPS and abs(y-r['y'])<EPS for r in regions)
    print('Connected components',len(reachable_ids),'ocean',len(ocean),'ports',sum(int(r.get('port',0)) for r in regions))
    print('Isolated IDs',[(i, r['home'],r['x'],r['y']) for i,r in enumerate(regions) if i not in reachable_ids][:20])
    data = dict(width=WIDTH,height=HEIGHT,regions=regions,nations=nations,borders=borders,
                rivers=[list(map(eu.point,line.coords)) for line in rivers])
    OUT.write_text(json.dumps(eu.pack(data),ensure_ascii=False,separators=(',',':'))+'\n')
    print(len(regions),Counter(r['terrain'] for r in regions),OUT.stat().st_size)


if __name__=='__main__':
    parts,cities=cells(outlines())
    export(parts,cities,list(eu.rivers(sys.argv[1])))
