"""Bake weapon GLBs: join, orient (barrel -> glTF -Z / Blender +Y), normalise length to 1, WebP textures.
Also renders a top-view preview (muzzle should point UP in the PNG) to work/gunprev/.
"""
import bpy, os, math
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'guns')
PREV = os.path.join(ROOT, 'work', 'gunprev')
os.makedirs(OUT, exist_ok=True); os.makedirs(PREV, exist_ok=True)
SF = os.path.join(os.environ.get('TEMP', ''), 'opencode', 'sf_dl')

# id, source, length-axis, rotZ degrees, flip (negate along length), normalize ('len' | 'max')
GUNS = [
    ('rifle',    os.path.join(SF, 'rifle.glb'),                 'Y', 0,   False, 'len'),
    ('smg',      os.path.join(SF, 'smg.glb'),                   'Y', 0,   False, 'len'),
    ('shotgun',  os.path.join(SF, 'shotgun.glb'),               'X', 90,  False, 'len'),
    ('sniper',   r'C:\sbapk\as_assets\sniper\model.glb',        'X', 90,  False, 'len'),
    ('pistol',   r'C:\sbapk\as_assets\pistol\model.glb',        'X', 90,  False, 'len'),
    ('rpg',      r'C:\sbapk\as_assets\rpg\model.glb',           'X', 90,  False, 'len'),
    ('knife',    os.path.join(SF, 'knife.glb'),                 'Y', 0,   False, 'len'),
    ('grenade',  os.path.join(SF, 'grenade.glb'),               'Z', 0,   False, 'max'),
]


def bbox(objs):
    dg = bpy.context.evaluated_depsgraph_get()
    mn = Vector((1e30,) * 3); mx = Vector((-1e30,) * 3)
    for o in objs:
        if o.type != 'MESH':
            continue
        eo = o.evaluated_get(dg); me = eo.to_mesh(); mw = eo.matrix_world
        for v in me.vertices:
            w = mw @ v.co
            for i in range(3):
                mn[i] = min(mn[i], w[i]); mx[i] = max(mx[i], w[i])
        eo.to_mesh_clear()
    return mn, mx


def render_top(path, out_png):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=path)
    sc = bpy.context.scene
    cam_data = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cam_data); sc.collection.objects.link(cam)
    cam_data.type = 'ORTHO'; cam_data.ortho_scale = 1.35; cam_data.clip_start = 0.01; cam_data.clip_end = 20
    cam.location = (0, 0, 3); cam.rotation_euler = (0, 0, 0)
    sc.camera = cam
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sc.collection.objects.link(sun)
    sun.rotation_euler = (math.radians(40), 0, math.radians(25)); sun.data.energy = 4
    w = bpy.data.worlds.new('w'); sc.world = w; w.use_nodes = True
    w.node_tree.nodes['Background'].inputs[1].default_value = 2.5
    sc.render.engine = 'BLENDER_WORKBENCH'
    sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'
    sc.render.resolution_x = 360; sc.render.resolution_y = 360; sc.render.resolution_percentage = 100
    sc.render.filepath = out_png
    bpy.ops.render.render(write_still=True)


for gid, src, axis, rz, flip, norm in GUNS:
    if not os.path.exists(src):
        print('MISSING', gid, src); continue
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    sc = bpy.context.scene
    for o in list(sc.objects):
        if o.type in ('CAMERA', 'LIGHT'):
            bpy.data.objects.remove(o, do_unlink=True)
    # drop tiny stray helper meshes (< 8 verts) and armatures
    for o in list(sc.objects):
        if o.type == 'ARMATURE':
            bpy.data.objects.remove(o, do_unlink=True)
        elif o.type == 'MESH' and len(o.data.vertices) < 8:
            bpy.data.objects.remove(o, do_unlink=True)
    meshes = [o for o in sc.objects if o.type == 'MESH']
    if not meshes:
        print('NO MESH', gid); continue
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.make_single_user(object=True, obdata=True)
    bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
    bpy.ops.object.join()
    obj = bpy.context.view_layer.objects.active
    obj.name = gid
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    # rotate about Z
    R = Matrix.Rotation(math.radians(rz), 4, 'Z')
    obj.matrix_world = R @ obj.matrix_world
    bpy.context.view_layer.update(); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mn, mx = bbox([obj])
    c = (mn + mx) / 2; d = mx - mn
    length = {'Y': d.y, 'X': d.x, 'Z': d.z}[axis]
    s = 1.0 / length if norm == 'len' else 1.0 / max(d.x, d.y, d.z)
    flipm = Matrix.Rotation(math.pi, 4, 'Z') if flip else Matrix.Identity(4)
    T = Matrix.Scale(s, 4) @ flipm @ Matrix.Translation(-c)
    obj.matrix_world = T @ obj.matrix_world
    bpy.context.view_layer.update(); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    mn, mx = bbox([obj])
    dst = os.path.join(OUT, gid + '.glb')
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_image_format='WEBP', export_image_quality=82,
                              export_apply=True, export_yup=True, export_animations=False, export_skins=False,
                              export_cameras=False, export_lights=False)
    tris = sum(len(p.vertices) - 2 for p in obj.data.polygons)
    print('BAKED %-8s %.2f MB tris=%d bbox size=(%.3f,%.3f,%.3f)' % (gid, os.path.getsize(dst) / 1e6, tris, *(mx - mn)))
    render_top(dst, os.path.join(PREV, gid + '.png'))
print('DONE')
