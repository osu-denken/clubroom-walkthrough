import * as THREE from 'three';
import { ROOM_Z_OFFSET, FURNITURE_SHIFT_Z, halfW, worldMinZ, worldMaxZ } from '../room.js';
import { showToast, wrapAngle } from './util.js';
import { playerGroup } from './scene.js';
import { VIEW, camYaw, viewMode } from './camera.js';
import { altHeld, crouchKeyHeld, joyVec, keys, setSprintHeld, sprintHeld } from './input.js';
import { advanceGait } from './pose.js';
import { playFootstep } from './audio.js';
import { sitState } from './sitting.js';
import { uiModal } from './interact.js';
import { movePhotoCamera, photoMode, photoMovesAvatar } from './photo.js';
import { buildState } from './pc-station.js';

// ==========================================
// 5. 移動・当たり判定
// ==========================================
const tmpForward = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpMove = new THREE.Vector3();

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

const PLAYER_RADIUS = 0.26;
// 移動速度（m/s）。アクションメニューの「速度」で選ぶ。
// W の二度押しで走る（通常は「小走り」、小走り以上を選んでいるときは「走る」）。Shift でしゃがむ間は遅くする
export const SPEED_LEVELS = [
  { label: 'ゆっくり歩く', speed: 1.0 },
  { label: '歩く', speed: 1.6 },
  { label: '早歩き', speed: 2.15 },
  { label: '小走り', speed: 3.0 },
  { label: '走る', speed: 4.2 }
];
export let speedLevel = 2;
export const WALK_SPEED = SPEED_LEVELS[2].speed;
export function setSpeedLevel(i) {
  speedLevel = i;
  showToast(`速度: ${SPEED_LEVELS[i].label}`);
}
function currentMoveSpeed() {
  if (crouching) return deepCrouch ? 0.6 : 0.8;
  const level = sprintHeld ? (speedLevel < 3 ? 3 : 4) : speedLevel;
  return SPEED_LEVELS[level].speed;
}
// 壁と什器にめり込んだ位置を、めり込みの最も浅い方向へ押し戻す
export function resolveCollisions(pos) {
  const r = PLAYER_RADIUS;
  pos.x = THREE.MathUtils.clamp(pos.x, -halfW + r, halfW - r);
  pos.z = THREE.MathUtils.clamp(pos.z, worldMinZ + r, worldMaxZ - r);
  for (const c of colliders) {
    if (pos.x + r > c.minX && pos.x - r < c.maxX && pos.z + r > c.minZ && pos.z - r < c.maxZ) {
      // 4方向それぞれへ押し出す場合のめり込み量と、押し出し後の座標
      const pushes = [
        { depth: pos.x + r - c.minX, axis: 'x', to: c.minX - r },
        { depth: c.maxX - (pos.x - r), axis: 'x', to: c.maxX + r },
        { depth: pos.z + r - c.minZ, axis: 'z', to: c.minZ - r },
        { depth: c.maxZ - (pos.z - r), axis: 'z', to: c.maxZ + r }
      ];
      const push = pushes.reduce((a, b) => (b.depth < a.depth ? b : a));
      pos[push.axis] = push.to;
    }
  }
}

// キーボードとジョイスティックから、画面基準の前後・左右の入力量を求める
export function readMoveInput() {
  // モニターの操作中は移動しない
  if (uiModal && !photoMode) return { forward: 0, right: 0 };
  let forward = 0;
  let right = 0;
  if (keys['KeyW'] || keys['ArrowUp']) forward += 1;
  if (keys['KeyS'] || keys['ArrowDown']) forward -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) right += 1;
  if (keys['KeyA'] || keys['ArrowLeft']) right -= 1;
  if (Math.abs(joyVec.x) > 0.08 || Math.abs(joyVec.y) > 0.08) {
    forward -= joyVec.y;
    right += joyVec.x;
  }
  // 写真モードでは通常、アバターを置いたままカメラだけを動かす（Alt を押しながら、またはボタンで本人を動かす）
  if (photoMode && !photoMovesAvatar && !altHeld()) {
    movePhotoCamera(forward, right);
    return { forward: 0, right: 0 };
  }
  if (buildState.phase === 'work') return { forward: 0, right: 0 };
  return { forward, right };
}

// ------------------------------------------
// しゃがむ（Shift）・ジャンプ（Space）
// ------------------------------------------
let crouching = false;
export let crouchBlend = 0;
// Ctrl で深くしゃがむ（VRChat の屈む操作に近い）。Ctrl+W でタブが閉じないよう、押すたびに切り替える
let deepCrouch = false;
export let deepCrouchBlend = 0;
export function toggleDeepCrouch() {
  if (!deepCrouch && !canJumpOrCrouch()) return;
  deepCrouch = !deepCrouch;
}
export const jump = { active: false, y: 0, vy: 0, t: 0 };
const JUMP_SPEED = 3.2; // 跳ぶ瞬間の上向きの速さ（m/s）。約0.5 m 上がる
const GRAVITY = 9.8;
function canJumpOrCrouch() {
  return !photoMode && !uiModal && !sitState.active && buildState.phase !== 'work';
}
export function startJump() {
  if (jump.active || !canJumpOrCrouch()) return;
  deepCrouch = false;
  jump.active = true;
  jump.vy = JUMP_SPEED;
  jump.t = 0;
  playFootstep(1, 1);
}
export function updateCrouchJump(dt) {
  if (sitState.active) deepCrouch = false;
  crouching = (crouchKeyHeld() || deepCrouch) && canJumpOrCrouch() && !jump.active;
  deepCrouchBlend = THREE.MathUtils.damp(deepCrouchBlend, deepCrouch && !jump.active ? 1 : 0, 10, dt);
  if (crouching) setSprintHeld(false);
  crouchBlend = THREE.MathUtils.damp(crouchBlend, crouching ? 1 : 0, 12, dt);
  if (!jump.active) return;
  jump.t += dt;
  jump.vy -= GRAVITY * dt;
  jump.y += jump.vy * dt;
  if (jump.y <= 0) {
    jump.active = false;
    jump.y = 0;
    playFootstep(1, -1);
    playFootstep(1, 1);
  }
  playerGroup.position.y = jump.y;
}
// ジャンプ中の脚の曲げ（0〜1）。踏み切り直後は伸ばし、頂点付近で膝を引き寄せ、着地に向けて伸ばす
export function jumpTuck() {
  if (!jump.active) return 0;
  const air = (2 * JUMP_SPEED) / GRAVITY;
  const u = THREE.MathUtils.clamp(jump.t / air, 0, 1);
  return Math.sin(Math.PI * u) ** 2;
}

const SCOOT_SPEED = 0.45; // 床に座ったまま移動する速さ（m/s）
function scootOnFloor(dt, moveLen) {
  tmpMove.divideScalar(Math.max(moveLen, 1));
  sitState.seatPos.addScaledVector(tmpMove, SCOOT_SPEED * Math.min(moveLen, 1) * dt);
  resolveCollisions(sitState.seatPos);
  playerGroup.position.x = sitState.seatPos.x;
  playerGroup.position.z = sitState.seatPos.z;
  // 進む方へ体を向ける（1人称はカメラの向き）。立つときはその場で立ち上がる
  const yaw = viewMode === VIEW.FIRST ? camYaw : Math.atan2(tmpMove.x, tmpMove.z);
  playerGroup.rotation.y += wrapAngle(yaw - playerGroup.rotation.y) * Math.min(1, dt * 6);
  sitState.seat.faceYaw = playerGroup.rotation.y;
  sitState.front.set(sitState.seatPos.x, 0, sitState.seatPos.z);
}

// プレイヤーを移動・回転させる。移動したかどうかを返す
export function updatePlayerMovement(dt, input) {
  // 移動は画面基準。2人称はカメラがアバターの正面側から見ているため、前後左右を反転する
  const viewSign = viewMode === VIEW.SECOND ? -1 : 1;
  tmpForward.set(Math.sin(camYaw) * viewSign, 0, Math.cos(camYaw) * viewSign);
  tmpRight.set(Math.cos(camYaw) * viewSign, 0, -Math.sin(camYaw) * viewSign);
  tmpMove.set(0, 0, 0).addScaledVector(tmpForward, input.forward).addScaledVector(tmpRight, -input.right);

  const moveLen = tmpMove.length();
  const isMoving = moveLen > 0.01;
  if (sitState.active) {
    if (!(sitState.seat.floor && sitState.phase === 'seated')) return isMoving;
    // 床に座っているときは、立たずに座ったままゆっくりずれて移動する
    if (isMoving) scootOnFloor(dt, moveLen);
    return false;
  }
  if (!isMoving) {
    // 1人称で立ち止まっているときも、体をカメラの向きに合わせる
    if (viewMode === VIEW.FIRST) playerGroup.rotation.y = camYaw;
    return false;
  }
  tmpMove.divideScalar(Math.max(moveLen, 1));
  const speed = currentMoveSpeed() * Math.min(moveLen, 1);
  playerGroup.position.addScaledVector(tmpMove, speed * dt);
  resolveCollisions(playerGroup.position);

  // アバターの向きを移動方向へスムーズに回転（1人称時はカメラ向きに追従）
  const targetRot = viewMode === VIEW.FIRST ? camYaw : Math.atan2(tmpMove.x, tmpMove.z);
  playerGroup.rotation.y += wrapAngle(targetRot - playerGroup.rotation.y) * Math.min(1, dt * 12);

  if (!jump.active) advanceGait(dt, speed);
  return true;
}
