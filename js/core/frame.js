// 画面の枠（metaroom の createFrame）。ほかのモジュールが要素を探す前に作るため、script.js の最初に読み込む
import { createFrame } from 'metaroom/ui/frame.js';

const template = (id) => document.getElementById(id).content.cloneNode(true);
export const frame = createFrame({
  title: '電研部室',
  help: template('help-content'),
  // ポインターロック中（視点の操作中）は上部のバーを出さない
  autoHide: () => !document.pointerLockElement
});
frame.toolbar.append(template('toolbar-items'));
frame.addButton({
  area: 'toolbarEnd',
  id: 'btn-toggle-help',
  label: '操作',
  shortcut: 'help',
  onClick: () => frame.toggleHelp()
});
// 画面中央の下寄り：近くで実行できる操作（調べる・拾う・座る）と「立つ」
frame.addButton({ area: 'action', id: 'btn-sit', className: 'hidden' });
frame.addButton({ area: 'action', id: 'btn-sit-sub', className: 'hidden' });
// 右下：メニュー・写真モード・視点切替
frame.addButton({
  area: 'view',
  id: 'btn-action-menu',
  label: 'メニュー',
  shortcut: 'menu',
  shortcutLabel: 'アクションメニュー'
});
frame.addButton({ area: 'view', id: 'btn-photo', label: '写真', shortcut: 'photo', shortcutLabel: '写真モード' });
frame.addButton({
  area: 'view',
  id: 'btn-view',
  label: '視点：3人称',
  shortcut: 'cycleView',
  shortcutLabel: '視点切替'
});
