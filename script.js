import './app.js';
import { initMultiplayer, updateMultiplayer } from './multiplayer/multiplayer.js';
import { restoreAvatarSession } from './avatar/avatar-loader.js';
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
import './rooms/common/camera.js';
import { updateKeyHints } from './player/key-bindings.js';
import './player/gamepad.js';
import './player/movement.js';
import './avatar/pose.js';
import './audio.js';
import './player/sitting.js';
// ホワイトボード（調べる物の command whiteboard.open を登録する）
import './plugins/whiteboard/setup.js';
import './plugins/monitor/monitor.js';
import './player/photo.js';
import './ui/radial-menu.js';
import './plugins/pc-build/station.js';
import { setupDebugPanel } from './ui/debug.js';
import { camera, player, playerGroup, roomArea, updateRoomLighting } from './player/player.js';
import { host as pluginHost } from './app.js';
import { updateWallCutaway } from './rooms/common/camera.js';
import {
  isInCorridor,
  isInEmptyRoom,
  isUsingEmptyDoor,
  getAdjacentRoomNumber,
  updateDoors
} from './player/movement.js';
import { sitState } from './player/sitting.js';
import { initCollectibles, updateCollectibles, updatePickups } from './plugins/collect/collect.js';
import { monitorOpen, placeScreenFrame, projectLiveScreen } from './plugins/monitor/monitor.js';
import { updateBuild, updatePcAssemblyOutline } from './plugins/pc-build/station.js';

// ==========================================
// 12. メインループ
// ==========================================
const { timer } = app;

// 毎フレームの更新は createPlayer の update が行い、部室の処理はフックで加える
hooks.on('player:before-update', (dt) => updateDoors(dt));
// 拾える物の回転と、PC の前へ歩く動作（歩いている間は歩行のポーズにする）
hooks.filter('player:walking', (walking, dt) => {
  updateCollectibles(timer.getElapsed());
  updatePickups(dt);
  const walkingToPc = updateBuild(dt, walking);
  return sitState.active ? walking : walking || walkingToPc;
});
hooks.on('player:update', (dt) => updateMultiplayer(dt));
let playerVisible = true;
// 描画の直前に、いる場所に合わせて部屋の表示と明るさ・壁の切り抜きを決める
hooks.on('player:render', (renderCamera) => {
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
  updatePcAssemblyOutline();
  // 作業台のカメラで描画する間は、自分のアバターを隠す
  playerVisible = playerGroup.visible;
  if (renderCamera !== camera) playerGroup.visible = false;
});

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
app.start((dt) => player.update(dt));
restoreAvatarSession();
