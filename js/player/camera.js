import { loadPref, savePref } from '../core/prefs.js';
import { currentAvatarRoot, browOverlays, avatarHeight } from '../avatar/avatar-loader.js';
import * as THREE from 'three';
import { corrSouthZ, halfCorrL } from '../../structure/layout.js';
import { isInCorridor, isInEmptyRoom, getAdjacentRoomX, isUsingEntrance, proneBlend } from './movement.js';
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
import { PHOTO_LIFT_SPEED, photoLift, photoMode, photoShift, setPhotoLift } from './photo.js';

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
const FIRST_PERSON_HANDS_KEY = 'clubroom-walkthrough:first-person-hands';
export let firstPersonHandsEnabled = false;
try {
  firstPersonHandsEnabled = localStorage.getItem(FIRST_PERSON_HANDS_KEY) === 'true';
} catch {}

export function toggleFirstPersonHands() {
  firstPersonHandsEnabled = !firstPersonHandsEnabled;
  try {
    localStorage.setItem(FIRST_PERSON_HANDS_KEY, String(firstPersonHandsEnabled));
  } catch {}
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
// 視点ごとの垂直視野角。広角ほど顔の中央（鼻先）が大きく写り、輪郭が引き伸ばされる。
// ポートレート撮影で好まれる中望遠（35mm判 85mm 前後 ≒ 垂直16°）に寄せるほど顔の歪みが減るが、
// 狭い部室では引きが取れないため、顔を見る2人称は35°、追従する3人称は45°とし、
// 視野角を狭めた分だけカメラを離して写る大きさを保つ。
const VIEW_VFOV = { [VIEW.FIRST]: 60, [VIEW.SECOND]: 35, [VIEW.THIRD]: 45 };
// 1人称の視野角は設定画面の「表示」で変えられる
VIEW_VFOV[VIEW.FIRST] = loadPref('first-person-fov', 60, (v) => v >= 50 && v <= 90);
export const firstPersonFov = () => VIEW_VFOV[VIEW.FIRST];
export function setFirstPersonFov(value) {
  VIEW_VFOV[VIEW.FIRST] = value;
  savePref('first-person-fov', value);
  if (viewMode === VIEW.FIRST) {
    viewVfov = value;
    updateCameraFov();
  }
}
const REFERENCE_VFOV = 60; // camDist はこの視野角での距離として扱う
let viewVfov = VIEW_VFOV[VIEW.THIRD]; // 現在の視点の垂直視野角
// 縦長画面でも水平視野角がこの値を下回らないよう、垂直視野角を広げる（上限90°）
const MIN_HFOV = 60;
let zoomFovScale = 1; // 1人称のズーム倍率（視野角を狭めて拡大）
const PORTRAIT_MIN_DISTANCE = 1.35;
function updateCameraFov() {
  const aspect = window.innerWidth / window.innerHeight;
  const vFromH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(MIN_HFOV / 2)) / aspect));
  const baseFov = Math.min(90, Math.max(viewVfov, vFromH));
  camera.aspect = aspect;
  camera.fov = baseFov * zoomFovScale;
  camera.zoom = viewMode === VIEW.FIRST ? 1 : orbitDistanceUnits() / requestedOrbitDistance();
  camera.updateProjectionMatrix();
}

export let viewMode = VIEW.THIRD;
export let camYaw = Math.PI;
export function setCamYaw(v) {
  return (camYaw = v);
} // 部屋の奥(-Z)を見る初期向き
const FIRST_PERSON_PITCH_MIN = -1.15;
const FIRST_PERSON_PITCH_MAX = 1.25;
const THIRD_PERSON_PITCH_LIMIT = Math.PI / 2 - 0.02;
export let camPitch = 0.08;
export function setCamPitch(v) {
  const min = viewMode === VIEW.THIRD ? -THIRD_PERSON_PITCH_LIMIT : FIRST_PERSON_PITCH_MIN;
  const max = viewMode === VIEW.THIRD ? THIRD_PERSON_PITCH_LIMIT : FIRST_PERSON_PITCH_MAX;
  return (camPitch = THREE.MathUtils.clamp(v, min, max));
}
let camDist = 2.45;

export const VIEW_LABELS = { [VIEW.FIRST]: '1人称', [VIEW.SECOND]: '2人称', [VIEW.THIRD]: '3人称' };
const btnView = document.getElementById('btn-view');
export function setViewMode(mode) {
  if (mode !== VIEW.FIRST) zoomFovScale = 1;
  viewVfov = VIEW_VFOV[mode];
  // 2人称は正面から、ほかは背後から見るため、2人称への出入りではカメラの向きをアバターの向きに合わせ直す
  if ((mode === VIEW.SECOND) !== (viewMode === VIEW.SECOND)) camYaw = playerGroup.rotation.y;
  viewMode = mode;
  updateCameraFov();
  btnView.textContent = `視点：${VIEW_LABELS[mode]}`;
  // 1人称時は自分の頭部が視界を遮らないよう非表示
  if (currentAvatarRoot) {
    currentAvatarRoot.visible = mode !== VIEW.FIRST;
  }
  setCamPitch(camPitch);
}
export function cycleViewMode() {
  setViewMode((viewMode % 3) + 1);
}
btnView.addEventListener('click', cycleViewMode);

// ズーム: 顔に近づきすぎる手前でカメラを止め、それ以降は投影を拡大する。
const CAM_DIST_MIN = 0.35;
const CAM_DIST_MAX = 4.2;
export function applyZoom(factor) {
  if (viewMode === VIEW.FIRST) {
    zoomFovScale = THREE.MathUtils.clamp(zoomFovScale * factor, 0.3, 1);
  } else {
    camDist = THREE.MathUtils.clamp(camDist * factor, CAM_DIST_MIN, CAM_DIST_MAX);
  }
  updateCameraFov();
}
renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    applyZoom(Math.exp(e.deltaY * 0.0012));
  },
  { passive: true }
);

// 視野角を狭めた分、同じ大きさに写るようカメラを離す倍率
function fovDistanceScale() {
  const referenceHalf = THREE.MathUtils.degToRad(REFERENCE_VFOV / 2);
  const currentHalf = THREE.MathUtils.degToRad(camera.fov / 2);
  return Math.tan(referenceHalf) / Math.tan(currentHalf);
}
function requestedOrbitDistance() {
  return viewMode === VIEW.SECOND ? Math.min(camDist, 1.8) : camDist;
}
function orbitDistanceUnits() {
  return Math.max(requestedOrbitDistance(), PORTRAIT_MIN_DISTANCE / fovDistanceScale());
}
updateCameraFov();
// カメラがどれだけ寄っているか（距離 1.2 m 以上で 0、0.35 m で 1）。寄るほど注視点を顔へ近づける
const closeUpAmount = () => THREE.MathUtils.clamp((1.2 - camDist) / 0.85, 0, 1);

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
const tmpCamPos = new THREE.Vector3();
const firstPersonDirection = new THREE.Vector3();
const actionDirection = new THREE.Vector3();

export function renderRoom(scene, renderCamera) {
  const render = () => renderer.render(scene, renderCamera);
  if (firstPersonHandsEnabled && viewMode === VIEW.FIRST && renderCamera === camera && !monitorOpen) {
    return renderAvatarArms(render, firstPersonHands);
  }
  return render();
}
// 1人称：アバター目線から前を見る
export function firstPersonLookDirection(target) {
  return target.set(Math.sin(camYaw) * Math.cos(camPitch), -Math.sin(camPitch), Math.cos(camYaw) * Math.cos(camPitch));
}
function updateFirstPersonCamera(headPos) {
  camera.position.copy(headPos);
  firstPersonLookDirection(firstPersonDirection);
  const target = !photoMode && firstPersonActionFocus();
  if (target) {
    actionDirection.copy(target).sub(headPos).normalize();
    firstPersonDirection.lerp(actionDirection, firstPersonActionFocusWeight() * 0.9);
  }
  camera.lookAt(firstPersonDirection.add(headPos));
}

// 2人称：アバターの正面側から顔・全身を見る
// カメラ位置はアバターの向きではなく視点操作（camYaw）で決める。
// アバターの向きに追従させると、歩いて向きが変わるたびにカメラが回り込んで操作が狂う
function updateSecondPersonCamera(headPos) {
  const dist = orbitDistanceUnits() * fovDistanceScale();
  const near = closeUpAmount();
  tmpCamPos.set(
    headPos.x + Math.sin(camYaw) * dist,
    THREE.MathUtils.clamp(headPos.y + 0.12, 0.35, ROOM_H - 0.2),
    headPos.z + Math.cos(camYaw) * dist
  );
  clampCamera(tmpCamPos);
  camera.position.copy(tmpCamPos);
  camera.lookAt(
    headPos.x,
    playerGroup.position.y + photoLift + avatarHeight * THREE.MathUtils.lerp(0.62, 0.9, near),
    headPos.z
  );
}

// 3人称：背後から追従（全身と部屋が見やすい高さに注視）
function updateThirdPersonCamera(headPos) {
  const viewDist = orbitDistanceUnits() * fovDistanceScale();
  const horizDist = viewDist * Math.cos(camPitch);
  const vertOffset = viewDist * Math.sin(camPitch);
  const near = closeUpAmount();
  // 写真モードでずらした分（photoShift・photoLift）は、カメラと注視点を一緒に平行移動する
  const targetY = playerGroup.position.y + photoLift + avatarHeight * THREE.MathUtils.lerp(0.68, 0.9, near);
  tmpCamPos.set(
    headPos.x - Math.sin(camYaw) * horizDist,
    targetY + 0.25 * (1 - near) + vertOffset,
    headPos.z - Math.cos(camYaw) * horizDist
  );
  clampCamera(tmpCamPos);
  camera.position.copy(tmpCamPos);
  camera.lookAt(headPos.x, targetY, headPos.z);
}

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
  const proneAmt = THREE.MathUtils.smoothstep(proneBlend, 0, 1);
  const eyeY = THREE.MathUtils.lerp(avatarHeight * 0.9 + crouchDrop, 0.26, proneAmt) + proneFloorLift;
  const headForward = viewMode === VIEW.FIRST ? (avatarHeight * 0.9 - currentHipY()) * proneAmt : 0;
  // 写真モードでは 設定したキーで上下にカメラを動かせる（床から天井の手前まで）
  if (photoMode) {
    const dir = Number(bindingHeld('jump')) - Number(bindingHeld('sneak'));
    const baseEyeY = playerGroup.position.y + eyeY;
    setPhotoLift(THREE.MathUtils.clamp(photoLift + dir * PHOTO_LIFT_SPEED * dt, 0.15 - baseEyeY, 2.6 - baseEyeY));
  }
  tmpHeadPos.set(
    playerGroup.position.x + photoShift.x + Math.sin(playerGroup.rotation.y) * headForward,
    playerGroup.position.y + eyeY + photoLift,
    playerGroup.position.z + photoShift.z + Math.cos(playerGroup.rotation.y) * headForward
  );
  if (monitorOpen) return updateMonitorCamera(dt);

  switch (viewMode) {
    case VIEW.FIRST:
      updateFirstPersonCamera(tmpHeadPos);
      break;
    case VIEW.SECOND:
      updateSecondPersonCamera(tmpHeadPos);
      break;
    default:
      updateThirdPersonCamera(tmpHeadPos);
  }
}
