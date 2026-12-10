import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

// 公開 URL を変えずにルートへ置くファイル（Service Worker、モニター内のサイトが読み込むスクリプトなど）
const STATIC_FILES = [
  'sw.js',
  'monitor-fullscreen.js',
  'manifest.webmanifest',
  ...readdirSync('icons').map((name) => 'icons/' + name)
];

// 隣に metaroom のリポジトリがあれば、開発中はそちらを直接読み込む（変更がすぐ反映される）
const LOCAL_PACKAGES = { metaroom: 'metaroom', '@metaroom/avatar': 'metaroom-avatar', '@metaroom/p2p': 'metaroom-p2p' };
const localAliases = Object.entries(LOCAL_PACKAGES)
  .map(([name, repo]) => [name, fileURLToPath(new URL(`../${repo}/src/`, import.meta.url))])
  .filter(([, dir]) => existsSync(dir))
  .flatMap(([name, dir]) => [
    // metaroom/plugins/<id> は package.json の exports と同じく <id>/index.js を指す
    { find: new RegExp(`^${name}$`), replacement: dir + 'index.js' },
    { find: new RegExp(`^${name}/plugins/([^/]+)$`), replacement: dir + 'plugins/$1/index.js' },
    { find: new RegExp(`^${name}/(.*)$`), replacement: dir + '$1' }
  ]);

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
      'three/addons/curves/NURBSCurve.js',
      'three/addons/loaders/TGALoader.js',
      'three/addons/libs/fflate.module.js'
    ],
    exclude: Object.keys(LOCAL_PACKAGES)
  },
  build: { target: 'es2022' },
  plugins: [
    {
      name: 'copy-static-files',
      apply: 'build',
      generateBundle() {
        for (const fileName of STATIC_FILES) this.emitFile({ type: 'asset', fileName, source: readFileSync(fileName) });
      }
    }
  ]
});
