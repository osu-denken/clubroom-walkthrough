import './app.js';
import { restoreAvatarSession } from './plugins/avatar/loader.js';
import { entranceDoor, entranceGroup, roomGroup } from './rooms/room8/structure.js';
import { corridorGroup } from './rooms/corridor/structure.js';
import { adjacentRooms } from './rooms/common/adjacent-rooms.js';
import * as roomModule from './rooms/room8/structure.js';
import * as corridorModule from './rooms/corridor/structure.js';
import * as room7Module from './rooms/room7/structure.js';
import * as room9Module from './rooms/room9/structure.js';
import { collectReferencedObjects, freezeStatic, mergeStaticMeshes } from 'metaroom/static-batch.js';
import './rooms/room8/plugins.js';
import { app, hooks } from './app.js';
import './rooms/common/scene.js';
import './rooms/common/camera.js';
import './rooms/common/doors.js';
import { updateRoomLighting } from './rooms/common/scene.js';
import { player } from './plugins/player/index.js';
import { camera } from './app.js';

const playerGroup = player.group;
import { host as pluginHost } from './app.js';
import { updateWallCutaway } from './rooms/common/camera.js';

// ==========================================
// 12. メインループ
// ==========================================

// 毎フレームの更新は createPlayer の update が行い、部室の処理はフックで加える
let playerVisible = true;
// 開いたドアの向こうのエリアも表示する。部屋からは廊下、廊下からはドアの開いた部屋が見える
const roomDoors = {
  room8: entranceDoor,
  ...Object.fromEntries(Object.entries(adjacentRooms).map(([n, room]) => [`room${n}`, room.door]))
};
const isDoorOpen = (id) => Boolean(roomDoors[id]) && roomDoors[id].rotation.y !== 0;
hooks.filter('area:visible', (visible, id) => {
  if (visible) return true;
  const here = player.areas.currentId();
  return id === 'corridor' ? isDoorOpen(here) : here === 'corridor' && isDoorOpen(id);
});
// 描画の直前に、いるエリアに合わせて明るさと壁の切り抜きを決める
hooks.on('player:render', (renderCamera) => {
  updateRoomLighting(pluginHost.plugins.get('lights').isLit(player.areas.currentId()));
  updateWallCutaway(renderCamera.position);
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
    const monitor = pluginHost.plugins.get('monitor');
    if (monitor.isOpen()) monitor.placeScreenFrame();
    else monitor.projectLiveScreen(renderCamera);
  },
  { priority: 1000 }
);

// 部屋の什器は動かないため、行列の毎フレーム再計算を止める（扉・羽根など、userData.moving を付けた部品は除く）
const staticGroups = [
  roomGroup,
  entranceGroup,
  corridorGroup,
  ...Object.values(adjacentRooms).flatMap((room) => [room.group, room.entrance])
];
freezeStatic(staticGroups);
// 什器のメッシュを同じマテリアルごとにまとめ、描画呼び出しを減らす（?nobatch で無効にできる）
if (!new URLSearchParams(location.search).has('nobatch')) {
  mergeStaticMeshes(staticGroups, collectReferencedObjects([roomModule, corridorModule, room7Module, room9Module]));
}

// 部屋が登録した家具と拾う物を、プラグインに渡す
pluginHost.plugins.get('furniture-carry').init();
pluginHost.plugins.get('collect').init();
app.start((dt) => player.update(dt));
restoreAvatarSession();
