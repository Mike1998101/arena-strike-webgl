"""Normalise extra character GLBs (SWAT, droid, pilot, light infantry, knight) to ~1.82 m, feet at z=0, centred in X/Y."""
import bpy, os
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW2 = os.path.join(ROOT, 'work', 'raw2')
OUT = os.path.join(ROOT, 'work', 'chars_scaled2')
FINAL = os.path.join(ROOT, 'public', 'models', 'chars')
os.makedirs(OUT, exist_ok=True)
os.makedirs(FINAL, exist_ok=True)
KNIGHT = r'C:\Users\Michael.DESKTOP-5OA8O25\Documents\Default Project\assets_src\sketchfab\knight_soldier\knight_soldier.glb'
JOBS = [
    ('swat', os.path.join(RAW2, 'swat.glb')),
    ('robot', os.path.join(RAW2, 'robot.glb')),
    ('pilot', os.path.join(RAW2, 'pilot.glb')),
    ('lowpoly', os.path.join(RAW2, 'lowpoly_soldier.glb')),
    ('knight', KNIGHT),
]
TARGET = 1.82

for name, src in JOBS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    sc = bpy.context.scene
    sc.frame_set(0)
    for o in list(sc.objects):
        if o.type in ('CAMERA', 'LIGHT'):
            bpy.data.objects.remove(o, do_unlink=True)
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    deps.update()
    mn = Vector((1e9, 1e9, 1e9)); mx = Vector((-1e9, -1e9, -1e9))
    for o in sc.objects:
        if o.type != 'MESH':
            continue
        eo = o.evaluated_get(deps)
        me = eo.to_mesh()
        mw = eo.matrix_world
        for v in me.vertices:
            w = mw @ v.co
            for k in range(3):
                if w[k] < mn[k]: mn[k] = w[k]
                if w[k] > mx[k]: mx[k] = w[k]
        eo.to_mesh_clear()
    height = max(1e-4, mx.z - mn.z)
    s = TARGET / height
    cx = (mn.x + mx.x) / 2; cy = (mn.y + mx.y) / 2
    M = Matrix.Scale(s, 4) @ Matrix.Translation((-cx, -cy, -mn.z))
    roots = [o for o in sc.objects if o.parent is None]
    for o in roots:
        o.matrix_world = M @ o.matrix_world
    bpy.context.view_layer.update()
    dst = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_animations=True, export_frame_range=True,
                              export_skins=True, export_yup=True, export_image_format='AUTO', export_cameras=False, export_lights=False)
    import shutil
    shutil.copyfile(dst, os.path.join(FINAL, name + '.glb'))
    print('SCALED', name, 'rawH=%.2f s=%.3f -> %d bytes' % (height, s, os.path.getsize(dst)))
