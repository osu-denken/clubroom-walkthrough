import { createControls, updateKeyHints as updateHints } from 'metaroom';
import { keyLabel } from 'metaroom/input/key-bindings.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { host } from '../core/plugin-host.js';
import { setStandKeyHint } from '../room/interact.js';

// ==========================================
// キーの割り当て（metaroom の keybind レジストリに登録し、createControls が保存する）
// 同じ ID の command（input.js など）を、そのキーで実行する
// ==========================================
const KEYBINDS = {
  移動: {
    forward: ['KeyW', '前進'],
    backward: ['KeyS', '後退'],
    left: ['KeyA', '左へ移動'],
    right: ['KeyD', '右へ移動'],
    sprint: ['Control', '走る'],
    sneak: ['Shift', 'スニーク・写真で下降'],
    jump: ['Space', 'ジャンプ・写真で上昇']
  },
  姿勢: { crouch: ['KeyC', '深くしゃがむ'], sit: ['KeyX', '座る・立つ'], prone: ['KeyZ', 'うつ伏せ・起きる'] },
  操作: {
    menu: ['KeyR', 'アクションメニュー'],
    inventory: ['KeyE', 'インベントリ'],
    carry: ['KeyG', '家具を持つ・置く'],
    chat: ['KeyT', 'チャット'],
    help: ['KeyH', '操作ガイド']
  },
  '視点・写真': {
    cycleView: ['KeyV', '視点切替'],
    firstView: ['Digit1', '1人称視点'],
    secondView: ['Digit2', '2人称視点'],
    thirdView: ['Digit3', '3人称視点'],
    photo: ['KeyP', '写真モード'],
    photoAvatar: ['Alt', '写真で本人を移動']
  },
  '': { brow: ['KeyB', '透け眉'] }
};
for (const [group, items] of Object.entries(KEYBINDS)) {
  for (const [id, [key, label]] of Object.entries(items))
    host.registries.register('keybind', id, { key, label, group });
}

export { bindableKey, keyLabel, matchesBinding } from 'metaroom/input/key-bindings.js';
export const controls = createControls({
  registries: host.registries,
  hooks: host.hooks,
  load: () => loadPref('key-bindings', {}, (v) => v !== null && !Array.isArray(v)),
  save: (value) => savePref('key-bindings', value),
  onChange: () => updateKeyHints()
});
// 同じオブジェクトを書き換えるため、読み込んだ側は常に最新の割り当てを読める
export const bindings = controls.bindings;
export const bindingLabel = (id) => keyLabel(bindings[id]);
// 画面上のキー表記（data-binding・data-shortcut）を今の割り当てに合わせる
export function updateKeyHints() {
  updateHints(controls);
  setStandKeyHint(keyLabel(bindings.sit));
}
