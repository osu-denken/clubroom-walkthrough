import * as THREE from 'three';
import {
  ROOM_H,
  doorCenterX,
  doorWidth,
  doorHeight,
  CORRIDOR_WIDTH_Z,
  CORRIDOR_LENGTH_X,
  halfCorrL,
  corrNorthZ,
  corrSouthZ,
  halfW,
  halfD,
  emptyRoomX,
  modelRoomX,
  doorHingeX,
  doorSeamX,
  doorPivotZ,
  CORRIDOR_WALL_THICKNESS
} from '../common/layout.js';
import { addBox, ceilingTex, lightBarMat, makeCanvasTexture, wallMat } from '../common/geometry.js';

export const corridorGroup = new THREE.Group();

// 廊下床（明るいグレー系長尺シート床）
const corridorFloorTex = makeCanvasTexture(
  256,
  256,
  (ctx, w, h) => {
    ctx.fillStyle = '#cfd4da';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#c5cbd2';
    for (let i = 0; i < 60; i++) {
      ctx.fillRect((i * 47) % w, (i * 83) % h, 14, 14);
    }
  },
  24,
  4
);

// 部室8プレート（廊下壁）
const makeRoomPlate = (number, name) =>
  makeCanvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(6, 6, w - 12, 48);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('部室 ' + number, w / 2, 38);
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(12, 62, w - 24, 52);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(name, w / 2, 96);
  });

const roomPlateTex = makeRoomPlate(8, '電子計算研究部');
const emptyPlateTex = makeRoomPlate(9, '電研自治会');
const corrCenterZ = (corrNorthZ + corrSouthZ) / 2;

const corridorFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(CORRIDOR_LENGTH_X, CORRIDOR_WIDTH_Z),
  new THREE.MeshLambertMaterial({ map: corridorFloorTex })
);
corridorFloor.rotation.x = -Math.PI / 2;
corridorFloor.position.set(0, 0.001, corrCenterZ);
corridorGroup.add(corridorFloor);

const corridorCeil = new THREE.Mesh(
  new THREE.PlaneGeometry(CORRIDOR_LENGTH_X, CORRIDOR_WIDTH_Z),
  new THREE.MeshLambertMaterial({ map: ceilingTex, emissive: 0xdbe2ea, emissiveIntensity: 0.32 })
);
corridorCeil.rotation.x = Math.PI / 2;
corridorCeil.position.set(0, ROOM_H, corrCenterZ);
corridorGroup.add(corridorCeil);
export const corridorSurfaces = { floor: corridorFloor, ceiling: corridorCeil };

// 廊下北側壁（部室8ドア面）
const modelDoorX = modelRoomX + doorCenterX;
const farLeftSpan = modelDoorX - doorWidth / 2 + halfCorrL;
const corrLeftSpan = doorCenterX - doorWidth / 2 - (modelDoorX + doorWidth / 2);
const emptyDoorX = emptyRoomX + doorCenterX;
const corrRightSpan = emptyDoorX - doorWidth / 2 - (doorCenterX + doorWidth / 2);
const farRightSpan = halfCorrL - (emptyDoorX + doorWidth / 2);
[
  { w: farLeftSpan, x: -halfCorrL + farLeftSpan / 2, h: ROOM_H, y: ROOM_H / 2 },
  { w: doorWidth, x: modelDoorX, h: ROOM_H - doorHeight, y: (ROOM_H + doorHeight) / 2 },
  { w: corrLeftSpan, x: modelDoorX + doorWidth / 2 + corrLeftSpan / 2, h: ROOM_H, y: ROOM_H / 2 },
  { w: corrRightSpan, x: doorCenterX + doorWidth / 2 + corrRightSpan / 2, h: ROOM_H, y: ROOM_H / 2 },
  { w: farRightSpan, x: halfCorrL - farRightSpan / 2, h: ROOM_H, y: ROOM_H / 2 },
  { w: doorWidth, x: emptyDoorX, h: ROOM_H - doorHeight, y: doorHeight + (ROOM_H - doorHeight) / 2 },
  { w: doorWidth, x: doorCenterX, h: ROOM_H - doorHeight, y: doorHeight + (ROOM_H - doorHeight) / 2 }
].forEach(({ w, x, h, y }) => {
  const seg = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
  seg.position.set(x, y, corrNorthZ);
  corridorGroup.add(seg);
});

// 廊下南側壁（向かい側）
const corrSouthWall = new THREE.Mesh(new THREE.PlaneGeometry(CORRIDOR_LENGTH_X, ROOM_H), wallMat);
corrSouthWall.rotation.y = Math.PI;
corrSouthWall.position.set(0, ROOM_H / 2, corrSouthZ);
corridorGroup.add(corrSouthWall);

// 廊下両端の突き当たり壁
const corrWestEnd = new THREE.Mesh(new THREE.PlaneGeometry(CORRIDOR_WIDTH_Z, ROOM_H), wallMat);
corrWestEnd.rotation.y = Math.PI / 2;
corrWestEnd.position.set(-halfCorrL, ROOM_H / 2, corrCenterZ);
corridorGroup.add(corrWestEnd);

const corrEastEnd = new THREE.Mesh(new THREE.PlaneGeometry(CORRIDOR_WIDTH_Z, ROOM_H), wallMat);
corrEastEnd.rotation.y = -Math.PI / 2;
corrEastEnd.position.set(halfCorrL, ROOM_H / 2, corrCenterZ);
corridorGroup.add(corrEastEnd);

// 廊下の巾木
const corrBaseMat = new THREE.MeshLambertMaterial({ color: 0x94a3b8 });
addBox(
  corrLeftSpan,
  0.08,
  0.02,
  corrBaseMat,
  modelDoorX + doorWidth / 2 + corrLeftSpan / 2,
  0.04,
  corrNorthZ + 0.01,
  corridorGroup
);
addBox(
  corrRightSpan,
  0.08,
  0.02,
  corrBaseMat,
  doorCenterX + doorWidth / 2 + corrRightSpan / 2,
  0.04,
  corrNorthZ + 0.01,
  corridorGroup
);
addBox(CORRIDOR_LENGTH_X, 0.08, 0.02, corrBaseMat, 0, 0.04, corrSouthZ - 0.01, corridorGroup);

// 廊下天井照明
[-7.0, -3.5, 0.0, 3.5, 7.0].forEach((xPos) => {
  const cLight = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.24), lightBarMat);
  cLight.position.set(xPos, ROOM_H - 0.015, corrCenterZ);
  corridorGroup.add(cLight);
});

// 部室8プレート
const plateMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(0.32, 0.16),
  new THREE.MeshBasicMaterial({ map: roomPlateTex })
);
plateMesh.position.set(doorCenterX - doorWidth / 2 - 0.26, 1.54, corrNorthZ + 0.008);
corridorGroup.add(plateMesh);
const emptyPlate = new THREE.Mesh(
  new THREE.PlaneGeometry(0.32, 0.16),
  new THREE.MeshBasicMaterial({ map: emptyPlateTex })
);
emptyPlate.position.copy(plateMesh.position);
emptyPlate.position.x += emptyRoomX;
corridorGroup.add(emptyPlate);
const modelPlate = new THREE.Mesh(
  new THREE.PlaneGeometry(0.32, 0.16),
  new THREE.MeshBasicMaterial({ map: makeRoomPlate(7, '電研模型同好会') })
);
modelPlate.position.copy(plateMesh.position);
modelPlate.position.x += modelRoomX;
corridorGroup.add(modelPlate);
addBox(farLeftSpan, 0.08, 0.02, corrBaseMat, -halfCorrL + farLeftSpan / 2, 0.04, corrNorthZ + 0.01, corridorGroup);

// 廊下並びの他部室ドア＆向かい側ドア

[-3.2, 2.4].forEach((dx) => {
  addBox(1.42, 2.1, 0.04, 0xe2e8f0, dx, 1.05, corrSouthZ - 0.017, corridorGroup);
});

addBox(farRightSpan, 0.08, 0.02, corrBaseMat, halfCorrL - farRightSpan / 2, 0.04, corrNorthZ + 0.01, corridorGroup);
function createEmptyRoom(centerX) {
  const emptyRoomGroup = new THREE.Group();
  emptyRoomGroup.position.x = centerX;
  const emptyFloorMat = new THREE.MeshLambertMaterial({ color: 0xb8bec5 });
  const emptyCeilMat = new THREE.MeshLambertMaterial({ map: ceilingTex });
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
  // 部室8と同じ親子扉（掲示物を除く）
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
      front
    );
  }
  addBox(doorWidth - 0.04, 0.04, CORRIDOR_WALL_THICKNESS + 0.006, frameMat, doorCenterX, doorHeight, doorPivotZ, front);
  addBox(doorWidth, 0.018, CORRIDOR_WALL_THICKNESS, 0x64748b, doorCenterX, -0.007, doorPivotZ, front);
  const doorGap = 0.012;
  const leafWidth = doorHingeX - doorSeamX - doorGap / 2;
  const fixedWidth = doorSeamX - (doorCenterX - doorWidth / 2 + 0.032) - doorGap / 2;
  const fixedDoor = new THREE.Group();
  fixedDoor.position.set(doorSeamX - doorGap / 2 - fixedWidth / 2, 0, doorPivotZ);
  front.add(fixedDoor);
  addBox(fixedWidth, doorHeight - 0.04, 0.05, 0xe2e8f0, 0, doorHeight / 2, 0, fixedDoor);
  const emptyDoor = new THREE.Group();
  emptyDoor.position.set(doorHingeX, 0, doorPivotZ);
  front.add(emptyDoor);
  addBox(leafWidth, doorHeight - 0.04, 0.05, 0xe2e8f0, -leafWidth / 2, doorHeight / 2, 0, emptyDoor);
  addBox(0.11, 1.48, 0.06, 0xcbd5e1, 0.24 - leafWidth, 1.15, 0, emptyDoor);
  const emptyDoorHandle = addBox(0.04, 0.14, 0.12, 0x334155, 0.09 - leafWidth, 0.98, 0, emptyDoor);
  addBox(0.07, 0.13, 0.05, 0x1e293b, 0.09 - leafWidth, 0.84, 0.045, emptyDoor);
  addBox(0.28, 0.07, 0.07, 0x475569, -0.18, 2.02, -0.05, emptyDoor);
  const emptyLightBarMat = lightBarMat.clone();
  const emptyLightSwitchMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
  const switchX = doorCenterX + doorWidth / 2 + 0.44;
  const emptyLightSwitch = { x: centerX + switchX, wz: halfD - 0.01 };
  addBox(0.08, 0.12, 0.02, 0xffffff, switchX, 1.38, halfD - 0.01, front);
  addBox(0.045, 0.075, 0.012, emptyLightSwitchMat, switchX, 1.38, halfD - 0.025, front);
  for (const z of [-2.8, 0, 2.8]) addBox(0.18, 0.05, 1.35, emptyLightBarMat, 0, ROOM_H - 0.03, z, emptyRoomGroup);

  return {
    group: emptyRoomGroup,
    surfaces: emptyRoomSurfaces,
    door: emptyDoor,
    handle: emptyDoorHandle,
    barMat: emptyLightBarMat,
    switchMat: emptyLightSwitchMat,
    lightSwitch: emptyLightSwitch
  };
}
export const adjacentRooms = { 7: createEmptyRoom(modelRoomX), 9: createEmptyRoom(emptyRoomX) };
export const {
  group: emptyRoomGroup,
  surfaces: emptyRoomSurfaces,
  door: emptyDoor,
  handle: emptyDoorHandle,
  barMat: emptyLightBarMat,
  switchMat: emptyLightSwitchMat,
  lightSwitch: emptyLightSwitch
} = adjacentRooms[9];
