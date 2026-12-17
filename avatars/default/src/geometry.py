# 標準アバターの形を作る（Blender 4.3 のバックグラウンドで実行する）。続けて package.py で VRM にする
#   blender -b --factory-startup -P geometry.py
# 素材はどちらも CC0。サリオン（かにランゲージ）の体・髪・服と、シャペル（lowteq）の獣耳を使用する
from pathlib import Path

import bpy
import numpy as np
from mathutils import Matrix

HERE = Path(__file__).resolve().parent
thalion, shapell, output = (str(HERE / name) for name in ('Thalion.fbx', 'shapell_parts.fbx', 'geometry.glb'))
bpy.ops.wm.read_factory_settings(use_empty=True)
data = bpy.data


def load(path):
    before = set(data.objects)
    bpy.ops.import_scene.fbx(filepath=path, ignore_leaf_bones=True)
    return [o for o in data.objects if o not in before]


def coords(source):
    a = np.empty(len(source) * 3)
    source.foreach_get('co', a)
    return a.reshape(-1, 3)


def delete_vertices(obj, remove):
    import bmesh

    b = bmesh.new()
    b.from_mesh(obj.data)
    b.verts.ensure_lookup_table()
    bmesh.ops.delete(b, geom=[b.verts[i] for i in np.flatnonzero(remove)], context='VERTS')
    b.to_mesh(obj.data)
    b.free()


# つながった部分ごとの番号
def components(mesh):
    parent = list(range(len(mesh.vertices)))

    def find(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    for e in mesh.edges:
        a, b = map(find, e.vertices)
        parent[a] = b
    return np.array([find(i) for i in range(len(parent))])


load(thalion)
armature = data.objects['Armature']
for name in ('afk', 'Halo Ring', 'hat', 'Accessories', 'Underwear Top', 'Underwear Bottom'):
    data.objects.remove(data.objects[name])
meshes = [o for o in data.objects if o.type == 'MESH']

# ---- 表情。必要な組み合わせだけを残す ----
face = data.objects['Body']
keys = face.data.shape_keys.key_blocks
base = coords(keys['Basis'].data)
delta = {k.name: coords(k.data) - base for k in keys}
EXPRESSIONS = {
    'a': {'mouth_a': 1},
    'i': {'mouth_i': 1},
    'u': {'mouth_u': 1},
    'e': {'mouth_e': 1},
    'o': {'mouth_o': 1},
    'blink': {'eye_close': 1},
    'blink_l': {'eye_close_L': 1},
    'blink_r': {'eye_close_R': 1},
    'joy': {'eye_smile': 1, 'mouth_smile_open': 1, 'eyebrow_smile': 1},
    'angry': {'eye_anger': 1, 'mouth_^': 1, 'eyebrow_anger': 1},
    'sorrow': {'eye_halfclose': 0.5, 'mouth_^': 0.7, 'eyebrow_sad': 1},
    # アプリの「ジト目」は、VRM の fun（relaxed）を使用する
    'fun': {'eye_jito': 0.8, 'eyebrow_down': 0.4},
    # package.py が標準の口の形に使う
    'smile': {'mouth_smile': 1},
    # 表情のカスタマイズで、個別に調節する部分
    'eyeSmile': {'eye_smile': 1},
    'eyeAngry': {'eye_anger': 1},
    'eyeJito': {'eye_jito': 0.8},
    'eyeWide': {'eye_surprised': 1},
    'browUp': {'eyebrow_up': 1},
    'browDown': {'eyebrow_down': 1},
    'browSad': {'eyebrow_sad': 1},
    'browAngry': {'eyebrow_anger': 1},
    'mouthSmile': {'mouth_smile': 1},
    'mouthGrin': {'mouth_smile_open': 1},
    'mouthFrown': {'mouth_^': 1},
    'mouthTriangle': {'mouth_sankaku': 1},
    'cheekPuff': {'mouth_cheek_puff': 1},
}
morphs = {name: sum(delta[k] * w for k, w in mix.items()) for name, mix in EXPRESSIONS.items()}
# 涙・汗・ハートの目など、使わない表情の部品を取り除く
moved = np.zeros(len(base), bool)
for name, d in delta.items():
    if 'option' in name:
        moved |= np.linalg.norm(d, axis=1) > 0.004
part = components(face.data)
accessory = np.zeros(len(base), bool)
for p in face.data.polygons:
    if p.material_index == 2:
        accessory[list(p.vertices)] = True
unused = np.zeros(len(base), bool)
for i in np.unique(part[accessory]):
    piece = part == i
    used = max(np.linalg.norm(m[piece], axis=1).max() for m in morphs.values())
    hit = moved[piece].mean()
    if hit > 0.5:
        unused |= piece
face.shape_key_clear()
layers = {name: face.data.attributes.new('morph_' + name, 'FLOAT_VECTOR', 'POINT') for name in morphs}
for name in morphs:
    face.data.attributes['morph_' + name].data.foreach_set('vector', morphs[name].ravel())
delete_vertices(face, unused)
face.shape_key_add(name='Basis')
for name in morphs:
    attribute = face.data.attributes['morph_' + name]
    d = np.empty(len(attribute.data) * 3)
    attribute.data.foreach_get('vector', d)
    key = face.shape_key_add(name=name)
    key.data.foreach_set('co', coords(face.data.vertices).ravel() + d)
for name in morphs:
    face.data.attributes.remove(face.data.attributes['morph_' + name])

# ---- 体と服。体型を決め、服の下の胴体を分ける ----
for obj in meshes:
    if obj is face or not obj.data.shape_keys:
        continue
    blocks = obj.data.shape_keys.key_blocks
    shape = coords(blocks['Basis'].data)
    if 'breast_Flat' in blocks:
        shape = coords(blocks['breast_Flat'].data)
    obj.shape_key_clear()
    obj.data.vertices.foreach_set('co', shape.ravel())

body = data.objects['Body Base']
c = coords(body.data.vertices)
x, z = abs(c[:, 0]), c[:, 2]
inside = (z > 0.69) & (x < 0.12) & ((z < 0.9) | (x > 0.07))
# 服の下の胴体は、別の部品にする。首・腕・足との継ぎ目が開かないように、周りの面を2周分重ねる
torso = body.copy()
torso.data = body.data.copy()
torso.name = 'Torso'
bpy.context.scene.collection.objects.link(torso)
near = inside.copy()
edges = np.array([e.vertices for e in body.data.edges])
for _ in range(3):
    near[edges[near[edges].any(1)]] = True
delete_vertices(torso, ~near)
delete_vertices(body, inside)
meshes.append(torso)
skirt = data.objects['Skirt']
tag = {g.index for g in skirt.vertex_groups if g.name.startswith('Waist Acc')}
weight = np.array([sum(g.weight for g in v.groups if g.group in tag) for v in skirt.data.vertices])
delete_vertices(skirt, weight > 0.4)


def material(name):
    return data.materials.get(name) or data.materials.new(name)


SLOTS = {
    'Body': ['m_head', 'm_face', 'm_detail'],
    'Body Base': ['m_skin'],
    'Torso': ['m_torso'],
    'Boots': ['m_boots'],
    'Hair': ['m_hair'],
    'Hair Base': ['m_hair'],
    'Jacket': ['m_jacket'],
    'Necktie': ['m_tie', 'm_unused'],
    'Shirt': ['m_shirt'],
    'Skirt': ['m_skirt'],
}
for obj in meshes:
    for slot, name in zip(obj.material_slots, SLOTS[obj.name]):
        slot.link = 'DATA'
        slot.material = material(name)
for name in ('m_tights', 'm_arms', 'm_feet'):
    body.data.materials.append(material(name))
for p in body.data.polygons:
    at = np.array([body.data.vertices[i].co for i in p.vertices])
    side, low = abs(at[:, 0]), at[:, 2].min()
    if at[0, 2] < 0.7 and side[0] < 0.3:
        p.material_index = 3 if low < 0.1 else 1
    elif 0.07 < side.max() and side.min() < 0.36:
        p.material_index = 2

# 面が細かすぎる服と手を間引く。陰影が変わらないように、法線は元の形から写す
for name, ratio in (('Jacket', 0.5), ('Boots', 0.5), ('Body Base', 0.55), ('Torso', 0.55)):
    obj = data.objects[name]
    original = obj.copy()
    original.data = obj.data.copy()
    bpy.context.scene.collection.objects.link(original)
    bpy.context.view_layer.objects.active = obj
    thin = obj.modifiers.new('Thin', 'DECIMATE')
    thin.ratio = ratio
    normals = obj.modifiers.new('Normals', 'DATA_TRANSFER')
    normals.object = original
    normals.use_loop_data = True
    normals.data_types_loops = {'CUSTOM_NORMAL'}
    normals.loop_mapping = 'POLYINTERP_NEAREST'
    for modifier in (thin, normals):
        bpy.ops.object.modifier_move_to_index(modifier=modifier.name, index=(modifier is normals) * 1)
    for modifier in ('Thin', 'Normals'):
        bpy.ops.object.modifier_apply(modifier=modifier)
    data.objects.remove(original)


# ---- 獣耳と髪飾り ----
def rigid(obj, bone):
    group = obj.vertex_groups.new(name=bone)
    group.add(range(len(obj.data.vertices)), 1, 'REPLACE')
    obj.parent = armature
    obj.modifiers.new('Armature', 'ARMATURE').object = armature
    meshes.append(obj)


loaded = load(shapell)
source = next(o for o in loaded if o.type == 'MESH')
c = np.array([source.matrix_world @ v.co for v in source.data.vertices])
part = components(source.data)
ears = np.zeros(len(c), bool)
for i in np.unique(part):
    piece = part == i
    low, high = c[piece].min(0), c[piece].max(0)
    if low[2] > 1.15 and high[2] > 1.3 and (low[0] > 0.01 or high[0] < -0.01):
        ears |= piece
source.shape_key_clear()
source.data.vertices.foreach_set('co', c.ravel())
source.parent = None
source.modifiers.clear()
source.matrix_world = Matrix()
source.vertex_groups.clear()
delete_vertices(source, ~ears)
source.name = 'Ears'
for s in source.material_slots:
    s.link = 'DATA'
    s.material = material('m_ears')
for obj in loaded:
    if obj is not source:
        data.objects.remove(obj)
rigid(source, 'Head')

# ---- 骨。使わない骨の重みは親に移す ----
drop = [b.name for b in armature.data.bones if b.name.startswith(('Halo', 'Needle', 'Ribbon', 'Bust', 'Cheek', 'Waist Acc', 'LeftEye', 'RightEye'))]
for obj in meshes:
    for name in drop:
        group = obj.vertex_groups.get(name)
        if not group:
            continue
        parent = armature.data.bones[name].parent
        while parent.name in drop:
            parent = parent.parent
        target = obj.vertex_groups.get(parent.name) or obj.vertex_groups.new(name=parent.name)
        for v in obj.data.vertices:
            for g in v.groups:
                if g.group == group.index and g.weight > 0:
                    target.add([v.index], g.weight, 'ADD')
                    break
        obj.vertex_groups.remove(group)
bpy.context.view_layer.objects.active = armature
bpy.ops.object.mode_set(mode='EDIT')
for name in drop:
    armature.data.edit_bones.remove(armature.data.edit_bones[name])
bpy.ops.object.mode_set(mode='OBJECT')

# VRM 0.x は -Z を向くため、半回転させる
for obj in [armature, *meshes]:
    obj.select_set(True)
armature.matrix_world = Matrix.Rotation(np.pi, 4, 'Z') @ armature.matrix_world
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)

bpy.ops.export_scene.gltf(
    filepath=output,
    export_materials='EXPORT',
    export_animations=False,
    export_morph_normal=False,
    export_tangents=False,
    export_all_influences=False,
)
