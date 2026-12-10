import {
  availableAvatarParts,
  availableExpressions,
  getActiveExpression,
  setExpression,
  toggleAvatarPart
} from '../avatar/avatar-loader.js';
import { t } from '../core/i18n.js';
import { hooks } from '../core/plugin-host.js';
import { VIEW, createElement } from '../core/util.js';
import { renderer } from '../core/scene.js';
import { VIEW_LABELS, setViewMode, viewMode } from './camera.js';
import { gameKeyboardLocked, helpCard, isMovementKey, requestLookLock, toggleGameFullscreen } from './input.js';
import { toggleInventory } from './inventory.js';
import { movementState, SPEED_LEVELS, setSpeedLevel } from './movement.js';
import { DEG, emoteRegistry, emoteState, playEmote } from '../avatar/pose.js';
import { sitOnFloor, sitState, standUp } from './sitting.js';
import { canEditNearbyFurniture, editNearbyFurniture, uiModal } from '../room/interact.js';
import { monitorOpen } from '../room/monitor.js';
import { photoMode, togglePhotoMode } from './photo.js';
import { openSettings } from './settings.js';

// ==========================================
// 10. アクションメニュー（[R]: VRChat のような円形メニュー）
// マウスを動かした方向の項目が選ばれ、クリックで決定する。数字キーでも選べる。
// 中央（または右クリック・Esc・Backspace）で1つ前の階層へ戻り、最上位では閉じる
// ==========================================
const RADIAL_DEADZONE = 40; // 中央からこの距離（px）までは何も選ばない
const RADIAL_RADIUS = 150;
export const radial = { open: false, relock: false, path: [], items: [], hover: -1, cursor: { x: 0, y: 0 } };
const radialEl = createElement('div', '', { id: 'radial-menu', inert: true });
const radialHighlight = createElement('div', 'radial-highlight');
const radialItemsEl = createElement('div', 'radial-items');
const radialCenter = createElement('button', 'radial-center');
const radialCursor = createElement('div', 'radial-cursor');
radialEl.append(radialHighlight, radialItemsEl, radialCenter, radialCursor);
document.body.appendChild(radialEl);

// 階層ごとの項目。children は開くたびに作る（アバターや状態で中身が変わるため）
const RADIAL_ROOT = {
  label: 'メニュー',
  children: () => {
    const items = [];
    // 表情はモデルに表情（ブレンドシェイプ）があるときだけ出す。標準アバターにはない
    if (availableExpressions().length) {
      items.push({ label: '表情', icon: 'face-smile', children: expressionItems });
    }
    items.push(
      { label: t('emotes.menu'), icon: 'hand', children: emoteItems },
      { label: '速度', icon: 'person-running', children: speedItems },
      { label: '視点', icon: 'video', children: viewItems }
    );
    if (availableAvatarParts().length) {
      items.push({ label: 'アバター', icon: 'user-gear', children: avatarItems });
    }
    items.push(
      { label: 'ツール', icon: 'toolbox', children: toolItems },
      { label: '設定', icon: 'gear', run: openSettings, dialog: true }
    );
    // プラグインはフック menu:items で項目を追加・変更できる
    return hooks.applyFilters('menu:items', items);
  }
};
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

// 1ページに置ける項目の数（ページ送りの項目を含む）。数字キー1〜8で選べる
const RADIAL_PAGE_SIZE = 8;
// 項目が多い階層は、ページ送りの項目を含めて1ページ8個までに自動で分ける。
// 最初のページは「次のページ」、最後のページは「前のページ」、途中のページは両方を置く
function radialPages(count) {
  const pages = [];
  for (let start = 0; start < count; ) {
    const first = pages.length === 0;
    const rest = count - start;
    const size = rest <= RADIAL_PAGE_SIZE - (first ? 0 : 1) ? rest : RADIAL_PAGE_SIZE - (first ? 1 : 2);
    pages.push([start, start + size]);
    start += size;
  }
  return pages;
}
function radialPageItems(level) {
  const all = level.children();
  const pages = radialPages(all.length);
  if (pages.length <= 1) return { items: all, page: '' };
  const index = level.pageIndex || 0;
  const [start, end] = pages[index];
  const items = all.slice(start, end);
  const pageLevel = (i) => ({ label: level.label, children: level.children, pageIndex: i });
  if (index > 0) items.push({ label: '前のページ', icon: 'chevron-left', page: pageLevel(index - 1) });
  if (index + 1 < pages.length) items.push({ label: '次のページ', icon: 'chevron-right', page: pageLevel(index + 1) });
  return { items, page: `${index + 1} / ${pages.length}` };
}

function radialLevel() {
  return radial.path[radial.path.length - 1];
}
function renderRadial() {
  const level = radialLevel();
  radial.cursor = { x: 0, y: 0 };
  radialCursor.style.transform = 'translate(-50%, -50%)';
  const { items, page } = radialPageItems(level);
  radial.items = items;
  radial.hover = -1;
  const span = 360 / radial.items.length;
  radialItemsEl.replaceChildren(
    ...radial.items.map((item, i) => {
      // 上を0°として時計回りに並べる
      const rad = i * span * DEG;
      const el = createElement('button', 'radial-item', {
        innerHTML: `<i class="radial-icon fa-solid fa-${item.icon || 'circle'}" aria-hidden="true"></i><span>${item.label}</span><kbd class="key-cap">${i + 1}</kbd>`
      });
      el.classList.toggle('is-active', Boolean(item.active));
      el.classList.toggle('is-disabled', Boolean(item.disabled));
      el.style.left = `${50 + 34 * Math.sin(rad)}%`;
      el.style.top = `${50 - 34 * Math.cos(rad)}%`;
      el.addEventListener('pointerenter', () => setRadialHover(i));
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        chooseRadialItem(i);
      });
      return el;
    })
  );
  const backLabel = radial.path.length > 1 ? '戻る' : '閉じる';
  radialCenter.textContent = page ? backLabel + '\n' + page : backLabel;
  radialCenter.title = page ? level.label + ' ' + page : level.label;
  setRadialHover(-1);
}
function setRadialHover(i) {
  radial.hover = i;
  [...radialItemsEl.children].forEach((el, j) => el.classList.toggle('is-hover', j === i));
  radialHighlight.style.display = i < 0 ? 'none' : 'block';
  if (i < 0) return;
  const span = 360 / radial.items.length;
  radialHighlight.style.setProperty('--from', `${i * span - span / 2}deg`);
  radialHighlight.style.setProperty('--span', `${span}deg`);
}

// 開いている間はポインターロックを外す（Esc でロック解除ではなくメニューの「戻る」になるように）。
// 閉じるときに元の状態へ戻す
function openRadialMenu() {
  if (uiModal || photoMode || monitorOpen) return;
  radial.relock = document.pointerLockElement === renderer.domElement;
  if (radial.relock) document.exitPointerLock();
  radial.open = true;
  radial.path = [RADIAL_ROOT];
  renderRadial();
  radialEl.inert = false;
  radialEl.classList.add('is-open');
  document.body.classList.add('radial-open');
}
function closeRadialMenu(relock = true) {
  radial.open = false;
  radialEl.inert = true;
  radialEl.classList.remove('is-open');
  document.body.classList.remove('radial-open');
  if (relock && radial.relock) void requestLookLock();
  radial.relock = false;
}
export function toggleRadialMenu() {
  if (radial.open) closeRadialMenu();
  else openRadialMenu();
}
export function radialBack() {
  if (radial.path.length <= 1) return closeRadialMenu();
  radial.path.pop();
  renderRadial();
}
function chooseRadialItem(i) {
  const item = radial.items[i];
  if (!item || item.disabled) return;
  if (item.children || item.page) {
    radial.path.push(item.page || item);
    renderRadial();
    return;
  }
  closeRadialMenu(!item.dialog);
  item.run();
}

// メニューの中心からのマウスの方向で、選ぶ項目を決める
export function moveRadialCursor(e) {
  if (e.pointerType !== 'mouse') return;
  const rect = radialItemsEl.getBoundingClientRect();
  radial.cursor.x = e.clientX - (rect.left + rect.width / 2);
  radial.cursor.y = e.clientY - (rect.top + rect.height / 2);
  const len = Math.hypot(radial.cursor.x, radial.cursor.y);
  if (len > RADIAL_RADIUS) {
    radial.cursor.x *= RADIAL_RADIUS / len;
    radial.cursor.y *= RADIAL_RADIUS / len;
  }
  radialCursor.style.transform = `translate(calc(-50% + ${radial.cursor.x}px), calc(-50% + ${radial.cursor.y}px))`;
  if (len < RADIAL_DEADZONE) return setRadialHover(-1);
  const angle = (Math.atan2(radial.cursor.x, -radial.cursor.y) / DEG + 360) % 360;
  const span = 360 / radial.items.length;
  setRadialHover(Math.round(angle / span) % radial.items.length);
}

// 項目の上でなくても、選んでいる方向の項目をクリックで決定する
radialEl.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.target.closest('.radial-item, .radial-center')) return;
  e.preventDefault();
  if (radial.hover >= 0) chooseRadialItem(radial.hover);
  else closeRadialMenu();
});
radialEl.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  radialBack();
});
radialCenter.addEventListener('click', (e) => {
  e.stopPropagation();
  radialBack();
});
['pointerdown', 'touchstart'].forEach((ev) => radialEl.addEventListener(ev, (e) => e.stopPropagation()));
document.getElementById('btn-action-menu').addEventListener('click', toggleRadialMenu);

// 開いている間は、数字キーで項目を選び、Backspace で戻る（視点切替の数字キーより先に処理する）
window.addEventListener(
  'keydown',
  (e) => {
    if (e.repeat || !radial.open || isMovementKey(e.code)) return;
    if (e.code === 'Backspace') {
      e.stopImmediatePropagation();
      radialBack();
      return;
    }
    const match = /^Digit([1-8])$/.exec(e.code);
    if (!match) return;
    e.stopImmediatePropagation();
    chooseRadialItem(Number(match[1]) - 1);
  },
  true
);
