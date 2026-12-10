import { hooks } from '../core/plugin-host.js';
import * as THREE from 'three';
import { seats } from '../../structure/room.js';
import { defaultAvatarParts, riggedBones, avatarHeight } from '../avatar/avatar-loader.js';
import { showToast, wrapAngle } from '../core/util.js';
import { distToPlayer, playerGroup } from '../core/scene.js';
import { WALK_SPEED, isInCorridor, isProne, isUsingDoor, jump, leaveProne, resolveCollisions } from './movement.js';
import { SIT_POSE, advanceGait } from '../avatar/pose.js';
import { uiModal, updateInteraction } from '../room/interact.js';
import { photoMode } from './photo.js';
import { buildState } from '../room/pc-station.js';

// 座る動作は「椅子の前まで歩く → 振り向く → 腰を下ろす」、立つ動作は「立ち上がる」の順に進める
// phase: none（立っている）/ approach / turn / lower / seated / rise
export const sitState = {
  active: false,
  phase: 'none',
  seat: null,
  blend: 0,
  t: 0,
  front: new THREE.Vector3(),
  seatPos: new THREE.Vector3()
};
const SIT_RANGE = 0.9;
const SIT_FRONT = 0.42; // 椅子の前で振り向く位置（座面中心からの距離）
const SIT_DURATION = 0.9;
const RISE_DURATION = 0.75;

// ほかの参加者が座っている椅子かどうか。マルチプレイの接続中に multiplayer.js が設定する
let isSeatOccupied = () => false;
export function setSeatOccupiedCheck(check) {
  isSeatOccupied = check;
}
let occupiedNoticeShown = false;
function nearestSeat() {
  let best = null;
  let bestD = SIT_RANGE;
  occupiedNoticeShown = false;
  for (const seat of seats) {
    const d = distToPlayer(seat);
    if (d < bestD && isSeatOccupied(seat)) {
      occupiedNoticeShown = true;
      continue;
    }
    if (d < bestD) {
      bestD = d;
      best = seat;
    }
  }
  return best;
}
export function currentHipY() {
  const rig = riggedBones || defaultAvatarParts;
  return rig && rig.hipY ? rig.hipY : avatarHeight * 0.5;
}
// 床に座ったときの股関節の高さ。脚の長さ（立ったときの股関節の高さ）を太ももとすねで半分ずつとみなし、
// 足が床に着き、お尻も床より下に沈まない高さにする
function floorSitHipHeight() {
  const leg = currentHipY();
  const { hip, knee } = SIT_POSE.floor;
  const footDepth = ((Math.cos(hip) + Math.cos(hip - knee)) * leg) / 2; // 股関節から足首までの高さの差
  const ANKLE = 0.06; // 足首から足の裏まで
  const SEAT = 0.1; // 股関節からお尻の下まで
  return Math.max(footDepth + ANKLE, SEAT);
}
// 床に座る（近くに椅子がないとき）。その場で、今の向きのまま腰を下ろす
export function sitOnFloor({ faceYaw = playerGroup.rotation.y, back = 0.08 } = {}) {
  // 空中では座らない（着地までジャンプの処理が高さを動かすため）
  if (jump.active || isUsingDoor() || playerGroup.position.y > 0) return;
  const fromProne = isProne();
  if (fromProne) leaveProne();
  sitState.active = true;
  sitState.phase = fromProne ? 'lower' : 'turn';
  sitState.t = 0;
  sitState.seat = { floor: true, faceYaw, hasMonitor: false };
  sitState.front.set(playerGroup.position.x, 0, playerGroup.position.z);
  // 脚を前へ伸ばすため、お尻はその場より少しだけ後ろに着く
  const seatBack = fromProne ? 0 : back;
  sitState.seatPos.set(
    playerGroup.position.x - Math.sin(faceYaw) * seatBack,
    floorSitHipHeight() - currentHipY(),
    playerGroup.position.z - Math.cos(faceYaw) * seatBack
  );
  resolveCollisions(sitState.seatPos);
  return sitState.seat;
}
export function sitDown(seat) {
  if (jump.active || isProne() || isUsingDoor() || isInCorridor() || playerGroup.position.y > 0) return;
  // プラグインはフック player:sit で着席を取りやめられる
  if (!hooks.check('player:sit', seat)) return;
  if (isSeatOccupied(seat)) {
    showToast('この椅子にはほかの参加者が座っています');
    return;
  }
  sitState.active = true;
  sitState.phase = 'approach';
  sitState.seat = seat;
  const approachYaw = seat.approachYaw ?? seat.faceYaw;
  sitState.front.set(seat.x + Math.sin(approachYaw) * SIT_FRONT, 0, seat.wz + Math.cos(approachYaw) * SIT_FRONT);
  // 机の下に入り込まないよう、振り向く位置は当たり判定の外に置く
  resolveCollisions(sitState.front);
  // 股関節を座面中心より少し背もたれ寄りに置き、太ももの厚み分だけ浮かせる
  const back = 0.05;
  sitState.seatPos.set(
    seat.x - Math.sin(seat.faceYaw) * back,
    seat.seatY + 0.07 - currentHipY(),
    seat.wz - Math.cos(seat.faceYaw) * back
  );
}
export function standUp() {
  if (buildState.phase === 'work') return;
  if (sitState.phase !== 'seated' && sitState.phase !== 'lower') return;
  sitState.phase = 'rise';
  sitState.t = 0;
}
function cancelSit() {
  sitState.active = false;
  sitState.phase = 'none';
}
export function toggleSitKey() {
  if (uiModal && !photoMode) return;
  if (sitState.active) {
    standUp();
    return;
  }
  const seat = isProne() || isInCorridor() ? null : nearestSeat();
  if (seat) sitDown(seat);
  else if (occupiedNoticeShown) showToast('この椅子にはほかの参加者が座っています');
  else sitOnFloor();
}
// 座るキーでは、その場の床に座る（座っていれば立つ）。
export function toggleFloorSit() {
  if (uiModal && !photoMode) return;
  if (sitState.active) standUp();
  else sitOnFloor();
}
function turnToward(yaw, dt, rate) {
  const diff = wrapAngle(yaw - playerGroup.rotation.y);
  playerGroup.rotation.y += diff * Math.min(1, dt * rate);
  return Math.abs(diff);
}
// 腰の高さと前後位置を別々の曲線で動かす（先にお尻を後ろへ引き、そのあと腰を落とす）
function placeOnSitCurve(t) {
  const back = THREE.MathUtils.smootherstep(t, 0, 0.7);
  const down = THREE.MathUtils.smootherstep(t, 0.15, 1);
  playerGroup.position.x = THREE.MathUtils.lerp(sitState.front.x, sitState.seatPos.x, back);
  playerGroup.position.z = THREE.MathUtils.lerp(sitState.front.z, sitState.seatPos.z, back);
  playerGroup.position.y = THREE.MathUtils.lerp(0, sitState.seatPos.y, down);
  sitState.blend = THREE.MathUtils.smootherstep(t, 0, 0.85);
}

// 座る・立つ動作を進める。歩いて椅子へ向かっている間は true を返す（歩行ポーズに使う）
export function updateSitting(dt, wantsToMove) {
  let walking = false;
  switch (sitState.phase) {
    case 'approach': {
      // 移動の入力があれば座るのをやめる
      if (wantsToMove) {
        cancelSit();
        break;
      }
      const dx = sitState.front.x - playerGroup.position.x;
      const dz = sitState.front.z - playerGroup.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.03) {
        sitState.phase = 'turn';
        break;
      }
      const step = Math.min(dist, WALK_SPEED * 0.7 * dt);
      playerGroup.position.x += (dx / dist) * step;
      playerGroup.position.z += (dz / dist) * step;
      turnToward(Math.atan2(dx, dz), dt, 12);
      advanceGait(dt, WALK_SPEED * 0.7);
      walking = true;
      break;
    }
    case 'turn':
      if (wantsToMove) {
        cancelSit();
        break;
      }
      if (turnToward(sitState.seat.faceYaw, dt, 9) < 0.06) {
        sitState.phase = 'lower';
        sitState.t = 0;
      }
      break;
    case 'lower':
      sitState.t = Math.min(1, sitState.t + dt / SIT_DURATION);
      turnToward(sitState.seat.faceYaw, dt, 10);
      placeOnSitCurve(sitState.t);
      if (sitState.t >= 1) sitState.phase = 'seated';
      break;
    case 'seated':
      if (wantsToMove) standUp();
      break;
    case 'rise':
      sitState.t = Math.min(1, sitState.t + dt / RISE_DURATION);
      placeOnSitCurve(1 - sitState.t);
      if (sitState.t >= 1) {
        playerGroup.position.set(sitState.front.x, 0, sitState.front.z);
        sitState.blend = 0;
        cancelSit();
      }
      break;
  }
  updateInteraction();
  return walking;
}
