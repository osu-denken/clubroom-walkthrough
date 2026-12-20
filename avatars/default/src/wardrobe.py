"""Clothing variants derived from the standard avatar's skinned meshes."""

import numpy as np


def hakama_skirt(parts, by_name, images, paint, bake):
    """ひだのある袴を、腰から裾へ広がる筒として作る。揺れ方は、近いスカートの頂点から写す。"""
    skirt = by_name['skirt']
    p = skirt['position']
    top, low = p[:, 1].max(), p[:, 1].min()
    waist = p[p[:, 1] > top - 0.025]
    half = abs(waist[:, 0]).max()
    front, back = waist[:, 2].min(), waist[:, 2].max()
    center, depth = (front + back) / 2, (back - front) / 2
    hem = low - 0.15
    around, down = 97, 13
    t, a = np.meshgrid(np.linspace(0, 1, down), np.linspace(-np.pi, np.pi, around), indexing='ij')
    flare = t ** 0.6
    pleat = 1 + 0.05 * flare * np.cos(a * 16)
    rx, rz = (half + 0.07 * flare) * pleat, (depth + 0.055 * flare) * pleat
    position = np.stack([rx * np.sin(a), top + (hem - top) * t, center - rz * np.cos(a)], 2).reshape(-1, 3).astype('<f4')
    normal = np.stack([np.sin(a) / rx, 0.6 + 0 * a, -np.cos(a) / rz], 2).reshape(-1, 3)
    normal /= np.linalg.norm(normal, axis=1, keepdims=True)
    uv = np.stack([(a + np.pi) / (2 * np.pi), t], 2).reshape(-1, 2) * 0.98 + 0.01
    grid = np.arange(down * around).reshape(down, around)
    q = [grid[:-1, :-1], grid[1:, :-1], grid[1:, 1:], grid[:-1, 1:]]
    triangles = np.stack([q[0], q[2], q[1], q[0], q[3], q[2]], -1).reshape(-1, 3)
    a0, a1, a2 = position[triangles[len(triangles) // 2]]
    if np.cross(a1 - a0, a2 - a0) @ normal[triangles[len(triangles) // 2][0]] < 0:
        triangles = triangles[:, ::-1]
    # 高さを元のスカートに合わせて、近い頂点の骨を使う
    query = position.copy()
    query[:, 1] = top + (query[:, 1] - top) * (top - low) / (top - hem)
    near = ((query[:, None] - p[None]) ** 2).sum(2).argmin(1)
    part = {**skirt, 'name': 'hakamaSkirt', 'position': position, 'normal': normal.astype(skirt['normal'].dtype),
            'uv': uv.astype(skirt['uv'].dtype), 'indices': triangles.ravel().astype(skirt['indices'].dtype),
            'joints': skirt['joints'][near], 'weights': skirt['weights'][near], 'morphs': {}}
    by_name['hakamaSkirt'] = part
    parts.append(part)
    xyz = bake(part, part['position'])
    images['hakamaSkirt'] = np.full((*xyz.shape[:2], 4), 255., dtype=np.float32)
    images['hakamaSkirt'][..., :3] = (47, 53, 74)
    paint('hakamaSkirt', 'hakama', None)
    u = (np.arange(xyz.shape[1]) + 0.5) / xyz.shape[1]
    wave = np.cos((u - 0.01) / 0.98 * 2 * np.pi * 16 - 16 * np.pi)
    for color, where in (((31, 36, 56), wave < -0.55), ((62, 69, 92), wave > 0.75)):
        mask = np.broadcast_to(where, xyz.shape[:2])
        images['hakamaSkirt'][mask, :3] = color
        paint('hakamaSkirt', 'hakama', mask)


def surface_piece(position, source, white, joints=None, weights=None):
    """格子に並んだ点（行, 列, 3）から面を作る。色は、画像を3等分した服の生地（0）、白い布（1）、赤いリボン（2）を使う。"""
    rows, cols = position.shape[:2]
    across = np.gradient(position, axis=1)
    down = np.gradient(position, axis=0)
    normal = np.cross(down, across).reshape(-1, 3)
    normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-12
    points = position.reshape(-1, 3).astype('<f4')
    grid = np.arange(rows * cols).reshape(rows, cols)
    q = [grid[:-1, :-1], grid[1:, :-1], grid[1:, 1:], grid[:-1, 1:]]
    triangles = np.stack([q[0], q[1], q[2], q[0], q[2], q[3]], -1).reshape(-1, 3)
    if joints is None:
        near = ((points[:, None] - source['position'][None]) ** 2).sum(2).argmin(1)
        joints, weights = source['joints'][near], source['weights'][near]
    else:
        joints, weights = np.tile(joints, (len(points), 1)), np.tile(weights, (len(points), 1))
    return {'position': points, 'normal': normal, 'uv': np.tile([(int(white) + 0.5) / 3, 0.5], (len(points), 1)),
            'joints': joints, 'weights': weights, 'indices': triangles}


def join_pieces(name, template, pieces):
    offsets = np.cumsum([0] + [len(p['position']) for p in pieces])
    part = {**template, 'name': name, 'morphs': {}}
    for key in ('position', 'normal', 'uv', 'joints', 'weights'):
        part[key] = np.concatenate([p[key] for p in pieces]).astype(template[key].dtype)
    part['indices'] = np.concatenate([p['indices'] + o for p, o in zip(pieces, offsets)]).astype(np.uint32).ravel()
    return part


def maid_dress(parts, by_name, images, paint, index, divide):
    """ミニスカートとエプロン、肩のふくらんだ長袖、肩と袖口のフリル、胸のリボン、頭のフリルを作る。"""
    skirt, shirt, arms, hair = by_name['skirt'], by_name['shirt'], by_name['arms'], by_name['hair']
    p = skirt['position']
    top, low = p[:, 1].max(), p[:, 1].min()
    waist = p[p[:, 1] > top - 0.025]
    half = abs(waist[:, 0]).max()
    front, back = waist[:, 2].min(), waist[:, 2].max()
    center, depth = (front + back) / 2, (back - front) / 2
    hem = 0.49

    def cone(y0, y1, span, grow, fold, count, white, rows=9, cols=121):
        """腰からの高さに合わせて広がる、波打つ筒の一部。grow は、元の筒より外へ出す長さ。"""
        a = np.linspace(-span, span, cols)
        y = np.linspace(y0, y1, rows)[:, None]
        t = np.clip((top - y) / (top - hem), 0, 1.15)
        flare = t ** 0.75
        wave = 1 + fold * np.linspace(0.3, 1, rows)[:, None] * np.cos(a * count)
        rx = (half + 0.1 * flare + grow) * wave
        rz = (depth + 0.08 * flare + grow) * wave
        position = np.stack([rx * np.sin(a), y + 0 * a, center - rz * np.cos(a)], 2)
        # 骨は、高さを元のスカートに合わせて近い頂点から写す
        query = position.reshape(-1, 3).copy()
        query[:, 1] = top + (query[:, 1] - top) * (top - low) / (top - hem)
        near = ((query[:, None] - p[None]) ** 2).sum(2).argmin(1)
        piece = surface_piece(position, skirt, white, [0, 0, 0, 0], [0, 0, 0, 0])
        piece['joints'], piece['weights'] = skirt['joints'][near], skirt['weights'][near]
        return piece

    apron_hem = hem + 0.045
    skirt_pieces = [
        cone(top, hem, np.pi, 0, 0.05, 14, False, rows=15),
        cone(hem + 0.014, hem - 0.028, np.pi, -0.002, 0.075, 34, True, cols=273),
        cone(top, apron_hem, 1.15, 0.009, 0.022, 14, True, rows=13),
        cone(apron_hem + 0.034, apron_hem + 0.004, 1.18, 0.017, 0.055, 44, True, cols=177),
        cone(apron_hem + 0.008, apron_hem - 0.024, 1.18, 0.018, 0.065, 44, True, cols=177),
        cone(top + 0.012, top - 0.016, np.pi, 0.012, 0, 1, True, rows=3),
    ]

    # 袖。腕の面をふくらませる。肩は大きく、ひじから先は細くして、手首に白いカフスを付ける
    reach = abs(arms['position'][:, 0])
    t = (reach - reach.min()) / (reach.max() - reach.min())
    puff = 0.026 * np.clip(np.sin(np.pi * np.clip(t / 0.5, 0, 1)), 0, 1) ** 0.7 * (t < 0.5)
    offset = 0.006 + puff
    inflated = {**{k: arms[k] for k in ('normal', 'uv', 'joints', 'weights', 'indices')},
                'position': (arms['position'] + arms['normal'] * offset[:, None]).astype('<f4')}

    # 面を手首の位置で切り分け、カフスの縁をまっすぐにする
    def span(piece):
        return (abs(piece['position'][:, 0]) - reach.min()) / (reach.max() - reach.min())

    inflated = divide(inflated, 0.91 - span(inflated))[0]
    cuff, sleeve = divide(inflated, span(inflated) - 0.79)
    cuff['position'] = (cuff['position'] + cuff['normal'] * 0.005).astype('<f4')
    for piece, u in ((sleeve, 1 / 6), (cuff, 1 / 2)):
        used, again = np.unique(piece['indices'], return_inverse=True)
        for key in ('position', 'normal', 'joints', 'weights'):
            piece[key] = piece[key][used]
        piece['indices'] = again.reshape(-1, 3)
        piece['uv'] = np.tile([u, 0.5], (len(used), 1))

    # 肩のフリル。胸当ての脇を通って、前の腰から背中の腰へ、肩を越えて回す
    s = shirt['position']
    frills = []
    for side in (-1, 1):
        x0 = side * 0.062
        column = s[abs(s[:, 0] - x0) < 0.016]
        peak = column[:, 1].max()
        path = []
        for y in np.linspace(0.745, peak, 12):
            band = column[abs(column[:, 1] - y) < 0.022]
            path.append([x0, y, band[:, 2].min() - 0.006])
        ends = column[abs(column[:, 1] - peak) < 0.022]
        path.append([x0, peak + 0.012, ends[:, 2].mean()])
        for y in np.linspace(peak, 0.745, 12):
            band = column[abs(column[:, 1] - y) < 0.022]
            path.append([x0, y, band[:, 2].max() + 0.006])
        path = np.array(path)
        fine = np.linspace(0, 1, 97)
        path = np.stack([np.interp(fine, np.linspace(0, 1, len(path)), path[:, k]) for k in range(3)], 1)
        away = path - [x0, 0.82, path[:, 2].mean()]
        away /= np.linalg.norm(away, axis=1, keepdims=True)
        width = 0.008 + 0.034 * np.sin(np.pi * fine) ** 0.8
        wave = np.sin(fine * 2 * np.pi * 13)
        edge = path + width[:, None] * np.stack([side * np.full(97, 0.95), away[:, 1] * 0.55, away[:, 2] * 0.3], 1)
        edge += wave[:, None] * away * 0.007
        frills.append(surface_piece(np.stack([path, (path + edge) / 2 + away * 0.004, edge]), shirt, True))

    # 袖口のフリル。カフスの端から手の甲へ広げる
    end = reach.min() + 0.91 * (reach.max() - reach.min())
    rim = cuff['position'][span(cuff) > 0.89]
    ruffles = []
    for side in (-1, 1):
        ring = rim[rim[:, 0] * side > 0]
        middle = (ring.max(0) + ring.min(0)) / 2
        radius = np.hypot(ring[:, 1] - middle[1], ring[:, 2] - middle[2]).mean()
        a = np.linspace(0, 2 * np.pi, 97)[::-side]
        wave = np.sin(a * 12)
        rows = [np.stack([side * (end + along) + 0 * a, middle[1] + r * np.cos(a), middle[2] + r * np.sin(a)], 1)
                for along, r in ((-0.008, radius + 0.001), (0.006, radius + 0.01 + 0.002 * wave), (0.019, radius + 0.018 + 0.005 * wave))]
        ruffles.append(surface_piece(np.stack(rows), arms, True))

    # 胸のリボン。襟の下に、左右の輪と垂れを付ける
    def chest(y):
        near = s[(abs(s[:, 0]) < 0.03) & (abs(s[:, 1] - y) < 0.022)]
        return near[:, 2].min() - 0.01

    def strip(lower, upper, side):
        """下の縁と上の縁の点列（x, y, 前への浮き）から帯を作る。"""
        rows = [np.array([[side * x, y, chest(y) - out] for x, y, out in edge]) for edge in (lower, upper)]
        return surface_piece(np.stack(rows)[:, ::side], shirt, 2)

    knot = 0.893
    bow = []
    for side in (-1, 1):
        bow.append(strip([(0.004, knot - 0.006, 0.004), (0.022, knot - 0.017, 0.008), (0.040, knot - 0.015, 0.004)],
                         [(0.004, knot + 0.006, 0.004), (0.022, knot + 0.018, 0.008), (0.040, knot + 0.015, 0.004)], side))
        bow.append(strip([(0.000, knot - 0.008, 0.003), (0.010, knot - 0.030, 0.004), (0.017, knot - 0.052, 0.004)],
                         [(0.008, knot - 0.004, 0.003), (0.022, knot - 0.026, 0.004), (0.032, knot - 0.046, 0.004)], side))
    bow.append(strip([(-0.008, knot - 0.009, 0.011), (0.008, knot - 0.009, 0.011)],
                     [(-0.008, knot + 0.009, 0.011), (0.008, knot + 0.009, 0.011)], 1))

    # 頭のフリル。耳の手前の髪の上に沿わせる
    h = hair['position']
    z0 = -0.045
    xs = np.linspace(-0.082, 0.082, 65)
    ys = np.array([h[(abs(h[:, 0] - x) < 0.014) & (abs(h[:, 2] - z0) < 0.028), 1].max() for x in xs])
    ys = np.convolve(np.pad(ys, 6, mode='edge'), np.ones(13) / 13, mode='valid')
    wave = np.sin(np.linspace(0, 1, 65) * 2 * np.pi * 10)
    taper = np.sin(np.linspace(0.12, 0.88, 65) * np.pi)
    head = [index['Head'], 0, 0, 0], [1, 0, 0, 0]
    base = np.stack([xs, ys + 0.002, np.full(65, z0)], 1)
    crest = np.stack([xs * 1.08, ys + 0.006 + 0.026 * taper + 0.004 * wave, z0 - 0.006 + 0.006 * wave], 1)
    band = np.stack([base + [0, 0.002, -0.012], base + [0, 0.006, 0.006]])
    headdress = [surface_piece(np.stack([base, crest]), hair, True, *head), surface_piece(band, hair, True, *head)]

    for name, template, pieces in (('maidSkirt', skirt, skirt_pieces), ('maidOuter', shirt, [sleeve, cuff, *ruffles, *frills, *bow, *headdress])):
        part = join_pieces(name, template, pieces)
        by_name[name] = part
        parts.append(part)
        image = np.full((64, 96, 4), 255., dtype=np.float32)
        images[name] = image
        for i, (zone, color) in enumerate((('maidDress', (44, 39, 50)), ('apron', (248, 246, 250)), ('obi', (196, 40, 56)))):
            where = np.zeros((64, 96), bool)
            where[:, i * 32:(i + 1) * 32] = True
            image[where, :3] = color
            paint(name, zone, where)


def make_wardrobe(parts, by_name, images, paint, bake, shell, index, divide):
    def garment(name, source, shape, design):
        original = by_name[source]
        part = {**original, 'name': name, 'position': original['position'].copy(), 'uv': original['uv'].copy(),
                'joints': original['joints'].copy(), 'weights': original['weights'].copy(), 'morphs': {}}
        shape(part)
        by_name[name] = part
        parts.append(part)
        xyz = bake(part, part['position'])
        x, y, z = np.nan_to_num(xyz).transpose(2, 0, 1)
        images[name] = np.full((*x.shape, 4), 255., dtype=np.float32)
        for zone, color, where in design(x, y, z):
            if where is None:
                images[name][..., :3] = color
            else:
                images[name][where, :3] = color
            paint(name, zone, where)

    def jacket(part):
        p = part['position']
        sleeve = np.clip((abs(p[:, 0]) - 0.16) / 0.19, 0, 1)
        p[:, 1] -= sleeve * np.clip((0.94 - p[:, 1]) * 1.35, 0, 0.13)
        p[:, 2] += sleeve * (p[:, 2] - 0.093) * 0.38

    def unchanged(part):
        pass

    def inflate(part):
        part['position'] = (part['position'] + part['normal'] * 0.003).astype('<f4')

    def kimono(x, y, z):
        front = (z < 0.06) & (abs(x) < 0.15)
        # 襟はY字。手前の襟が右の首元から左脇へ通り、奥の襟は重なる位置で止める
        lean = (y - 0.875) * 0.62
        wrap = front & (y > 0.765) & ((abs(x - lean) < 0.017) | ((y > 0.875) & (abs(x + lean) < 0.017)))
        cuff = abs(x) > 0.408
        obi = (abs(x) < 0.157) & (y > 0.704) & (y < 0.765)
        return [('kimono', (51, 95, 107), None), ('kimonoTrim', (237, 222, 181), wrap | cuff),
                ('obi', (142, 55, 64), obi), ('kimonoTrim', (237, 222, 181), obi & (abs(y - 0.736) < 0.004))]

    def maid(x, y, z):
        front = (z < 0.05) & (abs(x) < 0.12)
        bib = front & (abs(x) < 0.062) & (y < 0.872)
        lace = bib & ((abs(abs(x) - 0.03) < 0.003) | (abs(y - 0.864) < 0.004))
        collar = (abs(x) < 0.05) & (y > 0.908)
        jabot = front & (y <= 0.908) & (y > 0.868) & (abs(x) < 0.006 + (0.908 - y) * 0.3)
        return [('maidDress', (44, 39, 50), None), ('apron', (248, 246, 250), bib | collar | jabot),
                ('apron', (206, 202, 218), lace)]

    def hakama_pants(part):
        p = part['position']
        drape = np.clip((0.595 - p[:, 1]) / 0.13, 0, 1)
        side = np.sign(p[:, 0])
        p[:, 1] -= 0.29 * drape
        p[:, 0] += (p[:, 0] - side * 0.078) * 0.48 * drape
        p[:, 2] = 0.074 + (p[:, 2] - 0.074) * (1 + 0.46 * drape)
        leg = np.clip((0.50 - p[:, 1]) / 0.12, 0, 1)
        lower = np.where(p[:, 0] < 0, index['LeftLowerLeg'], index['RightLowerLeg'])
        upper = np.where(p[:, 0] < 0, index['LeftUpperLeg'], index['RightUpperLeg'])
        rows = leg > 0
        part['joints'][rows] = np.stack([upper, lower, upper, upper], 1)[rows]
        part['weights'][rows] = np.stack([1 - leg, leg, leg * 0, leg * 0], 1)[rows]

    def hakama(x, y, z):
        crease = (np.cos(x * 215) > 0.68) & (y < 0.68)
        return [('hakama', (47, 53, 74), None), ('hakama', (31, 36, 56), crease),
                ('hakama', (66, 73, 96), (np.cos(x * 215) < -0.8) & (y < 0.68))]

    garment('kimonoOuter', 'jacket', jacket, kimono)
    garment('kimonoInner', 'shirt', unchanged, kimono)
    garment('maidInner', 'shirt', inflate, maid)
    maid_dress(parts, by_name, images, paint, index, divide)
    hakama_skirt(parts, by_name, images, paint, bake)
    garment('hakamaPants', 'shorts', hakama_pants, hakama)
