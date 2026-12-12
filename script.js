import './app.js';
import { initMultiplayer, updateMultiplayer } from './js/multiplayer/multiplayer.js';
import * as THREE from 'three';
import { restoreAvatarSession, currentVrm } from './js/avatar/avatar-loader.js';
import { entranceDoor, entranceGroup, rackDoor, roomGroup, fanRotor, fridgeDoors } from './rooms/room8/structure.js';
import { corridorGroup } from './rooms/corridor/structure.js';
import { adjacentRooms } from './rooms/common/adjacent-rooms.js';
import * as roomModule from './rooms/room8/structure.js';
import * as corridorModule from './rooms/corridor/structure.js';
import * as room7Module from './rooms/room7/structure.js';
import * as room9Module from './rooms/room9/structure.js';
import { collectReferencedObjects, mergeStaticMeshes } from 'metaroom/static-batch.js';
import './js/core/chat-overlay.js';
import './js/room/room-plugins.js';
import { app, hooks } from './app.js';
import './js/core/util.js';
import './js/core/achievement.js';
import './js/core/debug-log.js';
import './js/core/debug.js';
import './js/core/scene.js';
import './js/player/camera.js';
import { updateKeyHints } from './js/player/key-bindings.js';
import './js/player/movement.js';
import './js/avatar/pose.js';
import './js/core/audio.js';
import './js/player/sitting.js';
import './js/room/interact.js';
import './plugins/monitor/monitor.js';
import './js/player/photo.js';
import './js/player/radial-menu.js';
import './plugins/pc-build/station.js';
import { setupDebugPanel } from './js/core/debug.js';
import { camera, playerGroup, roomArea, scene, updateRoomLighting } from './js/core/scene.js';
import { host as pluginHost } from './app.js';
import { renderRoom, updateBrowOverlays, updateCamera, updateWallCutaway } from './js/player/camera.js';
import {
  isInCorridor,
  isInEmptyRoom,
  isUsingEmptyDoor,
  getAdjacentRoomNumber,
  jump,
  readMoveInput,
  updateDoors,
  updateCrouchJump,
  updatePlayerMovement
} from './js/player/movement.js';
import {
  applyFirstPersonSwing,
  gaitSpeed,
  isFirstPersonSwing,
  keepProneAboveFloor,
  runBlend,
  setRunBlend,
  setSprintBlend,
  setWalkBlend,
  sprintBlend,
  updateEmote,
  walkBlend,
  walkCycle
} from './js/avatar/pose.js';
import { sitState, updateSitting } from './js/player/sitting.js';
import { initCollectibles, updateCollectibles, updatePickups } from './plugins/collect/collect.js';
import { monitorOpen, placeScreenFrame, projectLiveScreen } from './plugins/monitor/monitor.js';
import { setFrameDt } from './js/player/photo.js';
import { updateBuild, updatePcAssemblyOutline, updatePcSelectionView } from './plugins/pc-build/station.js';

import { isVrPresenting } from './js/player/gamepad.js';
import { getLocalAvatarController } from './js/avatar/avatar-controller.js';

// ==========================================
// 12. メインループ
// ==========================================
const { timer } = app;

let avatarFrameError = null;
let playerVisible = true;
function update(dt) {
  setFrameDt(dt);

  updateDoors(dt);
  updateCrouchJump(dt);
  const isMoving = updatePlayerMovement(dt, readMoveInput());
  const walkingToSeat = updateSitting(dt, isMoving);
  updateCollectibles(timer.getElapsed());
  updatePickups(dt);
  const walkingToPc = updateBuild(dt, isMoving);

  // 歩行・走行の振り幅は急に切り替えず、滑らかに増減させる
  const walking = sitState.active ? walkingToSeat : (isMoving && !jump.active) || walkingToPc;
  setWalkBlend(THREE.MathUtils.damp(walkBlend, walking ? 1 : 0, 10, dt));
  // 速度が小走り（約2.6 m/s）を超えたら走るフォームにする
  const speedNow = walking ? gaitSpeed : 0;
  setRunBlend(THREE.MathUtils.damp(runBlend, THREE.MathUtils.smoothstep(speedNow, 2.4, 2.9), 6, dt));
  setSprintBlend(THREE.MathUtils.damp(sprintBlend, THREE.MathUtils.smoothstep(speedNow, 3.0, 4.2), 6, dt));
  updateEmote(dt);
  const firstPersonSwing = isFirstPersonSwing();
  try {
    getLocalAvatarController().update(dt, {
      pose: [sitState.blend, 0, 0, 0, walkBlend, runBlend, sprintBlend, walkCycle]
    });
    if (currentVrm && !firstPersonSwing) currentVrm.update(dt);
    keepProneAboveFloor();
    avatarFrameError = null;
  } catch (error) {
    const message = String(error?.message || error);
    if (avatarFrameError !== message) console.error('Local avatar update failed', error);
    avatarFrameError = message;
  }

  updateMultiplayer(dt);
  if (!isVrPresenting()) updateCamera(dt);
  if (firstPersonSwing && !avatarFrameError) {
    try {
      applyFirstPersonSwing();
      if (currentVrm) currentVrm.update(dt);
    } catch (error) {
      console.error('First person avatar update failed', error);
    }
  }
  const workbenchCamera = updatePcSelectionView();
  const renderCamera = workbenchCamera || camera;
  const doorOpen = entranceDoor.rotation.y !== 0;
  const corridor = isInCorridor();
  const empty = isInEmptyRoom();
  const lightKey = empty ? `room.${getAdjacentRoomNumber()}.light` : 'room.8.light';
  updateRoomLighting(corridor || pluginHost.plugins.get('lights').isOn(lightKey));
  const emptyOpen = isUsingEmptyDoor();
  roomArea.visible = (!corridor && !empty && !emptyOpen) || doorOpen;
  corridorGroup.visible = corridor || doorOpen || emptyOpen;
  const adjacentNumber = getAdjacentRoomNumber();
  for (const [n, room] of adjacentRoomEntries)
    room.group.visible = corridor || ((empty || emptyOpen) && Number(n) === adjacentNumber);
  updateWallCutaway(renderCamera.position);
  updateBrowOverlays();
  updatePcAssemblyOutline();
  playerVisible = playerGroup.visible;
  if (workbenchCamera) playerGroup.visible = false;
  renderRoom(scene, renderCamera);
  return { camera: renderCamera, rendered: true };
}

// 描画と frame フックの後に行う処理（ほかの frame の処理より後に呼ぶ）
hooks.on(
  'frame',
  (dt, renderCamera) => {
    if (document.documentElement.dataset.roomReady !== 'true') document.documentElement.dataset.roomReady = 'true';
    playerGroup.visible = playerVisible;
    if (monitorOpen) placeScreenFrame();
    else projectLiveScreen(renderCamera);
  },
  { priority: 1000 }
);

// 部屋の什器は動かないため、行列の毎フレーム再計算を止める
const adjacentRoomEntries = Object.entries(adjacentRooms);
const movingParts = new Set([
  entranceDoor,
  rackDoor,
  fanRotor,
  ...Object.values(fridgeDoors),
  ...adjacentRoomEntries.map(([, r]) => r.door)
]);
const staticGroups = [roomGroup, entranceGroup, corridorGroup, ...adjacentRoomEntries.map(([, r]) => r.group)];
for (const group of staticGroups) {
  group.updateMatrixWorld(true);
  group.traverse((obj) => {
    obj.matrixAutoUpdate = movingParts.has(obj);
  });
}
// 什器のメッシュを同じマテリアルごとにまとめ、描画呼び出しを減らす（?nobatch で無効にできる）
if (!new URLSearchParams(location.search).has('nobatch')) {
  mergeStaticMeshes(staticGroups, collectReferencedObjects([roomModule, corridorModule, room7Module, room9Module]));
}

// デバッグパネルはエモートなどを参照するため、すべての定義が終わってから作る
initMultiplayer();
initCollectibles();
updateKeyHints();
setupDebugPanel();
app.start(update);
restoreAvatarSession();
