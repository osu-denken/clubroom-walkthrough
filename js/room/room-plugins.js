import fan, { lang as fanLang } from '../../plugins/fan/index.js';
import fridge, { lang as fridgeLang } from '../../plugins/fridge/index.js';
import { fanRotor, fridgeDoors, fridgeTarget, movableFurniture } from '../../structure/room.js';
import { playSfx } from '../core/audio.js';
import { addLang } from '../core/i18n.js';
import { host } from '../core/plugin-host.js';
import { playerGroup } from '../core/scene.js';
import { crouchBlend, jump } from '../player/movement.js';
import { sitState } from '../player/sitting.js';
import { isFurnitureIdCarried } from './furniture.js';

// 部室に固有のプラグイン（plugins/）を登録する。共有状態のキーは、移行前の版と通信できるよう同じものを使う
addLang(fanLang);
addLang(fridgeLang);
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
    part: () => (crouchBlend > 0.45 ? 'lower' : 'upper'),
    playSfx,
    sharedKey: 'room.8.fridge'
  })
);
