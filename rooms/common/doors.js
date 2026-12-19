// 部屋どうしのつながり。扉の形と寸法を doors プラグイン（plugins/doors）に渡す
import { host } from '../../app.js';
import { entranceDoor, entranceHandle, rackDoor, rackHandle, worldMaxZ } from '../room8/structure.js';
import { adjacentRooms } from './adjacent-rooms.js';
import { gameDoor } from '../corridor/structure.js';
import { corrNorthZ, corrSouthZ, doorHingeX, doorPassageX, doorPivotZ, doorSeamX, gameDoorPassageX } from './layout.js';

host.registries.register('door-world', 'clubroom', {
  world: { entranceDoor, entranceHandle, rackDoor, rackHandle, adjacentRooms, gameDoor },
  layout: { doorHingeX, doorPassageX, doorPivotZ, doorSeamX, corrNorthZ, corrSouthZ, worldMaxZ, gameDoorPassageX }
});
const doors = host.plugins.get('doors');
doors.init();
export const { isInCorridor, isUsingEntrance } = doors;
