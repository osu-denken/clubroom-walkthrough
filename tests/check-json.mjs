// 設定・言語・部屋データのJSONが壊れていないかを、ブラウザを起動せずに確認する。
// JSONの構文エラーはビルドや起動時まで分からないことがあるため、
// 編集直後に `npm run check:json` で気づけるようにする。
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const roots = ['config', 'plugins', 'rooms'];
const files = ['manifest.webmanifest', 'biome.json'];
for (const root of roots) {
  for (const entry of readdirSync(root, { recursive: true })) {
    if (entry.endsWith('.json')) files.push(join(root, entry));
  }
}

const errors = [];
const parsed = new Map();
for (const file of files.sort()) {
  try {
    const value = JSON.parse(readFileSync(file, 'utf8'));
    if (value === null || typeof value !== 'object' || Array.isArray(value)) {
      errors.push(`${file}: トップレベルはオブジェクトである必要がある`);
    }
    parsed.set(file, value);
  } catch (error) {
    errors.push(`${file}: ${error.message}`);
  }
}

// PWAマニフェストは必須項目と、参照するアイコンの実在まで確認する
const manifest = parsed.get('manifest.webmanifest');
if (manifest) {
  for (const key of ['name', 'short_name', 'start_url', 'scope', 'display']) {
    if (!manifest[key]) errors.push(`manifest.webmanifest: ${key} がない`);
  }
  if (!Array.isArray(manifest.icons) || manifest.icons.length === 0) {
    errors.push('manifest.webmanifest: icons がない');
  } else {
    for (const icon of manifest.icons) {
      if (!icon.src || !existsSync(icon.src)) {
        errors.push(`manifest.webmanifest: アイコンが見つからない: ${icon.src}`);
      }
    }
  }
}

if (errors.length > 0) {
  console.error(errors.join('\n'));
  process.exit(1);
}
console.log(`JSON OK: ${files.length} files`);
