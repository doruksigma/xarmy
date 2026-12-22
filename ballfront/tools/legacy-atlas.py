"""Build the compact crosswalk from the previous atlas. See MAP-SOURCES.md."""
import json
import math
import sys
from collections import defaultdict
from pathlib import Path

src = Path(__file__).resolve().parents[1] / 'src'
old = json.loads(Path(sys.argv[1]).read_text())
new = json.loads((src / 'atlas.json').read_text())
base = 2807
assert len(old['regions']) == len(new['regions']) == base
assert len(old['rings']) == 7516 and len(new['rings']) == 7486
for a,b in zip(old['regions'],new['regions']):
    for key in ('id','home','province','city','port','capital','x','y'):
        assert a.get(key) == b.get(key), (a['id'], key)

def cells(atlas):
    for r in atlas['regions']:
        yield r['id'], (r['x'],r['y']), r['neighbors']
    for i,neighbors in enumerate(atlas['adjacent']):
        root,x,y = atlas['districts'][5*i:5*i+3]
        yield root, (x,y), neighbors

def nearest(source,dest,ports=False):
    # Root IDs are stable. Constrain matches to the same original province
    # fragment, even if a foreign district or an island would be closer.
    water = {r['id'] for r in source['regions'] if not r['home']}
    family = defaultdict(list)
    for i,(root,pt,neighbors) in enumerate(cells(dest)):
        family[root].append((i, pt, not water.isdisjoint(neighbors)))
    for i,(root,pt,neighbors) in enumerate(cells(source)):
        if i < base:
            continue
        coast = ports and not water.isdisjoint(neighbors)
        yield min(family[root], key=lambda r: (coast and not r[2], math.dist(pt,r[1]), r[0]))[0]

data = dict(toNew=list(nearest(old,new,True)), toOld=list(nearest(new,old)))
(src / 'legacy-atlas.json').write_text(json.dumps(data,separators=(',',':')) + '\n')
