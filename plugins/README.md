# plugins

部室に固有のプラグインを `plugins/<id>/` に置く。構成は metaroom のプラグインと同じとし、API は metaroom の `docs/plugin-api.md` に従う。

| id | 内容 |
|---|---|
| `doors` | 入口・隣の空き部屋・サーバーラックの扉と、どの部屋にいるかの管理 |
| `fan` | 扇風機の電源と羽根の回転 |
| `fridge` | 冷蔵庫の上段・下段の扉 |
| `lights` | 部室と隣の空き部屋の照明スイッチ |

登録は `js/room/room-plugins.js`（`doors` は `js/player/movement.js`）で行う。
