"""Generate 7 extra procedural arena maps for Arena Strike.

Builds a stylised low-poly GLB per map (boxes with vertex colours, no textures ->
tiny files) AND the matching collision/nav grid, merged into shared/mapdata.json.

Outputs:
  public/models/maps/<id>.glb
  shared/mapdata.json  (adds/updates the extra map ids, keeps the 3 Sketchfab maps)
"""
import json, os, struct, base64, math, random
from collections import deque
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_GLB = os.path.join(ROOT, 'public', 'models', 'maps')
MAPDATA = os.path.join(ROOT, 'shared', 'mapdata.json')
CELL, FINE = 0.5, 0.25
N_SPAWNS = 18

# ------------------------------------------------------------------ colour utils
def lin(hexstr):
    hexstr = hexstr.lstrip('#')
    r, g, b = (int(hexstr[i:i + 2], 16) / 255.0 for i in (0, 2, 4))
    return (r ** 2.2, g ** 2.2, b ** 2.2)

class Builder:
    def __init__(self, mid, W, D):
        self.id, self.W, self.D = mid, W, D
        self.boxes = []      # (cx, cz, sx, sz, y0, y1, color)

    def raw(self, cx, cz, sx, sz, y0, y1, color):
        c = color if isinstance(color, tuple) else lin(color)
        self.boxes.append((cx, cz, sx, sz, y0, y1, c))

    def add(self, cx, cz, sx, sz, h, color, y0=0.0):
        """Add an obstacle and its 180-degree twin (fairness symmetry)."""
        for sgn in (1, -1):
            self.boxes.append((sgn * cx, sgn * cz, sx, sz, y0, y0 + h, lin(color)))

    def base(self, floor, wall, wall_h=6.0):
        w, d = self.W, self.D
        self.raw(0, 0, w, d, -0.6, 0, floor)
        self.raw(-w / 2, 0, 0.8, d + 0.8, 0, wall_h, wall)
        self.raw(w / 2, 0, 0.8, d + 0.8, 0, wall_h, wall)
        self.raw(0, -d / 2, w + 0.8, 0.8, 0, wall_h, wall)
        self.raw(0, d / 2, w + 0.8, 0.8, 0, wall_h, wall)

    def tile(self, cx, cz, sx, sz, color, top=0.03):
        self.raw(cx, cz, sx, sz, -0.05, top, color)

    def validate(self):
        w, d = self.W, self.D
        lim = d / 2 - 8.0
        for (cx, cz, sx, sz, y0, y1, c) in self.boxes:
            if cx == 0 and cz == 0 and sx >= w - 0.01 and sz >= d - 0.01:
                continue  # floor
            if sz >= d + 0.7:  # side perimeter
                continue
            if sx >= w + 0.7:  # end perimeter
                continue
            if y0 <= 0 and y1 > 0.3 and abs(cz) + sz / 2 > lim:
                raise SystemExit(f'{self.id}: obstacle at z={cz} half={sz/2} enters spawn band (lim {lim})')

# ------------------------------------------------------------------ layouts
def build_dockyard():
    b = Builder('dockyard', 56, 64)
    b.base('#39424e', '#51657c', 6.5)
    teal, red, orange, blue, crate, crate2 = '#1f8f8f', '#b5442f', '#d07a2c', '#2f5fa8', '#8a6a3f', '#a8845a'
    # water strip decoration outside? keep arena floor
    b.add(-16, -9, 2.6, 6.4, 2.6, teal)
    b.add(9, -12, 6.4, 2.6, 2.6, orange)
    b.add(-6, -1, 6.4, 2.6, 2.6, red)
    b.add(17, 5, 2.6, 6.4, 2.6, blue)
    b.add(-19, 14, 2.6, 5.4, 2.6, orange)
    b.add(3, 16, 5.6, 2.6, 2.6, teal)
    b.add(-11, 9, 4.2, 4.2, 2.6, red)
    b.add(-2, -10, 2.0, 2.0, 3.2, crate)
    b.add(-22, 0, 2.2, 2.2, 3.4, crate2)
    b.add(13, 19, 2.2, 2.2, 2.4, crate)  # twin at -13,-19 (outside spawn band? zone starts -24)
    b.tile(0, 0, 10, 56, '#4a5563', 0.02)  # lighter central lane
    return b

def build_steelworks():
    b = Builder('steelworks', 52, 60)
    b.base('#4a4644', '#5c5856', 6.0)
    wallSt, rust, vatBlue, steel, furnace, crate, pipe = '#8a4b2a', '#a35a2e', '#3f6d8f', '#7d8894', '#d0652a', '#6b5a4a', '#9aa4b0'
    b.add(-14, -10, 8.0, 2.2, 5.2, wallSt)
    b.add(8, -14, 2.2, 7.0, 4.0, rust)
    b.add(-5, -2, 4.6, 4.6, 4.6, vatBlue)
    b.add(15, 2, 3.4, 3.4, 3.6, rust)
    b.add(2, 9, 6.4, 2.4, 2.8, steel)
    b.add(-18, 8, 2.4, 6.0, 3.2, wallSt)
    b.add(12, 17, 4.6, 4.6, 4.8, furnace)
    b.add(-11, -17, 3.0, 2.6, 2.6, crate)
    b.add(18, 14, 2.0, 2.0, 4.2, pipe)
    b.add(-22, -3, 2.0, 2.0, 4.2, pipe)
    b.tile(0, 0, 6, 54, '#3d3a38', 0.02)
    b.tile(-18, 0, 2, 40, '#5a4a3a', 0.02)
    b.tile(18, 0, 2, 40, '#5a4a3a', 0.02)
    return b

def build_neon_grid():
    b = Builder('neon_grid', 48, 56)
    b.base('#121623', '#262c44', 6.0)
    cyan, mag, yellow, violet, lime = '#1fe3ff', '#ff2bd6', '#ffe14a', '#8a4dff', '#6cff5a'
    b.tile(0, 0, 22, 22, '#1b2136', 0.02)
    b.tile(0, 0, 2.0, 44, '#222a45', 0.025)
    b.tile(0, 0, 44, 2.0, '#222a45', 0.025)
    pillars = [(-8, -14, cyan), (-18, -10, mag), (-10, -5, yellow), (-19, 2, violet), (-5, 3, cyan),
               (-14, 10, mag), (3, -15, lime), (7, -7, violet), (14, -12, cyan), (18, -3, yellow),
               (10, 4, mag), (4, 11, cyan), (17, 9, lime), (14, 16, violet)]
    for (x, z, c) in pillars:
        b.add(x, z, 2.2, 2.2, 4.6, c)
    walls = [(-12, -1, 7.0, 0.7, 2.6, mag), (0, -8, 0.7, 7.0, 2.6, cyan), (-20, 12, 0.7, 8.0, 2.6, yellow),
             (9, 14, 7.0, 0.7, 2.6, violet), (19, -16, 4.0, 0.7, 2.6, lime)]
    for (x, z, sx, sz, h, c) in walls:
        b.add(x, z, sx, sz, h, c)
    return b

def build_citadel():
    b = Builder('citadel', 54, 62)
    b.base('#c2aa84', '#9c9284', 6.5)
    stone, dark, gold, tower, banner, crate, sand = '#9c9284', '#77705f', '#d9a441', '#b3a892', '#b03030', '#8a6a3f', '#d8c49c'
    # central keep (centred, 180-degree symmetric around origin)
    for sx in (-1, 1):
        b.raw(sx * 6.5, 0, 1.2, 12.0, 0, 4.4, lin(stone))
        b.raw(sx * 3.7, -6.5, 1.0, 1.0, 0, 5.8, lin(tower))
        b.raw(sx * 3.7, 6.5, 1.0, 1.0, 0, 5.8, lin(tower))
    for sz in (-1, 1):
        b.raw(-3.9, sz * 6.5, 4.0, 1.2, 0, 4.4, lin(stone))
        b.raw(3.9, sz * 6.5, 4.0, 1.2, 0, 4.4, lin(stone))
    b.raw(0, 0, 2.2, 2.2, 0, 3.6, lin(gold))
    b.raw(0, 0, 1.2, 1.2, 3.6, 4.4, lin(banner))
    # courtyard
    b.add(-15, -11, 5.4, 5.4, 6.5, tower)
    b.add(15, -11, 5.4, 5.4, 6.5, tower)
    b.add(-20, 4, 2.2, 7.0, 3.0, stone)
    b.add(-10, 12, 5.0, 2.2, 3.0, banner)
    b.add(9, 14, 3.0, 3.0, 2.6, crate)
    b.add(-20, 16, 2.4, 2.4, 3.4, gold)
    b.add(20, 10, 2.4, 5.0, 2.8, stone)
    b.add(11, 19, 2.4, 2.4, 2.4, crate)
    b.tile(0, 0, 10, 50, sand, 0.02)
    return b

def build_pine_outpost():
    b = Builder('pine_outpost', 56, 64)
    b.base('#3d5735', '#4e5f3e', 6.0)
    wood, log, rock, lookout, crate, bunker, dirt = '#7a5a3a', '#6b4c31', '#7b8288', '#8a6a45', '#8a6a3f', '#566b46', '#6b5a3e'
    b.tile(0, 0, 4.0, 48, dirt, 0.03)
    b.tile(0, 0, 48, 4.0, dirt, 0.03)
    b.add(-14, -12, 2.2, 8.0, 3.0, wood)
    b.add(10, -12, 7.0, 2.2, 3.0, wood)
    b.add(-6, -3, 4.2, 4.2, 3.0, rock)
    b.add(16, -3, 2.2, 2.2, 5.2, lookout)
    b.add(-19, 6, 2.6, 2.6, 5.2, lookout)
    b.add(9, 10, 3.2, 3.2, 2.4, crate)
    b.add(-2, 13, 3.2, 3.2, 2.4, bunker)
    b.add(20, 15, 4.0, 2.6, 2.8, log)
    b.add(-12, 17, 4.0, 2.4, 2.6, wood)
    b.add(4, 6, 2.0, 2.0, 3.4, rock)
    b.tile(16, 8, 3.0, 9.0, '#4a6b3e', 0.02)
    return b

def build_orbital():
    b = Builder('orbital', 48, 56)
    b.base('#cfd6e2', '#e8edf5', 6.0)
    wall, core, cargoW, cargoB, cargoO, panel, accent = '#aeb9cb', '#2a3142', '#dfe5ee', '#3f6da8', '#d07a2c', '#8fa0b8', '#3fe0ff'
    # hub walls
    for sx in (-1, 1):
        b.raw(sx * 4.0, 0, 1.0, 7.0, 0, 3.4, lin(wall))
        b.raw(sx * 4.0, 0, 1.1, 7.1, 3.3, 3.5, lin(accent))
    for sz in (-1, 1):
        b.raw(0, sz * 4.2, 3.2, 1.0, 0, 3.4, lin(wall))
        b.raw(0, sz * 4.2, 3.3, 1.1, 3.3, 3.5, lin(accent))
    b.raw(0, 0, 2.2, 2.2, 0, 2.2, lin(core))
    b.raw(0, 0, 2.4, 2.4, 2.2, 2.35, lin(accent))
    b.add(-14, -11, 5.5, 2.2, 3.2, wall)
    b.add(10, -13, 2.2, 6.0, 3.2, panel)
    b.add(-10, 1, 3.2, 3.2, 2.8, cargoB)
    b.add(16, 2, 2.2, 6.0, 3.2, wall)
    b.add(-18, 9, 3.2, 3.2, 2.8, cargoO)
    b.add(8, 9, 4.2, 2.2, 2.8, wall)
    b.add(-5, 14, 3.0, 3.0, 2.8, cargoW)
    b.add(19, 14, 2.2, 4.0, 3.2, panel)
    b.tile(0, 0, 46, 2.2, '#b6c2d4', 0.02)
    b.tile(0, 0, 2.2, 54, '#b6c2d4', 0.02)
    b.tile(-16, -16, 8, 8, '#9fb4d6', 0.02)
    b.tile(16, 16, 8, 8, '#9fb4d6', 0.02)
    return b

def build_bazaar():
    b = Builder('bazaar', 52, 58)
    b.base('#b98d5e', '#c98f5a', 6.0)
    adobe, wood, red, teal, yellow, purple, crate, water = '#d3a26e', '#8a6a45', '#c0392b', '#1f9e9e', '#e6c13a', '#7d4fb3', '#8a6a3f', '#3f86c0'
    def stall(cx, cz, w, d, awn, base=adobe):
        for sgn in (1, -1):
            b.raw(sgn * cx, sgn * cz, w, d, 0, 2.4, lin(base))
            b.raw(sgn * cx, sgn * cz, w + 0.9, d + 0.9, 2.55, 2.85, lin(awn))
            b.raw(sgn * cx, sgn * cz, w + 0.5, d + 0.5, 2.4, 2.55, lin('#f1e6d0'))
    stall(-16, -11, 4.6, 2.6, red)
    stall(10, -13, 4.6, 2.6, teal)
    stall(-8, -2, 2.6, 4.6, yellow)
    stall(15, 0, 4.6, 2.6, purple)
    stall(-19, 7, 2.6, 4.6, teal, wood)
    stall(6, 10, 4.6, 2.6, red, wood)
    stall(-4, 15, 4.6, 2.6, yellow)
    b.raw(0, 0, 4.2, 4.2, 0, 2.4, lin('#8a6a45'))
    b.raw(0, 0, 1.4, 1.4, 2.4, 3.4, lin(water))
    b.add(-20, 16, 2.4, 2.4, 2.8, crate)
    b.add(19, 12, 2.4, 2.4, 2.8, crate)
    b.tile(0, 0, 8, 50, '#c69a6a', 0.02)
    b.tile(0, 0, 46, 6, '#c69a6a', 0.02)
    return b

BUILDERS = [build_dockyard, build_steelworks, build_neon_grid, build_citadel, build_pine_outpost, build_orbital, build_bazaar]

# ------------------------------------------------------------------ triangles + grid
FACE_DEFS = [
    ((1, 0, 0), [(1, -1, -1), (1, 1, -1), (1, 1, 1), (1, -1, 1)]),
    ((-1, 0, 0), [(-1, -1, 1), (-1, 1, 1), (-1, 1, -1), (-1, -1, -1)]),
    ((0, 1, 0), [(-1, 1, -1), (-1, 1, 1), (1, 1, 1), (1, 1, -1)]),
    ((0, -1, 0), [(-1, -1, 1), (-1, -1, -1), (1, -1, -1), (1, -1, 1)]),
    ((0, 0, 1), [(1, -1, 1), (1, 1, 1), (-1, 1, 1), (-1, -1, 1)]),
    ((0, 0, -1), [(-1, -1, -1), (-1, 1, -1), (1, 1, -1), (1, -1, -1)]),
]

def box_geometry(boxes, color_scale=1.0):
    """Return (positions, normals, colors, indices) flat arrays for all boxes."""
    pos, nor, col, idx = [], [], [], []
    for (cx, cz, sx, sz, y0, y1, c) in boxes:
        cy = (y0 + y1) / 2
        hx, hy, hz = sx / 2, (y1 - y0) / 2, sz / 2
        for (n, verts) in FACE_DEFS:
            base = len(pos) // 3
            for (vx, vy, vz) in verts:
                pos.extend((cx + vx * hx, cy + vy * hy, cz + vz * hz))
                nor.extend(n)
                col.extend(c)
            idx.extend((base, base + 1, base + 2, base, base + 2, base + 3))
    return (np.array(pos, dtype='<f4'), np.array(nor, dtype='<f4'), np.array(col, dtype='<f4'), np.array(idx, dtype='<u4'))

def box_triangles(boxes):
    tris = []
    for (cx, cz, sx, sz, y0, y1, c) in boxes:
        cy = (y0 + y1) / 2; hx, hy, hz = sx / 2, (y1 - y0) / 2, sz / 2
        for (n, verts) in FACE_DEFS:
            v = [(cx + a * hx, cy + b * hy, cz + d * hz) for (a, b, d) in verts]
            tris.append(((v[0], v[1], v[2]), (v[0], v[2], v[3])))
    return np.array(tris, dtype=float).reshape(-1, 3, 3)

def write_glb(path, pos, nor, col, idx):
    idx = idx.astype('<u4')
    pos_b = pos.tobytes(); nor_b = nor.tobytes(); col_b = col.tobytes(); idx_b = idx.tobytes()
    def pad4(b, fill=b'\x00'):
        return b + fill * ((4 - len(b) % 4) % 4)
    pos_b, nor_b, col_b, idx_b = pad4(pos_b), pad4(nor_b), pad4(col_b), pad4(idx_b)
    buf = b''; views = []
    for data, target in ((pos_b, 34962), (nor_b, 34962), (col_b, 34962), (idx_b, 34963)):
        views.append({'buffer': 0, 'byteOffset': len(buf), 'byteLength': len(data), 'target': target})
        buf += data
    gltf = {
        'asset': {'version': '2.0', 'generator': 'arena-strike extra_maps.py'},
        'scene': 0, 'scenes': [{'nodes': [0]}], 'nodes': [{'mesh': 0, 'name': 'map'}],
        'meshes': [{'name': 'map', 'primitives': [{'attributes': {'POSITION': 0, 'NORMAL': 1, 'COLOR_0': 2}, 'indices': 3, 'material': 0, 'mode': 4}]}],
        'materials': [{'name': 'vertexColor', 'pbrMetallicRoughness': {'baseColorFactor': [1, 1, 1, 1], 'metallicFactor': 0.0, 'roughnessFactor': 0.92}}],
        'buffers': [{'byteLength': len(buf)}],
        'bufferViews': views,
        'accessors': [
            {'bufferView': 0, 'componentType': 5126, 'count': len(pos) // 3, 'type': 'VEC3', 'min': pos.min(axis=0).tolist(), 'max': pos.max(axis=0).tolist()},
            {'bufferView': 1, 'componentType': 5126, 'count': len(nor) // 3, 'type': 'VEC3'},
            {'bufferView': 2, 'componentType': 5126, 'count': len(col) // 3, 'type': 'VEC3'},
            {'bufferView': 3, 'componentType': 5125, 'count': len(idx), 'type': 'SCALAR'},
        ],
    }
    js = pad4(json.dumps(gltf, separators=(',', ':')).encode('utf-8'), b' ')
    binchunk = pad4(buf)
    total = 12 + 8 + len(js) + 8 + len(binchunk)
    with open(path, 'wb') as f:
        f.write(struct.pack('<4sII', b'glTF', 2, total))
        f.write(struct.pack('<II', len(js), 0x4E4F534A)); f.write(js)
        f.write(struct.pack('<II', len(binchunk), 0x004E4942)); f.write(binchunk)

def build_grid_from_tris(tris, minX, minZ, cols, rows, cell=CELL, fine=FINE):
    """Same algorithm as tools/make_maps.py build_grid()."""
    t = tris.copy(); t[:, :, 0] -= minX; t[:, :, 2] -= minZ
    v0, v1, v2 = t[:, 0], t[:, 1], t[:, 2]
    nrm = np.cross(v1 - v0, v2 - v0)
    ln = np.linalg.norm(nrm, axis=1); ln[ln == 0] = 1
    ny = np.abs(nrm[:, 1]) / ln
    fc, fr = cols * 2, rows * 2
    fx = (np.arange(fc) + 0.5) * fine; fz = (np.arange(fr) + 0.5) * fine
    floor_fine = np.full((fr, fc), np.nan); obst_fine = np.zeros((fr, fc), dtype=bool)

    def raster(mask, cb):
        for k in np.nonzero(mask)[0]:
            a, b_, c = v0[k], v1[k], v2[k]
            x0 = int(max(0, math.floor(min(a[0], b_[0], c[0]) / fine - 0.5))); x1 = int(min(fc - 1, math.ceil(max(a[0], b_[0], c[0]) / fine - 0.5)))
            z0 = int(max(0, math.floor(min(a[2], b_[2], c[2]) / fine - 0.5))); z1 = int(min(fr - 1, math.ceil(max(a[2], b_[2], c[2]) / fine - 0.5)))
            if x1 < x0 or z1 < z0: continue
            xs = fx[x0:x1 + 1]; zs = fz[z0:z1 + 1]; gx, gz = np.meshgrid(xs, zs)
            d = (b_[2] - c[2]) * (a[0] - c[0]) + (c[0] - b_[0]) * (a[2] - c[2])
            if abs(d) < 1e-9: continue
            w0 = ((b_[2] - c[2]) * (gx - c[0]) + (c[0] - b_[0]) * (gz - c[2])) / d
            w1 = ((c[2] - a[2]) * (gx - c[0]) + (a[0] - c[0]) * (gz - c[2])) / d
            w2 = 1 - w0 - w1
            ins = (w0 >= -1e-4) & (w1 >= -1e-4) & (w2 >= -1e-4)
            if not ins.any(): continue
            ys = w0 * a[1] + w1 * b_[1] + w2 * c[1]
            cb(k, x0, z0, ins, ys)

    def cb_floor(k, x0, z0, ins, ys):
        sub = floor_fine[z0:z0 + ins.shape[0], x0:x0 + ins.shape[1]]
        cand = ins & (ys <= 6.5) & (ys > -6)
        upd = cand & (np.isnan(sub) | (ys > sub)); sub[upd] = ys[upd]
    raster(ny > 0.35, cb_floor)

    def cb_obst(k, x0, z0, ins, ys):
        sub = floor_fine[z0:z0 + ins.shape[0], x0:x0 + ins.shape[1]]
        g = np.where(np.isnan(sub), 0.0, sub); lo = ys - g
        hit = ins & (lo > 0.45) & (lo < 1.85)
        obst_fine[z0:z0 + ins.shape[0], x0:x0 + ins.shape[1]] |= hit
    ymin = np.min(t[:, :, 1], axis=1); ymax = np.max(t[:, :, 1], axis=1)
    raster((ny <= 0.6) & (ymax > 0.5) & (ymin < 2.5), cb_obst)

    fl = floor_fine.reshape(rows, 2, cols, 2)
    valid = ~np.isnan(fl); any_valid = valid.any(axis=(1, 3))
    flf = np.where(valid, fl, np.nan)
    with np.errstate(all='ignore'):
        med = np.nanmedian(flf.transpose(0, 2, 1, 3).reshape(rows, cols, 4), axis=2)
    floor = np.where(any_valid, np.round(np.nan_to_num(med, nan=0.0) / 0.05) * 0.05, np.nan)
    ob = obst_fine.reshape(rows, 2, cols, 2).any(axis=(1, 3))
    return floor, ob | ~any_valid

def make_map_data(b):
    s = 1.0
    pos, nor, col, idx = box_geometry(b.boxes)
    tris = box_triangles(b.boxes)
    mn = tris.reshape(-1, 3).min(axis=0); mx = tris.reshape(-1, 3).max(axis=0)
    minX = math.floor(mn[0] / CELL) * CELL - CELL; minZ = math.floor(mn[2] / CELL) * CELL - CELL
    maxX = math.ceil(mx[0] / CELL) * CELL + CELL; maxZ = math.ceil(mx[2] / CELL) * CELL + CELL
    cols = int(round((maxX - minX) / CELL)); rows = int(round((maxZ - minZ) / CELL))
    floor, blocked = build_grid_from_tris(tris, minX, minZ, cols, rows)

    # ---- nav / spawns (same rules as finalize_maps.py)
    rng = random.Random(7 + len(b.id))
    ax0, ax1 = -b.W / 2 + 1.5, b.W / 2 - 1.5
    az0, az1 = -b.D / 2 + 1.5, b.D / 2 - 1.5
    cc = minX + (np.arange(cols) + 0.5) * CELL; cz = minZ + (np.arange(rows) + 0.5) * CELL
    in_arena = ((cc >= ax0) & (cc <= ax1))[None, :] & ((cz >= az0) & (cz <= az1))[:, None]
    free = ~blocked & in_arena
    gl = float(np.median(floor[free]))
    nav = free & (np.abs(floor - gl) <= 0.3)
    # largest connected component
    comp = np.zeros_like(nav, dtype=np.int32); cid = 0; best = (0, 0)
    for r in range(rows):
        for c in range(cols):
            if nav[r, c] and comp[r, c] == 0:
                cid += 1; q = deque([(r, c)]); comp[r, c] = cid; n = 0
                while q:
                    rr, c2 = q.popleft(); n += 1
                    for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                        r2, c3 = rr + dr, c2 + dc
                        if 0 <= r2 < rows and 0 <= c3 < cols and nav[r2, c3] and comp[r2, c3] == 0:
                            comp[r2, c3] = cid; q.append((r2, c3))
                if n > best[0]: best = (n, cid)
    nav = comp == best[1]
    spawns = {}
    for team, zz0, zz1 in (('a', -b.D / 2 + 1, -b.D / 2 + 8.5), ('b', b.D / 2 - 8.5, b.D / 2 - 1)):
        xs = (cc >= -b.W / 2 + 2) & (cc <= b.W / 2 - 2); zs = (cz >= zz0) & (cz <= zz1)
        cand = [(int(r), int(c)) for r, c in np.argwhere(nav & zs[:, None] & xs[None, :])]
        rng.shuffle(cand)
        chosen = []
        for r, c in cand:
            if all((r - rr) ** 2 + (c - c2) ** 2 >= 9 for rr, c2 in chosen): chosen.append((r, c))
            if len(chosen) >= N_SPAWNS: break
        sp = []
        for r, c in chosen:
            x = float(minX + (c + 0.5) * CELL); z = float(minZ + (r + 0.5) * CELL)
            yaw = float(np.arctan2(-x, -z))
            sp.append([round(x, 2), round(float(floor[r, c] + (0.0 if abs(floor[r, c] - gl) < 0.06 else 0.0)), 2), round(z, 2), round(yaw, 2)])
        spawns[team] = sp
        if len(sp) < 10:
            raise SystemExit(f'{b.id}: too few spawns for {team}: {len(sp)}')
    fl_cm = np.round(np.nan_to_num(floor, nan=0.0) * 100).astype('<i2')
    d = dict(
        id=b.id, name=b.id, desc='', minX=minX, minZ=minZ, cell=CELL, cols=cols, rows=rows,
        floorB64=base64.b64encode(fl_cm.tobytes()).decode(),
        blocked=[''.join('1' if v else '0' for v in row) for row in blocked],
        nav=[''.join('1' if v else '0' for v in row) for row in nav],
        ground=round(gl, 2), spawns=spawns,
    )
    info = dict(nav=int(nav.sum()), spawnA=len(spawns['a']), spawnB=len(spawns['b']), cols=cols, rows=rows, gl=gl, glbBytes=len(pos) * 4 * 3 + len(idx) * 4, glbVerts=len(pos) // 3)
    return d, (pos, nor, col, idx), info

def main():
    os.makedirs(OUT_GLB, exist_ok=True)
    data = json.load(open(MAPDATA, encoding='utf-8'))
    for fn in BUILDERS:
        b = fn(); b.validate()
        d, geo, info = make_map_data(b)
        path = os.path.join(OUT_GLB, b.id + '.glb')
        write_glb(path, *geo)
        data[b.id] = d
        print(f"{b.id:14s} {b.W}x{b.D} grid {info['cols']}x{info['rows']} nav={info['nav']} spawns A/B={info['spawnA']}/{info['spawnB']} ground={info['gl']:.2f} glb={os.path.getsize(path) // 1024}KB")
    json.dump(data, open(MAPDATA, 'w', encoding='utf-8'), separators=(',', ':'))
    print('wrote', MAPDATA, os.path.getsize(MAPDATA), 'bytes; maps:', len(data))

if __name__ == '__main__':
    main()
