# VRM・MMD・glTF・アニメーション

## 仕様・実装資料

| ID | 資料 | 確認内容と注意 |
|---|---|---|
| A01 | [glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) (Khronos、標準仕様) | シーン、ノード、skin、逆バインド行列、morph targets、PBR。GLBはコンテナであり、VRM固有の意味やMMDの物理挙動を自動で保持しない。 |
| A02 | [VRM 1.0](https://github.com/vrm-c/vrm-specification/blob/master/specification/VRMC_vrm-1.0/README.ja.md) (仕様) | モデル空間、Humanoid、Expression、メタデータ。VRM 0.xとの違いを明示する。 |
| A03 | [VRMC_springBone 1.0](https://github.com/vrm-c/vrm-specification/tree/master/specification/VRMC_springBone-1.0) / [MToon](https://github.com/vrm-c/vrm-specification/tree/master/specification/VRMC_materials_mtoon-1.0) (拡張仕様) | 髪・衣装の揺れ、トゥーン描画。単純なPBR変換では同等の挙動を保証しない。 |
| A04 | [three-vrm migration guide](https://github.com/pixiv/three-vrm/blob/dev/guides/migration-guide-1.0.md) (実装資料) | normalized bone と raw bone の区別。インストール版のAPIを確認。 |
| A05 | [OpenMMD PMX](https://github.com/dskjal/OpenMMD/blob/main/docs/specification/pmx2.1-specification.md) / [PMD](https://github.com/dskjal/OpenMMD/blob/main/docs/specification/pmd-specification.md) (コミュニティ実装資料) | PMX/PMDの構造・座標・スキニング・マテリアル・モーフを調べる入口。公式国際規格や完全な実装保証ではない。 |
| A06 | [Three.js migration guide](https://github.com/mrdoob/three.js/wiki/Migration-Guide) / [three-mmd-loader](https://github.com/takahirox/three-mmd-loader) (実装資料) | MMDLoaderの移行告知がある。Three.jsを更新する前に使用中のMMDロード経路を確認し、候補のAPI・物理依存・対応版を試す。 |
| A07 | [babylon-mmd PMX/PMD](https://noname0310.github.io/babylon-mmd/docs/reference/understanding-mmd-behaviour/introduction-to-pmx-and-pmd/) (他エンジンの実装資料) | パーサーで解釈できる形式と描画時に対応する機能は異なる。比較候補であり採用決定ではない。 |

## 研究

A08 Gleicher (1998), [Retargetting Motion to New Characters](https://graphics.cs.wisc.edu/Papers/1998/Gle98/), SIGGRAPH, [DOI](https://doi.org/10.1145/280814.280820)。書誌・概要を確認。異なるキャラクターへの動作適応を扱う。ボーン名だけでなく、接地や手の位置などの制約を保つ設計の参考。現行の手続き型アニメーションを置き換える判断ではない。

## 実装・検証

- 形式固有の変換は読み込み境界で行い、共通の操作・ポーズ表現へ接続する。Humanoidにない髪・衣装ボーンを落とさない。階層、逆バインド行列、ローカル/ワールド座標、単位・軸を明示する。
- GLB共有時はスキニング、メッシュ別モーフ重み、MToon、透明順序、両面・裏面描画、輪郭線を比較する。PMXのSDEF/QDEF、IK、物理、材質モーフは単純変換で失われ得る。対応・非対応を実測して公開する。
- 同名ボーンが複数存在しても一意なノード参照を利用。VRM 0.x/1.0、PMX/PMD、FBX、GLB、アーカイブを別フィクスチャで検証。
- 圧縮・共有画質の比較はモデル容量だけでなく、デコード時間・GPUメモリ・変形誤差・外観を測る。元モデルのライセンス・改変・再配布・作者表示を保存し、権限が不明なら自動公開しない。
- 不正な頂点数、インデックス、展開サイズ、外部URI等に上限・検証を設ける。ZIPの展開と解析を分け、失敗時は元のアバターを保持してエラーを通知する。

既存コードの根拠は実装とテストを参照し、未調査の対応状況を保証しない。
