// 部室の什器の種類。見た目はローカル座標で作り、置く位置と向きは rooms/room8/objects.json で決める
import * as THREE from 'three';
import { addBox, makeCanvasTexture } from '../../rooms/common/geometry.js';
import {
  codeScreenTex,
  kodeScreenTex,
  legacyCodeScreenTex,
  rackPosterTextures,
  takeFreeTex,
  wallpaperTex,
  whiteboardTex,
  woodTex
} from './textures.js';

// モニターの画面。plugins/monitor/monitor.js が画面共有を映すときに使う
export const monitorScreens = [];
const SCREENS = { code: codeScreenTex, wallpaper: wallpaperTex, legacyCode: legacyCodeScreenTex, kode: kodeScreenTex };
const steelMat = new THREE.MeshLambertMaterial({ color: 0x9aa3af });
const woodMat = new THREE.MeshLambertMaterial({ map: woodTex });

// 4本脚の位置（中心から ±x・±z）
const corners = (x, z) => [
  [-x, -z],
  [x, -z],
  [-x, z],
  [x, z]
];

// 入口左の小物入れ
function drawers() {
  const g = new THREE.Group();
  addBox(0.42, 0.55, 0.48, 0xd6d3d1, 0, 0.275, 0, g);
  [0xef4444, 0x3b82f6, 0x22c55e, 0xeab308, 0xa855f7].forEach((color, i) => {
    const y = 0.6 + i * 0.09;
    addBox(0.34, 0.08, 0.42, color, 0, y, 0, g);
    addBox(0.02, 0.018, 0.1, 0x334155, 0.176, y, 0, g);
  });
  return g;
}

// 青い収納箱
function blueContainer() {
  const g = new THREE.Group();
  addBox(0.28, 0.46, 0.36, 0x60a5fa, 0, 0.23, 0, g);
  return g;
}

// 手書きのホワイトボード（スタンド付き）
function whiteboardStand() {
  const g = new THREE.Group();
  addBox(0.04, 1.36, 0.04, 0x1e293b, 0, 0.68, -0.34, g);
  addBox(0.04, 1.36, 0.04, 0x1e293b, 0, 0.68, 0.34, g);
  const board = new THREE.Mesh(
    new THREE.BoxGeometry(0.03, 0.94, 0.66),
    new THREE.MeshLambertMaterial({ map: whiteboardTex })
  );
  board.position.set(0, 0.78, 0);
  g.add(board);
  // 板に貼る絵（whiteboard プラグインが描けるようにする）
  g.userData.texture = whiteboardTex;
  return g;
}

function addMonitor(parent, { x, z, rotation = 0, width: w, height: h, screen }) {
  const mg = new THREE.Group();
  mg.position.set(x, 0.738, z);
  mg.rotation.y = (rotation * Math.PI) / 180;
  parent.add(mg);
  addBox(0.18, 0.015, 0.16, 0x1e293b, 0, 0.008, 0, mg);
  addBox(0.04, 0.16, 0.03, 0x1e293b, -0.02, 0.08, 0, mg);
  addBox(0.03, h, w, 0x111827, 0.01, 0.14 + h / 2, 0, mg);
  const tex = SCREENS[screen];
  const scrMat = tex ? new THREE.MeshBasicMaterial({ map: tex }) : new THREE.MeshLambertMaterial({ color: 0x090d16 });
  const scr = new THREE.Mesh(new THREE.PlaneGeometry(w - 0.03, h - 0.03), scrMat);
  scr.rotation.y = Math.PI / 2;
  scr.position.set(0.027, 0.14 + h / 2, 0);
  scr.userData.screenSize = [w - 0.03, h - 0.03];
  mg.add(scr);
  monitorScreens.push(scr);
}

// PCデスク。params: { width, depth, monitors: [{ x, z, rotation（度）, width, height, screen }], cases: [{ z, color }], webcam: [x, y, z] }
function desk({ width: w, depth: d, monitors = [], cases = [], webcam }) {
  const g = new THREE.Group();
  addBox(d, 0.035, w, woodMat, 0, 0.72, 0, g);
  for (const [lx, lz] of corners(d / 2 - 0.04, w / 2 - 0.04)) addBox(0.04, 0.7, 0.04, 0x64748b, lx, 0.35, lz, g);
  for (const monitor of monitors) addMonitor(g, monitor);
  if (webcam) addBox(0.04, 0.03, 0.08, 0x1e293b, ...webcam, g);
  for (const { z, color } of cases) addBox(0.44, 0.46, 0.22, color, -0.1, 0.23, z, g);
  return g;
}

// ネットワーク機器のローテーブル（ルーター・スイッチングハブ）
function networkTable() {
  const g = new THREE.Group();
  addBox(0.54, 0.028, 0.62, new THREE.MeshLambertMaterial({ color: 0x6b7280 }), 0, 0.44, 0, g);
  addBox(0.55, 0.018, 0.63, 0x1e293b, 0, 0.432, 0, g);
  for (const [lx, lz] of corners(0.22, 0.26)) addBox(0.026, 0.43, 0.026, 0x1e293b, lx, 0.215, lz, g);
  addBox(0.24, 0.2, 0.045, 0x111827, -0.04, 0.554, 0.16, g);
  [0x22c55e, 0x3b82f6, 0x22c55e, 0xeab308].forEach((col, i) => {
    addBox(0.01, 0.012, 0.01, col, 0.083, 0.61 - i * 0.025, 0.16, g);
  });
  addBox(0.28, 0.044, 0.34, 0xf1f5f9, -0.02, 0.476, -0.1, g);
  addBox(0.015, 0.032, 0.32, 0xcbd5e1, 0.122, 0.476, -0.1, g);
  for (let p = 0; p < 8; p++) {
    addBox(0.01, 0.016, 0.024, 0x1e293b, 0.128, 0.476, -0.23 + p * 0.035, g);
    addBox(0.008, 0.008, 0.01, p % 2 === 0 ? 0x22c55e : 0xf59e0b, 0.128, 0.49, -0.23 + p * 0.035, g);
  }
  addBox(0.11, 0.036, 0.085, 0x111827, 0.02, 0.516, -0.04, g);
  addBox(0.008, 0.008, 0.008, 0xef4444, 0.076, 0.516, -0.02, g);
  return g;
}

// 小型プリンター台と複合機
function printerTable() {
  const g = new THREE.Group();
  for (const [lx, lz] of corners(0.17, 0.2)) addBox(0.035, 0.426, 0.035, 0x475569, lx, 0.213, lz, g);
  addBox(0.42, 0.03, 0.48, woodMat, 0, 0.44, 0, g);
  addBox(0.36, 0.15, 0.4, 0x1e293b, 0, 0.53, 0, g);
  return g;
}

// 大型サーバーラック。前面のメッシュドア（userData.door）は plugins/doors が開け閉めする
function serverRack() {
  const g = new THREE.Group();
  const frameMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });
  const panelMat = new THREE.MeshLambertMaterial({ color: 0xd8dee6 });
  const meshTex = makeCanvasTexture(128, 352, (ctx, w, h) => {
    ctx.fillStyle = '#64748b';
    ctx.fillRect(0, 0, w, h);
    for (let y = 1; y < h; y += 6) for (let x = 1; x < w; x += 6) ctx.clearRect(x, y, 4, 4);
  });
  const meshMat = new THREE.MeshLambertMaterial({ map: meshTex, alphaTest: 0.5, side: THREE.DoubleSide });
  addBox(0.96, 0.04, 0.74, panelMat, 0, 1.98, 0, g);
  addBox(0.96, 0.05, 0.74, frameMat, 0, 0.025, 0, g);
  addBox(0.03, 1.94, 0.72, panelMat, -0.46, 1.0, 0, g);
  addBox(0.94, 1.94, 0.03, panelMat, 0, 1.0, 0.36, g);
  addBox(0.94, 1.94, 0.03, panelMat, 0, 1.0, -0.36, g);
  [1.64, 1.56, 1.18, 1.1].forEach((sy, idx) => {
    addBox(0.68, 0.06, 0.54, idx % 2 === 0 ? 0x1e293b : 0x334155, -0.04, sy, 0, g);
    for (let d = 0; d < 6; d++) addBox(0.02, 0.035, 0.07, 0x0f172a, 0.3, sy, -0.22 + d * 0.088, g);
  });
  addBox(0.05, 0.07, 0.08, 0xf8fafc, 0.16, 1.25, -0.18, g);
  const door = new THREE.Group();
  door.position.set(0.505, 1, 0.35);
  g.add(door);
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.62, 1.83), meshMat);
  mesh.rotation.y = Math.PI / 2;
  mesh.position.z = -0.35;
  door.add(mesh);
  for (const z of [-0.025, -0.675]) addBox(0.045, 1.83, 0.045, frameMat, 0, 0, z, door);
  for (const y of [-0.935, 0.935]) addBox(0.045, 0.04, 0.69, frameMat, 0, y, -0.35, door);
  const handle = addBox(0.055, 0.22, 0.04, frameMat, 0.035, -0.08, -0.615, door);
  // サーバーラック前面の掲示紙。上から poster1、poster2、poster3。
  rackPosterTextures.forEach((texture, index) => {
    const poster = new THREE.Mesh(
      new THREE.PlaneGeometry(0.42, 0.29),
      new THREE.MeshLambertMaterial({ map: texture })
    );
    poster.position.set(0.04, 1.58 - index * 0.31, 0.378);
    g.add(poster);
  });
  addBox(0.38, 0.2, 0.34, 0xf8fafc, -0.14, 2.1, 0.1, g);
  addBox(0.34, 0.16, 0.28, 0xe2e8f0, 0.12, 2.08, -0.1, g);
  g.userData.door = door;
  g.userData.handle = handle;
  g.userData.static = [door];
  return g;
}

// 白い扇風機。羽根（userData.rotor）は plugins/fan が回す
function fan() {
  const g = new THREE.Group();
  const shell = new THREE.MeshLambertMaterial({ color: 0xf1f5f9 });
  const chrome = new THREE.MeshLambertMaterial({ color: 0x9daab5 });
  const guard = new THREE.MeshLambertMaterial({ color: 0xdbe2e9 });
  const blades = new THREE.MeshLambertMaterial({ color: 0xa0b8c5, side: THREE.DoubleSide });
  const base = new THREE.Mesh(new THREE.CylinderGeometry(0.145, 0.165, 0.038, 40), shell);
  base.position.y = 0.019;
  g.add(base);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.022, 0.03, 0.44, 20), shell);
  stem.position.y = 0.25;
  g.add(stem);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.25, 16), chrome);
  pole.position.y = 0.59;
  g.add(pole);
  for (const [i, color] of [0x637381, 0xc2cbd2, 0xc2cbd2].entries())
    addBox(0.012, 0.006, 0.018, color, 0.075 + i * 0.02, 0.041, 0, g);
  const head = new THREE.Group();
  head.rotation.y = Math.PI / 2;
  head.position.set(0.03, 0.76, 0);
  g.add(head);
  addBox(0.045, 0.085, 0.06, shell, 0, -0.045, -0.04, head);
  const motor = new THREE.Mesh(new THREE.CylinderGeometry(0.055, 0.065, 0.07, 24), shell);
  motor.rotation.x = Math.PI / 2;
  motor.position.z = -0.058;
  head.add(motor);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.032, 0.032, 0.063, 24), shell);
  hub.rotation.x = Math.PI / 2;
  hub.position.z = 0.006;
  head.add(hub);
  const rotor = new THREE.Group();
  rotor.name = 'portable-fan-rotor';
  head.add(rotor);
  const blade = new THREE.Shape();
  blade.moveTo(0.024, 0.008);
  blade.bezierCurveTo(0.058, 0.014, 0.071, 0.121, 0.13, 0.113);
  blade.bezierCurveTo(0.181, 0.107, 0.169, 0.04, 0.125, 0.02);
  blade.quadraticCurveTo(0.075, -0.012, 0.024, -0.014);
  blade.closePath();
  const bladeGeometry = new THREE.ShapeGeometry(blade, 12);
  bladeGeometry.scale(0.94, 0.94, 1);
  for (let i = 0; i < 3; i++) {
    const bladeMesh = new THREE.Mesh(bladeGeometry, blades);
    bladeMesh.rotation.z = i * ((2 * Math.PI) / 3);
    rotor.add(bladeMesh);
  }
  // ガードの前面は中心に向かって膨らませ、羽根との間にすき間を取る
  head.add(new THREE.Mesh(new THREE.TorusGeometry(0.187, 0.005, 8, 56), guard));
  for (const side of [-1, 1]) {
    for (const radius of [0.079, 0.124, 0.159]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, 0.0014, 5, 48), guard);
      ring.position.z = side * 0.046 * (1 - (radius / 0.187) ** 2);
      head.add(ring);
    }
    for (let i = 0; i < 18; i++) {
      const angle = (i * 2 * Math.PI) / 18;
      const points = [0.03, 0.079, 0.124, 0.159, 0.187].map(
        (r) => new THREE.Vector3(r * Math.cos(angle), r * Math.sin(angle), side * 0.046 * (1 - (r / 0.187) ** 2))
      );
      head.add(new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), 8, 0.0013, 5, false), guard));
    }
  }
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.033, 0.038, 0.014, 24), shell);
  cap.rotation.x = Math.PI / 2;
  cap.position.z = 0.045;
  head.add(cap);
  g.userData.rotor = rotor;
  return g;
}

// スチールラック。params: { width, depth, shelves: [棚板の高さ], height（柱の高さ）, legs: [柱の x, z], boxes: [[w, h, d, color, x, y, z]] }
function steelRack({ width, depth, shelves, height, legs, boxes = [] }) {
  const g = new THREE.Group();
  for (const sy of shelves) addBox(width, 0.03, depth, steelMat, 0, sy, 0, g);
  for (const [px, pz] of corners(...legs)) addBox(0.03, height, 0.03, steelMat, px, height / 2, pz, g);
  for (const [w, h, d, color, x, y, z] of boxes) addBox(w, h, d, color, x, y, z, g);
  return g;
}

// 白い折りたたみテーブル（ノートPCと巻いた LAN ケーブル）
function whiteTable() {
  const g = new THREE.Group();
  addBox(0.66, 0.035, 1.54, 0xf8fafc, 0, 0.71, 0, g);
  const top = 0.71 + 0.035 / 2;
  for (const [lx, lz] of corners(0.28, 0.68)) addBox(0.035, 0.69, 0.035, 0x94a3b8, lx, 0.345, lz, g);
  addBox(0.24, 0.16, 0.56, 0x334155, -0.05, 0.08, -0.05, g);
  addBox(0.24, 0.013, 0.34, 0x1e293b, -0.05, top + 0.0065, 0.32, g);
  addBox(0.236, 0.008, 0.334, 0x475569, -0.05, top + 0.017, 0.32, g);
  const cableMat = new THREE.MeshLambertMaterial({ color: 0x22c55e });
  const coilGeometry = new THREE.TorusGeometry(0.108, 0.014, 8, 36);
  for (let turn = 0; turn < 3; turn++) {
    const coil = new THREE.Mesh(coilGeometry, cableMat);
    coil.rotation.x = -Math.PI / 2;
    coil.position.set(0.05, top + 0.014 + turn * 0.027, -0.35);
    g.add(coil);
  }
  addBox(0.026, 0.015, 0.017, 0xcbd5e1, 0.155, top + 0.0075, -0.21, g);
  addBox(0.016, 0.013, 0.045, cableMat, 0.155, top + 0.0065, -0.24, g);
  return g;
}

// 床置きの黒PCケース2台と、上の緑の LAN ケーブル束
function pcCases() {
  const g = new THREE.Group();
  addBox(0.44, 0.48, 0.22, 0x111827, 0, 0.24, 0.12, g);
  addBox(0.42, 0.44, 0.2, 0x334155, 0, 0.22, -0.12, g);
  addBox(0.36, 0.14, 0.42, 0x22c55e, -0.02, 0.55, 0.01, g);
  return g;
}

// 2ドア冷蔵庫と電子レンジ・ケトル。扉（userData.doors）は plugins/fridge が開け閉めする
function fridge() {
  const g = new THREE.Group();
  const shell = new THREE.MeshLambertMaterial({ color: 0xf8fafc });
  const inside = new THREE.MeshLambertMaterial({ color: 0xe2e8f0 });
  const shelf = new THREE.MeshLambertMaterial({ color: 0xcbd5e1 });
  addBox(0.045, 1.24, 0.52, shell, 0.2575, 0.62, 0, g);
  for (const z of [-0.245, 0.245]) addBox(0.49, 1.24, 0.03, shell, -0.01, 0.62, z, g);
  for (const y of [0.025, 0.46, 1.215]) addBox(0.49, 0.05, 0.46, inside, -0.01, y, 0, g);
  for (const y of [0.72, 0.97]) addBox(0.45, 0.018, 0.44, shelf, -0.01, y, 0, g);
  addBox(0.44, 0.018, 0.44, shelf, -0.01, 0.23, 0, g);
  const makeDoor = (bottom, top) => {
    const door = new THREE.Group();
    door.position.set(-0.255, (bottom + top) / 2, 0.25);
    door.userData.open = false;
    g.add(door);
    const height = top - bottom - 0.008;
    addBox(0.05, height, 0.5, shell, 0, 0, -0.25, door);
    addBox(0.012, height - 0.04, 0.46, inside, 0.027, 0, -0.25, door);
    addBox(0.035, 0.12, 0.035, 0x94a3b8, -0.04, 0, -0.45, door);
    addBox(0.07, 0.035, 0.43, shelf, 0.06, -height / 2 + 0.085, -0.25, door);
    return door;
  };
  const doors = { upper: makeDoor(0.46, 1.24), lower: makeDoor(0, 0.46) };
  addBox(0.36, 0.26, 0.42, 0xf1f5f9, -0.02, 1.37, 0.02, g);
  addBox(0.02, 0.16, 0.24, 0x1e293b, -0.205, 1.38, 0.05, g);
  addBox(0.16, 0.2, 0.16, 0xffffff, 0.02, 1.6, -0.14, g);
  g.userData.doors = doors;
  g.userData.static = Object.values(doors);
  return g;
}

// 緑コンテナ（Take Free）
function takeFreeContainer() {
  const g = new THREE.Group();
  const box = addBox(0.42, 0.3, 0.48, 0x16a34a, 0, 0.15, 0, g);
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(0.34, 0.22),
    new THREE.MeshLambertMaterial({ map: takeFreeTex })
  );
  label.rotation.y = -Math.PI / 2;
  label.position.set(-0.215, 0, 0);
  box.add(label);
  return g;
}

// ダークブラウンの本棚と、最上段の PC パーツの外箱
function bookshelf() {
  const g = new THREE.Group();
  const wood = new THREE.MeshLambertMaterial({ color: 0x261c16 });
  addBox(0.025, 1.82, 0.88, wood, 0.18, 0.91, 0, g);
  addBox(0.4, 1.82, 0.035, wood, 0, 0.91, -0.44, g);
  addBox(0.4, 1.82, 0.035, wood, 0, 0.91, 0.44, g);
  addBox(0.35, 1.805, 0.025, wood, -0.005, 0.91, 0, g);
  for (const sy of [0.1, 0.42, 0.78, 1.14, 1.48, 1.805]) addBox(0.38, 0.03, 0.86, 0x3b2b22, -0.01, sy, 0, g);
  const colors = [0xef4444, 0x3b82f6, 0xf8fafc, 0x10b981, 0xf59e0b, 0x6366f1];
  for (let s = 0; s < 3; s++) {
    for (let b = 0; b < 9; b++) {
      if (b === 4) continue; // 中央の仕切り板
      addBox(0.22, 0.24, 0.05, colors[(s + b) % colors.length], -0.05, 0.56 + s * 0.36, -0.34 + b * 0.08, g);
    }
  }
  addBox(0.36, 0.32, 0.42, 0x1e293b, 0, 1.98, 0.2, g);
  addBox(0.36, 0.36, 0.38, 0x94a3b8, 0, 2.0, -0.21, g);
  addBox(0.34, 0.24, 0.36, 0x2563eb, 0, 2.3, -0.21, g);
  addBox(0.35, 0.22, 0.44, 0xdc2626, 0, 2.53, -0.12, g);
  return g;
}

// 廊下の壁の部屋の名札。params: { number, name }
function roomPlate({ number, name, heading = `部室 ${number}` }) {
  const tex = makeCanvasTexture(256, 128, (ctx, w, h) => {
    ctx.fillStyle = '#1e293b';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#1d4ed8';
    ctx.fillRect(6, 6, w - 12, 48);
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 24px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(heading, w / 2, 38);
    ctx.fillStyle = '#f1f5f9';
    ctx.fillRect(12, 62, w - 24, 52);
    ctx.fillStyle = '#0f172a';
    ctx.font = 'bold 22px sans-serif';
    ctx.fillText(name, w / 2, 96);
  });
  return new THREE.Mesh(new THREE.PlaneGeometry(0.32, 0.16), new THREE.MeshBasicMaterial({ map: tex }));
}

// 壁に付いた閉じた扉（開け閉めしない）
function wallDoor() {
  const g = new THREE.Group();
  addBox(1.42, 2.1, 0.04, 0xe2e8f0, 0, 1.05, 0, g);
  return g;
}

export const FURNITURE_TYPES = {
  'room-plate': { create: roomPlate },
  'wall-door': { create: wallDoor },
  drawers: { create: drawers },
  'blue-container': {
    create: blueContainer,
    traits: { movable: { radius: 0.23, gripHeight: 0.38, gripWidth: 0.14, lift: 0.43 } }
  },
  'whiteboard-stand': { create: whiteboardStand },
  desk: { create: desk },
  'network-table': { create: networkTable },
  'printer-table': { create: printerTable },
  'server-rack': { create: serverRack },
  fan: { create: fan, traits: { movable: { radius: 0.23, gripHeight: 0.55, gripWidth: 0.065, lift: 0.25 } } },
  'steel-rack': { create: steelRack },
  'white-table': { create: whiteTable },
  'pc-cases': { create: pcCases },
  fridge: { create: fridge },
  'take-free-container': {
    create: takeFreeContainer,
    traits: { movable: { radius: 0.32, gripHeight: 0.22, gripWidth: 0.21, lift: 0.55, top: 0.3, size: [0.42, 0.48] } }
  },
  bookshelf: { create: bookshelf }
};
