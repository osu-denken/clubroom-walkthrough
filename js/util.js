import { seats, ROOM_Z_OFFSET, FURNITURE_SHIFT_Z } from '../room.js';
import * as THREE from 'three';
import { playerGroup } from './scene.js';

// ==========================================
// 共通ユーティリティ
// ==========================================
// DOM 要素を作り、クラス（見た目は style.css）とプロパティ（textContent など）をまとめて設定する
export function createElement(tag, className = '', props = {}) {
  return Object.assign(document.createElement(tag), { className, ...props });
}

const toastBox = document.getElementById('toast-box');
let toastTimer = null;
export function showToast(msg, duration = 3500) {
  toastBox.textContent = msg;
  toastBox.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.add('hidden'), duration);
}

export const toWorldZ = (localZ) => localZ + FURNITURE_SHIFT_Z + ROOM_Z_OFFSET;
// 椅子の座標は家具のずらし込みが済んだ部屋のローカル座標のため、部屋の位置だけを足す
seats.forEach((seat) => {
  seat.wz = seat.z + ROOM_Z_OFFSET;
});
// x と wz（ワールド座標の Z）を持つ物と、プレイヤーとの水平距離
export const distToPlayer = (target) => Math.hypot(target.x - playerGroup.position.x, target.wz - playerGroup.position.z);
// 角度の差を -π〜π に収める
export const wrapAngle = (a) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
