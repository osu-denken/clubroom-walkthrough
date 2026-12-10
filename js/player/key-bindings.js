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
// 割り当てられるキー。左右の Ctrl などは区別しない
export const keyOptions = [
  'Control',
  'Shift',
  'Alt',
  'Space',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => 'Key' + letter),
  ...'1234567890'.split('').map((digit) => 'Digit' + digit)
];
export const keyLabel = (code) => (code === 'Control' ? 'Ctrl' : code.replace(/^(Key|Digit)/, ''));
export const matchesBinding = (code, binding) =>
  code === binding || code === binding + 'Left' || code === binding + 'Right';
// 押されたキーを、割り当てに使う名前へ直す。使えないキーは null
export function bindableKey(code) {
  const key = code.replace(/(Left|Right)$/, '');
  return keyOptions.includes(key) ? key : null;
}

// 保存した割り当てを読み込む。使えないキーや重複は、初期キーか空いているキーに置き換える
function loadBindings() {
  const saved = loadPref('key-bindings', {}, (v) => v !== null && !Array.isArray(v));
  const assigned = {};
  const used = () => Object.values(assigned);
  for (const action of Object.keys(DEFAULT_BINDINGS)) {
    if (keyOptions.includes(saved[action]) && !used().includes(saved[action])) assigned[action] = saved[action];
  }
  for (const action of Object.keys(DEFAULT_BINDINGS)) {
    assigned[action] ??= [DEFAULT_BINDINGS[action], ...keyOptions].find((code) => !used().includes(code));
  }
  return assigned;
}
export let bindings = loadBindings();

// 画面上のキー表記（data-binding・data-shortcut）を今の割り当てに合わせる
export const bindingLabel = (action) => keyLabel(bindings[action]);
export function updateKeyHints() {
  for (const hint of document.querySelectorAll('[data-binding]')) hint.textContent = bindingLabel(hint.dataset.binding);
  for (const button of document.querySelectorAll('[data-shortcut]')) {
    button.title = button.dataset.shortcutLabel + ' [' + bindingLabel(button.dataset.shortcut) + ']';
  }
  setStandKeyHint(keyLabel(bindings.sit));
}
function saveBindings() {
  savePref('key-bindings', bindings);
  updateKeyHints();
}
// 操作にキーを割り当てる。ほかの操作に使っていたキーなら入れ替え、入れ替えた操作を返す
export function setBinding(action, key) {
  const other = Object.keys(bindings).find((name) => name !== action && bindings[name] === key);
  if (other) bindings[other] = bindings[action];
  bindings[action] = key;
  saveBindings();
  return other;
}
export function resetBindings() {
  bindings = { ...DEFAULT_BINDINGS };
  saveBindings();
}
