# 標準アバター

| フォルダー | 内容 | ライセンス |
| --- | --- | --- |
| `default/` | 標準アバターのカーネル（`kernel.vrm`）とシェル（`shell.vrm`）。CC0のモデル「サリオン」（かにランゲージ）を改変し、「シャペル」（lowteq）の耳を組み合わせたもの。シェルは髪型・服装・目の形が異なる。色・服装・目の形・部位の表示は、アクションメニューの「カスタマイズ」で変更できる | [CC0 1.0](default/LICENSE) |

標準アバターは `plugins/player/index.js` で指定する。URLに `?noavatar` を付けると、標準アバターを読み込まない。

## 生成

`default/` の生成には、Blender 4.3、Python（numpy・Pillow）、元のモデルのファイルを使用する。元のモデルは本リポジトリに含まない。

```sh
blender -b --factory-startup -P avatars/default/geometry.py -- Thalion.fbx shapell_parts.fbx geometry.glb
python avatars/default/package.py geometry.glb Texture avatars/default/kernel.vrm
python avatars/default/package.py geometry.glb Texture avatars/default/shell.vrm --shell
```
