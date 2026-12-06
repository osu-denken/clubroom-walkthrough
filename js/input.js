import * as THREE from 'three';
import { DEBUG, VIEW, createElement } from './util.js';
import { debugPickAvatar } from './debug.js';
import { renderer } from './scene.js';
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
import { startJump, toggleDeepCrouch } from './movement.js';
import { toggleFloorSit, toggleSitKey } from './sitting.js';
import { hideInspect, runAction } from './interact.js';
import { closeMonitor, fullscreenByPage, monitorFullscreen, monitorOpen, setMonitorFullscreen } from './monitor.js';
import { photoMode, togglePhotoMode } from './photo.js';
import { handlePcSelectionKey, pcSelectionOpen } from './pc-station.js';
import { moveRadialCursor, radial, radialBack, toggleRadialMenu } from './radial-menu.js';

// ==========================================
// 4. 入力（キーボード・マウス・タッチ）
// ==========================================
// 押下中のキー（移動入力用）。キーごとの操作は「キー操作」にまとめる
export const keys = {};
// 移動キーを素早く2回押すと、離すまで走る。
// 1人称は前（W・↑）だけ、2人称・3人称は体が進む向きへ回るため、どの方向のキーでも走れる
const DOUBLE_TAP_MS = 300;
const MOVE_KEYS = ['KeyW', 'ArrowUp', 'KeyA', 'ArrowLeft', 'KeyS', 'ArrowDown', 'KeyD', 'ArrowRight'];
const FORWARD_KEYS = ['KeyW', 'ArrowUp'];
const lastTap = {};
export let sprintHeld = false;
export function setSprintHeld(v) {
  return (sprintHeld = v);
}
const sprintKeys = () => (viewMode === VIEW.FIRST ? FORWARD_KEYS : MOVE_KEYS);
const isTyping = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
window.addEventListener('keydown', (e) => {
  if (pcSelectionOpen || isTyping(e)) return;
  keys[e.code] = true;
  if (sprintKeys().includes(e.code) && !e.repeat) {
    if (e.timeStamp - (lastTap[e.code] || -1e9) < DOUBLE_TAP_MS) sprintHeld = true;
    lastTap[e.code] = e.timeStamp;
  }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (!sprintKeys().some((k) => keys[k])) sprintHeld = false;
});
// 写真モードで Alt を押している間は、移動キーで本人を動かす。
// Alt を離したときにブラウザのメニューへ移らないよう、既定の動作を止める
['keydown', 'keyup'].forEach((ev) =>
  window.addEventListener(ev, (e) => {
    if (e.key === 'Alt' && photoMode) e.preventDefault();
  })
);
// ウィンドウから離れると keyup が届かず、押したままの扱いになって勝手に動くため、すべて離した扱いにする
window.addEventListener('blur', () => {
  for (const code in keys) keys[code] = false;
  sprintHeld = false;
});
export function altHeld() {
  return !!(keys['AltLeft'] || keys['AltRight']);
}
export function crouchKeyHeld() {
  return !!(keys['ShiftLeft'] || keys['ShiftRight']);
}

// マウスドラッグ＆ポインターロック視点操作
const LOOK_SENSITIVITY_LOCKED = 0.003; // ポインターロック中（1 px あたりのラジアン）
const LOOK_SENSITIVITY_DRAG = 0.0055; // ドラッグ・タッチ操作中
const PITCH_MIN = -1.15; // 見上げる限度
const PITCH_MAX = 1.25; // 見下ろす限度
function rotateLook(dx, dy, sensitivity) {
  setCamYaw(camYaw - dx * sensitivity);
  setCamPitch(THREE.MathUtils.clamp(camPitch + dy * sensitivity, PITCH_MIN, PITCH_MAX));
}
let isDraggingLook = false;
let lastPointerX = 0;
let lastPointerY = 0;

let pointerDownX = 0;
let pointerDownY = 0;
renderer.domElement.addEventListener('pointerdown', (e) => {
  if (monitorOpen || pcSelectionOpen) return;
  isDraggingLook = true;
  lastPointerX = pointerDownX = e.clientX;
  lastPointerY = pointerDownY = e.clientY;
});

// マウス操作モード: 画面をクリック（ドラッグせずに離す）するとカーソルを隠して視点を動かせる。
// ESC キーで解除される（ブラウザ標準の動作）
const crosshair = createElement('div', 'crosshair');
document.body.appendChild(crosshair);
renderer.domElement.addEventListener('pointerup', (e) => {
  if (monitorOpen || pcSelectionOpen) return;
  if (DEBUG && e.altKey) {
    debugPickAvatar(e);
    return;
  }
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 5) return;
  if (document.pointerLockElement !== renderer.domElement && renderer.domElement.requestPointerLock) {
    const req = renderer.domElement.requestPointerLock();
    if (req && req.catch) req.catch(() => {});
  }
});
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  const allowLook = !monitorOpen && !pcSelectionOpen;
  if (locked && !allowLook) document.exitPointerLock();
  crosshair.style.display = locked && allowLook && viewMode === VIEW.FIRST ? 'block' : 'none';
  isDraggingLook = false;
});
window.addEventListener('pointermove', (e) => {
  if (monitorOpen || pcSelectionOpen) {
    isDraggingLook = false;
    return;
  }
  // 円形メニューを開いている間は、マウスの動きで項目を選ぶ
  if (radial.open) {
    moveRadialCursor(e);
    return;
  }
  if (document.pointerLockElement === renderer.domElement) {
    rotateLook(e.movementX, e.movementY, LOOK_SENSITIVITY_LOCKED);
    return;
  }
  if (!isDraggingLook) return;
  rotateLook(e.clientX - lastPointerX, e.clientY - lastPointerY, LOOK_SENSITIVITY_DRAG);
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
});
window.addEventListener('pointerup', () => {
  isDraggingLook = false;
});

// 2本指ピンチでズーム
let pinchStartDist = 0;
const touchDistance = (touches) =>
  Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
renderer.domElement.addEventListener(
  'touchstart',
  (e) => {
    if (e.touches.length === 2) {
      pinchStartDist = touchDistance(e.touches);
      isDraggingLook = false;
    }
  },
  { passive: true }
);
renderer.domElement.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length !== 2 || pinchStartDist <= 0) return;
    const d = touchDistance(e.touches);
    applyZoom(pinchStartDist / d);
    pinchStartDist = d;
    isDraggingLook = false;
  },
  { passive: true }
);
renderer.domElement.addEventListener(
  'touchend',
  () => {
    pinchStartDist = 0;
  },
  { passive: true }
);

// バーチャルスティック（スマホ・タブレット用）
const joyBase = document.getElementById('joystick-base');
const joyKnob = document.getElementById('joystick-knob');
export let joyVec = { x: 0, y: 0 };
let joyTouchId = null;

function updateJoystick(clientX, clientY) {
  const rect = joyBase.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = rect.width * 0.36;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) {
    dx = (dx / dist) * maxR;
    dy = (dy / dist) * maxR;
  }
  joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  joyVec.x = dx / maxR;
  joyVec.y = dy / maxR;
}

joyBase.addEventListener(
  'touchstart',
  (e) => {
    e.stopPropagation();
    const t = e.changedTouches[0];
    joyTouchId = t.identifier;
    updateJoystick(t.clientX, t.clientY);
  },
  { passive: true }
);

joyBase.addEventListener(
  'touchmove',
  (e) => {
    e.stopPropagation();
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) {
        updateJoystick(t.clientX, t.clientY);
      }
    }
  },
  { passive: true }
);

const resetJoystick = (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === joyTouchId) {
      joyTouchId = null;
      joyVec = { x: 0, y: 0 };
      joyKnob.style.transform = 'translate(0px, 0px)';
    }
  }
};
joyBase.addEventListener('touchend', resetJoystick);
joyBase.addEventListener('touchcancel', resetJoystick);

// 操作ガイドトグル
export const helpCard = document.getElementById('help-card');
document.getElementById('btn-toggle-help').addEventListener('click', () => {
  helpCard.classList.toggle('hidden');
});

// キー操作（移動の WASD・矢印・Shift は animate() で keys を参照する）
// Esc は、いちばん手前に開いているものを1つだけ閉じる
function onEscape() {
  if (radial.open) return radialBack();
  if (monitorOpen && monitorFullscreen && !fullscreenByPage) return setMonitorFullscreen(false);
  if (monitorOpen) return closeMonitor();
  if (photoMode) return togglePhotoMode();
  hideInspect();
}
const KEY_ACTIONS = {
  Digit1: () => setViewMode(VIEW.FIRST),
  Digit2: () => setViewMode(VIEW.SECOND),
  Digit3: () => setViewMode(VIEW.THIRD),
  KeyV: cycleViewMode,
  KeyH: () => helpCard.classList.toggle('hidden'),
  KeyE: runAction,
  KeyC: toggleSitKey,
  KeyX: toggleFloorSit,
  Space: startJump,
  ControlLeft: toggleDeepCrouch,
  ControlRight: toggleDeepCrouch,
  KeyP: togglePhotoMode,
  KeyR: toggleRadialMenu,
  KeyB: toggleBrowOverlay,
  Escape: onEscape
};
window.addEventListener('keydown', (e) => {
  if (pcSelectionOpen) {
    handlePcSelectionKey(e);
    return;
  }
  // 押しっぱなしによる繰り返し入力では、切り替え操作を連続で実行しない
  if (e.repeat) return;
  // 入力欄（デバッグパネルなど）で文字を打っているときは、部屋の操作をしない
  if (isTyping(e)) return;
  // Space でフォーカス中のボタンが押されたり、ページがスクロールしたりしないようにする
  if (e.code === 'Space') e.preventDefault();
  const action = KEY_ACTIONS[e.code];
  if (action) action();
});
