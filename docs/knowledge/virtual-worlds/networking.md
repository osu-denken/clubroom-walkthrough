# P2P・分散仮想環境・同期

## 研究と標準

| ID | 資料 | 適用仮説 |
|---|---|---|
| N01 | [Fair and Efficient Dead Reckoning-Based Update Dissemination for Distributed Virtual Environments](https://doi.org/10.1109/PADS.2012.18) (2012)、研究概要 | 遅延差による状態不一致と予測更新の配信を扱う。移動補間・予測・補正の比較に活用。車のレースデータの結果をそのままアバターに外挿しない。 |
| N02 | [RFC 8831 WebRTC Data Channels](https://www.rfc-editor.org/rfc/rfc8831.html) (2021)、標準 | SCTPによるメッセージ転送、順序性・信頼性の選択。データの意味によって配送要件を分離する。 |
| N03 | [RTCDataChannel](https://developer.mozilla.org/en-US/docs/Web/API/RTCDataChannel) / [bufferedAmountLowThreshold](https://developer.mozilla.org/en-US/docs/Web/API/RTCDataChannel/bufferedAmountLowThreshold) (API資料) | 送信キューを監視し、上限を超えた場合は送信を待機する。固定分割サイズだけでメモリ上限は保証できない。 |

## 同期設計の候補

- 移動・視線など上書き可能な状態はシーケンス番号付きスナップショットと補間を検討。古い状態を再適用しない。
- ドア、アイテム、家具の所有権、進行状況などは信頼性・順序・重複排除・権限検証を重視。ホスト権限は不正な入力を無条件に信頼する根拠ではない。
- まばたき等の再現可能な演出はseedと基準時刻、アルゴリズム版を合わせる。時間ドリフト・途中参加・再接続を扱う。
- アバター転送は共有許可、サイズ上限、ハッシュ、チャンク順序、転送キャンセル、バックプレッシャーを考慮。暗号化は利用する層と鍵の信頼境界を明記する。
- 同時通信はポーズ更新と大容量転送の競合、TURN利用時の帯域、ホスト離脱を含めて確認。

実験条件: 2以上の端末、RTT/ジッタ/損失・送信頻度・サイズ・参加者数、完了率、位置誤差、再接続時間、送信キュー最大値、メモリ。仮想ネットワーク条件と実端末を区別。未実装のプロトコルを採用済みとしない。
