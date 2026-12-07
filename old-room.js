// 部屋の建築と什器。roomGroup をシーンに追加するのは呼び出し側で行う
import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

// ==========================================
// 2. プロシージャルテクスチャ生成ユーティリティ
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

// タイルカーペット床
const carpetTex = makeCanvasTexture(
  256,
  256,
  (ctx, w, h) => {
    ctx.fillStyle = '#5a606c';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#505662';
    ctx.fillRect(0, 0, w / 2, h / 2);
    ctx.fillRect(w / 2, h / 2, w / 2, h / 2);
    ctx.strokeStyle = '#424752';
    ctx.lineWidth = 2;
    ctx.strokeRect(0, 0, w / 2, h / 2);
    ctx.strokeRect(w / 2, 0, w / 2, h / 2);
    ctx.strokeRect(0, h / 2, w / 2, h / 2);
    ctx.strokeRect(w / 2, h / 2, w / 2, h / 2);
  },
  8,
  22
);

// 天井ジプトーン模様（明るい白ベース）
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
    for (let i = 0; i < 45; i++) {
      ctx.fillRect((i * 53) % w, (i * 97) % h, 2, 2);
    }
  },
  6,
  16
);

// 木目デスク天板
const woodTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#c59b6d';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(130, 88, 48, 0.16)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 2 + (y % 3));
  }
});

// デスクトップ画面（大学名・部名）
const kodeScreenTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, w, 22);
  ctx.fillStyle = '#3b82f6';
  ctx.fillRect(16, 6, 80, 10);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 26px "Noto Sans JP", sans-serif';
  ctx.fillText('大阪産業大学', w / 2, h / 2 - 14);
  ctx.fillStyle = '#1d4ed8';
  ctx.font = 'bold 40px "Noto Sans JP", sans-serif';
  ctx.fillText('電子計算研究部', w / 2, h / 2 + 34);
});

// サブPC画面（エディタ・Web）
const codeScreenTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 95, h);
  const colors = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f472b6'];
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(112 + (i % 3) * 14, 24 + i * 16, 80 + ((i * 37) % 180), 7);
  }
});

// サーバーラックの黄色い掲示紙
const yellowPosterTex = makeCanvasTexture(256, 320, (ctx, w, h) => {
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#eab308';
  ctx.lineWidth = 4;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = '#854d0e';
  ctx.fillRect(24, 28, w - 48, 12);
  ctx.fillStyle = '#713f12';
  for (let y = 62; y < h - 30; y += 22) {
    ctx.fillRect(24, y, w - 60 - (y % 40), 7);
  }
});

// ドアの「カギを閉めましょう！」掲示紙
const doorNoticeTex = makeCanvasTexture(256, 340, (ctx, w, h) => {
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#cbd5e1';
  ctx.lineWidth = 3;
  ctx.strokeRect(4, 4, w - 8, h - 8);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 20px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('カギを閉めましょう！', w / 2, 38);
  ctx.strokeStyle = '#475569';
  ctx.strokeRect(24, 58, 92, 74);
  ctx.strokeRect(140, 58, 92, 74);
  ctx.fillStyle = '#64748b';
  for (let y = 158; y < h - 24; y += 22) {
    ctx.fillRect(24, y, w - 48, 8);
  }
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
// 3. 縦長の部室建築＆什器レイアウト（幅3.8m × 奥行き10.6m）
// ==========================================
const ROOM_W = 3.8;
const ROOM_D = 7.95;
export const ROOM_H = 2.85;
export const halfW = ROOM_W / 2;
export const halfD = ROOM_D / 2;
// 入口側の位置は維持し、奥の壁だけを本棚のすぐ後ろまで近づける
export const ROOM_Z_OFFSET = (10.6 - ROOM_D) / 2;
// 家具の座標は奥行き10.6 m の部屋で決めたため、入口側の家具が手前壁の外へはみ出していた。
// 家具全体を奥へずらして、入口側のはみ出しと窓側の空きを解消する（入口横のメタルラックは除く）
export const FURNITURE_SHIFT_Z = -0.9;
export const worldMinZ = -halfD + ROOM_Z_OFFSET;
export const worldMaxZ = halfD + ROOM_Z_OFFSET;

export const roomGroup = new THREE.Group();
roomGroup.position.z = ROOM_Z_OFFSET;

// 床・天井・4面壁
const floorMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(ROOM_W, ROOM_D),
  new THREE.MeshLambertMaterial({ map: carpetTex })
);
floorMesh.rotation.x = -Math.PI / 2;
roomGroup.add(floorMesh);

const ceilMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(ROOM_W, ROOM_D),
  new THREE.MeshLambertMaterial({ map: ceilingTex, emissive: 0xdbe2ea, emissiveIntensity: 0.32 })
);
ceilMesh.rotation.x = Math.PI / 2;
ceilMesh.position.y = ROOM_H;
roomGroup.add(ceilMesh);

const wallMat = new THREE.MeshLambertMaterial({ color: 0xf8fafc, emissive: 0xe2e8f0, emissiveIntensity: 0.14 });
// カメラが壁の外側に出たとき、壁と壁に付いた物をまとめて非表示にするためのグループ
export const wallSides = {
  left: new THREE.Group(),
  right: new THREE.Group(),
  front: new THREE.Group(),
  back: new THREE.Group()
};
Object.values(wallSides).forEach((g) => roomGroup.add(g));

const leftWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat);
leftWall.rotation.y = Math.PI / 2;
leftWall.position.set(-halfW, ROOM_H / 2, 0);
wallSides.left.add(leftWall);

const rightWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_D, ROOM_H), wallMat);
rightWall.rotation.y = -Math.PI / 2;
rightWall.position.set(halfW, ROOM_H / 2, 0);
wallSides.right.add(rightWall);

// 入口側の壁は、ドア1枚分の開口を空けて左右と上部に分割する
const doorCenterX = -0.25;
const doorWidth = 1.52;
const doorHeight = 2.12;
const leftWallWidth = doorCenterX - doorWidth / 2 + halfW;
const rightWallWidth = halfW - (doorCenterX + doorWidth / 2);
const frontWallParts = [
  { width: leftWallWidth, x: -halfW + leftWallWidth / 2, height: ROOM_H, y: ROOM_H / 2 },
  { width: rightWallWidth, x: doorCenterX + doorWidth / 2 + rightWallWidth / 2, height: ROOM_H, y: ROOM_H / 2 },
  { width: doorWidth, x: doorCenterX, height: ROOM_H - doorHeight, y: doorHeight + (ROOM_H - doorHeight) / 2 }
];
frontWallParts.forEach(({ width, x, height, y }) => {
  const segment = new THREE.Mesh(new THREE.PlaneGeometry(width, height), wallMat);
  segment.rotation.y = Math.PI;
  segment.position.set(x, y, halfD);
  wallSides.front.add(segment);
});

const backWall = new THREE.Mesh(new THREE.PlaneGeometry(ROOM_W, ROOM_H), wallMat);
backWall.position.set(0, ROOM_H / 2, -halfD);
wallSides.back.add(backWall);

// 巾木（黒ライン）
const baseMat = new THREE.MeshLambertMaterial({ color: 0x1e2026 });
[
  [0.03, 0.08, ROOM_D, -halfW + 0.015, 0.04, 0, 'left'],
  [0.03, 0.08, ROOM_D, halfW - 0.015, 0.04, 0, 'right'],
  [leftWallWidth, 0.08, 0.03, -halfW + leftWallWidth / 2, 0.04, halfD - 0.015, 'front'],
  [rightWallWidth, 0.08, 0.03, doorCenterX + doorWidth / 2 + rightWallWidth / 2, 0.04, halfD - 0.015, 'front'],
  [ROOM_W, 0.08, 0.03, 0, 0.04, -halfD + 0.015, 'back']
].forEach(([w, h, d, x, y, z, side]) => {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), baseMat);
  m.position.set(x, y, z);
  wallSides[side].add(m);
});

// 天井蛍光灯（縦に3本）＆カセットエアコン（2基）
const lightBarMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
[-3.2, 0.0, 3.2].forEach((zPos) => {
  const bar = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.05, 1.35), lightBarMat);
  bar.position.set(0, ROOM_H - 0.03, zPos);
  roomGroup.add(bar);
});
[-2.0, 2.1].forEach((zPos) => {
  const ac = new THREE.Mesh(
    new THREE.BoxGeometry(0.88, 0.06, 0.88),
    new THREE.MeshLambertMaterial({ color: 0xe2e8f0 })
  );
  ac.position.set(0, ROOM_H - 0.03, zPos);
  roomGroup.add(ac);
});

// 簡易ボックス生成ヘルパー
// 同じ色のマテリアルと同じ寸法のジオメトリは使い回す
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

const furnitureStartIndex = roomGroup.children.length;

// --- A. 入口側（手前壁 Z = +halfD） ---
const doorGroup = new THREE.Group();
doorGroup.position.set(-0.25, 0, halfD - 0.03);
wallSides.front.add(doorGroup);
addBox(doorWidth, doorHeight, 0.06, 0xdbe0e6, 0, doorHeight / 2, 0, doorGroup);
addBox(0.02, 2.1, 0.07, 0x94a3b8, 0.14, 1.05, 0, doorGroup); // 扉合わせ目
addBox(0.14, 1.25, 0.07, 0x1e293b, 0.34, 1.15, 0, doorGroup); // 縦長スリット窓
addBox(0.04, 0.16, 0.08, 0x334155, 0.22, 1.02, -0.02, doorGroup); // ドアノブ
addBox(0.28, 0.08, 0.08, 0x475569, 0.48, 2.02, -0.03, doorGroup); // ドアクローザー
const noticeMesh = new THREE.Mesh(
  new THREE.PlaneGeometry(0.24, 0.32),
  new THREE.MeshLambertMaterial({ map: doorNoticeTex })
);
noticeMesh.rotation.y = Math.PI;
noticeMesh.position.set(-0.34, 1.48, -0.035);
doorGroup.add(noticeMesh);
// 左横スイッチプレート
addBox(0.12, 0.18, 0.02, 0xffffff, 0.92, 1.25, -0.01, doorGroup);

// ドア右横（南東角）：Amazon段ボール2箱＆青い袋付きメタルラック＋赤い収納ケース
const entryRack = new THREE.Group();
// 右壁に沿う向きに90度回転し、背面を壁側へ寄せる
entryRack.position.set(1.66, 0, 3.455); // roomGroupの移動分を差し引き、室内に戻す
entryRack.rotation.y = Math.PI / 2;
roomGroup.add(entryRack);
const steelMat = new THREE.MeshLambertMaterial({ color: 0x94a3b8 });
[0.06, 0.55, 1.02, 1.48].forEach((sy) => addBox(0.95, 0.03, 0.46, steelMat, 0, sy, 0, entryRack));
[
  [-0.45, -0.21],
  [0.45, -0.21],
  [-0.45, 0.21],
  [0.45, 0.21]
].forEach(([px, pz]) => {
  addBox(0.03, 1.52, 0.03, steelMat, px, 0.76, pz, entryRack);
});
addBox(0.44, 0.38, 0.38, 0xb88b58, -0.22, 1.68, 0, entryRack); // Amazon段ボール左
addBox(0.4, 0.34, 0.36, 0xc49764, 0.22, 1.66, 0, entryRack); // Amazon段ボール右
addBox(0.36, 0.24, 0.32, 0x1d4ed8, 0.22, 1.92, 0, entryRack); // 青い袋
addBox(0.36, 0.42, 0.38, 0xdc2626, 0.68, 0.21, 0.04, entryRack); // 赤い収納ケース

// --- B. 左側の長い壁（X = -halfW：手前から奥へ一列） ---
// 1. カラフル引き出し棚・青いゴミ箱・手書きホワイトボード (Z = +4.45)
const drawerGroup = new THREE.Group();
drawerGroup.position.set(-1.55, 0, 4.55);
roomGroup.add(drawerGroup);
addBox(0.42, 0.55, 0.48, 0xd6d3d1, 0, 0.275, 0, drawerGroup);
const drawerColors = [0xef4444, 0x3b82f6, 0x22c55e, 0xeab308, 0xa855f7];
drawerColors.forEach((col, i) => {
  addBox(0.34, 0.08, 0.42, col, 0, 0.6 + i * 0.09, 0, drawerGroup);
});
// 青いゴミ箱
addBox(0.28, 0.46, 0.36, 0x60a5fa, 0.04, 0.23, -0.5, drawerGroup);
// 手書きホワイトボード
const wbGroup = new THREE.Group();
wbGroup.position.set(-1.42, 0, 3.45);
wbGroup.rotation.y = 0.22;
roomGroup.add(wbGroup);
addBox(0.04, 1.38, 0.04, 0x1e293b, 0, 0.69, -0.34, wbGroup);
addBox(0.04, 1.38, 0.04, 0x1e293b, 0, 0.69, 0.34, wbGroup);
const wbBoard = new THREE.Mesh(
  new THREE.BoxGeometry(0.03, 0.92, 0.66),
  new THREE.MeshLambertMaterial({ map: whiteboardTex })
);
wbBoard.position.set(0, 0.78, 0);
wbGroup.add(wbBoard);

// 2. 2連モニターPCデスク (Z = +2.25)
const deskWoodMat = new THREE.MeshLambertMaterial({ map: woodTex });
function createDesk(w, d, x, z) {
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  roomGroup.add(g);
  addBox(d, 0.035, w, deskWoodMat, 0, 0.72, 0, g);
  const legMat = 0x1e293b;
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
export const monitorScreens = []; // 実際に画面を表示できるモニターの画面メッシュ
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
// 座れる椅子の一覧（座面中心・座面の高さ・座る向き）
export const seats = [];
function addChair(x, z, rotY, backColor = 0x1e293b, label = '椅子', hasMonitor = false) {
  // 机（-X 側）に向かって座れるよう、背もたれをローカル +X 側に置き、座る人はローカル -X を向く
  seats.push({
    x,
    z: z + FURNITURE_SHIFT_Z,
    seatY: 0.47,
    faceYaw: Math.atan2(-Math.cos(rotY), Math.sin(rotY)),
    label,
    hasMonitor
  });
  const cg = new THREE.Group();
  cg.position.set(x, 0, z);
  cg.rotation.y = rotY;
  roomGroup.add(cg);
  addBox(0.42, 0.03, 0.42, 0x111827, 0, 0.02, 0, cg);
  addBox(0.05, 0.4, 0.05, 0x111827, 0, 0.22, 0, cg);
  addBox(0.46, 0.06, 0.44, 0x1f2937, 0, 0.44, 0, cg);
  addBox(0.06, 0.46, 0.42, backColor, 0.2, 0.7, 0, cg);
}

const deskSub = createDesk(1.4, 0.72, -1.52, 2.25);
addMonitor(deskSub, -0.14, 0.3, -0.12, 0.56, 0.34, codeScreenTex);
addMonitor(deskSub, -0.14, -0.32, 0.12, 0.56, 0.34, codeScreenTex);
addBox(0.14, 0.24, 0.12, 0x92400e, -0.16, 0.86, 0.64, deskSub); // 木製スピーカー
addChair(-0.82, 2.2, 0.2, 0x1e293b, '2連モニターの席', true);

// 2つのPCデスクの間にある低いネットワーク機器用テーブル
// 机同士の隙間に収まるよう奥行きを抑え、天板は濃いグレーにする
const networkTable = new THREE.Group();
networkTable.position.set(-1.48, 0, 1.4125);
roomGroup.add(networkTable);
const networkTableMat = new THREE.MeshLambertMaterial({ color: 0x374151 });
addBox(0.58, 0.035, 0.22, networkTableMat, 0, 0.48, 0, networkTable);
const networkLegMat = new THREE.MeshLambertMaterial({ color: 0x475569 });
[
  [-0.24, -0.085],
  [0.24, -0.085],
  [-0.24, 0.085],
  [0.24, 0.085]
].forEach(([x, z]) => {
  addBox(0.035, 0.46, 0.035, networkLegMat, x, 0.23, z, networkTable);
});
// ルーターとスイッチングハブ
addBox(0.22, 0.055, 0.12, 0x334155, -0.12, 0.525, -0.035, networkTable);
addBox(0.012, 0.14, 0.012, 0x1e293b, -0.2, 0.62, -0.07, networkTable);
addBox(0.012, 0.14, 0.012, 0x1e293b, -0.04, 0.62, -0.07, networkTable);
addBox(0.24, 0.045, 0.09, 0x64748b, 0.14, 0.525, 0.045, networkTable);
for (let i = 0; i < 8; i++) {
  addBox(0.012, 0.012, 0.012, 0x1e293b, 0.055 + i * 0.024, 0.55, 0.005, networkTable);
  addBox(0.009, 0.009, 0.009, i % 3 === 0 ? 0x22c55e : 0xeab308, 0.055 + i * 0.024, 0.55, -0.012, networkTable);
}

// 3. 3連モニターのメインデスク (Z = +0.20)
const deskMain = createDesk(2.15, 0.78, -1.49, 0.2);
// 奥側：大学名・部名のデスクトップ画面＋Webカメラ
addMonitor(deskMain, -0.14, -0.68, 0.14, 0.62, 0.36, kodeScreenTex);
addBox(0.04, 0.03, 0.09, 0x1e293b, -0.12, 1.25, -0.68, deskMain);
// 中央：湾曲モニター
addMonitor(deskMain, -0.15, 0.02, 0.0, 0.58, 0.34, null);
// 手前：大型モニター
addMonitor(deskMain, -0.12, 0.7, -0.16, 0.68, 0.38, null);
// キーボード・書類・白い小型PCタワー
addBox(0.14, 0.02, 0.42, 0x1e293b, 0.14, 0.75, -0.58, deskMain);
addBox(0.14, 0.02, 0.42, 0x1e293b, 0.14, 0.75, 0.56, deskMain);
addBox(0.28, 0.02, 0.22, 0xf8fafc, 0.18, 0.75, -0.94, deskMain);
addBox(0.42, 0.42, 0.2, 0xf1f5f9, -0.14, 0.21, -1.18, deskMain);
// 壁のA4横向き掲示紙
const wallA4 = new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.22), new THREE.MeshLambertMaterial({ color: 0xf8fafc }));
wallA4.rotation.y = Math.PI / 2;
wallA4.position.set(-halfW + 0.01, 1.56, -0.45);
wallSides.left.add(wallA4);
addChair(-0.78, -0.35, -0.25, 0x1e293b, '3連モニターの席', true);

// 4. サーバーラック（黄色い掲示紙2枚・上の白い箱・オリーブ色ジャケット掛けチェア）(Z = -1.75)
const lockerGroup = new THREE.Group();
lockerGroup.position.set(-1.55, 0, -1.75);
roomGroup.add(lockerGroup);
addBox(0.56, 1.82, 0.9, 0xcbd5e1, 0, 0.91, 0, lockerGroup);
addBox(0.02, 1.76, 0.02, 0x64748b, 0.285, 0.91, 0, lockerGroup); // 前扉の合わせ目
// 機器のランプ
[0x22c55e, 0x22c55e, 0xf59e0b, 0x3b82f6].forEach((col, i) => {
  addBox(0.012, 0.018, 0.018, col, 0.288, 1.62, -0.36 + i * 0.05, lockerGroup);
});
addBox(0.38, 0.22, 0.34, 0xf8fafc, 0.04, 1.93, -0.2, lockerGroup); // 上の白い箱
const poster1 = new THREE.Mesh(
  new THREE.PlaneGeometry(0.24, 0.3),
  new THREE.MeshLambertMaterial({ map: yellowPosterTex })
);
poster1.rotation.y = Math.PI / 2;
poster1.position.set(0.286, 1.42, 0.22);
lockerGroup.add(poster1);
const poster2 = new THREE.Mesh(
  new THREE.PlaneGeometry(0.24, 0.36),
  new THREE.MeshLambertMaterial({ map: yellowPosterTex })
);
poster2.rotation.y = Math.PI / 2;
poster2.position.set(0.286, 0.94, 0.22);
lockerGroup.add(poster2);
// オリーブ色ジャケットが掛かったチェア
addChair(-0.95, -1.32, 0.55, 0x4d5d32, 'ジャケットの掛かった椅子');

// 5. サーバーラックの奥：白い扇風機・ネットワークラック・ロールスクリーン窓 (Z = -2.85)
const fanGroup = new THREE.Group();
fanGroup.position.set(-1.62, 0, -2.52);
roomGroup.add(fanGroup);
addBox(0.32, 0.04, 0.32, 0xe2e8f0, 0, 0.02, 0, fanGroup);
addBox(0.05, 0.72, 0.05, 0xe2e8f0, 0, 0.38, 0, fanGroup);
const fanHead = new THREE.Mesh(
  new THREE.CylinderGeometry(0.19, 0.19, 0.1, 16),
  new THREE.MeshLambertMaterial({ color: 0xf8fafc })
);
fanHead.rotation.z = Math.PI / 2;
fanHead.position.set(0.03, 0.76, 0);
fanGroup.add(fanHead);

// --- C. 右側の長い壁（X = +halfW：手前から奥へ一列） ---
// 1. 白い折りたたみテーブル（ノートPC・緑LANケーブル束）(Z = +2.45)
const whiteTable = new THREE.Group();
whiteTable.position.set(1.52, 0, 2.45);
roomGroup.add(whiteTable);
addBox(0.68, 0.035, 1.55, 0xf8fafc, 0, 0.71, 0, whiteTable);
[
  [-0.28, -0.68],
  [0.28, -0.68],
  [-0.28, 0.68],
  [0.28, 0.68]
].forEach(([lx, lz]) => {
  addBox(0.035, 0.69, 0.035, 0x94a3b8, lx, 0.345, lz, whiteTable);
});
// ノートPC＆緑色LANケーブル束
addBox(0.24, 0.02, 0.34, 0x334155, -0.05, 0.74, 0.32, whiteTable);
addBox(0.28, 0.14, 0.28, 0x22c55e, 0.05, 0.8, -0.35, whiteTable);

// 2. 白い2ドア冷蔵庫＋電子レンジ＋電気ケトル (Z = +0.55)
const fridgeGroup = new THREE.Group();
fridgeGroup.position.set(1.56, 0, 0.55);
roomGroup.add(fridgeGroup);
addBox(0.56, 1.24, 0.52, 0xf8fafc, 0, 0.62, 0, fridgeGroup);
addBox(0.02, 0.02, 0.5, 0x94a3b8, -0.285, 0.48, 0, fridgeGroup); // 冷凍・冷蔵境界
// 電子レンジ
addBox(0.36, 0.26, 0.44, 0xf1f5f9, -0.02, 1.37, 0.02, fridgeGroup);
addBox(0.02, 0.16, 0.24, 0x1e293b, -0.205, 1.38, 0.06, fridgeGroup);
// 電気ケトル
addBox(0.16, 0.2, 0.16, 0xffffff, 0.02, 1.6, -0.1, fridgeGroup);

// 3. 機材メタルラック（箱型モニター・AV機材・足元の緑コンテナ）(Z = -0.95)
const gearRack = new THREE.Group();
gearRack.position.set(1.58, 0, -0.95);
roomGroup.add(gearRack);
[0.06, 0.55, 1.05, 1.56].forEach((sy) => addBox(0.52, 0.03, 1.05, steelMat, 0, sy, 0, gearRack));
[
  [-0.24, -0.5],
  [0.24, -0.5],
  [-0.24, 0.5],
  [0.24, 0.5]
].forEach(([px, pz]) => {
  addBox(0.03, 1.62, 0.03, steelMat, px, 0.81, pz, gearRack);
});
addBox(0.38, 0.34, 0.38, 0x94a3b8, -0.02, 0.74, 0.24, gearRack); // 箱型モニター
addBox(0.36, 0.18, 0.42, 0x1e293b, 0, 1.16, -0.18, gearRack); // AV機器
addBox(0.42, 0.28, 0.46, 0x16a34a, -0.12, 0.14, 0.62, gearRack); // 足元の緑コンテナ

// 4. 背の高い黒い木製本棚（PCパーツ外箱・書籍・緑フィギュア）(Z = -2.15)
const bookshelf = new THREE.Group();
bookshelf.position.set(1.62, 0, -2.15);
roomGroup.add(bookshelf);
// 本が見えるように、背板・側板・棚板で構成した開放型の本棚にする
const shelfWoodMat = new THREE.MeshLambertMaterial({ color: 0x261c16 });
addBox(0.025, 1.78, 0.8, shelfWoodMat, 0.17, 0.89, 0, bookshelf); // 背板
addBox(0.38, 1.78, 0.035, shelfWoodMat, 0, 0.89, -0.4, bookshelf); // 左側板
addBox(0.38, 1.78, 0.035, shelfWoodMat, 0, 0.89, 0.4, bookshelf); // 右側板
[0.12, 0.36, 0.74, 1.12, 1.48].forEach((sy) => {
  addBox(0.36, 0.03, 0.8, 0x3b2b22, -0.01, sy, 0, bookshelf);
});
// 本・バインダー
const bookCols = [0xef4444, 0x3b82f6, 0xf8fafc, 0x10b981, 0xf59e0b, 0x6366f1];
for (let s = 0; s < 3; s++) {
  for (let b = 0; b < 8; b++) {
    addBox(0.22, 0.24, 0.05, bookCols[(s + b) % bookCols.length], -0.05, 0.5 + s * 0.38, -0.32 + b * 0.07, bookshelf);
  }
}
// 緑フィギュア＆最上段のPCパーツ箱
addBox(0.1, 0.18, 0.1, 0x22c55e, -0.06, 1.23, 0.26, bookshelf);
addBox(0.34, 0.28, 0.38, 0x1e293b, 0, 1.92, 0.18, bookshelf);
addBox(0.34, 0.32, 0.36, 0x2563eb, 0, 1.94, -0.2, bookshelf);

// --- D. 突き当たり奥壁側（Z = -halfD：奥のPC作業エリア＆窓） ---
// 奥側には机を置かない（写真にないため削除）
// 奥窓ロールスクリーン
addBox(1.5, 1.35, 0.04, 0xf8fafc, -0.45, 1.75, -halfD + 0.03, wallSides.back);

roomGroup.children.slice(furnitureStartIndex).forEach((obj) => {
  if (obj === entryRack || Object.values(wallSides).includes(obj)) return;
  obj.position.z += FURNITURE_SHIFT_Z;
});
wallA4.position.z += FURNITURE_SHIFT_Z;

// ==========================================
// 静的メッシュの結合
// 什器は動かないため、同じマテリアルのメッシュを1つにまとめて描画呼び出しを減らす。
// 壁ごとのグループはカメラ位置で表示を切り替えるため、グループ単位で結合する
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
