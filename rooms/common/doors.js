// 部屋どうしのつながり。どの部屋（room8・corridor・room7・room9）にいるかは metaroom の portal が管理し、
// 部室の入口・隣の部屋の扉・ラックの扉の開け閉めは doors プラグイン（plugins/doors）が行う
import portal from 'metaroom/plugins/portal';
import doors, { lang as doorsLang } from '../../plugins/doors/index.js';
import { adjacentRooms } from './adjacent-rooms.js';
import { corrNorthZ, doorHingeX, doorPassageX, doorPivotZ, doorSeamX } from './layout.js';
import { entranceDoor, entranceHandle, rackDoor, rackHandle, worldMaxZ } from '../room8/structure.js';
import { advanceGait, playEmote } from '../../avatar/pose.js';
import { playSfxAt } from '../../audio.js';
import { addLang, hooks, host } from '../../app.js';
import { player, playerGroup } from '../../player/player.js';
import { VIEW, wrapAngle } from '../../util.js';
import { buildState } from '../../plugins/pc-build/station.js';

const PLAYER_RADIUS = 0.26;
const posture = {
  isProne: () => player.movement.isProne(),
  isJumping: () => player.movement.jump.active,
  isSitting: () => player.sitState.active
};
// PC の組み立て中は、ドアを使わない
const canUseDoors = () => buildState.phase === 'none';
addLang(doorsLang);
host.use(
  portal({
    area: 'room8',
    player: { group: playerGroup, radius: PLAYER_RADIUS },
    view: { firstPerson: () => player.view.state.mode === VIEW.FIRST, yaw: () => player.view.state.yaw },
    posture,
    canUse: canUseDoors,
    advanceGait,
    wrapAngle
  })
);
host.use(
  doors({
    world: { entranceDoor, entranceHandle, rackDoor, rackHandle, adjacentRooms },
    layout: { doorHingeX, doorPassageX, doorPivotZ, doorSeamX, corrNorthZ, worldMaxZ },
    player: { group: playerGroup, radius: PLAYER_RADIUS },
    posture,
    canUse: canUseDoors,
    playEmote,
    playSfx: playSfxAt,
    wrapAngle,
    shared: { rack: 'room.8.rack', entrances: { 7: 'room.7.door', 8: 'room.8.door', 9: 'room.9.door' } }
  })
);
export const {
  getAdjacentRoomNumber,
  getAdjacentRoomX,
  isInEmptyRoom,
  isUsingEmptyDoor,
  isInCorridor,
  isUsingEntrance,
  isUsingDoor,
  rackHandleDistance,
  canUseRack,
  setRackOpen,
  updateDoors,
  applyRemoteRack,
  readEntranceOpen,
  applyRemoteEntrance
} = host.plugins.get('doors');
// 扉の開け閉め・くぐる間は、姿勢を変えず、座らない。入口をくぐる間は、しゃがみ・ジャンプで高さを変えない
hooks.guard('player:posture', () => !isUsingDoor());
hooks.guard('player:lie-down', () => !isUsingDoor());
hooks.guard('player:sit', () => !isUsingDoor());
hooks.guard('player:height', () => !isUsingEntrance());
