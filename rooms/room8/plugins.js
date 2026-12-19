import { adjacentRooms } from '../common/adjacent-rooms.js';
import { corrNorthZ, corrSouthZ, gameDoorPassageX, doorPassageX } from '../common/layout.js';
import {
  fanRotor,
  movableFurniture,
  roomLightBarMat,
  roomLightSwitch,
  roomLightSwitchMat,
  ROOM_Z_OFFSET,
  halfD,
  halfW,
  objects,
  seats
} from './structure.js';
import { dialog, host } from '../../app.js';
import { buildSettingRow } from 'metaroom';
import items from './items.json';
import { player } from '../../plugins/player/index.js';

// 部室の物は、部室の中にいる間だけ操作できる（廊下・隣の部屋では、出入口などの stage: first の操作だけを選ぶ）。
// 持ち出した家具（target.area が置いたエリア）は、置いたエリアにいる間だけ操作できる
host.hooks.filter(
  'action:select',
  (best, list) =>
    (best?.target?.area ?? 'room8') === player.areas.currentId() ||
    list.some(([entry, action]) => entry.stage === 'first' && action === best)
      ? best
      : null,
  { priority: 10 }
);
// 部室に固有のプラグイン（plugins/）を登録する
// 家具の持ち運び。持ったまま廊下・隣の部屋へ出られ、そこにも置ける。入口の前（部屋の奥行きの端から 0.85 m、
// 廊下では各部屋の入口から 0.9 m）には置けない
const roomXs = [0, ...Object.values(adjacentRooms).map((room) => room.group.position.x)];
const otherArea = (id, allow) => {
  const area = player.areas.get(id);
  return {
    bounds: area.bounds,
    // group は scene.js が後から設定するため、使うときに読む
    get group() {
      return area.group;
    },
    colliders: () => area.colliders?.() ?? [],
    allow
  };
};
const placeAreas = {
  corridor: otherArea(
    'corridor',
    (x, wz, r) =>
      (wz - r > corrNorthZ + 0.9 || roomXs.every((roomX) => Math.abs(x - (roomX + doorPassageX)) > 0.9 + r)) &&
      (wz + r < corrSouthZ - 0.9 || Math.abs(x - gameDoorPassageX) > 0.9 + r)
  ),
  ...Object.fromEntries(
    Object.keys(adjacentRooms).map((n) => [`room${n}`, otherArea(`room${n}`, (_x, wz) => wz <= halfD - 0.85)])
  )
};
host.registries.register('carry-room', 'room8', {
  movable: movableFurniture,
  seats,
  colliders: objects.colliders,
  area: { halfW, halfD, zOffset: ROOM_Z_OFFSET, allow: (x, z) => z <= halfD - 0.85 },
  areas: placeAreas,
  // 扇風機を持っている間も羽根を回す
  syncCarry: (id, model) => {
    if (id !== 'fan') return;
    const rotor = model.getObjectByName('portable-fan-rotor');
    if (!rotor) return;
    rotor.rotation.z = fanRotor.rotation.z;
    rotor.updateMatrix();
  }
});

// 部室の座れる場所（player プラグイン）
host.registries.register('seats', 'room8', () => seats);

// 拾う物（隠しアイテムと PC パーツの置き場所。collect プラグイン）
for (const item of items) host.registries.register('collectible', item.id, item);

// 部室（8）と隣の空き部屋（7・9）の照明のスイッチ（lights プラグイン）
host.registries.register('light-switch', 'room.8.light', {
  area: 'room8',
  target: roomLightSwitch,
  barMat: roomLightBarMat,
  switchMat: roomLightSwitchMat
});
for (const n of [7, 9])
  host.registries.register('light-switch', `room.${n}.light`, {
    area: `room${n}`,
    target: adjacentRooms[n].lightSwitch,
    barMat: adjacentRooms[n].barMat,
    switchMat: adjacentRooms[n].switchMat
  });

// 設定画面の「データ」の節（拾ったアイテムと組み立てた PC を元に戻す）
host.settings.add({
  id: 'data',
  order: 100,
  label: 'データ',
  icon: 'database',
  build: () => {
    const panel = document.createDocumentFragment();
    const actions = [
      {
        label: 'アイテムをリセット',
        // 確認のダイアログを開くため、先に設定画面を閉じる
        run: () => {
          dialog.closeDialog();
          host.plugins.get('collect').reset();
        }
      },
      {
        label: 'PCを分解する',
        run: () => {
          dialog.closeDialog();
          void host.plugins.get('pc-build').reset();
        }
      }
    ];
    for (const action of actions) panel.append(buildSettingRow({ type: 'button', button: '実行', ...action }, []));
    return panel;
  }
});
