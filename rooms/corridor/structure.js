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
  emptyRoomX,
  modelRoomX,
  doorPivotZ,
  gameDoorX,
  CORRIDOR_WALL_THICKNESS
} from '../common/layout.js';
import { addBox, ceilingTex, lightBarMat, makeCanvasTexture, wallMat } from '../common/geometry.js';
import { addEntranceDoor } from '../common/empty-room.js';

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
const southWestSpan = gameDoorX - doorWidth / 2 + halfCorrL;
const southEastSpan = halfCorrL - gameDoorX - doorWidth / 2;
const southSpans = [
  { w: southWestSpan, x: -halfCorrL + southWestSpan / 2 },
  { w: southEastSpan, x: halfCorrL - southEastSpan / 2 }
];
for (const { w, x, h, y } of [
  ...southSpans.map((span) => ({ ...span, h: ROOM_H, y: ROOM_H / 2 })),
  { w: doorWidth, x: gameDoorX, h: ROOM_H - doorHeight, y: (ROOM_H + doorHeight) / 2 }
]) {
  const seg = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
  seg.rotation.y = Math.PI;
  seg.position.set(x, y, corrSouthZ);
  corridorGroup.add(seg);
}

// 大産電研大学の入口。北側の扉と同じ物を、向きを反対にして南側の壁に付ける
const gameEntrance = new THREE.Group();
gameEntrance.rotation.y = Math.PI;
gameEntrance.position.set(gameDoorX + doorCenterX, 0, corrSouthZ + CORRIDOR_WALL_THICKNESS / 2 + doorPivotZ);
corridorGroup.add(gameEntrance);
export const gameDoor = addEntranceDoor(gameEntrance);
// 扉の奥の暗がり。内側だけを描き、カメラが壁の裏へ出たときに廊下を隠さない
const recessDepth = 1.1;
const recessMat = new THREE.MeshBasicMaterial({ color: 0x0b0f16 });
const recessZ = corrSouthZ + recessDepth / 2;
for (const [w, h, x, y, z, rx, ry] of [
  [doorWidth, doorHeight, gameDoorX, doorHeight / 2, corrSouthZ + recessDepth, 0, Math.PI],
  [recessDepth, doorHeight, gameDoorX - doorWidth / 2, doorHeight / 2, recessZ, 0, Math.PI / 2],
  [recessDepth, doorHeight, gameDoorX + doorWidth / 2, doorHeight / 2, recessZ, 0, -Math.PI / 2],
  [doorWidth, recessDepth, gameDoorX, 0, recessZ, -Math.PI / 2, 0],
  [doorWidth, recessDepth, gameDoorX, doorHeight, recessZ, Math.PI / 2, 0]
]) {
  const face = new THREE.Mesh(new THREE.PlaneGeometry(w, h), recessMat);
  face.rotation.set(rx, ry, 0);
  face.position.set(x, y, z);
  corridorGroup.add(face);
}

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
for (const { w, x } of southSpans) addBox(w, 0.08, 0.02, corrBaseMat, x, 0.04, corrSouthZ - 0.01, corridorGroup);

// 廊下天井照明
[-7.0, -3.5, 0.0, 3.5, 7.0].forEach((xPos) => {
  const cLight = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.24), lightBarMat);
  cLight.position.set(xPos, ROOM_H - 0.015, corrCenterZ);
  corridorGroup.add(cLight);
});

// 部屋の名札と向かい側の扉は objects.json に置く
addBox(farLeftSpan, 0.08, 0.02, corrBaseMat, -halfCorrL + farLeftSpan / 2, 0.04, corrNorthZ + 0.01, corridorGroup);

addBox(farRightSpan, 0.08, 0.02, corrBaseMat, halfCorrL - farRightSpan / 2, 0.04, corrNorthZ + 0.01, corridorGroup);
