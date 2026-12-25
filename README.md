# clubroom-walkthrough
部室をThree.jsで再現して歩けるだけのAI Slopこんてんつ

<img width="1320" height="829" alt="image" src="https://github.com/user-attachments/assets/caf6acbf-a558-4d6f-a8c4-884f2e66dbca" />

<!-- <img width="715" height="755" alt="image" src="https://github.com/user-attachments/assets/9d6b872f-ff36-4f4e-b1f2-27aa4a4d0b90" /> -->

<img width="1498" height="800" alt="image" src="https://github.com/user-attachments/assets/207f67c8-cbbf-469b-9b8b-87b6517b2450" />


開発方針・調査・現在地は [開発資料](docs/README.md) を参照。

## ローカルでの起動

歩行・アバター・マルチプレイなどの汎用部分は [metaroom](https://github.com/kmmz532/metaroom) とその部品（[metaroom-avatar](https://github.com/kmmz532/metaroom-avatar)・[metaroom-p2p](https://github.com/kmmz532/metaroom-p2p)）を利用する。これらは `npm install` で GitHub から取得する。隣のフォルダー（`../metaroom` など）にリポジトリを置いた場合は、開発サーバーがそちらを直接読み込む。ビルドにはViteを使用する。

```sh
npm install
npm run dev      # 開発サーバー
npm run build    # dist/ に出力する
npm run preview  # ビルドした dist/ を配信する
```

`npm run dev` で表示されたURLを開く。`node_modules` には metaroom などがコピーで入るため、テストでそれらの変更を反映するには `npm run sync:metaroom` を実行する。URLに `?debug` を付けると、デバッグ表示が有効になる。起動時に、動かない什器のメッシュをマテリアルごとにまとめて描画の負荷を下げている。表示がおかしい場合は、`?nobatch` を付けるとこの処理を無効にできる。

## 開発時の確認

変更を push する前に、次を確認する。CI（`.github/workflows/multiplayer-tests.yml`）でも同じ内容を実行する。

```sh
npm run lint          # Biome の lint
npm run format:check  # Biome の整形チェック（直す場合は npm run format）
npm run build         # Vite ビルドが通るか
```

ブラウザスモーク（`tests/browser-smoke.mjs`）は、開発サーバーを起動した状態で別ターミナルから実行する。初回は Playwright と Chromium の導入が必要である。

```sh
npm install --no-save --no-package-lock playwright
npx playwright install chromium
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort   # ターミナル1
node tests/browser-smoke.mjs                                  # ターミナル2
```

失敗時は `test-artifacts/` にトレース・画面・診断JSONが残る。スモークは開発サーバーに対して動作し、Service Workerを無効化しているため、公開ビルドのオフライン動作は証明しない。

## 操作

| キー | 操作 |
| --- | --- |
| W / A / S / D | 移動 |
| Ctrl | 走る |
| Shift | スニーク（写真モードではカメラの下降） |
| Space | ジャンプ（写真モードではカメラの上昇） |
| C / X / Z | 深くしゃがむ / 座る・立つ / うつ伏せ |
| E | インベントリ |
| R | アクションメニュー（エモート・表情など） |
| V、1〜3 | 視点の切り替え（1人称・2人称・3人称） |
| P | 写真モード |
| B | 透け眉 |
| H | 操作ガイド |
| T | チャットの入力欄を開く（Enter で送信、Esc で閉じる） |

キーの割り当ては、アクションメニューの「設定 → キー設定」から変更できる。変更内容はブラウザに保存される。スマートフォンでは画面上のスティックとボタンで操作する。これらはキーボードを使用すると非表示になり、アクションメニューの「設定 → 操作 → タッチ操作ボタン」で表示を固定できる。視点の感度・画質・音量なども「設定」で変更でき、ブラウザに保存される。

## アバターの読み込み

画面にファイルをドラッグ＆ドロップするか、ツールバーの「モデル読込」から選択すると、自分のアバターを読み込める。

- 対応形式: `.vrm`、`.glb`、`.gltf`、`.fbx`、`.pmx`、`.pmd`、`.zip`、`.unitypackage`
- `.zip` と `.unitypackage` は、中のモデル・テクスチャ・Unityのマテリアル（`.mat`）をまとめて読み取る。
- 読み込んだアバターはブラウザ内（IndexedDB）に保存され、再読み込みしても復元される。ブラウザで開いた場合の保存期間は24時間で、アプリとしてインストールした場合は期限がない。ファイルはサーバーへ送信しない。
- 標準アバターは、メニューの「VRChat向けに書き出す」から、衣装・表情・エモートを選んでVRChat用のZIPに保存できる。

## マルチプレイ

ツールバーの「マルチ」から、ほかの人と同じ部室に入れる。接続にはPeerJSを使用し、ブラウザ同士で直接通信する。

1. 1人が「ルーム作成」を押し、「リンクをコピー」か「QR」で招待リンクを共有する。
2. ほかの人は招待リンクを開くと参加できる。招待コードを入力して「参加」を押してもよい。

位置・ポーズ・表情のほか、照明・扇風機・冷蔵庫・扉・ラックの開閉、ホワイトボード、家具の配置、拾ったPCパーツ、PCの組み立て状況を同期する。モニターの画面共有と、表示中のURLの共有（`https` のみ、クエリ・フラグメントなし）にも対応する。

パネルの「表示名」に入力した名前は、チャットと画面共有の選択欄に表示される。名前はブラウザに保存される。ほかの参加者が座っている椅子には座れない。

### チャット

[T] キーか、ツールバーの「チャット」で入力欄を開き、Enter で送信する。

- 発言は画面の左下と、発言した人の頭の上に吹き出しで数秒間表示される。
- 入力欄を開いている間は、過去の発言をさかのぼって読める。
- 参加者の参加・退出も、画面の左下に表示する。
- ルームに接続していないときは送信できない。

アバター共有では、読み込んだアバターを参加者へ送信できる。

- 「Private（暗号化）」と「Public（通常転送）」から送信方法を選び、画質（オリジナル・高・中・低）を指定する。
- 共有の前に、アバターの利用規約で共有が許可されていることを確認する。
- 共有の設定はブラウザに保存され、同じアバターを読み込んだときだけ再利用する。「共有・受信を停止」で取り消せる。
- 受信したモデルはメモリ上にだけ保持し、退出時に解放する。
- 共有後にアクションメニューの「パーツ表示」で切り替えた表示状態と、衣装テクスチャの切り替えも、参加者に反映される。モデルの再送信は不要である。衣装テクスチャの候補は共有モデルに含めるため、候補が多いとモデルが大きくなる。

## モニター内のブラウザで別タブのリンクを開く

部室のモニターに表示したサイトで `target="_blank"` のリンクや `window.open` を使用すると、通常はブラウザの別タブで開く。別ドメインのページの中身はブラウザの制限により親ページから操作できないため、表示するサイト側に次のスクリプトを追加する。追加すると、モニター内の新しいタブで開く。

```html
<script>
  // 部室ウォークスルーのモニター内に表示されている場合だけ、別タブで開く操作を親ページへ通知する
  if (window.top !== window) {
    const openInMonitor = (url) => window.parent.postMessage({ type: 'clubroom:open', url: String(url) }, '*');
    document.addEventListener('click', (e) => {
      const a = e.target.closest && e.target.closest('a[href]');
      if (a && (a.target === '_blank' || e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        openInMonitor(a.href);
      }
    }, true);
    window.open = (url) => {
      if (url) openInMonitor(new URL(url, location.href).href);
      return null;
    };
  }
</script>
```

ウォークスルー側は、モニター内に表示しているページからの通知だけを受け付ける。

## モニター内のブラウザの全画面表示

モニターに表示したページが全画面表示を要求した場合は、モニターの中で全画面にする。

表示するサイト側で `monitor-fullscreen.js` を読み込むと、ブラウザを全画面にせずに、動画などの要素がモニターいっぱいに表示される。`head` の先頭に次のタグを追加する。`<公開URL>` は、このウォークスルーを公開しているURLに置き換える。

```html
<script src="<公開URL>/monitor-fullscreen.js"></script>
```

- [Esc] の働きは、最後にクリックした場所で変わる。モニターの中ではページの全画面を終了し、モニターの外ではモニターから離れる。
- 操作バーの「全画面を終了」でも終了できる。
- モニターの外で開いた場合、このスクリプトは動作しない。
- `:fullscreen` を使用したCSSは適用されない。
- YouTubeは、動画のURLをアドレス欄に入力すると埋め込み用プレーヤーで表示する。トップページや検索結果は、YouTube側の制限により表示できない。
- スクリプトのない別ドメインのページと埋め込みの動画（YouTubeなど）では、ブラウザが全画面になり、ページの中身は部屋のモニターの中に表示される。

## 置いた物と隠しアイテムの編集

部室に置く物と隠しアイテムは、`rooms/room8/` のJSONファイルで定義する。座標は部屋のローカル座標（メートル）で指定する。

- `rooms/room8/objects.json`: 置いた物。`type` は物の種類（`office-chair`・`pipe-chair`、見た目のない目印の `marker` など）、`position` は `[x, z]`、`rotation` は向き（度）を表す。座席（`seat`）・持ち運び（`movable`）・調べられる物（`inspect`）などの性質を付ける。`inspect` の `title` と `text` は説明カードに表示する。`command` を付けると、説明の代わりにその操作を実行する。
- `rooms/corridor/objects.json`: 廊下の壁の名札と扉。
- `rooms/room8/items.json`: 隠しアイテム。`id` は収集状況の保存に使用するため、追加後は変更しない。`y` は置く高さ、`size` は箱の幅・高さ・奥行きを表す。

## ファイル構成

| パス | 内容 |
| --- | --- |
| `index.html`・`script.js` | ページと起動処理（メインループ） |
| `app.js` | アプリの土台（metaroom の createMetaroom。言語・プラグインのホスト・描画・画面の枠・通知・ダイアログ・キー操作・PWA・プラグインの設定の読み込み） |
| `rooms/` | 部屋ごとの形状・置いた物・範囲（歩ける範囲とカメラの範囲）。`room8/` が部室、`corridor/` が廊下と隣の部屋（7・9）。`common/` は共通の寸法と部品、部屋どうしのつながりと扉（`doors.js`）、壁を消す演出（`camera.js`）、ライティングと部屋の表示（`scene.js`） |
| `plugins/` | 部室の機能（プレイヤー・ドア・照明・扇風機・冷蔵庫・家具とその持ち運び・モニター・調べる・拾う・所持品・PCの組み立て・ホワイトボード・チャット・実績）と、マルチプレイ（`online/`）・デバッグ表示（`debug/`・`avatar-debug/`）。モニター内に表示するサイトが読み込むスクリプトは `monitor/fullscreen.js` に置き、公開URLはルートの `monitor-fullscreen.js` のままとする（`vite.config.js` の `STATIC_FILES`）。各機能の条件（扉を通る間は座らないなど）は、その機能のプラグインがフックで渡す |
| `avatars/` | 標準アバター。直下に置いたVRMは、アバターの選択に自動で表示される。編集方法は [avatars/README.md](avatars/README.md) を参照 |
| `config/` | プラグインの設定の上書き（`<プラグインの ID>.json`。効果音の音量は `audio.json`） |
| 公開時の `sw.js` | 共通ライブラリのService WorkerをViteでサイトのルートへ出力する |

## コードの整形

JS・CSS・JSONの整形にはBiomeを使用する。初回は `npm install` を実行する。

```sh
npm run format        # 整形して上書きする
npm run format:check  # 整形が必要な箇所を表示する（書き換えない）
npm run lint          # 未使用のインポート・変数を検出する
```

## テスト

`tests/browser-smoke.mjs` は、Playwrightで部室を実際に起動して確認するテストである。`http://127.0.0.1:5173/` で配信した状態で実行する。CI（`.github/workflows/multiplayer-tests.yml`）では、lint、構文チェック、ビルド、このテストを実行する。

`rooms/` のJSONファイル（1件1行で手書きするデータ）は整形の対象外とする。HTMLも対象外とする。

## PWA

ホーム画面やデスクトップにアプリとしてインストールできる。一度オンラインで開くと、以後はオフラインでも起動する（モニター内のサイトの表示には通信が必要）。

- `manifest.webmanifest`: アプリ名・アイコンなどの定義。
- 公開時の `sw.js`: 共通ライブラリのService WorkerをViteで配信する。ページは通信を優先し、ビルドで生成したファイルは保存済みの内容を優先する。更新後は、直前のビルドより古いファイルを削除する。

Service Workerは、HTTPSまたは `localhost` で開いた場合に動作する。


## 効果音

Freesound の CC0 素材からゲーム内の動作に合わせて音を切り出し、長さと音量を調整しています。音は使用するプラグインの `assets/` に置いています。足音は metaroom の audio プラグインの既定の音を使用しています。

| ゲーム内の音 | Freesound の素材 |
| --- | --- |
| サーバーラックを開く | [door metal locker gate grill open.flac](https://freesound.org/people/kyles/sounds/637481/)（kyles） |
| サーバーラックを閉める | [Metal Cabinet Closed](https://freesound.org/people/vmgraw/sounds/235615/)（vmgraw） |
| 部室の扉の開閉 | [Door Open Close](https://freesound.org/people/amholma/sounds/344360/)（amholma） |
| 足音 | [Walking on Tile Floor.wav](https://freesound.org/people/Flem0527/sounds/630020/)（Flem0527） |
| ラッチ・スイッチ | [Mouse Click](https://freesound.org/people/HunteR4708/sounds/256455/)（HunteR4708） |
| ねじ締め | [Tools Ratchet.wav](https://freesound.org/people/CapsLok/sounds/181634/)（CapsLok） |
| パーツを置く | [PotDownSmall.wav](https://freesound.org/people/wobesound/sounds/488395/)（wobesound） |
| PC の起動ビープ | [Computer Beep](https://freesound.org/people/phatcorns/sounds/250104/)（phatcorns） |
| PC の起動音 | [PC boot-up close recording.](https://freesound.org/people/Sadiquecat/sounds/723152/)（Sadiquecat） |
| 実績チャイム | [Short Success Sound Glockenspiel Treasure Video Game.mp3](https://freesound.org/people/FunWithSound/sounds/456965/)（FunWithSound） |
