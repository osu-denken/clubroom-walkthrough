"""ズボンと袴ズボンを脚の動きに沿わせ、後ろ髪が当たる体の球を作る。

頂点をまとめ終えた書き出し直前の部品（join の結果）を受け取る。ズボンと袴ズボンは値を置き換える。
"""

from collections import defaultdict

import numpy as np
from wardrobe import ease


def welded(part):
    """同じ位置の頂点をまとめる。UVの継ぎ目が裂けないようにする。"""
    place = part['position'].astype(float)
    _, first, group = np.unique(np.floor(place * 5000 + 0.5), axis=0, return_index=True, return_inverse=True)
    group = group.reshape(-1)
    return place, place[first], group, group[part['indices'].reshape(-1, 3)]


def share_of(part, bone):
    return np.where(part['joints'] == bone, part['weights'], 0).sum(1) / 255


def set_weights(part, i, pairs):
    """割合の大きい4本までの骨を、合計255で書き込む。"""
    pairs = sorted([*pairs, *[(0, 0)] * 4], key=lambda p: -p[1])[:4]
    total = sum(v for _, v in pairs)
    levels = [int(v / total * 255 + 0.5) for _, v in pairs]
    levels[0] += 255 - sum(levels)
    part['joints'][i] = [b if v else 0 for (b, _), v in zip(pairs, levels)]
    part['weights'][i] = levels


def spread(points, triangles, fixed):
    """決めた値（nan 以外）の間を、面の上で滑らかにつなぐ。"""
    matrix = np.zeros((len(points),) * 2)
    for t in triangles:
        if len(set(t)) < 3:
            continue
        for a, b, c in (t, np.roll(t, -1), np.roll(t, -2)):
            u, v = points[a] - points[c], points[b] - points[c]
            tie = np.clip(u @ v / max(np.linalg.norm(np.cross(u, v)), 1e-9), 0.05, 5) / 2
            matrix[a, b] += tie
            matrix[b, a] += tie
    free = np.isnan(fixed)
    out = np.where(free, 0, fixed)
    laplacian = np.diag(matrix.sum(1)) - matrix
    out[free] = np.linalg.solve(laplacian[np.ix_(free, free)], matrix[np.ix_(free, ~free)] @ out[~free])
    return out


def fit_shorts(part, index):
    """裾は太もも、腰まわりは腰に付け、間を滑らかにつなぐ。股の線は前後へ向かって丸く持ち上げる。"""
    place, points, group, triangles = welded(part)
    x, y, z = points.T
    hem = (y < 0.492) | ((y < 0.515) & (abs(x) > 0.045))
    legs = [spread(points, triangles, np.where(hem, x * side > 0, np.where(y > 0.645, 0, np.nan))) for side in (-1, 1)]

    depth = (z - 0.082) / np.where(z < 0.082, 0.095, 0.09)
    middle = np.maximum(0, 1 - (x / 0.06) ** 2) ** 1.5
    low = np.maximum(0, 1 - np.maximum(0, y - 0.505) / 0.075)
    amount = np.where(y < 0.5, 0, middle * low * np.minimum(1, abs(depth)) ** 2.2)
    after = points + np.stack([0 * x, 0.03 * amount, -np.sign(depth) * 0.016 * amount], 1)
    moved = np.linalg.norm(after - points, axis=1) > 1e-4
    normal = np.zeros_like(after)
    a, b, c = after[triangles].transpose(1, 0, 2)
    face = np.cross(b - a, c - a)
    for k in range(3):
        np.add.at(normal, triangles[:, k], face)
    normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-12)
    pick = moved[group]
    part['position'] = np.where(pick[:, None], after[group], place).astype(np.float32)
    part['normal'] = np.where(pick[:, None], normal[group], part['normal']).astype(np.float32)

    spine = np.zeros(len(points))
    spine[group] = share_of(part, index['Spine'])
    for i, g in enumerate(group):
        left, right = legs[0][g], legs[1][g]
        rest = 1 - min(1, left + right)
        upper = min(1, spine[g]) * rest
        set_weights(part, i, [(index['Hips'], rest - upper), (index['LeftUpperLeg'], left), (index['RightUpperLeg'], right), (index['Spine'], upper)])


def body_of(points, triangles):
    """裾を含む、つながった面の頂点。"""
    label = np.arange(len(points))
    while True:
        lowest = label.copy()
        for k in range(3):
            np.minimum.at(lowest, triangles[:, k], label[triangles].min(1))
        if (lowest == label).all():
            return label == label[np.argmax(points[:, 1] < 0.215)]
        label = lowest


def fit_hakama(part, index, names):
    """左右の脚の布を離し、太ももとすねに付ける。スカートの骨には付けない。"""
    place, points, group, triangles = welded(part)
    body = body_of(points, triangles)
    rows = defaultdict(lambda: 1.0)
    split = body & (points[:, 1] < 0.47)
    for x, y, _ in points[split]:
        rows[f'{y:.3f}'] = min(rows[f'{y:.3f}'], abs(x))
    after = points.copy()
    for i in np.nonzero(split)[0]:
        x, y, z = points[i]
        far, inner = abs(x), rows[f'{y:.3f}']
        gap = 0.0015 + 0.0105 * min(1, (0.47 - y) / 0.24)
        if far < 0.056 and -0.055 < z < 0.18:
            far = gap + 0.2 * (far - inner)
        else:
            far -= (inner - gap) * (1 - ease(far, inner, 0.11))
        after[i, 0] = np.sign(x) * far
    part['position'] = np.where(body[group][:, None], after[group], place).astype(np.float32)

    hips, spine = share_of(part, index['Hips']), share_of(part, index['Spine'])
    for i, (x, y, z) in enumerate(place):
        if not body[group[i]]:
            old = [(int(b), int(w)) for b, w in zip(part['joints'][i], part['weights'][i]) if w]
            if any(names[b].startswith('Skirt') for b, _ in old):
                total = defaultdict(int)
                for b, w in old:
                    total[index['Hips'] if names[b].startswith('Skirt') else b] += w
                set_weights(part, i, list(total.items()))
            continue
        # 前側は腰の割合を残し、脚を上げたときに布が太ももへ落ちるようにする
        front = ease(-z, -0.11, 0.07)
        most = 1 - front * (0.24 if y > 0.42 else 0.24 - 0.09 * ease(-y, -0.42, -0.32))
        leg = min(1 - ease(y, 0.42, 0.63), most * (1 - 0.3 * ease(y, 0.5, 0.63)))
        shin = 1 - ease(y, 0.3, 0.4)
        thigh = leg * (1 - shin)
        rest = max(0, 1 - shin - thigh)
        # 股の上は左右を混ぜる
        blend = ease(y, 0.42, 0.485)
        right = blend * ease(x, -0.055, 0.055) + (1 - blend) * (x > 0)
        upper = min(rest, spine[i] / max(0.001, spine[i] + hips[i]) * rest * ease(y, 0.5, 0.62))
        set_weights(part, i, [
            (index['RightUpperLeg'], thigh * right), (index['LeftUpperLeg'], thigh * (1 - right)),
            (index['RightLowerLeg'], shin * right), (index['LeftLowerLeg'], shin * (1 - right)),
            (index['Hips'], rest - upper), (index['Spine'], upper),
        ])


def body_spheres(jacket, skirt, position, index, names):
    """上着とスカートの表面に沿う球。骨の名前ごとに、骨からの位置（z は手前が正）と半径を返す。"""
    pad = 0.012

    def cloth(part, *bones):
        main = part['joints'][np.arange(len(part['joints'])), part['weights'].argmax(1)]
        return part['position'].astype(float)[[any(b in names[j] for b in bones) for j in main]]

    def rank(values, share):
        return np.sort(values)[min(len(values) - 1, int(len(values) * share))]

    found = defaultdict(list)

    def add(bone, center, radius):
        offset = (center - position[index[bone]]) * (1, 1, -1)
        found[bone].append((*(round(float(v), 4) for v in offset), round(float(radius), 4)))

    torso = cloth(jacket, 'Hips', 'Spine', 'Chest', 'Shoulder', 'Neck')
    lower = np.concatenate([skirt['position'].astype(float), torso])
    for x in (-0.075, 0, 0.075):
        for bone, points, heights, radius in (
            ('Chest', torso, (0.885, 0.835, 0.785), 0.085),
            ('Spine', torso, (0.73, 0.685), 0.085),
            ('Hips', lower, (0.63, 0.575), 0.1),
        ):
            for y in heights:
                near = points[(abs(points[:, 0] - x) < 0.045) & (abs(points[:, 1] - y) < 0.03) & (points[:, 2] > 0.08)]
                if len(near):
                    add(bone, np.array([x, y, rank(near[:, 2], 0.95) - radius + pad]), radius)
    sleeve = cloth(jacket, 'Arm', 'Hand', 'Shoulder')
    for side in ('Left', 'Right'):
        for bone, end in (('UpperArm', 'LowerArm'), ('LowerArm', 'Hand')):
            start, stop = (position[index[side + b]].astype(float) for b in (bone, end))
            for t in (0.1, 0.5, 0.9):
                x = start[0] + (stop[0] - start[0]) * t
                near = sleeve[(sleeve[:, 0] * start[0] > 0) & (abs(sleeve[:, 0] - x) < 0.022)]
                if len(near) < 6:
                    continue
                low, high = (np.array([rank(near[:, k], s) for k in (1, 2)]) for s in (0.04, 0.96))
                add(side + bone, np.array([x, *(low + high) / 2]), (high - low).max() / 2 + pad)
    return found
