# geometry.glb と Texture/ から、標準アバター（avatars/kernel.vrm・avatars/shell.vrm）を作る
#   python package.py [kernel] [shell] [pixel] [voxel] [--export] [--output フォルダー]
# 名前を省略すると、カーネルとシェルを作る。ピクセルとボクセルは、metaroom のサンプルに置く色違い。
# カーネルは長い髪とスカート、シェルは短い髪と半ズボン、細めのつり目
# --export は、塗り替えた後のテクスチャを export/<名前>/ に書き出す。
# 編集した画像を override/<名前>/ に同じファイル名で置くと、次に作るときにその画像を使用する
import argparse
import io
import json
import re
import struct
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from functools import cache
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageOps
from crotch import close_crotch
from hairstyles import hairstyle
from trousers import body_spheres, fit_hakama, fit_shorts
from wardrobe import make_wardrobe

HERE = Path(__file__).resolve().parent
# サンプル（metaroom の sample/avatars/）の2体。形は base と同じで、ネクタイ・髪飾り・袖の文字を除き、色を変えて、目を「より細め」にする
SAMPLE_COLORS = {
    'jacket': '#f1e5d1', 'accent': '#436557', 'line': '#93ae98', 'shirt': '#735651', 'bottom': '#3f4845', 'frill': '#dfd9ce',
    'inner': '#d3dccd', 'socks': '#474640', 'warmers': '#ddd1bf', 'shoes': '#eee5d6', 'shoeAccent': '#50635b',
}
VARIANTS = {
    'kernel': {'title': 'Kernel', 'base': 'kernel'},
    'shell': {'title': 'Shell', 'base': 'shell'},
    'pixel': {'title': 'Pixel', 'base': 'kernel', 'plain': True, 'eyes': 'narrower', 'colors': {**SAMPLE_COLORS, 'eyes': '#a66d34'}},
    'voxel': {'title': 'Voxel', 'base': 'shell', 'plain': True, 'eyes': 'narrower', 'colors': {**SAMPLE_COLORS, 'eyes': '#a66d34'}},
}
parser = argparse.ArgumentParser()
parser.add_argument('names', nargs='*', metavar='name', help=' / '.join(VARIANTS))
parser.add_argument('--export', action='store_true')
parser.add_argument('--output', type=Path, default=HERE.parents[1])
args = parser.parse_args()
targets = args.names or ['kernel', 'shell']
if unknown := set(targets) - set(VARIANTS):
    parser.error(f'unknown: {" ".join(sorted(unknown))}')
if len(targets) > 1:
    # 同時に作る
    options = ['--output', str(args.output), *(['--export'] if args.export else [])]
    running = [subprocess.Popen([sys.executable, __file__, name, *options]) for name in targets]
    sys.exit(max([abs(p.wait()) for p in running]))
TARGET = targets[0]
VARIANT = VARIANTS[TARGET]
SHELL, PLAIN_STYLE = VARIANT['base'] == 'shell', VARIANT.get('plain', False)
source, textures, output = HERE / 'geometry.glb', HERE / 'Texture', args.output / f'{TARGET}.vrm'
raw = Path(source).read_bytes()
size = struct.unpack('<I', raw[12:16])[0]
gltf = json.loads(raw[20 : 20 + size])
binary = raw[28 + size :]

TYPES = {5121: '<u1', 5123: '<u2', 5125: '<u4', 5126: '<f4'}
WIDTH = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}


def read(index):
    a = gltf['accessors'][index]
    n, t = WIDTH[a['type']], np.dtype(TYPES[a['componentType']])
    out = np.zeros((a['count'], n), t)
    if 'bufferView' in a:
        v = gltf['bufferViews'][a['bufferView']]
        start = v.get('byteOffset', 0) + a.get('byteOffset', 0)
        out = np.frombuffer(binary, t, a['count'] * n, start).reshape(-1, n).copy()
    if 'sparse' in a:
        s = a['sparse']
        i, v = s['indices'], s['values']
        at = lambda k: gltf['bufferViews'][k['bufferView']].get('byteOffset', 0) + k.get('byteOffset', 0)
        rows = np.frombuffer(binary, TYPES[i['componentType']], s['count'], at(i))
        out[rows] = np.frombuffer(binary, t, s['count'] * n, at(v)).reshape(-1, n)
    return out


# ---- 骨。回転を持たない骨に直す ----
nodes = gltf['nodes']
parent = {c: i for i, n in enumerate(nodes) for c in n.get('children', [])}


def local(n):
    x, y, z, w = n.get('rotation', [0, 0, 0, 1])
    m = np.eye(4)
    m[:3, :3] = [
        [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)],
        [2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)],
        [2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)],
    ]
    m[:3, :3] *= n.get('scale', [1, 1, 1])
    m[:3, 3] = n.get('translation', [0, 0, 0])
    return m


def world(i):
    return (world(parent[i]) if i in parent else np.eye(4)) @ local(nodes[i])


skin = gltf['skins'][0]['joints']
names = [nodes[j]['name'] for j in skin]
index = {n: i for i, n in enumerate(names)}
position = np.array([world(j)[:3, 3] for j in skin])
up = [skin.index(parent[j]) if parent.get(j) in skin else -1 for j in skin]

# ---- 材質ごとに形を集める ----
parts = []
for n in nodes:
    if 'mesh' not in n:
        continue
    m = gltf['meshes'][n['mesh']]
    keys = m.get('extras', {}).get('targetNames', [])
    for p in m['primitives']:
        a = p['attributes']
        count = len(read(a['POSITION']))
        parts.append(
            {
                'name': gltf['materials'][p['material']]['name'][2:],
                'position': read(a['POSITION']),
                'normal': read(a['NORMAL']),
                'uv': read(a['TEXCOORD_0']),
                'joints': read(a['JOINTS_0']),
                'strand': np.full(count, n['name'] != 'Hair Base'),
                'weights': read(a['WEIGHTS_0']),
                'indices': read(p['indices'])[:, 0],
                'morphs': {k: read(t['POSITION']) for k, t in zip(keys, p.get('targets', []))},
            }
        )


def merge(name):
    group = [p for p in parts if p['name'] == name]
    offset, indices = 0, []
    for p in group:
        indices.append(p['indices'].astype(np.uint32) + offset)
        offset += len(p['position'])
    joined = {k: np.concatenate([p[k] for p in group]) for k in ('position', 'normal', 'uv', 'joints', 'weights', 'strand')}
    return {'name': name, 'indices': np.concatenate(indices), 'morphs': group[0]['morphs'], **joined}


ORDER = ['head', 'face', 'detail', 'skin', 'torso', 'arms', 'tights', 'feet', 'hair', 'ears', 'shirt', 'jacket', 'tie', 'skirt', 'boots']
parts = [merge(n) for n in ORDER]
by_name = {p['name']: p for p in parts}

# 頂点ごとに、つながった部分の番号を返す（テクスチャの継ぎ目で分かれた頂点は同じ位置なら1つとみなす）
def pieces(part):
    _, weld = np.unique(part['position'].round(5), axis=0, return_inverse=True)
    weld = weld.ravel()
    piece = np.arange(weld.max() + 1)
    triangles = weld[part['indices']].reshape(-1, 3)
    while True:
        lowest = piece.copy()
        np.minimum.at(lowest, triangles, piece[triangles].min(1, keepdims=True))
        lowest = lowest[lowest]
        if (lowest == piece).all():
            return piece[weld]
        piece = lowest


# 耳を頭に合わせて少し大きくし、低い位置に付ける
ears = by_name['ears']
pivot = np.array([0, 1.25, 0])
ears['position'] = ((ears['position'] - pivot) * [1.05, 1.7, 1.15] + pivot + [0, -0.045, 0]).astype('<f4')

# 外へ倒れている耳を起こし、少し正面へ向ける。耳の内側の面は桃色、外側と毛の房（頂点の多い部分）は白にする
piece = pieces(ears)
shell = np.bincount(piece)[piece] < 400
inner = np.zeros(len(shell))
for side in (-1, 1):
    half = np.sign(ears['position'][:, 0]) == side
    root = ears['position'][half].mean(0) - [0, 0.03, 0]
    turn = side * np.radians(18)
    face = side * np.radians(25)
    rotate = np.array([[np.cos(face), 0, np.sin(face)], [0, 1, 0], [-np.sin(face), 0, np.cos(face)]]) @ np.array(
        [[np.cos(turn), -np.sin(turn), 0], [np.sin(turn), np.cos(turn), 0], [0, 0, 1]]
    )
    ears['position'][half] = (ears['position'][half] - root) @ rotate.T * [1.28, 1.22, 1.25] + root + [side * 0.026, 0.002, 0]
    ears['normal'][half] = ears['normal'][half] @ rotate.T
    toward = ears['position'][half & ~shell].mean(0) - ears['position'][half]
    toward /= np.linalg.norm(toward, axis=1, keepdims=True)
    inner[half] = np.clip((toward * ears['normal'][half]).sum(1) * 2, 0, 1)
inner *= shell
# 毛の房は、耳の根元から生えて見えるように広げて下げる
for side in (-1, 1):
    half = (np.sign(ears['position'][:, 0]) == side) & ~shell
    root = ears['position'][half].mean(0)
    ears['position'][half] = (ears['position'][half] - root) * [1.2, 1.3, 1] + root + [-side * 0.004, -0.026, 0.006]
# 耳の後ろ側の縁を下へ伸ばし、頭とのすき間をふさぐ
for side in (-1, 1):
    half = (np.sign(ears['position'][:, 0]) == side) & shell
    q = ears['position'][half]
    middle_y, middle_z = np.median(q[:, 1]), np.median(q[:, 2])
    low = np.clip((middle_y - q[:, 1]) / 0.04, 0, 1) * np.clip((q[:, 2] - middle_z) / 0.02, 0, 1)
    ears['position'][half] = q - low[:, None] * [0, 0.045, 0]
# 横幅を狭め、縦長の耳にする
q = ears['position']
q[:, 0] += np.sign(q[:, 0]) * (0.13 - abs(q[:, 0])) * 0.14 * np.interp(q[:, 1], [1.18, 1.28], [0, 1])
# 毛の房は、髪と別に色を変えられるように、絵の下側の帯を使う
ears['uv'] = np.stack([0.06 + 0.88 * inner, np.where(shell, 0.25, 0.9)], 1).astype('<f4')

# ---- 髪型。房ごとに形を変える ----
hair = by_name['hair']
piece = pieces(hair)


# 骨の名前で、その骨に付いた房を選ぶ
def strand(*bones):
    pick = np.isin(hair['joints'], [i for i, n in enumerate(names) if n.startswith(bones)]) & (hair['weights'] > 0.3)
    return np.isin(piece, np.unique(piece[pick.any(1)]))


def ease(x, low, high):
    t = np.clip((x - low) / (high - low), 0, 1)
    return t * t * (3 - 2 * t)


small = np.bincount(piece)[piece] < 100
middle, fringe = strand('Hair Fringe 1'), strand('Hair Fringe Side')
fan, lock = strand('Hair Side Fan'), strand('Hair Side.') & ~small

# 帽子に隠れていた髪の付け根を沈め、前髪を頭頂から続いて見えるようにする
crown = np.array([0, 1.14, -0.08])
sink = ease(hair['position'][:, 1], 1.235, 1.27) * hair['strand'] * np.where(middle | fringe, 0.03, 0.085)
hair['position'] = crown + (hair['position'] - crown) * (1 - sink[:, None])

p = hair['position']
# 横の跳ねは、顔のすぐ横の前髪から、目の高さで斜め下へ大きく伸ばす。
flick = p[fan]
wing = ease(abs(flick[:, 0]), 0.15, 0.23)
flick[:, 1] += (1 - ease(flick[:, 1], 1.1, 1.25)) * 0.09 - wing * 0.075
flick[:, 0] += np.sign(flick[:, 0]) * wing * 0.065
flick[:, 2] -= np.interp(flick[:, 1], [1.06, 1.15, 1.25], [0.055, 0.035, 0])
# もみあげの横で、跳ねる房を外側かつ手前に通す。頭頂の付け根と毛先の幅は保つ。
crossing = ease(abs(flick[:, 0]), 0.08, 0.17) * (1 - ease(flick[:, 1], 1.16, 1.24))
flick[:, 0] += np.sign(flick[:, 0]) * 0.018 * crossing * (1 - ease(abs(flick[:, 0]), 0.18, 0.235))
flick[:, 2] -= 0.018 * crossing
# 元の房はもみあげの後ろに回し、横のすき間を埋める。
side_fill = p[fan]
side_fill[:, 0] = np.clip(side_fill[:, 0], -0.18, 0.18)
side_fill[:, 2] += 0.031 * ease(abs(side_fill[:, 0]), 0.08, 0.17) * (1 - ease(side_fill[:, 1], 1.13, 1.23))
p[fan] = side_fill


# 横髪は、まっすぐ下ろす（揺れる骨も同じ位置へ動かす）
def straighten(points, curve):
    y = points[:, 1]
    amount = 1 - ease(y, 0.98, 1.12)
    points[:, 0] += np.sign(points[:, 0]) * (0.142 - np.interp(y, curve[0], curve[1])) * amount
    points[:, 2] += (-0.075 - np.interp(y, curve[0], curve[2])) * amount


levels = np.linspace(p[lock, 1].min(), 1.12, 14)
rows = [p[lock & (abs(p[:, 1] - y) < 0.02)] for y in levels]
curve = levels, [abs(r[:, 0]).mean() for r in rows], [r[:, 2].mean() for r in rows]
q = p[lock]
straighten(q, curve)
p[lock] = q
swing = [i for i, n in enumerate(names) if n.startswith('Hair Side.')]
q = position[swing]
straighten(q, curve)
position[swing] = q

# 前髪の左右の房と、顔の横に垂れる房を短くする（揺れる骨も同じ位置へ動かす）
for pick, bones, start, rate in (
    (fringe, 'Hair Fringe Side', 1.2, 0.78),
    (strand('Hair Temple'), 'Hair Temple', 1.15, 0.75),
    (lock, 'Hair Side.', 1.1, 0.66),
):
    swing = [i for i, n in enumerate(names) if n.startswith(bones)]
    for points, rows in ((p, pick), (position, swing)):
        y = points[rows, 1]
        points[rows, 1] = np.where(y < start, start + (y - start) * rate, y)

# 後ろの長い髪を、首より上で終わらせる（毛先は、後で加える房の下に隠れる）。長い髪の曲がりは取り除く
def crop(points, root, start, floor):
    y = points[:, 1].copy()
    low = min(y.min(), start - 0.01)
    t = np.clip((start - y) / (start - low), 0, 1)
    levels = np.linspace(low, start, 12)
    near = [abs(y - v) < (start - low) / 12 for v in levels]
    q = points.copy()
    q[:, 1] = np.where(y < start, start - (start - floor) * t, y)
    for k in (0, 2):
        center = np.array([points[n, k].mean() if n.any() else root[k] for n in near])
        width = np.array([abs(points[n, k] - c).max() if n.any() else 0 for n, c in zip(near, center)])
        size = np.maximum(np.interp(y, levels, width), 1e-6)
        goal = root[k] - ([0, 1.13, 0.085][k] * -1 + root[k]) * 0.14 * t
        moved = goal + (points[:, k] - np.interp(y, levels, center)) * np.minimum(1, width[-1] / size)
        q[:, k] = np.where(y < start, points[:, k] + (moved - points[:, k]) * np.minimum(t * 8, 1), points[:, k])
    return q


if SHELL:
    back = strand('Hair Back', 'Hair Outer', 'Hair Side Rear') & ~fan & ~middle & ~fringe & ~strand('Hair Side.')
    for k in np.unique(piece[back]):
        pick = piece == k
        ring = p[pick & (abs(p[:, 1] - 1.14) < 0.03)]
        if len(ring) and p[pick, 1].min() < 1.1:
            p[pick] = crop(p[pick], ring.mean(0), 1.14, 1.06)
        hair['joints'][pick], hair['weights'][pick] = [index['Head'], 0, 0, 0], [1, 0, 0, 0]
    # 揺れる骨は、表面に沿って下ろす
    for chain in {n.rsplit(' ', 1)[0] for n in names if n.startswith(('Hair Back', 'Hair Outer', 'Hair Side Rear'))}:
        swing = [i for i, n in enumerate(names) if n.rsplit(' ', 1)[0] == chain]
        root = position[swing][0]
        position[swing, 0] = root[0] * np.linspace(1.25, 1.15, len(swing))
        position[swing, 1] = np.linspace(1.2, 1.0, len(swing))
        position[swing, 2] = 0.085 + (root[2] - 0.085) * np.linspace(1.25, 1.05, len(swing))


# 短い後ろ髪の色は高さだけで決め、房の付け根・下の髪・首元で同じ移り変わりにする（テクスチャの空いている右下を使う）
def nape_uv(y):
    return np.stack([np.full(len(y), 0.91), 0.885 + 0.1 * np.clip((1.2 - y) / 0.225, 0, 1)], 1)


# 短い後ろ髪の房。太さ・長さ・間隔・流れる向きをばらつかせた、先の細い房を返す
def locks():
    random = np.random.default_rng(11)
    rings, across = 10, np.array([-1, -0.55, 0, 0.55, 1])
    shape, normal, uv, faces = [], [], [], []
    # 下の段から順に、本数・並べる範囲（度）・付け根と毛先の高さ・頭からの距離・太さ
    for count, spread, top, bottom, inset, half in (
        (10, 82, 1.1, 0.99, 0.93, 0.026),
        (9, 97, 1.15, 1.022, 0.985, 0.03),
        (7, 88, 1.2, 1.066, 1.03, 0.034),
    ):
        gap = 2 * spread / (count - 1)
        for place in np.linspace(-spread, spread, count):
            angle = np.radians(place + random.uniform(-0.36, 0.36) * gap)
            size = random.uniform(0.7, 1.35)
            # 太い房ほど長くする
            end = bottom - 0.02 * (size - 1) + random.uniform(-0.011, 0.011) + 0.016 * (angle / np.radians(95)) ** 2
            start = top + random.uniform(-0.015, 0.015)
            sway = np.sign(angle) * 0.008 + random.uniform(-0.02, 0.02)
            flick = random.choice([0.02, 0.05, 0.1, 0.19]) + 0.06 * abs(np.sin(angle))
            bend = random.uniform(-0.35, 0.35)
            first = len(shape) * len(across)
            for r in range(rings):
                t = r / (rings - 1)
                y = start + (end - start) * t
                # 付け根は髪の下に沈めて境目を見せず、下は首に向けてすぼめる
                radius = inset * np.interp(y, [0.98, 1.02, 1.06, 1.1, 1.17], [0.8, 0.895, 0.965, 1.0, 1.0]) * np.interp(t, [0, 0.4], [0.84, 1.0])
                radius += flick * max(0, (t - 0.5) / 0.5) ** 2
                direction = np.array([np.sin(angle), 0, np.cos(angle)])
                side = np.array([np.cos(angle), 0, -np.sin(angle)])
                width = half * size * np.interp(t, [0, 0.35, 0.65, 0.85, 1], [0.8, 1, 0.78, 0.42, 0.02])
                center = direction * [0.188, 0, 0.17] * radius + [0, y, 0.085] + side * sway * t * t
                puff = 0.011 * np.interp(t, [0, 0.4, 1], [0.6, 1, 0.1]) * (1 - across**2)
                # 先端を左右のどちらかへ寄せ、房の形を非対称にする
                shape.append(center + side * ((across + bend * t * (1 - across**2)) * width)[:, None] + direction * puff[:, None])
                normal.append(direction + side * (across * 0.45)[:, None])
                uv.append(nape_uv(shape[-1][:, 1]) + np.stack([across * 0.02, across * 0], 1))
                if r:
                    for c in range(4):
                        a, b = first + (r - 1) * 5 + c, first + r * 5 + c
                        faces += [a, b, a + 1, a + 1, b, b + 1]
    return [np.concatenate(v) for v in (shape, normal, uv)] + [np.array(faces, np.uint32)]


# 横に寝ているアホ毛を、頭頂から立てる（揺れる骨も同じ位置へ動かす）
ahoge = strand('Hair Ahoge')
swing = [i for i, n in enumerate(names) if n.startswith('Hair Ahoge')]
base = p[ahoge]
root = base[base[:, 0] < base[:, 0].min() + 0.02].mean(0)
lean = np.radians(42)
rise = np.array([[np.cos(lean), -np.sin(lean), 0], [np.sin(lean), np.cos(lean), 0], [0, 0, 1]])
for points, rows in ((p, ahoge), (position, swing)):
    points[rows] = (points[rows] - root) * [0.48, 0.55, 0.3] @ rise.T + [0, 1.266, -0.03]
hair['normal'][ahoge] = hair['normal'][ahoge] @ rise.T

# 中央の前髪は、太い房と細い房の2つに分ける
tip = 1 - ease(p[:, 1], 1.05, 1.24)
thin = p[middle] * [0.62, 1, 1] + np.stack([0.02 + 0.036 * tip[middle], 0.012 * tip[middle], 0.004 * tip[middle]], 1)
p[middle] = p[middle] * [1.12, 1, 1] + np.stack([-0.012 * tip[middle], np.zeros(middle.sum()), np.zeros(middle.sum())], 1)

# 横の跳ねの根元は髪の中へ沈め、髪の間から生えて見えるようにする
flick = crown + (flick - crown) * (1 - 0.13 * ease(flick[:, 1], 1.13, 1.22))[:, None]

# もみあげと横の跳ねは、前髪と重なる部分を前髪の下へ通す（z は手前が負）
triangles = hair['indices'].reshape(-1, 3)
corner = p[triangles[(middle | fringe)[triangles[:, 0]]]]
steps = np.array([(a, b, 8 - a - b) for a in range(9) for b in range(9 - a)]) / 8
cover = np.concatenate([(steps @ corner).reshape(-1, 3), thin])


# 房の厚みが残るように、周りの頂点とまとめて奥へずらす
def tuck(points):
    need = np.zeros(len(points))
    for i, v in enumerate(points):
        near = np.hypot(cover[:, 0] - v[0], cover[:, 1] - v[1]) < 0.008
        if near.any():
            need[i] = max(0, cover[near, 2].min() + 0.012 - v[2])
    reach = np.linalg.norm(points[:, None, :2] - points[None, :, :2], axis=2) < 0.02
    points[:, 2] += reach @ np.where(reach, need, 0).max(1) / reach.sum(1)
    return points


inner = strand('Hair Side Inner') & ~middle & ~fringe
p[inner] = tuck(p[inner])
flick = tuck(flick)

# 襟足。横の後ろ寄りの房を写して首に沿わせ、髪が後ろへ流れても首が見えないように頭へ固定する
rear = strand('Hair Side Rear')
nape = p[rear]
down = 1 - ease(nape[:, 1], 0.96, 1.14)
nape = np.stack(
    [
        nape[:, 0] * (0.94 - 0.3 * down),
        np.where(nape[:, 1] < 1.1, 1.1 - (1.1 - nape[:, 1]) * 1.2, nape[:, 1]),
        0.07 + (nape[:, 2] - 0.07) * (1 + 0.5 * down),
    ],
    1,
)

# 小さな跳ねを除き、細い房・横の跳ね・襟足を加える
drop = small & ~ahoge
if SHELL:
    # 顔の横に垂れる房は、短くするとこめかみの房や横の跳ねと重なるため除く
    drop |= lock & ~fan & ~middle & ~fringe
triangles = hair['indices'].reshape(-1, 3)
keep = ~drop[triangles[:, 0]]
if SHELL:
    # 切り詰めた長い髪の下側は、襟足の房の内側に刺さるため除く（耳の後ろは、肌が見えるため残す）
    keep &= ~(back[triangles[:, 0]] & (p[triangles, 1].max(1) < 1.1) & (p[triangles, 2].min(1) > 0.12))
hair['fan'] = fan
faces, points, rows = [triangles[keep]], [p], [np.arange(len(p))]
for pick, shape in ((middle, thin), (fan, flick), *([] if SHELL else [(rear, nape)])):
    number = np.cumsum(pick) - 1 + sum(map(len, points))
    faces.append(number[triangles[pick[triangles[:, 0]]]])
    points.append(shape)
    rows.append(np.flatnonzero(pick))
hair['indices'] = np.concatenate(faces).ravel()
hair['position'] = np.concatenate(points).astype('<f4')
for k in ('normal', 'uv', 'joints', 'weights', 'strand', 'fan'):
    hair[k] = hair[k][np.concatenate(rows)]
# 耳の下の房の色を、隣の髪と揃える（写して作った横の跳ねは、元の色のままにする）。カーネルの色は、テクスチャを作った後に決める
low = np.flatnonzero(fan & (p[:, 2] > 0.01) & (p[:, 1] < 1.16))
if SHELL:
    hair['uv'][low] = nape_uv(p[low, 1])
    # 切り詰めた房の残りが、襟足の房の間から違う色で見えないようにする
    inner = np.flatnonzero(back)
    hair['uv'][inner] = nape_uv(p[inner, 1])
if not SHELL:
    fixed = slice(len(hair['weights']) - len(nape), None)
    hair['joints'][fixed] = [index['Head'], 0, 0, 0]
    hair['weights'][fixed] = [1, 0, 0, 0]
used, again = np.unique(hair['indices'], return_inverse=True)
below_ear = np.flatnonzero(np.isin(used, low))
hair['indices'] = again.ravel().astype(np.uint32)
for k in ('position', 'normal', 'uv', 'joints', 'weights', 'strand', 'fan'):
    hair[k] = hair[k][used]


if SHELL:
    shape, normal, uv, faces = locks()
    chains = {}
    for i, n in enumerate(names):
        if n.startswith(('Hair Back', 'Hair Outer', 'Hair Side Rear')):
            chains.setdefault(n.rsplit(' ', 1)[0], []).append(i)
    joints, weights = np.zeros((len(shape), 4), int), np.zeros((len(shape), 4))
    for v, at in enumerate(shape):
        # 房ごとに同じ骨へ付けるため、房の上端の中央の位置で骨を選ぶ
        root = shape[v // 50 * 50 + 2]
        chain = min(chains.values(), key=lambda c: np.hypot(*(position[c[0]] - root)[[0, 2]]))
        levels = position[chain, 1]
        k = int(np.clip(np.searchsorted(-levels, -at[1]) - 1, 0, len(chain) - 2))
        share = np.clip((levels[k] - at[1]) / (levels[k] - levels[k + 1]), 0, 1)
        # 根元は頭に固定し、毛先だけを揺らす（下を向いたときに、髪が頭へめり込まないようにする）
        free = 0.45 * ease((v // 5 % 10) / 9, 0.35, 1)
        joints[v, :3], weights[v, :3] = [index['Head'], *chain[k : k + 2]], (1 - free, free * (1 - share), free * share)
    hair['indices'] = np.concatenate([hair['indices'], faces + len(hair['position'])]).astype(np.uint32)
    added = {'position': shape, 'normal': normal, 'uv': uv, 'joints': joints, 'weights': weights, 'strand': np.ones(len(shape), bool), 'fan': np.zeros(len(shape), bool)}
    for k, v in added.items():
        hair[k] = np.concatenate([hair[k], v.astype(hair[k].dtype)])

# 後頭部の上の角を、丸くつなげる
q = hair['position']
depth = np.interp(q[:, 1], [1.2, 1.22, 1.24, 1.26, 1.28], [1, 0.965, 0.945, 0.985, 1])
q[:, 2] = np.where(q[:, 2] > 0.08, 0.08 + (q[:, 2] - 0.08) * depth, q[:, 2])
# 後頭部は、帽子に隠れていた面と房の境目が陰影に出ないよう、丸い頭の向きに光を当てる
out = (q - [0, 1.13, 0.07]) / np.square([0.2, 0.185, 0.185])
out[:, 1] = np.maximum(out[:, 1], 0)
out /= np.linalg.norm(out, axis=1, keepdims=True) + 1e-9
round_ = (ease(q[:, 2], 0.04, 0.12) * ease(q[:, 1], 1.02, 1.12) * 0.9)[:, None]
hair['normal'] = hair['normal'] * (1 - round_) + out * round_
hair['normal'] = (hair['normal'] / np.linalg.norm(hair['normal'], axis=1, keepdims=True)).astype('<f4')

# 頭に固定された髪のうち、どの向きから見てもほかの面に隠れる三角形を除く（揺れる髪は、動くと見えるため残す）
def hidden(triangles, solid):
    GRID, STEP, NEAR = 0.0025, 0.0015, 0.003  # 奥行きを比べる升目と点の間隔、見えるとみなす奥行きの差（m）
    a, b, c = np.concatenate([triangles, solid]).transpose(1, 0, 2)
    size = np.clip(np.ceil(np.sqrt(np.linalg.norm(np.cross(b - a, c - a), axis=1)) / STEP), 2, 60).astype(int)
    points, owner = [], []
    for n in np.unique(size):
        u, v = np.mgrid[0 : n + 1, 0 : n + 1].reshape(2, -1) / n
        u, v = u[u + v < 1.0001], v[u + v < 1.0001]
        rows = np.flatnonzero(size == n)
        points.append((a[rows, None] + u[:, None] * (b - a)[rows, None] + v[:, None] * (c - a)[rows, None]).reshape(-1, 3))
        owner.append(np.repeat(rows, len(u)))
    points, owner = np.concatenate(points), np.concatenate(owner)
    seen = np.zeros(len(a), bool)
    for i in range(96):
        height = 1 - (i + 0.5) / 48
        turn, flat = i * 2.39996, np.sqrt(1 - height**2)
        toward = np.array([flat * np.cos(turn), height, flat * np.sin(turn)])
        right = np.array([np.sin(turn), 0, -np.cos(turn)])
        cell = np.floor(np.stack([points @ right, points @ np.cross(toward, right)], 1) / GRID).astype(int) + 400
        cell = cell[:, 0] * 800 + cell[:, 1]
        depth = points @ toward
        front = np.full(800 * 800, -9.0)
        np.maximum.at(front, cell, depth)
        seen[owner[depth > front[cell] - NEAR]] = True
    return ~seen[: len(triangles)]


triangles = hair['indices'].reshape(-1, 3)
fixed = (hair['weights'] * (hair['joints'] == index['Head'])).sum(1) > 0.9
still = fixed[triangles].all(1)
solid = by_name['head']['position'][by_name['head']['indices'].reshape(-1, 3)]
remove = np.zeros(len(triangles), bool)
remove[still] = hidden(hair['position'][triangles[still]], solid)
print('hair', len(triangles), 'fixed', still.sum(), 'removed', remove.sum())
used, again = np.unique(triangles[~remove], return_inverse=True)
hair['indices'] = again.ravel().astype(np.uint32)
for k in ('position', 'normal', 'uv', 'joints', 'weights', 'strand', 'fan'):
    hair[k] = hair[k][used]
below_ear = np.flatnonzero(np.isin(used, below_ear))

# ---- 顔 ----
# 眉は黒く細くして、少し上げる（色は、テクスチャの空いている左端に塗る）
brow = by_name['face']
pick = (brow['position'][:, 1] > 1.13) & (brow['position'][:, 1] < 1.16)
q = brow['position'][pick]
arch = np.polyval(np.polyfit(abs(q[:, 0]), q[:, 1], 2), abs(q[:, 0]))
brow['position'][pick] = np.stack([q[:, 0], arch + (q[:, 1] - arch) * 0.4 + 0.008, q[:, 2]], 1)
brow['uv'][pick] = [0.01, 0.42]

# まつ毛の下の小さな出っ張りを、両隣の縁の高さにそろえる（まばたきなどの動きも両隣に合わせる）
q = brow['position']
number = pieces(brow)
for side in (-1, 1):
    for low in (1.0652, 1.0802):  # まつ毛と、その下の細い縁（それぞれの最も低い点の高さ）
        half = np.sign(q[:, 0]) == side
        lash = number == next(k for k in np.unique(number[half]) if abs(q[number == k, 1].min() - low) < 2e-4)
        across = abs(q[:, 0])
        edge = []
        for x in (0.0595, 0.0795):
            column = np.flatnonzero(lash & (abs(across - x) < 0.0027))
            edge.append(column[q[column, 1].argmin()])
        a, b = sorted(edge, key=lambda i: across[i])
        ratio = np.clip((across - across[a]) / (across[b] - across[a]), 0, 1)
        line = q[a, 1] + (q[b, 1] - q[a, 1]) * ratio
        bump = lash & (across > across[a]) & (across < across[b]) & (q[:, 1] < line)
        q[bump, 1] = line[bump]
        for delta in brow['morphs'].values():
            delta[bump] = delta[a] + (delta[b] - delta[a]) * ratio[bump, None]

# まつ毛の裏に隠れる瞳の上端を低くし、まぶたを下げたときに、まつ毛の上へはみ出さないようにする
for k in np.unique(number):
    iris = number == k
    if 1.02 < q[iris, 1].min() < 1.04:
        top = iris & (q[:, 1] > 1.085)
        q[top, 1] = 1.085 + (q[top, 1] - 1.085) * 0.2

# 口は、閉じた控えめなほほえみを標準の形にする。口を動かす表情は、その分を差し引いて元の形に合わせる
for name in ('head', 'face', 'detail'):
    part = by_name[name]
    around = (1 - ease(abs(part['position'][:, :1]), 0.03, 0.05)) * (1 - ease(part['position'][:, 1:2], 1.012, 1.03))
    smile = part['morphs']['smile'] * around * 0.45
    part['position'] += smile
    for k in ('a', 'i', 'u', 'e', 'o', 'joy', 'angry', 'sorrow', 'fun', 'mouthSmile', 'mouthGrin', 'mouthFrown', 'mouthTriangle', 'cheekPuff'):
        part['morphs'][k] = part['morphs'][k] - smile

# 目を少し細く、つり目ぎみにする（細め）。flat を1にすると、下まぶたも平たくする（より細め）。表情も同じ変形を通す
EYE_DROP, UPPER_TILT = 0.009, 0.08  # より細めの目を下げる量（m）と、上まつ毛の目尻側を下げる傾き
LID_BACK = 0.007  # より細めの目で、下まぶたを奥へ引く量（m）
PUPIL_RISE = 0.005  # より細めの目で、瞳孔を上げる量（m）
LOWER_LID, LID_DEPTH, LID_SLOPE = 1.064, 0.019, 0.1  # 下まぶたを上げ始める高さ、目の下端までの深さの目安（小さいほど細い）、目尻側を下げる傾き
def sharpen(q, flat=0, lash=False):
    q = q.copy()
    x, y = abs(q[:, 0]), q[:, 1]
    w = ease(x, 0.015, 0.035) * (1 - ease(x, 0.11, 0.135)) * ease(y, 1.0, 1.03) * (1 - ease(y, 1.115, 1.14)) * (q[:, 2] < -0.02)
    q[:, 1] = y + w * (-(y - 1.055) * 0.1 + (x - 0.066) * 0.07)
    # 下まぶたを上げて平たくし、瞳の下を浅く切る。目の下の肌は、離れるほど元の位置へ戻す
    depth = np.maximum(LOWER_LID - q[:, 1], 0)
    limit = LID_DEPTH + LID_SLOPE * (np.clip(x, 0.035, 0.095) - 0.066)
    lift = depth - limit * np.tanh(depth / limit)
    side = ease(x, 0.012, 0.035) * (1 - ease(x, 0.1, 0.135)) * (q[:, 2] < -0.02)
    q[:, 1] += flat * side * np.minimum(lift, 0.02) * (1 - ease(depth, 0.032, 0.062))
    # まつ毛や瞳ごと、目を下げる（眉は動かさない）
    # まつ毛は、顔の横へ回り込んだ先端まで同じだけ下げる
    outer = 1 if lash else (1 - ease(x, 0.125, 0.155)) * (1 - ease(q[:, 2], 0.005, 0.04))
    around = ease(x, 0.012, 0.035) * outer * ease(y, 0.995, 1.03) * (1 - ease(y, 1.115, 1.142))
    # 上まつ毛は、下まぶたと平行になるように目尻側を下げる
    drop = EYE_DROP + UPPER_TILT * (np.clip(x, 0.03, 0.125) - 0.066) * ease(y, 1.052, 1.08)
    q[:, 1] -= flat * drop * around
    return q


# 瞳を浅くくぼませ、手前に角膜にあたる丸いレンズを重ねる。レンズの法線を球面にし、陰影（MatCap）で丸くふくらんで見せる
EYE_CENTER, EYE_SIZE = np.array([0.0664, 1.064]), np.array([0.0262, 0.0362])  # 瞳の中心（右目は左右反転）と半径
IRIS_DEPTH, LENS_GAP, LENS_DOME, LENS_ROUND = 0.003, 0.002, 0.006, 0.85  # 瞳をくぼませる深さ、瞳の縁とレンズのすき間、レンズのふくらみ（m）、縁での法線の傾き
q = brow['position']
away = np.hypot(*((np.stack([abs(q[:, 0]), q[:, 1]]) - EYE_CENTER[:, None]) / EYE_SIZE[:, None]))
number = pieces(brow)
low = {k: q[number == k, 1].min() for k in np.unique(number)}
iris = np.isin(number, [k for k, v in low.items() if 1.02 < v < 1.04])
pupil = np.isin(number, [k for k, v in low.items() if 1.05 < v < 1.06])
# 瞳の面の傾きを求め、レンズの縁を沿わせる
plane = np.linalg.lstsq(np.stack([abs(q[iris, 0]), q[iris, 1], np.ones(iris.sum())], 1), q[iris, 2], rcond=None)[0]
q[iris | pupil, 2] += (IRIS_DEPTH * np.maximum(1 - away**2, 0))[iris | pupil]
# 瞳の位置（|x|, y）から、テクスチャの位置を求める係数
IRIS_UV = np.linalg.lstsq(np.stack([abs(q[iris, 0]), q[iris, 1], np.ones(iris.sum())], 1), np.stack([abs(brow['uv'][iris, 0] - 0.5), brow['uv'][iris, 1]], 1), rcond=None)[0]
RINGS, STEPS = 8, 32
radius = np.repeat(np.arange(RINGS + 1) / RINGS, STEPS)
turn = np.tile(np.arange(STEPS) / STEPS * 2 * np.pi, RINGS + 1)
disc = np.stack([radius * np.cos(turn), radius * np.sin(turn)], 1)
a = (np.arange(RINGS)[:, None] * STEPS + np.arange(STEPS)).ravel()
b = (np.arange(RINGS)[:, None] * STEPS + (np.arange(STEPS) + 1) % STEPS).ravel()
quads = np.concatenate([np.stack([a, b, a + STEPS], 1), np.stack([b, b + STEPS, a + STEPS], 1)])
lens = {'name': 'lens', 'morphs': {}}
sides = []
for side in (-1, 1):
    x, y = (EYE_CENTER + [side, 1] * disc * EYE_SIZE).T
    z = plane[0] * x + plane[1] * y + plane[2] - LENS_GAP - LENS_DOME * (1 - radius**2)
    sides.append(np.stack([side * x, y, z], 1))
lens['position'] = np.concatenate(sides).astype('<f4')
lens['normal'] = np.concatenate(
    [np.stack([side * disc[:, 0] * LENS_ROUND, disc[:, 1] * LENS_ROUND, -np.sqrt(1 - (radius * LENS_ROUND) ** 2)], 1) for side in (-1, 1)]
).astype('<f4')
# 映り込みの向きは、左右の目で揃える（VRM 0.x は -Z が正面のため、見た目の右は -X）
lens['uv'] = np.tile(np.stack([0.5 - disc[:, 0] * 0.49, 0.5 - disc[:, 1] * 0.49], 1), (2, 1)).astype('<f4')
lens['indices'] = np.concatenate([quads, quads + len(disc)]).ravel().astype(np.uint32)
lens['joints'] = np.tile(brow['joints'][iris][:1], (len(lens['position']), 1))
lens['weights'] = np.tile(brow['weights'][iris][:1], (len(lens['position']), 1))
lens['strand'] = np.zeros(len(lens['position']), bool)
parts.append(lens)
by_name['lens'] = lens

# 視線を動かす骨。瞳・瞳孔・レンズを、瞳の面の奥に置いた軸で回し、面に沿ってすべらせる
EYE_PIVOT = 0.15  # 瞳の面から軸までの距離（m）。遠いほど、瞳が傾かずに平行に動く
behind = np.array([-plane[0], -plane[1], 1]) / np.hypot(1, np.hypot(*plane[:2]))
middle = np.array([*EYE_CENTER, plane[0] * EYE_CENTER[0] + plane[1] * EYE_CENTER[1] + plane[2]])
for side, label in ((-1, 'LeftEye'), (1, 'RightEye')):
    index[label] = len(names)
    names.append(label)
    up.append(index['Head'])
    position = np.vstack([position, (middle + behind * EYE_PIVOT) * [side, 1, 1]])
    for part, moved in ((brow, iris | pupil), (lens, np.ones(len(lens['position']), bool))):
        pick = moved & (np.sign(part['position'][:, 0]) == side)
        part['joints'][pick], part['weights'][pick] = [index[label], 0, 0, 0], [1, 0, 0, 0]

# 選べる目の形。丸めを基準にし、ほかの形へはモーフ eyes_* で切り替える（細い目を基準にすると、丸めの目が閉じきらない）
EYES = {'sharp': sharpen, 'narrower': lambda q: sharpen(q, 1, name == 'face')}
EYE = VARIANT.get('eyes', 'sharp' if SHELL else 'round')
for name in ('head', 'face', 'detail', 'lens'):
    part = by_name[name]
    base = part['position']
    for k, shape in EYES.items():
        part['morphs'][f'eyes_{k}'] = (shape(base) - base).astype('<f4')
    # より細めの目を閉じたときに、上げた下まぶたの肌がまつ毛に被らないよう、目の中と下まぶたを奥へ引く
    x, y = abs(base[:, 0]), base[:, 1]
    inside = ease(x, 0.012, 0.035) * (1 - ease(x, 0.1, 0.135)) * ease(y, 0.995, 1.03) * (1 - ease(y, 1.075, 1.1)) * (base[:, 2] < -0.01)
    if name == 'face':
        inside = np.where(part['uv'][:, 1] < 0.27, 0, inside)
    part['morphs']['eyes_narrower'][:, 2] += LID_BACK * inside
    if name == 'face':
        # 瞳孔と瞳の模様を上げる（瞳の外枠は動かさない）
        away = np.hypot((abs(base[:, 0]) - 0.066) / 0.026, (base[:, 1] - 1.063) / 0.036)
        pupil = (abs(part['uv'][:, 0] - 0.5) > 0.3) & (part['uv'][:, 1] > 0.755)
        inner = np.where(pupil, 1, np.maximum(1 - away**2, 0)) * (part['uv'][:, 1] > 0.31) * (base[:, 1] > 1.02)
        part['morphs']['eyes_narrower'][:, 1] += PUPIL_RISE * inner

# ---- 体型。足を細く、胸を小さくする ----
def axis(y, *bones):
    points = position[[index[b] for b in bones]][::-1]
    return np.stack([np.interp(y, points[:, 1], points[:, k]) for k in (0, 2)], 1)


# 高さごとの太さ。足は靴に隠れる所をさらに細くし、靴は履き口だけ広げる。腰は元の太さに戻す
for name, *width in (('tights', [0.12, 0.17, 0.52, 0.64], [0.55, 0.72, 0.74, 1]), ('feet', [0.03, 0.1], [0.8, 0.55]), ('boots', [0.12, 0.2, 0.28], [0.64, 0.66, 0.8])):
    part = by_name[name]
    p = part['position']
    # 左右は、付いている骨で分ける（靴の内側は中心線をまたぐため、位置では分けられない）
    amount = {
        side: (part['weights'] * np.isin(part['joints'], [i for i, n in enumerate(names) if n.startswith(side)])).sum(1)
        for side in ('Left', 'Right')
    }
    left = np.where(amount['Left'] == amount['Right'], p[:, 0] < 0, amount['Left'] > amount['Right'])
    for side, half in (('Left', left), ('Right', ~left)):
        y = p[half, 1]
        center = axis(y, *(side + b for b in ('UpperLeg', 'LowerLeg', 'Foot')))
        scale = np.interp(y, *width)[:, None]
        p[half] = np.insert(center + (p[half][:, [0, 2]] - center) * scale, 1, y, axis=1)
# 上着とシャツの丈。半ズボンのときは長くする（腕に付いた面は動かさない）。もう一方の丈へはモーフ length で切り替える
arm = [i for i, n in enumerate(names) if re.search('Arm|Hand|Shoulder|Thumb|Index|Middle|Ring|Little', n)]
for name in ('jacket', 'shirt'):
    part = by_name[name]
    p = part['position']
    free = 1 - np.clip((part['weights'] * np.isin(part['joints'], arm)).sum(1) * 3, 0, 1)
    drop = np.zeros_like(p)
    drop[:, 1] = -np.maximum(0.8 - p[:, 1], 0) * 0.36 * free
    if SHELL:
        p += drop
    part['morphs'] = {'length': -drop if SHELL else drop}
TORSO_INSET = 0.002  # 胴体を縮める量（m）
HEM, CUFF, WAIST = 0.465, 0.486, 0.7  # 半ズボンの裾、折り返しの上端、腰の高さ
# 半ズボン。左右の裾と腰回りを、高さごとの寸法から作る
leg = by_name['tights']
tri = leg['indices'].reshape(-1, 3)
# 腰。半ズボンから突き抜けないように足と分け、半ズボンを着けている間だけ隠す
covered = (leg['position'][tri][:, :, 1] >= HEM + 0.035).all(1)
parts.append({**leg, 'name': 'hips', 'indices': tri[covered].ravel()})
leg['indices'] = tri[~covered].ravel()
SIZE = {  # 高さ: 外側, 内側, 中心, 前, 後ろ（中心を0にした高さでは、左右が1つの輪になる）
    0.44: (0.146, 0.017, 0.081, 0.003, 0.137),
    0.49: (0.147, 0.014, 0.08, 0.001, 0.141),
    0.525: (0.147, 0.007, 0.074, -0.003, 0.15),
    0.54: (0.146, 0.003, 0.05, -0.006, 0.157),
    0.55: (0.145, 0, 0, -0.01, 0.163),
    0.59: (0.142, 0, 0, -0.02, 0.18),
    0.625: (0.138, 0, 0, -0.021, 0.18),
    0.66: (0.13, 0, 0, -0.021, 0.168),
    0.7: (0.114, 0, 0, -0.02, 0.141),
}
SEAM = 0.55  # 股の高さ。ここから上は左右が1つの筒になり、中央の面を持たない
levels = [HEM, 0.475, CUFF, CUFF + 0.001, 0.498, 0.51, 0.525, 0.533, 0.54, SEAM, 0.568, 0.59, 0.61, 0.63, 0.66, WAIST]
RING = 24
turn = np.arange(RING + 1) * 2 * np.pi / RING
bend = lambda v: np.sign(v) * abs(v) ** 0.82
grid, sheet, faces = [], [], []
for side in (1, -1):
    begin = sum(map(len, grid))
    rows = [(HEM + 0.012, 0.86, 0)] + [(y, 1, 0.003 if y <= CUFF else 0) for y in levels]
    for y, shrink, thick in rows:
        outer, inner, mid, fore, rear = (np.interp(max(y, HEM), list(SIZE), [v[k] for v in SIZE.values()]) for k in range(5))
        c, q = bend(np.cos(turn)), bend(np.sin(turn))
        x = mid + np.where(c > 0, (outer - mid + thick) * c, (mid - inner + min(thick, inner * 0.5)) * c) * shrink
        z = (fore + rear) / 2 + ((rear - fore) / 2 + thick) * q * shrink
        # 折り返しより上は、布のたるみを付ける
        z = z + (0.0015 * np.sin(y * 95 + turn * 2) if CUFF < y < 0.6 else 0) * abs(q)
        grid.append(np.stack([side * x, np.full(RING + 1, y), z], 1))
        sheet.append(np.stack([np.arange(RING + 1) / RING, np.full(RING + 1, (y - HEM) / (WAIST - HEM))], 1))
    for a in range(len(rows) - 1):
        for b in range(RING):
            if rows[a][0] >= SEAM and RING // 4 <= b < RING * 3 // 4:
                continue
            k = begin + a * (RING + 1) + b
            quad = [k, k + RING + 1, k + RING + 2, k, k + RING + 2, k + 1]
            faces += quad if side > 0 else quad[::-1]
p, sheet = np.concatenate(grid), np.concatenate(sheet)
sides = np.repeat([1, -1], len(p) // 2)
used, faces = np.unique(faces, return_inverse=True)
p, sheet, sides, faces = p[used], sheet[used], sides[used], faces.ravel().astype(np.uint32)
p[abs(p[:, 0]) < 1e-6, 0] = 0
corner = p[faces].reshape(-1, 3, 3)
flat = np.cross(corner[:, 1] - corner[:, 0], corner[:, 2] - corner[:, 0])
normal = np.zeros_like(p)
np.add.at(normal, faces, np.repeat(flat, 3, 0))
# 継ぎ目（輪の始めと終わり）の法線をそろえる
weld = np.unique(p.round(6), axis=0, return_inverse=True)[1].ravel()
total = np.zeros((weld.max() + 1, 3))
np.add.at(total, weld, normal)
normal = total[weld]
normal /= np.maximum(np.linalg.norm(normal, axis=1, keepdims=True), 1e-12)
# 重みは、同じ側の足の近い頂点の平均にする。股の中央へ寄るほど左右を均等に混ぜ、足を動かしても縫い目を開かせない
def leg_weights(points, sides):
    out = np.zeros((len(points), len(names)))
    for i, (q, side) in enumerate(zip(points, sides)):
        same = np.flatnonzero(np.sign(leg['position'][:, 0]) == side)
        near = same[np.argsort(((leg['position'][same] - q) ** 2).sum(1))[:8]]
        np.add.at(out[i], leg['joints'][near].ravel(), leg['weights'][near].ravel())
    return out / out.sum(1, keepdims=True)


share = (0.5 * (1 - ease(abs(p[:, 0]), 0, 0.04)) * ease(p[:, 1], 0.51, SEAM))[:, None]
weights = leg_weights(p, sides) * (1 - share) + leg_weights(p * [-1, 1, 1], -sides) * share
joint = np.argsort(-weights, 1)[:, :4]
weight = np.take_along_axis(weights, joint, 1)
parts.append({'name': 'shorts', 'morphs': {}, 'position': p.astype('<f4'), 'normal': normal.astype('<f4'), 'uv': sheet.astype('<f4'),
    'joints': joint.astype(np.uint8), 'weights': (weight / weight.sum(1, keepdims=True)).astype('<f4'), 'indices': faces})

# 胴体は、服や首・腕・足と重なる面がちらつかないように、少し内側へ縮める
torso = by_name['torso']
BODY = {k: v.copy() for k, v in torso.items() if isinstance(v, np.ndarray)}
_, weld = np.unique(torso['position'].round(5), axis=0, return_inverse=True)
out = np.stack([np.bincount(weld.ravel(), torso['normal'][:, k]) for k in range(3)], 1)[weld.ravel()]
# 前かがみで服の腰から出ないように、くびれはさらに縮める
inset = TORSO_INSET + 0.005 * np.exp(-(((torso['position'][:, 1:2] - 0.73) / 0.022) ** 2))
torso['position'] = (torso['position'] - out / (np.linalg.norm(out, axis=1, keepdims=True) + 1e-9) * inset).astype('<f4')

# 靴の筒を短くし、靴下を見せる
p = by_name['boots']['position']
p[:, 1] = np.where(p[:, 1] > 0.08, 0.08 + (p[:, 1] - 0.08) * 0.42, p[:, 1])
waist = by_name['skirt']['position'][:, 1].max()
for name in ('shirt', 'jacket', 'tie'):
    p = by_name[name]['position']
    front = position[index['Chest']][2]
    amount = np.exp(-(((p[:, 1] - 0.82) / 0.075) ** 2)) * (p[:, 2] < front) * (abs(p[:, 0]) < 0.16)
    # スカートの腰が突き抜けないように、腰より上だけを縮める
    amount *= np.clip((p[:, 1] - waist) / 0.05, 0, 1)
    p[:, 2] = front + (p[:, 2] - front) * (1 - 0.05 * amount)
    # 背中のくびれを埋め、肩から裾までなだらかにする
    hollow = np.exp(-(((p[:, 1] - 0.79) / 0.05) ** 2)) * ease(p[:, 2], 0.07, 0.13) * (1 - ease(abs(p[:, 0]), 0.1, 0.17))
    p[:, 2] += 0.018 * hollow

# 正面から見た表面の奥行き（手前が負）
def surface(name, points):
    tri = by_name[name]['position'][by_name[name]['indices']].reshape(-1, 3, 3)
    depth = np.full(len(points), np.nan)
    a, b, c = tri[:, 0], tri[:, 1], tri[:, 2]
    d = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    good = abs(d) > 1e-12
    a, b, c, d = a[good], b[good], c[good], d[good]
    for i, (x, y) in enumerate(points):
        u = ((x - a[:, 0]) * (c[:, 1] - a[:, 1]) - (y - a[:, 1]) * (c[:, 0] - a[:, 0])) / d
        v = ((y - a[:, 1]) * (b[:, 0] - a[:, 0]) - (x - a[:, 0]) * (b[:, 1] - a[:, 1])) / d
        inside = (u >= 0) & (v >= 0) & (u + v <= 1)
        if inside.any():
            depth[i] = (a[:, 2] + u * (b[:, 2] - a[:, 2]) + v * (c[:, 2] - a[:, 2]))[inside].min()
    return depth


# 男の子の胸を平らにする。服との間隔が変わらないように、体と服へ同じ変形を掛ける
def flatten_chest(step=0.004):
    xs, ys = np.arange(-0.14, 0.1401, step), np.arange(0.7, 0.9801, step)
    grid = np.stack(np.meshgrid(xs, ys), -1)
    flat = grid.reshape(-1, 2)
    body = np.fmin(surface('torso', flat), surface('skin', flat)).reshape(grid.shape[:2])
    x, y = abs(grid[..., 0]), grid[..., 1]
    # 腹から鎖骨へまっすぐ続き、左右へなだらかに下がる面
    kernel = np.exp(-0.5 * (np.arange(-6, 7) / 2.5) ** 2)
    smooth = lambda v, axis: np.apply_along_axis(lambda line: np.convolve(np.pad(line, 6, 'edge'), kernel / kernel.sum(), 'valid'), axis, v)
    goal = np.interp(y, [0.7, 0.76, 0.8, 0.84, 0.88, 0.92, 0.98], [-0.012, -0.007, -0.002, 0.005, 0.017, 0.039, 0.07]) + 4.2 * x**2
    goal = smooth(goal, 0)
    amount = ease(y, 0.72, 0.78) * (1 - ease(y, 0.89, 0.94)) * (1 - ease(x, 0.09, 0.125))
    depth = smooth(smooth(np.nan_to_num(np.maximum(goal - body, 0)) * amount, 0), 1)
    slope_y, slope_x = np.gradient(depth, step)
    goal_y, goal_x = np.gradient(goal, step)

    def sample(field, p):
        u = np.clip((p[:, 0] - xs[0]) / step, 0, len(xs) - 1.001)
        v = np.clip((p[:, 1] - ys[0]) / step, 0, len(ys) - 1.001)
        i, j = u.astype(int), v.astype(int)
        u, v = u - i, v - j
        low = field[j, i] * (1 - u) + field[j, i + 1] * u
        return low * (1 - v) + (field[j + 1, i] * (1 - u) + field[j + 1, i + 1] * u) * v

    # 体の前面は、細かい起伏を残さないように目標の面へ直接合わせる
    for name in ('torso', 'skin'):
        p, n = by_name[name]['position'], by_name[name]['normal']
        near = (sample(amount, p) * (1 - ease(p[:, 2] - sample(goal, p), 0.012, 0.045)))[:, None]  # わき腹と背中は動かさない
        flat = np.stack([sample(goal_x, p), sample(goal_y, p), np.full(len(p), -1.0)], 1)
        turned = n * (1 - near) + flat / np.linalg.norm(flat, axis=1, keepdims=True) * near
        n[:] = turned / np.maximum(np.linalg.norm(turned, axis=1, keepdims=True), 1e-9)
        p[:, 2] += (sample(goal, p) - p[:, 2]) * near[:, 0]
    for name in ('shirt', 'jacket', 'tie'):
        p, n = by_name[name]['position'], by_name[name]['normal']
        front = np.clip((0.11 - p[:, 2]) / 0.08, 0, 1)
        # 面の傾きの変化に合わせて、陰の向きも直す
        squeeze = 1 - np.where((front > 0) & (front < 1), sample(depth, p) / 0.08, 0)
        nz = n[:, 2] / squeeze
        turned = np.stack([n[:, 0] - sample(slope_x, p) * front * nz, n[:, 1] - sample(slope_y, p) * front * nz, nz], 1)
        n[:] = turned / np.maximum(np.linalg.norm(turned, axis=1, keepdims=True), 1e-9)
        p[:, 2] += sample(depth, p) * front


if SHELL:
    flatten_chest()

# ネクタイがシャツに埋もれないように、表面から離す
tie = by_name['tie']['position']
low = tie[:, 1] < 0.93
under = np.nan_to_num(surface('shirt', tie[:, :2]), nan=1)
# 高さごとにまとめて動かし、ネクタイの厚みと形を保つ
gap = tie[:, 2] - under + 0.004
for k in np.flatnonzero(low):
    near = low & (abs(tie[:, 1] - tie[k, 1]) < 0.012)
    under[k] = max(gap[near].max(), 0)
shift = np.where(low, under, 0)
shift = np.array([shift[abs(tie[:, 1] - y) < 0.015].mean() for y in tie[:, 1]])
tie[:, 2] -= shift
tie_low = tie[:, 1].min()

# ---- テクスチャ ----
N = 1024
grid_y, grid_x = np.mgrid[0:N, 0:N] / N


def read_image(path):
    return np.asarray(Image.open(path).convert('RGBA').resize((N, N), Image.LANCZOS))


# 元の画像は大きいため、まとめて並列に読み込む
paths = list(textures.glob('*.png'))
with ThreadPoolExecutor() as pool:
    originals = dict(zip([path.stem for path in paths], pool.map(read_image, paths)))


def load(name):
    return originals[name].astype(float)


def lum(a):
    return a[..., :3] @ [0.3, 0.59, 0.11]


# 明るさを、色の段階（明るさ, 色）に置き換える
def ramp(a, stops, where=None):
    value, colors = lum(a), np.array([c for _, c in stops], float)
    mapped = np.stack([np.interp(value, [v for v, _ in stops], colors[:, k]) for k in range(3)], -1)
    out = a.copy()
    mask = np.ones(value.shape, bool) if where is None else where
    out[..., :3][mask] = mapped[mask]
    return out


# 面ごとに、テクスチャ上の画素・頂点の番号・重みを求める
@cache
def rasterize(name):
    part, found = by_name[name], []
    faces = part['indices'].reshape(-1, 3)
    a, b, c = (part['uv'][faces] * N).transpose(1, 0, 2)
    d = (b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])
    low = np.maximum(np.minimum(np.minimum(a, b), c).astype(int) - 1, 0)
    high = np.minimum(np.maximum(np.maximum(a, b), c).astype(int) + 1, N - 1)
    size = np.maximum(high - low + 1, 0)
    count = np.where(abs(d) < 1e-9, 0, size[:, 0] * size[:, 1])
    # 画素をまとめて計算する。重なる画素は、後の面の値にする
    group = np.cumsum(count) // 2_000_000
    for g in np.unique(group):
        k = np.flatnonzero(group == g)
        t = np.repeat(k, count[k])
        if not len(t):
            continue
        order = np.arange(len(t)) - np.repeat(np.cumsum(count[k]) - count[k], count[k])
        x, y = low[t, 0] + order % size[t, 0], low[t, 1] + order // size[t, 0]
        ax, ay = x - a[t, 0], y - a[t, 1]
        u = (ax * (c[t, 1] - a[t, 1]) - ay * (c[t, 0] - a[t, 0])) / d[t]
        v = (ay * (b[t, 0] - a[t, 0]) - ax * (b[t, 1] - a[t, 1])) / d[t]
        w = 1 - u - v
        inside = (u > -0.15) & (v > -0.15) & (w > -0.15)
        t, weight = faces[t[inside]], np.stack([w, u, v], 1)[inside]
        found.append((y[inside], x[inside], t, weight))
    return [np.concatenate(v) for v in zip(*found)]


# 頂点ごとの値をテクスチャ上に描く（立体の位置に合わせて塗るため）
def bake(part, values):
    y, x, t, weight = rasterize(part['name'])
    out = np.full((N, N, values.shape[1]), np.nan)
    out[y, x] = sum(weight[:, n, None] * values[t[:, n]] for n in range(3))
    return out


def blend(a, color, amount):
    amount = np.nan_to_num(amount)[..., None]
    a[..., :3] = a[..., :3] * (1 - amount) + np.array(color, float) * amount


def step(x, low, high):
    return np.clip((x - low) / (high - low), 0, 1)


WHITE, ICE, SKY = (252, 253, 255), (205, 217, 242), (104, 208, 250)
BLUE, COBALT, NAVY, INK = (52, 112, 222), (38, 80, 176), (30, 42, 88), (32, 30, 58)
images = {}

# ---- 色を変えられる部分 ----
# zones[画像] の各画素は (部分の番号, 混ざる部分の番号, 混ざる割合)。番号 0 は色を変えない
ZONES = ['hair', 'hairTip', 'earInner', 'earFluff', 'eyes', 'lashes', 'skin', 'jacket', 'accent', 'line', 'shirt', 'tie', 'kimono', 'kimonoTrim', 'maidDress', 'apron', 'bottom', 'frill', 'hakama', 'obi', 'inner', 'socks', 'warmers', 'shoes', 'shoeAccent', 'clipFace', 'clipWindow', 'clipBase', 'clipLine']
zones = {}


def paint(name, zone, where=None, over=None, amount=None):
    z = zones.setdefault(name, np.zeros((*images[name].shape[:2], 3), np.uint8))
    where = np.ones(z.shape[:2], bool) if where is None else where
    z[where, 0] = ZONES.index(zone) + 1
    if over:
        z[..., 1] = np.where(where, ZONES.index(over) + 1, z[..., 1])
        z[..., 2] = np.where(where, np.rint(np.nan_to_num(amount) * 255), z[..., 2])


hair = load('hair')
hair = ramp(hair, [(120, (150, 170, 215)), (165, (186, 201, 236)), (200, (236, 241, 253)), (255, (244, 247, 255))])
height = bake(by_name['hair'], by_name['hair']['position'][:, 1:2])[..., 0]
tip = 0.6 * step(-height, -1.07, -0.98) if SHELL else 0.75 * step(-height, -0.93, -0.64)
blend(hair, (122, 196, 248), tip)
images['hair'] = hair
paint('hair', 'hair', None, 'hairTip', tip)

# 頭の髪は、頭頂の房の標準的な明るさの位置の色にそろえる
p = by_name['hair']
top = p['uv'][p['strand'] & (p['position'][:, 1] > 1.15)]
pixel = (top % 1 * N).astype(int)
bright = lum(hair)[pixel[:, 1], pixel[:, 0]]
plain = top[abs(bright - np.median(bright)).argmin()]
p['uv'][~p['strand']] = plain
if SHELL:
    # 房の下に見える首元の髪
    p['uv'][~p['strand']] = nape_uv(p['position'][~p['strand'], 1])
else:
    p['uv'][below_ear] = plain
# 頭頂の房の端に残る暗い縁も同じ色にする
pixel = np.clip(p['uv'] * N, 0, N - 1).astype(int)
p['uv'][(p['position'][:, 1] > 1.215) & (lum(hair)[pixel[:, 1], pixel[:, 0]] < np.median(bright) - 6)] = plain
# 横の跳ねは、重なる房と色がずれないように、頭の髪と同じ一色にする
p['uv'][p['fan']] = plain

# 髪のUVの島ごとにテクスチャ上の場所を分ける。元のUVは、頭の髪や横の跳ねが
# 一点に潰れて前髪の範囲の中にあったり、部品同士が同じ画素を共有したりして、
# ペイントが別の場所へにじむため。島は形のまま切り取って余白付きで並べ替え、
# 画素もそのまま移すので、色・グラデーション・細部は変わらない。
# 一点や線に潰れた部分は、部品ごとに専用の場所を与え、潰れた方向へ広げる。
def repack_hair():
    part = by_name['hair']
    old_image, old_zone = images['hair'], zones['hair']
    margin = 6  # 島同士の間隔はこの2倍
    uv = part['uv'].astype(float) * N
    faces = part['indices'].reshape(-1, 3)
    tri = uv[faces]
    area = np.abs((tri[:, 1, 0] - tri[:, 0, 0]) * (tri[:, 2, 1] - tri[:, 0, 1])
                  - (tri[:, 1, 1] - tri[:, 0, 1]) * (tri[:, 2, 0] - tri[:, 0, 0])) / 2
    # 多くの頂点が共有するUV座標は、一点に潰された部分（頭の髪・横の跳ねなど）
    coords, coord_of, shared = np.unique(np.round(part['uv'], 6), axis=0, return_inverse=True, return_counts=True)
    coord_of = coord_of.ravel()
    collapsed_coord = shared > 10
    collapsed = collapsed_coord[coord_of]
    n_collapsed = collapsed[faces].sum(1)
    real = (area >= 0.5) & (n_collapsed == 0)

    # 面が画素の中心を覆うかどうかを、面の集まりごとに求める
    def covered_by(groups):
        owner = np.full((N, N), -1, np.int32)
        for number, group in enumerate(groups):
            for t in group:
                a, b, c = tri[t]
                low = np.maximum(np.floor(np.minimum(np.minimum(a, b), c)).astype(int), 0)
                high = np.minimum(np.ceil(np.maximum(np.maximum(a, b), c)).astype(int), N - 1)
                if (high < low).any():
                    continue
                ys, xs = np.mgrid[low[1]:high[1] + 1, low[0]:high[0] + 1]
                x, y = xs + 0.5, ys + 0.5
                d = (b[1] - c[1]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[1] - c[1])
                if abs(d) < 1e-9:
                    continue
                u = ((b[1] - c[1]) * (x - c[0]) + (c[0] - b[0]) * (y - c[1])) / d
                v = ((c[1] - a[1]) * (x - c[0]) + (a[0] - c[0]) * (y - c[1])) / d
                inside = (u >= -0.02) & (v >= -0.02) & (1 - u - v >= -0.02)
                owner[low[1]:high[1] + 1, low[0]:high[0] + 1][inside] = number
        return owner

    # 面積のある面を、UV座標を共有するもの同士で島に分ける
    parent = {}

    def find(x):
        parent.setdefault(x, x)
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x

    by_coord = {}
    for t in np.flatnonzero(real):
        for v in coord_of[faces[t]]:
            by_coord.setdefault(v, []).append(t)
    for group in by_coord.values():
        for t in group[1:]:
            a, b = find(group[0]), find(t)
            if a != b:
                parent[a] = b
    islands = {}
    island_of_coord = {}
    for t in np.flatnonzero(real):
        islands.setdefault(find(t), []).append(t)
        for v in coord_of[faces[t]]:
            island_of_coord[v] = find(t)
    island_keys = list(islands)
    island_number = {k: i for i, k in enumerate(island_keys)}
    # 単位: 島、または潰れた部分の専用場所。copy は画素をそのまま移す面
    units = [{'island': True, 'faces': list(islands[k]), 'copy': list(islands[k])} for k in island_keys]
    unit_of_face = np.full(len(faces), -1, int)
    for number, unit in enumerate(units):
        unit_of_face[unit['faces']] = number
    owner = covered_by([unit['faces'] for unit in units])

    def near_island(point):
        # 継ぎ目で分かれた頂点は、島の画素の近くにあることがある
        x, y = np.rint(point).astype(int)
        for r in range(0, 33, 4):
            near = owner[max(0, y - r):y + r + 1, max(0, x - r):x + r + 1]
            near = near[near >= 0]
            if len(near):
                return int(np.bincount(near).argmax())
        return -1

    # 残りの面は、接している島へ付ける。潰れた頂点は島の余白へ寄せる
    rest = []
    for t in np.flatnonzero(~real):
        here = [v for v in coord_of[faces[t]] if not collapsed_coord[v]]
        number = -1
        for v in here:
            if v in island_of_coord:
                number = island_number[island_of_coord[v]]
                break
        if number < 0 and n_collapsed[t]:
            for v in here:
                number = near_island(coords[v] * N)
                if number >= 0:
                    break
        if number >= 0:
            units[number]['faces'].append(t)
            unit_of_face[t] = number
            if not n_collapsed[t]:
                units[number]['copy'].append(t)
        else:
            rest.append(t)

    # どこにも付かない潰れた面は、立体の部品ごとに専用の場所を作る。
    # 部品の中でUVがつながっているものはまとめ、一色の部分は部品で1つにする
    piece = pieces(part)
    piece_of_face = piece[faces[:, 0]]
    parent = {}
    by_coord = {}
    for t in rest:
        for v in coord_of[faces[t]]:
            if not collapsed_coord[v]:
                by_coord.setdefault((piece_of_face[t], v), []).append(t)
    for group in by_coord.values():
        for t in group[1:]:
            a, b = find(group[0]), find(t)
            if a != b:
                parent[a] = b
    groups = {}
    for t in rest:
        groups.setdefault((piece_of_face[t], find(t)), []).append(t)
    plain_groups = {}
    patch_groups = []
    for (p, _), group in groups.items():
        if all(n_collapsed[t] == 3 for t in group):
            plain_groups.setdefault(p, []).extend(group)
        else:
            patch_groups.append(group)
    for group in patch_groups + list(plain_groups.values()):
        unit_of_face[group] = len(units)
        units.append({'island': False, 'faces': list(group), 'copy': []})

    # 単位ごとの元の範囲と、並べる矩形の大きさ
    for unit in units:
        if unit['island']:
            points = np.array([uv[v] for t in unit['faces'] for v in faces[t] if not collapsed[v]])
            unit['low'] = np.floor(points.min(0)).astype(int)
            unit['high'] = np.ceil(points.max(0)).astype(int)
            unit['size'] = unit['high'] - unit['low'] + 1 + 2 * margin
        else:
            points = uv[np.unique(faces[unit['faces']])]
            unit['low'] = np.floor(points.min(0)).astype(int)
            unit['high'] = np.ceil(points.max(0)).astype(int)
            unit['span'] = unit['high'] - unit['low'] + 1
            size = unit['span'].copy()
            shape = part['position'][faces[unit['faces']]]
            surface = np.linalg.norm(np.cross(shape[:, 1] - shape[:, 0], shape[:, 2] - shape[:, 0]), axis=1).sum() / 2
            for d in range(2):
                if unit['span'][d] <= 2:
                    # 潰れた方向は、部品の広さに応じた場所を与えて広げる
                    size[d] = int(np.clip(round(np.sqrt(max(surface, 1e-4)) * 220), 24, 64))
            unit['size'] = size + 2 * margin

    # 矩形を隙間なく並べる（スカイライン法）
    sky = np.zeros(N, int)
    for unit in sorted(units, key=lambda u: -u['size'][0] * u['size'][1]):
        w, h = (int(s) for s in unit['size'])
        candidates = {0} | {int(x) for x in np.flatnonzero(np.diff(sky) != 0) + 1}
        best = None
        for x in sorted(candidates):
            if x + w > N:
                continue
            y = int(sky[x:x + w].max())
            if best is None or y < best[1]:
                best = (x, y)
        if best is None or best[1] + h > N:
            raise ValueError('hair UV islands do not fit in the texture')
        unit['place'] = np.array(best)
        sky[best[0]:best[0] + w] = best[1] + h

    # 新しい絵。余白は髪の代表色で埋め、黒くにじまないようにする
    image = np.zeros_like(old_image)
    zone = np.zeros_like(old_zone)
    image[:] = np.median(old_image[owner >= 0], axis=0)
    zone[:] = [ZONES.index('hair') + 1, ZONES.index('hairTip') + 1, 0]
    moved_uv = {}
    for number, unit in enumerate(units):
        place = unit['place'] + margin
        if unit['island']:
            shift = place - unit['low']
            ys, xs = np.nonzero(covered_by([unit['copy']]) >= 0)
            keep = ((xs >= unit['low'][0] - 2) & (xs <= unit['high'][0] + 2)
                    & (ys >= unit['low'][1] - 2) & (ys <= unit['high'][1] + 2))
            xs, ys = xs[keep], ys[keep]
            image[ys + shift[1], xs + shift[0]] = old_image[ys, xs]
            zone[ys + shift[1], xs + shift[0]] = old_zone[ys, xs]
            unit['filled'] = (xs + shift[0], ys + shift[1])
            # 潰れた頂点の寄せ先は余白の一点。そこだけ元の色にする
            unit['corner'] = unit['place'] + margin // 2
            for t in unit['faces']:
                for v in faces[t]:
                    moved_uv[(v, number)] = unit['corner'] + 0.5 if collapsed[v] else uv[v] + shift
        else:
            inner = unit['size'] - 2 * margin
            # 元の範囲の画素を移す。潰れた方向は端の画素を繰り返す
            source = []
            for d in range(2):
                if unit['span'][d] > 2:
                    source.append(np.clip(unit['low'][d] + np.arange(inner[d]), 0, N - 1))
                else:
                    source.append(np.full(inner[d], np.clip(unit['low'][d], 0, N - 1)))
            image[place[1]:place[1] + inner[1], place[0]:place[0] + inner[0]] = old_image[np.ix_(source[1], source[0])]
            zone[place[1]:place[1] + inner[1], place[0]:place[0] + inner[0]] = old_zone[np.ix_(source[1], source[0])]
            unit['filled'] = (np.tile(np.arange(place[0], place[0] + inner[0]), inner[1]),
                              np.repeat(np.arange(place[1], place[1] + inner[1]), inner[0]))
            # 潰れた方向へは、部品の形に合わせて頂点を広げる（色は一様か帯状なので見た目は変わらない）
            verts = np.unique(faces[unit['faces']])
            shape = part['position'][verts].astype(float)
            _, _, axes = np.linalg.svd(shape - shape.mean(0), full_matrices=False)
            proj = (shape - shape.mean(0)) @ axes[:2].T
            for k, v in enumerate(verts):
                out = np.zeros(2)
                for d in range(2):
                    if unit['span'][d] > 2:
                        out[d] = uv[v, d] - unit['low'][d] + place[d]
                    else:
                        low, high = proj[:, d].min(), proj[:, d].max()
                        t = 0.5 if high - low < 1e-9 else (proj[k, d] - low) / (high - low)
                        out[d] = place[d] + 2 + t * max(inner[d] - 4, 1)
                moved_uv[(v, number)] = out

    # 矩形の中の余白は、一番近い島のふちの色で埋める
    for unit in units:
        x, y = unit['place']
        w, h = (int(s) for s in unit['size'])
        filled = np.zeros((h, w), bool)
        filled[unit['filled'][1] - y, unit['filled'][0] - x] = True
        patch_image = image[y:y + h, x:x + w]
        patch_zone = zone[y:y + h, x:x + w]
        for _ in range(margin + 2):
            near = filled.copy()
            near[1:] |= filled[:-1]
            near[:-1] |= filled[1:]
            near[:, 1:] |= filled[:, :-1]
            near[:, :-1] |= filled[:, 1:]
            grow = near & ~filled
            if not grow.any():
                break
            for dy, dx in ((1, 0), (-1, 0), (0, 1), (0, -1)):
                source = np.roll(filled, (dy, dx), (0, 1))
                if dy == 1:
                    source[0] = False
                if dy == -1:
                    source[-1] = False
                if dx == 1:
                    source[:, 0] = False
                if dx == -1:
                    source[:, -1] = False
                take = grow & source
                patch_image[take] = np.roll(patch_image, (dy, dx), (0, 1))[take]
                patch_zone[take] = np.roll(patch_zone, (dy, dx), (0, 1))[take]
                grow &= ~take
            filled = near
        if unit['island']:
            here = [v for t in unit['faces'] for v in faces[t] if collapsed[v]]
            if here:
                sx, sy = np.clip(uv[here[0]].astype(int), 0, N - 1)
                cx, cy = unit['corner'] - unit['place']
                patch_image[max(0, cy - 2):cy + 3, max(0, cx - 2):cx + 3] = old_image[sy, sx]
                patch_zone[max(0, cy - 2):cy + 3, max(0, cx - 2):cx + 3] = old_zone[sy, sx]

    # 単位ごとに頂点を分ける（同じ頂点でも、島が違えばUVが違うため）
    keys, number_of = [], {}
    indices = np.zeros_like(faces)
    for t in range(len(faces)):
        for c, v in enumerate(faces[t]):
            key = (v, int(unit_of_face[t]))
            if key not in number_of:
                number_of[key] = len(keys)
                keys.append(key)
            indices[t, c] = number_of[key]
    rows = np.array([key[0] for key in keys])
    for name in ('position', 'normal', 'joints', 'weights', 'strand', 'fan'):
        part[name] = part[name][rows]
    part['morphs'] = {name: value[rows] for name, value in part['morphs'].items()}
    part['indices'] = indices.ravel().astype(part['indices'].dtype)
    part['uv'] = (np.array([moved_uv[key] for key in keys]) / N).astype('<f4')
    print('hair uv repack', len(units), 'islands/patches, height', int(sky.max()))
    images['hair'], zones['hair'] = image, zone

repack_hair()

inside = np.zeros((N, N, 4)) + 255
blend(inside, (238, 242, 253), np.ones((N, N)))
fluff = np.broadcast_to(grid_y > 0.6, (N, N))
pink = np.where(fluff, 0, step(grid_x, 0.25, 0.7))
blend(inside, (250, 190, 196), pink)
images['ears'] = inside
paint('ears', 'hair', ~fluff, 'earInner', pink)
paint('ears', 'earFluff', fluff)

face = load('face')
# 二重の線の上の明るい部分は、肌の色にする
lid = (lum(face) > 190) & (grid_y > 0.24) & (grid_y < 0.32) & (abs(grid_x - 0.5) > 0.02) & (abs(grid_x - 0.5) < 0.2)
mouth = ((abs(grid_x - 0.5) < 0.085) & (grid_y > 0.29) & (grid_y < 0.74)) | ((abs(grid_x - 0.5) < 0.26) & (grid_y > 0.72))
lashes = (grid_y < 0.27) & ~mouth
iris = (grid_y >= 0.27) & ~mouth
face = ramp(face, [(0, (24, 22, 46)), (60, (52, 50, 92)), (150, (120, 130, 180)), (255, WHITE)], lashes)
face = ramp(
    face,
    [(30, (18, 22, 66)), (55, (20, 30, 88)), (105, (30, 84, 200)), (150, (52, 150, 240)), (200, (126, 222, 255)), (255, WHITE)],
    iris,
)
face[(grid_x < 0.022) & (grid_y > 0.36) & (grid_y < 0.48)] = (20, 18, 30, 255)
face[lid, :3] = (255, 236, 228)
# 上まぶたが瞳に落とす影
face[..., :3] *= 1 - 0.12 * ((1 - step(grid_y, 0.38, 0.54)) * iris)[..., None]
# 瞳孔の白は、瞳の色を変えても染まらないように、色を変える範囲から外す
pupil_white = iris & (grid_y > 0.76) & (abs(grid_x - 0.5) > 0.3) & (lum(face) > 140)
face[pupil_white, :3] = WHITE
images['face'] = face
# レンズ。高さごとの瞳の色を、縁に近いほど濃く重ねる。斜めから見ると、瞳の色がふくらんで見える。
# 瞳孔が白いため、白い光の点は描かない
gx, gy = (np.mgrid[0:256, 0:256][::-1] + 0.5) / 128 - 1
edge = np.hypot(gx, gy)
across, high = np.meshgrid(np.linspace(0.45, 0.7, 24) * EYE_SIZE[0], EYE_CENTER[1] - np.clip(gy[:, 0], -0.8, 0.75) * EYE_SIZE[1])
spot = np.stack([EYE_CENTER[0] + across, high, np.ones(high.shape)], -1) @ IRIS_UV
pixel = np.clip(np.stack([0.5 + spot[..., 0], spot[..., 1]], -1) * N, 0, N - 1).astype(int)
tone = np.median(face[pixel[..., 1], pixel[..., 0], :3], axis=1)
tone = np.stack([np.convolve(np.pad(tone[:, k], 12, 'edge'), np.ones(25) / 25, 'valid') for k in range(3)], 1)
images['lens'] = np.dstack([np.repeat(tone[:, None], 256, 1), 255 * (0.04 + 0.66 * step(edge, 0.3, 0.85)) * (1 - step(edge, 0.82, 0.98))])
paint('lens', 'eyes')
# レンズの陰影。下側をわずかに明るくした球面とする。瞳の色を変えても合うよう、無彩色にする
SPHERE = Image.fromarray(np.rint(np.repeat((70 * step(gy + 0.15 * gx, -0.2, 0.8))[..., None], 3, 2)).astype('uint8'))
paint('face', 'lashes', lashes | ((grid_x < 0.022) & (grid_y > 0.36) & (grid_y < 0.48)))
paint('face', 'eyes', iris & (grid_x >= 0.022) & ~pupil_white)
paint('face', 'skin', lid)

detail = load('faceacc')
keep = (grid_x > 0.63) & (grid_y > 0.43)
dark = (lum(detail) < 110) & ~keep
images['detail'] = ramp(detail, [(0, (22, 20, 44)), (60, (48, 46, 88)), (110, (90, 92, 140))], dark)
paint('detail', 'lashes', dark)
images['head'] = load('head')
images['skin'] = images['arms'] = load('Body_flatchest')
white = (abs(abs(grid_x - 0.5) - 0.38) < 0.15) & (abs(grid_y - 0.545) < 0.16) & (images['head'][..., 0] - images['head'][..., 2] < 11)
paint('head', 'skin', (images['head'][..., 0] - images['head'][..., 2] > 4) & (lum(images['head']) > 140) & ~white)  # 白目は含めない
# 白目。元の絵は肌に近い色のため、明暗を残して青みのある白にする。範囲は、穴を埋めて縁をなじませる
SCLERA, SCLERA_SHADE = np.array([246, 248, 253.0]), np.array([214, 198, 208.0])  # 光の当たる所と、影の色
sclera = Image.fromarray((white * 255).astype('uint8')).resize((512, 512), Image.BOX).filter(ImageFilter.MedianFilter(9)).filter(ImageFilter.GaussianBlur(1))
sclera = np.asarray(sclera.resize(white.shape[::-1], Image.BILINEAR)).astype(float)[..., None] / 255
light = images['head'][..., :3].mean(-1, keepdims=True) / 248
images['head'][..., :3] = images['head'][..., :3] * (1 - sclera) + np.clip(SCLERA * np.clip(light, 0.9, 1.02), 0, 255) * sclera
paint('skin', 'skin')
zones['arms'] = zones['skin']
zones['torso'] = zones['skin']
images['torso'] = images['skin'].copy()
if SHELL:
    # 元の画像に描かれた胸の陰を消す
    place = bake(by_name['torso'], by_name['torso']['position'])
    images['torso'][(place[..., 2] < 0.09) & (abs(place[..., 1] - 0.83) < 0.09), :3] = (255, 245, 236)

jacket = ramp(load('jacket'), [(150, (150, 170, 214)), (200, (206, 219, 244)), (228, (246, 249, 255)), (255, WHITE)])
place = bake(by_name['jacket'], by_name['jacket']['position'])
x, y = abs(place[..., 0]), place[..., 1]
shade = (lum(jacket) / 250)[..., None]
hem = 0.65 if SHELL else 0.69  # 裾の帯の高さ
shoulder = ((x > 0.125) & (x < 0.215)) | (x > 0.405) | (y < hem)
border = ((x >= 0.215) & (x < 0.23)) | ((x > 0.392) & (x <= 0.405)) | ((y >= hem) & (y < hem + 0.01) & (x < 0.2))
jacket[..., :3] = np.where(shoulder[..., None], np.array(BLUE) * shade, jacket[..., :3])
jacket[..., :3] = np.where(border[..., None], np.array(SKY) * shade, jacket[..., :3])


# 左袖の外側の文字。腕を下ろしたときに、横から見て正しく読める向きにする
def label(*lines, width=1200, height=800):
    sheet = Image.new('L', (width, height))
    d = ImageDraw.Draw(sheet)
    for i, line in enumerate(lines):
        font = ImageFont.load_default(height * 0.44)
        d.text((width / 2, height * (i + 0.5) / len(lines)), line, 255, font, 'mm', stroke_width=10)
    # テクスチャの細かさに合わせて縮め、縁を滑らかにする
    sheet = sheet.crop(sheet.getbbox())
    return np.asarray(sheet.resize((150, 150 * sheet.height // sheet.width), Image.LANCZOS)) / 255


text = label('OSU', 'Denken')
size = np.array([0.13, 0.13 * text.shape[0] / text.shape[1]])
outside = bake(by_name['jacket'], by_name['jacket']['normal'])[..., 1] > 0.1
column = 0.5 + (place[..., 2] - 0.097) / size[0]
row = 0.5 + (x - 0.312) / size[1]
inside = outside & (place[..., 0] < -0.2) & (column > 0) & (column < 1) & (row > 0) & (row < 1)
ink = np.zeros((N, N))
ink[inside] = text[(row[inside] * text.shape[0]).astype(int), (column[inside] * text.shape[1]).astype(int)]
if PLAIN_STYLE:
    ink[:] = 0
blend(jacket, COBALT, ink)
images['jacket'] = jacket
paint('jacket', 'jacket', None, 'accent', ink)
paint('jacket', 'accent', shoulder)
paint('jacket', 'line', border)

dark_cloth = [(60, (22, 30, 66)), (90, (32, 46, 98)), (115, (42, 60, 122)), (170, SKY), (255, SKY)]
images['shirt'] = ramp(load('shirt'), [(60, (30, 52, 116)), (95, (44, 78, 160)), (130, (60, 102, 196))])
paint('shirt', 'shirt')
skirt = load('skirt')
stripe = lum(skirt) > 142
# 裏のフリルは、元の色が明るい部分として見分ける
part = by_name['skirt']
ids = pieces(part)
at = (part['uv'] % 1 * N).astype(int) % N
tone = lum(skirt)[at[:, 1], at[:, 0]]
light = np.array([np.median(tone[ids == i]) for i in ids]) > 170
petticoat = np.nan_to_num(bake(part, light[:, None].astype(float)))[..., 0] > 0.5
skirt = ramp(skirt, dark_cloth, ~petticoat)
images['skirt'] = ramp(skirt, [(150, (176, 194, 230)), (225, (236, 242, 254)), (255, WHITE)], petticoat)
paint('skirt', 'bottom')
paint('skirt', 'line', stripe)
paint('skirt', 'frill', petticoat)
tie = load('acc')
tie[..., :3] = np.where((lum(tie) > 125)[..., None], (145, 80, 115), tie[..., :3])
images['tie'] = ramp(tie, [(60, (34, 84, 176)), (100, (74, 168, 236)), (130, (104, 208, 250))])
paint('tie', 'tie')
boots = load('boots')
shoe = grid_y < 0.575
boots = ramp(boots, [(50, (150, 168, 210)), (80, (226, 234, 250)), (100, WHITE)], ~shoe)
boots = ramp(boots, [(80, NAVY), (110, COBALT), (160, COBALT)], shoe & (lum(boots) < 165))
# 靴は、甲を白、底を青に塗り分ける
height = np.nan_to_num(bake(by_name['boots'], by_name['boots']['position'][:, 1:2])[..., 0])
for color, part in ((WHITE, height >= -0.03), (BLUE, height < -0.03)):
    boots[..., :3][shoe & (lum(load('boots')) >= 165) & part] = color
images['boots'] = boots
paint('boots', 'warmers', ~shoe)
paint('boots', 'shoeAccent', shoe)
paint('boots', 'shoes', shoe & (lum(load('boots')) >= 165) & (height >= -0.03))

# 靴下。ひざ下から足先までの面を少し外側へ写し、上端をそろえる（足の面はそのまま残し、靴下を外すと素足になる）
SOCK = 0.31
leg, foot = by_name['tights'], by_name['feet']
tri = leg['indices'].reshape(-1, 3)
low_faces = tri[(leg['position'][tri][:, :, 1] < SOCK).any(1)]
joined = {k: np.concatenate([leg[k], foot[k]]) for k in ('position', 'normal', 'uv', 'joints', 'weights')}
# 同じ位置の頂点は同じ向きへずらし、足首の継ぎ目を開かせない
_, weld = np.unique(joined['position'].round(4), axis=0, return_inverse=True)
out = np.stack([np.bincount(weld.ravel(), joined['normal'][:, k]) for k in range(3)], 1)[weld.ravel()]
sock = joined['position'] + out / (np.linalg.norm(out, axis=1, keepdims=True) + 1e-9) * 0.003
sock[:, 1] = np.minimum(sock[:, 1], SOCK)
sock = {
    **joined,
    'position': sock.astype('<f4'),
    'uv': np.stack([np.full(len(sock), 0.5), np.clip(sock[:, 1] / 0.32, 0.02, 0.98)], 1).astype('<f4'),
    'morphs': {},
}
parts.append({**sock, 'name': 'socks', 'indices': low_faces.ravel().astype(np.uint32)})
parts.append({**sock, 'name': 'sockFeet', 'indices': (foot['indices'].ravel() + len(leg['position'])).astype(np.uint32)})
images['socks'] = images['sockFeet'] = np.zeros((256, 8, 4)) + 255
stripe = (np.arange(256) + 0.5) / 256 * 0.32 > 0.298
images['socks'][..., :3] = (44, 50, 92)
images['socks'][stripe, :, :3] = SKY
paint('socks', 'socks')
paint('socks', 'line', np.broadcast_to(stripe[:, None], (256, 8)))
zones['sockFeet'] = zones['socks']

# 足と腰の素肌
hips = next(p for p in parts if p['name'] == 'hips')
for p in (by_name['tights'], by_name['feet'], hips):
    p['uv'] = np.full((len(p['position']), 2), 0.5, '<f4')
images['tights'] = images['hips'] = images['feet'] = np.zeros((8, 8, 4)) + (255, 245, 236, 255)
paint('tights', 'skin')
zones['hips'] = zones['feet'] = zones['tights']


# 面を value が 0 の線で切り分け、正の側と負の側を返す（value は頂点ごとの値）
def divide(part, value):
    keys = ('position', 'normal', 'uv', 'weights')
    full = np.zeros((len(value), len(names)))
    np.add.at(full, (np.arange(len(value))[:, None], part['joints'].astype(int)), part['weights'])
    data = {**{k: part[k] for k in keys[:3]}, 'weights': full}
    extra, cuts = {k: [] for k in keys}, {}

    def cut(a, b):
        a, b = sorted((a, b))
        if (a, b) not in cuts:
            t = value[a] / (value[a] - value[b])
            for k in keys:
                extra[k].append(data[k][a] * (1 - t) + data[k][b] * t)
            cuts[a, b] = len(value) + len(cuts)
        return cuts[a, b]

    sides = ([], [])
    for face in part['indices'].reshape(-1, 3).tolist():
        for faces, sign in zip(sides, (1, -1)):
            loop = []
            for a, b in zip(face, face[1:] + face[:1]):
                if value[a] * sign >= 0:
                    loop.append(a)
                if value[a] * value[b] < 0:
                    loop.append(cut(a, b))
            for k in range(1, len(loop) - 1):
                faces += [loop[0], loop[k], loop[k + 1]]
    if cuts:
        data = {k: np.concatenate([v, extra[k]]) for k, v in data.items()}
    joint = np.argsort(-data['weights'], 1, 'stable')[:, :4]
    weight = np.take_along_axis(data['weights'], joint, 1)
    shared = {
        **{k: data[k].astype('<f4') for k in keys[:3]},
        'joints': joint.astype(np.uint8),
        'weights': (weight / weight.sum(1, keepdims=True)).astype('<f4'),
        'morphs': {},
    }
    return [{**shared, 'indices': np.array(faces, np.uint32)} for faces in sides]


# ---- 下着 ----
# 体の表面を写し取って外側へ離し、縁取りと厚みを付けた、体とは別の布にする
TRIM, THICK = 0.006, 0.003  # 縁取りの幅と、布の厚み（m）


def combine(members):
    offsets = np.cumsum([0] + [len(p['position']) for p in members])
    return {
        **{k: np.concatenate([p[k] for p in members]) for k in ('position', 'normal', 'uv', 'joints', 'weights')},
        'indices': np.concatenate([p['indices'].ravel() + o for p, o in zip(members, offsets)]).astype(np.uint32),
        'morphs': {},
    }


# 布の端を体の側へ折り返し、厚みを見せる
def fold(part, back):
    tri = part['indices'].reshape(-1, 3)
    weld = np.unique(part['position'].round(5), axis=0, return_inverse=True)[1].ravel()
    edges = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    key = np.sort(weld[edges], 1)
    _, again, count = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    rim = edges[(count[again.ravel()] == 1) & (key[:, 0] != key[:, 1])]
    used, at = np.unique(rim, return_inverse=True)
    inner = {**{k: part[k][used] for k in ('normal', 'uv', 'joints', 'weights')}, 'position': (part['position'] - back)[used]}
    a, b = rim.T
    c, d = at.reshape(-1, 2).T + len(part['position'])
    faces = np.concatenate([np.stack([a, c, d], 1), np.stack([a, d, b], 1)])
    out = {k: np.concatenate([part[k], inner[k]]).astype(part[k].dtype) for k in inner}
    return {**part, **out, 'indices': np.concatenate([tri, faces]).ravel().astype(np.uint32)}


# edges は、布の中で正になる、端からのおよその距離（m）
def garment(name, members, edges):
    cloth = combine(members)
    weld = np.unique(cloth['position'].round(4), axis=0, return_inverse=True)[1].ravel()
    out = np.stack([np.bincount(weld, cloth['normal'][:, k]) for k in range(3)], 1)[weld]
    cloth['normal'] = (out / (np.linalg.norm(out, axis=1, keepdims=True) + 1e-9)).astype('<f4')
    for edge in edges:
        cloth = divide(cloth, edge(cloth['position']))[0]
    trims = []
    for edge in edges:
        cloth, band = divide(cloth, edge(cloth['position']) - TRIM)
        trims.append(band)
    cloth['uv'] = np.full((len(cloth['position']), 2), [0.25, 0.5], '<f4')
    trim = combine(trims)
    trim['uv'] = np.full((len(trim['position']), 2), [0.75, 0.5], '<f4')
    cloth = combine([cloth, trim])
    cloth['position'] = (cloth['position'] + cloth['normal'] * THICK).astype('<f4')
    parts.append({**fold(cloth, cloth['normal'] * (THICK + 0.002)), 'name': name})
    images[name] = np.zeros((32, 64, 4)) + (*ICE, 255)
    images[name][:, 32:, :3] = BLUE
    right = np.zeros((32, 64), bool)
    right[:, 32:] = True
    paint(name, 'inner', ~right)
    paint(name, 'accent', right)


# スカートと半ズボンの腰は体より太いため、隙間から中が見えないよう、上の縁の内側をふさぐ
def close_waist(part, turns=32):
    p = part['position']
    ring = np.flatnonzero(p[:, 1] > p[:, 1].max() - 0.03)
    middle = (p[ring].min(0) + p[ring].max(0)) / 2
    angle = np.arctan2(p[ring, 2] - middle[2], p[ring, 0] - middle[0])
    # 縁の高さは場所ごとに違うため、向きごとに最も高い頂点へつなぐ
    sector = np.floor((angle + np.pi) / (2 * np.pi) * turns).astype(int) % turns
    rim = [max(ring[sector == i], key=lambda v: p[v, 1]) for i in range(turns) if (sector == i).any()]
    turns, rim = len(rim), np.array([*rim, rim[0]])
    inner = middle + (p[rim] - middle) * [0.6, 1, 0.6]
    points = np.concatenate([p[rim], inner]).astype('<f4')
    near = np.concatenate([rim, rim])
    k = np.arange(turns)
    n = turns + 1
    faces = np.concatenate([np.stack([k, k + n, k + 1], 1), np.stack([k + 1, k + n, k + n + 1], 1)]) + len(p)
    added = {'position': points, 'normal': np.tile([0, 1, 0], (len(points), 1)), 'uv': np.tile(part['uv'][near[0]], (len(points), 1)),
        'joints': part['joints'][near], 'weights': part['weights'][near]}
    for key, v in added.items():
        part[key] = np.concatenate([part[key], v.astype(part[key].dtype)])
    part['indices'] = np.concatenate([part['indices'].ravel(), faces.ravel()]).astype(np.uint32)


close_waist(by_name['skirt'])
close_waist(next(p for p in parts if p['name'] == 'shorts'))



# 耳の付け根の開いた縁を、頭の中心へ向けて髪の内側まで延ばし、頭とのすき間をふさぐ
def root_ears(part, center=np.array([0, 1.1, 0.06]), sink=0.008):
    p, tri = part['position'].astype(float), part['indices'].reshape(-1, 3)
    solid = np.concatenate([by_name[n]['position'][by_name[n]['indices'].reshape(-1, 3)] for n in ('hair', 'head')]).astype(float)
    a, u, v = solid[:, 0], solid[:, 1] - solid[:, 0], solid[:, 2] - solid[:, 0]
    weld = np.unique(p.round(5), axis=0, return_inverse=True)[1].ravel()
    edges = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    key = np.sort(weld[edges], 1)
    _, again, count = np.unique(key, axis=0, return_inverse=True, return_counts=True)
    plate = np.bincount(pieces(part))[pieces(part)] < 400  # 毛の房を除く
    rim = edges[(count[again.ravel()] == 1) & (key[:, 0] != key[:, 1]) & plate[edges].all(1)]
    used, at = np.unique(rim, return_inverse=True)
    deep = p[used].copy()
    for i, q in enumerate(p[used]):
        reach = np.linalg.norm(q - center)
        ray = (q - center) / reach
        h = np.cross(ray, v)
        det = (u * h).sum(1)
        det = np.where(abs(det) < 1e-12, np.inf, det)
        s = ((center - a) * h).sum(1) / det
        k = np.cross(center - a, u)
        t, far = (k @ ray) / det, (v * k).sum(1) / det
        hit = far[(s >= 0) & (t >= 0) & (s + t <= 1) & (far > 0.05)]
        assert len(hit), '耳の付け根の下に頭がない'
        deep[i] = center + ray * min(reach, hit.min() - sink)
    c, d = at.reshape(-1, 2).T + len(p)
    b, e = rim.T
    faces = np.concatenate([np.stack([b, c, d], 1), np.stack([b, d, e], 1)])
    for k in ('normal', 'uv', 'joints', 'weights'):
        part[k] = np.concatenate([part[k], part[k][used]])
    part['position'] = np.concatenate([p, deep]).astype('<f4')
    part['indices'] = np.concatenate([tri, faces]).ravel().astype(np.uint32)


root_ears(by_name['ears'])

# 無地のブラジャー。帯を背中まで回し、肩ひもでつなぐ
if not SHELL:
    garment('bra', [BODY, by_name['skin'], by_name['arms']], (
        lambda q: q[:, 1] - 0.79,
        lambda q: (np.hypot(q[:, 0] / 0.064, np.minimum(q[:, 1] - 0.975, 0) / 0.075) - 1) * 0.064,
        lambda q: 0.104 - abs(q[:, 0]),
    ))
# 体の股の部分は面が重なっていて穴が開くため、股の閉じた半ズボンの形を使う。半ズボンの下にも着けたままにするため、その内側に収める
loose = next(p for p in parts if p['name'] == 'shorts')
fitted = {k: loose[k] for k in ('normal', 'uv', 'joints', 'weights', 'indices')}
fitted['position'] = (loose['position'] - loose['normal'] * 0.004).astype('<f4')
# 腰の肌は常に下着かズボンの内側にあるため、突き抜けないように奥へ下げる
for body in (hips, by_name['tights']):
    y = body['position'][:, 1].copy()
    inside = ease(y, 0.515, 0.545) * (1 - ease(y, 0.655, 0.685))
    body['position'] = (body['position'] - body['normal'] * (0.021 * inside)[:, None]).astype('<f4')
    # お尻の中央の溝は、半ズボンの縫い目から出ないようにさらに下げる
    limit = 0.075 + abs(body['position'][:, 0]) * 2.2 + 0.2 * (1 - ease(y, 0.49, 0.525) * (1 - ease(y, 0.62, 0.68)))
    body['position'][:, 2] = np.minimum(body['position'][:, 2], limit)
    crotch = (abs(body['position'][:, 0]) < 0.03) & (y > 0.525) & (y < 0.585)
    body['position'][crotch, 1] = np.maximum(body['position'][crotch, 1], 0.578)
garment('briefs', [fitted], (lambda q: q[:, 1] - 0.515, lambda q: 0.685 - q[:, 1]))


pants = Image.new('RGB', (512, 512), (38, 54, 110))
d = ImageDraw.Draw(pants)
at = lambda y: (y - HEM) / (WAIST - HEM) * 512
d.rectangle([0, 0, 512, at(CUFF)], fill=(30, 42, 90))
d.rectangle([0, at(CUFF) - 11, 512, at(CUFF) - 3], fill=SKY)
# 脇の縫い目
for u in (0, 512):
    d.line([(u, at(CUFF)), (u, 512)], fill=(26, 38, 82), width=6)
pants = np.asarray(pants.convert('RGBA')).astype(float)
images['shorts'] = pants
paint('shorts', 'bottom')
paint('shorts', 'line', abs(pants[..., :3] - SKY).sum(2) < 60)

# ---- 髪飾り（笑顔と窓）。前髪の表面に沿わせる ----
def ornament():
    s = 512
    sheet = Image.new('RGB', (s * 2, s), INK)
    d = ImageDraw.Draw(sheet)
    for k in range(2):
        d.rounded_rectangle([k * s + 34, 34, k * s + s - 34, s - 34], 92, fill=(244, 250, 255))
    # 左右で色の違う、横顔と正面が重なった顔
    tile = Image.new('RGB', (s, s), (238, 247, 255))
    t = ImageDraw.Draw(tile)
    profile = [(292, 0), (262, 90), (236, 190), (226, 282), (276, 282), (278, 350), (290, 430), (306, s)]
    t.polygon([(0, 0), *profile, (0, s)], fill=(54, 150, 246))
    t.line(profile, fill=INK, width=20, joint='curve')
    for e in (150, 366):
        t.rounded_rectangle([e - 15, 150, e + 15, 232], 15, fill=INK)
    t.arc([108, 180, s - 108, 396], 22, 158, fill=INK, width=24)
    mask = Image.new('L', (s, s))
    ImageDraw.Draw(mask).rounded_rectangle([54, 54, s - 54, s - 54], 76, fill=255)
    # 髪飾りの面は左右が反転して貼られる
    sheet.paste(ImageOps.mirror(tile), (0, 0), mask)
    for i in range(2):
        for j in range(2):
            a, b = s + 84 + i * 182, 84 + j * 182
            d.rounded_rectangle([a, b, a + 160, b + 160], 34, fill=((92, 186, 250), (44, 112, 226))[j])
    # 縮小前の色から部分を決め、縮小後の画素には、多い方から2つの部分とその割合を書く
    flat = np.asarray(sheet).astype(int)
    colors = [('clipLine', INK), ('clipBase', (244, 250, 255)), ('clipBase', (238, 247, 255)), ('clipFace', (54, 150, 246)), ('clipWindow', (92, 186, 250)), ('clipWindow', (44, 112, 226))]
    nearest = np.argmin([abs(flat - c).sum(2) for _, c in colors], 0)
    number = np.array([ZONES.index(z) + 1 for z, _ in colors])[nearest]
    used = np.unique(number)
    share = np.stack([(number == k).reshape(256, s // 256, 512, s // 256).mean((1, 3)) for k in used], 2)
    order = np.argsort(-share, 2)
    ratio = np.take_along_axis(share, order, 2)
    zone = np.dstack([used[order[..., 0]], used[order[..., 1]], np.rint(ratio[..., 1] / (ratio[..., 0] + ratio[..., 1]) * 255)])
    return np.asarray(sheet.resize((512, 256), Image.LANCZOS).convert('RGBA')).astype(float), zone.astype(np.uint8)


images['clipFace'], zones['clipFace'] = ornament()
images['clipWindow'], zones['clipWindow'] = images['clipFace'], zones['clipFace']


for k, (name, cx, cy, angle) in enumerate([('clipFace', 0.088, 1.205, 0.16), ('clipWindow', -0.088, 1.222, -0.3)]):
    clip = {k: [] for k in ('position', 'normal', 'uv', 'indices', 'joints', 'weights')}
    # 髪の表面に、なめらかな曲面を当てはめる。髪飾りは、この曲面に沿って曲げる
    grid = np.stack(np.meshgrid(np.linspace(-0.026, 0.026, 15), np.linspace(-0.026, 0.026, 15)), -1).reshape(-1, 2)
    depth = surface('hair', grid + [cx, cy])
    # 髪の束のすき間（奥に見える面）は除く
    keep = depth < np.nanmedian(depth) + 0.008
    grid, depth = grid[keep], depth[keep]
    terms = lambda q: np.stack([np.ones(len(q)), q[:, 0], q[:, 1], q[:, 0] ** 2, q[:, 0] * q[:, 1], q[:, 1] ** 2], 1)
    # 髪の束の段差で曲がりすぎないように、2次の項を抑える
    flat = np.diag([0, 0, 0, 0.02, 0.02, 0.02])
    m = terms(grid)
    fit = np.linalg.solve(m.T @ m + flat.T @ flat, m.T @ depth)
    gap = m @ fit - depth  # 正なら、髪が曲面より手前に出ている
    front = gap.max() + 0.0003
    normal = np.array([fit[1], fit[2], -1])
    normal /= np.linalg.norm(normal)
    side = np.cross([0, 1, 0], normal)
    side /= np.linalg.norm(side)
    rise = np.cross(normal, side)
    right, over = np.cos(angle) * side + np.sin(angle) * rise, np.cos(angle) * rise - np.sin(angle) * side
    ring = 32
    a = np.arange(ring) * 2 * np.pi / ring
    squircle = lambda t: np.sign(t) * abs(t) ** 0.36
    u, v = squircle(np.cos(a)), squircle(np.sin(a))
    start = sum(len(p) for p in clip['position'])
    # 厚さ 4 mm の板にする。厚くすると、裏側が頭に突き刺さって見える
    rings = [(0, 0.0015), (0.3, 0.0015), (0.6, 0.0015), (0.93, 0.0012), (1, -0.0005), (1, -0.0025), (0, -0.0025)]
    for scale, lift in rings:
        r = 0.028 * scale
        flat = np.outer(u * r, right) + np.outer(v * r, over)
        point = flat + [cx, cy, 0]
        point[:, 2] = terms(flat[:, :2]) @ fit
        clip['position'].append(point + normal * (lift + front))
        edge = min(scale, 0.995) if lift > -0.002 else 0.998
        clip['uv'].append(np.stack([(0.5 - u * edge / 2 + k) / 2, 0.5 - v * edge / 2], 1))
        slope = np.stack([fit[1] + 2 * fit[3] * flat[:, 0] + fit[4] * flat[:, 1], fit[2] + fit[4] * flat[:, 0] + 2 * fit[5] * flat[:, 1], np.full(ring, -1)], 1)
        slope /= np.linalg.norm(slope, axis=1, keepdims=True)
        mixed = slope + (np.outer(u, right) + np.outer(v, over)) * (0 if scale < 0.95 else 0.8)
        clip['normal'].append(mixed / np.linalg.norm(mixed, axis=1, keepdims=True))
    for r in range(len(rings) - 1):
        for i in range(ring):
            p, q = start + r * ring + i, start + r * ring + (i + 1) % ring
            clip['indices'] += [p, p + ring, q + ring, p, q + ring, q]
    # 下にある髪と同じ骨に付け、髪が揺れても離れないようにする
    h = by_name['hair']['position']
    under = (np.hypot(h[:, 0] - cx, h[:, 1] - cy) < 0.035) & (h[:, 2] < fit[0] + 0.02)
    total = np.bincount(by_name['hair']['joints'][under].ravel(), by_name['hair']['weights'][under].ravel(), minlength=len(names))
    bones = np.argsort(-total)[:4]
    clip['joints'].append(np.tile(bones, (len(rings) * ring, 1)).astype(np.uint8))
    clip['weights'].append(np.tile(total[bones] / total[bones].sum(), (len(rings) * ring, 1)))
    clip = {k: np.concatenate(v) if k != 'indices' else np.array(v, np.uint32) for k, v in clip.items()}
    parts.append({'name': name, 'morphs': {}, **clip})

# ---- 書き出し ----
chunks, views, accessors = [], [], []


def view(data, target=None):
    offset = sum(map(len, chunks))
    chunks.append(data + b'\0' * (-len(data) % 4))
    views.append({'buffer': 0, 'byteOffset': offset, 'byteLength': len(data), **({'target': target} if target else {})})
    return len(views) - 1


def accessor(array, kind, target=None, bounds=False, normalized=False):
    component = {'f': 5126, 'H': 5123, 'B': 5121, 'I': 5125}[array.dtype.char if array.dtype.char != 'L' else 'I']
    a = {'bufferView': view(array.tobytes(), target), 'componentType': component, 'count': len(array), 'type': kind}
    if normalized:
        a['normalized'] = True
    if bounds:
        a['min'], a['max'] = array.min(0).tolist(), array.max(0).tolist()
    accessors.append(a)
    return len(accessors) - 1


def floats(a):
    return np.ascontiguousarray(a, np.float32)


# 描画回数を減らすため、同じ描き方の部品を1つの材質にまとめ、テクスチャの使っている範囲を1枚に並べる
EXPRESSIONS = ['a', 'i', 'u', 'e', 'o', 'blink', 'blink_l', 'blink_r', 'joy', 'angry', 'sorrow', 'fun']
by_name.update({p['name']: p for p in parts})
# シャツの裾は下着の腰の位置で止め、半ズボンの腰の内側へ収める。下や外へ出すと、下着や半ズボンと突き抜ける
shirt = by_name['shirt']


def bottom_edge(part, height):
    tri = part['indices'].reshape(-1, 3)
    weld = np.unique(part['position'].round(5), axis=0, return_inverse=True)[1].ravel()
    edges = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    _, again, count = np.unique(np.sort(weld[edges], 1), axis=0, return_inverse=True, return_counts=True)
    open_ends = weld[edges[count[again.ravel()] == 1]]
    return np.isin(weld, open_ends) & (part['position'][:, 1] < height)


shirt_hem = bottom_edge(shirt, 0.76)


def tuck_shirt(points):
    q = points.copy()
    q[:, 1] = np.where(shirt_hem, 0.682, np.maximum(q[:, 1], 0.682))
    # 半ズボンの断面（角の丸い楕円）より少し内側へ収める
    outer, fore, rear = (np.interp(q[:, 1], list(SIZE), [v[k] for v in SIZE.values()]) for k in (0, 3, 4))
    middle = (fore + rear) / 2
    reach = ((abs(q[:, 0]) / outer) ** (2 / 0.82) + (abs(q[:, 2] - middle) / ((rear - fore) / 2)) ** (2 / 0.82)) ** 0.41
    shrink = 1 + (np.minimum(0.95 / np.maximum(reach, 1e-6), 1) - 1) * (1 - ease(q[:, 1], 0.705, 0.73))
    q[:, 0] *= shrink
    q[:, 2] = middle + (q[:, 2] - middle) * shrink
    return q


base = shirt['position'].copy()
shirt['position'] = tuck_shirt(base).astype(base.dtype)
for name, delta in shirt['morphs'].items():
    shirt['morphs'][name] = (tuck_shirt(base + delta) - shirt['position']).astype(delta.dtype)
make_wardrobe(parts, by_name, images, paint, bake, index)
WARDROBE = {
    'Kimono': ['kimonoOuter', 'kimonoObi'],
    'Maid Blouse': ['maidOuter', 'maidInner'],
    'Hakama Skirt': ['hakamaSkirt'],
    'Hakama Pants': ['hakamaPants'],
    'Maid Skirt': ['maidSkirt'],
}

# 顔に沿う彩色面。照れと青ざめは普段は透明にし、表情の強さに応じて不透明にする（VRMの materialValues）。
# 肌の裏へ沈めて隠すと、目の穴から見えてしまう
FACE_EFFECTS = {'blush': 'Face Blush', 'pale': 'Face Pale', 'sweat': 'Face Sweat'}
FADES = {'blush', 'pale'}
head = by_name['head']
head_pos = head['position']
head_tri = head['indices'].reshape(-1, 3)
front = (head['normal'][head_tri, 2].mean(1) < -0.18) & (head_pos[head_tri, 2].mean(1) < 0.02)
face_uv = np.clip((head_pos[:, :2] - [-0.15, 0.965]) / [0.30, 0.245], 0, 1).astype('<f4')
u, v = (np.mgrid[0:256, 0:256] + 0.5) / 256
x, y = v * 0.30 - 0.15, u * 0.245 + 0.965
cold = step(y, 1.062, 1.142) * (1 - step(abs(x), 0.096, 0.145))
parts.append({**head, 'name': 'pale', 'position': (head_pos + head['normal'] * 0.001).astype('<f4'),
              'uv': face_uv.copy(), 'indices': head_tri[front].ravel(),
              'morphs': {**head['morphs'], 'pale': (head['normal'] * 0.001).astype('<f4')}})
images['pale'] = np.empty((256, 256, 4), np.float32)
images['pale'][..., :3] = (87, 119, 178)
images['pale'][..., 3] = np.where(cold > 0.03, cold * 196, 0)


def decal(name, patches, image):
    """顔に沿う小さな面の集まり。重みが0のときは中心の1点に縮め、重みで広がる。
    patches: (中心, 半幅, 半高, 画像の左端, 右端, 隠す深さ, 面の奥行き, 現れるときの大きさ)。隠す深さがあると、重みが上がってから現れる。"""
    start, goal, uvs, faces = [], [], [], []
    for (cx, cy), w, h, left, right, hidden, depth, first in patches:
        nx, ny = 13, 9
        gx, gy = np.meshgrid(np.linspace(-1, 1, nx), np.linspace(-1, 1, ny))
        xy = np.stack([cx + gx.ravel() * w, cy + gy.ravel() * h], 1)
        # 中心と周りをまとめて調べ、面の外の点も近い点の奥行きでそろえる
        near = [cx, cy] + (xy - [cx, cy]) * first
        z = depth(np.concatenate([[[cx, cy]], xy, near]))
        middle, z, sunk = z[0], z[1:len(xy) + 1], z[len(xy) + 1:]
        goal.append(np.column_stack([xy, z]))
        start.append(np.column_stack([near, (sunk if first else np.full(len(xy), middle)) + hidden]))
        uvs.append(np.stack([left + (right - left) * (gx.ravel() + 1) / 2, (gy.ravel() + 1) / 2], 1))
        grid = np.arange(nx * ny).reshape(ny, nx) + sum(len(q) for q in goal[:-1])
        q = [grid[:-1, :-1], grid[:-1, 1:], grid[1:, 1:], grid[1:, :-1]]
        faces.append(np.stack([q[0], q[2], q[1], q[0], q[3], q[2]], -1).reshape(-1, 3))
    start, goal, uvs, faces = (np.concatenate(v) for v in (start, goal, uvs, faces))
    a, b, c = goal[faces].transpose(1, 0, 2)
    flip = np.cross(b - a, c - a)[:, 2] > 0
    faces[flip] = faces[flip][:, ::-1]
    n = len(start)
    parts.append({**head, 'name': name, 'position': start.astype('<f4'),
                  'normal': np.tile([0, 0, -1], (n, 1)).astype(head['normal'].dtype),
                  'uv': uvs.astype(head['uv'].dtype), 'indices': faces.ravel().astype(head['indices'].dtype),
                  'joints': np.tile([index['Head'], 0, 0, 0], (n, 1)).astype(head['joints'].dtype),
                  'weights': np.tile([1, 0, 0, 0], (n, 1)).astype(head['weights'].dtype),
                  'morphs': {name: (goal - start).astype('<f4')}})
    # 画像の先頭の行は、面の下端に対応する
    images[name] = np.asarray(image.transpose(Image.FLIP_TOP_BOTTOM)).astype(np.float32)


def blush_texture(width, height, strokes, strength):
    """淡い楕円のぼかしに、斜めの照れ線を重ねる。"""
    s = 4
    v, u = (np.mgrid[0:height * s, 0:width * s] + 0.5) / np.array([height * s, width * s])[:, None, None] * 2 - 1
    soft = np.clip(1 - (u ** 2 + v ** 2), 0, 1) ** 1.3 * strength
    lines = Image.new('L', (width * s, height * s))
    d = ImageDraw.Draw(lines)
    for cx in strokes:
        px, py = width * s * (0.5 + cx / 2), height * s * 0.5
        d.line([(px - height * s * 0.09, py + height * s * 0.2), (px + height * s * 0.09, py - height * s * 0.2)], fill=255, width=s * 4)
    line = np.asarray(lines) / 255
    alpha = soft + line * 0.85 * (1 - soft)
    color = np.array([242, 108, 124]) * (1 - line[..., None]) + np.array([214, 62, 92]) * line[..., None]
    rgba = np.dstack([color, alpha * 255]).astype(np.uint8)
    return Image.fromarray(rgba, 'RGBA').resize((width, height), Image.LANCZOS)




# 頬は、元の顔に描かれている赤みと斜線を取り出し、同じ形のまま濃くして広げる
head_image = load('head')
tri = head_tri[front]
corner_xy, corner_uv = head_pos[tri, :2], head['uv'][tri]
e1, e2 = corner_xy[:, 1] - corner_xy[:, 0], corner_xy[:, 2] - corner_xy[:, 0]
area = e1[:, 0] * e2[:, 1] - e1[:, 1] * e2[:, 0]
valid = abs(area) > 1e-12


def uv_at(point):
    """正面から見た位置にある、頭の面のテクスチャ座標。"""
    d = point - corner_xy[valid, 0]
    a = (d[:, 0] * e2[valid, 1] - d[:, 1] * e2[valid, 0]) / area[valid]
    b = (e1[valid, 0] * d[:, 1] - e1[valid, 1] * d[:, 0]) / area[valid]
    inside = np.flatnonzero((a >= -1e-4) & (b >= -1e-4) & (a + b <= 1 + 1e-4))
    if not len(inside):
        return None
    k = inside[0]
    t = corner_uv[valid][k]
    return t[0] + a[k] * (t[1] - t[0]) + b[k] * (t[2] - t[0])


grid = np.stack(np.meshgrid(np.linspace(-0.13, 0.13, 261), np.linspace(0.97, 1.08, 111)), -1).reshape(-1, 2)
found = [(q, uv_at(q)) for q in grid]
found = [(q, t) for q, t in found if t is not None]
points = np.array([q for q, _ in found])
pixels = np.array([head_image[min(int(t[1] % 1 * head_image.shape[0]), head_image.shape[0] - 1),
                              min(int(t[0] % 1 * head_image.shape[1]), head_image.shape[1] - 1), :3] for _, t in found])
redness = pixels[:, 0] - pixels[:, 1]
cheek_at = []
for side in (-1, 1):
    pick = (points[:, 0] * side > 0.03) & (redness > 24)
    cheek_at.append((points[pick] * redness[pick, None]).sum(0) / redness[pick].sum())
# 左右の位置は、平均をとって対称にする
across, high = np.mean([abs(c[0]) for c in cheek_at]), np.mean([c[1] for c in cheek_at])
cheek_at = [np.array([-across, high]), np.array([across, high])]


def cheek_texture(center, half_w, half_h, width, height):
    """元の頬の範囲を切り出し、肌より赤い分を重ねる色にする。斜線は濃い線として残す。"""
    u, v = np.meshgrid((np.arange(width) + 0.5) / width * 2 - 1, (np.arange(height) + 0.5) / height * 2 - 1)
    sample = np.full((height, width, 3), 255.0)
    for row in range(height):
        for col in range(width):
            # 画像の先頭の行は面の上端。面の奥行きの向きに合わせて、下から順に読む
            t = uv_at(center + [u[row, col] * half_w, -v[row, col] * half_h])
            if t is not None:
                sample[row, col] = head_image[min(int(t[1] % 1 * head_image.shape[0]), head_image.shape[0] - 1),
                                              min(int(t[0] % 1 * head_image.shape[1]), head_image.shape[1] - 1), :3]
    red = sample[..., 0] - sample[..., 1]
    soft = Image.fromarray(np.clip(red * 4, 0, 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(width / 16))
    soft = np.asarray(soft) / 4
    line = np.clip((red - soft - 6) / 18, 0, 1)
    fade = np.clip(1.15 - (u ** 2 + v ** 2), 0, 1)
    glow = np.clip(soft / max(soft.max(), 1) * 1.1, 0, 1) * fade * 0.68
    line = line * fade
    alpha = glow + line * (1 - glow)
    color = np.array([244, 104, 122]) * (1 - line[..., None]) + np.array([212, 56, 88]) * line[..., None]
    return Image.fromarray(np.dstack([color, alpha * 255]).astype(np.uint8), 'RGBA')


# 左右の頬は、元の頬と同じ形の色を、頭の面に沿った薄い層で重ねる。鼻の上は、強さが半分を超えてから肌の表に出る
LOW, SPAN = np.array([-0.14, 0.96]), np.array([0.28, 0.13])
half_w, half_h = 0.038, 0.025
NOSE_AT = (0.5, 0.65, 0.8)


def lighten(image, layers):
    """重ねた層の合計が、元の濃さになるように薄くする。"""
    rgba = np.asarray(image).astype(float)
    rgba[..., 3] = (1 - (1 - rgba[..., 3] / 255) ** (1 / layers)) * 255
    return Image.fromarray(rgba.round().astype(np.uint8), 'RGBA')


def place(sheet, image, center, w, h, left):
    size = np.rint(np.array([w, h]) * 2 / SPAN * [512, 256]).astype(int)
    corner = (center - [w, h] - LOW) / SPAN * [512, 256]
    sheet.paste(image.resize(tuple(size), Image.LANCZOS), (left + int(round(corner[0])), int(round(256 - corner[1] - size[1]))))


sheet = Image.new('RGBA', (1024, 256), (244, 104, 122, 0))
for center in cheek_at:
    place(sheet, cheek_texture(center, half_w, half_h, 256, 168), center, half_w, half_h, 0)
# 目の穴の縁で色が途切れて見えないよう、縁に近い所をぼかす
weld = np.unique(head_pos.round(5), axis=0, return_inverse=True)[1].ravel()[head_tri]
edges = np.sort(np.concatenate([weld[:, [0, 1]], weld[:, [1, 2]], weld[:, [2, 0]]]), axis=1)
open_edges, times = np.unique(edges, axis=0, return_counts=True)
spots = np.unique(head_pos.round(5), axis=0)
rim = spots[open_edges[times == 1]]
rim = (rim[:, None, 0] + np.linspace(0, 1, 6)[None, :, None] * (rim[:, None, 1] - rim[:, None, 0])).reshape(-1, 3)
rim = rim[(rim[:, 2] < 0.02) & (rim[:, 1] > 1.0) & (abs(rim[:, 0]) > 0.02)][:, :2]
dots = np.stack(np.meshgrid((np.arange(512) + 0.5) / 512, 1 - (np.arange(256) + 0.5) / 256), -1) * SPAN + LOW
away = np.array([np.sqrt(((row[:, None] - rim[None]) ** 2).sum(2).min(1)) for row in dots])
faded = np.asarray(sheet).copy()
faded[:, :512, 3] = (faded[:, :512, 3] * ease(away, 0.001, 0.009)).astype(np.uint8)
sheet = Image.fromarray(faded, 'RGBA')
# 鼻の上は、重みが半分を超えてから現れる
nose_at = np.array([0.0, (cheek_at[0][1] + cheek_at[1][1]) / 2 + 0.014])
place(sheet, lighten(blush_texture(256, 64, (-0.16, 0.16), 0.55), len(NOSE_AT)), nose_at, 0.042, 0.011, 512)

normal = head['normal'] / np.linalg.norm(head['normal'], axis=1, keepdims=True)
layer_points, layer_moves, layer_uvs, layer_faces, layer_from = [], [], [], [], []
layers = [(0.0, 0.0)] + [(at, 0.5) for at in NOSE_AT]
for n, (at, left) in enumerate(layers):
    inside = np.zeros(len(tri), bool)
    for center, w, h in ([(c, half_w, half_h) for c in cheek_at] if left == 0 else [(nose_at, 0.042, 0.011)]):
        inside |= (corner_xy.max(1) >= center - [w, h]).all(1) & (corner_xy.min(1) <= center + [w, h]).all(1)
    used, again = np.unique(tri[inside], return_inverse=True)
    # 重みが at を超えると、肌の表に出る
    out = 0.0007 + n * 0.0001
    sunk = out * at / (1 - at)
    layer_faces.append(again.reshape(-1, 3) + sum(len(q) for q in layer_points))
    layer_from.append(used)
    layer_points.append(head_pos[used] + normal[used] * (-sunk if at else out))
    layer_moves.append(normal[used] * ((sunk + out) if at else 0))
    uv = np.clip((head_pos[used, :2] - LOW) / SPAN, 0, 1)
    layer_uvs.append(np.stack([left + uv[:, 0] / 2, uv[:, 1]], 1))
layer_points, layer_moves, layer_uvs, layer_faces = (np.concatenate(v) for v in (layer_points, layer_moves, layer_uvs, layer_faces))
count, layer_from = len(layer_points), np.concatenate(layer_from)
parts.append({**head, 'name': 'blush', 'position': layer_points.astype('<f4'),
              'normal': np.tile([0, 0, -1], (count, 1)).astype(head['normal'].dtype),
              'uv': layer_uvs.astype(head['uv'].dtype), 'indices': layer_faces.ravel().astype(head['indices'].dtype),
              'joints': np.tile([index['Head'], 0, 0, 0], (count, 1)).astype(head['joints'].dtype),
              'weights': np.tile([1, 0, 0, 0], (count, 1)).astype(head['weights'].dtype),
              # 目の形や表情で頭の面が動いても、肌の裏に隠れたままになるように、頭と同じモーフで動かす
              'morphs': {**{k: m[layer_from] for k, m in head['morphs'].items()}, 'blush': layer_moves.astype('<f4')}})
# 画像の先頭の行は、面の下端に対応する
images['blush'] = np.asarray(sheet.transpose(Image.FLIP_TOP_BOTTOM)).astype(np.float32)


def sweat_texture(width, height):
    """上がとがったしずく。縁取り、下へ濃くなる水色、白い光を描く。"""
    s = 4
    w, h = width * s, height * s
    turn = np.linspace(0, 2 * np.pi, 200)
    shape = np.stack([np.sin(turn) * np.sin(turn / 2) ** 1.4, -np.cos(turn)], 1)

    def mask(scale, lower):
        image = Image.new('L', (w, h))
        ImageDraw.Draw(image).polygon([(w / 2 + px * w * 0.47 * scale, h / 2 + py * h * 0.47 * scale + lower) for px, py in shape], fill=255)
        return np.asarray(image) > 127

    outer, inner = mask(1, 0), mask(0.74, h * 0.035)
    t = np.linspace(0, 1, h)[:, None, None]
    water = np.array([224, 245, 255]) * (1 - t) + np.array([88, 176, 240]) * t
    rgb = np.where(inner[..., None], water, np.array([44, 86, 160]))
    image = Image.fromarray(np.dstack([np.broadcast_to(rgb, (h, w, 3)), outer * 255]).astype(np.uint8), 'RGBA')
    d = ImageDraw.Draw(image)
    d.ellipse([w * 0.27, h * 0.56, w * 0.43, h * 0.76], fill=(255, 255, 255, 255))
    d.ellipse([w * 0.36, h * 0.79, w * 0.44, h * 0.85], fill=(255, 255, 255, 255))
    return image.resize((width, height), Image.LANCZOS)


# 冷や汗は前髪の手前に出す
hair_near = by_name['hair']['position']
hair_near = hair_near[np.linalg.norm(hair_near[:, :2] - [0.118, 1.082], axis=1) < 0.035]
drop_z = hair_near[:, 2].min() - 0.008
decal('sweat', [((0.118, 1.082), 0.017, 0.029, 0.0, 1.0, 0.0, lambda xy: np.full(len(xy), drop_z), 0)], sweat_texture(96, 160))

# 丸メガネ。瞳や角膜と独立して頭に固定し、透明なレンズ部分は開けておく。
def glasses():
    def wire(path, radius, axis, closed=False, gold=False):
        # 中心線に沿って八角形の断面をつなぐ。輪は始点と終点でも接線をそろえる。
        tangent = np.roll(path, -1, axis=0) - np.roll(path, 1, axis=0) if closed else np.gradient(path, axis=0)
        tangent /= np.linalg.norm(tangent, axis=1, keepdims=True)
        across = np.cross(tangent, axis)
        across /= np.linalg.norm(across, axis=1, keepdims=True)
        turn = np.arange(8)[:, None] * np.pi / 4
        normal = np.cos(turn) * across[:, None] + np.sin(turn) * np.cross(tangent, across)[:, None]
        points = path[:, None] + normal * np.asarray(radius).reshape(-1, 1, 1)
        a = np.arange(len(path) * 8).reshape(-1, 8)
        if not closed:
            a = a[:-1]
        b = np.roll(a, -1, axis=1)
        c, d = (a + 8) % (len(path) * 8), (b + 8) % (len(path) * 8)
        normal = normal.reshape(-1, 3)
        return {
            'position': points.reshape(-1, 3),
            'normal': normal,
            'indices': np.stack([a, b, c, b, d, c], -1).ravel(),
            'uv': np.stack([np.full(len(normal), 0.75 if gold else 0.25), 0.5 - 0.45 * normal[:, 1]], 1),
            'joints': np.tile([index['Head'], 0, 0, 0], (len(normal), 1)),
            'weights': np.tile([1, 0, 0, 0], (len(normal), 1)),
        }

    # 目尻側を少し持ち上げ、頬に沿って奥へ曲げる。上縁だけ少し太くする。
    angle = np.arange(64) * np.pi / 32
    x = EYE_CENTER[0] + 0.055 * np.cos(angle)
    y = EYE_CENTER[1] - 0.008 + 0.045 * np.sin(angle) + 0.003 * np.cos(angle)
    z = -0.077 + 0.023 * (x / 0.122) ** 2
    frame = []
    for side in (-1, 1):
        rim = np.stack([side * x, y, z], 1)
        frame.append(wire(rim, 0.003 + 0.0007 * np.sin(angle), [0, 0, 1], closed=True))
        # こめかみの金具から耳の下へ回り込むつる
        arm = np.array([
            [0.119, 1.071, -0.055], [0.131, 1.072, -0.053], [0.137, 1.072, -0.049],
            [0.141, 1.072, -0.040], [0.151, 1.070, 0.020], [0.152, 1.066, 0.060],
            [0.148, 1.055, 0.081], [0.144, 1.035, 0.096], [0.144, 1.033, 0.097],
        ]) * [side, 1, 1]
        frame.append(wire(arm, [0.004, 0.004, 0.0035, 0.003, 0.0025, 0.0025, 0.003, 0.003, 0], [0, 1, 0]))
        frame.append(wire(arm[1:3], 0.0044, [0, 1, 0], gold=True))
    t = np.linspace(-1, 1, 13)
    bridge = np.stack([0.013 * t, 1.071 - 0.007 * t**2, -0.080 + 0.003 * t**2], 1)
    frame.append(wire(bridge, 0.0024, [0, 0, 1]))
    return {**combine(frame), 'name': 'glasses'}


parts.append(glasses())
# 紺のフレームと金具に上からの光を入れる。独立した画像にして既存のペイントの座標を保つ。
images['glasses'] = np.empty((32, 32, 4), np.uint8)
images['glasses'][:, :16] = np.linspace([84, 89, 120, 255], [26, 25, 46, 255], 32)[:, None]
images['glasses'][:, 16:] = np.linspace([255, 231, 169, 255], [162, 95, 59, 255], 32)[:, None]


# 前髪・後ろ髪・左右の結び髪はそれぞれ独立したメッシュで切り替える。
FRONTS = [
    ('bob', 'Hair Bob', '流し前髪'), ('twin', 'Hair Twin', 'オン眉'),
    ('mash', 'Hair Mash', 'ふんわりマッシュ'), ('wolf', 'Hair Wolf', 'かき上げウルフ'),
]
BACKS = [('bob', 'Hair Back Bob', '内巻きボブ'), ('mash', 'Hair Back Mash', '丸みショート'),
         ('wolf', 'Hair Back Wolf', '外ハネウルフ')]
TAILS = [('L', 'Hair Tie L', '左の結び髪'), ('R', 'Hair Tie R', '右の結び髪')]
# 頭頂部が平らに見えないように、髪の上部を持ち上げ、左右をふくらませる。形を作り終えた髪に、最後に掛ける
HAIR_LIFT, HAIR_SIDE = 0.024, 0.006  # 頭頂部を上げる量と、上部の左右を外へ出す量（m）
HAIR_CENTER = 0.071084  # 頭頂部の中心の奥行き（m）


def fluff(points):
    x, y, z = np.asarray(points, float).T
    depth = z - HAIR_CENTER
    near = np.minimum(1, (x / 0.2) ** 2 + (depth / 0.2) ** 2)
    grow = 1 + 0.06 * ease(y, 1.12, 1.24)
    side = HAIR_SIDE * np.exp(-(((y - 1.265) / 0.055) ** 2)) * ease(abs(x), 0.03, 0.12)
    return np.stack([x * grow + np.sign(x) * side, y + HAIR_LIFT * ease(y, 1.13, 1.27) * (1 - near**2) + side * 0.75, HAIR_CENTER + depth * grow], 1)


# 前髪が埋めないように避ける髪飾り
CLIPS = [p['position'] for p in parts if p['name'] in ('clipFace', 'clipWindow')]
STYLE_MESHES = {}
for section, options in [('front', FRONTS), ('back', BACKS), ('tail', TAILS)]:
    for style, node, _ in options:
        key = section + '_' + style
        STYLE_MESHES[node] = key
        part, images[key], tint = hairstyle(section, style, index, position, combine, CLIPS)
        parts.append({**part, 'name': key})
        paint(key, 'hair', tint >= 0, 'hairTip', np.maximum(tint, 0))


# 表情のカスタマイズで個別に調節する部分
EXPRESSION_PARTS = ['eyeSmile', 'eyeAngry', 'eyeJito', 'eyeWide', 'browUp', 'browDown', 'browSad', 'browAngry', 'mouthSmile', 'mouthGrin', 'mouthFrown', 'mouthTriangle', 'cheekPuff']
GROUPS = {
    'face': ['face', 'detail', 'clipFace', 'clipWindow'],
    'head': ['head'],
    'hair': ['hair', 'ears'],
    'skin': ['skin', 'arms', 'tights', 'feet', 'torso', 'hips'],
    'clothes': ['jacket', 'skirt', 'shirt', 'boots', 'tie', 'socks', 'sockFeet', 'shorts', 'bra', 'briefs'],
    'lens': ['lens'],
    'wardrobe': [name for members in WARDROBE.values() for name in members],
    **{effect: [effect] for effect in FACE_EFFECTS},
    'glasses': ['glasses'],
    'styledHair': list(STYLE_MESHES.values()),
}
# 表示を切り替える単位で分けたメッシュ（名前: [(材質, 部品), ...]）。名前で探すため、骨と同じ名前は付けない
MESHES = {
    'Face': [('head', ['head']), ('face', ['face', 'detail'])],
    'Hair': [('hair', ['hairBase'])],
    'Hair Bangs': [('hair', ['bangs'])],
    'Hair Blunt': [('hair', ['blunt'])],
    'Ears': [('hair', ['ears'])],
    'Skin': [('skin', ['skin'])],
    'Torso': [('skin', ['torso'])],
    'Pelvis': [('skin', ['hips'])],
    'Bra': [('clothes', ['bra'])],
    'Briefs': [('clothes', ['briefs'])],
    'Arms': [('skin', ['arms'])],
    'Legs': [('skin', ['tights'])],
    'Feet': [('skin', ['feet'])],
    'Socks': [('clothes', ['socks'])],
    'Sock Feet': [('clothes', ['sockFeet'])],
    'Jacket': [('clothes', ['jacket'])],
    'Shirt': [('clothes', ['shirt'])],
    'Shoes': [('clothes', ['boots'])],
    'Necktie': [('clothes', ['tie'])],
    'Skirt': [('clothes', ['skirt'])],
    'Shorts': [('clothes', ['shorts'])],
    'Clip Face': [('face', ['clipFace'])],
    'Clip Window': [('face', ['clipWindow'])],
    'Lens': [('lens', ['lens'])],
    **{label: [('wardrobe', members)] for label, members in WARDROBE.items()},
    **{label: [(effect, [effect])] for effect, label in FACE_EFFECTS.items()},
    'Glasses': [('glasses', ['glasses'])],
    **{node: [('styledHair', [key])] for node, key in STYLE_MESHES.items()},
}
dropped = ({'tie', 'clipFace', 'clipWindow'} if PLAIN_STYLE else set()) | ({'bra'} if SHELL else set())
if dropped:
    GROUPS = {k: [n for n in members if n not in dropped] for k, members in GROUPS.items()}
    MESHES = {k: v for k, v in MESHES.items() if not dropped & {n for _, members in v for n in members}}
    parts = [p for p in parts if p['name'] not in dropped]
assert not set(MESHES) & set(names), 'メッシュと骨の名前が重なっている'
MORPHS = {'Face': [*EXPRESSIONS, *EXPRESSION_PARTS, *(f'eyes_{k}' for k in EYES)], 'Lens': [f'eyes_{k}' for k in EYES], 'Jacket': ['length'], 'Shirt': ['length']}
# 頭に沿う面は、先頭を自身のモーフとし、その後に頭の面を動かすモーフを続ける
MORPHS.update({
    label: [effect, *(k for k in MORPHS['Face'] if abs(next(p for p in parts if p['name'] == effect)['morphs'].get(k, np.zeros(1))).max() > 1e-5)]
    for effect, label in FACE_EFFECTS.items()
})
SMALL = {'skin': 512, 'torso': 512, 'arms': 512, 'shirt': 512, 'tie': 512, 'boots': 512, 'ears': 64, 'head': 512}
SMALL.update({p: 512 for members in WARDROBE.values() for p in members})
# 塗り替えたテクスチャの書き出しと、編集した画像への差し替え
for key, image in images.items():
    if args.export:
        folder = HERE / 'export' / TARGET
        folder.mkdir(parents=True, exist_ok=True)
        Image.fromarray(np.clip(image, 0, 255).astype('uint8'), 'RGBA').save(folder / f'{key}.png')
    edited = HERE / 'override' / TARGET / f'{key}.png'
    if edited.exists():
        images[key] = np.asarray(Image.open(edited).convert('RGBA').resize(image.shape[1::-1], Image.LANCZOS)).astype(float)
GUTTER = 8  # 縮小表示で隣の絵がにじまないように、ふちの色を広げる幅


def atlas(members):
    tiles = []
    for p in members:
        im = Image.fromarray(np.clip(images[p['name']], 0, 255).astype('uint8'), 'RGBA')
        if p['name'] in SMALL:
            im = im.resize((SMALL[p['name']],) * 2, Image.LANCZOS)
        full = np.array(im.size)
        low = np.maximum(np.floor(p['uv'].min(0) * full).astype(int) - 1, 0)
        high = np.minimum(np.ceil(p['uv'].max(0) * full).astype(int) + 1, full)
        cut = np.asarray(im)[low[1] : high[1], low[0] : high[0]]
        # 塗り分けの番号も、絵と同じ範囲を切り出して並べる
        zone = zones.get(p['name'], np.zeros((*images[p['name']].shape[:2], 3), np.uint8))
        zone = np.asarray(Image.fromarray(zone, 'RGB').resize(tuple(full), Image.NEAREST))[low[1] : high[1], low[0] : high[0]]
        pad = lambda a: np.pad(a, ((GUTTER, GUTTER), (GUTTER, GUTTER), (0, 0)), 'edge')
        tiles.append((p, full, low, pad(cut), pad(zone)))
    limit = 2048 if len(members) > 3 else 1024 + GUTTER * 2
    x = y = row = 0
    places = []
    for *_, tile, _ in tiles:
        h, w = tile.shape[:2]
        if x and x + w > limit:
            x, y, row = 0, y + row, 0
        places.append((x, y))
        x, row = x + w, max(row, h)
    size = np.array([max(x + t[3].shape[1] for (x, _), t in zip(places, tiles)), y + row])
    sheet = np.zeros((size[1], size[0], 4), 'uint8')
    sheet[..., 3] = 255
    mask = np.zeros((size[1], size[0], 3), 'uint8')
    for (x, y), (p, full, low, tile, zone) in zip(places, tiles):
        sheet[y : y + tile.shape[0], x : x + tile.shape[1]] = tile
        mask[y : y + tile.shape[0], x : x + tile.shape[1]] = zone
        p['uv'] = (p['uv'] * full - low + GUTTER + [x, y]) / size
    return Image.fromarray(sheet, 'RGBA'), mask


# 面の番号を振り直し、すべての値が同じ頂点を1つにまとめる
def join(name, members, targets):
    offsets = np.cumsum([0] + [len(p['position']) for p in members])
    out = {k: np.concatenate([p[k] for p in members]) for k in ('position', 'normal', 'uv')}
    joint, weight = (np.concatenate([p[k] for p in members]) for k in ('joints', 'weights'))
    weight = weight / np.maximum(weight.sum(1, keepdims=True), 1e-9)
    # 重みは8ビットに丸め、合計が必ず255になるように最も大きい重みで調整する
    level = np.rint(weight * 255).astype(int)
    level[np.arange(len(level)), level.argmax(1)] += 255 - level.sum(1)
    out['weights'] = level.astype(np.uint8)
    out['joints'] = np.where(level > 0, joint, 0).astype(np.uint8)
    out['uv'] = np.rint(np.clip(out['uv'], 0, 1) * 65535).astype(np.uint16)
    morphs = {
        e: np.concatenate([p['morphs'].get(e, np.zeros_like(p['position'])) for p in members]) for e in targets
    }
    table = np.concatenate([np.rint(out['position'] * 1e5), np.rint(out['normal'] * 100), out['uv'], out['joints'], out['weights'], *(np.rint(m * 1e5) for m in morphs.values())], 1)
    _, first, again = np.unique(table, axis=0, return_index=True, return_inverse=True)
    triangles = again.ravel()[np.concatenate([p['indices'].astype(np.int64) + o for p, o in zip(members, offsets)])].reshape(-1, 3)
    a, b, c = triangles.T
    triangles = triangles[(a != b) & (b != c) & (c != a)]
    # 使う順に並べる
    used, at = np.unique(triangles, return_index=True)
    order = used[np.argsort(at)]
    number = np.zeros(len(first), np.int64)
    number[order] = np.arange(len(order))
    rows = first[order]
    return {
        'name': name,
        'indices': number[triangles].ravel(),
        'morphs': {e: m[rows] for e, m in morphs.items()},
        **{k: v[rows] for k, v in out.items()},
    }


by_name = {p['name']: p for p in parts}
sheets, masks = {}, {}
# 白目の範囲を、頭の絵と同じ並びにする
image, images['head'] = images['head'], np.dstack([np.repeat(sclera * 255, 3, 2), np.full(sclera.shape[:2], 255)])
sclera = np.asarray(atlas([dict(by_name['head'])])[0])[..., :1] / 255
images['head'] = image
for name, members in GROUPS.items():
    sheets[name], masks[name] = atlas([by_name[n] for n in members])

# 髪を、前髪とそれ以外に分ける（前髪だけを付け替えるため。絵は共有する）
hair = by_name['hair']
piece = pieces(hair)
swing = np.isin(hair['joints'], [i for i, n in enumerate(names) if n.startswith('Hair Fringe')]) & (hair['weights'] > 0.3)
front = np.isin(piece, np.unique(piece[swing.any(1)]))[hair['indices'].reshape(-1, 3)[:, 0]]
for name, pick in (('hairBase', ~front), ('bangs', front)):
    by_name[name] = {**hair, 'name': name, 'indices': hair['indices'].reshape(-1, 3)[pick].ravel()}


# ぱっつん前髪。標準の前髪の房をそのまま使い、毛先を少し太らせてから切りそろえて、切り口を閉じる。房の境目の切り込みは残す
def blunt_bangs(cut=1.092, start=1.17):
    used, faces = np.unique(by_name['bangs']['indices'], return_inverse=True)
    part = {k: hair[k][used] for k in ('position', 'normal', 'uv', 'joints', 'weights')}
    part.update(indices=faces.ravel().astype(np.uint32), morphs={})
    p, piece = part['position'].astype(float), pieces(part) * 2
    # 左右の房はつむじでつながっているため、分けて扱う
    pair = np.isin(piece, [k for k in np.unique(piece) if p[piece == k, 0].min() < -0.06 and p[piece == k, 0].max() > 0.06])
    piece += pair & (p[:, 0] > 0)
    for k in np.unique(piece):
        pick = piece == k
        q = p[pick]
        # 切る高さより十分下まで房を伸ばし、先細りになる手前で切れるようにする
        q[:, 1] = np.where(q[:, 1] < start, start + (q[:, 1] - start) * max(1, (start - cut + 0.034) / max(start - q[:, 1].min(), 1e-3)), q[:, 1])
        levels = np.linspace(cut - 0.01, start, 8)
        rows = [q[abs(q[:, 1] - y) < 0.016] for y in levels]
        known = [i for i, r in enumerate(rows) if len(r) > 2]
        if len(known) > 1:
            middle = np.interp(q[:, 1], levels[known], [(rows[i][:, 0].min() + rows[i][:, 0].max()) / 2 for i in known])
            wide = np.array([np.ptp(rows[i][:, 0]) for i in known])
            grow = np.interp(q[:, 1], levels[known], 1 + 0.45 * (np.clip(wide[-1] / np.maximum(wide, 1e-4), 1, 1.7) - 1))
            if not pair[pick].any():
                # 中央の2つの房は外側だけを太らせ、合わせ目に毛先の切り込みを残す
                other = p[~pair & (piece != k)]
                seam = np.sign(other[:, 0].mean() - q[:, 0].mean())
                grow = np.where((q[:, 0] - middle) * seam > 0, 1, grow)
            q[:, 0] = middle + (q[:, 0] - middle) * grow
        if pair[pick].any():
            # 中央の房との間から額が見えすぎないように、内側へ寄せる
            q[:, 0] -= np.sign(q[:, 0].mean()) * 0.008 * (1 - ease(q[:, 1], cut, start + 0.06))
        p[pick] = q
    part['position'] = p.astype('<f4')
    line = lambda q: q[:, 1] - (cut - 0.012 * ease(abs(q[:, 0]), 0.05, 0.13))
    part = divide(part, line(part['position'].astype(float)))[0]
    used, faces = np.unique(part['indices'], return_inverse=True)
    part = {**part, **{k: part[k][used] for k in ('position', 'normal', 'uv', 'joints', 'weights')}, 'indices': faces.ravel().astype(np.uint32)}
    # 切り口の縁を集め、房ごとに中央へ向けてふさぐ
    tri, q = part['indices'].reshape(-1, 3), part['position'].astype(float)
    edge = np.concatenate([tri[:, [0, 1]], tri[:, [1, 2]], tri[:, [2, 0]]])
    edge = edge[(abs(line(q)) < 2e-4)[edge].all(1)]
    # 縁だけのつながりで輪に分ける
    loop, out = pieces({'position': part['position'], 'indices': edge[:, [0, 1, 1]]}), [part]
    for k in np.unique(loop[edge[:, 0]]):
        rim = edge[loop[edge[:, 0]] == k]
        ends = rim.ravel()
        middle = (q[ends].min(0) + q[ends].max(0)) / 2
        inner = middle + (q[ends] - middle) * [0.88, 1, 0.7] - [0, 0.0025, 0]
        rows = np.concatenate([ends, ends, ends, ends[:1]])
        n = len(ends)
        a, b = np.arange(0, n, 2), np.arange(1, n, 2)
        cap = {key: part[key][rows] for key in ('uv', 'joints', 'weights')}
        cap['position'] = np.concatenate([q[ends], inner, inner, [middle - [0, 0.0025, 0]]]).astype('<f4')
        side = part['normal'][ends] + [0, -0.8, 0]
        cap['normal'] = np.concatenate([part['normal'][ends], side / np.linalg.norm(side, axis=1, keepdims=True), np.tile([0, -1, 0], (n + 1, 1))]).astype('<f4')
        cap['indices'] = np.concatenate([np.stack([b, a, a + n], 1), np.stack([b, a + n, b + n], 1), np.stack([b + 2 * n, a + 2 * n, np.full(len(a), 3 * n)], 1)]).ravel().astype(np.uint32)
        out.append(cap)
    return {**combine(out), 'name': 'blunt'}


by_name['blunt'] = blunt_bangs()


# どの髪型でも頭の形をそろえるため、前髪を切りそろえた後にふくらませる
for name in ('hairBase', 'bangs', 'blunt', *STYLE_MESHES.values()):
    by_name[name] = {**by_name[name], 'position': fluff(by_name[name]['position']).astype('<f4')}
# 髪飾りは形を変えず、髪と同じだけ動かす
for name in {'clipFace', 'clipWindow'} & set(by_name):
    p = by_name[name]['position']
    middle = (p.min(0) + p.max(0)) / 2
    by_name[name] = {**by_name[name], 'position': (p + fluff(middle[None])[0] - middle).astype('<f4')}


# 部分の標準の色は、その部分の画素の代表値とする
def standard(zone):
    if zone == 'hairTip':
        return 122, 196, 248
    if zone == 'earInner':
        return 250, 190, 196
    k = ZONES.index(zone) + 1
    pixels = np.concatenate([np.asarray(sheets[n])[..., :3][(m[..., 0] == k) & (m[..., 2] == 0)] for n, m in masks.items() if n not in ('lens', 'styledHair')])
    # 濃い線や影が多い部分は、目に付く明るい側の色を選ぶ
    level = 70 if zone in ('eyes', 'shoeAccent', 'clipWindow') else 50
    light = lum(pixels)
    return np.median(pixels[abs(light - np.percentile(light, level)) < 6], 0)


# 使っている部分だけを、カスタマイズの対象にする
USED = [z for k, z in enumerate(ZONES) if any((m[..., :2] == k + 1).any() for m in masks.values())]
STANDARD = {z: np.array(standard(z), float) for z in USED}


# 標準の色を塗り替える。計算は、metaroom の recolorPixels（avatar/avatar-customize.js）と同じ
def recolor(sheet, mask, colors):
    rgba = np.asarray(sheet).copy()
    pixels = rgba[..., :3].astype(float)
    table = np.zeros((2, len(ZONES) + 1, 3))
    for k, z in enumerate(ZONES):
        if z in STANDARD:
            table[0, k + 1], table[1, k + 1] = STANDARD[z], colors.get(z, STANDARD[z])
    ratio = np.where(mask[..., 1] > 0, mask[..., 2] / 255, 0)[..., None]
    old, new = (t[mask[..., 0]] * (1 - ratio) + t[mask[..., 1]] * ratio for t in table)
    distance = abs(old - new).max(-1, keepdims=True)
    shade = (lum(pixels) / np.maximum(lum(old), 1))[..., None]
    light = np.clip((shade - 1) * 0.5, 0, 1)
    before, after = (np.where(shade <= 1, c * shade, c + (255 - c) * light) for c in (old, new))
    painted = after + (pixels - before) * np.maximum(1 - distance / 96, 0)
    pick = (mask[..., 0] > 0) & (distance[..., 0] > 0)
    rgba[..., :3][pick] = np.clip(np.rint(painted[pick]), 0, 255)
    return Image.fromarray(rgba, 'RGBA')


if 'colors' in VARIANT:
    colors = {z: np.array([int(c[i : i + 2], 16) for i in (1, 3, 5)], float) for z, c in VARIANT['colors'].items()}
    sheets = {n: recolor(sheet, masks[n], colors) for n, sheet in sheets.items()}
    STANDARD |= colors


# 頭の影の絵。肌は材質の影の色を掛けた色とし、白目だけは肌の色を混ぜない
SKIN_SHADE = [0.9, 0.65, 0.64]


def head_shade():
    linear = lambda c: np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)
    encode = lambda c: np.where(c <= 0.0031308, c * 12.92, 1.055 * c ** (1 / 2.4) - 0.055)
    lit = np.asarray(sheets['head'])[..., :3].astype(float)
    skin = encode(linear(lit / 255) * linear(np.array(SKIN_SHADE))) * 255
    return Image.fromarray(np.rint(skin * (1 - sclera) + lit * SCLERA_SHADE / SCLERA * sclera).astype('uint8'), 'RGB')



# 表情は、動く頂点だけを記録する
def sparse(delta):
    moved = np.flatnonzero(np.abs(delta).max(1) > 1e-5)
    a = {'componentType': 5126, 'count': len(delta), 'type': 'VEC3', 'min': [0, 0, 0], 'max': [0, 0, 0]}
    if len(moved):
        value = floats(delta[moved])
        a['min'], a['max'] = np.minimum(value.min(0), 0).tolist(), np.maximum(value.max(0), 0).tolist()
        a['sparse'] = {
            'count': len(moved),
            'indices': {'bufferView': view(moved.astype(np.uint16).tobytes()), 'componentType': 5123},
            'values': {'bufferView': view(value.tobytes())},
        }
    accessors.append(a)
    return len(accessors) - 1


CUTOUT, BLEND = {'face'}, {'lens', *FACE_EFFECTS}
DOUBLE, PLAIN = {'face', 'hair', 'styledHair', 'skin', 'clothes', 'wardrobe'}, {'face', 'head', 'lens', 'glasses', *FACE_EFFECTS}
image_list, materials, properties = [], [], []
for n in GROUPS:
    buffer = io.BytesIO()
    if n in CUTOUT | BLEND:
        sheets[n].save(buffer, 'PNG', optimize=True)
        mime = 'image/png'
    else:
        sheets[n].convert('RGB').save(buffer, 'JPEG', quality=90)
        mime = 'image/jpeg'
    image_list.append({'name': n, 'mimeType': mime, 'bufferView': view(buffer.getvalue())})
    k = len(materials)
    texture = {'index': k}
    materials.append(
        {
            'name': n,
            'pbrMetallicRoughness': {'baseColorTexture': texture, **({'baseColorFactor': [1, 1, 1, 0]} if n in FADES else {}), 'metallicFactor': 0, 'roughnessFactor': 1},
            'alphaMode': 'MASK' if n in CUTOUT else 'BLEND' if n in BLEND else 'OPAQUE',
            'doubleSided': n in DOUBLE,
            'extensions': {'KHR_materials_unlit': {}},
        }
    )
    outline = n not in PLAIN
    warm = n in ('head', 'skin')
    properties.append(
        {
            'name': n,
            'shader': 'VRM/MToon',
            'renderQueue': 2450 if n in CUTOUT else 3000 if n in BLEND else 2000,
            'floatProperties': {
                '_Cutoff': 0.5,
                '_BumpScale': 1,
                '_ReceiveShadowRate': 1,
                '_ShadingGradeRate': 1,
                '_ShadeShift': -0.1,
                '_ShadeToony': 0.85,
                '_LightColorAttenuation': 0,
                '_IndirectLightIntensity': 0.1,
                '_RimLightingMix': 0,
                '_RimFresnelPower': 1,
                '_RimLift': 0,
                '_OutlineWidth': 0.09 if outline else 0,
                '_OutlineScaledMaxDistance': 1,
                '_OutlineLightingMix': 1,
                '_BlendMode': 1 if n in CUTOUT else 2 if n in BLEND else 0,
                '_CullMode': 0 if n in DOUBLE else 2,
                '_OutlineWidthMode': 1 if outline else 0,
                '_OutlineColorMode': 0,
                '_OutlineCullMode': 1,
                '_SrcBlend': 5 if n in BLEND else 1,
                '_DstBlend': 10 if n in BLEND else 0,
                '_ZWrite': 0 if n in BLEND else 1,
                '_AlphaToMask': 1 if n in CUTOUT else 0,
            },
            'vectorProperties': {
                '_Color': [1, 1, 1, 0 if n in FADES else 1],
                # 部屋は全体を照らす光が強く、影の色は3割ほどしか効かないため、濃いめにする（髪は、房の境目の影が目立つため薄くする）
                '_ShadeColor': [1, 1, 1, 1] if n in PLAIN else [*SKIN_SHADE, 1] if warm else [0.72, 0.77, 0.92, 1] if n in ('hair', 'styledHair') else [0.54, 0.6, 0.8, 1],
                '_OutlineColor': [0.62, 0.42, 0.44, 1] if warm else [0.26, 0.3, 0.5, 1],
            },
            'textureProperties': {'_MainTex': k, '_ShadeTexture': len(GROUPS) + 1 if n == 'head' else k, **({'_SphereAdd': len(GROUPS)} if n == 'lens' else {})},
            'keywordMap': {
                **({'_ALPHATEST_ON': True} if n in CUTOUT else {'_ALPHABLEND_ON': True} if n in BLEND else {}),
                **({'MTOON_OUTLINE_WIDTH_WORLD': True, 'MTOON_OUTLINE_COLOR_FIXED': True} if outline else {}),
            },
            'tagMap': {'RenderType': 'TransparentCutout' if n in CUTOUT else 'Transparent' if n in BLEND else 'Opaque'},
        }
    )
buffer = io.BytesIO()
SPHERE.save(buffer, 'PNG', optimize=True)
image_list.append({'name': 'sphere', 'mimeType': 'image/png', 'bufferView': view(buffer.getvalue())})
buffer = io.BytesIO()
head_shade().save(buffer, 'JPEG', quality=90)
image_list.append({'name': 'headShade', 'mimeType': 'image/jpeg', 'bufferView': view(buffer.getvalue())})

# 色の部分ごとに、その色を使うメッシュ。metaroom は、着けている物の色だけを画面に出す
zone_nodes = {z: [] for z in USED}
CORNERS = np.array([(a, b, 6 - a - b) for a in range(1, 5) for b in range(1, 6 - a)]) / 6


def collect_zones(label, material, p):
    mask = masks[material]
    at = np.einsum('kc,tcd->ktd', CORNERS, p['uv'][p['indices'].reshape(-1, 3)] / 65535).reshape(-1, 2)
    column, row = (np.minimum((at[:, i] * mask.shape[1 - i]).astype(int), mask.shape[1 - i] - 1) for i in (0, 1))
    share = np.bincount(mask[row, column, 0], minlength=len(ZONES) + 1) / len(at)
    over = np.unique(mask[row, column, 1])
    for k, zone in enumerate(ZONES):
        # 下着の飾りは上着の差し色と同じ色だが、上着を着けていないときに画面へ出さない
        if zone == 'accent' and label in ('Bra', 'Briefs'):
            continue
        if zone in zone_nodes and (share[k + 1] > 0.002 or k + 1 in over) and label not in zone_nodes[zone]:
            zone_nodes[zone].append(label)


built = {}
for label, primitives in MESHES.items():
    for material, members in primitives:
        built[label, material] = join(material, [by_name[n] for n in members], MORPHS.get(label, []))
        collect_zones(label, material, built[label, material])
garments = {label: p for (label, _), p in built.items()}
close_crotch(garments)
fit_shorts(garments['Shorts'], index)
fit_hakama(garments['Hakama Pants'], index, names)

meshes = []
for label, primitives in MESHES.items():
    targets = MORPHS.get(label, [])
    mesh = {'name': label, 'primitives': []}
    for material, _ in primitives:
        p = built[label, material]
        primitive = {
            'attributes': {
                'POSITION': accessor(floats(p['position']), 'VEC3', 34962, True),
                'NORMAL': accessor(floats(p['normal']), 'VEC3', 34962),
                # UniGLTF can read integer UVs without applying their normalization.
                'TEXCOORD_0': accessor(floats(p['uv'] / 65535), 'VEC2', 34962),
                'JOINTS_0': accessor(p['joints'], 'VEC4', 34962),
                'WEIGHTS_0': accessor(p['weights'], 'VEC4', 34962, normalized=True),
            },
            'indices': accessor(p['indices'].astype(np.uint16), 'SCALAR', 34963),
            'material': list(GROUPS).index(material),
        }
        if targets:
            primitive['targets'] = [{'POSITION': sparse(p['morphs'][e])} for e in targets]
        mesh['primitives'].append(primitive)
    if targets:
        mesh['extras'] = {'targetNames': targets}
        mesh['weights'] = [int(t == f'eyes_{EYE}') for t in targets]
    meshes.append(mesh)

# ---- カスタマイズ ----
# 色の部分と、着せ替えの選択肢。metaroom が読み取って画面に出す
# マスクの番号は書き出す一覧の順に付け直す。使わない部分があるアバターでは、ZONES の順とずれるため
number = np.zeros(len(ZONES) + 1, np.uint8)
for i, z in enumerate(USED):
    number[ZONES.index(z) + 1] = i + 1


def mask_view(mask):
    buffer = io.BytesIO()
    mask = np.dstack([number[mask[..., 0]], number[mask[..., 1]], mask[..., 2]])
    Image.fromarray(mask, 'RGB').save(buffer, 'PNG', optimize=True)
    return view(buffer.getvalue())


own = lambda shell: int(shell != SHELL)  # 標準と違う形を選んだときに、モーフを加える
customize = {
    'zones': [{'id': z, 'color': '#%02x%02x%02x' % tuple(int(v) for v in STANDARD[z]), 'nodes': zone_nodes[z]} for z in USED],
    'masks': {
        n: {'view': mask_view(m), 'zones': [z for k, z in enumerate(ZONES) if (m[..., :2] == k + 1).any()]}
        for n, m in masks.items()
        if m.any()
    },
    'choices': [
        {
            'id': 'top', 'value': 'standardTop',
            'options': [
                {'id': 'standardTop', 'nodes': ['Jacket'], 'covers': ['Arms']},
                {'id': 'kimono', 'nodes': ['Kimono'], 'covers': ['Shirt', 'Necktie', 'Bra', 'Torso']},
                {'id': 'maidBlouse', 'nodes': ['Maid Blouse'], 'covers': ['Shirt', 'Necktie', 'Bra', 'Torso', 'Arms']},
            ],
        },
        {
            'id': 'bottom',
            'value': 'shorts' if SHELL else 'skirt',
            'options': [
                {'id': 'skirt', 'nodes': ['Skirt'], 'morphs': {'length': own(False)}},
                {'id': 'shorts', 'nodes': ['Shorts'], 'covers': ['Briefs', 'Pelvis'], 'morphs': {'length': own(True)}},
                {'id': 'hakamaSkirt', 'nodes': ['Hakama Skirt'], 'morphs': {'length': own(False)}},
                {'id': 'hakamaPants', 'nodes': ['Hakama Pants'], 'morphs': {'length': own(False)}},
                {'id': 'maidSkirt', 'nodes': ['Maid Skirt'], 'morphs': {'length': own(False)}},
            ],
        },
        {
            'id': 'eyes',
            'value': EYE,
            'options': [{'id': k, 'morphs': {f'eyes_{m}': int(m == k) for m in EYES}} for k in ('round', *EYES)],
        },
        {
            'id': 'hair',
            'value': 'standardHair',
            'options': [
                {'id': 'standardHair', 'nodes': ['Hair Bangs']},
                {'id': 'parallelHair', 'nodes': ['Hair Blunt']},
                *[{'id': style + 'Hair', 'label': title, 'nodes': [node]} for style, node, title in FRONTS],
            ],
        },
        {
            'id': 'backHair', 'label': '後ろ髪', 'value': 'standardBack',
            'options': [
                {'id': 'standardBack', 'label': '標準', 'nodes': ['Hair']},
                *[{'id': style + 'Back', 'label': title, 'nodes': [node]} for style, node, title in BACKS],
            ],
        },
        *[{
            'id': 'hairTie' + side, 'label': label, 'value': 'none',
            'options': [
                {'id': 'none', 'label': 'なし', 'nodes': []},
                {'id': 'halfTwin', 'label': 'ハーフツイン', 'nodes': [node]},
            ],
        } for side, node, label in TAILS],
        {
            'id': 'glasses', 'label': 'メガネ', 'value': 'none',
            'options': [
                {'id': 'none', 'label': 'なし', 'nodes': []},
                {'id': 'roundGlasses', 'label': '丸メガネ', 'nodes': ['Glasses']},
            ],
        },
    ],
    # covers は、上に着けた物で完全に隠れて見えない部分だけに使う。裾や袖口から見える体と下着は隠さない
    'toggles': [
        {'id': i, 'nodes': nodes, **({'covers': covers} if covers else {})}
        for i, nodes, covers in (
            ('clipFace', ['Clip Face'], None),
            ('clipWindow', ['Clip Window'], None),
            ('ears', ['Ears'], None),
            ('hair', ['Hair', 'Hair Bangs', 'Hair Blunt', *STYLE_MESHES], None),
            ('face', ['Face', 'Lens', *FACE_EFFECTS.values()], None),
            ('lens', ['Lens'], None),
            ('tie', ['Necktie'], None),
            ('jacket', ['Jacket', 'Kimono', 'Maid Blouse'], None),
            ('shirt', ['Shirt'], None if SHELL else ['Bra']),
            ('bottom', ['Skirt', 'Shorts', 'Hakama Skirt', 'Hakama Pants', 'Maid Skirt'], None),
            ('skin', ['Skin', 'Torso', 'Pelvis', 'Arms', 'Briefs', *([] if SHELL else ['Bra'])], None),
            ('legs', ['Legs', 'Feet'], None),
            ('socks', ['Socks', 'Sock Feet'], None),
            ('shoes', ['Shoes'], ['Feet', 'Sock Feet']),
        )
        if all(n in MESHES for n in nodes)
    ],
}

joints = []
for i, n in enumerate(names):
    joints.append({'name': n, 'translation': (position[i] - (position[up[i]] if up[i] >= 0 else 0)).tolist()})
    children = [k for k, u in enumerate(up) if u == i]
    if children:
        joints[i]['children'] = children
inverse = np.tile(np.eye(4, dtype=np.float32), (len(names), 1, 1))
inverse[:, 3, :3] = -position
scene = [i for i, u in enumerate(up) if u < 0]
out_nodes = joints + [{'name': m['name'], 'mesh': i, 'skin': 0} for i, m in enumerate(meshes)]

# ---- VRM ----
human = {'hips': 'Hips', 'spine': 'Spine', 'chest': 'Chest', 'neck': 'Neck', 'head': 'Head'}
for side in ('Left', 'Right'):
    for bone in ('Eye', 'Shoulder', 'UpperArm', 'LowerArm', 'Hand', 'UpperLeg', 'LowerLeg', 'Foot', 'Toes'):
        human[side.lower() + bone] = side + bone
    for finger in ('Thumb', 'Index', 'Middle', 'Ring', 'Little'):
        for link in ('Proximal', 'Intermediate', 'Distal'):
            human[side.lower() + finger + link] = f'{finger} {link}.{side[0]}'


def collider(bone, *spheres):
    return {
        'node': index[bone],
        'colliders': [{'offset': dict(zip('xyz', o)), 'radius': r} for *o, r in spheres],
    }


# 後ろ髪が当たる、上着とスカートの表面
spheres = body_spheres(garments['Jacket'], garments['Skirt'], position, index, names)
colliders = [
    collider('Head', (0, 0.12, 0.02, 0.11)),
    collider('Chest', *spheres['Chest']),
    collider('LeftUpperLeg', *((x, -y, 0, 0.075) for x in (0, 0.05) for y in (0.02, 0.07, 0.12, 0.17, 0.22))),
    collider('RightUpperLeg', *((-x, -y, 0, 0.075) for x in (0, 0.05) for y in (0.02, 0.07, 0.12, 0.17, 0.22))),
    collider('Hips', *spheres['Hips']),
    collider('LeftUpperArm', *spheres['LeftUpperArm']),
    collider('RightUpperArm', *spheres['RightUpperArm']),
    # 顔。前髪が顔に埋まらないようにする（z は手前が正）
    collider('Head', (0, 0.08, 0.071, 0.105), (0, 0.14, 0.071, 0.105), (0.07, 0.12, 0.076, 0.085), (-0.07, 0.12, 0.076, 0.085)),
]
# シャツの表面。歩いたときに、ネクタイが服の中へ入らないようにする
levels = np.linspace(tie_low, 0.93, 7)
fronts = surface('shirt', np.stack([np.zeros(7), levels], 1))
chest = position[index['Chest']]
colliders.append(collider('Chest', *((0, y - chest[1], chest[2] - (z + 0.1), 0.1) for y, z in zip(levels, fronts) if z == z)))
colliders += [collider(bone, *spheres[bone]) for bone in ('Spine', 'LeftLowerArm', 'RightLowerArm')]
LONG = r'Hair (Back|Back Inner|Back\.[LR]|Back Inner\.[LR]|Side\.[LR]|Outer\.[LR]) 1'


def springs(pattern, stiffness, drag, gravity, radius, groups):
    return {
        'comment': pattern,
        'stiffiness': stiffness,
        'gravityPower': gravity,
        'gravityDir': {'x': 0, 'y': -1, 'z': 0},
        'dragForce': drag,
        'center': -1,
        'hitRadius': radius,
        'bones': [index[n] for n in names if re.fullmatch(pattern, n)],
        'colliderGroups': groups,
    }


vrm = {
    'exporterVersion': 'clubroom',
    'specVersion': '0.0',
    'meta': {
        'title': VARIANT['title'],
        'version': '2.0',
        'author': 'clubroom',
        'reference': 'サリオン（かにランゲージ）、シャペル（lowteq）',
        'allowedUserName': 'Everyone',
        'violentUssageName': 'Allow',
        'sexualUssageName': 'Disallow',
        'commercialUssageName': 'Allow',
        'licenseName': 'CC0',
    },
    'humanoid': {'humanBones': [{'bone': b, 'node': index[n], 'useDefaultValues': True} for b, n in human.items()]},
    'firstPerson': {
        'firstPersonBone': index['Head'],
        'firstPersonBoneOffset': {'x': 0, 'y': 0.08, 'z': -0.1},
        'meshAnnotations': [
            {'mesh': i, 'firstPersonFlag': 'ThirdPersonOnly' if m['name'].startswith(('Face', 'Hair', 'Clip', 'Lens', 'Glasses')) else 'Both'} for i, m in enumerate(meshes)
        ],
        'lookAtTypeName': 'Bone',
        **{
            'lookAt' + d: {'curve': [0, 0, 0, 1, 1, 1, 1, 0], 'xRange': 90, 'yRange': 14}
            for d in ('HorizontalInner', 'HorizontalOuter', 'VerticalDown', 'VerticalUp')
        },
    },
    'blendShapeMaster': {
        'blendShapeGroups': [
            {'name': e, 'presetName': e if e in EXPRESSIONS else 'unknown', 'binds': [{'mesh': list(MESHES).index(label), 'index': MORPHS[label].index(e), 'weight': 100} for label in ('Face', *FACE_EFFECTS.values()) if e in MORPHS[label]], 'materialValues': [], 'isBinary': False}
            for e in [*EXPRESSIONS, *EXPRESSION_PARTS]
        ] + [
            {'name': effect, 'presetName': 'unknown', 'binds': [{'mesh': list(MESHES).index(label), 'index': 0, 'weight': 100}],
             'materialValues': [{'materialName': effect, 'propertyName': '_Color', 'targetValue': [1, 1, 1, 1]}] if effect in FADES else [],
             'isBinary': False}
            for effect, label in FACE_EFFECTS.items()
        ]
    },
    'secondaryAnimation': {
        'boneGroups': [
            # 長い髪は、空気抵抗を小さくして重さで下ろし、軽く流れてゆっくり戻るようにする。前髪と短い房は、顔に埋まらない範囲で揺らす
            springs(LONG, 1.2, 0.2, 0.35, 0.03, [0, 1, 4, 5, 6, 9, 10, 11]),
            springs(r'Hair Fringe.* 1', 0.9, 0.2, 0.05, 0.012, [7]),
            springs(rf'(?!{LONG}|Hair Fringe)Hair .* 1', 1.4, 0.22, 0.05, 0.015, [0, 5, 6, 10, 11]),
            springs(r'Skirt \d\d', 2.6, 0.3, 0.1, 0.03, [2, 3]),
            springs(r'Tie Tip', 3, 0.35, 0.1, 0.004, [8]),
        ],
        'colliderGroups': colliders,
    },
    'materialProperties': properties,
}
document = {
    'asset': {'version': '2.0', 'generator': 'clubroom'},
    'scene': 0,
    'scenes': [{'nodes': scene + list(range(len(joints), len(out_nodes)))}],
    'nodes': out_nodes,
    'meshes': meshes,
    'skins': [{'joints': list(range(len(names))), 'skeleton': scene[0], 'inverseBindMatrices': accessor(floats(inverse.reshape(-1, 16)), 'MAT4')}],
    'materials': materials,
    'textures': [{'source': i, 'sampler': 0} for i in range(len(image_list))],
    'samplers': [{'magFilter': 9729, 'minFilter': 9987, 'wrapS': 10497, 'wrapT': 10497}],
    'images': image_list,
    'accessors': accessors,
    'bufferViews': views,
    'extensionsUsed': ['KHR_materials_unlit', 'VRM'],
    'extensions': {'VRM': vrm},
    'extras': {'customize': customize},
}
data = b''.join(chunks)
document['buffers'] = [{'byteLength': len(data)}]
text = json.dumps(document, ensure_ascii=False, separators=(',', ':')).encode()
text += b' ' * (-len(text) % 4)
with open(output, 'wb') as f:
    f.write(struct.pack('<4sII', b'glTF', 2, 28 + len(text) + len(data)))
    f.write(struct.pack('<I4s', len(text), b'JSON') + text + struct.pack('<I4s', len(data), b'BIN\0') + data)
print(len(names), 'bones', sum(len(p['indices']) for p in parts) // 3, 'triangles', 28 + len(text) + len(data), 'bytes')
