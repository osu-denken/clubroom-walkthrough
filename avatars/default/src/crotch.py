"""下着と半ズボンの股・裾の隙間をなくす。

股の縫い目を下げて脚の間を埋め、裾を太ももの太さに合わせ、腰の肌の開いた縁を面で塞ぐ。
頂点をまとめ終えた書き出し直前の部品（join の結果）を受け取り、値を置き換える。
"""

from collections import defaultdict

import numpy as np
from wardrobe import ease

# seam の高さの縫い目を to まで下げる（low より下は動かさない）。裾は、fit の範囲で肌から clear だけ離す。
# measure は、太ももの太さを測る高さ
GARMENTS = {
    'Briefs': {'seam': 0.550, 'to': 0.525, 'low': 0.516, 'measure': 0.5025, 'fit': (0.522, 0.548), 'clear': 0.0025},
    'Shorts': {'seam': 0.550, 'to': 0.512, 'low': 0.499, 'measure': 0.4775, 'fit': (0.488, 0.535), 'clear': 0.004},
}
# 太ももの中心（左右の位置と前後の位置）
THIGH = 0.0805, 0.075
EDGES = (0, 1), (1, 2), (2, 0)


def key(point):
    return tuple(np.round(point * 1e5).astype(int))


def open_edges(points, triangles):
    """1つの面だけが使う辺。同じ位置の頂点は、同じ頂点とみなす。"""
    edges = defaultdict(list)
    for t in triangles:
        for i, j in EDGES:
            a, b = key(points[t[i]]), key(points[t[j]])
            if a != b:
                edges[tuple(sorted((a, b)))].append((t[i], t[j]))
    return {k: v[0] for k, v in edges.items() if len(v) == 1}


def rings(points, triangles):
    """面の向きによらず、開いた縁をたどる。"""
    near, vertex = defaultdict(set), {}
    for (a, b), pair in open_edges(points, triangles).items():
        near[a].add(b)
        near[b].add(a)
        for i in pair:
            vertex[key(points[i])] = i
    found = []
    while any(near.values()):
        path = [next(k for k in near if near[k])]
        while near[path[-1]]:
            a = path[-1]
            b = next(iter(near[a]))
            near[a].discard(b)
            near[b].discard(a)
            if b in path:
                i = path.index(b)
                found.append([vertex[k] for k in path[i:]])
                path = path[:i + 1]
            else:
                path.append(b)
        if len(path) > 2:
            found.append([vertex[k] for k in path])
    return found


def full_weights(part, bones):
    out = np.zeros((len(part['position']), bones))
    share = part['weights'] / part['weights'].sum(1, keepdims=True, dtype=float)
    for k in range(4):
        np.add.at(out, (np.arange(len(out)), part['joints'][:, k].astype(int)), share[:, k])
    return out


def outline(faces, height, side, center, angles):
    """体を水平に切った断面の、center からの距離。"""
    ray = np.stack([np.cos(angles), np.sin(angles)], 1)
    out = np.zeros(len(angles))
    for t in faces:
        if t[:, 0].mean() * side <= 0 or not t[:, 1].min() < height < t[:, 1].max():
            continue
        cut = []
        for a, b in ((t[i], t[j]) for i, j in EDGES):
            if (a[1] - height) * (b[1] - height) < 0:
                cut.append((a + (b - a) * (height - a[1]) / (b[1] - a[1]))[[0, 2]] - center)
        if len(cut) < 2:
            continue
        a, along = cut[0], cut[1] - cut[0]
        cross = ray[:, 0] * along[1] - ray[:, 1] * along[0]
        cross = np.where(abs(cross) < 1e-12, 1e-12, cross)
        far = (a[0] * along[1] - a[1] * along[0]) / cross
        at = (a[0] * ray[:, 1] - a[1] * ray[:, 0]) / cross
        hit = (at >= -1e-6) & (at <= 1 + 1e-6) & (far > 0)
        out[hit] = np.maximum(out[hit], far[hit])
    return out


def fit(name, part, faces, skin, skin_weights):
    spec = GARMENTS[name]
    before = part['position'].astype(float)
    triangles = part['indices'].reshape(-1, 3)
    after, y = before.copy(), before[:, 1]
    # 股の縫い目を下げ、左右の脚の間を埋める
    middle = 1 - ease(abs(before[:, 0]), 0.012, 0.062)
    lowered = np.interp(y, [0, spec['low'], spec['seam'], 0.60, 2], [0, spec['low'], spec['to'], 0.60, 2])
    after[:, 1] = y + (lowered - y) * middle
    # 裾を太ももに合わせる
    low, high = spec['fit']
    amount = ease(-y, -high, -low)
    angles = np.linspace(-np.pi, np.pi, 145)
    hem = np.unique([i for pair in open_edges(before, triangles).values() for i in pair])
    hem = hem[before[hem, 1] < 0.52]
    for side in (-1, 1):
        center = np.array([side * THIGH[0], THIGH[1]])
        edge = before[hem[before[hem, 0] * side > 0]][:, [0, 2]] - center
        assert len(edge), f'{name} の裾が見つからない'
        angle = np.arctan2(edge[:, 1], edge[:, 0])
        order = np.argsort(angle)
        cloth = np.interp(angles, angle[order], np.hypot(*edge.T)[order], period=2 * np.pi)
        thigh = outline(faces, spec['measure'], side, center, angles)
        assert (thigh > 0).all(), f'{name} の裾の高さに太ももの断面がない'
        pick = before[:, 0] * side > 1e-4
        spoke = before[pick][:, [0, 2]] - center
        gap = np.interp(np.arctan2(spoke[:, 1], spoke[:, 0]), angles, cloth - thigh - spec['clear'], period=2 * np.pi)
        after[np.ix_(pick, [0, 2])] = center + spoke * (1 - gap * amount[pick] / np.hypot(*spoke.T))[:, None]
    # 裾の骨の重みを肌に揃える
    moved = amount > 0
    weights = full_weights(part, skin_weights.shape[1])
    for i in np.nonzero(moved)[0]:
        same = np.nonzero(skin[:, 0] * after[i, 0] > 0)[0]
        distance = np.linalg.norm(skin[same] - after[i], axis=1)
        pick = np.argsort(distance)[:6]
        share = 1 / (distance[pick] + 0.004) ** 2
        weights[i] = (1 - amount[i]) * weights[i] + amount[i] * (skin_weights[same[pick]] * share[:, None]).sum(0) / share.sum()
    joints = np.argsort(-weights, 1)[:, :4]
    top = np.take_along_axis(weights, joints, 1)
    level = np.floor(top / top.sum(1, keepdims=True) * 255 + 0.5)
    level[:, 0] += 255 - level.sum(1)
    joints[level == 0] = 0
    part['joints'][moved], part['weights'][moved] = joints[moved], level[moved]
    # 元の折り目を保って法線を作り直す
    corner = [(key(p), tuple(np.round(n, 1) + 0.0)) for p, n in zip(before, part['normal'])]
    total = defaultdict(lambda: np.zeros(3))
    for t in triangles:
        face = np.cross(after[t[1]] - after[t[0]], after[t[2]] - after[t[0]])
        for i in t:
            total[corner[i]] += face
    for i in np.nonzero((abs(after - before).max(1) > 1e-7) | moved)[0]:
        length = np.linalg.norm(total[corner[i]])
        if length > 1e-12:
            part['normal'][i] = total[corner[i]] / length
    part['position'] = after.astype(np.float32)


def close(part):
    """腰の肌の、股の開いた縁を面で塞ぐ。"""
    points, added = part['position'], []
    for ring in rings(points, part['indices'].reshape(-1, 3)):
        if points[ring, 1].min() <= 0.54 or points[ring, 1].max() >= 0.60:
            continue
        ring = ring[::-1]
        while len(ring) > 2:
            i = min(range(len(ring)), key=lambda i: np.linalg.norm(points[ring[i - 1]] - points[ring[(i + 1) % len(ring)]]))
            added += [ring[i - 1], ring[i], ring[(i + 1) % len(ring)]]
            ring.pop(i)
    assert added, '腰の肌に、塞ぐ縁が見つからない'
    part['indices'] = np.concatenate([part['indices'], added])


def close_crotch(built):
    for name in ('Pelvis', 'Legs', *GARMENTS):
        for k in ('position', 'normal'):
            built[name][k] = built[name][k].astype(np.float32)
    body = [built['Pelvis'], built['Legs']]
    skin = np.concatenate([p['position'] for p in body])
    faces = np.concatenate([p['position'][p['indices'].reshape(-1, 3)] for p in body])
    bones = max(int(built[n]['joints'].max()) for n in ('Pelvis', 'Legs', *GARMENTS)) + 1
    skin_weights = np.concatenate([full_weights(p, bones) for p in body])
    for name in GARMENTS:
        fit(name, built[name], faces, skin, skin_weights)
    close(built['Pelvis'])
