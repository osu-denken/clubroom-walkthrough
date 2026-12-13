import './app.js';
import { initMultiplayer, updateMultiplayer } from './plugins/multiplayer/index.js';
import { restoreAvatarSession } from './plugins/avatar/loader.js';
import { entranceDoor, entranceGroup, rackDoor, roomGroup, fanRotor, fridgeDoors } from './rooms/room8/structure.js';
import { corridorGroup } from './rooms/corridor/structure.js';
import { adjacentRooms } from './rooms/common/adjacent-rooms.js';
import * as roomModule from './rooms/room8/structure.js';
import * as corridorModule from './rooms/corridor/structure.js';
import * as room7Module from './rooms/room7/structure.js';
import * as room9Module from './rooms/room9/structure.js';
import { collectReferencedObjects, mergeStaticMeshes } from 'metaroom/static-batch.js';
import './rooms/room8/plugins.js';
import { app, hooks } from './app.js';
import './rooms/common/player.js';
import './rooms/common/camera.js';
import './rooms/common/doors.js';
import './plugins/avatar/pose.js';
import './plugins/monitor/monitor.js';
import './plugins/collect/inventory.js';
import './plugins/furniture/controls.js';
import './plugins/pc-build/station.js';
import debug from './plugins/debug/index.js';
import { currentAvatarRoot, riggedBones } from './plugins/avatar/loader.js';
import { debugPose, emoteRegistry, playEmote, updateDebugSkeleton } from './plugins/avatar/pose.js';
import { camera, player, playerGroup, updateRoomLighting } from './rooms/common/player.js';
import { host as pluginHost } from './app.js';
import { updateWallCutaway } from './rooms/common/camera.js';
import { isInCorridor, isUsingEmptyDoor, getAdjacentRoomNumber, updateDoors } from './rooms/common/doors.js';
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
  return player.sitState.active ? walking : walking || walkingToPc;
});
hooks.on('player:update', (dt) => updateMultiplayer(dt));
let playerVisible = true;
// 開いたドアの向こうのエリアも表示する（廊下からは両隣の部屋も見える）
hooks.filter('area:visible', (visible, id) => {
  if (visible) return true;
  const entranceOpen = entranceDoor.rotation.y !== 0;
  const emptyOpen = isUsingEmptyDoor();
  if (id === 'room8') return entranceOpen;
  if (id === 'corridor') return entranceOpen || emptyOpen;
  return isInCorridor() || (emptyOpen && id === `room${getAdjacentRoomNumber()}`);
});
// 描画の直前に、いるエリアに合わせて明るさと壁の切り抜きを決める
hooks.on('player:render', (renderCamera) => {
  updateRoomLighting(pluginHost.plugins.get('lights').isLit(player.areas.currentId()));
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
pluginHost.use(
  debug({
    avatar: {
      root: () => currentAvatarRoot,
      rig: () => riggedBones,
      pose: debugPose,
      emotes: emoteRegistry,
      play: (id) => playEmote(id),
      updateSkeleton: updateDebugSkeleton
    }
  })
);
app.start((dt) => player.update(dt));
restoreAvatarSession();
