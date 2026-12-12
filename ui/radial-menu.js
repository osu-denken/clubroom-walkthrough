import {
  availableAvatarParts,
  availableExpressions,
  getActiveExpression,
  setExpression,
  toggleAvatarPart
} from '../avatar/avatar-loader.js';
import { createRadialMenu } from 'metaroom/ui/radial-menu.js';
import { menuRoot } from 'metaroom/ui/menu-tree.js';
import { t } from '../app.js';
import { hooks, host } from '../app.js';
import { VIEW } from '../util.js';
import { renderer } from '../player/player.js';
import { VIEW_LABELS, setViewMode, viewMode } from '../player/camera.js';
import { gameKeyboardLocked, helpCard, isMovementKey, requestLookLock, toggleGameFullscreen } from '../player/input.js';
import { toggleInventory } from '../plugins/collect/inventory.js';
import { movementState, SPEED_LEVELS, setSpeedLevel } from '../player/movement.js';
import { emoteRegistry, emoteState, playEmote } from '../avatar/pose.js';
import { sitOnFloor, sitState, standUp } from '../player/sitting.js';
import { canEditNearbyFurniture, editNearbyFurniture, uiModal } from '../player/interact.js';
import { monitorOpen } from '../plugins/monitor/monitor.js';
import { photoMode, togglePhotoMode } from '../player/photo.js';
import { openSettings } from './settings.js';

// ==========================================
// 10. アクションメニュー（[R]: VRChat のような円形メニュー）
// マウスを動かした方向の項目が選ばれ、クリックで決定する。数字キーでも選べる。
// 中央（または右クリック・Esc・Backspace）で1つ前の階層へ戻り、最上位では閉じる
// ==========================================
// 階層ごとの項目は metaroom の host.menu に登録する（root が最上位）。children は開くたびに作る
host.menu.add('root', () => [
  // 表情はモデルに表情（ブレンドシェイプ）があるときだけ出す。標準アバターにはない
  {
    label: '表情',
    icon: 'face-smile',
    order: 10,
    visible: () => availableExpressions().length > 0,
    children: expressionItems
  },
  { label: t('emotes.menu'), icon: 'hand', order: 20, children: emoteItems },
  { label: '速度', icon: 'person-running', order: 30, children: speedItems },
  { label: '視点', icon: 'video', order: 40, children: viewItems },
  {
    label: 'アバター',
    icon: 'user-gear',
    order: 50,
    visible: () => availableAvatarParts().length > 0,
    children: avatarItems
  },
  { label: 'ツール', icon: 'toolbox', order: 60, menu: 'tools', children: toolItems },
  { label: '設定', icon: 'gear', order: 90, run: openSettings, dialog: true }
]);
// メニューのアイコン（Font Awesome の名前から fa- を除いたもの）
const EXPRESSION_ICONS = {
  joy: 'face-laugh-beam',
  angry: 'face-angry',
  sad: 'face-sad-tear',
  surprised: 'face-surprise',
  wink: 'face-grin-wink',
  blink: 'face-tired',
  jito: 'face-rolling-eyes'
};
const SPEED_ICONS = [
  'person-walking',
  'person-walking',
  'person-walking-arrow-right',
  'person-running',
  'person-running'
];
const VIEW_ICONS = { [VIEW.FIRST]: 'eye', [VIEW.SECOND]: 'user', [VIEW.THIRD]: 'street-view' };
function expressionItems() {
  const active = getActiveExpression();
  const list = availableExpressions().map(({ id, label }) => ({
    label,
    icon: EXPRESSION_ICONS[id],
    active: id === active,
    run: () => setExpression(id)
  }));
  if (active) list.push({ label: '元に戻す', icon: 'rotate-left', run: () => setExpression(active) });
  return list;
}
function emoteItems() {
  return emoteRegistry.entries().map(([id, e]) => ({
    label: e.label,
    icon: e.icon,
    active: emoteState.id === id,
    run: () => playEmote(id)
  }));
}
function speedItems() {
  return SPEED_LEVELS.map((level, i) => ({
    label: level.label,
    icon: SPEED_ICONS[i],
    active: movementState.speedLevel === i,
    run: () => setSpeedLevel(i)
  }));
}
function viewItems() {
  return [
    ...[VIEW.FIRST, VIEW.SECOND, VIEW.THIRD].map((mode) => ({
      label: VIEW_LABELS[mode],
      icon: VIEW_ICONS[mode],
      active: viewMode === mode,
      run: () => setViewMode(mode)
    })),
    { label: '写真モード', icon: 'camera', run: togglePhotoMode }
  ];
}
function avatarItems() {
  return [{ label: 'パーツ表示', icon: 'hat-cowboy', children: avatarPartItems }];
}
function avatarPartItems() {
  return availableAvatarParts().map((part) => ({
    label: part.label,
    icon: part.visible ? 'eye' : 'eye-slash',
    active: part.visible,
    run: () => toggleAvatarPart(part.index)
  }));
}
function toolItems() {
  return [
    // メニューからはその場の床に座る（椅子には右クリックで座る）
    {
      label: sitState.active ? '立つ' : '座る',
      icon: 'chair',
      run: () => (sitState.active ? standUp() : sitOnFloor())
    },
    {
      label: '家具配置',
      icon: 'couch',
      disabled: !canEditNearbyFurniture(),
      run: editNearbyFurniture,
      dialog: true
    },
    { label: 'インベントリ', icon: 'box', run: toggleInventory, dialog: true },
    { label: '操作ガイド', icon: 'circle-question', run: () => helpCard.classList.toggle('hidden') },
    {
      label: gameKeyboardLocked ? '全画面を終了' : '全画面（Ctrl対応）',
      icon: gameKeyboardLocked ? 'compress' : 'expand',
      run: toggleGameFullscreen,
      dialog: true
    }
  ];
}

// 表示と操作は metaroom の createRadialMenu が行う。ここでは部室の項目と開ける条件を渡す
const menu = createRadialMenu({
  // プラグインは host.menu.add か、フック menu:items で項目を追加・変更できる
  root: menuRoot(host.menu, { label: 'メニュー', hooks }),
  canOpen: () => !uiModal && !photoMode && !monitorOpen,
  // 開いている間はポインターロックを外す（Esc でロック解除ではなくメニューの「戻る」になるように）
  onOpen() {
    const locked = document.pointerLockElement === renderer.domElement;
    if (locked) document.exitPointerLock();
    return locked;
  },
  onClose: (relock) => {
    if (relock) void requestLookLock();
  },
  isMovementKey: (code) => isMovementKey(code),
  t
});
export const radial = menu.state;
export const toggleRadialMenu = menu.toggle;
export const radialBack = menu.back;
export const moveRadialCursor = menu.moveCursor;
document.getElementById('btn-action-menu').addEventListener('click', toggleRadialMenu);
