"""Inspect a map GLB: print mesh pieces with world-space AABB (glTF Y-up coordinates)."""
import json, struct, sys, os
import numpy as np


def load_glb(path):
    with open(path, 'rb') as f:
        data = f.read()
    magic, ver, length = struct.unpack_from('<4sII', data, 0)
    assert magic == b'glTF'
    off = 12
    j = None; bin_chunk = None
    while off < length:
        clen, ctype = struct.unpack_from('<II', data, off); off += 8
        chunk = data[off:off + clen]; off += clen
        if ctype == 0x4E4F534A:
            j = json.loads(chunk)
        elif ctype == 0x004E4942:
            bin_chunk = chunk
    return j, bin_chunk


def node_matrix(n):
    if 'matrix' in n:
        return np.array(n['matrix'], dtype=float).reshape(4, 4).T
    m = np.eye(4)
    if 'scale' in n:
        m = np.diag(list(n['scale']) + [1.0]) @ m
    if 'rotation' in n:
        x, y, z, w = n['rotation']
        r = np.array([
            [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 0],
            [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 0],
            [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), 0],
            [0, 0, 0, 1]], dtype=float)
        m = r @ m
    if 'translation' in n:
        t = np.eye(4); t[:3, 3] = n['translation']; m = t @ m
    return m


def world_matrices(j):
    nodes = j.get('nodes', [])
    parent = {}
    for i, n in enumerate(nodes):
        for c in n.get('children', []):
            parent[c] = i
    cache = {}

    def wm(i):
        if i in cache:
            return cache[i]
        m = node_matrix(nodes[i])
        if i in parent:
            m = wm(parent[i]) @ m
        cache[i] = m
        return m
    for i in range(len(nodes)):
        wm(i)
    return cache


def pieces(path):
    j, b = load_glb(path)
    wms = world_matrices(j)
    nodes = j.get('nodes', [])
    acc = j.get('accessors', [])
    out = []
    for i, n in enumerate(nodes):
        if 'mesh' not in n:
            continue
        mesh = j['meshes'][n['mesh']]
        mn = np.array([1e30] * 3); mx = np.array([-1e30] * 3)
        tris = 0
        for pr in mesh['primitives']:
            a = acc[pr['attributes']['POSITION']]
            lo, hi = np.array(a['min']), np.array(a['max'])
            cs = np.array([[x, y, z, 1.0] for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])])
            w = (wms[i] @ cs.T).T[:, :3]
            mn = np.minimum(mn, w.min(axis=0)); mx = np.maximum(mx, w.max(axis=0))
            if 'indices' in pr:
                tris += acc[pr['indices']]['count'] // 3
            elif 'POSITION' in pr['attributes']:
                tris += a['count'] // 3
        out.append({'name': n.get('name', '?'), 'min': mn, 'max': mx, 'tris': tris, 'node': i})
    return out


if __name__ == '__main__':
    for p in sys.argv[1:]:
        pcs = pieces(p)
        print('==', os.path.basename(os.path.dirname(p)), len(pcs), 'pieces')
        if '--list' in sys.argv:
            continue
        # size histogram
        big = []
        for pc in pcs:
            d = pc['max'] - pc['min']
            big.append((d[0] * d[2], d[1], pc))
        big.sort(key=lambda t: -t[0])
        for foot, h, pc in big[:10]:
            print('  %-28s foot %6.1f h %5.2f  min(%.1f,%.1f,%.1f) max(%.1f,%.1f,%.1f)' % (pc['name'][:28], foot, h, *pc['min'], *pc['max']))
        hs = sorted(pc['max'][1] - pc['min'][1] for pc in pcs)
        print('  height pct: 10%%=%.2f 50%%=%.2f 75%%=%.2f 90%%=%.2f max=%.2f' % tuple(np.percentile(hs, [10, 50, 75, 90, 100])))
