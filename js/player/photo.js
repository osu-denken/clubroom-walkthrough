import * as THREE from 'three';
import { corrNorthZ, corrSouthZ, halfCorrL } from '../../structure/layout.js';
import { halfW, worldMinZ, worldMaxZ } from '../../structure/room.js';
import { VIEW, createElement, showToast } from '../core/util.js';
import { camera, playerGroup, renderer, scene } from '../core/scene.js';
import { camYaw, renderRoom, viewMode } from './camera.js';
import { hideInspect, setUiModal } from '../room/interact.js';
import { updateKeyHints } from './key-bindings.js';
import { isInCorridor } from './movement.js';
import { monitorOpen, renderWithMonitorTexture } from '../room/monitor.js';

// ==========================================
// 9. 写真モード（[P]: UI を隠して撮影し、PNG で保存）
// ==========================================
export let photoMode = false;
export let photoLift = 0;
export function setPhotoLift(v) {
  return (photoLift = v);
} // 写真モードでカメラを上下に動かした量（m）
export let frameDt = 1 / 60;
export function setFrameDt(v) {
  return (frameDt = v);
} // 直前のフレームの経過時間（秒）
export const photoShift = new THREE.Vector3(); // 写真モードでアバターを置いたままカメラを水平に動かした量
export function movePhotoCamera(forward, right) {
  if (!forward && !right) return;
  const dt = frameDt;
  const sign = viewMode === VIEW.SECOND ? -1 : 1;
  const f = Math.sin(camYaw) * sign;
  const g = Math.cos(camYaw) * sign;
  photoShift.x += (f * forward - g * right) * 1.2 * dt;
  photoShift.z += (g * forward + f * right) * 1.2 * dt;
  // 撮影位置の基準点を、アバターがいる区画の内側にとどめる。
  const corridor = isInCorridor();
  const halfWidth = corridor ? halfCorrL : halfW;
  const minZ = corridor ? corrNorthZ : worldMinZ;
  const maxZ = corridor ? corrSouthZ : worldMaxZ;
  const margin = 0.15;
  const p = playerGroup.position;
  photoShift.x = THREE.MathUtils.clamp(photoShift.x, -halfWidth + margin - p.x, halfWidth - margin - p.x);
  photoShift.z = THREE.MathUtils.clamp(photoShift.z, minZ + margin - p.z, maxZ - margin - p.z);
}
export const PHOTO_LIFT_SPEED = 0.9;
const photoBar = createElement('div', 'center-x', { id: 'photo-bar' });
const shutterBtn = createElement('button', 'is-primary', { textContent: '撮影' });
const photoExitBtn = createElement('button', '', {
  innerHTML: '終了<span class="key-hint">（<span data-binding="photo">P</span>）</span>'
});
// 移動キーで動かす対象（カメラ／本人）の切り替え
const photoMoveBtn = createElement('button');
const photoDownBtn = createElement('button', 'touch-controls', { type: 'button', textContent: '下へ' });
const photoUpBtn = createElement('button', 'touch-controls', { type: 'button', textContent: '上へ' });
export let photoMovesAvatar = false;
function renderPhotoMoveBtn() {
  photoMoveBtn.innerHTML = photoMovesAvatar
    ? '移動: 本人'
    : '移動: カメラ<span class="key-hint">（<span data-binding="photoAvatar">Alt</span> で本人）</span>';
}
function togglePhotoMoveTarget() {
  if (!photoMode) return;
  photoMovesAvatar = !photoMovesAvatar;
  renderPhotoMoveBtn();
  updateKeyHints();
}
renderPhotoMoveBtn();
photoMoveBtn.addEventListener('click', togglePhotoMoveTarget);
photoDownBtn.addEventListener('click', () => setPhotoLift(photoLift - 0.2));
photoUpBtn.addEventListener('click', () => setPhotoLift(photoLift + 0.2));
photoBar.append(shutterBtn, photoMoveBtn, photoDownBtn, photoUpBtn, photoExitBtn);
document.body.appendChild(photoBar);
['pointerdown', 'touchstart'].forEach((ev) => photoBar.addEventListener(ev, (e) => e.stopPropagation()));
export function togglePhotoMode() {
  if (monitorOpen) return;
  photoMode = !photoMode;
  setUiModal(photoMode);
  photoLift = 0;
  photoShift.set(0, 0, 0);
  photoMovesAvatar = false;
  renderPhotoMoveBtn();
  updateKeyHints();
  document.body.classList.toggle('photo-mode', photoMode);
  photoBar.style.display = photoMode ? 'flex' : 'none';
  if (photoMode) hideInspect();
}
function takePhoto() {
  // 描画直後に読み出せば preserveDrawingBuffer なしでも画像を取得できる
  renderWithMonitorTexture(() => renderRoom(scene, camera));
  renderer.domElement.toBlob((blob) => {
    if (!blob) return;
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `clubroom-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    showToast('写真を保存しました');
  }, 'image/png');
}
shutterBtn.addEventListener('click', takePhoto);
photoExitBtn.addEventListener('click', togglePhotoMode);
document.getElementById('btn-photo').addEventListener('click', togglePhotoMode);
