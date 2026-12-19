// 家具のない部屋（部室8と同じ寸法・同じ親子扉）。centerX は部屋の中心の x。
// 扉（entrance）は、閉まっている間も廊下から見えるよう、部屋（group）とは別のグループにする
import * as THREE from 'three';
import {
  ROOM_H,
  doorCenterX,
  doorWidth,
  doorHeight,
  halfW,
  halfD,
  doorHingeX,
  doorSeamX,
  doorPivotZ,
  CORRIDOR_WALL_THICKNESS
} from './layout.js';
import { addBox, ceilingTex, lightBarMat, wallMat } from './geometry.js';

// 部室8と同じ親子扉（掲示物を除く）を parent に作る。廊下は +z 側
export function addEntranceDoor(parent) {
  const frameMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
  for (const x of [doorCenterX - doorWidth / 2, doorCenterX + doorWidth / 2]) {
    addBox(
      0.04,
      doorHeight + 0.02,
      CORRIDOR_WALL_THICKNESS + 0.006,
      frameMat,
      x,
      (doorHeight + 0.02) / 2,
      doorPivotZ,
      parent
    );
  }
  addBox(
    doorWidth - 0.04,
    0.04,
    CORRIDOR_WALL_THICKNESS + 0.006,
    frameMat,
    doorCenterX,
    doorHeight,
    doorPivotZ,
    parent
  );
  addBox(doorWidth, 0.018, CORRIDOR_WALL_THICKNESS, 0x64748b, doorCenterX, -0.007, doorPivotZ, parent);
  const doorGap = 0.012;
  const leafWidth = doorHingeX - doorSeamX - doorGap / 2;
  const fixedWidth = doorSeamX - (doorCenterX - doorWidth / 2 + 0.032) - doorGap / 2;
  const fixedDoor = new THREE.Group();
  fixedDoor.position.set(doorSeamX - doorGap / 2 - fixedWidth / 2, 0, doorPivotZ);
  parent.add(fixedDoor);
  addBox(fixedWidth, doorHeight - 0.04, 0.05, 0xe2e8f0, 0, doorHeight / 2, 0, fixedDoor);
  const door = new THREE.Group();
  door.position.set(doorHingeX, 0, doorPivotZ);
  parent.add(door);
  addBox(leafWidth, doorHeight - 0.04, 0.05, 0xe2e8f0, -leafWidth / 2, doorHeight / 2, 0, door);
  addBox(0.11, 1.48, 0.06, 0xcbd5e1, 0.24 - leafWidth, 1.15, 0, door);
  const handle = addBox(0.04, 0.14, 0.12, 0x334155, 0.09 - leafWidth, 0.98, 0, door);
  addBox(0.07, 0.13, 0.05, 0x1e293b, 0.09 - leafWidth, 0.84, 0.045, door);
  addBox(0.28, 0.07, 0.07, 0x475569, -0.18, 2.02, -0.05, door);
  return { door, handle };
}

export function createEmptyRoom(centerX) {
  const emptyRoomGroup = new THREE.Group();
  emptyRoomGroup.position.x = centerX;
  const entrance = new THREE.Group();
  entrance.position.x = centerX;
  const emptyFloorMat = new THREE.MeshLambertMaterial({ color: 0xb8bec5 });
  const emptyCeilMat = new THREE.MeshLambertMaterial({ map: ceilingTex });
  emptyCeilMat.userData.castShadow = false;
  const emptyRoomSurfaces = {
    floor: addBox(halfW * 2, 0.04, halfD * 2, emptyFloorMat, 0, -0.02, 0, emptyRoomGroup),
    ceiling: addBox(halfW * 2, 0.04, halfD * 2, emptyCeilMat, 0, ROOM_H + 0.02, 0, emptyRoomGroup),
    left: addBox(0.06, ROOM_H, halfD * 2, wallMat, -halfW, ROOM_H / 2, 0, emptyRoomGroup),
    right: addBox(0.06, ROOM_H, halfD * 2, wallMat, halfW, ROOM_H / 2, 0, emptyRoomGroup),
    back: addBox(halfW * 2, ROOM_H, 0.06, wallMat, 0, ROOM_H / 2, -halfD, emptyRoomGroup),
    front: new THREE.Group()
  };
  emptyRoomGroup.add(emptyRoomSurfaces.front);
  const front = emptyRoomSurfaces.front;
  const leftWidth = doorCenterX - doorWidth / 2 + halfW;
  const rightWidth = halfW - doorCenterX - doorWidth / 2;
  addBox(leftWidth, ROOM_H, 0.14, wallMat, -halfW + leftWidth / 2, ROOM_H / 2, halfD + 0.07, front);
  addBox(rightWidth, ROOM_H, 0.14, wallMat, halfW - rightWidth / 2, ROOM_H / 2, halfD + 0.07, front);
  addBox(doorWidth, ROOM_H - doorHeight, 0.14, wallMat, doorCenterX, (ROOM_H + doorHeight) / 2, halfD + 0.07, front);
  const { door: emptyDoor, handle: emptyDoorHandle } = addEntranceDoor(entrance);
  const emptyLightBarMat = lightBarMat.clone();
  const emptyLightSwitchMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
  const switchX = doorCenterX + doorWidth / 2 + 0.44;
  const emptyLightSwitch = { x: centerX + switchX, wz: halfD - 0.01 };
  addBox(0.08, 0.12, 0.02, 0xffffff, switchX, 1.38, halfD - 0.01, front);
  addBox(0.045, 0.075, 0.012, emptyLightSwitchMat, switchX, 1.38, halfD - 0.025, front);
  for (const z of [-2.8, 0, 2.8]) addBox(0.18, 0.05, 1.35, emptyLightBarMat, 0, ROOM_H - 0.03, z, emptyRoomGroup);

  return {
    group: emptyRoomGroup,
    entrance,
    surfaces: emptyRoomSurfaces,
    door: emptyDoor,
    handle: emptyDoorHandle,
    barMat: emptyLightBarMat,
    switchMat: emptyLightSwitchMat,
    lightSwitch: emptyLightSwitch
  };
}
