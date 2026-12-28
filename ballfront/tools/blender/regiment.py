"""Build the shared Ballfront character kit with Blender 3.6 in background."""
from pathlib import Path
import json
import sys
from math import cos, pi, sin

import bpy
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
from generate import export, require
from recipes import sentry
from figurines import fittings


def crest(root, mat):
    """Raised dorsal comb with a curved seating flange for the Adrian shell."""
    loops = []
    for i in range(21):
        a = (i / 20 - .5) * 2.12
        height = .047 * sin(pi * (i + .3) / 20.6) ** .45
        z = .516 * cos(a) + .43
        y = .428 * sin(a)
        loops.append([(x, y, z + h) for x, h in [
            (-.056, -.04), (-.051, .002), (-.027, .009), (-.015, height),
            (.015, height), (.027, .009), (.051, .002), (.056, -.04)]])
    verts = [p for row in loops for p in row]
    faces = [(j*8+i, j*8+i+8, j*8+i+9, j*8+i+1) for j in range(20) for i in range(7)]
    mesh = bpy.data.meshes.new('Comb')
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(mat)
    mesh.update()
    obj = bpy.data.objects.new('Comb', mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = root


def main():
    require(bpy.app.background and bpy.app.version[:2] == (3, 6), 'Run in Blender 3.6 background mode')
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if 'io_scene_gltf2' not in bpy.context.preferences.addons:
        bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
    spec = json.loads((HERE / 'presets/turkey-sentry.json').read_text(encoding='utf-8'))
    spec.update(label='Ballfront | field kit', segments=48)
    sentry.build(spec)
    root = bpy.data.objects['Sentry']
    root.name = 'FieldKit'
    # The live renderer supplies the flag. Retain actual eye bezels and
    # cockpit ornaments as independent parts for the animator.
    for name in ('Crescent', 'Star'):
        bpy.data.objects.remove(bpy.data.objects[name], do_unlink=True)
    shell = bpy.data.objects['Helmet']
    trim = bpy.data.objects['RolledEdge']
    for shape in ('Broad', 'Skirt', 'Ridge'):
        for part in (shell, trim):
            obj = part.copy()
            obj.data = part.data.copy()
            obj.name = obj.data.name = shape + part.name
            bpy.context.scene.collection.objects.link(obj)
            for v in obj.data.vertices:
                x, y, z = v.co
                if z > .627:
                    continue
                # Leave the band and badge seating surfaces identical. The
                # lower perimeter curves down toward the back on deep helmets.
                k = min(1., (.627-z)/.035)
                back = max(0., min(1., (y+.425)/.86))
                if shape == 'Broad':
                    scale = 1 + .146*k
                    drop = .012*k
                elif shape == 'Skirt':
                    scale = 1 - .018*k
                    drop = .151*min(1., back*1.6)*k
                else:
                    scale = 1 + .058*k*abs(y)/.47
                    drop = .039*k*back
                v.co = Vector((x*scale, y*scale, z-drop))
            obj.data.update()
    crest(root, shell.data.materials[0])
    fittings(root)
    # The runtime uses planar sphere UVs. Omit unused default UV layers.
    for obj in root.children:
        for layer in list(obj.data.uv_layers):
            obj.data.uv_layers.remove(layer)
        require(not obj.data.validate(), 'Invalid geometry ' + obj.name)
    output = HERE / 'output'
    output.mkdir(exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(output/'field-kit.blend'), compress=True)
    target = HERE.parents[1]/'src/models/assets/field-kit.glb'
    target.parent.mkdir(parents=True, exist_ok=True)
    export(target)
    print('Wrote', target, target.stat().st_size, 'bytes')


if __name__ == '__main__':
    main()
