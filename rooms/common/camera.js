import { adjacentRooms } from './adjacent-rooms.js';
import { corridorGroup, corridorSurfaces } from '../corridor/structure.js';
import {
  roomGroup,
  roomSurfaces,
  entranceGroup,
  wallSides,
  ROOM_H,
  halfW,
  worldMinZ,
  worldMaxZ
} from '../room8/structure.js';
import { isInCorridor, isUsingEntrance } from './doors.js';
import { doorPivotZ } from './layout.js';

const adjacentRoomList = Object.values(adjacentRooms);

// 視点に近い面だけを外し、反対側の床や天井は残す
export function updateWallCutaway(camPos) {
  const frontVisible = isInCorridor() || isUsingEntrance() || camPos.z < worldMaxZ;
  const backVisible = camPos.z > worldMinZ;
  // 廊下にいてカメラが扉の裏側にある間は、閉じた扉（部屋を表示していない扉）で本人が隠れないようにする
  const behindDoors = isInCorridor() && camPos.z < doorPivotZ;
  const showDoor = (roomVisible) => frontVisible && (roomVisible || !behindDoors);
  wallSides.left.visible = camPos.x > -halfW;
  wallSides.right.visible = camPos.x < halfW;
  wallSides.front.visible = frontVisible;
  entranceGroup.visible = showDoor(roomGroup.parent.visible) && (corridorGroup.visible || roomGroup.parent.visible);
  wallSides.back.visible = backVisible;
  const aboveCeiling = camPos.y > ROOM_H;
  const belowFloor = camPos.y < 0;
  for (const room of adjacentRoomList) {
    const surfaces = room.surfaces;
    const centerX = room.group.position.x;
    surfaces.floor.visible = !belowFloor;
    surfaces.ceiling.visible = !aboveCeiling;
    surfaces.left.visible = camPos.x > centerX - halfW;
    surfaces.right.visible = camPos.x < centerX + halfW;
    surfaces.back.visible = backVisible;
    surfaces.front.visible = frontVisible;
    // 扉は、廊下か部屋を表示している間だけ出す
    room.entrance.visible = showDoor(room.group.visible) && (corridorGroup.visible || room.group.visible);
  }
  roomSurfaces.floor.visible = !belowFloor;
  corridorSurfaces.floor.visible = !belowFloor;
  roomSurfaces.ceiling.visible = !aboveCeiling;
  corridorSurfaces.ceiling.visible = !aboveCeiling;
}
