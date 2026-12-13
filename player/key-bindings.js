import { updateKeyHints as updateHints } from 'metaroom';
import { keyLabel } from 'metaroom/input/key-bindings.js';
import { controls, hooks, host } from '../app.js';

// 部室で加えるキーの割り当て（移動・姿勢・視点などの標準のキーと、メニューのキーは metaroom が登録する）。
// 同じ ID の command（input.js など）を、そのキーで実行する
const KEYBINDS = {
  姿勢: { crouch: ['KeyC', '深くしゃがむ'] },
  操作: {
    inventory: ['KeyE', 'インベントリ'],
    carry: ['KeyG', '家具を持つ・置く'],
    chat: ['KeyT', 'チャット'],
    help: ['KeyH', '操作ガイド']
  },
  '視点・写真': { photoAvatar: ['Alt', '写真で本人を移動'] }
};
for (const [group, items] of Object.entries(KEYBINDS)) {
  for (const [id, [key, label]] of Object.entries(items))
    host.registries.register('keybind', id, { key, label, group });
}

export { bindableKey, keyLabel, matchesBinding } from 'metaroom/input/key-bindings.js';
// 割り当ての保存は createMetaroom（app.js）の controls が行う
export { controls };
hooks.on('keys:change', () => updateKeyHints());
// 同じオブジェクトを書き換えるため、読み込んだ側は常に最新の割り当てを読める
export const bindings = controls.bindings;
export const bindingLabel = (id) => keyLabel(bindings[id]);
// 画面上のキー表記（data-binding・data-shortcut）を今の割り当てに合わせる
export function updateKeyHints() {
  updateHints(controls);
}
