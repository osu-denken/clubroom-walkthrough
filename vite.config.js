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
