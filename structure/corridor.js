import * as THREE from 'three';
import { ROOM_H, doorCenterX, doorWidth, doorHeight, CORRIDOR_WIDTH_Z, CORRIDOR_LENGTH_X, halfCorrL, corrNorthZ, corrSouthZ } from './layout.js';
import { addBox, ceilingTex, lightBarMat, makeCanvasTexture, wallMat } from './geometry.js';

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
const roomPlateTex = makeCanvasTexture(256, 128, (ctx, w, h) => {
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1d4ed8';
  ctx.fillRect(6, 6, w - 12, 48);
  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 24px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('部室 8', w / 2, 38);
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(12, 62, w - 24, 52);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 22px sans-serif';
  ctx.fillText('電子計算研究部', w / 2, 96);
});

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
const corrLeftSpan = doorCenterX - doorWidth / 2 + halfCorrL;
const corrRightSpan = halfCorrL - (doorCenterX + doorWidth / 2);
[
  { w: corrLeftSpan, x: -halfCorrL + corrLeftSpan / 2, h: ROOM_H, y: ROOM_H / 2 },
  { w: corrRightSpan, x: doorCenterX + doorWidth / 2 + corrRightSpan / 2, h: ROOM_H, y: ROOM_H / 2 },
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
addBox(corrLeftSpan, 0.08, 0.02, corrBaseMat, -halfCorrL + corrLeftSpan / 2, 0.04, corrNorthZ + 0.01, corridorGroup);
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

// 廊下並びの他部室ドア＆向かい側ドア
[-5.2, 4.8].forEach((dx) => {
  addBox(1.42, 2.1, 0.04, 0xe2e8f0, dx, 1.05, corrNorthZ + 0.017, corridorGroup);
  addBox(0.1, 1.35, 0.05, 0xcbd5e1, dx - 0.18, 1.16, corrNorthZ + 0.034, corridorGroup);
});
[-3.2, 2.4].forEach((dx) => {
  addBox(1.42, 2.1, 0.04, 0xe2e8f0, dx, 1.05, corrSouthZ - 0.017, corridorGroup);
});

