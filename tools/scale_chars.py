import bpy, os, sys
from mathutils import Matrix
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RAW = os.path.join(ROOT, 'work', 'raw')
OUT = os.path.join(ROOT, 'work', 'chars_scaled')
os.makedirs(OUT, exist_ok=True)
# name, scale, shift-up (Blender Z)
JOBS = [('alpha_char', 1.82 / 1.81, -0.01), ('bravo_char', 1.82 / 2.68, 0.0)]
for name, s, dz in JOBS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=os.path.join(RAW, name + '.glb'))
    sc = bpy.context.scene
    for o in list(sc.objects):
        if o.type in ('CAMERA', 'LIGHT'):
            bpy.data.objects.remove(o, do_unlink=True)
    roots = [o for o in sc.objects if o.parent is None]
    M = Matrix.Translation((0, 0, dz)) @ Matrix.Scale(s, 4)
    for o in roots:
        o.matrix_world = M @ o.matrix_world
    bpy.context.view_layer.update()
    dst = os.path.join(OUT, name + '.glb')
    bpy.ops.export_scene.gltf(filepath=dst, export_format='GLB', export_animations=True, export_frame_range=True,
                              export_skins=True, export_yup=True, export_image_format='AUTO', export_cameras=False, export_lights=False)
    print('SCALED', name, os.path.getsize(dst))
