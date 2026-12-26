"""Run with Blender 3.6 in an isolated background process. See README.md."""
import argparse
import importlib.util
import json
from pathlib import Path
import re
import struct
import subprocess
import sys
import tempfile

import bpy
from mathutils import Euler

HERE = Path(__file__).resolve().parent


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def slug(value):
    require(isinstance(value, str) and re.fullmatch('[a-z][a-z0-9_-]{0,63}', value),
            'Use a short lowercase name without a directory or extension')
    return value


def export(path):
    # No external buffers, object cameras, lights or startup-scene artifacts.
    result = bpy.ops.export_scene.gltf(
        filepath=str(path), export_format='GLB', export_yup=True,
        export_apply=True, export_normals=True, export_materials='EXPORT',
        export_extras=True, export_cameras=False, export_lights=False,
        export_animations=False, export_draco_mesh_compression_enable=False)
    require('FINISHED' in result, 'GLB export failed')
    with path.open('rb') as stream:
        magic, version, length = struct.unpack('<4sII', stream.read(12))
    require(magic == b'glTF' and version == 2 and length == path.stat().st_size, 'Invalid GLB')


def generate(name, dest, test, preview):
    preset = json.loads((HERE / 'presets' / (name + '.json')).read_text(encoding='utf-8-sig'))
    recipe = slug(preset['recipe'])
    spec = importlib.util.spec_from_file_location(recipe, HERE / 'recipes' / (recipe + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    dest.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=dest, prefix='.work-') as work:
        temp = Path(work)
        blend = temp / (name + '.blend')
        glb = temp / (name + '.glb')
        bpy.ops.wm.read_factory_settings(use_empty=True)
        bpy.context.scene.unit_settings.system = 'METRIC'
        module.build(preset)
        scene = bpy.context.scene
        names = {obj.name for obj in scene.objects if obj.type == 'MESH'}
        require(names and all(obj.type in {'EMPTY', 'MESH'} for obj in scene.objects), 'Invalid scene')
        bpy.ops.object.select_all(action='DESELECT')
        # Frame the miniature on opening the saved source in Blender.
        for screen in bpy.data.screens:
            for area in screen.areas:
                if area.type != 'VIEW_3D':
                    continue
                view = area.spaces.active
                view.shading.color_type = 'VERTEX' if preset.get('single_draw') else 'MATERIAL'
                view.overlay.show_overlays = False
                view.clip_start = 0.005
                view.region_3d.view_rotation = Euler((1.36, 0, .42)).to_quaternion()
                view.region_3d.view_distance = 2.15
                view.region_3d.view_location = (0, 0, .47)
        bpy.context.preferences.filepaths.save_version = 0
        result = bpy.ops.wm.save_as_mainfile(filepath=str(blend), compress=True)
        require('FINISHED' in result and blend.is_file(), 'Saving the Blender file failed')
        # Reopen it and export from disk so an unsaved state cannot pass.
        bpy.ops.wm.open_mainfile(filepath=str(blend), load_ui=False, use_scripts=False)
        require(names == {o.name for o in bpy.context.scene.objects if o.type == 'MESH'},
                'Saved mesh inventory changed')
        export(glb)
        files = [blend, glb]
        if test or preview:
            args = ['node', str(HERE / 'verify.mjs'), str(glb)]
            if preview:
                args.append('--preview')
                files.append(glb.with_suffix('.png'))
            subprocess.run(args, check=True)
        # Never replace a known-good model if generation or validation failed.
        for file in files:
            file.replace(dest / file.name)
            print('Wrote', dest / file.name)


def main():
    require(bpy.app.background, 'Use --background to keep your open Blender scene safe')
    require(bpy.app.version[:2] == (3, 6), 'This tool targets Blender 3.6.x')
    parser = argparse.ArgumentParser()
    parser.add_argument('--preset', default='turkey-sentry')
    parser.add_argument('--out', type=Path, default=HERE / 'output')
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--test', action='store_true')
    parser.add_argument('--preview', action='store_true')
    args = parser.parse_args(sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else [])
    if 'io_scene_gltf2' not in bpy.context.preferences.addons:
        bpy.ops.preferences.addon_enable(module='io_scene_gltf2')
    require(bpy.ops.export_scene.gltf.poll(), 'Missing Blender glTF 2.0 exporter')
    print('Ballfront | CLI:', bpy.app.binary_path, '| bpy:', bpy.app.version_string,
          '| background:', bpy.app.background, '| glTF 2.0: OK', flush=True)
    if not args.check:
        generate(slug(args.preset), args.out.expanduser().resolve(), args.test, args.preview)


if __name__ == '__main__':
    main()
