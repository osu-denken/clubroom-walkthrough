import { loadPref, savePref } from '../core/prefs.js';
import { cancelFurnitureCarry } from '../room/furniture.js';
import { whiteboardTex } from '../../structure/room.js';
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
import {
  hideInspect,
  inventoryEntries,
  runAction,
  setStandKeyHint,
  setUiModal,
  uiModal,
  toggleFurnitureCarry
} from '../room/interact.js';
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

// ==========================================
// 4. 入力（キーボード・マウス・タッチ）
// ==========================================
// 押下中のキー（移動入力用）。キーごとの操作は「キー操作」にまとめる
export const keys = {};
// 移動キーを素早く2回押すと、離すまで走る。
// 1人称は前（W・↑）だけ、2人称・3人称は体が進む向きへ回るため、どの方向のキーでも走れる
const DOUBLE_TAP_MS = 300;
const lastTap = {};
export let sprintHeld = false;
export function setSprintHeld(v) {
  return (sprintHeld = v);
}
const isTyping = (e) => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable;
window.addEventListener('keydown', (e) => {
  if (pcSelectionOpen || (uiModal && !photoMode) || isTyping(e)) return;
  if (isMovementKey(e.code) || e.code === 'Space' || (!photoMode && matchesBinding(e.code, bindings.sprint))) {
    e.preventDefault();
  }
  keys[e.code] = true;
  if (isSprintTapKey(e.code) && !e.repeat) {
    if (e.timeStamp - (lastTap[e.code] || -1e9) < DOUBLE_TAP_MS) sprintHeld = true;
    lastTap[e.code] = e.timeStamp;
  }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (!Object.keys(keys).some((code) => keys[code] && isSprintTapKey(code))) sprintHeld = false;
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
const controls = {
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
const DEFAULT_BINDINGS = Object.fromEntries(Object.entries(controls).map(([action, [key]]) => [action, key]));
const BINDINGS_KEY = 'clubroom-walkthrough:key-bindings';
const keyOptions = [
  'Control',
  'Shift',
  'Alt',
  'Space',
  ...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('').map((letter) => 'Key' + letter),
  ...'1234567890'.split('').map((digit) => 'Digit' + digit)
];
const keyLabel = (code) => (code === 'Control' ? 'Ctrl' : code.replace(/^(Key|Digit)/, ''));
const matchesBinding = (code, binding) => code === binding || code === binding + 'Left' || code === binding + 'Right';
const arrowKeys = { forward: 'ArrowUp', backward: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight' };
const movementKeys = (action) => [bindings[action], arrowKeys[action]];
const matchesMovement = (code, actions) =>
  actions.some((action) => movementKeys(action).some((key) => matchesBinding(code, key)));
export const isMovementKey = (code) => matchesMovement(code, Object.keys(arrowKeys));
const isSprintTapKey = (code) => (viewMode === VIEW.FIRST ? matchesMovement(code, ['forward']) : isMovementKey(code));
let bindings = { ...DEFAULT_BINDINGS };
try {
  const saved = JSON.parse(localStorage.getItem(BINDINGS_KEY)) || {};
  const actions = Object.keys(bindings);
  const assigned = {};
  for (const action of actions) {
    if (keyOptions.includes(saved[action]) && !Object.values(assigned).includes(saved[action])) {
      assigned[action] = saved[action];
    }
  }
  for (const action of actions) {
    assigned[action] ??= [DEFAULT_BINDINGS[action], ...keyOptions].find(
      (code) => !Object.values(assigned).includes(code)
    );
  }
  bindings = assigned;
} catch {}
export function bindingHeld(action) {
  const binding = bindings[action];
  return Boolean(keys[binding] || keys[binding + 'Left'] || keys[binding + 'Right']);
}
export const movementKeyHeld = (action) => bindingHeld(action) || Boolean(keys[arrowKeys[action]]);
export const sneakKeyHeld = () => bindingHeld('sneak');
export const sprintKeyHeld = () => bindingHeld('sprint');

export let gameKeyboardLocked = false;
export async function toggleGameFullscreen() {
  const keyboard = navigator.keyboard;
  try {
    if (gameKeyboardLocked && document.fullscreenElement) {
      await document.exitFullscreen();
      return;
    }
    if (!keyboard?.lock || !document.documentElement.requestFullscreen) {
      showToast('このブラウザでは Ctrl+W をゲームに割り当てられません');
      return;
    }
    if (!document.fullscreenElement) await document.documentElement.requestFullscreen();
    const codes = Object.keys(arrowKeys).flatMap(movementKeys);
    const modifiers = ['Control', 'Shift', 'Alt'];
    await keyboard.lock([...new Set(['KeyW', ...codes.filter((code) => !modifiers.includes(code))])]);
    gameKeyboardLocked = document.fullscreenElement === document.documentElement;
    if (gameKeyboardLocked) showToast('全画面でキーボードを確保しました');
  } catch {
    showToast('キーボードを確保できませんでした。走るキーは Q などに変更できます');
  }
}
document.addEventListener('fullscreenchange', () => {
  if (!gameKeyboardLocked || document.fullscreenElement === document.documentElement) return;
  gameKeyboardLocked = false;
  navigator.keyboard?.unlock?.();
});

// マウスドラッグ＆ポインターロック視点操作
const LOOK_SENSITIVITY_LOCKED = 0.003; // ポインターロック中（1 px あたりのラジアン）
const LOOK_SENSITIVITY_DRAG = 0.0055; // ドラッグ・タッチ操作中
// 設定画面の「操作」で変える視点の感度（倍率）と上下反転
export let lookSensitivity = loadPref('look-sensitivity', 1, (v) => v >= 0.2 && v <= 3);
export let invertLookY = loadPref('invert-look-y', false);
export function setLookSensitivity(value) {
  lookSensitivity = value;
  savePref('look-sensitivity', value);
}
export function toggleInvertLookY() {
  invertLookY = !invertLookY;
  savePref('invert-look-y', invertLookY);
}
function rotateLook(dx, dy, sensitivity) {
  const scale = sensitivity * lookSensitivity;
  setCamYaw(camYaw - dx * scale);
  setCamPitch(camPitch + (invertLookY ? -dy : dy) * scale);
}
const canvas = renderer.domElement;
const hasTouch = navigator.maxTouchPoints > 0 || matchMedia('(any-pointer: coarse)').matches;
const prefersDragLook = navigator.maxTouchPoints > 1 && /iPad|Mac/i.test(navigator.platform);
document.body.classList.toggle('has-touch', hasTouch);
// タッチ用の操作（スティック・メニューボタンなど）は、最後に使った入力がタッチのときだけ出す。
// 設定で常に表示・常に非表示にも固定できる
export const TOUCH_UI_MODES = { auto: '自動', on: '常に表示', off: '表示しない' };
export let touchUiMode = loadPref('touch-ui', 'auto', (v) => v in TOUCH_UI_MODES);
let lastInputTouch = hasTouch;
function updateTouchUi() {
  const visible = touchUiMode === 'on' || (touchUiMode === 'auto' && lastInputTouch);
  document.body.classList.toggle('touch-ui', visible);
}
updateTouchUi();
window.addEventListener('keydown', (e) => {
  if (!e.isTrusted || !lastInputTouch) return;
  lastInputTouch = false;
  updateTouchUi();
});
window.addEventListener(
  'pointerdown',
  (e) => {
    if (e.pointerType !== 'touch' || lastInputTouch) return;
    lastInputTouch = true;
    updateTouchUi();
  },
  true
);
export function setTouchUiMode(mode) {
  touchUiMode = mode;
  savePref('touch-ui', mode);
  updateTouchUi();
}
let lookPointer = null;
let fallbackCursorHidden = false;

function setFallbackCursor(hidden) {
  fallbackCursorHidden = hidden;
  document.body.classList.toggle('look-cursor-hidden', hidden);
}
export async function requestLookLock() {
  if (prefersDragLook || !canvas.requestPointerLock) {
    setFallbackCursor(true);
    return;
  }
  try {
    await canvas.requestPointerLock();
  } catch {
    setFallbackCursor(true);
  }
}
document.addEventListener('pointerlockerror', () => setFallbackCursor(true));
let lastPointerX = 0;
let lastPointerY = 0;

let pointerDownX = 0;
let pointerDownY = 0;
canvas.addEventListener('pointerdown', (e) => {
  if (monitorOpen || pcSelectionOpen || radial.open || lookPointer !== null || e.button !== 0) return;
  lookPointer = e.pointerId;
  lastPointerX = pointerDownX = e.clientX;
  lastPointerY = pointerDownY = e.clientY;
  if (document.pointerLockElement !== canvas) canvas.setPointerCapture(e.pointerId);
});

// マウスでクリックするとポインターロック。タッチや対応しない端末ではドラッグで視点を動かす
const crosshair = createElement('div', 'crosshair');
document.body.appendChild(crosshair);
canvas.addEventListener('pointerup', (e) => {
  if (e.pointerId !== lookPointer) return;
  lookPointer = null;
  if (monitorOpen || pcSelectionOpen || radial.open) return;
  if (DEBUG && e.altKey) {
    debugPickAvatar(e);
    return;
  }
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 5) return;
  if (document.pointerLockElement !== canvas) void requestLookLock();
  if (!uiModal && !isProne() && !isUsingDoor() && buildState.phase === 'none') startSwing();
});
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
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === canvas;
  const allowLook = !monitorOpen && !pcSelectionOpen && !radial.open;
  if (locked && !allowLook) document.exitPointerLock();
  if (locked) document.body.classList.remove('top-bar-visible');
  crosshair.style.display = locked && allowLook && viewMode === VIEW.FIRST ? 'block' : 'none';
  lookPointer = null;
  setFallbackCursor(false);
});
window.addEventListener('pointermove', (e) => {
  if (e.pointerType === 'mouse') {
    const showTopBar = document.pointerLockElement !== canvas && (e.clientY <= 56 || topBar.matches(':hover'));
    document.body.classList.toggle('top-bar-visible', showTopBar);
  }
  if (monitorOpen || pcSelectionOpen || radial.open) {
    lookPointer = null;
    if (fallbackCursorHidden) setFallbackCursor(false);
    if (radial.open) moveRadialCursor(e);
    return;
  }
  if (document.pointerLockElement === canvas && e.pointerType === 'mouse') {
    rotateLook(e.movementX, e.movementY, LOOK_SENSITIVITY_LOCKED);
    return;
  }
  if (lookPointer !== e.pointerId || pinchStartDist > 0) return;
  if (e.pointerType === 'mouse' && prefersDragLook) setFallbackCursor(true);
  rotateLook(e.clientX - lastPointerX, e.clientY - lastPointerY, LOOK_SENSITIVITY_DRAG);
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
});
window.addEventListener('pointerout', (e) => {
  if (e.pointerType === 'mouse' && !e.relatedTarget) {
    document.body.classList.remove('top-bar-visible');
  }
});
for (const event of ['pointercancel', 'lostpointercapture']) {
  canvas.addEventListener(event, (e) => {
    if (e.pointerId === lookPointer) lookPointer = null;
  });
}
window.addEventListener('blur', () => {
  lookPointer = null;
  setFallbackCursor(false);
  document.body.classList.remove('top-bar-visible');
});

// 2本指ピンチでズーム
let pinchStartDist = 0;
const touchDistance = (touches) =>
  Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
renderer.domElement.addEventListener(
  'touchstart',
  (e) => {
    if (e.targetTouches.length === 2) {
      pinchStartDist = touchDistance(e.targetTouches);
    }
  },
  { passive: true }
);
renderer.domElement.addEventListener(
  'touchmove',
  (e) => {
    if (e.targetTouches.length !== 2 || pinchStartDist <= 0) return;
    const d = touchDistance(e.targetTouches);
    if (d <= 0) return;
    applyZoom(pinchStartDist / d);
    pinchStartDist = d;
  },
  { passive: true }
);
for (const event of ['touchend', 'touchcancel']) {
  canvas.addEventListener(event, (e) => {
    if (e.targetTouches.length < 2) {
      pinchStartDist = 0;
      lookPointer = null;
    }
  });
}

// バーチャルスティック（スマホ・タブレット用）
const joyBase = document.getElementById('joystick-base');
const joyKnob = document.getElementById('joystick-knob');
export let joyVec = { x: 0, y: 0 };
let joyPointer = null;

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

joyBase.addEventListener('pointerdown', (e) => {
  if (joyPointer !== null || e.button !== 0) return;
  joyPointer = e.pointerId;
  joyBase.setPointerCapture(e.pointerId);
  updateJoystick(e.clientX, e.clientY);
});
joyBase.addEventListener('pointermove', (e) => {
  if (e.pointerId === joyPointer) updateJoystick(e.clientX, e.clientY);
});
function resetJoystick() {
  joyPointer = null;
  joyVec = { x: 0, y: 0 };
  joyKnob.style.transform = 'translate(0px, 0px)';
}
for (const event of ['pointerup', 'pointercancel', 'lostpointercapture']) {
  joyBase.addEventListener(event, (e) => {
    if (e.pointerId === joyPointer) resetJoystick();
  });
}
window.addEventListener('blur', resetJoystick);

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

const gameDialog = createElement('dialog', 'game-dialog');
gameDialog.setAttribute('aria-labelledby', 'game-dialog-title');
const dialogTitle = createElement('h2', '', { id: 'game-dialog-title' });
const dialogContent = createElement('div', 'game-dialog-content');
const dialogActions = createElement('div', 'game-dialog-actions');
const dialogClose = createElement('button', 'btn', { type: 'button', textContent: '閉じる' });
let dialogKind = '';
dialogClose.addEventListener('click', () => gameDialog.close());
gameDialog.addEventListener('close', () => {
  dialogKind = '';
  setUiModal(false);
});
gameDialog.append(dialogTitle, dialogContent, dialogActions);
document.body.appendChild(gameDialog);

export function openDialog(kind, title, content, confirm) {
  if (uiModal || radial.open || buildState.phase !== 'none') return false;
  dialogKind = kind;
  gameDialog.dataset.kind = kind;
  dialogClose.textContent = confirm ? 'キャンセル' : '閉じる';
  dialogActions.replaceChildren(dialogClose, ...(confirm ? [confirm] : []));
  dialogTitle.textContent = title;
  dialogContent.replaceChildren(content);
  if (document.pointerLockElement) document.exitPointerLock();
  for (const code in keys) keys[code] = false;
  sprintHeld = false;
  hideInspect();
  setUiModal(true);
  gameDialog.showModal();
  return true;
}
// 閉じるときの close イベントは後から届くため、続けて別のダイアログを開けるよう、ここで状態を戻す
export function closeDialog() {
  if (!gameDialog.open) return;
  gameDialog.close();
  dialogKind = '';
  setUiModal(false);
}
export function onDialogClose(listener) {
  gameDialog.addEventListener('close', listener, { once: true });
}

const whiteboardCanvas = whiteboardTex.image;
const whiteboardCtx = whiteboardCanvas.getContext('2d');
const whiteboardDefault = whiteboardCtx.getImageData(0, 0, whiteboardCanvas.width, whiteboardCanvas.height);
const WHITEBOARD_KEY = 'clubroom-walkthrough:whiteboard';
let whiteboardRevision = 0;
let whiteboardSnapshot = whiteboardCanvas.toDataURL('image/png');
export const readWhiteboard = () => whiteboardSnapshot;
export function applyWhiteboard(value) {
  whiteboardSnapshot = value;
  const revision = ++whiteboardRevision;
  const img = new Image();
  img.onload = () => {
    if (revision !== whiteboardRevision) return;
    if (img.width !== whiteboardCanvas.width || img.height !== whiteboardCanvas.height) return;
    whiteboardCtx.drawImage(img, 0, 0);
    whiteboardTex.needsUpdate = true;
    window.dispatchEvent(new Event('whiteboard-remote-update'));
  };
  img.src = value;
}
try {
  const saved = localStorage.getItem(WHITEBOARD_KEY);
  if (saved) {
    const img = new Image();
    img.onload = () => {
      if (whiteboardRevision !== 0) return;
      whiteboardCtx.drawImage(img, 0, 0, whiteboardCanvas.width, whiteboardCanvas.height);
      whiteboardTex.needsUpdate = true;
      whiteboardSnapshot = whiteboardCanvas.toDataURL('image/png');
    };
    img.src = saved;
  }
} catch {}
function saveWhiteboard() {
  whiteboardTex.needsUpdate = true;
  whiteboardSnapshot = whiteboardCanvas.toDataURL('image/png');
  try {
    localStorage.setItem(WHITEBOARD_KEY, whiteboardSnapshot);
  } catch {
    showToast('ホワイトボードの保存に失敗しました');
  }
}
export function openWhiteboard() {
  if (uiModal || radial.open || buildState.phase !== 'none') return;
  const panel = createElement('div', '');
  const toolbar = createElement('div', '');
  Object.assign(toolbar.style, {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    alignItems: 'center',
    marginBottom: '8px'
  });
  const canvas = document.createElement('canvas');
  canvas.width = whiteboardCanvas.width;
  canvas.height = whiteboardCanvas.height;
  Object.assign(canvas.style, {
    display: 'block',
    width: 'auto',
    height: 'auto',
    maxWidth: '100%',
    maxHeight: '48dvh',
    margin: 'auto',
    background: '#f8fafc',
    touchAction: 'none',
    cursor: 'crosshair',
    border: '1px solid #94a3b8'
  });
  canvas.setAttribute('aria-label', 'ホワイトボードの描画領域');
  const ctx = canvas.getContext('2d');
  ctx.drawImage(whiteboardCanvas, 0, 0);
  const sync = () => {
    whiteboardRevision++;
    whiteboardCtx.drawImage(canvas, 0, 0);
    whiteboardTex.needsUpdate = true;
  };
  const color = document.createElement('input');
  color.type = 'color';
  color.value = '#1e293b';
  color.setAttribute('aria-label', 'ペンの色');
  const size = document.createElement('select');
  size.setAttribute('aria-label', 'ペンの太さ');
  for (const [value, label] of [
    [2, '細'],
    [4, '中'],
    [8, '太'],
    [16, '極太']
  ]) {
    size.add(new Option(label, value));
  }
  size.value = '4';
  let erasing = false;
  const button = (label, fn) => {
    const b = createElement('button', 'btn', { type: 'button', textContent: label });
    b.addEventListener('click', fn);
    return b;
  };
  const eraser = button('消しゴム', () => {
    erasing = !erasing;
    eraser.textContent = erasing ? 'ペンに戻す' : '消しゴム';
    eraser.setAttribute('aria-pressed', String(erasing));
  });
  color.addEventListener('input', () => {
    erasing = false;
    eraser.textContent = '消しゴム';
    eraser.setAttribute('aria-pressed', 'false');
  });
  const undo = [];
  const remember = () => {
    undo.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (undo.length > 20) undo.shift();
  };
  const commit = () => {
    sync();
    saveWhiteboard();
  };
  toolbar.append(
    color,
    size,
    eraser,
    button('元に戻す', () => {
      if (undo.length) {
        ctx.putImageData(undo.pop(), 0, 0);
        commit();
      }
    }),
    button('全消去', () => {
      remember();
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      commit();
    }),
    button('初期状態', () => {
      remember();
      ctx.putImageData(whiteboardDefault, 0, 0);
      commit();
    })
  );
  let pointer = null;
  let last = null;
  const point = (e) => {
    const rect = canvas.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) * canvas.width) / rect.width,
      ((e.clientY - rect.top) * canvas.height) / rect.height
    ];
  };
  const draw = (p) => {
    ctx.strokeStyle = erasing ? '#f8fafc' : color.value;
    ctx.lineWidth = erasing ? Math.max(12, Number(size.value)) : Number(size.value);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(last[0], last[1]);
    ctx.lineTo(p[0] + (p[0] === last[0] && p[1] === last[1] ? 0.01 : 0), p[1]);
    ctx.stroke();
    last = p;
    sync();
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (pointer !== null || e.button !== 0) return;
    e.preventDefault();
    remember();
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    last = point(e);
    draw(last);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId === pointer) draw(point(e));
  });
  const finish = (e) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    last = null;
    saveWhiteboard();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, finish);
  const refresh = () => {
    if (pointer === null) {
      ctx.drawImage(whiteboardCanvas, 0, 0);
      undo.length = 0;
    }
  };
  window.addEventListener('whiteboard-remote-update', refresh);
  gameDialog.addEventListener('close', () => window.removeEventListener('whiteboard-remote-update', refresh), {
    once: true
  });
  panel.append(toolbar, canvas);
  openDialog('whiteboard', 'ホワイトボード', panel);
}

export function toggleInventory() {
  if (gameDialog.open && dialogKind === 'inventory') return gameDialog.close();
  const { items, total } = inventoryEntries();
  const panel = createElement('div', 'inventory');
  const count = createElement('p', 'inventory-count', { textContent: '回収済み ' + items.length + ' / ' + total });
  const progress = createElement('progress', 'inventory-progress', { value: items.length, max: total });
  progress.setAttribute('aria-label', 'アイテムの回収状況');
  panel.append(count, progress);
  if (items.length) {
    const list = createElement('ul', 'inventory-grid');
    for (const { name, installed, icon } of items) {
      const slot = createElement('li', 'inventory-slot');
      slot.append(dialogIcon(icon), createElement('span', 'inventory-name', { textContent: name }));
      if (installed) slot.append(createElement('span', 'inventory-installed', { textContent: '取り付け済み' }));
      list.append(slot);
    }
    panel.append(list);
  } else {
    const empty = createElement('div', 'inventory-empty');
    empty.append(dialogIcon('box-open'), createElement('p', '', { textContent: 'まだアイテムを拾っていません' }));
    panel.append(empty);
  }
  openDialog('inventory', 'インベントリ', panel);
}
function dialogIcon(icon) {
  const element = createElement('i', 'fa-solid fa-' + icon);
  element.setAttribute('aria-hidden', 'true');
  return element;
}
export function confirmItemReset(count, reset) {
  const message = createElement('p', '', {
    textContent: '取り付け済みのパーツを除く ' + count + ' 個のアイテムを元の場所に戻します。'
  });
  const confirm = createElement('button', 'btn game-dialog-confirm', { type: 'button', textContent: 'アイテムを戻す' });
  confirm.addEventListener('click', () => {
    gameDialog.close();
    reset();
  });
  openDialog('reset', 'アイテムをリセット', message, confirm);
}
export const bindingLabel = (action) => keyLabel(bindings[action]);
export function updateKeyHints() {
  for (const hint of document.querySelectorAll('[data-binding]')) hint.textContent = bindingLabel(hint.dataset.binding);
  for (const button of document.querySelectorAll('[data-shortcut]')) {
    button.title = button.dataset.shortcutLabel + ' [' + bindingLabel(button.dataset.shortcut) + ']';
  }
  setStandKeyHint(keyLabel(bindings.sit));
}
// 設定画面の「キー設定」での並び。controls にあって、ここにない操作は「その他」に並べる
const KEY_GROUPS = [
  ['移動', ['forward', 'backward', 'left', 'right', 'sprint', 'sneak', 'jump']],
  ['姿勢', ['crouch', 'sit', 'prone']],
  ['操作', ['menu', 'inventory', 'carry', 'chat', 'help']],
  ['視点・写真', ['cycleView', 'firstView', 'secondView', 'thirdView', 'photo', 'photoAvatar']]
];
// 押されたキーを、割り当てに使う名前へ直す（左右の Ctrl などは区別しない）。使えないキーは null
function bindableKey(code) {
  const key = code.replace(/(Left|Right)$/, '');
  return keyOptions.includes(key) ? key : null;
}
// 設定画面の「キー設定」に置く内容。キーの枠を押してから、割り当てるキーを押す
export function buildKeySettings() {
  const settings = createElement('div', 'key-settings');
  const caps = new Map();
  let waiting = null; // キーの入力を待っている操作
  const save = () => {
    updateKeyHints();
    try {
      localStorage.setItem(BINDINGS_KEY, JSON.stringify(bindings));
    } catch {}
  };
  const render = () => {
    for (const [action, cap] of caps) {
      const isWaiting = action === waiting;
      cap.textContent = isWaiting ? 'キーを押す…' : keyLabel(bindings[action]);
      cap.classList.toggle('is-waiting', isWaiting);
      cap.classList.toggle('is-changed', bindings[action] !== DEFAULT_BINDINGS[action]);
    }
  };
  const stopWaiting = () => {
    waiting = null;
    window.removeEventListener('keydown', onKey, true);
    render();
  };
  // ダイアログの Esc（閉じる）より先に受け取る
  function onKey(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Escape') return stopWaiting();
    const key = bindableKey(e.code);
    if (!key) {
      showToast('このキーは割り当てられません（英数字・Ctrl・Shift・Alt・Space）');
      return;
    }
    // ほかの操作に使っていたキーなら、入れ替える
    const other = Object.keys(bindings).find((name) => name !== waiting && bindings[name] === key);
    if (other) {
      bindings[other] = bindings[waiting];
      showToast(`「${controls[other][1]}」を ${keyLabel(bindings[other])} に入れ替えました`);
    }
    bindings[waiting] = key;
    save();
    stopWaiting();
  }
  onDialogClose(stopWaiting);

  const grouped = new Set(KEY_GROUPS.flatMap(([, actions]) => actions));
  const rest = Object.keys(controls).filter((action) => !grouped.has(action));
  for (const [title, actions] of [...KEY_GROUPS, ['その他', rest]]) {
    if (!actions.length) continue;
    settings.append(createElement('h4', 'key-group', { textContent: title }));
    for (const action of actions) {
      const row = createElement('div', 'settings-row');
      const label = createElement('span', 'settings-label', { textContent: controls[action][1] });
      const cap = createElement('button', 'key-bind', { type: 'button' });
      cap.setAttribute('aria-label', controls[action][1] + 'のキーを変更');
      cap.addEventListener('click', () => {
        if (waiting === action) return stopWaiting();
        if (!waiting) window.addEventListener('keydown', onKey, true);
        waiting = action;
        render();
      });
      caps.set(action, cap);
      row.append(label, cap);
      settings.append(row);
    }
  }
  const reset = createElement('button', 'btn key-reset', { type: 'button', textContent: '初期設定に戻す' });
  reset.addEventListener('click', () => {
    bindings = { ...DEFAULT_BINDINGS };
    save();
    stopWaiting();
  });
  settings.append(
    createElement('p', 'settings-note', { textContent: 'キーを押してから、割り当てるキーを押します。Escで取り消し。' }),
    reset
  );
  render();
  return settings;
}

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
const KEY_ACTIONS = {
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
const RADIAL_ACTIONS = ['menu', 'sit', 'crouch', 'jump', 'prone'];
window.addEventListener('keydown', (e) => {
  if (gameDialog.open) {
    if (!e.repeat && dialogKind === 'inventory' && matchesBinding(e.code, bindings.inventory)) {
      e.preventDefault();
      gameDialog.close();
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
  const action = Object.keys(KEY_ACTIONS).find((name) => matchesBinding(e.code, bindings[name]));
  if (!action || (radial.open && !RADIAL_ACTIONS.includes(action))) return;
  e.preventDefault();
  KEY_ACTIONS[action]();
});
