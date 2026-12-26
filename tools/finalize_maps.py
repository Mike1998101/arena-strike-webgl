"""Add nav grid + team spawn points to work/mapgrids.json -> shared/mapdata.json"""
import json, os, random, base64, struct
import numpy as np

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
grids = json.load(open(os.path.join(ROOT, 'work', 'mapgrids.json')))

ZONES = {
    'snow_fort': dict(arena=(-24, 24, -27, 27), a=(-18, 18, -26, -18), b=(-18, 18, 18, 26)),
    'old_town': dict(arena=(-29, 32, -31, 31), a=(-27, 30, -30, -22), b=(-27, 30, 22, 30)),
    'desert_arena': dict(arena=(-24, 25, -30, 0), a=(-24, -12, -29, -2), b=(12, 24, -29, -2)),
}
N_SPAWNS = 18


def main():
    rng = random.Random(7)
    out = {}
    for mid, g in grids.items():
        cols, rows, cell = g['cols'], g['rows'], g['cell']
        minX, minZ = g['minX'], g['minZ']
        floor = np.array(g['floor'], dtype=np.int16) / 100.0
        floor = floor.reshape(rows, cols)
        blocked = np.array([[c == '1' for c in row] for row in g['blocked']], dtype=bool)
        ax0, ax1, az0, az1 = ZONES[mid]['arena']
        cc = minX + (np.arange(cols) + 0.5) * cell
        cz = minZ + (np.arange(rows) + 0.5) * cell
        in_arena = ((cc >= ax0) & (cc <= ax1))[None, :] & ((cz >= az0) & (cz <= az1))[:, None]
        free = ~blocked & in_arena
        # ground level = median floor of free cells in arena
        gl = float(np.median(floor[free]))
        nav = free & (np.abs(floor - gl) <= 0.3)
        # erode nav by 1 cell so bots don't hug walls (optional: keep, path uses radius)
        print('==', mid, 'ground level', gl, 'nav cells', int(nav.sum()))
        # keep only the largest connected component of nav
        from collections import deque
        comp = np.zeros_like(nav, dtype=np.int32); cid = 0; best = (0, 0)
        for r in range(rows):
            for c in range(cols):
                if nav[r, c] and comp[r, c] == 0:
                    cid += 1; q = deque([(r, c)]); comp[r, c] = cid; n = 0
                    while q:
                        rr, cc2 = q.popleft(); n += 1
                        for dr, dc in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                            r2, c2 = rr + dr, cc2 + dc
                            if 0 <= r2 < rows and 0 <= c2 < cols and nav[r2, c2] and comp[r2, c2] == 0:
                                comp[r2, c2] = cid; q.append((r2, c2))
                    if n > best[0]:
                        best = (n, cid)
        nav = comp == best[1]
        print('   nav main comp cells', int(nav.sum()))
        spawns = {}
        for team in ('a', 'b'):
            x0, x1, z0, z1 = ZONES[mid][team]
            xs = (cc >= x0) & (cc <= x1); zs = (cz >= z0) & (cz <= z1)
            cand = np.argwhere(nav & zs[:, None] & xs[None, :])
            rng.shuffle([tuple(x) for x in cand.tolist()]) if False else None
            cand = [tuple(int(v) for v in row) for row in cand]
            rng.shuffle(cand)
            # pick spread-out points
            chosen = []
            for r, c in cand:
                if all((r - rr) ** 2 + (c - c2) ** 2 >= 9 for rr, c2 in chosen):
                    chosen.append((r, c))
                if len(chosen) >= N_SPAWNS:
                    break
            if len(chosen) < 8:
                print('   WARN few spawns for', team, len(chosen))
            sp = []
            for r, c in chosen:
                x = float(minX + (c + 0.5) * cell); z = float(minZ + (r + 0.5) * cell)
                yaw = float(np.arctan2(-x, -z))  # face map centre
                sp.append([round(x, 2), round(float(floor[r, c]), 2), round(z, 2), round(yaw, 2)])
            spawns[team] = sp
            sx = [p[0] for p in sp]; sz = [p[2] for p in sp]
            print('   spawn', team, len(sp), 'x %.0f..%.0f z %.0f..%.0f' % (min(sx), max(sx), min(sz), max(sz)))
        # pack floor as int16 cm
        fl_cm = np.round(floor * 100).astype('<i2')
        out[mid] = dict(
            id=mid, name=g['name'], desc=g['desc'],
            minX=minX, minZ=minZ, cell=cell, cols=cols, rows=rows,
            floorB64=base64.b64encode(fl_cm.tobytes()).decode(),
            blocked=g['blocked'],
            nav=[''.join('1' if v else '0' for v in row) for row in nav],
            ground=round(gl, 2),
            spawns=spawns,
        )
    json.dump(out, open(os.path.join(ROOT, 'shared', 'mapdata.json'), 'w'), separators=(',', ':'))
    print('wrote shared/mapdata.json', os.path.getsize(os.path.join(ROOT, 'shared', 'mapdata.json')), 'bytes')


if __name__ == '__main__':
    main()
