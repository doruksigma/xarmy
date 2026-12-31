"""Sculpt all 5 military combat units in Blender 4.0.2 -> units.glb:
1. Infantry (sculpted soldier with helmet, armored vest, rifle, backpack)
2. Motorized (6x6 Kirpi/Cobra armored APC with tires, windshield, roof gun turret, headlights)
3. TankHull + TankTurret (Altay/Leopard 2A7 main battle tank with tracks, 14 roadwheels, sloped ERA armor, 120mm cannon)
4. Jet (KAAN/F-16 swept-wing fighter jet with canopy, twin canted tails, wingtip missiles, glowing afterburner)
5. AATankHull + AATankTurret (Korkut/Gepard tracked SPAAG with twin 35mm autocannons + spinning radar dish)
Blender coords: +X right, +Y forward, +Z up => exports to Three.js (-Z forward, +Y up).
"""
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector, Matrix

OUT = Path(__file__).resolve().parents[3] / "public" / "bogaz-ejderhasi" / "models" / "units.glb"
OUT.parent.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)


def mat(name, rgba, metallic=0.25, roughness=0.45, emi=None, emi_s=0.0):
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


# TeamArmor & TeamGlow get dynamically tinted Cobalt Blue / Crimson Red per faction in Three.js!
M_ARMOR = mat("TeamArmor", (0.72, 0.76, 0.80, 1.0), metallic=0.36, roughness=0.42)
M_TRIM = mat("TeamGlow", (1.0, 1.0, 1.0, 1.0), metallic=0.1, roughness=0.2, emi=(1.0, 1.0, 1.0, 1.0), emi_s=2.4)
M_DARK = mat("GunMetal", (0.14, 0.15, 0.17, 1.0), metallic=0.72, roughness=0.38)
M_RUBBER = mat("TrackRubber", (0.06, 0.06, 0.065, 1.0), metallic=0.05, roughness=0.85)
M_GLASS = mat("CanopyGlass", (0.08, 0.18, 0.28, 1.0), metallic=0.85, roughness=0.08)
M_LIGHT = mat("Headlight", (1.0, 0.92, 0.72, 1.0), metallic=0.0, roughness=0.1, emi=(1.0, 0.88, 0.62, 1.0), emi_s=5.0)
M_BURN = mat("Afterburner", (1.0, 0.52, 0.14, 1.0), metallic=0.0, roughness=0.1, emi=(1.0, 0.45, 0.10, 1.0), emi_s=8.0)

ALL_MATS = [M_ARMOR, M_TRIM, M_DARK, M_RUBBER, M_GLASS, M_LIGHT, M_BURN]


def add_box(bm, center, size, mat_idx=0, rot_x=0.0, rot_y=0.0, rot_z=0.0):
    m = (
        Matrix.Translation(center)
        @ Matrix.Rotation(rot_z, 4, "Z")
        @ Matrix.Rotation(rot_y, 4, "Y")
        @ Matrix.Rotation(rot_x, 4, "X")
        @ Matrix.Diagonal((size[0], size[1], size[2], 1.0))
    )
    res = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    for v in res["verts"]:
        for f in v.link_faces:
            f.material_index = mat_idx


def add_cyl(bm, center, r0, r1, depth, segs=12, mat_idx=2, axis="Z"):
    rot = Matrix.Identity(4)
    if axis == "X":
        rot = Matrix.Rotation(math.pi / 2, 4, "Y")
    elif axis == "Y":
        rot = Matrix.Rotation(math.pi / 2, 4, "X")
    m = Matrix.Translation(center) @ rot
    res = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r0, radius2=r1, depth=depth, matrix=m)
    for v in res["verts"]:
        for f in v.link_faces:
            f.material_index = mat_idx


def add_sphere(bm, center, scale, mat_idx=0, sub=2):
    m = Matrix.Translation(center) @ Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    res = bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0, matrix=m)
    for v in res["verts"]:
        for f in v.link_faces:
            f.material_index = mat_idx


def finish(bm, name, bevel=0.0):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for m in ALL_MATS:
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


# --- 1. INFANTRY SOLDIER (~3.2m tactical scale for clear aerial readability!) ---
bm = bmesh.new()
# Boots & armored legs
for s in (-0.34, 0.34):
    add_cyl(bm, (s, 0.0, 0.72), 0.22, 0.26, 1.44, 8, mat_idx=3)
    add_box(bm, (s, 0.14, 0.16), (0.28, 0.56, 0.32), mat_idx=3)
# Armored tactical torso + chest rig + glowing shoulder faction badge + backpack
add_box(bm, (0, 0, 1.98), (1.02, 0.62, 1.24), mat_idx=0)
add_box(bm, (0, -0.44, 2.02), (0.76, 0.36, 0.96), mat_idx=2)
add_box(bm, (0, 0.02, 2.52), (1.14, 0.42, 0.18), mat_idx=1)  # Bright team shoulder strip
# Combat helmet & visor
add_sphere(bm, (0, 0.04, 2.94), (0.44, 0.48, 0.44), mat_idx=0)
add_box(bm, (0, 0.36, 2.90), (0.58, 0.24, 0.22), mat_idx=4)
# Aimed arms + assault rifle pointing +Y
add_cyl(bm, (0.54, 0.52, 2.05), 0.16, 0.18, 1.05, 8, mat_idx=0, axis="Y")
add_cyl(bm, (-0.32, 0.62, 2.02), 0.16, 0.18, 1.05, 8, mat_idx=0, axis="Y")
add_box(bm, (0.18, 0.98, 2.08), (0.14, 1.55, 0.22), mat_idx=2)
add_cyl(bm, (0.18, 1.95, 2.12), 0.045, 0.045, 0.95, 6, mat_idx=2, axis="Y")
finish(bm, "Infantry", bevel=0.03)


# --- 2. MOTORIZED INFANTRY (6x6 Armored Kirpi/Cobra APC) ---
bm = bmesh.new()
# Sloped armored V-hull & troop cabin
add_box(bm, (0, 0, 1.95), (3.6, 8.6, 2.0), mat_idx=0)
add_box(bm, (0, 3.85, 1.72), (3.4, 2.4, 1.45), mat_idx=0, rot_x=0.22)  # Sloped armored hood
add_box(bm, (0, -0.45, 3.15), (3.3, 6.2, 1.35), mat_idx=0)              # Crew compartment
add_box(bm, (0, 2.68, 3.05), (2.75, 0.45, 0.95), mat_idx=4, rot_x=-0.34)  # Armored windshield
add_box(bm, (0, -0.45, 3.90), (3.1, 5.4, 0.18), mat_idx=1)              # Top faction stripe
# 6 chunky treaded off-road armored wheels with metal hubs
for s in (-1.92, 1.92):
    for wy in (-2.75, 0.15, 2.95):
        add_cyl(bm, (s, wy, 1.05), 1.05, 1.05, 0.68, 14, mat_idx=3, axis="X")
        add_cyl(bm, (s * 1.03, wy, 1.05), 0.52, 0.52, 0.74, 10, mat_idx=2, axis="X")
# Roof remote machine-gun turret + barrel + headlights
add_cyl(bm, (0, 0.75, 4.35), 0.85, 0.72, 0.72, 12, mat_idx=2)
add_cyl(bm, (0, 2.25, 4.42), 0.10, 0.08, 2.45, 8, mat_idx=2, axis="Y")
for s in (-1.25, 1.25):
    add_box(bm, (s, 4.92, 1.95), (0.48, 0.22, 0.34), mat_idx=5)
finish(bm, "Motorized", bevel=0.08)


# --- 3. MAIN BATTLE TANK (Altay / Leopard 2A7) -> TankHull + TankTurret ---
bm = bmesh.new()
# Main composite armored hull + sloped glacis + side ERA skirts + rear engine deck
add_box(bm, (0, 0, 1.75), (4.6, 9.6, 1.75), mat_idx=0)
add_box(bm, (0, 4.85, 1.60), (4.35, 1.95, 1.35), mat_idx=0, rot_x=0.45)
add_box(bm, (0, -3.55, 2.68), (3.85, 2.25, 0.35), mat_idx=2)  # Engine grilles
for s in (-2.42, 2.42):
    add_box(bm, (s, 0.0, 1.45), (0.42, 9.8, 1.42), mat_idx=0)  # Side armor skirts
    add_box(bm, (s, 0.0, 0.72), (0.85, 9.4, 1.28), mat_idx=3)  # Heavy tank tracks
    for k in range(6):
        add_cyl(bm, (s * 1.01, -3.65 + k * 1.46, 0.72), 0.62, 0.62, 0.92, 10, mat_idx=2, axis="X")
for s in (-1.65, 1.65):
    add_box(bm, (s, 5.15, 2.15), (0.45, 0.25, 0.32), mat_idx=5)
add_box(bm, (0, -0.8, 2.68), (4.2, 1.2, 0.14), mat_idx=1)  # Hull team stripe
finish(bm, "TankHull", bevel=0.10)

# Rotating angular Leopard/Altay wedge turret + ERA blocks + commander MG + whip antenna + long 120mm cannon
bm = bmesh.new()
add_box(bm, (0, -0.35, 0.78), (3.75, 5.1, 1.42), mat_idx=0)
add_box(bm, (0, 2.35, 0.72), (3.25, 1.85, 1.22), mat_idx=0, rot_x=0.35)  # Wedge composite front armor
# Reactive ERA armor bricks along turret cheeks
for s in (-1.95, 1.95):
    for ry in (-1.2, 0.0, 1.2):
        add_box(bm, (s, ry, 0.78), (0.28, 0.95, 0.88), mat_idx=2)
add_box(bm, (0, -1.35, 1.54), (3.05, 2.75, 0.22), mat_idx=1)             # Glowing team IFF roof stripe
add_cyl(bm, (-0.85, -0.45, 1.72), 0.62, 0.56, 0.48, 10, mat_idx=2)       # Commander cupola
add_cyl(bm, (0.85, 0.55, 1.78), 0.10, 0.08, 1.85, 8, mat_idx=2, axis="Y")  # Pintle roof machine gun
add_cyl(bm, (-1.45, -2.25, 3.05), 0.05, 0.02, 3.2, 6, mat_idx=2)         # Radio antenna whip
# 120mm smoothbore gun barrel + thermal sleeve + bore evacuator
add_cyl(bm, (0, 5.15, 0.82), 0.26, 0.20, 6.6, 10, mat_idx=2, axis="Y")
add_cyl(bm, (0, 4.65, 0.82), 0.38, 0.38, 1.25, 10, mat_idx=2, axis="Y")
add_cyl(bm, (0, 8.45, 0.82), 0.26, 0.26, 0.50, 10, mat_idx=2, axis="Y")
finish(bm, "TankTurret", bevel=0.08)


# --- 4. FIGHTER JET (KAAN / F-16 Modern Stealth-Swept Multirole Jet) ---
bm = bmesh.new()
# Sculpted streamlined fuselage & tapered radar nosecone
add_cyl(bm, (0, 0.2, 0), 1.05, 1.15, 10.2, 12, mat_idx=0, axis="Y")
add_cyl(bm, (0, 7.6, -0.05), 1.05, 0.08, 4.8, 12, mat_idx=2, axis="Y")
# Glossy tinted bubble cockpit canopy
add_sphere(bm, (0, 3.65, 0.85), (0.76, 2.35, 0.66), mat_idx=4, sub=2)
# Swept delta main wings + bright team wingtip stripes + air-to-air missiles
for s in (-1, 1):
    add_box(bm, (s * 4.4, -0.65, -0.06), (7.6, 3.25, 0.24), mat_idx=0, rot_z=-s * 0.38)
    add_box(bm, (s * 5.2, -1.05, 0.08), (4.8, 0.72, 0.08), mat_idx=1, rot_z=-s * 0.38)
    # Wingtip missile
    add_cyl(bm, (s * 7.85, -1.65, -0.06), 0.14, 0.10, 3.4, 8, mat_idx=2, axis="Y")
    # Horizontal tailplane
    add_box(bm, (s * 2.25, -4.55, 0.0), (3.4, 1.75, 0.18), mat_idx=0, rot_z=-s * 0.32)
    # Twin canted stealth vertical tailfins
    add_box(bm, (s * 1.15, -4.25, 1.55), (0.22, 2.45, 2.55), mat_idx=0, rot_y=s * 0.28)
    # Side engine intake scoops
    add_box(bm, (s * 1.25, 1.35, -0.22), (0.88, 3.85, 0.85), mat_idx=2)
# Twin glowing jet afterburners!
for s in (-0.52, 0.52):
    add_cyl(bm, (s, -5.25, 0.0), 0.44, 0.52, 1.15, 10, mat_idx=2, axis="Y")
    add_cyl(bm, (s, -6.15, 0.0), 0.34, 0.08, 1.85, 10, mat_idx=6, axis="Y")
finish(bm, "Jet", bevel=0.05)


# --- 5. ANTI-AIR TANK / SPAAG (Korkut / Gepard) -> AATankHull + AATankTurret ---
bm = bmesh.new()
add_box(bm, (0, 0, 1.68), (4.2, 8.6, 1.65), mat_idx=0)
add_box(bm, (0, 4.35, 1.52), (4.0, 1.75, 1.25), mat_idx=0, rot_x=0.38)
for s in (-2.22, 2.22):
    add_box(bm, (s, 0, 0.72), (0.78, 8.5, 1.26), mat_idx=3)
    for k in range(6):
        add_cyl(bm, (s * 1.02, -3.25 + k * 1.3, 0.72), 0.58, 0.58, 0.85, 10, mat_idx=2, axis="X")
add_box(bm, (0, -0.6, 2.55), (3.8, 1.1, 0.14), mat_idx=1)
for s in (-1.45, 1.45):
    add_box(bm, (s, 4.75, 1.98), (0.42, 0.22, 0.28), mat_idx=5)
finish(bm, "AATankHull", bevel=0.08)

# Twin 35mm rapid-fire AA autocannon turret + elevated air-search radar dish!
bm = bmesh.new()
add_box(bm, (0, -0.15, 0.88), (3.15, 3.65, 1.55), mat_idx=0)
add_box(bm, (0, -0.15, 1.72), (2.55, 2.45, 0.18), mat_idx=1)
# Twin elevated AA autocannons angled upward at sky threats!
for s in (-1.75, 1.75):
    add_box(bm, (s, 0.15, 0.98), (0.65, 1.65, 0.92), mat_idx=2)
    add_cyl(bm, (s, 2.55, 1.85), 0.15, 0.11, 4.4, 8, mat_idx=2, axis="Y")
# Elevated air-search radar mast + parabolic reflector dish
add_cyl(bm, (0, -1.25, 2.35), 0.24, 0.20, 1.35, 8, mat_idx=2)
add_box(bm, (0, -1.25, 3.25), (2.65, 0.35, 1.05), mat_idx=2, rot_x=-0.18)
add_box(bm, (0, -1.05, 3.25), (2.25, 0.12, 0.22), mat_idx=1)
finish(bm, "AATankTurret", bevel=0.06)

bpy.ops.export_scene.gltf(
    filepath=str(OUT),
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_normals=True,
    export_materials="EXPORT",
)
print(f"Exported Blender Military Units GLB -> {OUT} ({OUT.stat().st_size / 1024:.1f} KB)")
