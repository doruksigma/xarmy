"""Sculpt photorealistic Istanbul monuments, 3 distinct single-mesh UV-mapped city building
archetypes (zero missing walls!), bridge towers, and a detailed 3-class Bosphorus fleet
(Sehir Hatlari Ferry, 150m Container Ship, Stealth Naval Corvette) in Blender 4.0.2 -> landmarks.glb.
"""
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector, Matrix

OUT = Path(__file__).resolve().parents[3] / "public" / "bogaz-ejderhasi" / "models" / "landmarks.glb"
OUT.parent.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, rgba, metallic=0.08, roughness=0.68, emi=None, emi_s=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get("Principled BSDF")
    b.inputs["Base Color"].default_value = rgba
    b.inputs["Metallic"].default_value = metallic
    b.inputs["Roughness"].default_value = roughness
    if emi is not None:
        b.inputs["Emission Color"].default_value = emi
        b.inputs["Emission Strength"].default_value = emi_s
    return m


M_STONE = mat("Limestone", (0.76, 0.68, 0.56, 1.0), metallic=0.04, roughness=0.78)
M_WHITE = mat("WhitePlaster", (0.90, 0.87, 0.81, 1.0), metallic=0.04, roughness=0.66)
M_DOME = mat("LeadDome", (0.26, 0.31, 0.37, 1.0), metallic=0.45, roughness=0.40)
M_TILE = mat("Terracotta", (0.54, 0.21, 0.13, 1.0), metallic=0.04, roughness=0.76)
M_STEEL = mat("BridgeSteel", (0.74, 0.78, 0.83, 1.0), metallic=0.68, roughness=0.32)
M_GLASS = mat("ArchGlass", (0.12, 0.22, 0.32, 1.0), metallic=0.84, roughness=0.14)
M_GOLD = mat("FinialGold", (0.94, 0.72, 0.24, 1.0), metallic=0.90, roughness=0.22)
M_GLOW = mat("WarmWindow", (1.0, 0.78, 0.42, 1.0), metallic=0.0, roughness=0.15, emi=(1.0, 0.72, 0.32, 1.0), emi_s=3.2)
M_YELLOW = mat("FerryYellow", (0.90, 0.64, 0.10, 1.0), metallic=0.18, roughness=0.38)
M_HULL = mat("DarkHull", (0.12, 0.16, 0.21, 1.0), metallic=0.38, roughness=0.48)
M_REDHULL = mat("CargoRed", (0.58, 0.13, 0.11, 1.0), metallic=0.25, roughness=0.52)
M_BLUEBOX = mat("ContBlue", (0.11, 0.34, 0.58, 1.0), metallic=0.22, roughness=0.52)
M_TEALBOX = mat("ContTeal", (0.10, 0.44, 0.42, 1.0), metallic=0.22, roughness=0.52)
M_NAVY = mat("NavalGrey", (0.34, 0.39, 0.45, 1.0), metallic=0.46, roughness=0.42)
M_SINGLE = mat("InstancedArch", (0.85, 0.82, 0.78, 1.0), metallic=0.08, roughness=0.68)
M_CABIN = mat("CabinGlass", (0.14, 0.22, 0.28, 1.0), metallic=0.55, roughness=0.18, emi=(1.0, 0.74, 0.36, 1.0), emi_s=0.65)
M_CRANE = mat("CraneYellow", (0.86, 0.62, 0.08, 1.0), metallic=0.32, roughness=0.42)

MATS = [
    M_STONE, M_WHITE, M_DOME, M_TILE, M_STEEL, M_GLASS, M_GOLD, M_GLOW,
    M_YELLOW, M_HULL, M_REDHULL, M_BLUEBOX, M_TEALBOX, M_NAVY, M_SINGLE,
    M_CABIN, M_CRANE,
]


def box(bm, c, s, mi=0, rx=0.0, ry=0.0, rz=0.0):
    m = (
        Matrix.Translation(c)
        @ Matrix.Rotation(rz, 4, "Z")
        @ Matrix.Rotation(ry, 4, "Y")
        @ Matrix.Rotation(rx, 4, "X")
        @ Matrix.Diagonal((s[0], s[1], s[2], 1.0))
    )
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=m, calc_uvs=True)
    for v in res["verts"]:
        for f in v.link_faces:
            f.material_index = mi


def cyl(bm, c, r0, r1, h, segs=18, mi=0, rx=0.0, ry=0.0):
    m = Matrix.Translation(c) @ Matrix.Rotation(ry, 4, "Y") @ Matrix.Rotation(rx, 4, "X")
    res = bmesh.ops.create_cone(
        bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r0, radius2=r1, depth=h, matrix=m
    )
    for v in res["verts"]:
        for f in v.link_faces:
            f.material_index = mi


def dome(bm, c, r, mi=2, segs=24, rings=10):
    ring_v = []
    for j in range(rings):
        phi = (j / (rings - 1)) * (math.pi * 0.52)
        rr = r * math.cos(phi)
        zz = c[2] + r * math.sin(phi)
        ring = []
        for i in range(segs):
            a = (i / segs) * math.tau
            rib = 1.0 + 0.015 * math.cos(a * 16)
            ring.append(bm.verts.new(Vector((c[0] + math.cos(a) * rr * rib, c[1] + math.sin(a) * rr * rib, zz))))
        ring_v.append(ring)
    for j in range(rings - 1):
        for i in range(segs):
            ni = (i + 1) % segs
            f = bm.faces.new((ring_v[j][i], ring_v[j][ni], ring_v[j + 1][ni], ring_v[j + 1][i]))
            f.material_index = mi
    top = bm.verts.new(Vector((c[0], c[1], c[2] + r * 1.01)))
    for i in range(segs):
        ni = (i + 1) % segs
        f = bm.faces.new((ring_v[-1][i], ring_v[-1][ni], top))
        f.material_index = mi


def add_minaret(bm, x, y, h, scale=1.0, mi_wall=1):
    cyl(bm, (x, y, h * 0.10), 2.8 * scale, 2.5 * scale, h * 0.20, 10, mi_wall)
    cyl(bm, (x, y, h * 0.55), 2.2 * scale, 1.65 * scale, h * 0.72, 12, mi_wall)
    for bf in (0.56, 0.79):
        cyl(bm, (x, y, h * bf), 2.0 * scale, 3.1 * scale, 2.2 * scale, 12, mi_wall)
        cyl(bm, (x, y, h * bf + 1.4 * scale), 2.9 * scale, 2.9 * scale, 1.1 * scale, 12, 7)
    cyl(bm, (x, y, h + 7.5 * scale), 1.85 * scale, 0.08 * scale, 15.0 * scale, 12, 2)
    cyl(bm, (x, y, h + 16.5 * scale), 0.22 * scale, 0.04 * scale, 3.6 * scale, 8, 6)


def box_project_uvs(bm, scale_xy=1.0, scale_z=1.0):
    """Apply clean box-projected UVs to every face so facade window textures map crisply on walls,
    while top horizontal roofs map cleanly into a roof-tone region (v > 0.88)."""
    uv_layer = bm.loops.layers.uv.verify()
    bm.normal_update()
    for f in bm.faces:
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for lp in f.loops:
            co = lp.vert.co
            if az >= ax and az >= ay:
                # Top/bottom roof face: map into clean roof strip [0.89..0.99] of facade atlas!
                lp[uv_layer].uv = (co.x * 0.4 + 0.5, 0.90 + (co.y * 0.08 + 0.04))
            elif ax >= ay:
                # East/West wall: horizontal U along Y, vertical V along Z mapped to [0..0.85]
                lp[uv_layer].uv = ((co.y + 0.5) * scale_xy, max(0.0, min(0.84, co.z * 0.84 * scale_z)))
            else:
                # North/South wall: horizontal U along X, vertical V along Z mapped to [0..0.85]
                lp[uv_layer].uv = ((co.x + 0.5) * scale_xy, max(0.0, min(0.84, co.z * 0.84 * scale_z)))


def finish(bm, name, mats=None, bevel=0.0, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for m in (mats if mats is not None else MATS):
        me.materials.append(m)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if bevel > 0:
        mod = ob.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    return ob


# --- 1. IMPERIAL MOSQUE (Ayasofya / Sultanahmet) ---
bm = bmesh.new()
box(bm, (0, 0, 11), (62, 66, 22), 0)
box(bm, (0, 0, 24), (48, 52, 8), 0)
for s in (-1, 1):
    for o in (-16, 0, 16):
        box(bm, (s * 33, o, 12), (7, 5, 24), 0)
        box(bm, (o, s * 35, 12), (5, 7, 24), 0)
        box(bm, (s * 31.2, o, 13), (0.8, 4.2, 7.5), 7)
        box(bm, (o, s * 33.2, 13), (4.2, 0.8, 7.5), 7)
cyl(bm, (0, 0, 31), 21.5, 20.5, 9, 24, 0)
cyl(bm, (0, 0, 31), 21.7, 21.7, 3.2, 24, 7)
dome(bm, (0, 0, 34.5), 21.0, 2, 28, 12)
cyl(bm, (0, 0, 58.5), 0.7, 0.12, 7.5, 8, 6)
for ox, oy in ((22, 0), (-22, 0), (0, 22), (0, -22)):
    dome(bm, (ox, oy, 24.5), 13.5, 2, 18, 8)
for ox, oy in ((26, 26), (-26, 26), (26, -26), (-26, -26)):
    dome(bm, (ox, oy, 22.0), 7.5, 2, 14, 6)
for mx, my in ((-36, -34), (36, -34), (-36, 34), (36, 34), (-42, 0), (42, 0)):
    add_minaret(bm, mx, my, 66 if abs(mx) < 40 else 58, 1.0, 0)
finish(bm, "HagiaSophia", bevel=0.25)

# --- 2. ORTAKÖY MOSQUE ---
bm = bmesh.new()
box(bm, (0, 0, 8), (28, 28, 16), 1)
for s in (-1, 1):
    box(bm, (s * 14.3, 0, 8.5), (0.6, 12, 8.5), 7)
    box(bm, (0, s * 14.3, 8.5), (12, 0.6, 8.5), 7)
cyl(bm, (0, 0, 18.5), 10.5, 10.2, 5, 20, 1)
dome(bm, (0, 0, 20.5), 10.5, 2, 22, 10)
cyl(bm, (0, 0, 33.5), 0.4, 0.08, 4.5, 8, 6)
add_minaret(bm, -16, 14, 42, 0.72, 1)
add_minaret(bm, 16, 14, 42, 0.72, 1)
finish(bm, "OrtakoyMosque", bevel=0.18)

# --- 3. GALATA TOWER ---
bm = bmesh.new()
cyl(bm, (0, 0, 3), 15.5, 14.2, 6, 22, 0)
cyl(bm, (0, 0, 30), 12.2, 10.8, 52, 24, 0)
cyl(bm, (0, 0, 56.5), 10.8, 13.6, 4.2, 24, 0)
cyl(bm, (0, 0, 60.5), 11.4, 11.2, 4.5, 24, 7)
cyl(bm, (0, 0, 74.5), 12.6, 0.35, 25.0, 24, 2)
cyl(bm, (0, 0, 90.0), 0.45, 0.06, 7.5, 8, 6)
finish(bm, "GalataTower", bevel=0.15)

# --- 4. KIZ KULESİ ---
bm = bmesh.new()
cyl(bm, (0, 0, 2.5), 42, 37, 6.5, 16, 0)
box(bm, (0, 0, 10), (26, 22, 11), 1)
cyl(bm, (0, 0, 19), 18.5, 2.0, 7.5, 4, 3)
box(bm, (2, 0, 21), (11, 11, 22), 1)
cyl(bm, (2, 0, 34), 4.6, 4.6, 5.2, 12, 7)
cyl(bm, (2, 0, 41), 5.8, 0.25, 10.5, 12, 2)
cyl(bm, (2, 0, 48), 0.28, 0.05, 4.2, 8, 6)
finish(bm, "KizKulesi", bevel=0.14)

# --- 5. RUMELİ HİSARI ---
bm = bmesh.new()
t_specs = [(0, 0, 15, 38), (-72, -55, 14, 44), (-62, 62, 13, 40)]
for tx, ty, r, h in t_specs:
    cyl(bm, (tx, ty, h * 0.5), r * 1.08, r, h, 18, 0)
    cyl(bm, (tx, ty, h + 1.2), r * 1.12, r * 1.12, 2.8, 18, 0)
    cyl(bm, (tx, ty, h + 8.5), r * 1.06, 0.3, 13.5, 18, 2)
for a, b in ((0, 1), (1, 2), (2, 0)):
    ax, ay = t_specs[a][0], t_specs[a][1]
    bx, by = t_specs[b][0], t_specs[b][1]
    L = math.hypot(bx - ax, by - ay)
    box(bm, ((ax + bx) * 0.5, (ay + by) * 0.5, 14), (L, 6.5, 24), 0, rz=math.atan2(by - ay, bx - ax))
finish(bm, "RumeliHisari", bevel=0.2)

# --- 6. BÜYÜK ÇAMLICA KULESİ ---
bm = bmesh.new()
cyl(bm, (0, 0, 56), 13.5, 7.2, 112, 18, 1)
cyl(bm, (0, 0, 112), 11.5, 17.5, 20, 20, 5)
cyl(bm, (0, 0, 130), 17.5, 10.5, 18, 20, 5)
cyl(bm, (0, 0, 121), 17.8, 17.8, 3.2, 20, 7)
cyl(bm, (0, 0, 174), 5.2, 1.1, 74, 14, 1)
cyl(bm, (0, 0, 214), 1.6, 1.6, 6, 10, 7)
finish(bm, "CamlicaTower", bevel=0.15)

# --- 7. 15 TEMMUZ BRIDGE PORTAL TOWER ---
bm = bmesh.new()
for sy in (-19.0, 19.0):
    box(bm, (0, sy, 8), (18, 15, 26), 0)
    box(bm, (0, sy, 92), (11.0, 9.2, 168), 4)
    box(bm, (0, sy, 178), (13.2, 11.0, 5.8), 4)
    box(bm, (0, sy, 182), (4.8, 4.8, 3.6), 7)
for pz in (62, 118, 169):
    box(bm, (0, 0, pz), (8.4, 38.0, 6.8), 4)
finish(bm, "BridgeTower", bevel=0.22)

# --- 8. PHOTOREALISTIC LOFTED-HULL BOSPHORUS FLEET (ZERO CONE ARTIFACTS!) ---
def loft_hull(bm, frames, mat_idx, deck_mat=None):
    """Loft a sleek curved ship hull along +Y bow from cross-section frames:
    each frame is (y, half_w_keel, half_w_bilge, half_w_deck, z_keel, z_bilge, z_deck).
    Produces sharp raked ship bows, flared sheer lines, flat deck, and outward normals!"""
    if deck_mat is None:
        deck_mat = mat_idx
    rings = []
    for y, wk, wb, wd, zk, zb, zd in frames:
        # 6-point symmetric cross-section (port deck -> port bilge -> port keel -> stbd keel -> stbd bilge -> stbd deck)
        pts = [
            Vector((-wd, y, zd)),
            Vector((-wb, y, zb)),
            Vector((-wk, y, zk)),
            Vector((wk, y, zk)),
            Vector((wb, y, zb)),
            Vector((wd, y, zd)),
        ]
        rings.append([bm.verts.new(p) for p in pts])

    new_faces = []
    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        # Side & bottom hull strakes
        for k in range(5):
            f = bm.faces.new((r0[k], r0[k + 1], r1[k + 1], r1[k]))
            f.material_index = mat_idx
            new_faces.append(f)
        # Top weather deck connecting port deck (0) to stbd deck (5)
        fd = bm.faces.new((r0[5], r0[0], r1[0], r1[5]))
        fd.material_index = deck_mat
        new_faces.append(fd)

    # Cap stern (rings[0]) and bow (rings[-1])
    for cap_ring in (rings[0], list(reversed(rings[-1]))):
        fc = bm.faces.new(cap_ring)
        fc.material_index = mat_idx
        new_faces.append(fc)

    bmesh.ops.recalc_face_normals(bm, faces=new_faces)


# 8a. Classic Şehir Hatları Istanbul Vapur (~64m classic curved-bow twin-deck white ferry + yellow funnel!)
bm = bmesh.new()
# Sleek navy waterline hull tapering smoothly to a razor-sharp flared classic bow (+Y) & rounded cruiser stern (-Y)
ferry_frames = [
    (-31.5, 1.8, 3.6, 4.4, 0.2, 1.4, 4.2),   # Cruiser stern
    (-26.0, 4.8, 6.4, 7.0, 0.0, 1.5, 4.3),
    (-14.0, 6.6, 7.6, 7.9, 0.0, 1.6, 4.4),   # Broad midship beam
    (  4.0, 6.4, 7.5, 7.8, 0.0, 1.6, 4.6),
    ( 16.0, 4.2, 5.8, 6.5, 0.0, 1.7, 5.0),
    ( 25.0, 1.5, 2.8, 3.9, 0.2, 1.9, 5.6),   # Flared bow cheeks
    ( 32.5, 0.12, 0.22, 0.45, 0.6, 2.4, 6.4),# Sharp raked prow!
]
loft_hull(bm, ferry_frames, mat_idx=9, deck_mat=0)
# Crisp white upper hull bulwark sheer strake
ferry_bulwark = [
    (-29.5, 4.3, 4.4, 4.5, 4.0, 4.6, 5.3),
    (-16.0, 7.5, 7.6, 7.7, 4.2, 4.8, 5.5),
    ( 14.0, 6.6, 6.8, 7.0, 4.5, 5.2, 6.0),
    ( 28.0, 1.9, 2.3, 2.7, 5.2, 5.8, 6.7),
    ( 32.4, 0.18, 0.30, 0.45, 6.0, 6.4, 7.0),
]
loft_hull(bm, ferry_bulwark, mat_idx=1, deck_mat=0)
# Lower & upper classic white passenger saloons with realistic recessed cabin windows (NO neon blowout!)
box(bm, (0, -3.0, 7.4), (13.4, 40.0, 3.6), 1)
box(bm, (0, -3.0, 7.6), (13.8, 34.0, 1.45), 15)  # Warm-lit realistic dark glass salon windows
box(bm, (0, -4.0, 10.8), (11.2, 28.0, 3.2), 1)
box(bm, (0, -4.0, 11.0), (11.6, 23.0, 1.35), 15) # Upper salon glass
box(bm, (0, -4.0, 12.6), (11.8, 29.0, 0.45), 1)  # Sun-deck roof overhang
# Captain's bridge wheelhouse with raked dark windshield
box(bm, (0, 8.8, 14.2), (8.6, 6.8, 2.8), 1)
box(bm, (0, 12.1, 14.5), (7.8, 0.7, 1.25), 5)    # Dark reflective bridge glass
box(bm, (0, 8.8, 15.8), (9.2, 7.4, 0.38), 1)     # Bridge roof brow
# Iconic Şehir Hatları golden-yellow funnel with black cap band + twin masts + 4 white lifeboats
cyl(bm, (0, -1.5, 16.4), 2.1, 1.75, 7.2, 16, 8)
cyl(bm, (0, -1.5, 20.5), 1.80, 1.80, 1.5, 16, 9)
cyl(bm, (0, 9.6, 20.5), 0.28, 0.12, 9.6, 8, 4)
box(bm, (0, 9.6, 22.8), (3.8, 0.3, 0.3), 4)      # Mast yardarm
cyl(bm, (0, -21.0, 15.8), 0.22, 0.10, 7.2, 8, 4) # Aft flag mast
for sx in (-6.2, 6.2):
    for sy in (-10.5, 1.5):
        box(bm, (sx, sy, 12.9), (1.45, 5.2, 1.35), 1)
finish(bm, "IstanbulFerry", bevel=0.06)

# 8b. Massive 160m Bosphorus Container Cargo Ship (curved steel hull, cranes, stacked containers, bridge wings!)
bm = bmesh.new()
# Deep crimson lower hull + dark charcoal upper freeboard + bulbous flared freighter bow!
cargo_lower = [
    (-76.0,  7.0, 10.5, 11.8, 0.0, 2.5, 7.5),   # Transom stern
    (-62.0, 10.8, 12.6, 13.0, 0.0, 2.5, 7.5),
    ( 38.0, 11.0, 12.8, 13.0, 0.0, 2.5, 7.5),   # Long parallel cargo midbody
    ( 56.0,  7.2,  9.5, 11.0, 0.0, 2.8, 8.2),
    ( 69.0,  2.6,  4.4,  6.8, 0.3, 3.2, 9.4),
    ( 78.5,  0.2,  0.4,  1.1, 1.2, 4.0, 10.8),  # Sharp flared cargo bow!
]
loft_hull(bm, cargo_lower, mat_idx=10, deck_mat=9)
cargo_upper = [
    (-76.0, 11.7, 11.9, 12.1, 7.2, 9.5, 12.2),
    (-60.0, 12.9, 13.1, 13.2, 7.2, 9.5, 12.2),
    ( 40.0, 12.9, 13.1, 13.2, 7.2, 9.5, 12.4),
    ( 58.0, 10.6, 11.2, 11.8, 7.8, 10.2, 13.6),
    ( 70.0,  6.4,  7.2,  8.2, 9.0, 11.8, 15.2),
    ( 79.5,  0.3,  0.6,  1.2, 10.2, 13.2, 16.4),
]
loft_hull(bm, cargo_upper, mat_idx=9, deck_mat=13)
# Tall white aft accommodation tower + cantilevered bridge wings + dark glass bridge strip + radar + funnel!
box(bm, (0, -54.0, 23.0), (20.5, 15.0, 21.5), 1)
box(bm, (0, -50.0, 33.0), (28.5, 6.2, 3.6), 1)    # Cantilevered port/starboard bridge wings
box(bm, (0, -46.8, 33.2), (25.5, 0.8, 1.65), 5)   # Dark reflective bridge windshield
box(bm, (0, -53.0, 36.2), (12.0, 7.5, 2.8), 1)    # Compass deck
cyl(bm, (0, -53.0, 42.5), 0.75, 0.28, 10.5, 10, 4)# Radar mast
box(bm, (0, -53.0, 46.0), (5.5, 0.6, 0.6), 4)     # Radar bar
box(bm, (0, -61.0, 37.5), (5.4, 7.2, 9.2), 10)    # Red shipping line funnel casing
box(bm, (0, -61.0, 42.8), (5.6, 7.4, 2.2), 9)     # Black soot cap
# Yellow shipboard cargo gantry cranes between bays
for cy_cr in (-36.0, 6.0, 46.0):
    cyl(bm, (0, cy_cr, 18.0), 1.4, 1.1, 12.0, 10, 16)
    box(bm, (0, cy_cr + 5.5, 25.0), (1.3, 14.0, 1.3), 16, rx=-0.35)
# Neatly stacked multi-color intermodal shipping containers (crimson, cobalt, teal, ochre, white)!
cont_mats = [10, 11, 12, 8, 1]
for row in range(5):
    cy = -25.0 + row * 17.5
    for col in (-7.6, 0.0, 7.6):
        tiers = 2 + ((row + int(abs(col))) % 2)
        for tr in range(tiers):
            mi = cont_mats[(row * 3 + tr * 2 + (0 if col < 0 else 1 if col == 0 else 2)) % 5]
            box(bm, (col, cy, 14.6 + tr * 4.2), (6.5, 15.6, 3.8), mi)
finish(bm, "ContainerShip", bevel=0.08)

# 8c. MILGEM Ada-Class Stealth Bosphorus Naval Corvette (faceted tumblehome stealth hull, NO cones!)
bm = bmesh.new()
# Authentic inward-sloping stealth hull (wide at waterline knuckle, narrower at main deck, razor stealth prow!)
corv_frames = [
    (-39.0, 4.4, 6.2, 5.4, 0.2, 2.6, 6.2),    # Transom stern & helipad
    (-24.0, 5.8, 7.4, 6.6, 0.0, 2.8, 6.4),
    (  2.0, 6.0, 7.6, 6.8, 0.0, 2.8, 6.6),    # Midship stealth knuckle
    ( 18.0, 4.4, 5.8, 5.1, 0.0, 3.0, 7.0),
    ( 31.0, 1.8, 2.8, 2.3, 0.3, 3.4, 7.6),
    ( 42.5, 0.08, 0.14, 0.12, 0.8, 4.2, 8.6), # Razor-sharp stealth raked bow!
]
loft_hull(bm, corv_frames, mat_idx=13, deck_mat=9)
# Faceted stealth superstructure (tapered inward upward like TCG Heybeliada!)
super_frames = [
    (-19.0, 5.2, 5.0, 4.2, 6.2, 9.2, 12.2),   # Helicopter hangar aft
    (  6.0, 5.6, 5.3, 4.5, 6.4, 9.6, 12.8),   # Main deckhouse
    ( 15.5, 4.8, 4.5, 3.7, 6.6, 9.8, 12.6),   # Forward bridge block
    ( 20.5, 3.2, 2.9, 2.2, 6.8, 9.4, 11.4),   # Sloped bridge front
]
loft_hull(bm, super_frames, mat_idx=13, deck_mat=13)
# Dark wraparound stealth bridge windows
box(bm, (0, 17.6, 11.4), (7.6, 4.0, 1.4), 5)
# Tapered stealth main mast + radar array + radome + twin Harpoon launchers + 76mm bow stealth gun + aft helipad!
cyl(bm, (0, 4.5, 19.8), 2.4, 0.85, 14.5, 6, 13)
box(bm, (0, 4.5, 27.6), (6.4, 1.1, 1.4), 4)       # Rotating 3D SMART-S radar bar
cyl(bm, (0, -6.0, 16.2), 1.6, 0.9, 6.8, 6, 13)    # Aft stealth exhaust funnel
box(bm, (-2.6, -1.5, 13.4), (1.3, 5.4, 1.2), 9, rx=0.32)  # Port Harpoon missiles
box(bm, ( 2.6, -1.5, 13.4), (1.3, 5.4, 1.2), 9, rx=0.32)  # Stbd Harpoon missiles
cyl(bm, (0, 26.5, 8.2), 2.3, 1.65, 2.8, 6, 13)    # 76mm stealth gun cupola
cyl(bm, (0, 32.5, 8.7), 0.28, 0.20, 8.8, 8, 9, rx=math.pi / 2)  # 76mm naval gun barrel
box(bm, (0, -29.0, 6.45), (10.6, 15.0, 0.35), 9)  # Aft helipad deck
box(bm, (0, -29.0, 6.68), (5.5, 0.6, 0.08), 1)    # White 'H' helipad bar
box(bm, (-2.5, -29.0, 6.68), (0.6, 5.6, 0.08), 1)
box(bm, ( 2.5, -29.0, 6.68), (0.6, 5.6, 0.08), 1)
finish(bm, "NavalCorvette", bevel=0.06)

# --- 9. SINGLE-MATERIAL UV-MAPPED ARCHITECTURAL BUILDING ARCHETYPES (100% SOLID WALLS + ROOFS!) ---
# CRITICAL: Each instanced archetype uses ONLY ONE material (M_SINGLE) so glTF exports a SINGLE
# complete BufferGeometry primitive containing walls, balconies, parapets, and roofs together!
# 9a. IstanbulApartment (classic multi-story hillside apartment block with balcony ledges & rooftop penthouse)
bm = bmesh.new()
box(bm, (0, 0, 0.50), (1.0, 1.0, 1.0), 0)              # Solid main 3D building mass (z: 0 -> 1)
box(bm, (0, 0, 0.32), (1.05, 1.05, 0.04), 0)           # Lower floor balcony cornice
box(bm, (0, 0, 0.66), (1.05, 1.05, 0.04), 0)           # Upper floor balcony cornice
box(bm, (0, 0, 1.015), (1.06, 1.06, 0.04), 0)          # Roof parapet rim
box(bm, (0.12, -0.08, 1.075), (0.42, 0.38, 0.10), 0)   # Rooftop stairwell / terrace penthouse
box_project_uvs(bm, scale_xy=1.0, scale_z=1.0)
finish(bm, "IstanbulApartment", mats=[M_SINGLE], bevel=0.0, smooth=False)

# 9b. OttomanMansion (crisp vertical historic Istanbul yalı / stone mansion with overhanging cumba & pitched hip roof!)
bm = bmesh.new()
box(bm, (0, 0, 0.42), (0.94, 0.94, 0.84), 0)           # Clean vertical stone ground & lower floor
box(bm, (0, 0, 0.66), (1.04, 1.04, 0.36), 0)           # Clean vertical overhanging Ottoman cumba upper bay
box(bm, (0, 0, 0.855), (1.10, 1.10, 0.03), 0)          # Crisp wooden roof eaves overhang
# Rotate ONLY the hipped roof cone's own vertices (NEVER twist the wall boxes!)
roof_res = bmesh.ops.create_cone(
    bm,
    cap_ends=True,
    cap_tris=False,
    segments=4,
    radius1=0.78,
    radius2=0.14,
    depth=0.22,
    matrix=Matrix.Translation((0, 0, 0.98)) @ Matrix.Rotation(math.pi / 4, 4, "Z"),
)
for v in roof_res["verts"]:
    for f in v.link_faces:
        f.material_index = 0
box_project_uvs(bm, scale_xy=1.0, scale_z=1.0)
finish(bm, "OttomanMansion", mats=[M_SINGLE], bevel=0.0, smooth=False)

# 9c. GlassSkyscraper (stepped modern Levent / Maslak tower with setback crown & spire!)
bm = bmesh.new()
box(bm, (0, 0, 0.38), (1.0, 1.0, 0.76), 0)             # Broad lower glass podium
box(bm, (0, 0, 0.84), (0.76, 0.76, 0.26), 0)           # Setback executive upper shaft
box(bm, (0, 0, 0.99), (0.52, 0.52, 0.08), 0)           # Mechanical crown
box(bm, (0, 0, 1.09), (0.06, 0.06, 0.14), 0)           # Rooftop spire
box_project_uvs(bm, scale_xy=1.0, scale_z=1.0)
finish(bm, "GlassSkyscraper", mats=[M_SINGLE], bevel=0.0, smooth=False)

bpy.ops.export_scene.gltf(
    filepath=str(OUT),
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_normals=True,
    export_materials="EXPORT",
)
print(f"Exported Blender Landmarks & Ships GLB -> {OUT} ({OUT.stat().st_size / 1024:.1f} KB)")
