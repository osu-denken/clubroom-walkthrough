// config/<id>.json に置いた、プラグインの設定の上書き。ビルド時に読み込む
const files = import.meta.glob('../../config/*.json', { eager: true, import: 'default' });

export function pluginConfig(id) {
  return files[`../../config/${id}.json`] || {};
}
