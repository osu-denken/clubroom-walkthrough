import { createMovement } from 'metaroom';
import * as THREE from 'three';
import portal from 'metaroom/plugins/portal';
import doors, { lang as doorsLang } from '../../plugins/doors/index.js';
import { adjacentRooms } from '../../rooms/common/adjacent-rooms.js';
import {
  corrNorthZ,
  corrSouthZ,
  doorHingeX,
  doorPassageX,
  doorPivotZ,
  doorSeamX,
  halfCorrL
} from '../../rooms/common/layout.js';
import {
  entranceDoor,
  entranceHandle,
  halfW,
  rackDoor,
  rackHandle,
  ROOM_H,
  worldMaxZ,
  worldMinZ
} from '../../rooms/room8/structure.js';
import { avatarHeight } from '../avatar/avatar-loader.js';
import { advanceGait, playEmote } from '../avatar/pose.js';
import { playFootstep, playSfx } from '../core/audio.js';
import { addLang, t } from '../core/i18n.js';
import { hooks, host } from '../core/plugin-host.js';
import { playerGroup } from '../core/scene.js';
import { colliders, showToast, VIEW, wrapAngle } from '../core/util.js';
import { furnitureCarryBusy, getFurnitureCarry, portableFurnitureColliders } from '../room/furniture.js';
import { uiModal } from '../room/interact.js';
import { buildState } from '../room/pc-station.js';
import { camYaw, viewMode } from './camera.js';
import {
  bindingHeld,
  joyVec,
  movementKeyHeld,
  setSprintHeld,
  showTouchCrouch,
  showTouchProne,
  sneakKeyHeld,
  isSprintHeld,
  sprintKeyHeld
} from './input.js';
import { movePhotoCamera, photoMode, photoMovesAvatar } from './photo.js';
import { sitState, standUp } from './sitting.js';

// ==========================================
// 5. 移動・当たり判定（metaroom の createMovement に、部室の形と入力を渡す）
// ==========================================
const PLAYER_RADIUS = 0.26;
const CARRY_SPEED = 1.6; // 家具を持っている間の速さの上限

const movementControllers = host.registries.of('movement');
// 家具を持ち上げる・置く間は移動しない
movementControllers.register('furniture-carry', { active: furnitureCarryBusy, update: () => false });
hooks.filter('player:speed', (speed) => (getFurnitureCarry() ? Math.min(speed, CARRY_SPEED) : speed), {
  priority: 100
});

const movement = createMovement({
  player: playerGroup,
  radius: PLAYER_RADIUS,
  world: {
    // 廊下・空き部屋・部室のそれぞれの範囲。家具の当たり判定は部室の中だけで使う
    clampToArea(pos, r) {
      if (isInCorridor()) {
        pos.x = THREE.MathUtils.clamp(pos.x, -halfCorrL + r, halfCorrL - r);
        pos.z = THREE.MathUtils.clamp(pos.z, corrNorthZ + r, corrSouthZ - r);
        return false;
      }
      const center = isInEmptyRoom() ? getAdjacentRoomX() : 0;
      pos.x = THREE.MathUtils.clamp(pos.x, center - halfW + r, center + halfW - r);
      pos.z = THREE.MathUtils.clamp(pos.z, worldMinZ + r, worldMaxZ - r);
      return !isInEmptyRoom();
    },
    colliders: () => [...colliders, ...portableFurnitureColliders()],
    supports: () => (isInCorridor() || isInEmptyRoom() ? [] : colliders),
    ceiling: ROOM_H
  },
  avatarHeight: () => avatarHeight,
  view: {
    firstPerson: () => viewMode === VIEW.FIRST,
    secondPerson: () => viewMode === VIEW.SECOND,
    yaw: () => camYaw
  },
  input: {
    sprintHeld: () => isSprintHeld() || sprintKeyHeld(),
    setSprintHeld,
    sneakHeld: sneakKeyHeld,
    showCrouch: showTouchCrouch,
    showProne: showTouchProne
  },
  sitting: { state: sitState, standUp },
  canChangePosture: () => !isUsingDoor() && !photoMode && !uiModal && buildState.phase === 'none',
  canLieDown: () => !(uiModal && !photoMode) && !isUsingDoor() && buildState.phase === 'none',
  canStandFromProne: () => !photoMode,
  advanceGait,
  playFootstep,
  showToast,
  t,
  hooks,
  controllers: movementControllers
});

// 姿勢の量（crouchBlend・deepCrouchBlend・proneBlend）と、選んでいる速さ（speedLevel）
export const movementState = movement.state;
export const { jump, SPEED_LEVELS, WALK_SPEED } = movement;
// ほかのモジュールと循環して読み込まれるため、初期化の前に参照されても動くよう関数の宣言で渡す
export function setSpeedLevel(...args) {
  return movement.setSpeedLevel(...args);
}
export function resolveCollisions(...args) {
  return movement.resolveCollisions(...args);
}
export function isProne(...args) {
  return movement.isProne(...args);
}
export function leaveProne(...args) {
  return movement.leaveProne(...args);
}
export function toggleProne(...args) {
  return movement.toggleProne(...args);
}
export function toggleDeepCrouch(...args) {
  return movement.toggleDeepCrouch(...args);
}
export function startJump(...args) {
  return movement.startJump(...args);
}
export function jumpTuck(...args) {
  return movement.jumpTuck(...args);
}
export function updatePlayerMovement(...args) {
  return movement.updatePlayerMovement(...args);
}
// ドアをくぐる間は高さを変えない
export function updateCrouchJump(dt) {
  movement.updateCrouchJump(dt, isUsingEntrance());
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
  // ゲームコントローラーと VR のスティック（metaroom の gamepad・vr プラグイン）
  ({ forward, right } = hooks.applyFilters('input:move', { forward, right }));
  // 写真モードでは通常、アバターを置いたままカメラだけを動かす（設定したキーを押しながら、またはボタンで本人を動かす）
  if (photoMode && !photoMovesAvatar && !bindingHeld('photoAvatar')) {
    movePhotoCamera(forward, right);
    return { forward: 0, right: 0 };
  }
  if (buildState.phase === 'work') return { forward: 0, right: 0 };
  return { forward, right };
}

// ------------------------------------------
// ドア（plugins/doors）。どの部屋（room8・corridor・room7・room9）にいるかは metaroom の portal が管理する
// ------------------------------------------
const posture = { isProne: () => isProne(), isJumping: () => jump.active, isSitting: () => sitState.active };
// 写真モード・PCの組み立て中は、ドアを使わない
const canUseDoors = () => !photoMode && buildState.phase === 'none';
addLang(doorsLang);
host.use(
  portal({
    area: 'room8',
    player: { group: playerGroup, radius: PLAYER_RADIUS },
    view: { firstPerson: () => viewMode === VIEW.FIRST, yaw: () => camYaw },
    posture,
    canUse: canUseDoors,
    advanceGait,
    wrapAngle
  })
);
host.use(
  doors({
    world: { entranceDoor, entranceHandle, rackDoor, rackHandle, adjacentRooms },
    layout: { doorHingeX, doorPassageX, doorPivotZ, doorSeamX, corrNorthZ, worldMaxZ },
    player: { group: playerGroup, radius: PLAYER_RADIUS },
    posture,
    canUse: canUseDoors,
    playEmote,
    playSfx,
    wrapAngle,
    shared: { rack: 'room.8.rack', entrances: { 7: 'room.7.door', 8: 'room.8.door', 9: 'room.9.door' } }
  })
);
export const {
  getAdjacentRoomNumber,
  getAdjacentRoomX,
  isInEmptyRoom,
  isUsingEmptyDoor,
  isInCorridor,
  isUsingEntrance,
  isUsingDoor,
  rackHandleDistance,
  canUseRack,
  setRackOpen,
  updateDoors,
  applyRemoteRack,
  readEntranceOpen,
  applyRemoteEntrance
} = host.plugins.get('doors');
