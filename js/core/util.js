import { objects, seats, ROOM_Z_OFFSET, FURNITURE_SHIFT_Z } from '../../rooms/room8/structure.js';
import * as THREE from 'three';
import { createToast } from 'metaroom/ui/toast.js';

// ==========================================
// 共通ユーティリティ
// ==========================================
// DOM 要素を作り、クラス（見た目は style.css）とプロパティ（textContent など）をまとめて設定する
export function createElement(tag, className = '', props = {}) {
  return Object.assign(document.createElement(tag), { className, ...props });
}

const toast = createToast(document.getElementById('toast-box'));
export function showToast(message, duration) {
  toast(message, duration);
}

export const toWorldZ = (localZ) => localZ + FURNITURE_SHIFT_Z + ROOM_Z_OFFSET;
// デバッグ表示（URL に ?debug または #debug を付けると有効）
export const DEBUG = new URLSearchParams(location.search).has('debug') || location.hash === '#debug';
// 視点モード。視点ボタンと [V] で 1人称 → 2人称 → 3人称 → 1人称 の順に切り替える
export const VIEW = { FIRST: 1, SECOND: 2, THIRD: 3 };
// 部室内の大型什器の設置範囲（objects.json で collider を付けた物）
export const colliders = objects.colliders;
// 椅子の座標は家具のずらし込みが済んだ部屋のローカル座標のため、部屋の位置だけを足す
seats.forEach((seat) => {
  seat.wz = seat.z + ROOM_Z_OFFSET;
});
// 角度の差を -π〜π に収める
export const wrapAngle = (a) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
