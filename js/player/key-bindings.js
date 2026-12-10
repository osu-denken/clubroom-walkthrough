import { createKeyBindings, KEY_OPTIONS, keyLabel } from 'metaroom/input/key-bindings.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { setStandKeyHint } from '../room/interact.js';

// ==========================================
// キーの割り当て（設定画面の「キー設定」で変更し、ブラウザーに保存する）
// ==========================================
// 操作ごとの初期キーと名前
export const controls = {
  forward: ['KeyW', '前進'],
  backward: ['KeyS', '後退'],
  left: ['KeyA', '左へ移動'],
  right: ['KeyD', '右へ移動'],
  sprint: ['Control', '走る'],
  sneak: ['Shift', 'スニーク・写真で下降'],
  jump: ['Space', 'ジャンプ・写真で上昇'],
  crouch: ['KeyC', '深くしゃがむ'],
  sit: ['KeyX', '座る・立つ'],
  prone: ['KeyZ', 'うつ伏せ・起きる'],
  inventory: ['KeyE', 'インベントリ'],
  carry: ['KeyG', '家具を持つ・置く'],
  chat: ['KeyT', 'チャット'],
  menu: ['KeyR', 'アクションメニュー'],
  help: ['KeyH', '操作ガイド'],
  cycleView: ['KeyV', '視点切替'],
  firstView: ['Digit1', '1人称視点'],
  secondView: ['Digit2', '2人称視点'],
  thirdView: ['Digit3', '3人称視点'],
  brow: ['KeyB', '透け眉'],
  photo: ['KeyP', '写真モード'],
  photoAvatar: ['Alt', '写真で本人を移動']
};
// 設定画面での並び。controls にあって、ここにない操作は「その他」に並べる
export const KEY_GROUPS = [
  ['移動', ['forward', 'backward', 'left', 'right', 'sprint', 'sneak', 'jump']],
  ['姿勢', ['crouch', 'sit', 'prone']],
  ['操作', ['menu', 'inventory', 'carry', 'chat', 'help']],
  ['視点・写真', ['cycleView', 'firstView', 'secondView', 'thirdView', 'photo', 'photoAvatar']]
];
export const DEFAULT_BINDINGS = Object.fromEntries(Object.entries(controls).map(([action, [key]]) => [action, key]));
// 割り当ての保存と重複の解消は metaroom の createKeyBindings が行う
export { bindableKey, keyLabel, matchesBinding } from 'metaroom/input/key-bindings.js';
export const keyOptions = KEY_OPTIONS;

// 画面上のキー表記（data-binding・data-shortcut）を今の割り当てに合わせる
export const bindingLabel = (action) => keyLabel(bindings[action]);
export function updateKeyHints() {
  for (const hint of document.querySelectorAll('[data-binding]')) hint.textContent = bindingLabel(hint.dataset.binding);
  for (const button of document.querySelectorAll('[data-shortcut]')) {
    button.title = button.dataset.shortcutLabel + ' [' + bindingLabel(button.dataset.shortcut) + ']';
  }
  setStandKeyHint(keyLabel(bindings.sit));
}
const keyBindings = createKeyBindings({
  defaults: DEFAULT_BINDINGS,
  load: () => loadPref('key-bindings', {}, (v) => v !== null && !Array.isArray(v)),
  save: (value) => savePref('key-bindings', value),
  onChange: () => updateKeyHints()
});
// 同じオブジェクトを書き換えるため、読み込んだ側は常に最新の割り当てを読める
export const bindings = keyBindings.bindings;
export function setBinding(action, key) {
  return keyBindings.setBinding(action, key);
}
export function resetBindings() {
  keyBindings.resetBindings();
}
