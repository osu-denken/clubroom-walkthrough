import { loadPref, savePref } from 'metaroom/prefs.js';
import { currentAvatarRoot, browOverlays, avatarHeight } from '../avatar/avatar-loader.js';
import * as THREE from 'three';
import { createViewCamera } from 'metaroom/player/view-camera.js';
import { corrSouthZ, halfCorrL } from '../../structure/layout.js';
import { movementState, isInCorridor, isInEmptyRoom, getAdjacentRoomX, isUsingEntrance } from './movement.js';
import { currentHipY } from './sitting.js';
import {
  firstPersonActionFocus,
  firstPersonActionFocusWeight,
  firstPersonHands,
  proneFloorLift
} from '../avatar/pose.js';
import { corridorSurfaces, adjacentRooms } from '../../structure/corridor.js';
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
} from '../../structure/room.js';
import { renderAvatarArms } from '../avatar/first-person.js';
import { VIEW, showToast } from '../core/util.js';
import { camera, playerGroup, renderer } from '../core/scene.js';
import { bindingHeld } from './input.js';
import { monitorOpen, updateMonitorCamera } from '../room/monitor.js';
import { liftPhotoCamera, photoMode, photoShift, photoState } from './photo.js';

// ==========================================
// 3. 視点・カメラ（1人称・2人称・3人称）
// ==========================================
// リサイズ対応
window.addEventListener('resize', () => {
  updateCameraFov();
  renderer.setSize(window.innerWidth, window.innerHeight);
});
// 透け眉（前髪越しに眉毛を見せる）。既定はオフで、[B] で切り替える
export let browOverlayEnabled = loadPref('brow-overlay', false);
export function toggleBrowOverlay() {
  browOverlayEnabled = !browOverlayEnabled;
  savePref('brow-overlay', browOverlayEnabled);
  showToast(browOverlayEnabled ? '透け眉: オン' : '透け眉: オフ');
}
export let firstPersonHandsEnabled = loadPref('first-person-hands', false);
export function toggleFirstPersonHands() {
  firstPersonHandsEnabled = !firstPersonHandsEnabled;
  savePref('first-person-hands', firstPersonHandsEnabled);
  showToast(firstPersonHandsEnabled ? '一人称の手表示: オン' : '一人称の手表示: オフ');
}
// 透け眉は顔の正面側から見ているときだけ表示する（後頭部から透けて見えないように）
export function updateBrowOverlays() {
  if (browOverlays.length === 0) return;
  const toCamX = camera.position.x - playerGroup.position.x;
  const toCamZ = camera.position.z - playerGroup.position.z;
  const front = Math.sin(playerGroup.rotation.y) * toCamX + Math.cos(playerGroup.rotation.y) * toCamZ;
  const show = front > 0.15 && viewMode !== VIEW.FIRST;
  for (const o of browOverlays) o.visible = show && browOverlayEnabled;
}
// 視点の切り替え・視野角・ズーム・カメラの位置は metaroom の createViewCamera が行う
const view = createViewCamera({ camera, actor: playerGroup, ceiling: ROOM_H });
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
function updateCameraFov() {
  view.updateFov();
}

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
renderer.domElement.addEventListener('wheel', (e) => applyZoom(Math.exp(e.deltaY * 0.0012)), { passive: true });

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

const tmpHeadPos = new THREE.Vector3();

export function renderRoom(scene, renderCamera) {
  const render = () => renderer.render(scene, renderCamera);
  if (firstPersonHandsEnabled && viewMode === VIEW.FIRST && renderCamera === camera && !monitorOpen) {
    return renderAvatarArms(render, firstPersonHands);
  }
  return render();
}
// 1人称：アバター目線から前を見る
export const firstPersonLookDirection = view.lookDirection;

export function updateCamera(dt) {
  // 扉の通過中は、部室と廊下で異なるカメラの可動範囲も滑らかに切り替える
  const corridor = isInCorridor() || isUsingEntrance();
  roomCenterX = THREE.MathUtils.damp(roomCenterX, !corridor && isInEmptyRoom() ? getAdjacentRoomX() : 0, 6, dt);
  cameraHalfWidth = THREE.MathUtils.damp(cameraHalfWidth, corridor ? halfCorrL : halfW, 6, dt);
  cameraFrontLimitZ = THREE.MathUtils.damp(cameraFrontLimitZ, corridor ? corrSouthZ : roomCenterZ + halfD, 6, dt);
  // モニターを見ている間はアバターを隠す（openMonitor の指定を毎フレーム上書きしない）
  if (currentAvatarRoot) currentAvatarRoot.visible = viewMode !== VIEW.FIRST && !monitorOpen;
  // しゃがんで腰を落とした分だけ、目の高さも下げる
  const crouchDrop = currentAvatarRoot ? Math.min(0, currentAvatarRoot.position.y - proneFloorLift) : 0;
  const proneAmt = THREE.MathUtils.smoothstep(movementState.proneBlend, 0, 1);
  const eyeY = THREE.MathUtils.lerp(avatarHeight * 0.9 + crouchDrop, 0.26, proneAmt) + proneFloorLift;
  const headForward = viewMode === VIEW.FIRST ? (avatarHeight * 0.9 - currentHipY()) * proneAmt : 0;
  // 写真モードでは 設定したキーで上下にカメラを動かせる（床から天井の手前まで）
  if (photoMode) {
    const dir = Number(bindingHeld('jump')) - Number(bindingHeld('sneak'));
    const baseEyeY = playerGroup.position.y + eyeY;
    liftPhotoCamera(dir, dt, 0.15 - baseEyeY, 2.6 - baseEyeY);
  }
  tmpHeadPos.set(
    playerGroup.position.x + photoShift.x + Math.sin(playerGroup.rotation.y) * headForward,
    playerGroup.position.y + eyeY + photoState.lift,
    playerGroup.position.z + photoShift.z + Math.cos(playerGroup.rotation.y) * headForward
  );
  if (monitorOpen) return updateMonitorCamera(dt);

  const target = viewMode === VIEW.FIRST && !photoMode && firstPersonActionFocus();
  view.update({
    head: tmpHeadPos,
    baseY: playerGroup.position.y + photoState.lift,
    height: avatarHeight,
    focus: target ? { target, weight: firstPersonActionFocusWeight() } : null,
    clamp: clampCamera
  });
}
