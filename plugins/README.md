# plugins

部室に固有のプラグインを `plugins/<id>/` に置く。構成は metaroom のプラグインと同じとし、API は metaroom の `docs/plugin-api.md` に従う。

| id | 内容 |
|---|---|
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

登録は `rooms/room8/plugins.js`（`doors` は `rooms/common/doors.js`、`pc-build` は `plugins/pc-build/station.js`、`whiteboard` は `plugins/whiteboard/setup.js`）で行う。
