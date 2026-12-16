# 標準アバター

| フォルダー | 内容 | ライセンス |
| --- | --- | --- |
| `snowdrop/` | 現在の標準アバター。CC0のモデル「サリオン」（かにランゲージ）を改変し、「シャペル」（lowteq）の耳を組み合わせたもの。`snowdrop-b.vrm` は髪型と服装、`snowdrop-c.vrm` はさらに目の形を変えたもの | [CC0 1.0](snowdrop/LICENSE) |
| `snowdrop-v1/` | 以前の標準アバター。スクリプトで形状から生成したもの | [MIT](snowdrop-v1/LICENSE) |

標準アバターは `plugins/player/index.js` で指定する。URLに `?noavatar` を付けると、標準アバターを読み込まない。

## 生成

`snowdrop/` の生成には、Blender 4.3、Python（numpy・Pillow）、元のモデルのファイルを使用する。元のモデルは本リポジトリに含まない。

```sh
blender -b --factory-startup -P avatars/snowdrop/geometry.py -- Thalion.fbx shapell_parts.fbx geometry.glb
python avatars/snowdrop/package.py geometry.glb Texture avatars/snowdrop/snowdrop.vrm
python avatars/snowdrop/package.py geometry.glb Texture avatars/snowdrop/snowdrop-b.vrm --b
python avatars/snowdrop/package.py geometry.glb Texture avatars/snowdrop/snowdrop-c.vrm --c
node avatars/snowdrop-v1/generate.mjs avatars/snowdrop-v1/snowdrop.vrm
```
