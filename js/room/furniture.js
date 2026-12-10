import { createFurniture, lang } from 'metaroom/plugins/furniture';
import { movableFurniture, seats, halfW, halfD, ROOM_Z_OFFSET, fanRotor } from '../../structure/room.js';
import { addLang, t } from '../core/i18n.js';
import { colliders, showToast, wrapAngle } from '../core/util.js';
import { hooks, host as pluginHost } from '../core/plugin-host.js';

// metaroom の furniture プラグインに、部室の家具と機能を渡す
addLang(lang);
export const furniture = createFurniture({
  world: { movableFurniture, seats, halfW, halfD, zOffset: ROOM_Z_OFFSET, rotorSource: fanRotor },
  colliders,
  showToast,
  wrapAngle,
  t,
  hooks,
  modules: {
    multiplayer: () => import('../multiplayer/multiplayer.js'),
    sitting: () => import('../player/sitting.js'),
    scene: () => import('../core/scene.js'),
    util: () => import('../core/util.js'),
    movement: () => import('../player/movement.js'),
    interaction: () => import('./interact.js'),
    photo: () => import('../player/photo.js')
  }
});

// 家具の位置を参加者と共有する（キーは furniture.<家具の ID>）
for (const id of movableFurniture.keys())
  pluginHost.shared.define('furniture.' + id, {
    read: () => furniture.readFurniture(id),
    apply: (v) => furniture.applyFurniture(id, v),
    validate: (v) => furniture.validateFurniture(id, v),
    equal: (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i])
  });

export const {
  readFurniture,
  validateFurniture,
  applyFurniture,
  editFurniture,
  CARRY_DISTANCE,
  CARRY_REACH,
  CARRY_LIFT,
  getFurnitureCarry,
  validateFurnitureCarry,
  advanceRemoteCarry,
  carryPlacement,
  isFurnitureIdCarried,
  isFurnitureCarried,
  portableFurnitureColliders,
  furnitureCarryBusy,
  sampleFurnitureCarry,
  updateCarriedFurniture,
  beginFurnitureCarry,
  rotateCarriedFurniture,
  canPlaceCarriedFurniture,
  placeCarriedFurniture,
  cancelFurnitureCarry
} = furniture;
