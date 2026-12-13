// 部室の建築と什器
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import {
  ROOM_W,
  ROOM_D,
  ROOM_H,
  halfW,
  halfD,
  doorCenterX,
  doorWidth,
  doorHeight,
  doorHingeX,
  doorPivotZ,
  doorSeamX,
  CORRIDOR_WALL_THICKNESS
} from '../common/layout.js';
import { createObjects } from 'metaroom';
import { addLang, host } from '../../app.js';
import furniture from '../../plugins/furniture/index.js';
import inspect from '../../plugins/inspect/index.js';
import fan, { lang as fanLang } from '../../plugins/fan/index.js';
import fridge, { lang as fridgeLang } from '../../plugins/fridge/index.js';
import room8 from './index.js';
import corridor from '../corridor/index.js';
import { corridorGroup } from '../corridor/structure.js';
import { monitorScreens } from '../../plugins/furniture/types.js';
export { monitorScreens };
export { whiteboardTex } from '../../plugins/furniture/textures.js';
import { addBox as addMeshBox, ceilingTex, lightBarMat, makeCanvasTexture, wallMat } from '../common/geometry.js';

// ==========================================
// 1. プロシージャルテクスチャ生成ユーティリティ
// ==========================================
// 部室内タイルカーペット床
const carpetTex = makeCanvasTexture(
  256,
  256,
  (ctx, w, h) => {
    ctx.fillStyle = '#626770';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#575c65';
    ctx.fillRect(0, 0, w / 2, h / 2);
    ctx.fillRect(w / 2, h / 2, w / 2, h / 2);
    ctx.strokeStyle = '#484d56';
    ctx.lineWidth = 2;
    ctx.strokeRect(1, 1, w / 2 - 2, h / 2 - 2);
    ctx.strokeRect(w / 2 + 1, 1, w / 2 - 2, h / 2 - 2);
    ctx.strokeRect(1, h / 2 + 1, w / 2 - 2, h / 2 - 2);
    ctx.strokeRect(w / 2 + 1, h / 2 + 1, w / 2 - 2, h / 2 - 2);
  },
  8,
  18
);

// 廊下側ドアの黄色い掲示紙2枚
const corridorDoorNoticeTex = makeCanvasTexture(256, 360, (ctx, w, h) => {
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(16, 18, w - 32, 145);
  ctx.fillRect(16, 180, w - 32, 155);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 15px sans-serif';
  ctx.fillText('Q&A(Windows編)', 28, 44);
  ctx.font = '12px sans-serif';
  for (let y = 68; y < 150; y += 22) {
    ctx.fillRect(28, y, w - 64, 6);
  }
  for (let y = 205; y < 320; y += 22) {
    ctx.fillRect(28, y, w - 64, 6);
  }
});

// 子扉ポスター（電子計算研究部）
const clubPosterTex = makeCanvasTexture(220, 300, (ctx, w, h) => {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1e3a8a';
  ctx.fillRect(14, 14, w - 28, 88);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('電子計算研究部', w / 2, 64);
  ctx.fillStyle = '#334155';
  ctx.fillRect(24, 125, 64, 64);
  ctx.fillStyle = '#64748b';
  for (let y = 128; y < 270; y += 20) {
    ctx.fillRect(102, y, w - 122, 7);
  }
});

// ==========================================
// 2. 部室の建築
// ==========================================
export { ROOM_H, halfW, halfD } from '../common/layout.js';
export const ROOM_Z_OFFSET = 0;
// 部屋のローカル座標の z をワールド座標にする
export const toWorldZ = (localZ) => localZ + ROOM_Z_OFFSET;
export const worldMinZ = -halfD;
export const worldMaxZ = halfD;

export const roomGroup = new THREE.Group();
roomGroup.position.z = ROOM_Z_OFFSET;

// 部室内の床・天井
const floorMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(ROOM_W, ROOM_D),
  new THREE.MeshLambertMaterial({ map: carpetTex })
);
floorMesh.rotation.x = -Math.PI / 2;
roomGroup.add(floorMesh);

const ceilMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(ROOM_W, ROOM_D),
  new THREE.MeshLambertMaterial({ map: ceilingTex, emissive: 0xdbe2ea, emissiveIntensity: 0.34 })
);
ceilMesh.rotation.x = Math.PI / 2;
ceilMesh.position.y = ROOM_H;
roomGroup.add(ceilMesh);
export const roomSurfaces = { floor: floorMesh, ceiling: ceilMesh };

export const wallSides = {
  left: new THREE.Group(),
  right: new THREE.Group(),
  front: new THREE.Group(),
  back: new THREE.Group()
};
Object.values(wallSides).forEach((g) => roomGroup.add(g));

// 左壁（-X）・右壁（+X）・奥壁（-Z）
const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat);
leftWall.rotation.y = Math.PI / 2;
leftWall.position.set(-halfW, ROOM_H / 2, 0);
wallSides.left.add(leftWall);

const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat);
rightWall.rotation.y = -Math.PI / 2;
rightWall.position.set(halfW, ROOM_H / 2, 0);
wallSides.right.add(rightWall);

const backWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_H), wallMat);
backWall.position.set(0, ROOM_H / 2, -halfD);
wallSides.back.add(backWall);

// 奥壁上部の梁の出っ張り
const backBeam = new THREE.Mesh(new THREE.BoxGeometry(ROOM_W, 0.36, 0.42), wallMat);
backBeam.position.set(0, ROOM_H - 0.18, -halfD + 0.21);
wallSides.back.add(backBeam);

// 入口壁（Z = +halfD）
const leftWallW = doorCenterX - doorWidth / 2 + halfW;
const rightWallW = halfW - (doorCenterX + doorWidth / 2);

[
  { w: leftWallW, x: -halfW + leftWallW / 2, h: ROOM_H, y: ROOM_H / 2 },
  { w: rightWallW, x: doorCenterX + doorWidth / 2 + rightWallW / 2, h: ROOM_H, y: ROOM_H / 2 },
  { w: doorWidth, x: doorCenterX, h: ROOM_H - doorHeight, y: doorHeight + (ROOM_H - doorHeight) / 2 }
].forEach(({ w, x, h, y }) => {
  const inSeg = new THREE.Mesh(new THREE.PlaneGeometry(w, h), wallMat);
  inSeg.rotation.y = Math.PI;
  inSeg.position.set(x, y, halfD);
  wallSides.front.add(inSeg);
});

// ドア枠の厚み側面
export const entranceGroup = new THREE.Group();
const frameMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
const frameLeft = new THREE.Mesh(
  new THREE.BoxGeometry(0.04, doorHeight + 0.02, CORRIDOR_WALL_THICKNESS + 0.006),
  frameMat
);
frameLeft.position.set(doorCenterX - doorWidth / 2, (doorHeight + 0.02) / 2, halfD + CORRIDOR_WALL_THICKNESS / 2);
entranceGroup.add(frameLeft);

const frameRight = new THREE.Mesh(
  new THREE.BoxGeometry(0.04, doorHeight + 0.02, CORRIDOR_WALL_THICKNESS + 0.006),
  frameMat
);
frameRight.position.set(doorCenterX + doorWidth / 2, (doorHeight + 0.02) / 2, halfD + CORRIDOR_WALL_THICKNESS / 2);
entranceGroup.add(frameRight);

const frameTop = new THREE.Mesh(
  new THREE.BoxGeometry(doorWidth - 0.04, 0.04, CORRIDOR_WALL_THICKNESS + 0.006),
  frameMat
);
frameTop.position.set(doorCenterX, doorHeight, halfD + CORRIDOR_WALL_THICKNESS / 2);
entranceGroup.add(frameTop);

// 巾木（部室内）
const baseMat = new THREE.MeshLambertMaterial({ color: 0x262930 });
[
  [0.03, 0.08, ROOM_D - 0.06, -halfW + 0.015, 0.04, 0, 'left'],
  [0.03, 0.08, ROOM_D - 0.06, halfW - 0.015, 0.04, 0, 'right'],
  [leftWallW, 0.08, 0.03, -halfW + leftWallW / 2, 0.04, halfD - 0.015, 'front'],
  [rightWallW, 0.08, 0.03, doorCenterX + doorWidth / 2 + rightWallW / 2, 0.04, halfD - 0.015, 'front'],
  [ROOM_W, 0.08, 0.03, 0, 0.04, -halfD + 0.015, 'back']
].forEach(([w, h, d, x, y, z, side]) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), baseMat);
  m.position.set(x, y, z);
  wallSides[side].add(m);
});

export const roomLightBarMat = lightBarMat.clone();
// 天井蛍光灯＆カセットエアコン（部室内）
[-2.8, 0.0, 2.8].forEach((zPos) => {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 1.35), roomLightBarMat);
  bar.position.set(0, ROOM_H - 0.03, zPos);
  roomGroup.add(bar);
});
[-1.4, 1.4].forEach((zPos) => {
  const ac = new THREE.Mesh(
    new THREE.BoxGeometry(0.88, 0.06, 0.88),
    new THREE.MeshLambertMaterial({ color: 0xe2e8f0 })
  );
  ac.position.set(0, ROOM_H - 0.03, zPos);
  roomGroup.add(ac);
});

function addBox(w, h, d, colorOrMat, x, y, z, parent = roomGroup) {
  return addMeshBox(w, h, d, colorOrMat, x, y, z, parent);
}

// ==========================================
// 4. 入口ドア＆入口周辺什器
// ==========================================
export const entranceDoor = new THREE.Group();
entranceDoor.position.set(doorHingeX, 0, doorPivotZ);
entranceGroup.add(entranceDoor);
addBox(doorWidth, 0.018, CORRIDOR_WALL_THICKNESS, 0x64748b, doorCenterX, -0.007, doorPivotZ, entranceGroup);

const doorGap = 0.012;
const leafWidth = doorHingeX - doorSeamX - doorGap / 2;
const fixedWidth = doorSeamX - (doorCenterX - doorWidth / 2 + 0.032) - doorGap / 2;
const fixedDoor = new THREE.Group();
fixedDoor.position.set(doorSeamX - doorGap / 2 - fixedWidth / 2, 0, doorPivotZ);
entranceGroup.add(fixedDoor);

addBox(fixedWidth, doorHeight - 0.04, 0.05, 0xe2e8f0, 0, doorHeight / 2, 0, fixedDoor);
addBox(leafWidth, doorHeight - 0.04, 0.05, 0xe2e8f0, -leafWidth / 2, doorHeight / 2, 0, entranceDoor);
addBox(0.11, 1.48, 0.06, 0xcbd5e1, 0.24 - leafWidth, 1.15, 0, entranceDoor);
export const entranceHandle = addBox(0.04, 0.14, 0.12, 0x334155, 0.09 - leafWidth, 0.98, 0, entranceDoor);
addBox(0.07, 0.13, 0.05, 0x1e293b, 0.09 - leafWidth, 0.84, 0.045, entranceDoor);
addBox(0.28, 0.07, 0.07, 0x475569, -0.18, 2.02, -0.05, entranceDoor);

const subDoorPoster = new THREE.Mesh(
  new THREE.PlaneGeometry(0.24, 0.32),
  new THREE.MeshLambertMaterial({ map: clubPosterTex })
);
subDoorPoster.position.set(0, 1.48, 0.03);
fixedDoor.add(subDoorPoster);

const mainDoorYellowPoster = new THREE.Mesh(
  new THREE.PlaneGeometry(0.32, 0.44),
  new THREE.MeshLambertMaterial({ map: corridorDoorNoticeTex })
);
mainDoorYellowPoster.position.set(-0.36, 1.32, 0.03);
entranceDoor.add(mainDoorYellowPoster);

const innerNotice = new THREE.Mesh(
  new THREE.PlaneGeometry(0.22, 0.3),
  new THREE.MeshLambertMaterial({ map: clubPosterTex })
);
innerNotice.rotation.y = Math.PI;
innerNotice.position.set(doorCenterX + doorWidth / 2 + 0.18, 1.48, halfD - 0.01);
wallSides.front.add(innerNotice);

export const roomLightSwitch = { x: doorCenterX + doorWidth / 2 + 0.44, wz: halfD - 0.01 + ROOM_Z_OFFSET };
addBox(0.08, 0.12, 0.02, 0xffffff, roomLightSwitch.x, 1.38, halfD - 0.01, wallSides.front);
export const roomLightSwitchMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
addBox(0.045, 0.075, 0.012, roomLightSwitchMat, roomLightSwitch.x, 1.38, halfD - 0.025, wallSides.front);
addBox(0.07, 0.11, 0.02, 0xffffff, doorCenterX + doorWidth / 2 + 0.44, 1.18, halfD - 0.01, wallSides.front);
addBox(0.07, 0.11, 0.02, 0xffffff, doorCenterX + doorWidth / 2 + 0.56, 1.18, halfD - 0.01, wallSides.front);

// 置いた物（rooms/room8/objects.json）。座席と持ち運べる物は、metaroom が物の性質から作る
export const objects = createObjects(host, { parent: roomGroup });
export const seats = objects.seats;
export const movableFurniture = objects.movable;
// ドア右横（南側壁沿い）：水色座面の白椅子（壁背もたれで室内向き・上にノートPC）
addBox(0.32, 0.03, 0.24, 0x1e293b, 0.58, 0.47, 3.88);
// addBox(0.38, 0.88, 0.44, 0xe2e8f0, 1.05, 0.44, 3.88);
// 壁のコンセントと掲示（棚・机などの什器は objects.json に置く）
// 壁のコンセントプレート2口（Z = 1.04 と Z = 0.84、高さ 0.56m）
[1.04, 0.84].forEach((cz) => {
  addBox(0.015, 0.12, 0.07, 0xe2e8f0, -halfW + 0.008, 0.56, cz, wallSides.left);
  addBox(0.018, 0.04, 0.03, 0x1e293b, -halfW + 0.01, 0.56, cz, wallSides.left);
});

// 壁のA4横向き表
const wallChart = new THREE.Mesh(
  new THREE.PlaneGeometry(0.32, 0.24),
  new THREE.MeshLambertMaterial({ color: 0xf8fafc })
);
wallChart.rotation.y = Math.PI / 2;
wallChart.position.set(-halfW + 0.01, 1.56, 0.58);
wallSides.left.add(wallChart);

// ==========================================
// 7. 突き当たり奥壁側（Z = -halfD：ロールスクリーン窓＆奥スチールラック・テレビ・水色座面の白椅子）
// ==========================================
addBox(1.45, 1.25, 0.04, 0xf8fafc, 0.22, 1.65, -halfD + 0.03, wallSides.back);

// ==========================================
// 8. 静的メッシュの結合
// ==========================================
function mergeStaticMeshes(container, skip) {
  container.updateMatrixWorld(true);
  const toLocal = new THREE.Matrix4().copy(container.matrixWorld).invert();
  const byMaterial = new Map();
  const visit = (obj) => {
    if (skip.has(obj)) return;
    if (obj.isMesh && !Array.isArray(obj.material) && !monitorScreens.includes(obj)) {
      const geo = obj.geometry.clone().applyMatrix4(new THREE.Matrix4().multiplyMatrices(toLocal, obj.matrixWorld));
      if (!byMaterial.has(obj.material)) byMaterial.set(obj.material, { geos: [], meshes: [] });
      const entry = byMaterial.get(obj.material);
      entry.geos.push(geo);
      entry.meshes.push(obj);
    }
    obj.children.forEach(visit);
  };
  container.children.forEach(visit);

  byMaterial.forEach(({ geos, meshes }, material) => {
    if (meshes.length < 2) return;
    const merged = mergeGeometries(geos);
    if (!merged) return;
    meshes.forEach((m) => m.parent.remove(m));
    container.add(new THREE.Mesh(merged, material));
  });
}

// 部室の家具の種類を登録し、objects.json の物を置く
host.use(furniture());
host.use(inspect());
addLang(fanLang);
addLang(fridgeLang);
host.use(fan());
host.use(fridge());
objects.loadRoom(room8);
// 廊下の物は廊下のグループに置く（廊下ごと表示を切り替えるため）
objects.loadRoom(corridor, { parent: corridorGroup });
// 椅子の座標は部屋のローカル座標のため、部屋の位置を足したワールド座標（wz）も持たせる
for (const seat of seats) seat.wz = seat.z + ROOM_Z_OFFSET;
const placed = (id) => objects.get(id);
export const rackDoor = placed('server-rack').userData.door;
export const rackHandle = placed('server-rack').userData.handle;
export const fanRotor = placed('fan').userData.rotor;
export const fridgeDoors = placed('fridge').userData.doors;

Object.values(wallSides).forEach((side) => mergeStaticMeshes(side, new Set()));
mergeStaticMeshes(entranceGroup, new Set([entranceDoor]));
mergeStaticMeshes(
  roomGroup,
  new Set([
    ...Object.values(wallSides),
    ...objects.ids().flatMap((id) => placed(id).userData.static ?? []),
    ...Array.from(movableFurniture.values(), (f) => f.group)
  ])
);
