"""Bake map GLBs for the web (apply centering/scaling, compress textures to WebP).
Run: blender -b --python bake_maps.py
"""
import bpy, os, math
from mathutils import Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'public', 'models', 'maps')
MAPS = [
    # id, src, scale, shift (raw blender coords: glTF x -> blender x, glTF z -> blender -y)
    ('snow_fort', r'C:\sbapk\as_assets\snow\model.glb', 1.0, (-0.03, -0.0, 0.0)),
    ('old_town', r'C:\sbapk\as_assets\town\model.glb', 1.0, (-5.45, 0.0, 0.0)),
    ('desert_arena', r'C:\sbapk\as_assets\desert\model.glb', 2.4, (-5.78 * 2.4, 3.26 * 2.4, 0.0)),
]


def export_glb(path):
    bpy.ops.export_scene.gltf(
        filepath=path, export_format='GLB', export_image_format='WEBP', export_image_quality=82,
        export_apply=True, export_yup=True, export_animations=False, export_skins=False, export_morph=False,
        export_cameras=False, export_lights=False, export_extras=False)


for mid, src, s, sh in MAPS:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=src)
    sc = bpy.context.scene
    # remove cameras / lights
    for o in list(sc.objects):
        if o.type in ('CAMERA', 'LIGHT'):
            bpy.data.objects.remove(o, do_unlink=True)
    roots = [o for o in sc.objects if o.parent is None]
    M = Matrix.Translation(Vector(sh)) @ Matrix.Scale(s, 4)
    for o in roots:
        o.matrix_world = M @ o.matrix_world
    bpy.context.view_layer.update()
    os.makedirs(OUT, exist_ok=True)
    dst = os.path.join(OUT, mid + '.glb')
    export_glb(dst)
    tris = 0
    for o in sc.objects:
        if o.type == 'MESH':
            tris += sum(len(p.vertices) - 2 for p in o.data.polygons)
    print('BAKED %s -> %s  %.2f MB  objects=%d tris=%d' % (mid, dst, os.path.getsize(dst) / 1e6, len(sc.objects), tris))
