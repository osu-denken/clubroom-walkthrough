import fan, { lang as fanLang } from '../../plugins/fan/index.js';
import fridge, { lang as fridgeLang } from '../../plugins/fridge/index.js';
import lights, { lang as lightsLang } from '../../plugins/lights/index.js';
import whiteboard, { lang as whiteboardLang } from '../../plugins/whiteboard/index.js';
import { lang as paintLang } from 'metaroom/plugins/paint';
import { adjacentRooms } from '../common/adjacent-rooms.js';
import {
  fanRotor,
  fridgeDoors,
  fridgeTarget,
  movableFurniture,
  roomLightBarMat,
  roomLightSwitch,
  roomLightSwitchMat,
  toWorldZ,
  whiteboardTex
} from './structure.js';
import { playSfxAt } from '../../app.js';
import { addLang } from '../../app.js';
import { dialog, host } from '../../app.js';
import { buildSettingRow } from 'metaroom';
import collect from '../../plugins/collect/index.js';
import items from './items.json';
import { buildState, pcBuild, pcSelectionOpen, resetPcBuild } from '../../plugins/pc-build/station.js';
import { distToPlayer, player, playerGroup, roomArea } from '../common/player.js';
import { isFurnitureIdCarried } from '../../plugins/furniture/carry.js';

// 部室の物は、部室の中にいる間だけ操作できる（廊下・隣の部屋では、出入口などの stage: first の操作だけを選ぶ）
host.hooks.filter(
  'action:select',
  (best, list) =>
    player.areas.currentId() === 'room8' || list.some(([entry, action]) => entry.stage === 'first' && action === best)
      ? best
      : null,
  { priority: 10 }
);
// 部室に固有のプラグイン（plugins/）を登録する。共有状態のキーは、移行前の版と通信できるよう同じものを使う
addLang(fanLang);
addLang(fridgeLang);
addLang(lightsLang);
host.use(
  fan({
    rotor: fanRotor,
    target: movableFurniture.get('fan').target,
    isCarried: () => isFurnitureIdCarried('fan'),
    sharedKey: 'room.8.fan'
  })
);
host.use(
  fridge({
    doors: fridgeDoors,
    target: fridgeTarget,
    currentArea: () => player.areas.currentId(),
    canUse: () => !player.sitState.active && !player.movement.jump.active && playerGroup.position.y <= 0,
    part: () => (player.movement.state.crouchBlend > 0.45 ? 'lower' : 'upper'),
    // 扉の音は冷蔵庫の位置で鳴らし、参加者の画面でも鳴らす
    playSfx: (name) => playSfxAt(`doors/${name}`, { x: fridgeTarget.x, y: 1, z: fridgeTarget.wz }),
    sharedKey: 'room.8.fridge'
  })
);

// 拾う物（隠しアイテムと PC パーツ）。集めた PC パーツは参加者と共有する
host.use(
  collect({
    items,
    parent: roomArea,
    toWorldZ,
    pcParts: {
      ids: () => pcBuild.partIds,
      clone: (id) => pcBuild.clonePart(id),
      isInstalled: (id) => pcBuild.isInstalled(id),
      busy: () => pcBuild.busy || pcSelectionOpen || buildState.phase !== 'none'
    },
    sharedKey: 'room.8.items'
  })
);

// ホワイトボード。絵は参加者と共有する
addLang(paintLang);
addLang(whiteboardLang);
host.use(whiteboard({ texture: whiteboardTex, sharedKey: 'room.8.whiteboard' }));

// 部室（8）と隣の空き部屋（7・9）の照明
host.use(
  lights({
    switches: [
      {
        key: 'room.8.light',
        target: roomLightSwitch,
        barMat: roomLightBarMat,
        switchMat: roomLightSwitchMat,
        area: 'room8'
      },
      ...[7, 9].map((n) => ({
        key: `room.${n}.light`,
        target: adjacentRooms[n].lightSwitch,
        barMat: adjacentRooms[n].barMat,
        switchMat: adjacentRooms[n].switchMat,
        area: `room${n}`
      }))
    ],
    currentArea: () => player.areas.currentId(),
    canUse: () => !player.sitState.active && !player.movement.isProne() && playerGroup.position.y <= 0,
    distanceTo: distToPlayer
  })
);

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
          void resetPcBuild();
        }
      }
    ];
    for (const action of actions) panel.append(buildSettingRow({ type: 'button', button: '実行', ...action }, []));
    return panel;
  }
});
