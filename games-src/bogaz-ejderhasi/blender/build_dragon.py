"""Sculpt a high-poly photorealistic articulated Dragon in Blender 4.0.2 -> dragon.glb.
Blender coordinates: +X right, +Y forward, +Z up => exports with export_yup=True to Three.js (+X right, +Y up, -Z forward).
Each anatomical segment is exported as a named mesh centered at its joint pivot so Three.js animates
organic wingbeats, curved neck tracking, snapping jaws, and sinuous whipping tail at 60 FPS.
"""
import math
from pathlib import Path
import bpy
import bmesh
from mathutils import Vector, Matrix

OUT = Path(__file__).resolve().parents[3] / "public" / "bogaz-ejderhasi" / "models" / "dragon.glb"
OUT.parent.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)


def make_mat(name, base_rgba, metallic=0.15, roughness=0.42, emission=None, emission_strength=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = base_rgba
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Roughness"].default_value = roughness
    if emission is not None:
        bsdf.inputs["Emission Color"].default_value = emission
        bsdf.inputs["Emission Strength"].default_value = emission_strength
    return m


MAT_SCALE = make_mat("DragonScale", (0.022, 0.018, 0.022, 1.0), metallic=0.38, roughness=0.36)
MAT_BRONZE = make_mat("DragonBelly", (0.24, 0.11, 0.04, 1.0), metallic=0.55, roughness=0.38)
MAT_HORN = make_mat("DragonHorn", (0.045, 0.040, 0.038, 1.0), metallic=0.22, roughness=0.34)
MAT_FANG = make_mat("DragonFang", (0.88, 0.82, 0.70, 1.0), metallic=0.05, roughness=0.22)
MAT_EYE = make_mat(
    "DragonEye",
    (1.0, 0.68, 0.10, 1.0),
    metallic=0.0,
    roughness=0.08,
    emission=(1.0, 0.55, 0.05, 1.0),
    emission_strength=6.5,
)
MAT_MAW = make_mat(
    "DragonMaw",
    (0.85, 0.18, 0.03, 1.0),
    metallic=0.0,
    roughness=0.35,
    emission=(1.0, 0.34, 0.04, 1.0),
    emission_strength=4.5,
)


def finish_mesh(bm, name, mats, subsurf=1, smooth=True):
    me = bpy.data.meshes.new(name)
    bm.normal_update()
    bm.to_mesh(me)
    bm.free()
    for m in mats:
        me.materials.append(m)
    if smooth:
        for p in me.polygons:
            p.use_smooth = True
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if subsurf > 0:
        mod = ob.modifiers.new("Subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
    return ob


def loft_tube(bm, rings, mat_idx=0, cap_start=True, cap_end=True, dorsal_ridge=0.0):
    """Loft organic smooth cross-section rings: each ring is (center_vec, rx, rz, pitch_rad)."""
    segs = 14
    vert_rings = []
    for c, rx, rz, tilt in rings:
        ring = []
        ct, st = math.cos(tilt), math.sin(tilt)
        for i in range(segs):
            a = (i / segs) * math.tau
            px = math.sin(a) * rx
            pz = math.cos(a) * rz
            # Subtle muscular dorsal spine ridge & flattened armored belly
            if pz > 0:
                pz += dorsal_ridge * (pz / max(rz, 1e-4)) ** 3
            else:
                pz *= 0.86
            ly = -pz * st
            lz = pz * ct
            ring.append(bm.verts.new(Vector((c.x + px, c.y + ly, c.z + lz))))
        vert_rings.append(ring)

    for r in range(len(vert_rings) - 1):
        r0, r1 = vert_rings[r], vert_rings[r + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
            f.material_index = mat_idx

    if cap_start:
        c0 = bm.verts.new(rings[0][0])
        for i in range(segs):
            ni = (i + 1) % segs
            f = bm.faces.new((vert_rings[0][ni], vert_rings[0][i], c0))
            f.material_index = mat_idx
    if cap_end:
        c1 = bm.verts.new(rings[-1][0])
        for i in range(segs):
            ni = (i + 1) % segs
            f = bm.faces.new((vert_rings[-1][i], vert_rings[-1][ni], c1))
            f.material_index = mat_idx


def add_curved_spike(bm, pts, radii, mat_idx=2, segs=7):
    """Add an organically curving horn, talon, or dorsal spine along a 3D point list."""
    rings = []
    for k, p in enumerate(pts):
        if k == 0:
            tan = (pts[1] - pts[0]).normalized()
        elif k == len(pts) - 1:
            tan = (pts[-1] - pts[-2]).normalized()
        else:
            tan = (pts[k + 1] - pts[k - 1]).normalized()
        ref = Vector((0, 0, 1)) if abs(tan.z) < 0.9 else Vector((1, 0, 0))
        u = tan.cross(ref).normalized()
        v = tan.cross(u).normalized()
        rad = radii[k]
        if rad < 1e-4:
            rings.append([bm.verts.new(p)])
        else:
            rings.append([bm.verts.new(p + (u * math.cos(a) + v * math.sin(a)) * rad) for a in [i * math.tau / segs for i in range(segs)]])

    for k in range(len(rings) - 1):
        r0, r1 = rings[k], rings[k + 1]
        if len(r1) == 1:
            tip = r1[0]
            for i in range(segs):
                ni = (i + 1) % segs
                f = bm.faces.new((r0[i], r0[ni], tip))
                f.material_index = mat_idx
        elif len(r0) == 1:
            tip = r0[0]
            for i in range(segs):
                ni = (i + 1) % segs
                f = bm.faces.new((r1[ni], r1[i], tip))
                f.material_index = mat_idx
        else:
            for i in range(segs):
                ni = (i + 1) % segs
                f = bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))
                f.material_index = mat_idx


# --- 1. MUSCULAR SCULPTED TORSO (y from -3.1 rear to +2.8 front chest) ---
bm = bmesh.new()
torso_rings = [
    (Vector((0, -3.1, -0.05)), 0.78, 0.72, 0.0),
    (Vector((0, -2.0, -0.08)), 1.05, 0.96, 0.02),
    (Vector((0, -0.8, -0.02)), 1.24, 1.18, 0.05),
    (Vector((0,  0.5,  0.10)), 1.62, 1.48, 0.06),   # Broad powerful chest & shoulder muscles
    (Vector((0,  1.7,  0.22)), 1.46, 1.32, -0.05),
    (Vector((0,  2.75, 0.36)), 1.02, 0.94, -0.10),  # Neck collar
]
loft_tube(bm, torso_rings, mat_idx=0, dorsal_ridge=0.22)

# Armored golden-bronze rib plates along underside
for k in range(7):
    py = -2.2 + k * 0.76
    w = 0.72 + 0.45 * math.sin((k / 6) * math.pi)
    pz = -0.88 - 0.42 * math.sin((k / 6) * math.pi)
    m = Matrix.Translation((0, py, pz)) @ Matrix.Diagonal((w, 0.38, 0.14, 1.0))
    res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=m)
    for v in res["verts"]:
        for f in v.link_faces:
            f.material_index = 1

# Curved sweeping obsidian dorsal ridge spines along torso
for k in range(8):
    py = -2.6 + k * 0.72
    pz = 0.85 + 0.56 * math.sin((k / 7) * math.pi)
    h = 0.95 + 0.38 * math.sin((k / 7) * math.pi)
    add_curved_spike(
        bm,
        [Vector((0, py, pz - 0.15)), Vector((0, py - 0.35, pz + h * 0.55)), Vector((0, py - 0.95, pz + h))],
        [0.18, 0.10, 0.0],
        mat_idx=2,
    )

# Muscular shoulder wing-socket bosses
for s in (-1, 1):
    m = Matrix.Translation((s * 1.25, 0.85, 0.55)) @ Matrix.Diagonal((0.78, 1.15, 0.76, 1.0))
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=m)

finish_mesh(bm, "Torso", [MAT_SCALE, MAT_BRONZE, MAT_HORN], subsurf=1)


# --- 2. ARTICULATED NECK SEGMENTS (Neck_0 .. Neck_4) ---
for i in range(5):
    bm = bmesh.new()
    f = i / 4.0
    r0 = 0.92 - f * 0.24
    r1 = 0.84 - f * 0.24
    loft_tube(
        bm,
        [
            (Vector((0, -0.15, 0)), r0 * 0.95, r0 * 0.98, 0.0),
            (Vector((0,  0.48, 0.05)), (r0 + r1) * 0.5, (r0 + r1) * 0.52, 0.0),
            (Vector((0,  1.12, 0.08)), r1 * 0.94, r1 * 0.96, 0.0),
        ],
        mat_idx=0,
        dorsal_ridge=0.14,
    )
    # Throat bronze scute
    m = Matrix.Translation((0, 0.5, -r0 * 0.82)) @ Matrix.Diagonal((r0 * 0.65, 0.48, 0.14, 1.0))
    res = bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0, matrix=m)
    for v in res["verts"]:
        for fce in v.link_faces:
            fce.material_index = 1
    # Dorsal neck spine
    add_curved_spike(
        bm,
        [Vector((0, 0.45, r0 * 0.88)), Vector((0, 0.18, r0 + 0.42)), Vector((0, -0.25, r0 + 0.78 - f * 0.18))],
        [0.13, 0.07, 0.0],
        mat_idx=2,
    )
    finish_mesh(bm, f"Neck_{i}", [MAT_SCALE, MAT_BRONZE, MAT_HORN], subsurf=1)


# --- 3. SCULPTED DRAGON HEAD + HORNS + FANGS + GLOWING EYES ---
bm = bmesh.new()
head_rings = [
    (Vector((0, -0.25,  0.08)), 0.74, 0.66, 0.0),   # Occiput / crown
    (Vector((0,  0.55,  0.16)), 0.78, 0.64, 0.04),  # Brow & eye sockets
    (Vector((0,  1.45,  0.12)), 0.56, 0.44, 0.06),  # Snout bridge
    (Vector((0,  2.35,  0.08)), 0.42, 0.34, 0.04),  # Flared nostrils
    (Vector((0,  2.78,  0.04)), 0.24, 0.20, 0.0),   # Snout tip
]
loft_tube(bm, head_rings, mat_idx=0, dorsal_ridge=0.12)

# Heavy armored brow crests + glowing amber eyes + cheek horns + dramatic curved main obsidian horns
for s in (-1, 1):
    # Sweeping dragon crown main horn
    add_curved_spike(
        bm,
        [
            Vector((s * 0.40, 0.22, 0.52)),
            Vector((s * 0.78, -0.68, 0.96)),
            Vector((s * 1.15, -1.72, 1.32)),
            Vector((s * 1.04, -2.65, 1.56)),
        ],
        [0.24, 0.17, 0.09, 0.0],
        mat_idx=2,
        segs=9,
    )
    # Secondary lower cheek horns
    add_curved_spike(
        bm,
        [Vector((s * 0.66, 0.25, -0.05)), Vector((s * 0.98, -0.52, -0.08)), Vector((s * 1.06, -1.25, 0.05))],
        [0.14, 0.08, 0.0],
        mat_idx=2,
    )
    # Armored supraorbital brow ridge
    add_curved_spike(
        bm,
        [Vector((s * 0.42, 1.18, 0.38)), Vector((s * 0.58, 0.68, 0.52)), Vector((s * 0.55, 0.20, 0.55))],
        [0.10, 0.15, 0.08],
        mat_idx=0,
    )
    # Blazing golden molten eye
    res = bmesh.ops.create_icosphere(
        bm, subdivisions=2, radius=0.16, matrix=Matrix.Translation((s * 0.58, 0.78, 0.26))
    )
    for v in res["verts"]:
        for fce in v.link_faces:
            fce.material_index = 4
    # Sharp ivory upper fangs
    for fy, fl in [(2.18, 0.34), (1.72, 0.24), (1.28, 0.20)]:
        add_curved_spike(
            bm,
            [Vector((s * 0.30, fy, -0.10)), Vector((s * 0.28, fy + 0.03, -0.10 - fl))],
            [0.065, 0.0],
            mat_idx=3,
            segs=6,
        )

# Nose bridge horn
add_curved_spike(
    bm,
    [Vector((0, 2.28, 0.32)), Vector((0, 2.15, 0.58)), Vector((0, 1.92, 0.74))],
    [0.11, 0.06, 0.0],
    mat_idx=2,
)
# Glowing molten throat core inside mouth
res = bmesh.ops.create_icosphere(
    bm, subdivisions=2, radius=0.40, matrix=Matrix.Translation((0, 0.85, -0.18)) @ Matrix.Diagonal((0.9, 1.35, 0.65, 1.0))
)
for v in res["verts"]:
    for fce in v.link_faces:
        fce.material_index = 5

finish_mesh(bm, "Head", [MAT_SCALE, MAT_BRONZE, MAT_HORN, MAT_FANG, MAT_EYE, MAT_MAW], subsurf=1)


# --- 4. HINGED LOWER JAW WITH FANGS ---
bm = bmesh.new()
jaw_rings = [
    (Vector((0, 0.0,  -0.06)), 0.52, 0.24, 0.0),
    (Vector((0, 0.95, -0.10)), 0.44, 0.20, 0.0),
    (Vector((0, 1.85, -0.06)), 0.30, 0.16, 0.0),
    (Vector((0, 2.25,  0.00)), 0.16, 0.12, 0.0),
]
loft_tube(bm, jaw_rings, mat_idx=0)
# Chin armored spikes & lower fangs
add_curved_spike(bm, [Vector((0, 1.75, -0.22)), Vector((0, 1.45, -0.52))], [0.10, 0.0], mat_idx=2)
for s in (-1, 1):
    for fy, fl in [(1.78, 0.26), (1.35, 0.18)]:
        add_curved_spike(
            bm,
            [Vector((s * 0.24, fy, 0.02)), Vector((s * 0.22, fy + 0.02, 0.02 + fl))],
            [0.055, 0.0],
            mat_idx=3,
            segs=6,
        )
finish_mesh(bm, "Jaw", [MAT_SCALE, MAT_BRONZE, MAT_HORN, MAT_FANG], subsurf=1)


# --- 5. FOLDED MUSCULAR HIND LEGS WITH TALONS (Leg_L, Leg_R) ---
for side, suffix in ((-1, "L"), (1, "R")):
    bm = bmesh.new()
    loft_tube(
        bm,
        [
            (Vector((0, 0.0, 0.0)), 0.52, 0.58, 0.0),
            (Vector((side * 0.15, -1.05, -0.55)), 0.38, 0.42, 0.3),
            (Vector((side * 0.10, -2.05, -1.05)), 0.24, 0.26, 0.2),
            (Vector((side * 0.06, -3.15, -1.15)), 0.18, 0.20, 0.0),
        ],
        mat_idx=0,
    )
    for c in (-1, 0, 1):
        add_curved_spike(
            bm,
            [
                Vector((side * 0.06 + c * 0.16, -3.10, -1.18)),
                Vector((side * 0.06 + c * 0.22, -3.65, -1.32)),
                Vector((side * 0.06 + c * 0.24, -3.98, -1.62)),
            ],
            [0.09, 0.05, 0.0],
            mat_idx=2,
        )
    finish_mesh(bm, f"Leg_{suffix}", [MAT_SCALE, MAT_BRONZE, MAT_HORN], subsurf=1)


# --- 6. ARTICULATED 10-SEGMENT WHIPPING TAIL (Tail_0 .. Tail_9) ---
for i in range(10):
    bm = bmesh.new()
    f = i / 9.0
    r0 = 0.88 * (1.0 - f * 0.82)
    r1 = 0.80 * (1.0 - f * 0.86)
    loft_tube(
        bm,
        [
            (Vector((0,  0.12, 0)), r0, r0 * 0.94, 0.0),
            (Vector((0, -0.58, 0)), (r0 + r1) * 0.5, (r0 + r1) * 0.47, 0.0),
            (Vector((0, -1.26, 0)), r1, r1 * 0.94, 0.0),
        ],
        mat_idx=0,
        dorsal_ridge=0.14 * (1.0 - f * 0.6),
    )
    # Curved dorsal fin spike per tail segment
    add_curved_spike(
        bm,
        [
            Vector((0, -0.52, r0 * 0.85)),
            Vector((0, -0.82, r0 * 0.9 + 0.58 * (1.0 - f * 0.55))),
        ],
        [0.12 * (1.0 - f * 0.5), 0.0],
        mat_idx=2,
    )
    # Sculpted bat-barbed tail spade fin on final segment!
    if i == 9:
        for s in (-1, 1):
            add_curved_spike(
                bm,
                [
                    Vector((0, -1.0, 0.0)),
                    Vector((s * 1.15, -1.95, 0.04)),
                    Vector((s * 0.55, -3.15, 0.02)),
                    Vector((0, -3.65, 0.0)),
                ],
                [0.12, 0.14, 0.07, 0.0],
                mat_idx=2,
            )
    finish_mesh(bm, f"Tail_{i}", [MAT_SCALE, MAT_BRONZE, MAT_HORN], subsurf=1)


# --- 7. SCULPTED ANATOMICAL WING BONES (Humerus, Forearm, Wrist Claw & 4 Curved Finger Spars) ---
# Built along +X (right) and -X (left) starting at each joint's origin so Three.js drives full flapping + folding!
for side, suffix in ((-1, "L"), (1, "R")):
    # 7a. Humerus (shoulder -> elbow, length 4.2m along side*X)
    bm = bmesh.new()
    add_curved_spike(
        bm,
        [
            Vector((0, 0, 0)),
            Vector((side * 1.4, 0.28, 0.18)),
            Vector((side * 2.9, 0.12, 0.12)),
            Vector((side * 4.25, 0.0, 0.0)),
        ],
        [0.52, 0.40, 0.32, 0.30],
        mat_idx=0,
        segs=10,
    )
    # Muscular shoulder crest armor
    add_curved_spike(
        bm,
        [Vector((side * 0.6, 0.42, 0.24)), Vector((side * 1.6, 0.52, 0.42)), Vector((side * 2.8, 0.25, 0.22))],
        [0.16, 0.12, 0.04],
        mat_idx=2,
    )
    finish_mesh(bm, f"WingArm_{suffix}", [MAT_SCALE, MAT_BRONZE, MAT_HORN], subsurf=1)

    # 7b. Forearm (elbow -> wrist, length 5.5m along side*X)
    bm = bmesh.new()
    add_curved_spike(
        bm,
        [
            Vector((0, 0, 0)),
            Vector((side * 1.8, 0.32, 0.12)),
            Vector((side * 3.8, 0.22, 0.08)),
            Vector((side * 5.55, 0.0, 0.0)),
        ],
        [0.32, 0.26, 0.23, 0.26],
        mat_idx=0,
        segs=10,
    )
    # Elbow backward spur
    add_curved_spike(bm, [Vector((0, -0.1, 0)), Vector((-side * 0.2, -0.85, -0.12))], [0.14, 0.0], mat_idx=2)
    finish_mesh(bm, f"WingFore_{suffix}", [MAT_SCALE, MAT_BRONZE, MAT_HORN], subsurf=1)

    # 7c. Wrist joint + wicked forward hooked thumb claw
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=0.32)
    add_curved_spike(
        bm,
        [Vector((0, 0.18, 0.08)), Vector((side * 0.22, 0.95, 0.22)), Vector((side * 0.52, 1.55, 0.05))],
        [0.16, 0.10, 0.0],
        mat_idx=2,
        segs=8,
    )
    finish_mesh(bm, f"WingWrist_{suffix}", [MAT_SCALE, MAT_BRONZE, MAT_HORN], subsurf=1)

    # 7d. 4 Organically Curved Tapered Wing Finger Spars (built along side*X, rotated in Three.js)
    for fi, (flen, r0) in enumerate([(9.4, 0.19), (8.6, 0.15), (7.3, 0.13), (5.4, 0.11)]):
        bm = bmesh.new()
        add_curved_spike(
            bm,
            [
                Vector((0, 0, 0)),
                Vector((side * flen * 0.35, 0.24 * (1 if fi == 0 else -0.4), 0.16)),
                Vector((side * flen * 0.72, -0.15 * (fi + 0.5), 0.06)),
                Vector((side * flen, -0.45 * (fi + 0.6), -0.14)),
            ],
            [r0, r0 * 0.74, r0 * 0.42, 0.025],
            mat_idx=2,
            segs=7,
        )
        finish_mesh(bm, f"WingFinger_{suffix}_{fi}", [MAT_SCALE, MAT_BRONZE, MAT_HORN], subsurf=1)

# Export single clean GLB with all Blender modifiers applied!
bpy.ops.export_scene.gltf(
    filepath=str(OUT),
    export_format="GLB",
    export_yup=True,
    export_apply=True,
    export_normals=True,
    export_materials="EXPORT",
)
print(f"Exported Blender Dragon GLB -> {OUT} ({OUT.stat().st_size / 1024:.1f} KB)")
