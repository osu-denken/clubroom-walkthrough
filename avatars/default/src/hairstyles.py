"""標準アバターの追加髪型。標準の髪と同じ球面に沿って、厚みのある房を並べる。長さは mm、角度は度で指定する。"""

import numpy as np

CENTER = np.array([0, 1131, 73.0])  # 標準の髪の丸みの中心
RADIUS = 186  # 標準の髪の表面までの距離
QUARTER = RADIUS * np.pi / 2  # 頭頂から中心の高さまで、表面に沿って測った長さ
TILE = 32, 96  # 房1つに割り当てる画像の大きさ
LIGHT, EDGE = np.array([241, 244, 254.0]), np.array([207, 215, 241.0])
# 断面。表側は縁を立てて厚みを見せ、裏側は浅く閉じる
ACROSS = np.array([-1, -0.97, -0.86, -0.6, -0.3, 0, 0.3, 0.6, 0.86, 0.97, 1, 0.6, -0.6, -1])
BULGE = np.array([0, 0.42, 0.7, 0.88, 0.97, 1, 0.97, 0.88, 0.7, 0.42, 0, -0.35, -0.35, 0])
COLUMN = np.array([1, 2.5, 5, 10, 13, 15.5, 18, 21, 26, 28.5, 30, 30.5, 30.5, 30.5])


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def ease(x, low, high):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


def curve(points, rows):
    """各制御点を通る Catmull-Rom 曲線。"""
    points = np.array(points, float)
    padded = np.concatenate([2 * points[:1] - points[1:2], points, 2 * points[-1:] - points[-2:-1]])
    at = np.linspace(0, len(points) - 1, rows)
    i = np.minimum(at.astype(int), len(points) - 2)
    t = (at - i)[:, None]
    a, b, c, d = (padded[i + j] for j in range(4))
    return b + 0.5 * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)))


def outward(points):
    """頭の表面の外向き。中心より下は、真横へ向ける。"""
    d = points - CENTER
    d[..., 1] = np.maximum(d[..., 1], 0)
    return unit(d)


def drape(points, lift):
    """高さと向きを保ち、点を頭の表面から lift だけ離れた位置へ移す。"""
    out = outward(points)
    low = np.minimum(points[..., 1:2] - CENTER[1], 0) * [0, 1, 0]
    return CENTER + out * (RADIUS + lift) + low


def on_head(turn, y):
    """正面から測った角度と高さを、表面の点と、頭頂からの長さに直す。"""
    rise = np.clip((y - CENTER[1]) / RADIUS, 0, 1)
    return turn, np.where(y > CENTER[1], QUARTER - RADIUS * np.arcsin(rise), QUARTER + CENTER[1] - y)


class Style:
    def __init__(self, index, position):
        self.index, self.position = index, position * 1000
        self.pieces, self.colors, self.tips = [], [], []

    def bind(self, points, chain, free):
        """根元は頭に固定し、毛先へ向けて骨の列に沿って揺らす。"""
        joints, weights = np.zeros((len(points), 4), np.uint8), np.zeros((len(points), 4), np.float32)
        joints[:, 0], weights[:, 0] = self.index['Head'], 1
        if chain:
            bones = np.array([self.index[n] for n in chain])
            levels = self.position[bones, 1]
            k = np.clip(np.searchsorted(-levels, -points[:, 1]) - 1, 0, len(bones) - 2)
            share = np.clip((levels[k] - points[:, 1]) / (levels[k] - levels[k + 1]), 0, 1)
            joints[:, 1], joints[:, 2] = bones[k], bones[k + 1]
            weights[:, 0], weights[:, 1], weights[:, 2] = 1 - free, free * (1 - share), free * share
        return joints, weights

    def add(self, grid, normal, joints, weights, column, color, tip):
        rows, columns = grid.shape[:2]
        a = np.arange(rows * columns).reshape(rows, columns)[:-1, :-1]
        x, y = np.meshgrid(column, np.linspace(1.5, TILE[1] - 2.5, rows))
        self.pieces.append({
            'position': (grid.reshape(-1, 3) / 1000).astype('<f4'), 'normal': unit(normal).reshape(-1, 3).astype('<f4'),
            'indices': np.stack([a, a + 1, a + columns, a + 1, a + columns + 1, a + columns], -1).ravel(),
            'joints': joints, 'weights': weights, 'uv': np.stack([x.ravel(), y.ravel()], 1),
        })
        self.colors.append(np.clip(color, 0, 255))
        self.tips.append(tip)

    def tube(self, path, width, thick, face, chain=None, free=0.4, tint=None, lift=None, ribbon=False):
        """中心線に沿って断面をつなぐ。lift を渡すと、断面も頭の丸みに沿わせる。"""
        rows = len(path)
        along = unit(np.gradient(path, axis=0))
        side = unit(np.cross(along, face))
        front = unit(np.cross(side, along))
        flat = path[:, None] + side[:, None] * (ACROSS * width[:, None])[..., None]
        raised = (BULGE * thick[:, None])[..., None]
        grid = flat + front[:, None] * raised if lift is None else drape(flat, lift[:, None, None] + raised)
        # 隣の行・列との傾きから向きを決め、表側は頭の丸みへ寄せて陰を整える
        ring = np.concatenate([grid[:, -2:-1], grid, grid[:, 1:2]], 1)
        normal = unit(np.cross(ring[:, 2:] - ring[:, :-2], np.gradient(grid, axis=0)))
        normal *= np.where((normal[:, 3:8] * front[:, None]).sum((1, 2), keepdims=True) < 0, -1, 1)
        smooth = (np.array([0, 0, 0.45, 0.8, 0.85, 0.85, 0.85, 0.8, 0.45, 0, 0, 0, 0, 0]) * (0 if ribbon else 1))[None, :, None]
        normal = normal * (1 - smooth) + outward(grid.copy()) * smooth
        grid = np.concatenate([grid, np.repeat(grid[-1:].mean(1, keepdims=True), len(ACROSS), 1)])
        normal = np.concatenate([normal, normal[-1:] * 0.3 + along[-1]])
        t = np.append(np.linspace(0, 1, rows), 1)
        joints, weights = self.bind(grid.reshape(-1, 3), chain, np.repeat(free * ease(t, 0.3, 1), len(ACROSS)))

        u, v = np.meshgrid(np.linspace(-1, 1, TILE[0]), np.linspace(0, 1, TILE[1]))
        y = np.interp(v, t, grid[:, 5, 1])
        rim = ease(abs(u), 0.7, 0.92)
        if ribbon:
            color = np.array([52, 62, 104.0]) + (rim * 0.8 + 0.12 * np.sin(v * 9))[..., None] * [40, 48, 62]
            tip = np.full(u.shape, -1.0)
        else:
            # 毛先から細い筋を入れる。筋の位置と長さは房ごとに変える
            seed = len(self.pieces) * 2.39996
            line = sum(np.exp(-(((u - at - 0.12 * (1 - v)) / 0.05) ** 2)) * ease(v, start, 1)
                       for at, start in ((0.32 * np.sin(seed), 0.42), (-0.42 + 0.2 * np.cos(seed), 0.62)))
            tip = np.zeros(u.shape) if tint is None else tint[2] * ease(-y, -tint[0], -tint[1])
            color = LIGHT + (EDGE - LIGHT) * np.clip(rim * 0.75 + line * 0.4, 0, 1)[..., None] + tip[..., None] * [-119, -48, -6]
        self.add(grid, normal, joints, weights, COLUMN, color, tip)

    def lock(self, points, tip=5, thick=None, rows=22, **options):
        """頭に沿う房。制御点は (正面からの角度, 高さ, 半幅, 表面からの高さ)。tip は大きいほど毛先の近くまで太く、None で切りそろえる。"""
        points = np.array(points, float)
        points[:, 1] = on_head(points[:, 0], points[:, 1])[1]
        turn, length, width, lift = curve(points, rows).T
        turn, rise = np.radians(turn), np.maximum(0, np.pi / 2 - length / RADIUS)
        out = np.stack([np.sin(turn) * np.cos(rise), np.sin(rise), -np.cos(turn) * np.cos(rise)], 1)
        path = CENTER + out * (RADIUS + lift[:, None]) - np.maximum(length - QUARTER, 0)[:, None] * [0, 1, 0]
        t = np.linspace(0, 1, rows)
        if tip:
            width = width * (1 - t**tip) ** 0.75
        width = np.maximum(width, 0.4)
        depth = np.clip(0.3 * width, 0, thick or 10)
        self.tube(path, width, depth, out, lift=lift, **options)

    def free(self, points, tip=4, ratio=0.4, rows=22, face=None, **options):
        """頭から離れて垂れる房。制御点は (x, y, z, 半幅)。"""
        guide = curve(points, rows)
        path, width = guide[:, :3], guide[:, 3]
        if tip:
            width = width * (1 - np.linspace(0, 1, rows) ** tip) ** 0.75
        width = np.maximum(width, 0.4)
        self.tube(path, width, ratio * width, outward(path.copy()) if face is None else np.array(face, float), **options)

    def cap(self, hem, tint):
        """房の間から地肌を見せないための下地。hem は角度ごとの下端の高さ。"""
        rows, columns = 20, 49
        turn = np.linspace(-np.pi, np.pi, columns)
        low = np.interp(np.degrees(abs(turn)), *hem)
        length = np.linspace(0, 1, rows)[:, None] * on_head(0, low)[1]
        rise = np.maximum(0, np.pi / 2 - length / RADIUS)
        out = np.stack([np.sin(turn) * np.cos(rise), np.sin(rise), -np.cos(turn) * np.cos(rise)], -1)
        below = np.maximum(length - QUARTER, 0)
        # 首へ向けてすぼめる
        radius = RADIUS - 7 - 62 * ease(below, 60, 165)
        grid = CENTER + out * radius[..., None] - below[..., None] * [0, 1, 0]
        joints, weights = self.bind(grid.reshape(-1, 3), None, 0)
        u, v = np.meshgrid(np.linspace(0, 1, TILE[0]), np.linspace(0, 1, TILE[1]))
        # 高さは角度ごとに違うため、画像の位置ごとに求める
        y = CENTER[1] + RADIUS * np.sin(np.pi / 2 - np.minimum(v * np.interp(u, np.linspace(0, 1, columns), length[-1]), QUARTER) / RADIUS)
        y -= np.maximum(v * np.interp(u, np.linspace(0, 1, columns), length[-1]) - QUARTER, 0)
        tip = tint[2] * ease(-y, -tint[0], -tint[1])
        color = LIGHT + (EDGE - LIGHT) * (0.75 * ease(-y, -1130, -1040))[..., None] + tip[..., None] * [-119, -48, -6]
        self.add(grid, out, joints, weights, np.linspace(1.5, 29.5, columns), color, tip)

    def ahoge(self):
        self.free([(2, 1268, -14, 6), (-2, 1291, -20, 8), (12, 1311, -23, 8), (34, 1314, -26, 6), (52, 1302, -31, 3)],
                  tip=3, ratio=0.6, rows=14, face=[0, 1, -0.6])
        piece = self.pieces[-1]
        amount = np.repeat(ease(np.linspace(0, 1, 15), 0.1, 0.8), len(ACROSS))
        piece['joints'][:, 1] = self.index['Hair Ahoge']
        piece['weights'][:, 0], piece['weights'][:, 1] = 1 - amount, amount

    def result(self, combine):
        # 房ごとの画像を1枚に並べる。塗り分けのマスクも同じ配置にする
        width, height = TILE
        rows = (len(self.pieces) + 15) // 16
        image = np.full((rows * height, 16 * width, 4), [*LIGHT, 255], np.uint8)
        mask = np.zeros(image.shape[:2])
        for slot, (piece, color, tip) in enumerate(zip(self.pieces, self.colors, self.tips)):
            left, top = slot % 16 * width, slot // 16 * height
            area = np.s_[top : top + height, left : left + width]
            image[area][..., :3], mask[area] = color, tip
            piece['uv'] = (piece['uv'] + [left + 0.5, top + 0.5]) / image.shape[1::-1]
        return combine(self.pieces), image, mask


def clear(piece, clips):
    """髪飾りが埋まらないように、その裏へ重なる髪を押し下げる。"""
    q = piece['position'].astype(float) * 1000 - CENTER
    size = np.linalg.norm(q, axis=1)
    toward = q / size[:, None]
    for clip in clips:
        c = clip * 1000 - CENTER
        radius = np.linalg.norm(c, axis=1)
        middle = unit(c.mean(0))
        # 髪飾りの広がりの中では裏面より下、その外では離れるほど緩やかに戻す
        reach = np.linalg.norm(c / radius[:, None] - middle, axis=1).max() * RADIUS
        away = np.linalg.norm(toward - middle, axis=1) * RADIUS
        limit = radius.min() - 4 + 34 * ease(away, reach, reach + 60)
        # 押し下げた後も、房の重なる順を保つ
        size = np.minimum(size, limit + 0.15 * (size - limit))
    return {**piece, 'position': ((toward * size[:, None] + CENTER) / 1000).astype('<f4')}


def hairstyle(part, style, index, position, combine, clips=()):
    """髪型の形・画像・毛先の色の割合を返す。clips は、前髪に重なる髪飾りの頂点。"""
    made = Style(index, position)
    if part == 'front':
        front_hair(made, style)
        made.pieces = [clear(piece, clips) for piece in made.pieces]
    elif part == 'back':
        back_hair(made, style)
    else:
        half_twin(made, style)
    return made.result(combine)


# 前髪の房。角度は正が向かって左。付け根は標準の後ろ髪の頭頂部の下へ沈め、髪飾りを隠さない高さに収める
FRONT = {
    # 向かって左寄りの分け目から、右へ大きく流す
    'bob': [
        (6, [(20, 1303, 16, -12), (31, 1258, 32, -7), (39, 1180, 30, -3), (43, 1110, 24, 0), (39, 1046, 15, -5)]),
        (5, [(20, 1303, 16, -12), (24, 1258, 27, -5), (27, 1190, 26, 0), (30, 1130, 21, 1), (37, 1082, 11, -2)]),
        (6, [(16, 1303, 16, -12), (-14, 1262, 34, -9), (-33, 1190, 35, -6), (-41, 1115, 28, -2), (-46, 1042, 15, -4)]),
        (5, [(17, 1303, 16, -12), (-2, 1254, 34, -6), (-17, 1184, 36, -3), (-26, 1122, 27, -4), (-38, 1068, 13, -10)]),
        (5, [(18, 1303, 16, -12), (10, 1252, 32, -3), (1, 1188, 35, 2), (-7, 1134, 27, -2), (-20, 1086, 12, -12)]),
    ],
    # 眉の高さで裾をほぼ一直線にそろえ、細い毛束を重ねて切り口を軽くする
    'twin': [
        (6, [(28, 1303, 16, -12), (37, 1250, 30, -10), (43, 1180, 31, -7), (45, 1110, 27, -5), (43, 1036, 15, -9)]),
        (6, [(-28, 1303, 16, -12), (-37, 1250, 30, -10), (-43, 1180, 31, -7), (-45, 1110, 27, -5), (-43, 1036, 15, -9)]),
        (30, [(20, 1303, 16, -12), (28, 1255, 29, -6), (31, 1185, 35, -3), (32, 1135, 34, -8), (32, 1092, 29, -16)]),
        (30, [(-20, 1303, 16, -12), (-28, 1255, 29, -6), (-31, 1185, 35, -3), (-32, 1135, 34, -8), (-32, 1093, 29, -16)]),
        (30, [(8, 1303, 16, -12), (12, 1255, 33, -3), (12, 1190, 40, 0), (12, 1140, 39, -5), (12, 1101, 36, -13)]),
        (30, [(-10, 1303, 16, -12), (-12, 1255, 33, -1), (-12, 1190, 40, 3), (-12, 1140, 39, -2), (-12, 1099, 36, -11)]),
        (5, [(2, 1300, 9, -10), (1, 1250, 14, 1), (-1, 1190, 15, 6), (0, 1140, 13, 3), (4, 1094, 7, -7)]),
        (5, [(-22, 1300, 9, -10), (-25, 1250, 13, -2), (-25, 1190, 14, 2), (-25, 1135, 12, -2), (-28, 1088, 6, -11)]),
        (5, [(20, 1300, 9, -10), (23, 1250, 12, -3), (24, 1190, 13, 1), (26, 1138, 11, -3), (24, 1090, 6, -12)]),
    ],
    # 眉にかかる長さで丸くまとめ、毛先を内側へ入れる
    'mash': [
        (9, [(28, 1303, 16, -12), (37, 1250, 30, -10), (43, 1180, 32, -5), (45, 1110, 31, -2), (43, 1038, 25, -10)]),
        (9, [(-28, 1303, 16, -12), (-37, 1250, 30, -10), (-43, 1180, 32, -5), (-45, 1110, 31, -2), (-43, 1038, 25, -10)]),
        (9, [(18, 1303, 16, -12), (26, 1255, 31, -4), (30, 1185, 34, 2), (31, 1125, 33, 1), (29, 1068, 27, -14)]),
        (9, [(-18, 1303, 16, -12), (-26, 1255, 31, -4), (-29, 1185, 35, 2), (-30, 1125, 33, 1), (-29, 1066, 27, -14)]),
        (9, [(-7, 1303, 16, -12), (-12, 1255, 32, 0), (-16, 1190, 36, 4), (-17, 1130, 34, 0), (-14, 1080, 28, -16)]),
        (9, [(5, 1303, 16, -12), (7, 1255, 34, 3), (8, 1190, 40, 9), (9, 1130, 38, 4), (7, 1076, 30, -14)]),
    ],
    # 分け目の根元を立ち上げ、眉にかかりながら左右へ流す
    'wolf': [
        (5, [(12, 1304, 16, -10), (30, 1266, 32, -4), (40, 1196, 38, -2), (45, 1118, 31, 0), (56, 1036, 15, 14)]),
        (5, [(8, 1304, 16, -10), (-20, 1270, 32, -4), (-37, 1200, 39, -2), (-43, 1122, 32, 0), (-55, 1036, 15, 14)]),
        (5, [(10, 1303, 15, -8), (17, 1252, 31, 1), (23, 1190, 34, 3), (33, 1124, 25, 0), (48, 1066, 11, 8)]),
        (5, [(9, 1303, 15, -8), (-4, 1254, 32, 1), (-17, 1190, 35, 5), (-30, 1124, 26, 1), (-46, 1060, 12, 8)]),
        (5, [(10, 1303, 14, -6), (6, 1250, 27, 6), (1, 1192, 33, 9), (-10, 1138, 25, 3), (-25, 1084, 11, -4)]),
    ],
}


def front_hair(made, style):
    for tip, points in FRONT[style]:
        turn = points[-1][0]
        name = 'Hair Fringe' if abs(turn) < 25 else 'Hair Fringe Side.' + ('R' if turn > 0 else 'L')
        made.lock(points, tip, chain=[f'{name} {k}' for k in (1, 2, 3)], free=0.4)


def back_hair(made, style):
    tint = (1065, 965, 0.6) if style != 'wolf' else (1040, 910, 0.65)
    hem = {'bob': 1000, 'mash': 972, 'wolf': 950}[style]
    made.cap(([0, 34, 44, 62, 80, 180], [1225, 1215, 1130, 1050, 1015, hem]), tint)

    def pair(points, tip=6, bone='Hair Temple', count=4, **options):
        for side, suffix in ((1, 'R'), (-1, 'L')):
            chain = [f'{bone}.{suffix} {k}' for k in range(1, count + 1)]
            made.lock([(turn * side, *rest) for turn, *rest in points], tip, chain=chain, tint=tint, **options)

    def rear(turn, points, tip, **options):
        if abs(turn) < 160:
            pair([(turn + p[0], *p[1:]) for p in points], tip, 'Hair Side Rear', **options)
        else:
            made.lock([(turn + p[0], *p[1:]) for p in points], tip, tint=tint, **options)

    if style == 'bob':
        # 顔の横から後ろまで長さをそろえ、毛先を内側へ丸める
        for i, turn in enumerate((150, 104, 180, 127, 82)):
            level, drop = (0, 5, 5, 0, 5)[i], (0, 2, -3, 3, 6)[i]
            rear(turn, [(0, 1310, 16, -18), (0, 1255, 40, level - 3), (0, 1160, 48, 5 + level), (0, 1070, 49, 13 + level),
                        (1, 1012, 46, 9 + level), (2, 972 + drop, 38, -18 + level)], 9)
        pair([(40, 1308, 14, -8), (52, 1252, 30, 1), (58, 1165, 33, 6), (59, 1075, 31, 8), (57, 1010, 26, 3), (52, 968, 19, -14)], 8)
        pair([(48, 1300, 14, -6), (66, 1240, 24, 8), (71, 1160, 26, 14), (72, 1080, 24, 17), (70, 1020, 19, 11), (65, 978, 13, -6)], 6)
    elif style == 'mash':
        # 襟足を首に沿わせ、上の段を丸くかぶせる
        for turn, low in ((180, 966), (150, 970), (124, 982), (102, 998)):
            rear(turn, [(0, 1150, 34, -14), (0, 1090, 42, -14), (1, 1040, 40, -32), (3, low, 26, -58)], 5)
        for i, turn in enumerate((156, 112, 180, 134, 88)):
            level = (0, 5, 6, 3, 0)[i]
            rear(turn, [(0, 1310, 16, -18), (0, 1255, 38, 5 + level), (0, 1175, 45, 13 + level), (1, 1105, 43, 13 + level),
                        (3, 1040 + 3 * (i % 3), 30, -8 + level)], 5)
        pair([(40, 1308, 14, -8), (52, 1252, 30, 2), (59, 1170, 34, 8), (61, 1095, 31, 7), (57, 1022, 20, -6)], 5)
        pair([(50, 1300, 14, -6), (68, 1242, 26, 9), (75, 1168, 30, 15), (77, 1105, 26, 12), (73, 1046, 16, -2)], 5)
    else:
        # 襟足を長く残し、上の段も毛先を外へ跳ねさせる
        for turn, low, width in ((165, 902, 26), (180, 890, 25), (142, 915, 27), (120, 938, 25)):
            rear(turn, [(0, 1160, 34, -12), (0, 1080, 42, -16), (0, 1015, 40, -42), (2, 955, width + 5, -48), (6, low, 13, -26)], 4)
        for i, turn in enumerate((158, 112, 180, 135, 88)):
            level = (0, 5, 6, 3, 0)[i]
            rear(turn, [(0, 1310, 16, -18), (0, 1255, 38, 5 + level), (0, 1180, 43, 12 + level), (1, 1115, 37, 6 + level),
                        (4, 1064, 24, 12 + level), (8, 1034 + 5 * (i % 3), 10, 36 + level)], 4)
        pair([(40, 1308, 14, -8), (52, 1252, 30, 2), (59, 1170, 32, 7), (61, 1090, 27, 3), (58, 1020, 19, 0), (62, 966, 9, 12)], 4)
        pair([(50, 1300, 14, -6), (68, 1242, 26, 9), (76, 1172, 29, 13), (80, 1110, 23, 9), (86, 1068, 14, 24), (92, 1052, 6, 48)], 4)
    made.ahoge()


def half_twin(made, suffix):
    side = -1 if suffix == 'L' else 1
    chain = [f'Hair Outer.{suffix} {k}' for k in range(1, 6)]
    knot = np.array([194, 1206, 122.0])

    def tail(points, **options):
        points = [((knot[0] + x) * side, knot[1] + y, knot[2] + z, w) for x, y, z, w in points]
        made.free(points, **{'chain': chain, 'free': 0.7, 'tint': (960, 790, 0.75), **options})

    # 頭の横から結び目へ集めた髪
    for turn, y in ((82, 1232), (128, 1236), (104, 1258)):
        made.lock([(turn * side, y, 10, -6), ((turn * 0.55 + 47) * side, (y + 1206) / 2 + 8, 21, 14), (104 * side, 1206, 14, 27)], None)
    # 結び目から外へ膨らみ、先を細くまとめる
    tail([(-4, 2, 2, 11), (30, 6, 14, 22), (54, -50, 28, 36), (62, -140, 40, 41), (62, -240, 48, 36), (50, -330, 50, 23), (30, -392, 44, 9)], tip=7, ratio=0.9)
    tail([(-2, 2, -4, 10), (30, 8, -8, 18), (62, -38, -6, 27), (78, -120, 4, 30), (84, -205, 16, 25), (98, -276, 26, 14), (122, -318, 30, 5)], tip=5, ratio=0.7)
    tail([(0, 0, 8, 9), (24, 0, 32, 17), (38, -56, 54, 25), (42, -140, 70, 28), (38, -230, 78, 23), (44, -306, 82, 13), (62, -352, 86, 5)], tip=5, ratio=0.7)

    # 結び目に付けたリボン
    def ribbon(points, **options):
        tail(points, chain=None, tint=None, ribbon=True, **options)

    face = [side, 0.35, -0.5]
    for loop in ([(12, 4, -8, 6), (18, 26, -34, 15), (20, 36, -62, 20), (16, 26, -80, 14)], [(16, 4, 8, 6), (36, 26, 28, 15), (46, 34, 50, 20), (48, 22, 66, 14)]):
        ribbon(loop, tip=None, ratio=0.35, rows=12, face=face)
    for end in ([(16, 0, -8, 5), (30, -34, -26, 10), (40, -76, -36, 13), (48, -116, -46, 15)], [(20, 0, 4, 5), (44, -32, 10, 10), (62, -68, 14, 13), (76, -104, 16, 15)]):
        ribbon(end, tip=None, ratio=0.18, rows=12, face=face)
    ribbon([(16, 16, 0, 10), (21, 0, 0, 13), (16, -16, 0, 10)], tip=None, ratio=0.9, rows=8, face=face)
