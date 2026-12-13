import fan, { lang as fanLang } from '../../plugins/fan/index.js';
import fridge, { lang as fridgeLang } from '../../plugins/fridge/index.js';
import lights, { lang as lightsLang } from '../../plugins/lights/index.js';
import { adjacentRooms } from '../common/adjacent-rooms.js';
import {
  fanRotor,
  fridgeDoors,
  fridgeTarget,
  movableFurniture,
  roomLightBarMat,
  roomLightSwitch,
  roomLightSwitchMat
} from './structure.js';
import { playSfxAt } from '../../audio.js';
import { addLang } from '../../app.js';
import { host } from '../../app.js';
import { distToPlayer, playerGroup } from '../../player/player.js';
import {
  movementState,
  getAdjacentRoomNumber,
  isInCorridor,
  isInEmptyRoom,
  isProne,
  jump
} from '../../player/movement.js';
import { sitState } from '../../player/sitting.js';
import { isFurnitureIdCarried } from '../../plugins/furniture/carry.js';

// 部室の物は、部室の中にいる間だけ操作できる（廊下・隣の部屋では、出入口などの stage: first の操作だけを選ぶ）
host.hooks.filter(
  'action:select',
  (best, list) =>
    (!isInCorridor() && !isInEmptyRoom()) || list.some(([entry, action]) => entry.stage === 'first' && action === best)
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
    canUse: () => !sitState.active && !jump.active && playerGroup.position.y <= 0,
    part: () => (movementState.crouchBlend > 0.45 ? 'lower' : 'upper'),
    // 扉の音は冷蔵庫の位置で鳴らし、参加者の画面でも鳴らす
    playSfx: (name) => playSfxAt(`doors/${name}`, { x: fridgeTarget.x, y: 1, z: fridgeTarget.wz }),
    sharedKey: 'room.8.fridge'
  })
);

// 部室（8）と隣の空き部屋（7・9）の照明
host.use(
  lights({
    switches: [
      {
        key: 'room.8.light',
        target: roomLightSwitch,
        barMat: roomLightBarMat,
        switchMat: roomLightSwitchMat,
        isHere: () => !isInCorridor() && !isInEmptyRoom()
      },
      ...[7, 9].map((n) => ({
        key: `room.${n}.light`,
        target: adjacentRooms[n].lightSwitch,
        barMat: adjacentRooms[n].barMat,
        switchMat: adjacentRooms[n].switchMat,
        isHere: () => isInEmptyRoom() && getAdjacentRoomNumber() === n
      }))
    ],
    canUse: () => !sitState.active && !isProne() && playerGroup.position.y <= 0,
    distanceTo: distToPlayer
  })
);
