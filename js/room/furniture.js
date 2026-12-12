import objectMove, { lang } from 'metaroom/plugins/object-move';
import { movableFurniture, seats, halfW, halfD, ROOM_Z_OFFSET, fanRotor } from '../../structure/room.js';
import { addLang } from '../core/i18n.js';
import { colliders, showToast, wrapAngle } from '../core/util.js';
import { host as pluginHost } from '../core/plugin-host.js';

// metaroom の object-move プラグインに、部室の家具と機能を渡す。
// 次の機能は家具の処理と互いに import し合うため、読み込みが終わってから使う
const mods = {};
const loaded = Promise.all([
  import('../multiplayer/multiplayer.js'),
  import('../player/sitting.js'),
  import('../core/scene.js'),
  import('../player/movement.js'),
  import('./interact.js'),
  import('../player/photo.js')
]).then(([multiplayer, sitting, scene, movement, interaction, photo]) =>
  Object.assign(mods, { multiplayer, sitting, scene, movement, interaction, photo })
);
const ready = (fn) => (...args) => loaded.then(() => fn(...args));

addLang(lang);
pluginHost.use(
  objectMove({
    objects: movableFurniture,
    // 入口の前（奥行きの端から 0.85 m）には置けない
    area: { halfW, halfD, zOffset: ROOM_Z_OFFSET, allow: (x, z) => z <= halfD - 0.85 },
    seats,
    colliders,
    player: () => mods.scene.playerGroup,
    locks: () => mods.multiplayer.sharedLocks,
    flush: (key) => mods.multiplayer.flushSharedState(key),
    isSeated: () => mods.sitting.sitState.active,
    canCarry: () => {
      const { movement } = mods;
      return !(
        movement.isProne() ||
        movement.jump.active ||
        movement.isUsingDoor() ||
        movement.isInCorridor() ||
        movement.isInEmptyRoom() ||
        mods.photo.photoMode
      );
    },
    ui: {
      isOpen: () => mods.interaction.uiModal,
      open: () => {
        mods.interaction.hideInspect();
        mods.interaction.setUiModal(true);
      },
      close: () => mods.interaction.setUiModal(false)
    },
    // 扇風機を持っている間も羽根を回す
    syncCarry: (id, model) => {
      if (id !== 'fan') return;
      const rotor = model.getObjectByName('portable-fan-rotor');
      if (!rotor) return;
      rotor.rotation.z = fanRotor.rotation.z;
      rotor.updateMatrix();
    },
    showToast,
    wrapAngle,
    // 家具の位置の共有キーは、移行前の版と通信できるよう furniture.<家具の ID> のままにする
    keyPrefix: 'furniture.'
  })
);
export const furniture = pluginHost.plugins.get('object-move');

export const {
  read: readFurniture,
  validate: validateFurniture,
  apply: applyFurniture,
  CARRY_DISTANCE,
  CARRY_REACH,
  CARRY_LIFT,
  getCarry: getFurnitureCarry,
  validateCarry: validateFurnitureCarry,
  advanceRemoteCarry,
  carryPlacement,
  isCarried: isFurnitureIdCarried,
  isSeatCarried: isFurnitureCarried,
  carriedColliders: portableFurnitureColliders,
  carryBusy: furnitureCarryBusy,
  sampleCarry: sampleFurnitureCarry,
  updateCarry: updateCarriedFurniture,
  rotateCarry: rotateCarriedFurniture,
  canPlaceCarry: canPlaceCarriedFurniture,
  placeCarry: placeCarriedFurniture,
  cancelCarry: cancelFurnitureCarry
} = furniture;
export const editFurniture = ready(furniture.edit);
export const beginFurnitureCarry = ready(furniture.beginCarry);
