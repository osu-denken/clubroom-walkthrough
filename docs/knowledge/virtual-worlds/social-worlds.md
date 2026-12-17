# メタバース・社会的VR・身体性

## 研究

| ID | 資料・確認範囲 | 知見と適用仮説 |
|---|---|---|
| V01 | Dionisio, Burns, Gilbert (2013), [3D Virtual Worlds and the Metaverse](https://digitalcommons.lmu.edu/cs_fac/8), ACM Computing Surveys、書誌・概要 | 仮想世界間の互換性、規模、利用環境などを考える起点。2013年の状況を現在の普及率と混同しない。 |
| V02 | Oh, Bailenson, Welch (2018), [A Systematic Review of Social Presence](https://pmc.ncbi.nlm.nih.gov/articles/PMC7805699/)、公開概要 | 152研究の233知見を整理。相手の存在感は描画品質だけで決まらず、コミュニケーションや文脈も考慮する。 |
| V03 | [The sense of embodiment in Virtual Reality and its assessment methods](https://doi.org/10.3389/frvir.2023.1141683) (2023)、公開本文の定義 | 身体所有感・行為主体感・自己位置感を区別する。操作と見た目の整合は仮説として評価する。 |
| V04 | [Digital body, identity and privacy in social virtual reality](https://doi.org/10.3389/frvir.2022.974652) (2022)、レビュー概要 | アバターの自己表現と個人情報、社会的リスクを扱う。外部転送への同意や利用規約を重視する。 |
| V05 | [Reduction of cybersickness in head mounted displays use](https://doi.org/10.3389/frvir.2023.1027552) (2023)、レビュー概要 | HMDの移動・酔い軽減の研究を整理。通常のPC・スマホへの直接外挿はしない。 |

## 実装に活かす仮説

- 歩行・着席・手を伸ばす動作は、入力・アニメーション・衝突・実際の結果を整合させる。足滑りや手のめり込みを記録する。
- アバターの見た目に依存せず、表情・視線・ジェスチャー・チャットで相手の状態を伝える。
- 一人称・三人称・HMDでは異なる視点制約を扱う。HMDの視点移動、回転、テレポートは本人の設定に従い、酔いの自己申告を比較する。
- アバター共有は公開許可・送信先・取り消し・保存期間を明確化。モデルの選択を実在の本人属性とみなさない。

評価: 操作成功率、手と対象の距離、足の接地誤差、入力から表示までの遅延、主観的な存在感・身体性。デスクトップ・タッチ・HMDは分けて記録する。
