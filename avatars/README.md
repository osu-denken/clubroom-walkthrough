# 標準アバター

`avatars/` の直下に置いたVRMは、アクションメニューの「アバター」のアバター選択に自動で表示される。

| パス | 内容 |
| --- | --- |
| `kernel.vrm`・`shell.vrm` | 標準アバターのカーネルとシェル。シェルは髪型・服装・目の形が異なる |
| `pixel.vrm`・`voxel.vrm` | カーネルとシェルの色違いのピクセルとボクセル |
| `avatars.json` | 表示名（`name`）と身長（`height`。耳の先まで、単位は m）。記載した順に並び、先頭が初期のアバターとなる。記載のないVRMは、ファイル名で末尾に表示する。省略可 |
| `default/src/` | カーネルとシェルの素材と生成スクリプト |
| `default/LICENSE` | カーネルとシェル、およびその素材のライセンス（CC0 1.0） |

カーネルとシェルは、CC0のモデル「サリオン」（かにランゲージ）を改変し、「シャペル」（lowteq）の耳を組み合わせたものである。色・服装・目の形・部位の表示は、アクションメニューの「カスタマイズ」で変更できる。

4体とも「カスタマイズ」→「メガネ」で「なし」（初期値）と「丸メガネ」を切り替えられる。

和服の上衣と袴（スカート型・ズボン型）、メイド服の上衣とエプロンスカートは体型を問わず組み合わせられる。追加衣装は既存の標準アバターを加工して `default/src/wardrobe.py` で生成し、同じCC0で配布する。赤面・青ざめ・冷や汗を表情のスライダーに表示するには、これらのVRM表情に対応したmetaroomを使う。

URLに `?noavatar` を付けると、標準アバターを読み込まない。

## アバターの追加

VRMを `avatars/` に置き、必要に応じて `avatars.json` に表示名と身長を記載する。ファイル名はアバターの識別に使用するため、半角英数字とし、追加後は変更しない。公開サイトで配布されるため、再配布が許可されたモデルに限る。

## 標準アバターの編集

Python（numpy・Pillow）を使用する。名前を省略するとカーネルとシェルを、名前を指定すると該当するアバターを作り直す。

```sh
python avatars/default/src/package.py
python avatars/default/src/package.py shell
python avatars/default/src/package.py kernel shell pixel voxel
```

`pixel` と `voxel` は、metaroomのサンプルに置く色違いのアバターである。ネクタイ・髪飾り・袖の文字を除き、目の形の初期値を「より細め」にしている。配色は `package.py` の `VARIANTS` で変更する。metaroomのサンプルのアバターは、次のコマンドで作り直す。

```sh
python avatars/default/src/package.py kernel shell pixel voxel --output ../metaroom/sample/avatars
```

| 変更する内容 | 方法 |
| --- | --- |
| 髪型・配色・揺れ方 | `package.py` を編集する |
| テクスチャ | 下記の手順で画像を差し替える |
| 元の形状 | `Thalion.fbx`・`shapell_parts.fbx` または `geometry.py` を編集し、`geometry.glb` を作り直す |

### テクスチャの差し替え

1. `python avatars/default/src/package.py --export` を実行する。塗り替え後の画像が `default/src/export/kernel/` と `default/src/export/shell/` に出力される。
2. 編集する画像だけを `default/src/override/kernel/` または `default/src/override/shell/` へ、同じファイル名で保存する。
3. `python avatars/default/src/package.py` を実行する。

`default/src/Texture/` は塗り替え前の元の画像である。「カスタマイズ」の色の変更は標準の配色を基準とするため、基調の色は `package.py` で変更する。

### 形状の作り直し

Blender 4.3と、元のモデルのFBXを使用する。FBXは本リポジトリに含まないため、サリオンの `Thalion.fbx` とシャペルの `shapell_parts.fbx` を配布元から入手し、`default/src/` に置く。実行後に `package.py` を実行する。

```sh
blender -b --factory-startup -P avatars/default/src/geometry.py
```
