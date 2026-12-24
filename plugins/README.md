# plugins

部室に固有のプラグインを `plugins/<id>/` に置く。構成は metaroom のプラグインと同じとし、API は metaroom の `docs/plugin-api.md` に従う。

| id | 内容 |
|---|---|
| `player` | プレイヤー（metaroom の createPlayer）と、アバターの選択・姿勢。設定は `config/player.json` に書く |
| `avatar-debug` | デバッグパネルに加える、アバターのポーズの確認 |
| `online` | マルチプレイ（metaroom の `multiplayer`）の設定 |
| `university-horror` | 大産電研大学の探索進行、エリア情報、怪異イベントの管理 |
| `debug` | デバッグパネル（URL に `?debug` を付けた場合だけ表示する） |
| `furniture-carry` | 家具の持ち運びと配置 |
| `doors` | 入口・隣の空き部屋・サーバーラックの扉。入口と空き部屋の扉は metaroom の `portal` の出入口として登録する |
| `furniture` | 椅子などの家具の種類（見た目と、座れる・持ち運べるの既定）。配置は `rooms/` に書く |
| `fan` | 扇風機の電源と羽根の回転 |
| `fridge` | 冷蔵庫の上段・下段の扉 |
| `lights` | 部室と隣の空き部屋の照明スイッチ |
| `monitor` | モニターの画面表示と画面共有 |
| `collect` | 拾える物・所持品・共有する置き物 |
| `inspect` | 調べる物の目印と説明カード |
| `pc-build` | 作業台でPCを組み立てる（部品の選択と、組み込みの動き） |
| `whiteboard` | ホワイトボード。metaroom の `paint` プラグインで描く |

`shared/` は複数のプラグインで使用する部品を置く場所で、プラグインではない。

プラグインはフォルダーを置くだけで読み込まれる。読み込む順番は `requires` と `optional` からビルド時に決まる。設定は `config/<フォルダー名>.json` に書き、`enabled` を `false` にすると読み込まない。部屋が持つ物（家具・拾う物・照明のスイッチなど）は、`rooms/` から登録先に登録する。
