import './app.js';
import { initMultiplayer, updateMultiplayer } from './multiplayer/multiplayer.js';
import { restoreAvatarSession, } from './avatar/avatar-loader.js';
import { entranceDoor, entranceGroup, rackDoor, roomGroup, fanRotor, fridgeDoors } from './rooms/room8/structure.js';
import { corridorGroup } from './rooms/corridor/structure.js';
import { adjacentRooms } from './rooms/common/adjacent-rooms.js';
import * as roomModule from './rooms/room8/structure.js';
import * as corridorModule from './rooms/corridor/structure.js';
import * as room7Module from './rooms/room7/structure.js';
import * as room9Module from './rooms/room9/structure.js';
import { collectReferencedObjects, mergeStaticMeshes } from 'metaroom/static-batch.js';
import './plugins/chat/chat.js';
import './rooms/room8/plugins.js';
import { app, hooks } from './app.js';
import './util.js';
import './plugins/achievements/achievement.js';
import './ui/debug-log.js';
import './ui/debug.js';
import './player/player.js';
import './player/camera.js';
import { updateKeyHints } from './player/key-bindings.js';
import './player/movement.js';
import './avatar/pose.js';
import './audio.js';
import './player/sitting.js';
import './player/interact.js';
import './plugins/monitor/monitor.js';
import './player/photo.js';
import './ui/radial-menu.js';
import './plugins/pc-build/station.js';
import { setupDebugPanel } from './ui/debug.js';
import { camera, player, playerGroup, roomArea, scene, updateRoomLighting } from './player/player.js';
import { host as pluginHost } from './app.js';
import { renderRoom, updateBrowOverlays, updateCamera, updateWallCutaway } from './player/camera.js';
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
} from './player/movement.js';
import { sitState, updateSitting } from './player/sitting.js';
import { initCollectibles, updateCollectibles, updatePickups } from './plugins/collect/collect.js';
import { monitorOpen, placeScreenFrame, projectLiveScreen } from './plugins/monitor/monitor.js';
import { setFrameDt } from './player/photo.js';
import { updateBuild, updatePcAssemblyOutline, updatePcSelectionView } from './plugins/pc-build/station.js';

import { isVrPresenting } from './player/gamepad.js';

// ==========================================
// 12. メインループ
// ==========================================
const { timer } = app;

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

  // 歩行のポーズ・エモート・首の向き・表情は createPlayer が更新する
  const walking = sitState.active ? walkingToSeat : (isMoving && !jump.active) || walkingToPc;
  player.updatePose(dt, walking);

  updateMultiplayer(dt);
  if (!isVrPresenting()) updateCamera(dt);
  player.updateFirstPersonPose(dt);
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
