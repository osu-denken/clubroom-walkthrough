# 3D描画・素材・性能

## 仕様・実装資料

- [glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html): metallic-roughness、法線・遮蔽・色空間。色テクスチャとデータテクスチャを区別。
- [Three.js disposal](https://threejs.org/manual/pages/how-to-dispose-of-objects.html): ジオメトリ・マテリアル・テクスチャは明示的に解放。共有資産の所有者を決め、renderer.infoで変化を見る。
- [KHR_texture_basisu](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Khronos/KHR_texture_basisu/README.md): KTX2/Basis Universalのテクスチャ配布。デコーダ、GPU対応、画質の比較が必要。
- [EXT_meshopt_compression](https://github.com/KhronosGroup/glTF/blob/main/extensions/2.0/Vendor/EXT_meshopt_compression/README.md): バッファの圧縮。GLBに付随する独自拡張が保持されるかを試す。
- [ambientCG Wood Floor 003](https://ambientcg.com/view?id=WoodFloor003): CC0のPBR素材候補。サイズ、実寸、色・normal・roughnessのセット、配布量を確認して比較。未導入。

## アートとアーキテクチャ

床・壁はメートル単位のUV密度を保つ。テクスチャのスケール、面の法線、壁同士の接合、光源の位置・色を個別に確認。PBR素材とトゥーンアバターは異なる描画を前提に、白飛びや輪郭消失を比較する。フリー素材は作者・出典・利用条件を記録し、ランタイムの第三者通信とオフライン利用に注意。

## 測定計画

| 対象 | 指標・条件 |
|---|---|
| 起動 | 冷/温キャッシュ、ロード完了、転送量、解凍・デコード |
| 描画 | CPU/GPUフレーム時間の中央値・p95、draw calls、三角形数、解像度、影・照明数 |
| メモリ | アバター読込・再読込・退出後の変化、renderer.infoのジオメトリ/テクスチャ数 |
| 画質 | 同じカメラ、seed、部屋、アバター、端末で比較。UV・透過・光色・接地・モーフを点検 |
| 圧縮 | ファイルサイズ、展開時間、画質・変形誤差、拡張の保持、端末互換 |

renderer.infoはGPUの総使用バイト数を直接測るものではない。数値と主観評価を区別し、端末・版・設定・試行数を記録する。静的バッチやインスタンシングは描画回数とカリング/更新粒度のトレードオフを評価する。
