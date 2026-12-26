"""An original Ballfront miniature. Blender axes: +Z up, -Y forward."""
from math import acos, cos, pi, sin, sqrt, tau
import bpy
from mathutils import Euler, Vector

R = .43


def material(name, color, roughness=.42, metallic=0):
    def linear(n):
        c = n / 255
        return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
    rgba = tuple(map(linear, bytes.fromhex(color.removeprefix('#')))) + (1.,)
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = rgba
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    for channel, value in [('Base Color', rgba), ('Metallic', metallic), ('Roughness', roughness)]:
        shader.inputs[channel].default_value = value
    return mat


def batch(root):
    """Keep the same silhouette but bake the static map piece into a single draw."""
    parts = list(root.children)
    bpy.ops.object.select_all(action='DESELECT')
    for part in parts:
        mesh = part.data
        color = mesh.materials[0].diffuse_color
        attr = mesh.color_attributes.new(name='Paint', type='FLOAT_COLOR', domain='CORNER')
        attr.data.foreach_set('color', list(color)*len(mesh.loops))
        part.select_set(True)
    # Body has no rotation. Put the consolidated geometry at the ground pivot.
    bpy.context.view_layer.objects.active = bpy.data.objects['Body']
    bpy.ops.object.join()
    obj = bpy.context.object
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    obj.name = obj.data.name = 'SentryMesh'
    obj.data.materials.clear()
    paint = material('Field paint', '#ffffff', .4, .08)
    tree = paint.node_tree
    ink = tree.nodes.new('ShaderNodeVertexColor')
    ink.layer_name = 'Paint'
    tree.links.new(ink.outputs['Color'], tree.nodes['Principled BSDF'].inputs['Base Color'])
    obj.data.materials.append(paint)
    root['batched'] = True


def build(spec):
    segments = spec.get('segments', 40)
    if not isinstance(segments, int) or not 16 <= segments <= 64 or segments % 4:
        raise ValueError('segments must be a multiple of four from 16 through 64')
    compact = spec.get('single_draw', False)
    scene = bpy.context.scene
    root = bpy.data.objects.new('Sentry', None)
    root.empty_display_size = .1
    root['asset'] = spec['label']
    root['forward'] = '+Z'
    scene.collection.objects.link(root)
    red = material('Vermilion', spec['body'], .32, .06)
    green = material('Olive enamel', spec['helmet'], .41, .28)
    brown = material('Saddle leather', spec['band'], .48)
    ink = material('Midnight', '#171e28', .38)
    cream = material('Porcelain', '#fff9ea', .3)
    brass = material('Brushed brass', spec['metal'], .34, .59)
    edge = material('Dark bronze', '#443831', .38, .45)
    trim = material('Helmet edge', '#35463e', .37, .4)

    def mesh(name, verts, faces, mat, smooth=True):
        if not all(0 <= index < len(verts) for face in faces for index in face):
            raise ValueError('Out-of-range vertex in ' + name)
        data = bpy.data.meshes.new(name)
        data.from_pydata(verts, [], faces)
        data.update()
        if data.validate():
            raise ValueError('Invalid geometry in ' + name)
        data.materials.append(mat)
        for face in data.polygons:
            face.use_smooth = smooth
        obj = bpy.data.objects.new(name, data)
        scene.collection.objects.link(obj)
        obj.parent = root
        return obj

    def rings(name, loops, mat):
        n = len(loops[0])
        faces = []
        for j in range(len(loops) - 1):
            for i in range(n):
                a, b = j*n+i, j*n+(i+1)%n
                faces.append((a, b, b+n, a+n))
        # The first and last rings are capped, with no collapsed triangles.
        faces.extend([tuple(reversed(range(n))), tuple(range((len(loops)-1)*n, len(loops)*n))])
        return mesh(name, [v for loop in loops for v in loop], faces, mat)

    def lathe(name, profile, mat, n=segments):
        return rings(name, [[(radius*sin(tau*i/n), -radius*cos(tau*i/n), z)
                             for i in range(n)] for radius,z in profile], mat)

    def orb(name, radius, position, mat, n):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=n, ring_count=n//2,
                                            radius=radius, location=position)
        obj = bpy.context.object
        obj.name = obj.data.name = name
        obj.parent = root
        obj.data.materials.append(mat)
        for face in obj.data.polygons:
            face.use_smooth = True
        return obj

    orb('Body', R, (0, 0, R), red, segments)

    # Orthogonal tangent coordinates for raised details on the enamel sphere.
    def shell(az, tilt, x, y, lift):
        d = sqrt((R+lift)**2 - x*x - y*y)
        radius = d*cos(tilt) - y*sin(tilt)
        return (radius*sin(az)+x*cos(az), -radius*cos(az)+x*sin(az), R+d*sin(tilt)+y*cos(tilt))

    for side, letter in ((-1, 'L'), (1, 'R')):
        for name, mat, profile in (
            ('Rim', ink, [(1., -.005), (1., .005), (.95, .014), (.76, .016)]),
            ('Eye', cream, [(.86, .011), (.85, .019), (.79, .023), (.60, .027), (.27, .030)]),
        ):
            loops = []
            for scale, lift in profile:
                loop = []
                steps = 12 if compact else 32
                for i in range(steps):
                    a = tau*i/steps
                    x, y = .122*scale*cos(a), .099*scale*sin(a)
                    loop.append(shell(.365*side, .015, x, y+side*.21*x, lift))
                loops.append(loop)
            rings(name+'_'+letter, loops, mat)

    # Crescent made of two arcs that share their tips, and a five-point star.
    # Both follow the surface instead of floating on a transparent billboard.
    def moon(x, y):
        return shell(1.04, -.108, x-.028, y, .004)
    outer, inner, shift = .102, .082, .043
    u = (outer**2-inner**2+shift**2)/(2*shift)
    a = acos(u/outer)
    b = acos((u-shift)/inner)
    count = 16 if compact else 28
    arc = [moon(outer*cos(a+(tau-2*a)*i/count), outer*sin(a+(tau-2*a)*i/count))
           for i in range(count+1)]
    arc.extend(moon(shift+inner*cos(b+(tau-2*b)*i/count), inner*sin(b+(tau-2*b)*i/count))
               for i in range(1, count))
    faces = [(0, 1, count+1), (count-1, count, 2*count-1)]
    faces.extend((i, i+1, count+i+1, count+i) for i in range(1, count-1))
    mesh('Crescent', arc, faces, cream)

    def star(name, radius, lift, place, mat, angle):
        verts = [place(0, 0, lift)]
        for i in range(10):
            t = angle + i*pi/5
            r = radius*(1 if i%2 == 0 else .41)
            verts.append(place(r*cos(t), r*sin(t), lift))
        mesh(name, verts, [(0, i+1, (i+1)%10+1) for i in range(10)], mat, False)

    star('Star', .049, .005, lambda x,y,z: shell(1.04, -.108, x+.078,y,z), cream, pi)

    # Rolled rim, shallow bell and a sewn leather band. The underside
    # starts inside the sphere; nothing protrudes below the ground pivot.
    lathe('Helmet', [(.375,.574),(.453,.574),(.474,.584),(.475,.595),(.446,.612),
                     (.413,.626),(.402,.651),(.384,.706),(.356,.766),(.322,.818),
                     (.271,.864),(.216,.901),(.142,.930),(.074,.943),(.025,.946)], green)
    lathe('RolledEdge', [(.445,.57),(.469,.57),(.478,.578),(.479,.587),(.475,.594),(.466,.599)], trim)
    lathe('ChinBand', [(.395,.627),(.414,.632),(.407,.661),(.398,.68),(.389,.681)], brown)
    lathe('Piping', [(.403,.629),(.416,.631),(.415,.636),(.411,.639)], brass)
    lathe('Crown', [(.036,.941),(.044,.946),(.042,.955),(.027,.959)], trim, 20)

    # Enamel cockade and brass star.
    rotation = Euler((1.15, 0, 0))
    centre = Vector((0, -.383, .715))
    for name, profile, mat in [
        ('BadgeRim', [(.065,-.012),(.073,-.002),(.073,.009),(.066,.015)], brass),
        ('Badge', [(.058,.013),(.057,.017),(.051,.020)], red),
    ]:
        obj = lathe(name, profile, mat, 12 if compact else 24)
        obj.rotation_euler, obj.location = rotation, centre
    star('BadgeStar', .044, .023, lambda x,y,z: centre+rotation.to_matrix()@Vector((x,y,z)),
         cream, pi/2)
    if compact:
        batch(root)
        return

    for side in (-1,1):
        for i, az in enumerate((.66, 1.62, 2.58)):
            x,y = side*sin(az), -cos(az)
            orb('Stud_%s_%s' % (side,i), .014, (.406*x, .406*y, .653), brass, 12)
        for i, az in enumerate((1.30,1.44)):
            x,y = side*sin(az), -cos(az)
            orb('Vent_%s_%s' % (side,i), .023, (.339*x, .339*y, .788), edge, 12)
            orb('VentCore_%s_%s' % (side,i), .015, (.349*x, .349*y, .800), ink, 12)

    # Batch fittings by material for export, keeping named moving parts separate.
    for prefix, label in [('Stud_', 'Studs'), ('Vent_', 'Vents'), ('VentCore_', 'VentCores')]:
        parts = [o for o in scene.objects if o.name.startswith(prefix)]
        bpy.ops.object.select_all(action='DESELECT')
        for part in parts:
            part.select_set(True)
        bpy.context.view_layer.objects.active = parts[0]
        bpy.ops.object.join()
        parts[0].name = parts[0].data.name = label
    bpy.context.view_layer.objects.active = root
