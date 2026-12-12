import { createJoystick, createKeyboardInput, createPinchZoom } from 'metaroom';
import { host } from '../core/plugin-host.js';
import { createKeyboardLock, createLookInput, createTouchUi } from 'metaroom/input/look.js';
import { cancelFurnitureCarry } from '../room/furniture.js';
import { DEBUG, VIEW, createElement, showToast } from '../core/util.js';
import { debugPickAvatar } from '../core/debug.js';
import { renderer } from '../core/scene.js';
import {
  applyZoom,
  camPitch,
  camYaw,
  cycleViewMode,
  setCamPitch,
  setCamYaw,
  setViewMode,
  toggleBrowOverlay,
  viewMode
} from './camera.js';
import { isProne, isUsingDoor, startJump, toggleDeepCrouch, toggleProne } from './movement.js';
import { toggleFloorSit, toggleSitKey } from './sitting.js';
import { hideInspect, runAction, uiModal, toggleFurnitureCarry } from '../room/interact.js';
import {
  closeMonitor,
  fullscreenByPage,
  monitorFullscreen,
  monitorOpen,
  setMonitorFullscreen
} from '../room/monitor.js';
import { photoMode, togglePhotoMode } from './photo.js';
import { buildState, handlePcSelectionKey, pcSelectionOpen } from '../room/pc-station.js';
import { startSwing } from '../avatar/pose.js';
import { moveRadialCursor, radial, radialBack, toggleRadialMenu } from './radial-menu.js';
import { openChat } from '../core/chat-overlay.js';
import { closeDialog, isDialogOpen } from './dialog.js';
import { toggleInventory } from './inventory.js';
import { bindings, controls, matchesBinding } from './key-bindings.js';

// ==========================================
// 4. 入力（キーボード・マウス・タッチ）
// ==========================================
// 押下中のキーと二度押しの走行は metaroom の createKeyboardInput が扱う。
// 1人称は前（W・↑）だけ、2人称・3人称は体が進む向きへ回るため、どの方向のキーでも走れる
const keyboard = createKeyboardInput({
  bindings,
  canPress: () => !pcSelectionOpen && !(uiModal && !photoMode),
  sprintTapActions: () => (viewMode === VIEW.FIRST ? ['forward'] : ['forward', 'backward', 'left', 'right']),
  preventDefault: (e) => !photoMode && matchesBinding(e.code, bindings.sprint)
});
export const keys = keyboard.keys;
export const isSprintHeld = () => keyboard.state.sprintHeld;
export function setSprintHeld(v) {
  return (keyboard.state.sprintHeld = v);
}
const isTyping = keyboard.isTyping;
// 写真モードで Alt を押している間は、移動キーで本人を動かす。
// Alt を離したときにブラウザのメニューへ移らないよう、既定の動作を止める
['keydown', 'keyup'].forEach((ev) =>
  window.addEventListener(ev, (e) => {
    if (e.key === 'Alt' && photoMode) e.preventDefault();
  })
);
// ダイアログを開くと keyup が届かず、押したままの扱いになるため、すべて離した扱いにする
export const releaseKeys = () => keyboard.releaseKeys();
const arrowKeys = keyboard.arrowKeys;
const movementKeys = keyboard.movementKeys;
export const isMovementKey = (code) => keyboard.isMovementKey(code);
export const bindingHeld = (action) => keyboard.bindingHeld(action);
export const movementKeyHeld = (action) => keyboard.movementKeyHeld(action);
export const sneakKeyHeld = () => bindingHeld('sneak');
export const sprintKeyHeld = () => bindingHeld('sprint');

// 全画面でキーボードを確保する（metaroom の createKeyboardLock）
const keyboardLock = createKeyboardLock();
export let gameKeyboardLocked = false;
const LOCK_MESSAGES = {
  locked: '全画面でキーボードを確保しました',
  unsupported: 'このブラウザでは Ctrl+W をゲームに割り当てられません',
  failed: 'キーボードを確保できませんでした。走るキーは Q などに変更できます'
};
export async function toggleGameFullscreen() {
  const codes = Object.keys(arrowKeys).flatMap(movementKeys);
  const modifiers = ['Control', 'Shift', 'Alt'];
  const result = await keyboardLock.toggle(['KeyW', ...codes.filter((code) => !modifiers.includes(code))]);
  gameKeyboardLocked = keyboardLock.state.locked;
  if (LOCK_MESSAGES[result]) showToast(LOCK_MESSAGES[result]);
}
document.addEventListener('fullscreenchange', () => (gameKeyboardLocked = keyboardLock.state.locked));

// 視点の操作（metaroom の createLookInput）と、タッチ用の操作の表示（createTouchUi）
const canvas = renderer.domElement;
const lookBlocked = () => monitorOpen || pcSelectionOpen || radial.open;
const look = createLookInput({
  canvas,
  rotate: (dx, dy) => {
    setCamYaw(camYaw - dx);
    setCamPitch(camPitch + dy);
  },
  blocked: lookBlocked,
  isPinching: () => pinch.isPinching(),
  onAltClick: DEBUG ? debugPickAvatar : null,
  onClick: () => {
    if (!uiModal && !isProne() && !isUsingDoor() && buildState.phase === 'none') startSwing();
  },
  onLockChange: (locked) => {
    if (locked) document.body.classList.remove('top-bar-visible');
    crosshair.style.display = locked && viewMode === VIEW.FIRST ? 'block' : 'none';
  }
});
// 設定画面の「操作」で変える視点の感度（倍率）と上下反転
export let lookSensitivity = look.state.sensitivity;
export let invertLookY = look.state.invertY;
export function setLookSensitivity(value) {
  look.setSensitivity(value);
  lookSensitivity = value;
}
export function toggleInvertLookY() {
  look.toggleInvertY();
  invertLookY = look.state.invertY;
}
const touchUi = createTouchUi();
export const TOUCH_UI_MODES = { auto: '自動', on: '常に表示', off: '表示しない' };
export let touchUiMode = touchUi.state.mode;
export function setTouchUiMode(mode) {
  touchUi.setMode(mode);
  touchUiMode = mode;
}
export const requestLookLock = look.requestLock;
const setFallbackCursor = look.hideCursor;
const prefersDragLook = look.prefersDrag;

const crosshair = createElement('div', 'crosshair');
document.body.appendChild(crosshair);
function isRoomClick(e) {
  return e.target === canvas || document.pointerLockElement === canvas || e.target.closest?.('#btn-sit');
}
window.addEventListener(
  'pointerdown',
  (e) => {
    if (e.button !== 2 || radial.open || monitorOpen || pcSelectionOpen || !isRoomClick(e)) return;
    e.preventDefault();
    runAction();
  },
  true
);
window.addEventListener(
  'contextmenu',
  (e) => {
    // 選択画面を開いた右クリックは、パーツ選択側に contextmenu が届くことがある。
    if (pcSelectionOpen || isRoomClick(e)) e.preventDefault();
  },
  true
);
const topBar = document.getElementById('top-bar');
window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    const showTopBar = document.pointerLockElement !== canvas && (e.clientY <= 56 || topBar.matches(':hover'));
    document.body.classList.toggle('top-bar-visible', showTopBar);
  }
  if (radial.open) moveRadialCursor(e);
});
window.addEventListener('pointerout', (e) => {
  if (e.pointerType === 'mouse' && !e.relatedTarget) document.body.classList.remove('top-bar-visible');
});
window.addEventListener('blur', () => document.body.classList.remove('top-bar-visible'));

// 2本指ピンチでズーム
const pinch = createPinchZoom(canvas, applyZoom, { onEnd: () => look.cancel() });

// バーチャルスティック（スマホ・タブレット用）
export const joyVec = createJoystick(
  document.getElementById('joystick-base'),
  document.getElementById('joystick-knob')
).vector;

document.getElementById('btn-touch-jump').addEventListener('click', startJump);
document.getElementById('btn-touch-sit').addEventListener('click', toggleSitKey);
const touchProne = document.getElementById('btn-touch-prone');
touchProne.addEventListener('click', toggleProne);
export function showTouchProne(active) {
  touchProne.setAttribute('aria-pressed', String(active));
  touchProne.textContent = active ? '起きる' : '横になる';
}
const touchCrouch = document.getElementById('btn-touch-crouch');
touchCrouch.addEventListener('click', toggleDeepCrouch);
export function showTouchCrouch(active) {
  const value = String(active);
  if (touchCrouch.getAttribute('aria-pressed') !== value) touchCrouch.setAttribute('aria-pressed', value);
}

// 操作ガイドトグル
export const helpCard = document.getElementById('help-card');
document.getElementById('btn-toggle-help').addEventListener('click', () => {
  helpCard.classList.toggle('hidden');
});

// キー操作（移動と長押し操作は毎フレーム keys を参照する）
// Esc は、いちばん手前に開いているものを1つだけ閉じる
function onEscape() {
  if (cancelFurnitureCarry()) return;
  if (radial.open) return radialBack();
  if (monitorOpen && monitorFullscreen && !fullscreenByPage) return setMonitorFullscreen(false);
  if (monitorOpen) return closeMonitor();
  if (photoMode) return togglePhotoMode();
  hideInspect();
}
// キーやゲームコントローラーから ID で呼ぶ操作（metaroom の command レジストリ）
const COMMANDS = {
  firstView: () => setViewMode(VIEW.FIRST),
  secondView: () => setViewMode(VIEW.SECOND),
  thirdView: () => setViewMode(VIEW.THIRD),
  cycleView: cycleViewMode,
  help: () => helpCard.classList.toggle('hidden'),
  prone: toggleProne,
  jump: startJump,
  photo: togglePhotoMode,
  menu: toggleRadialMenu,
  brow: toggleBrowOverlay,
  inventory: toggleInventory,
  carry: toggleFurnitureCarry,
  // チャットの入力欄を開く（chat-overlay.js）
  chat: openChat,
  sit: toggleFloorSit,
  crouch: toggleDeepCrouch
};
for (const [id, run] of Object.entries(COMMANDS)) host.registries.register('command', id, run);
const RADIAL_ACTIONS = ['menu', 'sit', 'crouch', 'jump', 'prone'];
window.addEventListener('keydown', (e) => {
  if (isDialogOpen()) {
    if (!e.repeat && isDialogOpen('inventory') && matchesBinding(e.code, bindings.inventory)) {
      e.preventDefault();
      closeDialog();
    }
    return;
  }
  if (pcSelectionOpen) {
    handlePcSelectionKey(e);
    return;
  }
  // 押しっぱなしによる繰り返し入力では、切り替え操作を連続で実行しない
  if (e.repeat) return;
  // 入力欄（デバッグパネルなど）で文字を打っているときは、部屋の操作をしない
  if (isTyping(e)) return;
  if (e.code === 'Escape') {
    setFallbackCursor(false);
    return onEscape();
  }
  if (uiModal && !photoMode) return;
  if (prefersDragLook && isMovementKey(e.code) && !radial.open) setFallbackCursor(true);
  controls.dispatch(e, (action) => !radial.open || RADIAL_ACTIONS.includes(action));
});
