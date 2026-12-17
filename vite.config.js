import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { defineConfig } from 'vite';
import { servePwaWorker } from 'metaroom/pwa/vite-plugin.js';

// 公開 URL を変えずにルートへ置くファイル（公開するパス → ファイル）。モニター内のサイトが読み込むスクリプトなど
const STATIC_FILES = {
  'monitor-fullscreen.js': 'plugins/monitor/fullscreen.js',
  'manifest.webmanifest': 'manifest.webmanifest',
  ...Object.fromEntries(readdirSync('icons').map((name) => ['icons/' + name, 'icons/' + name]))
};
// ルート以外に置いたファイル（開発サーバーでも公開するパスで返す）
const MOVED_FILES = Object.entries(STATIC_FILES).filter(([fileName, source]) => fileName !== source);

// 隣に metaroom のリポジトリがあれば、開発中はそちらを直接読み込む（変更がすぐ反映される）
const LOCAL_PACKAGES = { metaroom: 'metaroom', '@metaroom/avatar': 'metaroom-avatar', '@metaroom/p2p': 'metaroom-p2p' };
// metaroom のファイルの場所（隣のリポジトリがあればそちら）
const metaroomFile = (path) => {
  const local = fileURLToPath(new URL(`../metaroom/src/${path}`, import.meta.url));
  return existsSync(local) ? local : fileURLToPath(new URL(`./node_modules/metaroom/src/${path}`, import.meta.url));
};
const localAliases = Object.entries(LOCAL_PACKAGES)
  .map(([name, repo]) => [name, fileURLToPath(new URL(`../${repo}/src/`, import.meta.url))])
  .filter(([, dir]) => existsSync(dir))
  .flatMap(([name, dir]) => [
    // metaroom/plugins/<id> は package.json の exports と同じく <id>/index.js を指す
    { find: new RegExp(`^${name}$`), replacement: dir + 'index.js' },
    { find: new RegExp(`^${name}/plugins/([^/]+)$`), replacement: dir + 'plugins/$1/index.js' },
    { find: new RegExp(`^${name}/(.*)$`), replacement: dir + '$1' }
  ]);

// metaroom の各パッケージが読み込む three の追加モジュール（three/addons/...）を集める
function packageAddons() {
  const found = new Set();
  for (const name of Object.keys(LOCAL_PACKAGES)) {
    const local = localAliases.find((a) => a.find.source === `^${name}$`);
    const dir = local ? local.replacement.replace(/index\.js$/, '') : `node_modules/${name}/src/`;
    if (!existsSync(dir)) continue;
    for (const file of readdirSync(dir, { recursive: true })) {
      if (!String(file).endsWith('.js')) continue;
      const source = readFileSync(dir + file, 'utf8');
      for (const [, spec] of source.matchAll(/from '(three\/addons\/[^']+)'/g)) found.add(spec);
    }
  }
  return [...found].sort();
}

// 素材の一覧（virtual:metaroom-assets）。metaroom のプラグインの素材を、部室のプラグイン・部屋・assets/ の素材で上書きする
const { metaroomAssets } = await import(pathToFileURL(metaroomFile('vite/assets.js')).href);
// avatars/ の VRM の一覧（virtual:metaroom-avatars）
const { metaroomAvatars } = await import(pathToFileURL(metaroomFile('vite/avatars.js')).href);
// three.js を別のファイルに分ける
const { libraryChunks } = await import(pathToFileURL(metaroomFile('vite/chunks.js')).href);
// plugins/ のプラグインの一覧と読み込む順（virtual:metaroom-plugins）
const { metaroomPlugins } = await import(pathToFileURL(metaroomFile('vite/plugins.js')).href);

export default defineConfig({
  base: './',
  // 隣のリポジトリにも node_modules があると three が2つ読み込まれるため、このリポジトリのものに揃える
  resolve: { alias: localAliases, dedupe: ['three', '@pixiv/three-vrm'] },
  server: { fs: { allow: ['..'] } },
  // 開発サーバーが依存関係を途中でまとめ直してページを読み込み直さないよう、
  // 後から読み込むライブラリは最初にまとめ、metaroom の各パッケージ（ソースのまま配布）はまとめない
  optimizeDeps: {
    include: [
      'peerjs',
      'qrcode-generator',
      // metaroom の各パッケージが読み込むライブラリ（まとめない依存先の中は事前に探されないため）
      '@pixiv/three-vrm',
      'metaroom > idb',
      '@metaroom/avatar > fflate',
      ...packageAddons()
    ],
    exclude: Object.keys(LOCAL_PACKAGES)
  },
  build: {
    target: 'es2022',
    // three.js だけで 500 kB を超える
    chunkSizeWarningLimit: 900,
    rollupOptions: { output: { manualChunks: libraryChunks } }
  },
  plugins: [
    // Service Worker（sw.js）は metaroom のものを使用する
    servePwaWorker(metaroomFile('pwa/sw.js')),
    metaroomAssets(),
    metaroomAvatars(),
    metaroomPlugins(),
    {
      name: 'copy-static-files',
      configureServer(server) {
        server.middlewares.use((req, res, next) => {
          const path = req.url?.split('?')[0].replace(/^\//, '');
          const found = MOVED_FILES.find(([fileName]) => fileName === path);
          if (!found) return next();
          res.setHeader('Content-Type', 'text/javascript');
          res.end(readFileSync(found[1]));
        });
      },
      generateBundle() {
        for (const [fileName, file] of Object.entries(STATIC_FILES))
          this.emitFile({ type: 'asset', fileName, source: readFileSync(file) });
      },
      // manifest はルートの manifest.webmanifest を使う（Vite が assets/ へ移すと、中のアイコンの相対パスが変わるため）
      writeBundle({ dir }) {
        const file = `${dir}/index.html`;
        const html = readFileSync(file, 'utf8');
        writeFileSync(
          file,
          html.replace(/href="[^"]*assets\/manifest-[^"]+\.webmanifest"/, 'href="./manifest.webmanifest"')
        );
      }
    }
  ]
});
