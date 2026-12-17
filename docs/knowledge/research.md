# 開発の根拠と候補資料

既存の探索記録から一般化した索引。原典の全件再照合・全文精読・独立再現は未実施。新規採用前に対象条件と現在の公式資料を確認し、研究の結果と適用仮説を分ける。

| 分野 | 資料と適用仮説 |
|---|---|
| AI支援 | [Copilot productivity](https://www.microsoft.com/en-us/research/publication/the-impact-of-ai-on-developer-productivity-evidence-from-github-copilot/)、[METR OSS study](https://arxiv.org/abs/2507.09089)、[追報](https://metr.org/blog/2026-02-24-uplift-update/) — 課題・時期によって効果は異なる。検証と手戻りも測る。 |
| AI文脈 | [Evaluating AGENTS.md](https://arxiv.org/abs/2602.11988)、[Lost in the Middle](https://aclanthology.org/2024.tacl-1.9/)、[SWE-Pruner](https://arxiv.org/abs/2601.16746) — 短い入口と必要時の関連取得を試す。削減率は外挿しない。 |
| 文書 | [Architecture knowledge retrieval](https://doi.org/10.1016/j.scico.2015.10.014)、[Diátaxis](https://diataxis.fr/)（実務資料） — 正本を分け、索引と検索で参照。 |
| 依存・安全 | [Package hallucinations](https://www.usenix.org/conference/usenixsecurity25/presentation/spracklen)、[AI code security](https://doi.org/10.1145/3576915.3623157)、[Bloated dependencies](https://doi.org/10.1016/j.jss.2025.112509) — 依存実在・版・ライセンス・信頼境界を確認。 |
| UI | [Heuristic Evaluation](https://doi.org/10.1145/97243.97281)、[Thumb target size](https://www.microsoft.com/en-us/research/publication/target-size-study-for-one-handed-thumb-use-on-small-touchscreen-devices/)、[WCAG 2.2](https://www.w3.org/TR/WCAG22/)、[Progressive Disclosure](https://www.nngroup.com/articles/progressive-disclosure/) — 状態可視化、操作領域、段階的開示を検証。物理寸法とCSS pxは別。 |
| 性能 | [JavaScript dead code](https://ieeexplore.ieee.org/abstract/document/10108937)、[Three.js renderer info](https://threejs.org/docs/#api/en/renderers/WebGLRenderer.info)、[Web Vitals](https://web.dev/articles/vitals) — 起動とゲーム中の性能を別に測る。 |
| 探索 | [Kitchenham & Charters](https://ebse.webspace.durham.ac.uk/ebse-bibliography/guidelines-for-performing-systematic-literature-reviews-in-software-engineering/)、[Snowballing](https://doi.org/10.1145/2601248.2601268)、[PRISMA-S](https://doi.org/10.1186/s13643-020-01542-z) — 日常探索は正式SLRと区別。 |

## 技術候補（採用リストではない）

- 3D: [Three.js](https://threejs.org/)（既存）、[Babylon.js](https://www.babylonjs.com/)、[Rapier](https://rapier.rs/docs/user_guides/javascript/)（物理）。既存の描画・衝突との互換性、WASM・GPU負荷を比較。
- UI: 標準 dialog / CSS Grid / popover、[Floating UI](https://floating-ui.com/)、[Web Awesome](https://github.com/shoelace-style/webawesome)、[Lucide](https://lucide.dev/)、[Iconify](https://iconify.design/)。全体の置換は必須でない。ゲーム素材は別のライセンス確認が必要。
- 音声・画像: Web Audio、[Howler](https://howlerjs.com/)、[pica](https://github.com/nodeca/pica)。目的と端末負荷に応じて比較。
- 通信・データ: [PeerJS](https://peerjs.com/)、Web Crypto、IndexedDB、[idb](https://github.com/jakearchibald/idb)、[Zod](https://zod.dev/)、[Valibot](https://valibot.dev/)。プロトコル、入力検証、メモリ上限と移行を評価。
- 品質: Node test runner、[Playwright](https://playwright.dev/)、[Biome](https://biomejs.dev/)。公式資料と固定版を確認してから利用し、エミュレーションと実機を区別。

比較記録: 要件 / 候補・版 / 公式資料 / 必須条件 / 実測・条件 / ライセンス / 採否 / 再評価条件。
