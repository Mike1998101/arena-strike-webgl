"""Build collision/nav grid data for Arena Strike maps.

Reads raw GLBs (glTF Y-up), samples triangles on a 0.25 m raster and produces a
0.5 m cell grid with: floor height (downward-facing walkable surface) and blocked flag
(any non-floor triangle crossing the player's torso band above the local ground).

Outputs: work/<map>_debug.png  and  work/mapgrids.json
"""
import json, os, sys
import numpy as np
from PIL import Image, ImageDraw
sys.path.insert(0, os.path.dirname(__file__))
from glbmap import load_glb, world_matrices

CELL = 0.5
FINE = 0.25


def triangles(path, transform):
    """Return world-space triangles (T,3,3) of the glTF scene, with optional 4x4 transform."""
    j, b = load_glb(path)
    wms = world_matrices(j)
    nodes = j['nodes']
    acc = j['accessors']; bvs = j['bufferViews']
    out = []
    for i, n in enumerate(nodes):
        if 'mesh' not in n:
            continue
        mesh = j['meshes'][n['mesh']]
        m = transform @ wms[i]
        rot = m[:3, :3]
        for pr in mesh['primitives']:
            if pr.get('mode', 4) != 4:
                continue
            a = acc[pr['attributes']['POSITION']]
            bv = bvs[a['bufferView']]
            off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
            stride = bv.get('byteStride', 12)
            cnt = a['count']
            if stride == 12:
                pos = np.frombuffer(b, dtype='<f4', count=cnt * 3, offset=off).reshape(cnt, 3).astype(float)
            else:
                pos = np.frombuffer(b, dtype='<f4', count=cnt * 3, offset=off, ).reshape(cnt, 3)
            pos = (pos @ rot.T) + m[:3, 3]
            if 'indices' in pr:
                ia = acc[pr['indices']]
                ibv = bvs[ia['bufferView']]
                ioff = ibv.get('byteOffset', 0) + ia.get('byteOffset', 0)
                dt = {5121: 'u1', 5123: '<u2', 5125: '<u4'}[ia['componentType']]
                idx = np.frombuffer(b, dtype=dt, count=ia['count'], offset=ioff).astype(np.int64)
            else:
                idx = np.arange(cnt)
            tri = pos[idx.reshape(-1, 3)]
            out.append(tri)
    return np.concatenate(out, axis=0) if out else np.zeros((0, 3, 3))


def build_grid(tris, origin, size, cell=CELL, fine=FINE):
    """origin=(minX,minZ), size=(W,D). Returns floor (rows,cols) float and blocked (rows,cols) bool."""
    cols = int(round(size[0] / cell)); rows = int(round(size[1] / cell))
    fc = int(round(size[0] / fine)); fr = int(round(size[1] / fine))
    # local coords: x' = x - origin0, z' = z - origin1
    t = tris.copy()
    t[:, :, 0] -= origin[0]; t[:, :, 2] -= origin[1]
    v0 = t[:, 0]; v1 = t[:, 1]; v2 = t[:, 2]
    e1 = v1 - v0; e2 = v2 - v0
    nrm = np.cross(e1, e2)
    ln = np.linalg.norm(nrm, axis=1); ln[ln == 0] = 1
    ny = np.abs(nrm[:, 1]) / ln

    # fine sample centres
    fx = (np.arange(fc) + 0.5) * fine
    fz = (np.arange(fr) + 0.5) * fine
    floor_fine = np.full((fr, fc), np.nan)
    obst_fine = np.zeros((fr, fc), dtype=bool)

    def raster(tri_mask, cb):
        sel = np.nonzero(tri_mask)[0]
        for k in sel:
            a, b_, c = v0[k], v1[k], v2[k]
            x0 = int(max(0, np.floor(min(a[0], b_[0], c[0]) / fine - 0.5)))
            x1 = int(min(fc - 1, np.ceil(max(a[0], b_[0], c[0]) / fine - 0.5)))
            z0 = int(max(0, np.floor(min(a[2], b_[2], c[2]) / fine - 0.5)))
            z1 = int(min(fr - 1, np.ceil(max(a[2], b_[2], c[2]) / fine - 0.5)))
            if x1 < x0 or z1 < z0:
                continue
            xs = fx[x0:x1 + 1]; zs = fz[z0:z1 + 1]
            gx, gz = np.meshgrid(xs, zs)
            # barycentric in XZ
            d = (b_[2] - c[2]) * (a[0] - c[0]) + (c[0] - b_[0]) * (a[2] - c[2])
            if abs(d) < 1e-9:
                continue
            w0 = ((b_[2] - c[2]) * (gx - c[0]) + (c[0] - b_[0]) * (gz - c[2])) / d
            w1 = ((c[2] - a[2]) * (gx - c[0]) + (a[0] - c[0]) * (gz - c[2])) / d
            w2 = 1 - w0 - w1
            eps = -1e-4
            ins = (w0 >= eps) & (w1 >= eps) & (w2 >= eps)
            if not ins.any():
                continue
            ys = w0 * a[1] + w1 * b_[1] + w2 * c[1]
            cb(k, x0, z0, ins, ys)

    # pass 1: floors - upward-facing triangles with y <= 6.5
    def cb_floor(k, x0, z0, ins, ys):
        sub = floor_fine[z0:z0 + ins.shape[0], x0:x0 + ins.shape[1]]
        cand = ins & (ys <= 6.5) & (ys > -6)
        upd = cand & (np.isnan(sub) | (ys > sub))
        sub[upd] = ys[upd]
    raster((ny > 0.35), cb_floor)

    # pass 2: obstructions - non-floor triangles crossing y band [0.45, 1.85] above absolute ground
    # (ground-level walls, crates, barrels...). Ramps/stairs (ny > 0.6) are ignored.
    def cb_obst(k, x0, z0, ins, ys):
        sub = floor_fine[z0:z0 + ins.shape[0], x0:x0 + ins.shape[1]]
        # height above local floor (smallest floor under this fine cell, fallback 0)
        g = np.where(np.isnan(sub), 0.0, sub)
        lo = ys - g; 
        hit = ins & (lo > 0.45) & (lo < 1.85)
        obst_fine[z0:z0 + ins.shape[0], x0:x0 + ins.shape[1]] |= hit
    # Only triangles that are steep (walls/furniture sides), at any world y in playable band
    ymin = np.min(t[:, :, 1], axis=1); ymax = np.max(t[:, :, 1], axis=1)
    raster((ny <= 0.6) & (ymax > 0.5) & (ymin < 2.5), cb_obst)

    # coarsen to 0.5 m cells (2x2 fine samples)
    f = 2 if cell == 2 * fine else 1
    fl = floor_fine[:fr // f * f, :fc // f * f].reshape(fr // f, f, fc // f, f)
    valid = ~np.isnan(fl)
    any_valid = valid.any(axis=(1, 3))
    # floor of coarse cell: median of valid fine floors, rounded to 0.05
    flf = np.where(valid, fl, np.nan)
    with np.errstate(all='ignore'):
        med = np.nanmedian(flf.reshape(fr // f, f, fc // f, f).transpose(0, 2, 1, 3).reshape(fr // f, fc // f, f * f), axis=2)
    floor = np.where(any_valid, np.round(np.nan_to_num(med, nan=0.0) / 0.05) * 0.05, np.nan)
    ob = obst_fine[:fr // f * f, :fc // f * f].reshape(fr // f, f, fc // f, f).any(axis=(1, 3))
    blocked = ob | ~any_valid
    return floor, blocked


MAPS = [
    # id, glb, transform (scale xz, scale y, dx, dz in raw glTF coords), spawn zones as fractions of bounds after transform
    dict(id='snow_fort', name='Snow Fort', glb=r'C:\sbapk\as_assets\snow\model.glb', raw_center=(0.03, 0.0), scale=1.0,
         desc='Snowbound fort with a walled courtyard and four brick strongholds.'),
    dict(id='old_town', name='Old Town', glb=r'C:\sbapk\as_assets\town\model.glb', raw_center=(5.45, 0.0), scale=1.0,
         desc='A dusty Middle-Eastern town arena with rooftops, stalls and long sightlines.'),
    dict(id='desert_arena', name='Desert Duel', glb=r'C:\sbapk\as_assets\desert\model.glb', raw_center=(5.78, 3.26), scale=2.4,
         desc='A compact desert arena with a raised cross-shaped platform.'),
]


def main():
    out = {}
    wdir = os.path.join(os.path.dirname(__file__), '..', 'work')
    os.makedirs(wdir, exist_ok=True)
    for m in MAPS:
        s = m['scale']; cx, cz = m['raw_center']
        T = np.eye(4); T[0, 0] = s; T[1, 1] = s; T[2, 2] = s
        T[0, 3] = -cx * s; T[2, 3] = -cz * s
        tris = triangles(m['glb'], T)
        mn = tris.reshape(-1, 3).min(axis=0); mx = tris.reshape(-1, 3).max(axis=0)
        # pad bounds to cell grid
        minX = np.floor(mn[0] / CELL) * CELL - CELL; minZ = np.floor(mn[2] / CELL) * CELL - CELL
        maxX = np.ceil(mx[0] / CELL) * CELL + CELL; maxZ = np.ceil(mx[2] / CELL) * CELL + CELL
        size = (float(maxX - minX), float(maxZ - minZ))
        floor, blocked = build_grid(tris, (minX, minZ), size)
        rows, cols = floor.shape
        print('==', m['id'], 'bounds x[%.1f,%.1f] z[%.1f,%.1f] cols=%d rows=%d floorRange=%.2f..%.2f blocked=%d/%d' % (
            minX, maxX, minZ, maxZ, cols, rows, np.nanmin(floor), np.nanmax(floor), int(blocked.sum()), rows * cols))
        # debug png
        im = Image.new('RGB', (cols * 3, rows * 3), (20, 20, 20)); d = ImageDraw.Draw(im)
        for r in range(rows):
            for c in range(cols):
                x = c * 3; y = (rows - 1 - r) * 3
                if blocked[r, c]:
                    d.rectangle([x, y, x + 2, y + 2], fill=(30, 30, 60))
                else:
                    f = floor[r, c]
                    v = int(np.clip(70 + f * 35, 40, 230))
                    d.rectangle([x, y, x + 2, y + 2], fill=(v, v - 20 if v > 60 else 20, 60))
        # grid lines every 10 m
        for gx in range(0, cols, int(10 / CELL)):
            d.line([gx * 3, 0, gx * 3, rows * 3], fill=(90, 90, 90))
            d.text((gx * 3 + 3, 3), str(int(minX + gx * CELL)), fill=(255, 255, 0))
        for gz in range(0, rows, int(10 / CELL)):
            yy = (rows - 1 - gz) * 3
            d.line([0, yy, cols * 3, yy], fill=(90, 90, 90))
            d.text((3, yy - 12), str(int(minZ + gz * CELL)), fill=(255, 255, 0))
        im.save(os.path.join(wdir, m['id'] + '_debug.png'))
        out[m['id']] = dict(
            id=m['id'], name=m['name'], scale=s, desc=m['desc'],
            minX=float(minX), minZ=float(minZ), cell=CELL, cols=cols, rows=rows,
            floor=[int(round(float(v) * 100)) for v in np.nan_to_num(floor, nan=0.0).reshape(-1)],
            blocked=[''.join('1' if b else '0' for b in row) for row in blocked],
        )
    json.dump(out, open(os.path.join(wdir, 'mapgrids.json'), 'w'))


if __name__ == '__main__':
    main()
