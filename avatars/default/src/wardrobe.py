"""標準アバターの体に合わせて作る追加の衣装（和服とメイド服）。

布は格子状の面として作り、ひだや絞りの陰影を頂点ごとの明るさで持たせる。
明るさは、色ごとに暗い色から明るい色へ変わる帯の画像（パレット）の位置に置き換える。
座標は、x が左右（負がアバターの左）、y が高さ、z が前後（負が手前）。
"""

import numpy as np

PI = np.pi


def ease(x, low, high):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


def bind(points, source, near=6):
    """近い頂点の骨の重みを、距離に応じて混ぜて写す。"""
    joints, weights = source['joints'].astype(int), source['weights'].astype(float)
    out_joints, out_weights = np.zeros((len(points), 4), int), np.zeros((len(points), 4))
    for start in range(0, len(points), 512):
        part = points[start:start + 512]
        distance = ((part[:, None] - source['position'][None]) ** 2).sum(2)
        pick = np.argpartition(distance, near, axis=1)[:, :near]
        share = 1 / (np.take_along_axis(distance, pick, 1) + 1e-5)
        full = np.zeros((len(part), joints.max() + 1))
        rows = np.broadcast_to(np.arange(len(part))[:, None, None], (*pick.shape, 4))
        np.add.at(full, (rows, joints[pick]), weights[pick] * share[..., None])
        top = np.argsort(-full, axis=1)[:, :4]
        value = np.take_along_axis(full, top, 1)
        out_joints[start:start + 512] = top
        out_weights[start:start + 512] = value / value.sum(1, keepdims=True)
    return out_joints, out_weights


def mix(sources):
    """骨の重みを、頂点ごとの割合で混ぜる。sources: ((骨, 重み), 割合) の並び。"""
    count = max(int(joints.max()) for (joints, _), _ in sources) + 1
    full = np.zeros((len(sources[0][1]), count))
    rows = np.arange(len(full))[:, None]
    for (joints, weights), share in sources:
        np.add.at(full, (rows, joints.astype(int)), weights * share[:, None])
    top = np.argsort(-full, axis=1)[:, :4]
    value = np.take_along_axis(full, top, 1)
    return top, value / value.sum(1, keepdims=True)


def cloth(position, color, shade, source, query=None, closed=False, outward=None):
    """格子に並んだ点（行, 列, 3）から布を作る。outward は、表にする向き。"""
    rows, cols = position.shape[:2]
    if closed:
        wrapped = np.concatenate([position[:, -2:-1], position, position[:, 1:2]], 1)
        across = np.gradient(wrapped, axis=1)[:, 1:-1]
    else:
        across = np.gradient(position, axis=1)
    normal = unit(np.cross(np.gradient(position, axis=0), across))
    grid = np.arange(rows * cols).reshape(rows, cols)
    a, b, c, d = grid[:-1, :-1], grid[1:, :-1], grid[1:, 1:], grid[:-1, 1:]
    triangles = np.stack([a, b, c, a, c, d], -1).reshape(-1, 3)
    if outward is not None and (normal * outward).sum() < 0:
        normal, triangles = -normal, triangles[:, ::-1]
    if outward is not None:
        # 列が1点に集まる先端では向きが決まらないため、外向きで補う
        lost = np.linalg.norm(normal, axis=-1) < 0.5
        normal[lost] = unit(np.broadcast_to(outward, normal.shape)[lost])
    points = position.reshape(-1, 3)
    joints, weights = source if isinstance(source, tuple) else bind(points if query is None else query.reshape(-1, 3), source)
    if len(joints) == 1:
        joints, weights = np.repeat(joints, len(points), 0), np.repeat(weights, len(points), 0)
    shade = np.clip(np.broadcast_to(shade, (rows, cols)), 0, 1).ravel()
    return {'position': points, 'normal': normal.reshape(-1, 3), 'color': np.full(len(points), color), 'shade': shade,
            'joints': joints, 'weights': weights, 'indices': triangles}


def ruffle(seam, out, lift, width, waves, color, source, rows=5, depth=0.3, query=None):
    """縫い目 seam から out の向きへ広がるフリル。端へ向かうほど大きく波打ち、縁は小さな半円の連なりになる。"""
    length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(seam, axis=0), axis=1))])
    cols = waves * 8 + 1
    u = np.linspace(0, 1, cols)
    at = u * length[-1]

    def sample(v):
        return np.stack([np.interp(at, length, v[:, k]) for k in range(3)], 1)

    query = None if query is None else sample(query)
    width = np.interp(at, length, np.broadcast_to(width, length.shape))
    seam, out, lift = sample(seam), unit(sample(out)), unit(sample(lift))
    phase = 2 * PI * waves * u
    t = np.linspace(0, 1, rows)[:, None]
    reach = width * t * (1 + 0.1 * t**4 * np.cos(2 * phase))
    position = seam + out * reach[..., None] + lift * (width * depth * t**1.2 * np.sin(phase))[..., None]
    shade = 0.72 + 0.28 * np.sin(phase) * t**0.5 - 0.5 * (1 - t) ** 2 - 0.12 * (t == 1)
    return cloth(position, color, shade, source, None if query is None else query + 0 * position, outward=lift)


def bow(center, size, color, source, right=(1, 0, 0), up=(0, 1, 0), front=(0, 0, -1), tail=1.1, drop=None):
    """ふくらみのある輪・結び目・先が二股の垂れを持つリボン。drop は、垂れを体の面に沿わせる関数。"""
    frame = np.array([right, up, front], float)

    def place(x, y, z):
        return np.asarray(center) + np.stack(np.broadcast_arrays(x, y, z), -1) @ frame * size

    pieces = []
    t, turn = np.meshgrid(np.linspace(0, 1, 13), np.linspace(0, 2 * PI, 25), indexing='ij')
    high = (0.13 + 0.36 * ease(t, 0, 0.75)) * np.sqrt(np.clip(1 - t**7, 0, 1))
    deep = (0.1 + 0.13 * np.sin(PI * t**0.8)) * np.sqrt(np.clip(1 - t**9, 0, 1))
    crease = np.abs(np.sin(turn * 2.5)) ** 0.7
    for side in (-1, 1):
        position = place(side * (0.06 + 0.94 * t), high * np.sin(turn) + 0.08 * t - 0.16 * t**2, deep * np.cos(turn) + 0.12)
        shade = 0.62 + 0.28 * np.sin(turn) - 0.55 * (1 - t) ** 2.2 * (1 - 0.7 * crease) + 0.1 * np.cos(turn)
        pieces.append(cloth(position, color, shade, source, closed=True, outward=position - position.mean(1, keepdims=True)))
    for side in (-1, 1):
        t2, across = np.meshgrid(np.linspace(0, 1, 11), np.linspace(-1, 1, 7), indexing='ij')
        half = 0.1 + 0.15 * t2**0.8
        x = side * (0.07 + 0.42 * t2) + across * half
        y = -0.05 - tail * t2 - side * across * 0.06 * t2 + 0.2 * t2**6 * (1 - abs(across))
        fold = 2.6 * PI * t2 + side * 0.4
        position = place(x, y, 0.06 + 0.045 * np.sin(fold) * t2 + 0.04 * (1 - across**2))
        if drop is not None:
            position = drop(position)
        shade = 0.6 + 0.22 * np.cos(fold) - 0.45 * (1 - t2) ** 4 - 0.1 * abs(across)
        pieces.append(cloth(position, color, shade, source, outward=np.asarray(front, float)))
    a, b = np.meshgrid(np.linspace(0, PI, 9), np.linspace(0, 2 * PI, 17), indexing='ij')
    position = place(0.15 * np.sin(a) ** 0.7 * np.cos(b), 0.2 * np.cos(a), 0.2 + 0.13 * np.sin(a) ** 0.7 * np.sin(b))
    pieces.append(cloth(position, color, 0.75 + 0.25 * np.cos(a) - 0.2 * np.cos(b * 2) ** 2, source, closed=True,
                        outward=position - position.mean((0, 1))))
    return pieces


class Wardrobe:
    def __init__(self, parts, by_name, images, paint, bake, index):
        self.parts, self.by_name, self.images, self.paint, self.bake, self.index = parts, by_name, images, paint, bake, index

    def add(self, name, template, pieces, palette):
        """布をまとめて1つの部品にする。palette: 色ごとの（塗り分けの部分, 暗い色, 明るい色）。"""
        offsets = np.cumsum([0] + [len(p['position']) for p in pieces])
        joined = {k: np.concatenate([p[k] for p in pieces]) for k in ('position', 'normal', 'joints', 'weights', 'color', 'shade')}
        uv = np.stack([(joined['color'] + 0.1 + 0.8 * joined['shade']) / len(palette), np.full(offsets[-1], 0.5)], 1)
        template = self.by_name[template]
        part = {**template, 'name': name, 'morphs': {}, 'uv': uv.astype(template['uv'].dtype)}
        for key in ('position', 'normal', 'joints', 'weights'):
            part[key] = joined[key].astype(template[key].dtype)
        part['indices'] = np.concatenate([p['indices'] + o for p, o in zip(pieces, offsets)]).astype(np.uint32).ravel()
        # 縮小表示で隣の絵の色がにじまないよう、面では使わない頂点を足して、切り出される帯の幅を広げる
        for key in ('position', 'normal', 'uv', 'joints', 'weights'):
            part[key] = np.concatenate([part[key], part[key][:2]])
        part['uv'][-2:] = (0, 0.4), (1, 0.6)
        self.by_name[name] = part
        self.parts.append(part)
        wide = 128
        image = np.full((32, wide * len(palette), 4), 255.0, dtype=np.float32)
        self.images[name] = image
        for i, (zone, dark, light) in enumerate(palette):
            # 陰の色から地の色へ早めに変わり、大部分が地の色になるようにする
            t = ease((np.arange(wide) + 0.5) / wide, 0.1, 0.72)[:, None]
            image[:, i * wide:(i + 1) * wide, :3] = np.array(dark) * (1 - t) + np.array(light) * t
            where = np.zeros(image.shape[:2], bool)
            where[:, i * wide:(i + 1) * wide] = True
            self.paint(name, zone, where)

    def recolor(self, name, source, shape, design):
        """元の服の形を少し変え、位置から決めた色で塗り直す。"""
        part = {**self.by_name[source], 'name': name, 'morphs': {}}
        part['position'] = shape(part['position'].copy(), part['normal']).astype('<f4')
        self.by_name[name] = part
        self.parts.append(part)
        x, y, z = np.nan_to_num(self.bake(part, part['position'])).transpose(2, 0, 1)
        self.images[name] = np.full((*x.shape, 4), 255.0, dtype=np.float32)
        for zone, dark, light, where, shade in design(x, y, z):
            t = np.clip(np.broadcast_to(shade, x.shape), 0, 1)[..., None]
            color = np.array(dark) * (1 - t) + np.array(light) * t
            where = np.ones(x.shape, bool) if where is None else where
            self.images[name][where, :3] = color[where]
            self.paint(name, zone, where)
        return part


class Body:
    """服の面の位置を調べる。"""

    def __init__(self, part):
        corner = part['position'][part['indices'].reshape(-1, 3)].astype(float)
        steps = np.array([(a, b, 5 - a - b) for a in range(6) for b in range(6 - a)]) / 5
        self.samples = (steps @ corner).reshape(-1, 3)

    def depth(self, x, y, reach=0.012):
        """正面から見た、面の z。"""
        x, y = np.broadcast_arrays(np.asarray(x, float), np.asarray(y, float))
        out = []
        for px, py in zip(x.ravel(), y.ravel()):
            far = np.hypot(self.samples[:, 0] - px, self.samples[:, 1] - py)
            out.append(self.samples[far < max(reach, far.min() + 0.004), 2].min())
        return np.array(out).reshape(x.shape)

    def mirrored(self):
        """前後を入れ替えた面。背面の位置を調べるときに使う。"""
        other = object.__new__(Body)
        other.samples = self.samples * [1, 1, -1]
        return other

    def over(self, x0, angles, center):
        """左右の位置 x0 の断面を、center から見た角度ごとの半径（前の下から肩を越えて後ろへ）。"""
        radius = []
        for x, angle in zip(x0, angles):
            cut = self.samples[abs(self.samples[:, 0] - x) < 0.012][:, 1:] - center
            turn = np.arctan2(cut[:, 0], -cut[:, 1])
            near = abs(np.angle(np.exp(1j * (turn - angle)))) < 0.13
            radius.append(np.hypot(*cut[near].T).max() if near.any() else np.nan)
        radius = np.array(radius)
        good = ~np.isnan(radius)
        radius = np.interp(np.arange(len(radius)), np.flatnonzero(good), radius[good])
        window = np.hanning(11)[1:-1]
        return np.convolve(np.pad(radius, 4, 'edge'), window / window.sum(), 'valid')


class Cone:
    """腰から裾へ広がる筒。骨の重みは、高さを元のスカートに合わせて写す。"""

    def __init__(self, skirt, hem, wide, deep, power, inner=None):
        self.skirt, self.hem, self.wide, self.deep, self.power = skirt, hem, wide, deep, power
        p = skirt['position']
        self.top, self.low = p[:, 1].max(), p[:, 1].min()
        waist = p[p[:, 1] > self.top - 0.025]
        self.half = abs(waist[:, 0]).max()
        front, back = waist[:, 2].min(), waist[:, 2].max()
        self.center, self.depth = (front + back) / 2, (back - front) / 2
        # 中に着ている服が突き抜けないように、高さごとの最小の半径を決める（下へは細くしない）
        self.levels = np.linspace(self.top, hem, 40)
        self.least = np.zeros((3, 40))
        if inner is not None:
            q = inner['position']
            for i, y in enumerate(self.levels):
                near = q[abs(q[:, 1] - y) < 0.02]
                if len(near):
                    self.least[:, i] = abs(near[:, 0]).max(), self.center - near[:, 2].min(), near[:, 2].max() - self.center
            self.least = np.maximum.accumulate(self.least, axis=1) * 1.05 + 0.006

    def at(self, a, y, grow=0.0):
        a, y, grow = np.broadcast_arrays(a, y, grow)
        flare = np.clip((self.top - y) / (self.top - self.hem), 0, 1.3) ** self.power
        side, front, back = (np.interp(-y, -self.levels, v) for v in self.least)
        half = np.maximum(self.half + self.wide * flare, side)
        depth = np.maximum(self.depth + self.deep * flare, np.where(np.cos(a) > 0, front, back))
        return np.stack([(half + grow) * np.sin(a), y, self.center - (depth + grow) * np.cos(a)], -1)

    def query(self, position):
        out = np.array(position, float)
        out[..., 1] = self.top + (out[..., 1] - self.top) * (self.top - self.low) / (self.top - self.hem)
        return out

    def piece(self, position, color, shade, closed=False):
        axis = np.array([0, 0, self.center])
        return cloth(position, color, shade, self.skirt, self.query(position), closed, (position - axis) * [1, 0, 1])


def tube(x, radius, center, color, shade, source, side, cols, fold=0.0):
    """腕に沿う筒。x は体の中心からの距離、radius は行ごとの半径、fold は半径の増減の割合。"""
    turn = np.linspace(0, 2 * PI, cols)
    ring = (radius[:, None] * (1 + fold)) * np.ones(cols)
    along = side * x[:, None] * np.ones(cols)
    position = np.stack([along, center[0] + ring * np.sin(turn), center[1] + ring * np.cos(turn)], -1)
    axis = np.stack([along, np.full_like(ring, center[0]), np.full_like(ring, center[1])], -1)
    return cloth(position, color, shade, source, None, True, position - axis)


# ---- メイド服 ----
def maid(w):
    skirt, shirt, arms, hair = (w.by_name[n] for n in ('skirt', 'shirt', 'arms', 'hair'))
    BLACK, WHITE, RED = 0, 1, 2
    black = ('maidDress', (20, 17, 28), (50, 45, 60))
    white = ('apron', (196, 194, 220), (252, 250, 253))
    red = ('obi', (120, 14, 34), (214, 44, 62))

    def bodice(x, y, z):
        crease = 0.7 + 0.3 * np.cos(x * 190) * (1 - ease(y, 0.77, 0.83))
        return [(*black, None, crease), (*white, y > 0.913, 1)]

    body = Body(w.recolor('maidInner', 'shirt', lambda p, n: p + n * 0.003, bodice))

    # スカート。腰で絞ったひだを裾へ広げ、裾から白いフリルをのぞかせる
    cone = Cone(skirt, 0.49, 0.105, 0.085, 0.75)
    a = np.linspace(-PI, PI, 24 * 8 + 1)
    y = np.linspace(cone.top, cone.hem, 13)[:, None]
    t = (cone.top - y) / (cone.top - cone.hem)
    fold = np.cos(a * 24)
    pieces = [cone.piece(cone.at(a, y, 0.009 * t * fold), BLACK, 0.62 + 0.38 * fold * (0.4 + 0.6 * t) - 0.35 * (1 - t) ** 6, True)]
    seam = cone.at(np.linspace(-PI, PI, 200), cone.hem + 0.012, -0.006)
    out = unit((seam - [0, 0, cone.center]) * [1, 0, 1])
    pieces.append(ruffle(seam, out * 0.35 + [0, -1, 0], out, 0.034, 46, WHITE, skirt, depth=0.22, query=cone.query(seam)))

    # エプロン。腰で絞り、角を丸くして、周りにフリルを付ける
    span, tall = 1.0, cone.top - cone.hem - 0.045
    turn = np.linspace(-PI / 2, PI / 2, 97)
    edge_a = span * np.sign(turn) * abs(np.sin(turn)) ** 0.45
    edge_y = tall * np.clip(np.cos(turn), 0, 1) ** 0.45
    r = np.linspace(0, 1, 13)[:, None]
    apron = cone.at(edge_a * (0.72 + 0.28 * r**0.6), cone.top - edge_y * r, 0.011 + 0.004 * r * np.cos(edge_a * 22))
    pieces.append(cone.piece(apron, WHITE, 0.82 + 0.2 * np.cos(edge_a * 22) * (1 - 0.6 * r) - 0.3 * (1 - r) ** 5))
    seam = cone.at(edge_a, cone.top - edge_y, 0.013)
    beyond = cone.at(edge_a * 1.04, cone.top - edge_y * 1.04, 0.0165)
    face = unit((seam - [0, 0, cone.center]) * [1, 0, 1])
    pieces.append(ruffle(seam, beyond - seam, face, 0.026 * np.clip(np.cos(turn) * 6, 0.35, 1), 44, WHITE, skirt, depth=0.2, query=cone.query(seam)))
    y = np.linspace(cone.top + 0.012, cone.top - 0.02, 5)[:, None]
    band = cone.at(np.linspace(-PI, PI, 97), y, 0.013 + 0.003 * np.sin(np.linspace(0, PI, 5))[:, None])
    pieces.append(cone.piece(band, WHITE, np.array([0.45, 0.9, 1, 0.9, 0.45])[:, None], True))

    # 腰の後ろの大きな結び目
    back = cone.at(PI, cone.top - 0.004, 0.018)

    def behind(q):
        low = cone.at(np.full(q.shape[:2], PI), np.minimum(q[..., 1], cone.top), 0.02)[..., 2]
        q[..., 2] = np.maximum(q[..., 2], low + (q[..., 2] - back[2]) * 0.5)
        return q

    pieces += bow(back, 0.078, WHITE, skirt, right=(-1, 0, 0), front=(0, 0, 1), tail=2.0, drop=behind)
    w.add('maidSkirt', 'skirt', pieces, [black, white, red])

    # 胸当て。縦の細かい縫いひだと、上の縁のフリル
    pieces = []
    v, u = np.meshgrid(np.linspace(0, 1, 11), np.linspace(-1, 1, 41), indexing='ij')
    x, y = u * (0.052 + 0.014 * v), 0.768 + 0.1 * v
    z = body.depth(x, y) - 0.005
    tuck = np.exp(-(((abs(u) - 0.35) / 0.05) ** 2)) + np.exp(-(((abs(u) - 0.62) / 0.05) ** 2))
    pieces.append(cloth(np.stack([x, y, z], -1), WHITE, 1 - 0.6 * tuck, shirt, outward=np.array([0, 0, -1])))
    seam = np.stack([x[-1], y[-1] - 0.001, z[-1] - 0.001], 1)
    pieces.append(ruffle(seam, np.tile([0, 1, -0.25], (41, 1)), np.tile([0, 0.2, -1], (41, 1)), 0.013, 12, WHITE, shirt, rows=4))

    # 肩ひもとフリル。前の腰から肩を越えて後ろの腰へ渡す
    center = np.array([0.84, 0.068])
    angles = np.linspace(-0.72, PI + 0.72, 61)
    rise = np.sin(np.clip(angles, 0, PI))
    radial = np.stack([0 * angles, np.sin(angles), -np.cos(angles)], 1)
    for side in (-1, 1):
        x0 = side * (0.058 + 0.024 * rise)
        radius = body.over(x0, angles, center) + 0.005
        path = np.stack([x0, center[0] + radius * np.sin(angles), center[1] - radius * np.cos(angles)], 1)
        wide = np.array([side * 0.008, 0, 0])
        strap = np.stack([path - wide, path + radial * 0.002, path + wide])
        pieces.append(cloth(strap, WHITE, np.array([0.5, 1, 0.5])[:, None], shirt, outward=radial))
        aside = np.array([side, 0, 0])
        out = aside * 0.9 + radial * (0.15 + 0.35 * rise[:, None])
        pieces.append(ruffle(path + aside * 0.006, out, radial * 0.9 - aside * 0.3, 0.01 + 0.034 * rise**1.2, 22, WHITE, shirt, depth=0.2))

    # 袖。肩でふくらませて絞り、手首に白いカフスとフリルを付ける
    middle = np.array([0.897, 0.095])
    rim = np.array([0.4, 0.9, 1, 0.9, 0.4])[:, None]
    for side in (-1, 1):
        x = np.linspace(0.098, 0.225, 15)
        s = (x - x[0]) / (x[-1] - x[0])
        puff = np.clip(np.sin(PI * s**0.9), 0, 1) ** 0.75
        turn = np.linspace(0, 2 * PI, 20 * 6 + 1)
        gather = np.cos(turn * 20) * (0.35 + (2 * s[:, None] - 1) ** 2 * 0.65)
        pieces.append(tube(x, 0.041 + 0.03 * puff, middle, BLACK, 0.62 + 0.4 * gather, arms, side, len(turn), 0.022 * gather))
        # 袖の付け根。腕を下ろしたときに、身頃との間から肌が見えないようにする
        pieces.append(tube(np.linspace(0.072, 0.135, 8), np.linspace(0.043, 0.052, 8), middle, BLACK, 0.6, arms, side, 33))
        x = np.linspace(0.218, 0.232, 5)
        pieces.append(tube(x, 0.0445 + 0.002 * np.sin(np.linspace(0, PI, 5)), middle, WHITE, rim, arms, side, 33))
        x = np.linspace(0.228, 0.366, 9)
        pieces.append(tube(x, np.linspace(0.0425, 0.041, 9), middle, BLACK, 0.8 - 0.5 * (np.arange(9) == 0)[:, None], arms, side, 33))
        x = np.array([0.352, 0.3525, 0.358, 0.37, 0.378, 0.3785])
        pieces.append(tube(x, np.array([0.041, 0.0445, 0.0455, 0.0455, 0.0445, 0.041]), middle, WHITE,
                           np.array([0.2, 0.7, 1, 1, 0.7, 0.2])[:, None], arms, side, 33))
        turn = np.linspace(0, 2 * PI, 65)
        ring = np.stack([0 * turn, np.sin(turn), np.cos(turn)], 1)
        seam = np.array([side * 0.375, *middle]) + ring * 0.043
        pieces.append(ruffle(seam, ring * 0.65 + [side, 0, 0], ring, 0.024, 14, WHITE, arms, depth=0.2))

    # 胸のリボン
    height = 0.889

    def chest(q):
        surface = body.depth(q[..., 0], q[..., 1]) - 0.015
        q[..., 2] = np.minimum(q[..., 2], surface + (q[..., 2] - q[..., 2].mean()) * 0.5)
        return q

    pieces += bow((0, height, float(body.depth(0, height, reach=0.02)) - 0.009), 0.04, RED, shirt, tail=1.25, drop=chest)
    pieces += headdress(w, hair, BLACK, WHITE)
    w.add('maidOuter', 'shirt', pieces, [black, white, red])


def headdress(w, hair, ribbon, white):
    """髪の丸みに沿うカチューシャ。前へ立つ大きなフリルと、後ろへ寝る小さなフリルを付ける。"""
    head = np.array([[w.index['Head'], 0, 0, 0]]), np.array([[1.0, 0, 0, 0]])
    corner = hair['position'][hair['indices'].reshape(-1, 3)]
    steps = np.array([(a, b, 4 - a - b) for a in range(5) for b in range(5 - a)]) / 4
    q = (steps @ corner).reshape(-1, 3)
    z0, middle = -0.035, 1.1
    q = q[(abs(q[:, 2] - z0) < 0.02) & (q[:, 1] > middle)]
    turn, far = np.arctan2(q[:, 0], q[:, 1] - middle), np.hypot(q[:, 0], q[:, 1] - middle)
    angles = np.linspace(-0.95, 0.95, 77)
    hull = np.array([far[abs(turn - v) < 0.05].max() for v in angles])
    # 片側にだけある跳ねた毛の影響を除く
    hull = np.minimum(hull, hull[::-1])
    hull = np.convolve(np.pad(hull, 8, 'edge'), np.ones(17) / 17, 'valid')
    hull = hull + 0.003 - 0.02 * ease(abs(angles), 0.82, 0.95)
    radial = np.stack([np.sin(angles), np.cos(angles), 0 * angles], 1)

    def line(lift, z):
        return radial * (hull + lift)[:, None] + [0, middle, z0 + z]

    pieces = []
    rows = [(-0.004, -0.0095), (0.004, -0.009), (0.0055, 0), (0.004, 0.009), (-0.004, 0.0095)]
    pieces.append(cloth(np.stack([line(*r) for r in rows]), white, np.array([0.3, 0.8, 1, 0.8, 0.3])[:, None], head, outward=radial))
    rows = [(0.005, -0.004), (0.0075, -0.003), (0.0075, 0.003), (0.005, 0.004)]
    pieces.append(cloth(np.stack([line(*r) for r in rows]), ribbon, 0.8, head, outward=radial))
    taper = np.sin(np.linspace(0.1, 0.9, 77) * PI) ** 0.6
    ahead = np.array([0, 0, -1.0])
    pieces.append(ruffle(line(0.002, -0.007), radial + ahead * 0.35, ahead - radial * 0.3, 0.034 * taper, 15, white, head, depth=0.2))
    pieces.append(ruffle(line(0.002, 0.007), radial * 0.75 - ahead * 0.7, -ahead - radial * 0.6, 0.02 * taper, 15, white, head, depth=0.2))
    return pieces


# ---- 和服 ----
FABRIC = ('kimono', (28, 58, 72), (58, 108, 120))
TRIM = ('kimonoTrim', (196, 172, 130), (246, 235, 204))
SASH = ('obi', (92, 26, 40), (164, 62, 70))
KIMONO = [FABRIC, TRIM, SASH]


class Shell:
    """首から帯まで続く、着物の胴の面。a は正面を0とする向き、v は裾（0）から首（1）まで。"""

    LEVELS = [0.71, 0.76, 0.8, 0.84, 0.88, 0.92, 0.94]
    FRONT = [-0.02, -0.023, -0.022, -0.015, -0.003, 0.016, 0.026]
    BACK = [0.137, 0.14, 0.15, 0.157, 0.16, 0.156, 0.15]

    def __init__(self):
        v, a = np.meshgrid(np.linspace(0, 1, 241), np.linspace(-PI / 2, PI / 2, 301), indexing='ij')
        grid = self.at(a, v)
        self.normals = self.normal(grid).reshape(-1, 3)
        self.points = grid.reshape(-1, 3)

    def at(self, a, v):
        a, v = np.broadcast_arrays(np.asarray(a, float), np.asarray(v, float))
        sin, cos = np.sin(a), np.cos(a)
        top = 0.884 + 0.054 * abs(sin) ** 2.5
        split = 0.72  # ここから上は、肩の縁から首へ丸く寄せる
        y = 0.712 + (top - 0.712) * np.clip(v / split, 0, 1)
        share = (1 - np.sign(cos) * abs(cos) ** 0.6) / 2
        z = np.interp(y, self.LEVELS, self.FRONT) * (1 - share) + np.interp(y, self.LEVELS, self.BACK) * share
        edge = np.stack([0.108 * np.sign(sin) * abs(sin) ** 0.7, y, z], -1)
        neck = np.stack([0.046 * sin, 0.94 - 0.004 * (1 + cos), 0.088 - 0.052 * cos], -1)
        out = np.stack([sin, 0.3 + 0 * sin, -cos], -1)
        r = np.clip((v - split) / (1 - split), 0, 1)[..., None]
        rise = np.stack([0 * a, 0.012 + 0.012 * abs(cos), 0 * a], -1)
        return edge * (1 - r) ** 3 + (edge + rise) * 3 * r * (1 - r) ** 2 + (neck + out * 0.022) * 3 * r**2 * (1 - r) + neck * r**3

    def along(self, a, s):
        """向き a ごとに、首の縁から s だけ離れた点と面の向き。s が正なら首に沿って立ち上がり、負なら肩へ下りる。"""
        points, normals = np.empty((len(a), 3)), np.empty((len(a), 3))
        v = np.linspace(0.3, 1, 200)
        for i in range(len(a)):
            line = self.at(a[i], v)
            far = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(line, axis=0), axis=1))])
            out = np.array([np.sin(a[i]), 0, -np.cos(a[i])])
            line = np.concatenate([line, [line[-1] + (np.array([0, 1, 0]) - out * 0.12) * 0.04]])
            far = np.append(far - far[-1], 0.04)
            # 首の縁の角を丸めるため、前後の点をならす
            near = s[i] + np.linspace(-0.016, 0.016, 17)
            curve = np.stack([np.interp(near, far, line[:, k]) for k in range(3)], 1)
            points[i] = curve.mean(0)
            way = unit(curve[-1] - curve[0])
            normals[i] = unit(out - way * (out @ way) + np.array([0, 1e-3, 0]))
        return points, normals

    @staticmethod
    def normal(grid):
        n = unit(np.cross(np.gradient(grid, axis=0), np.gradient(grid, axis=1)))
        return n * np.where((n * (grid - [0, 0.85, 0.07])).sum(-1, keepdims=True) < 0, -1, 1)

    def front(self, x, y):
        """正面から見た位置 (x, y) の、面の z と向き。"""
        z, normal = np.empty(x.shape), np.empty((*x.shape, 3))
        for i in np.ndindex(x.shape):
            j = ((self.points[:, 0] - x[i]) ** 2 + (self.points[:, 1] - y[i]) ** 2).argmin()
            point, n = self.points[j], self.normals[j]
            slope = (n[0] * (x[i] - point[0]) + n[1] * (y[i] - point[1])) / min(n[2], -0.2)
            z[i], normal[i] = point[2] - np.clip(slope, -0.004, 0.004), n
        return z, normal


def kimono(w):
    shirt, arms = w.by_name['shirt'], w.by_name['arms']
    shell = w.shell = Shell()

    # 襟の通る位置（高さごとの左右の位置）。胸元で交わり、帯の中へ入る
    def lapel(y):
        return np.interp(y, [0.762, 0.866, 0.935], [-0.05, 0, 0.046])

    a, v = np.linspace(-PI, PI, 145), np.concatenate([np.linspace(0, 0.66, 14), np.linspace(0.69, 1, 14)])[:, None]
    torso = shell.at(a, v)
    pull = np.cos(torso[..., 0] * 230) * (1 - ease(torso[..., 1], 0.775, 0.83))
    pieces = [cloth(torso, 0, 0.82 + 0.25 * pull, shirt, closed=True, outward=torso - [0, 0.85, 0.07])]

    # 襟の合わせからのぞく下着の襟元。胴の面に沿わせる
    v = np.linspace(0.6, 1, 60)
    turn = np.linspace(0, 1.5, 400)
    seen = shell.at(turn, v[:, None])
    wide = np.array([turn[np.flatnonzero(row[:, 0] <= lapel(row[:, 1]) + 0.004)].max(initial=0) for row in seen])
    v, wide = v[wide > 0][::3], wide[wide > 0][::3]
    panel = shell.at(wide[:, None] * np.linspace(-1, 1, 17), v[:, None])
    pieces.append(cloth(panel + shell.normal(panel) * 0.0015, 1, 0.95, shirt, outward=np.array([0, 0.3, -1])))

    # 襟。左の身頃が上に重なる右前に合わせる。x が負の側（アバターの左）の襟を手前に置く。
    # 首では縁から立ち上げ、胸では身頃に沿わせて、間をなめらかにつなぐ。x が正の側で作り、反対側は左右を返す
    def collar(side, lift):
        down = np.linspace(0.925, 0.762 if side < 0 else 0.84, 60)
        turn = np.linspace(PI + 0.1, 0.4 * PI, 40)  # 後ろの中央で左右を少し重ねる
        neck = shell.along(turn, 0 * turn)[0]
        chest = np.stack([lapel(down), down, shell.front(lapel(down), down)[0]], 1)
        path = np.concatenate([neck, chest])
        length = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(path, axis=0), axis=1))])
        at = np.linspace(0, length[-1], 80)
        path = np.stack([np.interp(at, length, path[:, k]) for k in range(3)], 1)
        path = np.stack([np.convolve(np.pad(path[:, k], 5, 'reflect', reflect_type='odd'), np.ones(11) / 11, 'valid') for k in range(3)], 1)
        a = np.arctan2(path[:, 0] / 0.046, (0.088 - path[:, 2]) / 0.052)
        a = np.where(a < -1, a + 2 * PI, a)
        lie = ease(at, length[30], length[52])[:, None]
        way = unit(np.gradient(path[:, :2], axis=0))
        beside = np.stack([-way[:, 1], way[:, 0]], 1)  # 胸で、首から離れる向き

        def strip(low, high, out):
            rows = []
            for k in np.linspace(0, 1, 5):
                far = low + (high - low) * k
                off = out + lift * lie + 0.0015 * np.sin(PI * k)
                point, normal = shell.along(a, np.full(len(a), 0.002 - far))
                x, y = (path[:, :2] + beside * far).T
                if side > 0:
                    x = np.maximum(x, -lapel(y))  # 下に重なる襟は、上の襟の中心で止めて端を隠す
                z, n = shell.front(x, y)
                laid = np.stack([x, y, z + off[:, 0] / np.minimum(n[:, 2], -0.5)], 1)
                rows.append((point + normal * off) * (1 - lie) + laid * lie)
            return np.stack(rows) * [side, 1, 1]

        edge = np.array([0.35, 0.95, 1, 0.95, 0.35])[:, None]
        away = np.stack([path[:, 0] * (1 - lie[:, 0]), 0.02 + 0 * at, (path[:, 2] - 0.088)], 1) * [side, 1, 1]
        return [cloth(strip(-0.014, -0.002, 0.002), 2, edge, shirt, outward=away),
                cloth(strip(-0.008, 0.015, 0.0035), 1, edge, shirt, outward=away)]

    pieces += collar(1, 0) + collar(-1, 0.003)

    # 袖。腕から下へ袋状に垂らし、袖口に細い縁を付ける
    middle = np.array([0.897, 0.095])

    def sleeve(side, x, shrink, color, shade, inward=False):
        s = np.clip((x - 0.09) / 0.31, 0, 1)
        turn = np.linspace(0, 2 * PI, 49)
        up, flat = np.sin(turn), np.cos(turn)
        hang = np.interp(s, [0, 0.12, 0.35, 0.8, 1], [0.012, 0.03, 0.105, 0.14, 0.128])[:, None]
        low = np.clip(-up, 0, 1) ** 0.55
        radius = np.interp(x, [0.065, 0.1, 0.14, 0.4], [0.034, 0.05, 0.049, 0.046])[:, None] - shrink
        fall = low * (radius + hang)
        half = radius * (1 - 0.5 * low * ease(hang, 0.02, 0.1)) * np.sign(flat) * abs(flat) ** 0.7
        wave = 0.006 * np.sin(s[:, None] * 9 + 1) * low
        along = side * x[:, None] + 0 * fall
        position = np.stack([along, middle[0] + radius * np.clip(up, 0, 1) - fall * 0.95, middle[1] + half + fall * 0.22 + wave], -1)
        axis = np.stack([along, middle[0] - fall * 0.5, middle[1] + fall * 0.11], -1)
        query = np.stack([along, middle[0] + radius * up, middle[1] + half], -1)
        if color == 0 and not inward:
            shade = shade + 0.18 * np.sin(s[:, None] * 13 + low * 3) * low - 0.3 * (1 - ease(s, 0, 0.12))[:, None]
        return cloth(position, color, shade, arms, query, True, (axis - position) if inward else (position - axis))

    for side in (-1, 1):
        pieces.append(sleeve(side, np.linspace(0.065, 0.385, 22), 0, 0, 0.82))
        pieces.append(sleeve(side, np.array([0.383, 0.386, 0.397, 0.4]), -0.0015, 1, np.array([0.4, 1, 1, 0.5])[:, None]))
        pieces.append(sleeve(side, np.array([0.4, 0.385, 0.32]), 0.003, 0, 0.05, True))
    w.add('kimonoOuter', 'shirt', pieces, KIMONO)


def obi(w):
    """上衣と袴の境目を覆う帯。帯締めと、後ろの結びを付ける。"""
    skirt = w.by_name['skirt']
    around = np.concatenate([w.shell.at(np.linspace(-PI, PI, 145), np.linspace(0, 0.4, 14)[:, None]).reshape(-1, 3),
                             *(w.by_name[n]['position'] for n in ('hakamaSkirt', 'hakamaPants'))])
    around = around[(around[:, 1] > 0.72) & (around[:, 1] < 0.775)]  # 袴の腰ひもと結び目は含めない
    center = (around[:, 2].min() + around[:, 2].max()) / 2
    a = np.linspace(-PI, PI, 97)
    # 中の服の、向きごとの一番外側をなめらかにつなぐ
    turn, far = np.arctan2(around[:, 0], center - around[:, 2]), np.hypot(around[:, 0], around[:, 2] - center)
    hull = np.array([far[abs(np.angle(np.exp(1j * (turn - v)))) < 0.12].max() for v in a[:-1]])
    hull = np.maximum(hull, hull[::-1][np.r_[-1, 0:len(hull) - 1]])
    window = np.hanning(13)[1:-1] / np.hanning(13).sum()
    hull = np.convolve(np.pad(hull, 5, 'wrap'), window, 'valid') + 0.005
    hull = np.append(hull, hull[0])
    rz = np.interp([0, PI], a, hull)

    def ring(heights, grows, color, shade):
        y, grow = np.array(heights)[:, None], np.array(grows)[:, None]
        position = np.stack(np.broadcast_arrays((hull + grow) * np.sin(a), y, center - (hull + grow) * np.cos(a)), -1)
        return cloth(position, color, np.array(shade)[:, None], skirt, closed=True, outward=(position - [0, 0, center]) * [1, 0, 1])

    pieces = [ring([0.782, 0.781, 0.765, 0.742, 0.741, 0.72, 0.707, 0.706], [-0.03, 0, 0.002, 0.001, 0.001, 0.002, 0, -0.008],
                   2, [0.2, 0.6, 1, 0.75, 0.45, 1, 0.6, 0.2]),
              ring([0.751, 0.7505, 0.746, 0.7415, 0.741], [0, 0.0045, 0.0065, 0.0045, 0], 1, [0.2, 0.8, 1, 0.8, 0.2])]

    def over_waist(q):
        q[..., 2] += 0.03 * ease(-q[..., 1], -0.742, -0.715)  # 垂れを、袴の腰ひもの外側へ通す
        return q

    pieces += bow((0, 0.746, center - rz[0] - 0.003), 0.014, 1, skirt, tail=1.0)
    pieces += bow((0, 0.758, center + rz[1] + 0.004), 0.072, 2, skirt, right=(-1, 0, 0), front=(0, 0, 1), tail=1.0, drop=over_waist)
    w.add('kimonoObi', 'skirt', pieces, KIMONO)


def pleats(a, count):
    """片側へ倒したひだ。面の張り出し（0から1）と、折り目の陰影を返す。"""
    f = (a / (2 * PI) * count) % 1
    return f, 0.3 + 0.7 * ease(f, 0.0, 0.5) - 0.12 * ease(f, 0.8, 1)


def hakama(w):
    skirt, shorts, tights = (w.by_name[n] for n in ('skirt', 'shorts', 'tights'))
    palette = [('hakama', (22, 26, 44), (62, 68, 94))]
    cone = Cone(skirt, 0.21, 0.085, 0.068, 0.7, shorts)
    count = 20
    cut = np.array([0, 0.06, 0.3, 0.65, 0.999])  # 折り目が鋭く出るように、ひだの境目に列を寄せる
    y = np.linspace(cone.top, cone.hem, 17)[:, None]
    t = (cone.top - y) / (cone.top - cone.hem)

    def waist():
        # 腰板のように、布の上端から結び目の下までを1枚の帯で包む。上端は内側へ折り、中に着た服とのすき間をふさぐ
        top = cone.top + 0.002
        heights = np.array([top - 0.004, top, top - 0.002, 0.735, 0.715, 0.706, 0.6965, 0.696])[:, None]
        grows = np.array([-0.035, -0.002, 0.004, 0.008, 0.012, 0.014, 0.0125, 0])[:, None]
        band = cone.at(np.linspace(-PI, PI, 97), heights, grows)
        front = cone.at(0.0, 0.704, 0.015)
        return [cone.piece(band, 0, np.array([0.1, 0.6, 1, 0.95, 0.85, 1, 0.8, 0.2])[:, None], True),
                *bow(front, 0.026, 0, skirt, tail=3.2, drop=lambda q: q + [0, 0, -0.004])]

    # ひだは正面の中央を境に、左右へ対称に倒す
    half = np.concatenate([k + cut for k in range(count // 2)]) / (count / 2) * PI
    a = np.concatenate([-half[::-1], half])
    f, tone = pleats(abs(a), count)
    a[[0, -1]] = -PI, PI  # 後ろの中央をすき間なく閉じる
    sheet = cone.piece(cone.at(a, y, 0.013 * t**0.8 * f), 0, tone * (0.75 + 0.25 * t), True)
    # 歩いたときに脚が裾を突き抜けないよう、下へ行くほど脚の動きに合わせる。左右の脚の間は滑らかにつなぐ
    p = sheet['position']
    share = 0.92 * ease((cone.top - p[:, 1]) / (cone.top - cone.hem), 0.1, 0.78)
    right = ease(p[:, 0], -0.08, 0.08)
    sides = [(bind(np.stack([np.full(len(p), x), p[:, 1], np.full(len(p), cone.center)], 1), tights), share * r)
             for x, r in ((-0.06, 1 - right), (0.06, right))]
    sheet['joints'], sheet['weights'] = mix([((sheet['joints'], sheet['weights']), 1 - share), *sides])
    w.add('hakamaSkirt', 'skirt', [sheet, *waist()], palette)

    # ズボン型。左右それぞれを、外側のひだと内側の面を持つ筒にする
    pieces = []
    f, tone = pleats(half, count)
    for side in (-1, 1):
        # 帯の下になる上端は細くし、帯から出ないようにする
        outer = cone.at(side * half, y, 0.013 * t**0.8 * f - 0.012 * (1 - ease(t, 0.05, 0.13)))
        # 股より上は中央で左右の縁を合わせて閉じ、下は開いていく
        gap = 0.029 * ease(t, 0.5, 1)
        outer[..., 0] = side * np.maximum(abs(outer[..., 0]), gap)
        outer[:, [0, -1], 0] = side * gap
        s = np.linspace(0, 1, 9)[1:-1]
        inner = outer[:, -1:] * (1 - s[:, None]) + outer[:, :1] * s[:, None]
        # 股より上は左右の面を合わせたままにし、下から見える穴を作らない
        inner[..., 0] += side * 0.02 * np.sin(PI * s) * ease(t, 0.5, 0.66)  # 正面から真横に見える面は輪郭線が手前に描かれるため、丸みを付ける
        position = np.concatenate([outer, inner, outer[:, :1]], 1)
        shade = np.concatenate([tone, np.full(len(s), 0.15), tone[:1]]) * (0.75 + 0.25 * t)
        piece = cloth(position, 0, shade, skirt, cone.query(position), True, (position - position.mean(1, keepdims=True)) * [1, 0, 1])
        # 腰から裾へ少しずつ脚の動きに合わせ、折れ目を作らない。股の中央は左右を均等に混ぜ、縫い目を開かせない
        p = piece['position']
        down = (cone.top - p[:, 1]) / (cone.top - cone.hem)
        share = ease(down, 0.1, 0.78)
        own = 1 - 0.5 * (1 - ease(abs(p[:, 0]), 0, 0.07)) * (1 - ease(down, 0.5, 0.78))
        # スカートの揺れる骨は左右で動きが違うため、裾へ行くほど使わない
        sides = [(bind(np.stack([np.full(len(p), sign * 0.06), p[:, 1], np.full(len(p), cone.center)], 1), tights), share * r)
                 for sign, r in ((side, own), (-side, 1 - own))]
        piece['joints'], piece['weights'] = mix([((piece['joints'], piece['weights']), 1 - share), *sides])
        pieces.append(piece)
    w.add('hakamaPants', 'skirt', pieces + waist(), palette)


def make_wardrobe(parts, by_name, images, paint, bake, index):
    w = Wardrobe(parts, by_name, images, paint, bake, index)
    kimono(w)
    hakama(w)
    obi(w)
    maid(w)
