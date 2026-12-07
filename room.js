// 部屋の建築と什器（＋入口外側に横方向へ伸びる廊下）。roomGroup をシーンに追加するのは呼び出し側で行う
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ==========================================
// 1. プロシージャルテクスチャ生成ユーティリティ
// ==========================================
function makeCanvasTexture(w, h, drawFn, repeatX = 1, repeatY = 1) {
  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d');
  drawFn(ctx, w, h);
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  return tex;
}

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

// 天井ジプトーン模様
const ceilingTex = makeCanvasTexture(
  256,
  256,
  (ctx, w, h) => {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#94a3b8';
    for (let i = 0; i < 48; i++) {
      ctx.fillRect((i * 53) % w, (i * 97) % h, 2, 2);
    }
  },
  6,
  16
);

// 木目デスク天板
const woodTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#c59663';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(115, 72, 34, 0.16)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 2 + (y % 3));
  }
});

// モニター画面（14:52 風景ロック画面）
const wallpaperTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.65);
  sky.addColorStop(0, '#2563eb');
  sky.addColorStop(1, '#bae6fd');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h * 0.65);
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.65);
  ctx.lineTo(140, h * 0.34);
  ctx.lineTo(280, h * 0.65);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#1e3a5f';
  ctx.fillRect(0, h * 0.65, w, h * 0.35);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('14:52', w * 0.56, h * 0.34);
});

// サブモニター画面（ダークUI）
const codeScreenTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 96, h);
  const colors = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f472b6'];
  for (let i = 0; i < 15; i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(112 + (i % 3) * 16, 22 + i * 16, 85 + ((i * 41) % 190), 7);
  }
});

// サーバーラック側面掲示紙（iDRAC9 / Proxmox / Windows Q&A）
const rackPosterTex = makeCanvasTexture(320, 460, (ctx, w, h) => {
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(18, 16, w - 36, 125);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('iDRAC9: R640-1  192.168.1.11', 28, 44);
  ctx.fillText('Proxmox: Pve1  https://192.168.1.11', 28, 66);
  ctx.fillText('iDRAC9: R640-2  192.168.1.12', 28, 96);
  ctx.fillText('Proxmox: Pve2  https://192.168.1.12', 28, 118);

  ctx.fillStyle = '#fef08a';
  ctx.fillRect(18, 156, w - 36, 118);
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('Windowsというものを', 28, 178);
  ctx.fillText('使い始めやうとしている人へ', 28, 196);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('だから、ウィンドウズに', 100, 220);
  ctx.fillText('するからじゃん', 145, 244);

  ctx.fillStyle = '#fef08a';
  ctx.fillRect(18, 290, w - 36, 148);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('Q&A(Windows編)', 28, 316);
  ctx.font = '12px sans-serif';
  ctx.fillText('Q1 OneDriveとは  Q2 Windows Serverとは', 28, 342);
  ctx.fillText('Q3 Windowsのデメリット  Q4 メリット', 28, 368);
});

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

// Take Free 緑コンテナラベル
const takeFreeTex = makeCanvasTexture(256, 160, (ctx, w, h) => {
  ctx.fillStyle = '#16a34a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(24, 24, w - 48, h - 48);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('黙って持っていけ', w / 2, 68);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('Take Free', w / 2, 112);
});

// ホワイトボード手書き風テクスチャ
const whiteboardTex = makeCanvasTexture(256, 340, (ctx, w, h) => {
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 40, 120, 75);
  ctx.strokeRect(110, 135, 115, 85);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 20px "Noto Sans JP", sans-serif';
  ctx.fillText('電子計算研究部', 28, 265);
  ctx.fillStyle = '#475569';
  ctx.fillRect(28, 285, 160, 6);
  ctx.fillRect(28, 302, 130, 6);
});

// ==========================================
// 2. 建築寸法定義（部室＋入口壁の外側を横切る長い廊下）
// ==========================================
const ROOM_W = 3.85;
const ROOM_D = 8.4;
export const ROOM_H = 2.85;
export const halfW = ROOM_W / 2;
export const halfD = ROOM_D / 2;

export const ROOM_Z_OFFSET = 0;
export const FURNITURE_SHIFT_Z = 0;

// 廊下は入口壁（Z = +halfD）の外側に、X軸方向（左右）へまっすぐ伸びる
const CORRIDOR_WIDTH_Z = 2.35;
const CORRIDOR_LENGTH_X = 18.0;
const CORRIDOR_WALL_THICKNESS = 0.14;

export const worldMinZ = -halfD;
export const worldMaxZ = halfD + CORRIDOR_WALL_THICKNESS + CORRIDOR_WIDTH_Z;
export const worldMinX = -halfW;
export const worldMaxX = halfW;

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

const wallMat = new THREE.MeshLambertMaterial({ color: 0xf8fafc, emissive: 0xe2e8f0, emissiveIntensity: 0.14 });

export const wallSides = {
  left: new THREE.Group(),
  right: new THREE.Group(),
  front: new THREE.Group(),
  back: new THREE.Group(),
  corridor: new THREE.Group()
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
const doorCenterX = -0.38;
const doorWidth = 1.46;
const doorHeight = 2.12;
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
const frameMat = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
const frameLeft = new THREE.Mesh(new THREE.BoxGeometry(0.04, doorHeight, CORRIDOR_WALL_THICKNESS), frameMat);
frameLeft.position.set(doorCenterX - doorWidth / 2, doorHeight / 2, halfD + CORRIDOR_WALL_THICKNESS / 2);
wallSides.front.add(frameLeft);

const frameRight = new THREE.Mesh(new THREE.BoxGeometry(0.04, doorHeight, CORRIDOR_WALL_THICKNESS), frameMat);
frameRight.position.set(doorCenterX + doorWidth / 2, doorHeight / 2, halfD + CORRIDOR_WALL_THICKNESS / 2);
wallSides.front.add(frameRight);

const frameTop = new THREE.Mesh(new THREE.BoxGeometry(doorWidth + 0.08, 0.04, CORRIDOR_WALL_THICKNESS), frameMat);
frameTop.position.set(doorCenterX, doorHeight, halfD + CORRIDOR_WALL_THICKNESS / 2);
wallSides.front.add(frameTop);

// 巾木（部室内）
const baseMat = new THREE.MeshLambertMaterial({ color: 0x262930 });
[
  [0.03, 0.08, ROOM_D, -halfW + 0.015, 0.04, 0, 'left'],
  [0.03, 0.08, ROOM_D, halfW - 0.015, 0.04, 0, 'right'],
  [leftWallW, 0.08, 0.03, -halfW + leftWallW / 2, 0.04, halfD - 0.015, 'front'],
  [rightWallW, 0.08, 0.03, doorCenterX + doorWidth / 2 + rightWallW / 2, 0.04, halfD - 0.015, 'front'],
  [ROOM_W, 0.08, 0.03, 0, 0.04, -halfD + 0.015, 'back']
].forEach(([w, h, d, x, y, z, side]) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), baseMat);
  m.position.set(x, y, z);
  wallSides[side].add(m);
});

// 天井蛍光灯＆カセットエアコン（部室内）
const lightBarMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
[-2.8, 0.0, 2.8].forEach((zPos) => {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 1.35), lightBarMat);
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

// 簡易ボックス生成ヘルパー
const boxMatCache = new Map();
const boxGeoCache = new Map();
function addBox(w, h, d, colorOrMat, x, y, z, parent = roomGroup) {
  let mat = colorOrMat;
  if (!(colorOrMat instanceof THREE.Material)) {
    mat = boxMatCache.get(colorOrMat);
    if (!mat) {
      mat = new THREE.MeshLambertMaterial({ color: colorOrMat });
      boxMatCache.set(colorOrMat, mat);
    }
  }
  const geoKey = `${w},${h},${d}`;
  let geo = boxGeoCache.get(geoKey);
  if (!geo) {
    geo = new THREE.BoxGeometry(w, h, d);
    boxGeoCache.set(geoKey, geo);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

// ==========================================
// 3. 横方向にまっすぐ伸びる廊下（Z = halfD + CORRIDOR_WALL_THICKNESS ～）
// ==========================================
const corrNorthZ = halfD + CORRIDOR_WALL_THICKNESS;
const corrSouthZ = corrNorthZ + CORRIDOR_WIDTH_Z;
const corrCenterZ = (corrNorthZ + corrSouthZ) / 2;
const halfCorrL = CORRIDOR_LENGTH_X / 2;

const corridorFloor = new THREE.Mesh(
  new THREE.PlaneGeometry(CORRIDOR_LENGTH_X, CORRIDOR_WIDTH_Z),
  new THREE.MeshLambertMaterial({ map: corridorFloorTex })
);
corridorFloor.rotation.x = -Math.PI / 2;
corridorFloor.position.set(0, 0.001, corrCenterZ);
wallSides.corridor.add(corridorFloor);

const corridorCeil = new THREE.Mesh(
  new THREE.PlaneGeometry(CORRIDOR_LENGTH_X, CORRIDOR_WIDTH_Z),
  new THREE.MeshLambertMaterial({ map: ceilingTex, emissive: 0xdbe2ea, emissiveIntensity: 0.32 })
);
corridorCeil.rotation.x = Math.PI / 2;
corridorCeil.position.set(0, ROOM_H, corrCenterZ);
wallSides.corridor.add(corridorCeil);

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
  wallSides.corridor.add(seg);
});

// 廊下南側壁（向かい側）
const corrSouthWall = new THREE.Mesh(new THREE.PlaneGeometry(CORRIDOR_LENGTH_X, ROOM_H), wallMat);
corrSouthWall.rotation.y = Math.PI;
corrSouthWall.position.set(0, ROOM_H / 2, corrSouthZ);
wallSides.corridor.add(corrSouthWall);

// 廊下両端の突き当たり壁
const corrWestEnd = new THREE.Mesh(new THREE.PlaneGeometry(CORRIDOR_WIDTH_Z, ROOM_H), wallMat);
corrWestEnd.rotation.y = Math.PI / 2;
corrWestEnd.position.set(-halfCorrL, ROOM_H / 2, corrCenterZ);
wallSides.corridor.add(corrWestEnd);

const corrEastEnd = new THREE.Mesh(new THREE.PlaneGeometry(CORRIDOR_WIDTH_Z, ROOM_H), wallMat);
corrEastEnd.rotation.y = -Math.PI / 2;
corrEastEnd.position.set(halfCorrL, ROOM_H / 2, corrCenterZ);
wallSides.corridor.add(corrEastEnd);

// 廊下の巾木
const corrBaseMat = new THREE.MeshLambertMaterial({ color: 0x94a3b8 });
addBox(corrLeftSpan, 0.08, 0.02, corrBaseMat, -halfCorrL + corrLeftSpan / 2, 0.04, corrNorthZ + 0.01, wallSides.corridor);
addBox(
  corrRightSpan,
  0.08,
  0.02,
  corrBaseMat,
  doorCenterX + doorWidth / 2 + corrRightSpan / 2,
  0.04,
  corrNorthZ + 0.01,
  wallSides.corridor
);
addBox(CORRIDOR_LENGTH_X, 0.08, 0.02, corrBaseMat, 0, 0.04, corrSouthZ - 0.01, wallSides.corridor);

// 廊下天井照明
[-7.0, -3.5, 0.0, 3.5, 7.0].forEach((xPos) => {
  const cLight = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.03, 0.24), lightBarMat);
  cLight.position.set(xPos, ROOM_H - 0.015, corrCenterZ);
  wallSides.corridor.add(cLight);
});

// 部室8プレート
const plateMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(0.32, 0.16),
  new THREE.MeshBasicMaterial({ map: roomPlateTex })
);
plateMesh.position.set(doorCenterX - doorWidth / 2 - 0.26, 1.54, corrNorthZ + 0.008);
wallSides.corridor.add(plateMesh);

// 廊下並びの他部室ドア＆向かい側ドア
[-5.2, 4.8].forEach((dx) => {
  addBox(1.42, 2.1, 0.04, 0xe2e8f0, dx, 1.05, corrNorthZ + 0.02, wallSides.corridor);
  addBox(0.1, 1.35, 0.05, 0xcbd5e1, dx - 0.18, 1.16, corrNorthZ + 0.02, wallSides.corridor);
});
[-3.2, 2.4].forEach((dx) => {
  addBox(1.42, 2.1, 0.04, 0xe2e8f0, dx, 1.05, corrSouthZ - 0.02, wallSides.corridor);
});

// ==========================================
// 4. 入口ドア＆入口周辺什器
// ==========================================
const doorGroup = new THREE.Group();
doorGroup.position.set(doorCenterX, 0, halfD + CORRIDOR_WALL_THICKNESS / 2);
wallSides.front.add(doorGroup);

addBox(doorWidth, doorHeight, 0.05, 0xe2e8f0, 0, doorHeight / 2, 0, doorGroup);
addBox(0.018, 2.1, 0.06, 0x94a3b8, -0.31, 1.05, 0, doorGroup);
addBox(0.11, 1.48, 0.06, 0xcbd5e1, -0.14, 1.15, 0, doorGroup);
addBox(0.04, 0.14, 0.12, 0x334155, -0.24, 0.98, 0, doorGroup);
addBox(0.07, 0.13, 0.05, 0x1e293b, -0.25, 0.84, 0.045, doorGroup);
addBox(0.28, 0.07, 0.07, 0x475569, -0.45, 2.02, -0.05, doorGroup);

const subDoorPoster = new THREE.Mesh(
  new THREE.PlaneGeometry(0.24, 0.32),
  new THREE.MeshLambertMaterial({ map: clubPosterTex })
);
subDoorPoster.position.set(-0.52, 1.48, 0.03);
doorGroup.add(subDoorPoster);

const mainDoorYellowPoster = new THREE.Mesh(
  new THREE.PlaneGeometry(0.32, 0.44),
  new THREE.MeshLambertMaterial({ map: corridorDoorNoticeTex })
);
mainDoorYellowPoster.position.set(0.16, 1.32, 0.03);
doorGroup.add(mainDoorYellowPoster);

const innerNotice = new THREE.Mesh(
  new THREE.PlaneGeometry(0.22, 0.3),
  new THREE.MeshLambertMaterial({ map: clubPosterTex })
);
innerNotice.rotation.y = Math.PI;
innerNotice.position.set(doorCenterX + doorWidth / 2 + 0.18, 1.48, halfD - 0.01);
wallSides.front.add(innerNotice);

addBox(0.08, 0.12, 0.02, 0xffffff, doorCenterX + doorWidth / 2 + 0.44, 1.38, halfD - 0.01, wallSides.front);
addBox(0.07, 0.11, 0.02, 0xffffff, doorCenterX + doorWidth / 2 + 0.44, 1.18, halfD - 0.01, wallSides.front);
addBox(0.07, 0.11, 0.02, 0xffffff, doorCenterX + doorWidth / 2 + 0.56, 1.18, halfD - 0.01, wallSides.front);

// 共通の椅子・白い水色座面パイプ椅子ヘルパー
export const monitorScreens = [];
export const seats = [];

// 白フレーム・水色座面のパイプ/シェル椅子（faceDir: 座った人が向く方向 'east' | 'west' | 'north' | 'south'）
function addWhiteBlueChair(x, z, faceDir = 'east', label = '白い椅子', hasItem = false) {
  const yawMap = {
    east: -Math.PI / 2,
    west: Math.PI / 2,
    north: 0,
    south: Math.PI
  };
  const rotY = yawMap[faceDir] ?? 0;

  if (!hasItem) {
    seats.push({
      x,
      z,
      seatY: 0.45,
      faceYaw: rotY,
      label,
      hasMonitor: false
    });
  }

  const cg = new THREE.Group();
  cg.position.set(x, 0, z);
  cg.rotation.y = rotY;
  roomGroup.add(cg);

  const legMat = 0x94a3b8;
  [
    [-0.18, -0.18],
    [0.18, -0.18],
    [-0.18, 0.18],
    [0.18, 0.18]
  ].forEach(([lx, lz]) => {
    addBox(0.025, 0.43, 0.025, legMat, lx, 0.215, lz, cg);
  });

  // 水色の座面（ローカル -Z が前向き）
  addBox(0.42, 0.035, 0.4, 0x38bdf8, 0, 0.44, 0, cg);
  // 白い背もたれ（ローカル +Z 側 = 後ろ側）
  addBox(0.025, 0.36, 0.025, legMat, -0.17, 0.62, 0.18, cg);
  addBox(0.025, 0.36, 0.025, legMat, 0.17, 0.62, 0.18, cg);
  addBox(0.4, 0.24, 0.03, 0xf8fafc, 0, 0.72, 0.19, cg);
  return cg;
}

// ドア右横（南側壁沿い）：水色座面の白椅子（壁背もたれで室内向き・上にノートPC）
addWhiteBlueChair(0.55, 3.88, 'north', '入口横の白い椅子', true);
addBox(0.32, 0.03, 0.24, 0x1e293b, 0.55, 0.47, 3.88);
addBox(0.38, 0.88, 0.44, 0xe2e8f0, 1.05, 0.44, 3.88);
addBox(0.28, 0.46, 0.36, 0x2563eb, -1.62, 0.23, 3.55);

// 手書きホワイトボード
const wbGroup = new THREE.Group();
wbGroup.position.set(-1.42, 0, 3.15);
wbGroup.rotation.y = 0.22;
roomGroup.add(wbGroup);
addBox(0.04, 1.36, 0.04, 0x1e293b, 0, 0.68, -0.34, wbGroup);
addBox(0.04, 1.36, 0.04, 0x1e293b, 0, 0.68, 0.34, wbGroup);
const wbBoard = new THREE.Mesh(
  new THREE.BoxGeometry(0.03, 0.94, 0.66),
  new THREE.MeshLambertMaterial({ map: whiteboardTex })
);
wbBoard.position.set(0, 0.78, 0);
wbGroup.add(wbBoard);

// ==========================================
// 5. 西壁側（-X側：PCデスク2台・中央ネットワーク台・プリンター台・NECサーバーラック）
// ==========================================
function createDesk(w, d, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  roomGroup.add(g);
  addBox(d, 0.035, w, new THREE.MeshLambertMaterial({ map: woodTex }), 0, 0.72, 0, g);
  const legMat = 0x64748b;
  [
    [-d / 2 + 0.04, -w / 2 + 0.04],
    [d / 2 - 0.04, -w / 2 + 0.04],
    [-d / 2 + 0.04, w / 2 - 0.04],
    [d / 2 - 0.04, w / 2 - 0.04]
  ].forEach(([lx, lz]) => {
    addBox(0.04, 0.7, 0.04, legMat, lx, 0.35, lz, g);
  });
  return g;
}

function addMonitor(parent, x, z, rotY, w, h, screenTex = null) {
  const mg = new THREE.Group();
  mg.position.set(x, 0.738, z);
  mg.rotation.y = rotY;
  parent.add(mg);
  addBox(0.18, 0.015, 0.16, 0x1e293b, 0, 0.008, 0, mg);
  addBox(0.04, 0.16, 0.03, 0x1e293b, -0.02, 0.08, 0, mg);
  addBox(0.03, h, w, 0x111827, 0.01, 0.14 + h / 2, 0, mg);
  const scrMat = screenTex
    ? new THREE.MeshBasicMaterial({ map: screenTex })
    : new THREE.MeshLambertMaterial({ color: 0x090d16 });
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.03, h - 0.03), scrMat);
  scr.rotation.y = Math.PI / 2;
  scr.position.set(0.027, 0.14 + h / 2, 0);
  scr.userData.screenSize = [w - 0.03, h - 0.03];
  mg.add(scr);
  monitorScreens.push(scr);
}

function addChair(x, z, rotY, backColor = 0x1e293b, label = '椅子', hasMonitor = false) {
  seats.push({
    x,
    z,
    seatY: 0.47,
    faceYaw: Math.atan2(-Math.cos(rotY), Math.sin(rotY)),
    label,
    hasMonitor
  });
  const cg = new THREE.Group();
  cg.position.set(x, 0, z);
  cg.rotation.y = rotY;
  roomGroup.add(cg);
  addBox(0.44, 0.03, 0.44, 0x111827, 0, 0.02, 0, cg);
  addBox(0.05, 0.4, 0.05, 0x111827, 0, 0.22, 0, cg);
  addBox(0.48, 0.06, 0.46, 0x1f2937, 0, 0.44, 0, cg);
  addBox(0.06, 0.48, 0.44, backColor, 0.22, 0.72, 0, cg);
}

// 手前PCデスク（Z: 1.24 ～ 2.76）
const deskFront = createDesk(1.52, 0.74, -1.52, 2.0);
addMonitor(deskFront, -0.14, 0.38, -0.06, 0.56, 0.34, codeScreenTex);
addMonitor(deskFront, -0.14, -0.36, 0.06, 0.56, 0.34, codeScreenTex);
addBox(0.44, 0.46, 0.22, 0xf8fafc, -0.1, 0.23, -0.58, deskFront); // 白いPCケース
addBox(0.44, 0.46, 0.22, 0x111827, -0.1, 0.23, 0.58, deskFront); // 黒いPCケース
addChair(-0.84, 2.3, 0.15, 0x1e293b, '手前デスク左席', true);
addChair(-0.84, 1.64, -0.12, 0x1e293b, '手前デスク右席', true);

// 中央のネットワーク機器ローテーブル（左右デスクの隙間 Z = 0.58 ～ 1.20 にしっかり収まるサイズ）
const networkTable = new THREE.Group();
networkTable.position.set(-1.58, 0, 0.89);
roomGroup.add(networkTable);

// 角丸風グレー天板（奥行きX: 0.54m × 幅Z: 0.62m、高さ 0.44m）＋黒縁
addBox(0.54, 0.028, 0.62, new THREE.MeshLambertMaterial({ color: 0x6b7280 }), 0, 0.44, 0, networkTable);
addBox(0.55, 0.018, 0.63, 0x1e293b, 0, 0.432, 0, networkTable);
// 黒パイプ4本脚
[
  [-0.22, -0.26],
  [0.22, -0.26],
  [-0.22, 0.26],
  [0.22, 0.26]
].forEach(([lx, lz]) => {
  addBox(0.026, 0.43, 0.026, 0x1e293b, lx, 0.215, lz, networkTable);
});

// テーブル上左（手前側 Z = +0.16）：縦置き黒ルーター＋LEDランプ
addBox(0.24, 0.2, 0.045, 0x111827, -0.04, 0.554, 0.16, networkTable);
[0x22c55e, 0x3b82f6, 0x22c55e, 0xeab308].forEach((col, i) => {
  addBox(0.01, 0.012, 0.01, col, 0.083, 0.61 - i * 0.025, 0.16, networkTable);
});

// テーブル上右（奥側 Z = -0.10）：白い大型スイッチングハブ＋ポート列＋上の黒小型機器（Raspberry Pi等）
addBox(0.28, 0.044, 0.34, 0xf1f5f9, -0.02, 0.476, -0.1, networkTable);
addBox(0.015, 0.032, 0.32, 0xcbd5e1, 0.122, 0.476, -0.1, networkTable);
for (let p = 0; p < 8; p++) {
  addBox(0.01, 0.016, 0.024, 0x1e293b, 0.128, 0.476, -0.23 + p * 0.035, networkTable);
  addBox(0.008, 0.008, 0.01, p % 2 === 0 ? 0x22c55e : 0xf59e0b, 0.128, 0.49, -0.23 + p * 0.035, networkTable);
}
// ハブ上の黒い小型ボックス
addBox(0.11, 0.036, 0.085, 0x111827, 0.02, 0.516, -0.04, networkTable);
addBox(0.008, 0.008, 0.008, 0xef4444, 0.076, 0.516, -0.02, networkTable);

// 壁のコンセントプレート2口（Z = 1.04 と Z = 0.84、高さ 0.56m）
[1.04, 0.84].forEach((cz) => {
  addBox(0.015, 0.12, 0.07, 0xe2e8f0, -halfW + 0.008, 0.56, cz, wallSides.left);
  addBox(0.018, 0.04, 0.03, 0x1e293b, -halfW + 0.01, 0.56, cz, wallSides.left);
});

// 奥PCデスク（3モニター：Z = -1.24 ～ +0.54）
const deskBack = createDesk(1.78, 0.76, -1.52, -0.35);
addMonitor(deskBack, -0.14, 0.58, -0.08, 0.56, 0.34, wallpaperTex);
addBox(0.04, 0.03, 0.08, 0x1e293b, -0.12, 1.24, 0.58, deskBack);
addMonitor(deskBack, -0.14, 0.0, 0.0, 0.48, 0.3, codeScreenTex);
addMonitor(deskBack, -0.14, -0.58, 0.08, 0.58, 0.35, codeScreenTex);
addBox(0.44, 0.46, 0.22, 0x111827, -0.1, 0.23, 0.56, deskBack);
addChair(-0.84, 0.03, 0.12, 0x1e293b, '奥デスク手前席', true);
addChair(-0.84, -0.66, -0.16, 0x1e293b, '奥デスク奥席', true);

// 壁のA4横向き表
const wallChart = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.24), new THREE.MeshLambertMaterial({ color: 0xf8fafc }));
wallChart.rotation.y = Math.PI / 2;
wallChart.position.set(-halfW + 0.01, 1.56, 0.58);
wallSides.left.add(wallChart);

// 小型プリンター台（brother複合機）
addBox(0.42, 0.03, 0.48, new THREE.MeshLambertMaterial({ map: woodTex }), -1.62, 0.44, -1.52);
addBox(0.36, 0.15, 0.4, 0x1e293b, -1.62, 0.53, -1.52);

// ==========================================
// 5-B. 大型NECサーバーラック（前面メッシュドアが通路側+X向き、黄色掲示紙が入口側+Z向き）
// ==========================================
const serverRack = new THREE.Group();
serverRack.position.set(-1.38, 0, -2.42);
roomGroup.add(serverRack);

const rackFrameMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
const rackPanelMat = new THREE.MeshLambertMaterial({ color: 0xd8dee6 });
const rackMeshMat = new THREE.MeshLambertMaterial({ color: 0x9aa3af, transparent: true, opacity: 0.42 });

addBox(0.96, 0.04, 0.74, rackPanelMat, 0, 1.98, 0, serverRack);
addBox(0.96, 0.05, 0.74, rackFrameMat, 0, 0.025, 0, serverRack);
addBox(0.03, 1.94, 0.72, rackPanelMat, -0.46, 1.0, 0, serverRack);
addBox(0.94, 1.94, 0.03, rackPanelMat, 0, 1.0, 0.36, serverRack);
addBox(0.94, 1.94, 0.03, rackPanelMat, 0, 1.0, -0.36, serverRack);

[1.64, 1.56, 1.18, 1.1].forEach((sy, idx) => {
  addBox(0.68, 0.06, 0.54, idx % 2 === 0 ? 0x1e293b : 0x334155, -0.04, sy, 0, serverRack);
  for (let d = 0; d < 6; d++) {
    addBox(0.02, 0.035, 0.07, 0x0f172a, 0.3, sy, -0.22 + d * 0.088, serverRack);
  }
});
addBox(0.05, 0.07, 0.08, 0xf8fafc, 0.16, 1.25, -0.18, serverRack);

const rackDoor = new THREE.Group();
rackDoor.position.set(0.48, 1.0, 0);
serverRack.add(rackDoor);
addBox(0.025, 1.92, 0.74, rackMeshMat, 0, 0, 0, rackDoor);
addBox(0.04, 0.22, 0.04, 0x1e293b, 0.02, -0.08, -0.31, rackDoor);

const rackPosterMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(0.42, 0.58),
  new THREE.MeshLambertMaterial({ map: rackPosterTex })
);
rackPosterMesh.position.set(0.04, 1.28, 0.378);
serverRack.add(rackPosterMesh);

addBox(0.38, 0.2, 0.34, 0xf8fafc, -0.14, 2.1, 0.1, serverRack);
addBox(0.34, 0.16, 0.28, 0xe2e8f0, 0.12, 2.08, -0.1, serverRack);

// サーバーラック奥側（-Z側）の白い扇風機
addBox(0.32, 0.04, 0.32, 0xe2e8f0, -1.62, 0.02, -3.02);
addBox(0.05, 0.68, 0.05, 0xe2e8f0, -1.62, 0.36, -3.02);
const fanHead = new THREE.Mesh(
  new THREE.CylinderGeometry(0.19, 0.19, 0.09, 16),
  new THREE.MeshLambertMaterial({ color: 0xf8fafc })
);
fanHead.rotation.z = Math.PI / 2;
fanHead.position.set(-1.58, 0.72, -3.02);
roomGroup.add(fanHead);

// ==========================================
// 6. 東壁側（+X側：スチールラック・白テーブル・冷蔵庫・機材ラック・緑コンテナ・本棚）
// ==========================================
const steelMat = new THREE.MeshLambertMaterial({ color: 0x9aa3af });

// 南東角のスチールラック
const entryRack = new THREE.Group();
entryRack.position.set(1.56, 0, 3.35);
entryRack.rotation.y = Math.PI / 2;
roomGroup.add(entryRack);
[0.08, 0.56, 1.04, 1.52].forEach((sy) => addBox(0.96, 0.03, 0.48, steelMat, 0, sy, 0, entryRack));
[
  [-0.46, -0.22],
  [0.46, -0.22],
  [-0.46, 0.22],
  [0.46, 0.22]
].forEach(([px, pz]) => {
  addBox(0.03, 1.56, 0.03, steelMat, px, 0.78, pz, entryRack);
});
addBox(0.46, 0.38, 0.38, 0xc29563, -0.24, 1.72, 0, entryRack);
addBox(0.42, 0.34, 0.36, 0xb88956, 0.22, 1.7, -0.02, entryRack);
addBox(0.38, 0.28, 0.34, 0x2563eb, 0.24, 1.96, 0, entryRack);

// スチールラック横の黒キャスターオフィスチェア
addChair(1.06, 3.12, -2.4, 0x1e293b, '入口横のオフィスチェア');

// 白い折りたたみテーブル＆水色座面の白椅子2脚
const whiteTable = new THREE.Group();
whiteTable.position.set(1.52, 0, 1.95);
roomGroup.add(whiteTable);
addBox(0.66, 0.035, 1.54, 0xf8fafc, 0, 0.71, 0, whiteTable);
[
  [-0.28, -0.68],
  [0.28, -0.68],
  [-0.28, 0.68],
  [0.28, 0.68]
].forEach(([lx, lz]) => {
  addBox(0.035, 0.69, 0.035, 0x94a3b8, lx, 0.345, lz, whiteTable);
});
addBox(0.24, 0.16, 0.56, 0x334155, -0.05, 0.08, -0.05, whiteTable);

addWhiteBlueChair(1.12, 2.32, 'east', '白テーブル手前席', false);
addWhiteBlueChair(1.12, 1.58, 'east', '白テーブル奥席', false);

// 黒PCケース2台＆上の緑LANケーブル束
addBox(0.44, 0.48, 0.22, 0x111827, 1.58, 0.24, 0.96);
addBox(0.42, 0.44, 0.2, 0x334155, 1.58, 0.22, 0.72);
addBox(0.36, 0.14, 0.42, 0x22c55e, 1.56, 0.56, 0.85);

// 白い2ドア冷蔵庫＋電子レンジ＋T-falケトル
const fridgeGroup = new THREE.Group();
fridgeGroup.position.set(1.58, 0, 0.22);
roomGroup.add(fridgeGroup);
addBox(0.56, 1.24, 0.52, 0xf8fafc, 0, 0.62, 0, fridgeGroup);
addBox(0.02, 0.02, 0.5, 0x94a3b8, -0.285, 0.46, 0, fridgeGroup);
addBox(0.36, 0.26, 0.42, 0xf1f5f9, -0.02, 1.37, 0.02, fridgeGroup);
addBox(0.02, 0.16, 0.24, 0x1e293b, -0.205, 1.38, 0.05, fridgeGroup);
addBox(0.16, 0.2, 0.16, 0xffffff, 0.02, 1.6, -0.14, fridgeGroup);

// シルバー機材ラック
const gearRack = new THREE.Group();
gearRack.position.set(1.6, 0, -0.88);
roomGroup.add(gearRack);
[0.06, 0.55, 1.05, 1.56].forEach((sy) => addBox(0.52, 0.03, 1.02, steelMat, 0, sy, 0, gearRack));
[
  [-0.24, -0.48],
  [0.24, -0.48],
  [-0.24, 0.48],
  [0.24, 0.48]
].forEach(([px, pz]) => {
  addBox(0.03, 1.62, 0.03, steelMat, px, 0.81, pz, gearRack);
});
addBox(0.38, 0.34, 0.38, 0x94a3b8, -0.02, 0.74, 0.2, gearRack);
addBox(0.24, 0.22, 0.24, 0x3b82f6, -0.02, 1.18, 0.24, gearRack);
addBox(0.42, 0.36, 0.46, 0x475569, 0, 0.24, 0.18, gearRack);

// 緑コンテナ（「黙って持っていけ Take Free」）
const takeFreeBox = addBox(0.42, 0.3, 0.48, 0x16a34a, 1.56, 0.15, -1.68);
const takeFreeLabel = new THREE.Mesh(
  new THREE.PlaneGeometry(0.34, 0.22),
  new THREE.MeshBasicMaterial({ map: takeFreeTex })
);
takeFreeLabel.rotation.y = -Math.PI / 2;
takeFreeLabel.position.set(-0.215, 0, 0);
takeFreeBox.add(takeFreeLabel);

// ダークブラウン本棚＆最上段のPCパーツ外箱
const bookshelf = new THREE.Group();
bookshelf.position.set(1.64, 0, -2.42);
roomGroup.add(bookshelf);
const shelfWoodMat = new THREE.MeshLambertMaterial({ color: 0x261c16 });
addBox(0.025, 1.82, 0.88, shelfWoodMat, 0.18, 0.91, 0, bookshelf);
addBox(0.4, 1.82, 0.035, shelfWoodMat, 0, 0.91, -0.44, bookshelf);
addBox(0.4, 1.82, 0.035, shelfWoodMat, 0, 0.91, 0.44, bookshelf);
addBox(0.38, 1.82, 0.025, shelfWoodMat, 0, 0.91, 0, bookshelf);
[0.1, 0.42, 0.78, 1.14, 1.48, 1.8].forEach((sy) => {
  addBox(0.38, 0.03, 0.86, 0x3b2b22, -0.01, sy, 0, bookshelf);
});
const bookCols = [0xef4444, 0x3b82f6, 0xf8fafc, 0x10b981, 0xf59e0b, 0x6366f1];
for (let s = 0; s < 3; s++) {
  for (let b = 0; b < 9; b++) {
    addBox(0.22, 0.24, 0.05, bookCols[(s + b) % bookCols.length], -0.05, 0.56 + s * 0.36, -0.34 + b * 0.08, bookshelf);
  }
}
addBox(0.36, 0.32, 0.42, 0x1e293b, 0, 1.98, 0.2, bookshelf);
addBox(0.36, 0.36, 0.38, 0x94a3b8, 0, 2.0, -0.2, bookshelf);
addBox(0.36, 0.24, 0.42, 0x2563eb, 0, 2.28, -0.18, bookshelf);
addBox(0.36, 0.22, 0.44, 0xdc2626, 0, 2.5, 0.02, bookshelf);

// ==========================================
// 7. 突き当たり奥壁側（Z = -halfD：ロールスクリーン窓＆奥スチールラック・テレビ・水色座面の白椅子）
// ==========================================
addBox(1.45, 1.25, 0.04, 0xf8fafc, 0.22, 1.65, -halfD + 0.03, wallSides.back);

const backRack = new THREE.Group();
backRack.position.set(0.35, 0, -halfD + 0.42);
roomGroup.add(backRack);
[0.08, 0.52, 0.96, 1.38].forEach((sy) => addBox(1.05, 0.03, 0.46, steelMat, 0, sy, 0, backRack));
[
  [-0.5, -0.21],
  [0.5, -0.21],
  [-0.5, 0.21],
  [0.5, 0.21]
].forEach(([px, pz]) => {
  addBox(0.03, 1.42, 0.03, steelMat, px, 0.71, pz, backRack);
});
addBox(0.76, 0.42, 0.04, 0x111827, 0.05, 0.76, 0.05, backRack);
addWhiteBlueChair(1.06, -halfD + 0.78, 'north', '奥ラック前の白い椅子', false);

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

Object.values(wallSides).forEach((side) => mergeStaticMeshes(side, new Set()));
mergeStaticMeshes(roomGroup, new Set(Object.values(wallSides)));