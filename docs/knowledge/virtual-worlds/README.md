# 仮想空間・アバター・ゲームの開発ナレッジ

調査日: 2026-12-17。既存の[論文探索手順](../literature-search.md)に基づく探索調査。査読論文、レビュー、標準仕様、実装資料を区別する。公開書誌・抄録・公式ページの確認が中心で、全文精読・体系的レビュー・独立再現は未実施。HMDの研究結果をデスクトップやスマホへそのまま適用しない。

- [メタバース・身体性・社会的存在感](social-worlds.md)
- [VRM・MMD・glTF・アニメーション](avatar-formats.md)
- [P2P・同期・ファイル転送](networking.md)
- [3D描画・素材・軽量化](rendering.md)

## 探索記録

一般Web検索、英語中心、期間フィルタなし、結果総件数未取得。検索語: social VR avatar embodiment systematic review; 3D virtual worlds metaverse Dionisio; VRM humanoid spring bone MToon glTF; PMX PMD format MMDLoader migration; motion retargeting Gleicher; distributed virtual environments dead reckoning; WebRTC data channels RFC 8831; Three.js dispose textures; KHR_texture_basisu meshopt compression; CC0 PBR wood floor.

採用判断は対象の仕様・実装・測定を確認してから行う。追加調査は原典と引用の前後方向を優先し、出典の種類・確認範囲・限界を記録する。

## 評価の入口

モデル互換性、操作の応答、通信遅延・状態整合、画面の読みやすさ、フレーム時間、転送量、GPU/CPUメモリを別々に評価。没入感や面白さは自動テストで証明できない。人の評価を行う場合は任意参加・同意・中断可能性とログの扱いを明確にする。

## 部室再現への適用

部室固有の配置・寸法・既存の操作を維持しつつ、手と家具の接触、複数人の位置・姿勢・状態同期、モデル形式ごとの見た目、モニターの権限境界を検証する。共通エンジンとアプリ固有の責務を分ける。研究結果だけで既存仕様の置換を決めない。
