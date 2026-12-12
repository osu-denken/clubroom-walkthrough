# plugins

部室に固有のプラグインを `plugins/<id>/` に置く。構成は metaroom のプラグインと同じとし、API は metaroom の `docs/plugin-api.md` に従う。

| id | 内容 |
|---|---|
| `doors` | 入口・隣の空き部屋・サーバーラックの扉。入口と空き部屋の扉は metaroom の `portal` の出入口として登録する |
| `fan` | 扇風機の電源と羽根の回転 |
| `fridge` | 冷蔵庫の上段・下段の扉 |
| `lights` | 部室と隣の空き部屋の照明スイッチ |
| `pc-build` | 作業台でPCを組み立てる（部品の選択と、組み込みの動き） |
| `whiteboard` | ホワイトボード。metaroom の `paint` プラグインで描く |

登録は `js/room/room-plugins.js`（`doors` は `js/player/movement.js`、`pc-build` は `js/room/pc-station.js`、`whiteboard` は `js/player/whiteboard.js`）で行う。
