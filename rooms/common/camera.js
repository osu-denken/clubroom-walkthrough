// 部室・廊下・空き部屋のカメラの扱い。カメラが部屋の外へ出られる範囲と、視点に近い壁・床・天井を消す演出
import * as THREE from 'three';
import { corrSouthZ, halfCorrL } from './layout.js';
import { adjacentRooms } from './adjacent-rooms.js';
import { corridorSurfaces } from '../corridor/structure.js';
import {
  roomSurfaces,
  entranceGroup,
  wallSides,
  ROOM_H,
  ROOM_Z_OFFSET,
  halfW,
  halfD,
  worldMinZ,
  worldMaxZ
} from '../room8/structure.js';
import { getAdjacentRoomX, isInCorridor, isInEmptyRoom, isUsingEntrance } from '../../player/movement.js';
import { playerRules } from '../../player/player.js';
import { hooks } from '../../app.js';

// カメラが部屋の外へ出られる距離（壁が消える演出の範囲）
const CAM_OUTSIDE_MARGIN = 1.6;
let roomCenterX = 0;
const roomCenterZ = ROOM_Z_OFFSET;
let cameraHalfWidth = halfW;
let cameraFrontLimitZ = roomCenterZ + halfD;
const adjacentRoomList = Object.values(adjacentRooms);

// 視点に近い面だけを外し、反対側の床や天井は残す
export function updateWallCutaway(camPos) {
  const frontVisible = isInCorridor() || isUsingEntrance() || camPos.z < worldMaxZ;
  const backVisible = camPos.z > worldMinZ;
  wallSides.left.visible = camPos.x > -halfW;
  wallSides.right.visible = camPos.x < halfW;
  wallSides.front.visible = frontVisible;
  entranceGroup.visible = frontVisible;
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
  }
  roomSurfaces.floor.visible = !belowFloor;
  corridorSurfaces.floor.visible = !belowFloor;
  roomSurfaces.ceiling.visible = !aboveCeiling;
  corridorSurfaces.ceiling.visible = !aboveCeiling;
}
// カメラの位置は createPlayer が決める。ここでは部室・廊下・空き部屋ごとの可動範囲を渡す
playerRules.clampCamera = (camPos) => {
  camPos.x = THREE.MathUtils.clamp(
    camPos.x,
    roomCenterX - cameraHalfWidth - CAM_OUTSIDE_MARGIN,
    roomCenterX + cameraHalfWidth + CAM_OUTSIDE_MARGIN
  );
  camPos.z = THREE.MathUtils.clamp(
    camPos.z,
    roomCenterZ - halfD - CAM_OUTSIDE_MARGIN,
    cameraFrontLimitZ + CAM_OUTSIDE_MARGIN
  );
};
hooks.on('player:before-update', (dt) => {
  // 扉の通過中は、部室と廊下で異なるカメラの可動範囲も滑らかに切り替える
  const corridor = isInCorridor() || isUsingEntrance();
  roomCenterX = THREE.MathUtils.damp(roomCenterX, !corridor && isInEmptyRoom() ? getAdjacentRoomX() : 0, 6, dt);
  cameraHalfWidth = THREE.MathUtils.damp(cameraHalfWidth, corridor ? halfCorrL : halfW, 6, dt);
  cameraFrontLimitZ = THREE.MathUtils.damp(cameraFrontLimitZ, corridor ? corrSouthZ : roomCenterZ + halfD, 6, dt);
});
