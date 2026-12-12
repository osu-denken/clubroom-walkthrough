
import { currentAvatarRoot, } from '../avatar/avatar-loader.js';
import * as THREE from 'three';
import { corrSouthZ, halfCorrL } from '../rooms/common/layout.js';
import { isInCorridor, isInEmptyRoom, getAdjacentRoomX, isUsingEntrance } from './movement.js';
import { corridorSurfaces } from '../rooms/corridor/structure.js';
import { adjacentRooms } from '../rooms/common/adjacent-rooms.js';
import {
  roomSurfaces,
  entranceGroup,
  wallSides,
  ROOM_H,
  ROOM_Z_OFFSET,
  halfW,
  halfD,
  worldMinZ,
  worldMaxZ
} from '../rooms/room8/structure.js';
import { VIEW, showToast } from '../util.js';
import { player, playerRules } from './player.js';
import { monitorOpen, updateMonitorCamera } from '../plugins/monitor/monitor.js';

// ==========================================
// 3. 視点・カメラ（1人称・2人称・3人称）
// ==========================================
// 画面の大きさの変更（視野角とレンダラーの大きさ）は createPlayer と createMetaroom が扱う
// 透け眉（前髪越しに眉毛を見せる）と1人称の腕の表示は createPlayer が持つ。既定はどちらもオフ
export const browOverlayEnabled = () => player.display.brow;
export const toggleBrowOverlay = () => player.toggleBrowOverlay();
export const firstPersonHandsEnabled = () => player.display.arms;
export function toggleFirstPersonHands() {
  player.setArms(!player.display.arms);
  showToast(player.display.arms ? '一人称の手表示: オン' : '一人称の手表示: オフ');
}
export const updateBrowOverlays = () => player.updateBrows();
// 視点の切り替え・視野角・ズーム・カメラの位置は metaroom の createViewCamera が行う
const view = player.view;
export let viewMode = view.state.mode;
export let camYaw = view.state.yaw; // 部屋の奥(-Z)を見る初期向き
export let camPitch = view.state.pitch;
function sync() {
  viewMode = view.state.mode;
  camYaw = view.state.yaw;
  camPitch = view.state.pitch;
}
export function setCamYaw(v) {
  view.setYaw(v);
  sync();
  return camYaw;
}
export function setCamPitch(v) {
  view.setPitch(v);
  sync();
  return camPitch;
}
export const firstPersonFov = view.firstPersonFov;
export const setFirstPersonFov = view.setFirstPersonFov;

export const VIEW_LABELS = { [VIEW.FIRST]: '1人称', [VIEW.SECOND]: '2人称', [VIEW.THIRD]: '3人称' };
const btnView = document.getElementById('btn-view');
export function setViewMode(mode) {
  view.setMode(mode);
  sync();
  btnView.textContent = `視点：${VIEW_LABELS[mode]}`;
  // 1人称時は自分の頭部が視界を遮らないよう非表示
  if (currentAvatarRoot) currentAvatarRoot.visible = mode !== VIEW.FIRST;
}
export function cycleViewMode() {
  setViewMode((viewMode % 3) + 1);
}
btnView.addEventListener('click', cycleViewMode);
export function applyZoom(factor) {
  view.zoom(factor);
}
// ホイールでのズームは createPlayer が扱う

// カメラが部屋の外へ出られる距離（壁が消える演出の範囲）
const CAM_OUTSIDE_MARGIN = 1.6;
let roomCenterX = 0;
const roomCenterZ = ROOM_Z_OFFSET;
let cameraHalfWidth = halfW;
let cameraFrontLimitZ = roomCenterZ + halfD;
const adjacentRoomList = Object.values(adjacentRooms);
export function updateWallCutaway(camPos) {
  const frontVisible = isInCorridor() || isUsingEntrance() || camPos.z < worldMaxZ;
  const backVisible = camPos.z > worldMinZ;
  wallSides.left.visible = camPos.x > -halfW;
  wallSides.right.visible = camPos.x < halfW;
  wallSides.front.visible = frontVisible;
  entranceGroup.visible = frontVisible;
  wallSides.back.visible = backVisible;
  const aboveCeiling = camPos.y > ROOM_H;
  const belowFloor = camPos.y < 0;
  for (const room of adjacentRoomList) {
    const surfaces = room.surfaces;
    const centerX = room.group.position.x;
    surfaces.floor.visible = !belowFloor;
    surfaces.ceiling.visible = !aboveCeiling;
    surfaces.left.visible = camPos.x > centerX - halfW;
    surfaces.right.visible = camPos.x < centerX + halfW;
    surfaces.back.visible = backVisible;
    surfaces.front.visible = frontVisible;
  }
  // 視点に近い面だけを外し、反対側の床や天井は残す。
  roomSurfaces.floor.visible = !belowFloor;
  corridorSurfaces.floor.visible = !belowFloor;
  roomSurfaces.ceiling.visible = !aboveCeiling;
  corridorSurfaces.ceiling.visible = !aboveCeiling;
}
function clampCamera(camPos) {
  camPos.x = THREE.MathUtils.clamp(
    camPos.x,
    roomCenterX - cameraHalfWidth - CAM_OUTSIDE_MARGIN,
    roomCenterX + cameraHalfWidth + CAM_OUTSIDE_MARGIN
  );
  camPos.z = THREE.MathUtils.clamp(
    camPos.z,
    roomCenterZ - halfD - CAM_OUTSIDE_MARGIN,
    cameraFrontLimitZ + CAM_OUTSIDE_MARGIN
  );
}

// 1人称で腕を表示する設定のときは、腕を重ねて描画する（モニターを見ている間は重ねない）
export function renderRoom(scene, renderCamera) {
  return player.render(renderCamera);
}
// 1人称：アバター目線から前を見る
export const firstPersonLookDirection = view.lookDirection;

// カメラの位置は createPlayer が決める。ここでは部室・廊下・空き部屋ごとの可動範囲と、モニターを見ている間の扱いを渡す
Object.assign(playerRules, { clampCamera });
playerRules.view = {
  // モニターを見ている間はアバターを隠す
  hideAvatar: () => monitorOpen,
  override: (dt) => {
    if (!monitorOpen) return false;
    updateMonitorCamera(dt);
    return true;
  },
  showArms: () => !monitorOpen
};
export function updateCamera(dt) {
  // 扉の通過中は、部室と廊下で異なるカメラの可動範囲も滑らかに切り替える
  const corridor = isInCorridor() || isUsingEntrance();
  roomCenterX = THREE.MathUtils.damp(roomCenterX, !corridor && isInEmptyRoom() ? getAdjacentRoomX() : 0, 6, dt);
  cameraHalfWidth = THREE.MathUtils.damp(cameraHalfWidth, corridor ? halfCorrL : halfW, 6, dt);
  cameraFrontLimitZ = THREE.MathUtils.damp(cameraFrontLimitZ, corridor ? corrSouthZ : roomCenterZ + halfD, 6, dt);
  player.updateCamera(dt);
}
