import { hooks } from '../core/plugin-host.js';
import { furnitureCarryBusy, getFurnitureCarry, portableFurnitureColliders } from '../room/furniture.js';
import * as THREE from 'three';
import {
  entranceDoor,
  entranceHandle,
  rackDoor,
  rackHandle,
  ROOM_H,
  halfW,
  worldMinZ,
  worldMaxZ
} from '../../structure/room.js';
import { adjacentRooms } from '../../structure/corridor.js';
import { avatarHeight } from '../avatar/avatar-loader.js';
import {
  doorHingeX,
  doorPassageX,
  doorPivotZ,
  doorSeamX,
  corrNorthZ,
  corrSouthZ,
  halfCorrL
} from '../../structure/layout.js';
import { VIEW, colliders, showToast, wrapAngle } from '../core/util.js';
import { playerGroup } from '../core/scene.js';
import { camYaw, viewMode } from './camera.js';
import {
  bindingHeld,
  joyVec,
  movementKeyHeld,
  setSprintHeld,
  showTouchCrouch,
  showTouchProne,
  sneakKeyHeld,
  sprintKeyHeld,
  sprintHeld
} from './input.js';
import { advanceGait, playEmote } from '../avatar/pose.js';
import { playFootstep, playSfx } from '../core/audio.js';
import { sitState, standUp } from './sitting.js';
import { uiModal } from '../room/interact.js';
import { movePhotoCamera, photoMode, photoMovesAvatar } from './photo.js';
import { buildState } from '../room/pc-station.js';

// ==========================================
// 5. 移動・当たり判定
// ==========================================
const tmpForward = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpMove = new THREE.Vector3();

const PLAYER_RADIUS = 0.26;
const PASSAGE_SPEED = 1.6;
const DOOR_SPEED = 3.8;
const REACH_TIME = 0.32;
const HAND_SWING_SPEED = 2.8;
const HANDLE_REACH = 0.62;
const gripPoint = new THREE.Vector3();
const insideDoorStopZ = doorPivotZ - (doorHingeX - doorSeamX) - PLAYER_RADIUS - 0.05;
let inCorridor = false;
let inEmptyRoom = false;
let adjacentRoomNumber = 9;
export const getAdjacentRoomNumber = () => adjacentRoomNumber;
export const getAdjacentRoomX = () => adjacentRooms[adjacentRoomNumber].group.position.x;
let usingEmptyDoor = false;
export const isInEmptyRoom = () => inEmptyRoom;
export const isUsingEmptyDoor = () => usingEmptyDoor && isUsingEntrance();
const activeDoor = () => (usingEmptyDoor ? adjacentRooms[adjacentRoomNumber].door : entranceDoor);
const activeHandle = () => (usingEmptyDoor ? adjacentRooms[adjacentRoomNumber].handle : entranceHandle);
let entrancePhase = 'closed';
let rackPhase = 'idle';
let reachTime = 0;
let doorFaceYaw = 0;

export const isInCorridor = () => inCorridor;
export const isUsingEntrance = () => entrancePhase !== 'closed';
export const isUsingDoor = () => isUsingEntrance() || rackPhase !== 'idle';

function doorHandleDistance(handle) {
  handle.getWorldPosition(gripPoint);
  return Math.hypot(gripPoint.x - playerGroup.position.x, gripPoint.z - playerGroup.position.z);
}

export const rackHandleDistance = () => doorHandleDistance(rackHandle);
export function canUseRack() {
  return (
    !isUsingDoor() &&
    !isProne() &&
    !jump.active &&
    !sitState.active &&
    playerGroup.position.y === 0 &&
    rackHandleDistance() <= HANDLE_REACH
  );
}

export function canUseEntrance() {
  return (
    !isUsingDoor() &&
    !isProne() &&
    !jump.active &&
    playerGroup.position.y === 0 &&
    !inEmptyRoom &&
    doorHandleDistance(entranceHandle) <= HANDLE_REACH
  );
}
function nearbyAdjacentRoom() {
  const numbers = inEmptyRoom ? [adjacentRoomNumber] : [7, 9];
  return numbers.find((n) => doorHandleDistance(adjacentRooms[n].handle) <= HANDLE_REACH);
}
export function canUseEmptyDoor() {
  return (
    (inCorridor || inEmptyRoom) &&
    !isUsingDoor() &&
    !isProne() &&
    !jump.active &&
    playerGroup.position.y === 0 &&
    nearbyAdjacentRoom() !== undefined
  );
}

export function useEntrance() {
  if (!canUseEntrance()) return;
  usingEmptyDoor = false;
  doorFaceYaw = Math.atan2(gripPoint.x - playerGroup.position.x, gripPoint.z - playerGroup.position.z);
  entrancePhase = 'turn';
}
export function useEmptyDoor() {
  if (!canUseEmptyDoor()) return;
  adjacentRoomNumber = nearbyAdjacentRoom();
  doorHandleDistance(adjacentRooms[adjacentRoomNumber].handle);
  usingEmptyDoor = true;
  doorFaceYaw = Math.atan2(gripPoint.x - playerGroup.position.x, gripPoint.z - playerGroup.position.z);
  entrancePhase = 'turn';
}

export function setRackOpen(open) {
  if (!canUseRack()) return;
  rackDoor.userData.open = open;
  doorFaceYaw = Math.atan2(gripPoint.x - playerGroup.position.x, gripPoint.z - playerGroup.position.z);
  rackPhase = 'turn';
}

function reachForDoor(handle, localX, localZ, holdTime) {
  reachTime = 0;
  playEmote('open-door', {
    duration: REACH_TIME + holdTime + 0.18,
    aim: (t) => ({
      rightTarget: handle.localToWorld(gripPoint.set(localX, 0, localZ)),
      rightPalm: [0, 0, 1],
      weight: 1 - THREE.MathUtils.smoothstep(t, REACH_TIME + holdTime, REACH_TIME + holdTime + 0.18)
    }),
    body: () => ({ lean: 12 }),
    grip: (t) => (t >= REACH_TIME * 0.75 && t < REACH_TIME + holdTime ? 0.7 : 0)
  });
}

export function updateDoors(dt) {
  const unlatchTime = REACH_TIME * 0.76;
  if (rackPhase === 'reach' && rackDoor.userData.open && reachTime < unlatchTime && reachTime + dt >= unlatchTime) {
    playSfx('rack-open');
  }
  if (rackPhase === 'reach' || entrancePhase === 'reach') reachTime += dt;
  if (rackPhase === 'reach' && reachTime >= REACH_TIME) {
    rackPhase = 'swing';
  }
  if (entrancePhase === 'reach' && reachTime >= REACH_TIME) {
    entrancePhase = 'opening';
    playSfx('entrance-open');
  }

  if (rackPhase === 'swing') {
    const target = rackDoor.userData.open ? -Math.PI / 2 : 0;
    const step = HAND_SWING_SPEED * dt;
    const delta = target - rackDoor.rotation.y;
    if (Math.abs(delta) <= step) {
      rackDoor.rotation.y = target;
      rackPhase = 'idle';
      if (target === 0) playSfx('rack-close');
    } else {
      rackDoor.rotation.y += Math.sign(delta) * step;
    }
  }

  if (entrancePhase === 'opening') {
    activeDoor().rotation.y = Math.max(-Math.PI / 2, activeDoor().rotation.y - HAND_SWING_SPEED * dt);
    if (activeDoor().rotation.y === -Math.PI / 2) entrancePhase = 'crossing';
  }
  if (entrancePhase === 'closing') {
    activeDoor().rotation.y = Math.min(0, activeDoor().rotation.y + DOOR_SPEED * dt);
    if (activeDoor().rotation.y === 0) {
      entrancePhase = 'closed';
      playSfx('entrance-close');
    }
  }
}

function walkToDoor(dt, dx, dz) {
  const pos = playerGroup.position;
  const distance = Math.hypot(dx, dz);
  const step = Math.min(distance, PASSAGE_SPEED * dt);
  if (distance > 0) {
    pos.x += (dx * step) / distance;
    pos.z += (dz * step) / distance;
    const yaw = viewMode === VIEW.FIRST ? camYaw : Math.atan2(dx, dz);
    playerGroup.rotation.y += wrapAngle(yaw - playerGroup.rotation.y) * Math.min(1, dt * 12);
    advanceGait(dt, PASSAGE_SPEED);
  }
  return step > 0;
}

function turnToDoor(dt, isRack) {
  const delta = wrapAngle(doorFaceYaw - playerGroup.rotation.y);
  playerGroup.rotation.y += THREE.MathUtils.clamp(delta, -7 * dt, 7 * dt);
  if (Math.abs(delta) > 7 * dt) return;
  if (isRack) {
    rackPhase = 'reach';
    reachForDoor(rackHandle, 0.03, 0, Math.PI / 2 / HAND_SWING_SPEED);
  } else {
    entrancePhase = 'reach';
    reachForDoor(activeHandle(), 0, inCorridor ? 0.06 : -0.06, 0.18);
  }
}

function moveThroughEntrance(dt) {
  const pos = playerGroup.position;
  if (entrancePhase === 'turn') turnToDoor(dt, false);
  if (entrancePhase !== 'crossing') return false;

  const destinationZ = inCorridor ? insideDoorStopZ : corrNorthZ + 0.75;
  const passageX = doorPassageX + (usingEmptyDoor ? getAdjacentRoomX() : 0);
  const dx = passageX - pos.x;
  // 開口部へ斜めに寄り、体が枠をかわせる位置に来てから敷居をまたぐ
  const clearance = (doorHingeX - doorSeamX) / 2 - PLAYER_RADIUS - 0.04;
  const nearZ = inCorridor
    ? Math.min(pos.z, Math.max(corrNorthZ + PLAYER_RADIUS + 0.02, destinationZ))
    : Math.max(pos.z, Math.min(worldMaxZ - PLAYER_RADIUS - 0.02, destinationZ));
  const dz = (Math.abs(dx) > clearance ? nearZ : destinationZ) - pos.z;
  const walking = walkToDoor(dt, dx, dz);
  if (Math.hypot(pos.x - passageX, pos.z - destinationZ) < 0.001) {
    inCorridor = !inCorridor;
    inEmptyRoom = usingEmptyDoor && !inCorridor;
    entrancePhase = 'closing';
  }
  return walking;
}

// 移動速度（m/s）。アクションメニューの「速度」で選ぶ。
// W の二度押しで走る（通常は「小走り」、小走り以上を選んでいるときは「走る」）。走るキーでも加速し、しゃがむ間は遅くする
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
  const level = sprintHeld || sprintKeyHeld() ? (speedLevel < 3 ? 3 : 4) : speedLevel;
  // プラグインはフック player:speed で速度を変えられる
  return hooks.applyFilters('player:speed', SPEED_LEVELS[level].speed);
}
// 壁と什器にめり込んだ位置を、めり込みの最も浅い方向へ押し戻す
export function resolveCollisions(pos, footY = 0) {
  const r = PLAYER_RADIUS;
  if (inCorridor) {
    pos.x = THREE.MathUtils.clamp(pos.x, -halfCorrL + r, halfCorrL - r);
    pos.z = THREE.MathUtils.clamp(pos.z, corrNorthZ + r, corrSouthZ - r);
    return;
  }
  const center = inEmptyRoom ? getAdjacentRoomX() : 0;
  pos.x = THREE.MathUtils.clamp(pos.x, center - halfW + r, center + halfW - r);
  pos.z = THREE.MathUtils.clamp(pos.z, worldMinZ + r, worldMaxZ - r);
  if (inEmptyRoom) return;
  for (const c of [...colliders, ...portableFurnitureColliders()]) {
    if (c.topY !== undefined && footY >= c.topY - 1e-6) continue;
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
  if (movementKeyHeld('forward')) forward += 1;
  if (movementKeyHeld('backward')) forward -= 1;
  if (movementKeyHeld('right')) right += 1;
  if (movementKeyHeld('left')) right -= 1;
  if (Math.abs(joyVec.x) > 0.08 || Math.abs(joyVec.y) > 0.08) {
    forward -= joyVec.y;
    right += joyVec.x;
  }
  // 写真モードでは通常、アバターを置いたままカメラだけを動かす（設定したキーを押しながら、またはボタンで本人を動かす）
  if (photoMode && !photoMovesAvatar && !bindingHeld('photoAvatar')) {
    movePhotoCamera(forward, right);
    return { forward: 0, right: 0 };
  }
  if (buildState.phase === 'work') return { forward: 0, right: 0 };
  return { forward, right };
}

// ------------------------------------------
// しゃがむ・ジャンプ（Space）・うつ伏せ（Z）
// ------------------------------------------
let crouching = false;
let wasCrouchKeyHeld = false;
export let crouchBlend = 0;
// しゃがむキーとタッチボタンでは押すたびに深いしゃがみを切り替える
let deepCrouch = false;
export let deepCrouchBlend = 0;
let prone = false;
export let proneBlend = 0;
export const isProne = () => prone || proneBlend > 0;
const CRAWL_SPEED = 0.62;
const proneProbe = new THREE.Vector3();
const proneCandidate = new THREE.Vector3();

function hasProneSpace(pos, yaw) {
  const sin = Math.sin(yaw);
  const cos = Math.cos(yaw);
  // 腰だけでなく頭と脚の先まで、立位と同じ壁・家具の判定を使う
  for (const part of [-0.49, -0.25, 0, 0.25, 0.49]) {
    const x = pos.x + sin * avatarHeight * part;
    const z = pos.z + cos * avatarHeight * part;
    proneProbe.set(x, 0, z);
    resolveCollisions(proneProbe);
    if (Math.abs(proneProbe.x - x) > 1e-6 || Math.abs(proneProbe.z - z) > 1e-6) return false;
  }
  return true;
}

export function leaveProne() {
  prone = false;
  showTouchProne(false);
}

export function toggleProne() {
  if (prone) {
    leaveProne();
    return;
  }
  if ((uiModal && !photoMode) || isUsingDoor() || sitState.active || jump.active || buildState.phase !== 'none') return;
  if (playerGroup.position.y !== 0 || !hasProneSpace(playerGroup.position, playerGroup.rotation.y)) {
    showToast('床の空いているところで横になれます');
    return;
  }
  prone = true;
  deepCrouch = false;
  setSprintHeld(false);
  showTouchCrouch(false);
  showTouchProne(true);
}

export function toggleDeepCrouch() {
  if (!canChangePosture()) return;
  if (sitState.phase === 'seated') {
    standUp();
  } else if (sitState.active && sitState.phase !== 'rise') {
    return;
  }
  if (prone) toggleProne();
  deepCrouch = !deepCrouch;
  showTouchCrouch(deepCrouch);
}
export const jump = { active: false, vy: 0, t: 0 };
const JUMP_SPEED = 4.4;
const GRAVITY = 9.8;

function supportHeight({ x, y, z }) {
  if (inCorridor || inEmptyRoom) return 0;
  let top = 0;
  for (const c of colliders) {
    if (c.topY <= y + 1e-6 && x >= c.minX && x <= c.maxX && z >= c.minZ && z <= c.maxZ) {
      top = Math.max(top, c.topY);
    }
  }
  return top;
}
function canChangePosture() {
  return !jump.active && !isUsingDoor() && !photoMode && !uiModal && buildState.phase === 'none';
}
export function startJump() {
  if (isProne() && !photoMode) {
    if (prone) toggleProne();
    return;
  }
  if (!canChangePosture() || sitState.active) return;
  deepCrouch = false;
  showTouchCrouch(false);
  jump.active = true;
  jump.vy = JUMP_SPEED;
  jump.t = 0;
  playFootstep(1, 1);
}
export function updateCrouchJump(dt) {
  const transition = dt / 0.48;
  proneBlend += THREE.MathUtils.clamp(Number(prone) - proneBlend, -transition, transition);

  const crouchHeld = sneakKeyHeld();
  const canAdjust = canChangePosture();
  if (crouchHeld && !wasCrouchKeyHeld && canAdjust && sitState.phase === 'seated') standUp();
  wasCrouchKeyHeld = crouchHeld;

  // 腰を下ろす間は元のしゃがみ量を保ち、着座の進み具合でポーズを補間する
  const lowering = sitState.active && sitState.phase !== 'seated' && sitState.phase !== 'rise';
  crouching = !prone && (crouchHeld || deepCrouch) && canAdjust && (!sitState.active || sitState.phase === 'rise');
  if (sitState.phase === 'seated' || (prone && proneBlend === 1)) {
    if (deepCrouch) showTouchCrouch(false);
    deepCrouch = false;
    crouchBlend = 0;
    deepCrouchBlend = 0;
  } else if (!lowering && !prone) {
    deepCrouchBlend = THREE.MathUtils.damp(deepCrouchBlend, deepCrouch && crouching ? 1 : 0, 10, dt);
    crouchBlend = THREE.MathUtils.damp(crouchBlend, crouching ? 1 : 0, 12, dt);
  }
  if (crouching || isProne()) setSprintHeld(false);
  if (sitState.active || isUsingEntrance()) return;
  const pos = playerGroup.position;
  const floorY = supportHeight(pos);
  if (!jump.active) {
    if (pos.y <= floorY + 1e-6) return;
    jump.active = true;
    jump.vy = 0;
    jump.t = 0;
  }
  jump.t += dt;
  const nextY = pos.y + jump.vy * dt - 0.5 * GRAVITY * dt * dt;
  jump.vy -= GRAVITY * dt;
  const ceilingY = Math.max(floorY, ROOM_H - avatarHeight - 0.05);
  if (nextY > ceilingY && jump.vy > 0) {
    pos.y = ceilingY;
    jump.vy = 0;
  } else if (nextY <= floorY && jump.vy <= 0) {
    jump.active = false;
    pos.y = floorY;
    playFootstep(1, -1);
    playFootstep(1, 1);
  } else {
    pos.y = nextY;
  }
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

function crawl(dt, moveLen) {
  if (!prone || proneBlend < 0.95) return false;
  const pos = playerGroup.position;
  const moving = moveLen > 0.01;
  const yaw = playerGroup.rotation.y;
  const targetYaw = viewMode === VIEW.FIRST ? camYaw : moving ? Math.atan2(tmpMove.x, tmpMove.z) : yaw;
  const nextYaw = yaw + wrapAngle(targetYaw - yaw) * Math.min(1, 8 * dt);
  const turnYaw = hasProneSpace(pos, nextYaw) ? nextYaw : yaw;
  playerGroup.rotation.y = turnYaw;
  if (!moving) return false;

  const speed = CRAWL_SPEED * Math.min(1, moveLen);
  proneCandidate.copy(pos).addScaledVector(tmpMove, (speed * dt) / moveLen);
  if (!hasProneSpace(proneCandidate, turnYaw)) return false;
  pos.copy(proneCandidate);
  advanceGait(dt, speed);
  return true;
}

// プレイヤーを移動・回転させる。移動したかどうかを返す
export function updatePlayerMovement(dt, input) {
  if (furnitureCarryBusy()) return false;
  if (isUsingEntrance()) return moveThroughEntrance(dt);
  if (rackPhase !== 'idle') {
    if (rackPhase === 'turn') turnToDoor(dt, true);
    return false;
  }
  // 移動は画面基準。2人称はカメラがアバターの正面側から見ているため、前後左右を反転する
  const viewSign = viewMode === VIEW.SECOND ? -1 : 1;
  tmpForward.set(Math.sin(camYaw) * viewSign, 0, Math.cos(camYaw) * viewSign);
  tmpRight.set(Math.cos(camYaw) * viewSign, 0, -Math.sin(camYaw) * viewSign);
  tmpMove.set(0, 0, 0).addScaledVector(tmpForward, input.forward).addScaledVector(tmpRight, -input.right);

  const moveLen = tmpMove.length();
  if (isProne()) return crawl(dt, moveLen);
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
  const speed = Math.min(currentMoveSpeed(), getFurnitureCarry() ? 1.6 : Infinity) * Math.min(moveLen, 1);
  playerGroup.position.addScaledVector(tmpMove, speed * dt);
  resolveCollisions(playerGroup.position, playerGroup.position.y);

  // アバターの向きを移動方向へスムーズに回転（1人称時はカメラ向きに追従）
  const targetRot = viewMode === VIEW.FIRST ? camYaw : Math.atan2(tmpMove.x, tmpMove.z);
  playerGroup.rotation.y += wrapAngle(targetRot - playerGroup.rotation.y) * Math.min(1, dt * 12);

  if (!jump.active) advanceGait(dt, speed);
  return true;
}

// Remote door state must not start the local player interaction sequence.
export function applyRemoteRack(open) {
  rackDoor.userData.open = open;
  if (rackPhase === 'idle') rackDoor.rotation.y = open ? -Math.PI / 2 : 0;
}
export function readEntranceOpen(number) {
  const door = number === 8 ? entranceDoor : adjacentRooms[number].door;
  return door.rotation.y < -0.01;
}
export function applyRemoteEntrance(number, open) {
  const door = number === 8 ? entranceDoor : adjacentRooms[number].door;
  if (entrancePhase !== 'closed' && activeDoor() === door) return;
  door.rotation.y = open ? -Math.PI / 2 : 0;
}
