"""Sculpt photorealistic architectural Istanbul monuments, bridge towers, ferries,
and urban building archetypes in Blender 4.0.2 -> landmarks.glb.
Blender coords: +X right, +Y forward, +Z up => exports to Three.js (-Z forward, +Y up).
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
M_DOME = mat("LeadDome", (0.30, 0.35, 0.40, 1.0), metallic=0.42, roughness=0.42)
M_TILE = mat("Terracotta", (0.58, 0.22, 0.14, 1.0), metallic=0.04, roughness=0.76)
M_STEEL = mat("BridgeSteel", (0.78, 0.81, 0.85, 1.0), metallic=0.68, roughness=0.34)
M_GLASS = mat("ArchGlass", (0.14, 0.24, 0.32, 1.0), metallic=0.82, roughness=0.14)
M_GOLD = mat("FinialGold", (0.94, 0.72, 0.24, 1.0), metallic=0.90, roughness=0.22)
M_GLOW = mat("WarmWindow", (1.0, 0.78, 0.42, 1.0), metallic=0.0, roughness=0.15, emi=(1.0, 0.72, 0.32, 1.0), emi_s=2.8)
M_YELLOW = mat("FerryYellow", (0.88, 0.62, 0.12, 1.0), metallic=0.18, roughness=0.42)
M_HULL = mat("DarkHull", (0.16, 0.20, 0.24, 1.0), metallic=0.35, roughness=0.52)

MATS = [M_STONE, M_WHITE, M_DOME, M_TILE, M_STEEL, M_GLASS, M_GOLD, M_GLOW, M_YELLOW, M_HULL]


def box(bm, c, s, mi=0, rx=0.0, ry=0.0, rz=0.0):
    m = (
        Matrix.Translation(c)
        @ Matrix.Rotation(rz, 4, "Z")
        @ Matrix.Rotation(ry, 4, "Y")
        @ Matrix.Rotation(rx, 4, "X")
        @ Matrix.Diagonal((s[0], s[1], s[2], 1.0))
    )
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    for v in res["verts"]:
        for f in v.link_faces:
            f.material_index = mi


def cyl(bm, c, r0, r1, h, segs=18, mi=0):
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r0, radius2=r1, depth=h, matrix=Matrix.Translation(c))
    for v in res["verts"]:
        for f in v.link_faces:
            f.material_index = mi


def dome(bm, c, r, mi=2, segs=24, rings=10):
    """Hemispherical Ottoman/Byzantine dome with subtle vertical lead ribs."""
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


def finish(bm, name, bevel=0.0):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for m in MATS:
        me.materials.append(m)
    for p in me.polygons:
        p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if bevel > 0:
        mod = ob.modifiers.new("Bevel", "BEVEL")
        mod.width = bevel
        mod.segments = 2
    return ob


# --- 1. IMPERIAL MOSQUE (Ayasofya / Sultanahmet architectural jewel) ---
bm = bmesh.new()
# Tiered sandstone plinth & sanctuary walls + arched clerestory windows + flying buttresses
box(bm, (0, 0, 11), (62, 66, 22), 0)
box(bm, (0, 0, 24), (48, 52, 8), 0)
for s in (-1, 1):
    for o in (-16, 0, 16):
        box(bm, (s * 33, o, 12), (7, 5, 24), 0)
        box(bm, (o, s * 35, 12), (5, 7, 24), 0)
        # Warm glowing arched sanctuary windows
        box(bm, (s * 31.2, o, 13), (0.8, 4.2, 7.5), 7)
        box(bm, (o, s * 33.2, 13), (4.2, 0.8, 7.5), 7)
# Ribbed central drum + grand dome + 4 cascading semi-domes + golden alem finial
cyl(bm, (0, 0, 31), 21.5, 20.5, 9, 24, 0)
cyl(bm, (0, 0, 31), 21.7, 21.7, 3.2, 24, 7)  # Illuminated dome drum clerestory ring
dome(bm, (0, 0, 34.5), 21.0, 2, 28, 12)
cyl(bm, (0, 0, 58.5), 0.7, 0.12, 7.5, 8, 6)
for ox, oy in ((22, 0), (-22, 0), (0, 22), (0, -22)):
    dome(bm, (ox, oy, 24.5), 13.5, 2, 18, 8)
for ox, oy in ((26, 26), (-26, 26), (26, -26), (-26, -26)):
    dome(bm, (ox, oy, 22.0), 7.5, 2, 14, 6)
# 6 pencil minarets
for mx, my in ((-36, -34), (36, -34), (-36, 34), (36, 34), (-42, 0), (42, 0)):
    add_minaret(bm, mx, my, 66 if abs(mx) < 40 else 58, 1.0, 0)
finish(bm, "HagiaSophia", bevel=0.25)


# --- 2. ORTAKÖY BAROQUE MOSQUE ---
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
# Corbeled stone observation balcony + glowing arched gallery windows
cyl(bm, (0, 0, 56.5), 10.8, 13.6, 4.2, 24, 0)
cyl(bm, (0, 0, 60.5), 11.4, 11.2, 4.5, 24, 7)
# Tall iconic conical lead roof + bronze finial
cyl(bm, (0, 0, 74.5), 12.6, 0.35, 25.0, 24, 2)
cyl(bm, (0, 0, 90.0), 0.45, 0.06, 7.5, 8, 6)
finish(bm, "GalataTower", bevel=0.15)


# --- 4. KIZ KULESI (Maiden's Tower) ---
bm = bmesh.new()
cyl(bm, (0, 0, 2.5), 42, 37, 6.5, 16, 0)     # Rocky sea bastion
box(bm, (0, 0, 10), (26, 22, 11), 1)          # Ottoman courtyard building
cyl(bm, (0, 0, 19), 18.5, 2.0, 7.5, 4, 3)     # Hipped red terracotta roof
box(bm, (2, 0, 21), (11, 11, 22), 1)          # Iconic square stone watchtower
cyl(bm, (2, 0, 34), 4.6, 4.6, 5.2, 12, 7)     # Illuminated lighthouse gallery
cyl(bm, (2, 0, 41), 5.8, 0.25, 10.5, 12, 2)   # Lead spire cupola
cyl(bm, (2, 0, 48), 0.28, 0.05, 4.2, 8, 6)
finish(bm, "KizKulesi", bevel=0.14)


# --- 5. RUMELİ HİSARI (Medieval Fortress Towers) ---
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
    ang = math.atan2(by - ay, bx - ax)
    box(bm, ((ax + bx) * 0.5, (ay + by) * 0.5, 14), (L, 6.5, 24), 0, rz=ang)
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


# --- 7. 15 TEMMUZ BRIDGE PORTAL TOWER (175m iconic twin steel tower) ---
bm = bmesh.new()
for sy in (-18.0, 18.0):
    # Tapered box-steel tower leg + concrete sea pier base
    box(bm, (0, sy, 8), (16, 14, 24), 0)
    box(bm, (0, sy, 92), (10.5, 8.8, 168), 4)
    # Summit saddle cap
    box(bm, (0, sy, 178), (12.5, 10.5, 5.5), 4)
    box(bm, (0, sy, 182), (4.5, 4.5, 3.2), 7)
# 3 iconic portal cross-beams + diagonal bracing
for pz in (62, 118, 169):
    box(bm, (0, 0, pz), (8.2, 36.0, 6.4), 4)
finish(bm, "BridgeTower", bevel=0.22)


# --- 8. CLASSIC ŞEHİR HATLARI ISTANBUL FERRY ---
bm = bmesh.new()
box(bm, (0, 0, 2.2), (11.5, 42.0, 4.2), 9)
cyl(bm, (0, 21.5, 2.2), 5.7, 0.6, 4.2, 6, 9)  # Pointed bow
box(bm, (0, -1.5, 5.8), (10.6, 32.0, 3.4), 1)
box(bm, (0, -1.5, 6.0), (10.9, 27.5, 1.7), 7)  # Glowing passenger deck windows
box(bm, (0, -3.5, 9.2), (8.8, 22.0, 3.0), 1)
box(bm, (0, -3.5, 9.3), (9.1, 18.0, 1.4), 7)
cyl(bm, (0, -2.5, 13.8), 1.9, 1.6, 6.8, 12, 8)  # Classic yellow funnel
cyl(bm, (0, -2.5, 17.5), 1.65, 1.65, 1.4, 12, 9)  # Black top band
finish(bm, "IstanbulFerry", bevel=0.14)


# --- 9. ARCHITECTURAL ISTANBUL BUILDING ARCHETYPE (for dense realistic skyline!) ---
# Modern terraced Istanbul apartment block (flat concrete roof + parapet + rooftop penthouse/AC, NOT cartoon red cone!)
bm = bmesh.new()
box(bm, (0, 0, 0.5), (1.0, 1.0, 1.0), 1)
box(bm, (0, 0, 1.02), (1.04, 1.04, 0.05), 0)          # Roof parapet ledge
box(bm, (0.14, -0.10, 1.08), (0.36, 0.34, 0.10), 2)   # Rooftop stairwell / HVAC penthouse
finish(bm, "IstanbulBlock", bevel=0.015)

# Modern Levent / Maslak stepped glass skyscraper archetype
bm = bmesh.new()
box(bm, (0, 0, 0.42), (1.0, 1.0, 0.84), 5)
box(bm, (0, 0, 0.90), (0.76, 0.76, 0.20), 5)
box(bm, (0, 0, 1.02), (0.78, 0.78, 0.03), 7)  # Crown architectural lighting ring
finish(bm, "GlassTower", bevel=0.02)

bpy.ops.export_scene.gltf(
    filepath=str(OUT),
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_normals=True,
    export_materials="EXPORT",
)
print(f"Exported Blender Istanbul Landmarks GLB -> {OUT} ({OUT.stat().st_size / 1024:.1f} KB)")
