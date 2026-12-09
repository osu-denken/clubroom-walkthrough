import { backRackBounds, seats, ROOM_Z_OFFSET, FURNITURE_SHIFT_Z } from '../../structure/room.js';
import * as THREE from 'three';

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
// デバッグ表示（URL に ?debug または #debug を付けると有効）
export const DEBUG = new URLSearchParams(location.search).has('debug') || location.hash === '#debug';
// 視点モード。視点ボタンと [V] で 1人称 → 2人称 → 3人称 → 1人称 の順に切り替える
export const VIEW = { FIRST: 1, SECOND: 2, THIRD: 3 };
// 部室内の大型什器の設置範囲
export const colliders = [
  { minX: -1.76, maxX: -1.34, minZ: 3.66, maxZ: 4.14 }, // 小物入れ
  { minX: -1.89, maxX: -1.15, minZ: 1.24, maxZ: 2.76, topY: 0.7375 }, // 手前PCデスク
  { minX: -1.9, maxX: -1.14, minZ: -1.24, maxZ: 0.54, topY: 0.7375 }, // 奥PCデスク
  { minX: -1.855, maxX: -1.305, minZ: 0.575, maxZ: 1.205, topY: 0.454 }, // ネットワーク台
  { minX: -1.83, maxX: -1.41, minZ: -1.76, maxZ: -1.28, topY: 0.455 }, // プリンター台
  { minX: -1.86, maxX: -0.85, minZ: -2.795, maxZ: -2.045 }, // サーバーラック
  { minX: 1.19, maxX: 1.85, minZ: 1.18, maxZ: 2.72, topY: 0.7275 }, // 白テーブル
  { minX: 1.32, maxX: 1.8, minZ: 2.87, maxZ: 3.83 }, // 入口のスチールラック
  { minX: 1.3, maxX: 1.86, minZ: -0.04, maxZ: 0.48 }, // 冷蔵庫
  { minX: 1.34, maxX: 1.86, minZ: -1.39, maxZ: -0.37 }, // 機材ラック
  { minX: 1.35, maxX: 1.77, minZ: -1.92, maxZ: -1.44, topY: 0.3 }, // 緑コンテナ
  { minX: 1.44, maxX: 1.84, minZ: -2.88, maxZ: -1.96 }, // 本棚
  {
    minX: backRackBounds.min.x,
    maxX: backRackBounds.max.x,
    minZ: backRackBounds.min.z,
    maxZ: backRackBounds.max.z
  } // 窓際のスチールラック
];
// 椅子の座標は家具のずらし込みが済んだ部屋のローカル座標のため、部屋の位置だけを足す
seats.forEach((seat) => {
  seat.wz = seat.z + ROOM_Z_OFFSET;
});
// 角度の差を -π〜π に収める
export const wrapAngle = (a) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
