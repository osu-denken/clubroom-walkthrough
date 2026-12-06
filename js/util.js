import { seats, ROOM_Z_OFFSET, FURNITURE_SHIFT_Z } from '../room.js';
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
// 簡易当たり判定ボックス（壁＆大型什器）
export const colliders = [
  // 左壁沿いデスク・サーバーラック
  { minX: -1.9, maxX: -1.05, minZ: 1.5, maxZ: 3.0 }, // 入口側PCデスク
  { minX: -1.9, maxX: -1.05, minZ: -0.9, maxZ: 1.0 }, // 奥側PCデスク
  { minX: -1.8, maxX: -1.16, minZ: 1.29, maxZ: 1.54 }, // 低いネットワーク機器テーブル
  { minX: -1.9, maxX: -1.2, minZ: -2.25, maxZ: -1.25 }, // サーバーラック
  // 右壁沿いテーブル・冷蔵庫・ラック・本棚
  { minX: 1.12, maxX: 1.9, minZ: 1.65, maxZ: 3.25 }, // 白テーブル
  { minX: 1.22, maxX: 1.9, minZ: 0.25, maxZ: 0.85 }, // 冷蔵庫
  { minX: 1.25, maxX: 1.9, minZ: -2.6, maxZ: -0.4 } // 機材ラック＋本棚
];
// 家具自体は縮めず、部屋と同じ量だけ当たり判定を奥行き方向へ移動
colliders.forEach((c) => {
  c.minZ += ROOM_Z_OFFSET + FURNITURE_SHIFT_Z;
  c.maxZ += ROOM_Z_OFFSET + FURNITURE_SHIFT_Z;
});
// 椅子の座標は家具のずらし込みが済んだ部屋のローカル座標のため、部屋の位置だけを足す
seats.forEach((seat) => {
  seat.wz = seat.z + ROOM_Z_OFFSET;
});
// 角度の差を -π〜π に収める
export const wrapAngle = (a) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;
