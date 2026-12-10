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
const localMetaroom = fileURLToPath(new URL('../metaroom/src/', import.meta.url));
const useLocalMetaroom = existsSync(localMetaroom);

export default defineConfig({
  base: './',
  resolve: useLocalMetaroom ? { alias: [{ find: /^metaroom\/(.*)$/, replacement: localMetaroom + '$1' }] } : {},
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
