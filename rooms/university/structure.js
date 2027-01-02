import * as THREE from 'three';

const ROOM_SIZE = 8;
const CORRIDOR_SIZE = 4;
const ROOM_CENTER = ROOM_SIZE / 2 + CORRIDOR_SIZE / 2;
const HALF_AREA = ROOM_SIZE + CORRIDOR_SIZE / 2;
const WALL = 0.2;
const DOOR_W = 2.9;
const DOOR_H = 2.7;
const CEILING_H = 3.8;

const mat = (color, roughness = 0.88, metalness = 0.02) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness });
const materials = {
  floor: mat(0x343942),
  roomFloor: [mat(0x424750), mat(0x3d454d), mat(0x45464b), mat(0x3a4148)],
  roomFloorByKind: {
    reception: mat(0x55534d),
    waiting: mat(0x4b5056),
    lecture: mat(0x454e59),
    office: mat(0x4a514e),
    library: mat(0x5a5145),
    archive: mat(0x51483e),
    laboratory: mat(0x46545a),
    storage: mat(0x514b43),
    server: mat(0x303943),
    equipment: mat(0x3b4852),
    clubroom: mat(0x4d554b),
    corridor: mat(0x414951),
    control: mat(0x35434b),
    power: mat(0x514b3d)
  },
  wall: mat(0x777d84),
  innerWall: mat(0x666e78),
  ceiling: mat(0x292e36),
  trim: mat(0xaab2bd),
  door: mat(0x303944),
  darkDoor: mat(0x151b23),
  wood: mat(0x604b3c),
  desk: mat(0x51463d),
  metal: mat(0x59616b),
  paper: mat(0xd8d2bd),
  red: mat(0x8c3438),
  green: mat(0x6b9278),
  blue: mat(0x536e8a),
  light: new THREE.MeshBasicMaterial({ color: 0xffe6b0 }),
  emergency: new THREE.MeshBasicMaterial({ color: 0xb53a3a }),
  screen: new THREE.MeshBasicMaterial({ color: 0x8eb8c8 })
};
let surfaceTexturesApplied = false;

function makeSurfaceTexture(draw, repeatX, repeatY) {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 256;
  const context = canvas.getContext('2d');
  if (!context) return null;
  draw(context, 256);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(repeatX, repeatY);
  texture.anisotropy = 4;
  return texture;
}

function applySurfaceTextures() {
  if (surfaceTexturesApplied) return;
  const floorTexture = makeSurfaceTexture((ctx, size) => {
    ctx.fillStyle = '#f3f4f1';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(35,42,50,0.16)';
    ctx.lineWidth = 2;
    for (let p = 0; p <= size; p += 64) {
      ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, p); ctx.lineTo(size, p); ctx.stroke();
    }
    for (let i = 0; i < 220; i++) {
      ctx.fillStyle = i % 2 ? 'rgba(255,255,255,0.12)' : 'rgba(30,36,42,0.035)';
      ctx.fillRect((i * 73) % size, (i * 139) % size, 2, 2);
    }
  }, 4, 4);
  const wallTexture = makeSurfaceTexture((ctx, size) => {
    ctx.fillStyle = '#f7f7f5';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 180; i++) {
      ctx.fillStyle = i % 3 ? 'rgba(60,68,76,0.025)' : 'rgba(255,255,255,0.18)';
      ctx.fillRect((i * 47) % size, (i * 97) % size, 18 + (i % 13), 1 + (i % 2));
    }
    ctx.strokeStyle = 'rgba(40,48,56,0.035)';
    for (let y = 32; y < size; y += 64) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke();
    }
  }, 2, 1);
  const woodTexture = makeSurfaceTexture((ctx, size) => {
    ctx.fillStyle = '#f7f2e9';
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 34; i++) {
      const y = i * 8;
      ctx.strokeStyle = i % 4 === 0 ? 'rgba(70,45,28,0.11)' : 'rgba(110,78,52,0.055)';
      ctx.lineWidth = i % 4 === 0 ? 2 : 1;
      ctx.beginPath(); ctx.moveTo(0, y);
      for (let x = 0; x <= size; x += 32) ctx.lineTo(x, y + Math.sin((x + i * 19) / 37) * 2.2);
      ctx.stroke();
    }
    ctx.strokeStyle = 'rgba(90,58,34,0.12)';
    ctx.beginPath(); ctx.ellipse(174, 86, 22, 7, -0.12, 0, Math.PI * 2); ctx.stroke();
  }, 1, 2);
  const ceilingTexture = makeSurfaceTexture((ctx, size) => {
    ctx.fillStyle = '#f7f8f9';
    ctx.fillRect(0, 0, size, size);
    ctx.strokeStyle = 'rgba(45,52,60,0.055)';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, size - 4, size - 4);
    ctx.strokeStyle = 'rgba(255,255,255,0.16)';
    for (let y = 24; y < size; y += 48) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y); ctx.stroke();
    }
  }, 2, 2);
  if (!floorTexture || !wallTexture || !woodTexture || !ceilingTexture) return;
  const assign = (material, map) => { material.map = map; material.needsUpdate = true; };
  for (const material of [...materials.roomFloor, ...Object.values(materials.roomFloorByKind)]) assign(material, floorTexture);
  assign(materials.wall, wallTexture);
  assign(materials.innerWall, wallTexture);
  assign(materials.wood, woodTexture);
  assign(materials.desk, woodTexture);
  assign(materials.ceiling, ceilingTexture);
  surfaceTexturesApplied = true;
}


const ROOM_SLOTS = [
  { id: 'north-west', label: 'NW', x: -ROOM_CENTER, z: -ROOM_CENTER, side: 'north' },
  { id: 'north-east', label: 'NE', x: ROOM_CENTER, z: -ROOM_CENTER, side: 'north' },
  { id: 'south-west', label: 'SW', x: -ROOM_CENTER, z: ROOM_CENTER, side: 'south' },
  { id: 'south-east', label: 'SE', x: ROOM_CENTER, z: ROOM_CENTER, side: 'south' }
];

function box(parent, size, position, material, name = '') {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.name = name;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function addCollider(colliders, x, z, width, depth, height = 2.2) {
  colliders.push({
    minX: x - width / 2,
    maxX: x + width / 2,
    minZ: z - depth / 2,
    maxZ: z + depth / 2,
    height
  });
}

function solidBox(parent, colliders, size, position, material, name) {
  box(parent, size, position, material, name);
  addCollider(colliders, position[0], position[2], size[0], size[2], position[1] + size[1] / 2);
}

function addWallX(parent, colliders, z, startX, endX, material = materials.innerWall, name = 'wall') {
  if (endX - startX < 0.02) return;
  const length = endX - startX;
  box(parent, [length, CEILING_H, WALL], [(startX + endX) / 2, CEILING_H / 2, z], material, name);
  addCollider(colliders, (startX + endX) / 2, z, length, WALL, CEILING_H);
}

function addWallZ(parent, colliders, x, startZ, endZ, material = materials.wall, name = 'wall') {
  if (endZ - startZ < 0.02) return;
  const length = endZ - startZ;
  box(parent, [WALL, CEILING_H, length], [x, CEILING_H / 2, (startZ + endZ) / 2], material, name);
  addCollider(colliders, x, (startZ + endZ) / 2, WALL, length, CEILING_H);
}

function addWallZWithWindows(parent, colliders, x, startZ, endZ, windowCenters) {
  const windowWidth = 2.65;
  const windowBottom = 1.375;
  const windowTop = 2.925;
  const pierRanges = [];
  let cursor = startZ;
  for (const center of [...windowCenters].sort((a, b) => a - b)) {
    const from = center - windowWidth / 2;
    const to = center + windowWidth / 2;
    if (from > cursor) pierRanges.push([cursor, from]);
    cursor = to;
  }
  if (cursor < endZ) pierRanges.push([cursor, endZ]);

  for (const [from, to] of pierRanges) {
    addWallZ(parent, colliders, x, from, to, materials.wall, 'exterior-wall-pier');
  }

  const length = endZ - startZ;
  const lowerHeight = windowBottom;
  const upperHeight = CEILING_H - windowTop;
  box(parent, [WALL, lowerHeight, length], [x, lowerHeight / 2, (startZ + endZ) / 2], materials.wall, 'exterior-wall-window-sill');
  box(parent, [WALL, upperHeight, length], [x, windowTop + upperHeight / 2, (startZ + endZ) / 2], materials.wall, 'exterior-wall-window-header');
  addCollider(colliders, x, (startZ + endZ) / 2, WALL, length, lowerHeight);
  addCollider(colliders, x, (startZ + endZ) / 2, WALL, length, CEILING_H);
}

function addWallWithOpenings(parent, colliders, z, startX, endX, openings) {
  const sorted = [...openings].sort((a, b) => a[0] - b[0]);
  let cursor = startX;
  for (const [from, to] of sorted) {
    addWallX(parent, colliders, z, cursor, from);
    cursor = to;
  }
  addWallX(parent, colliders, z, cursor, endX);
}

function buildDoor(parent, z, label, hingeSide = 1) {
  const group = new THREE.Group();
  group.position.set(hingeSide * (DOOR_W / 2), 0, z);
  parent.add(group);
  const leaf = box(group, [DOOR_W, DOOR_H, 0.1], [-hingeSide * DOOR_W / 2, DOOR_H / 2, 0], materials.door, label);
  box(group, [0.045, DOOR_H + 0.08, 0.16], [-hingeSide * DOOR_W, DOOR_H / 2, 0], materials.trim);
  box(group, [0.045, DOOR_H + 0.08, 0.16], [0, DOOR_H / 2, 0], materials.trim);
  box(group, [DOOR_W + 0.08, 0.045, 0.16], [-hingeSide * DOOR_W / 2, DOOR_H + 0.02, 0], materials.trim);
  box(group, [0.045, 0.15, 0.07], [-hingeSide * 0.18, 1.02, 0.07], materials.trim);
  return { group, leaf };
}

function makeCanvasSign(parent, title, subtitle, position, rotationY = 0, size = [2.35, 0.62]) {
  const canvas = document.createElement('canvas');
  canvas.width = 640;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#18212b';
  ctx.fillRect(0, 0, 640, 192);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = '#aebdce';
  ctx.font = 'bold 23px sans-serif';
  while (ctx.measureText(subtitle).width > 580) {
    const fontSize = Number(ctx.font.match(/(\d+)px/)[1]) - 1;
    ctx.font = 'bold ' + fontSize + 'px sans-serif';
  }
  ctx.fillText(subtitle, 320, 43, 580);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 54px sans-serif';
  while (ctx.measureText(title).width > 580) {
    const fontSize = Number(ctx.font.match(/(\d+)px/)[1]) - 2;
    ctx.font = 'bold ' + fontSize + 'px sans-serif';
  }
  ctx.fillText(title, 320, 135, 580);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const signGroup = new THREE.Group();
  signGroup.name = 'university-sign';
  signGroup.userData.signTitle = title;
  signGroup.userData.signSubtitle = subtitle;
  signGroup.position.set(...position);
  signGroup.rotation.y = rotationY;
  box(signGroup, [size[0] + 0.12, size[1] + 0.1, 0.09], [0, 0, -0.025], materials.door, 'sign-board');
  // 壁付け看板の輪郭を細い金属モールで整え、暗い廊下でも板の端を認識しやすくする。
  box(signGroup, [size[0] + 0.08, 0.035, 0.035], [0, size[1] / 2 + 0.035, 0.035], materials.trim, 'sign-top-trim');
  box(signGroup, [0.035, size[1] + 0.04, 0.035], [-size[0] / 2 - 0.02, 0, 0.035], materials.trim, 'sign-side-trim');
  box(signGroup, [size[0] + 0.08, 0.035, 0.035], [0, -size[1] / 2 - 0.035, 0.035], materials.trim, 'sign-bottom-trim');
  const sign = new THREE.Mesh(
    new THREE.PlaneGeometry(...size),
    new THREE.MeshBasicMaterial({ map: texture, toneMapped: false })
  );
  sign.position.z = 0.026;
  signGroup.add(sign);
  parent.add(signGroup);
  return signGroup;
}

function addRoomFrame(parent, slot, room) {
  const z = slot.side === 'north' ? -CORRIDOR_SIZE / 2 : CORRIDOR_SIZE / 2;
  const left = slot.x - DOOR_W / 2;
  const right = slot.x + DOOR_W / 2;
  for (const x of [left, right]) {
    box(parent, [0.1, DOOR_H, 0.22], [x, DOOR_H / 2, z], materials.trim, 'room-door-jamb');
  }
  box(parent, [DOOR_W + 0.12, 0.1, 0.22], [slot.x, DOOR_H + 0.06, z], materials.trim, 'room-door-header');
  makeCanvasSign(
    parent,
    room.name,
    slot.label + '  /  ' + (room.kindLabel || 'ROOM'),
    [slot.x, 3.08, slot.side === 'north' ? z + 0.24 : z - 0.24],
    slot.side === 'north' ? 0 : Math.PI
  );
}

function addDesk(parent, colliders, x, z, width = 1.5, depth = 0.72, screen = false) {
  solidBox(parent, colliders, [width, 0.12, depth], [x, 0.78, z], materials.desk, 'desk-top');
  for (const dx of [-width * 0.39, width * 0.39]) {
    for (const dz of [-depth * 0.34, depth * 0.34]) {
      box(parent, [0.07, 0.76, 0.07], [x + dx, 0.38, z + dz], materials.metal, 'desk-leg');
    }
  }
  if (screen) {
    box(parent, [0.52, 0.38, 0.07], [x, 1.04, z - 0.16], materials.metal, 'monitor');
    box(parent, [0.44, 0.29, 0.018], [x, 1.05, z - 0.115], materials.screen, 'monitor-screen');
    box(parent, [0.2, 0.035, 0.13], [x, 0.88, z + 0.12], materials.metal, 'keyboard');
  }
}

function addShelf(parent, colliders, x, z, width = 0.34, depth = 2.2, material = materials.wood) {
  solidBox(parent, colliders, [width, 2.2, depth], [x, 1.1, z], material, 'shelf');
  for (let y = 0.48; y < 2.05; y += 0.48) {
    box(parent, [width + 0.04, 0.045, depth + 0.04], [x, y, z], materials.trim, 'shelf-board');
  }
  for (let i = 0; i < 8; i++) {
    const colors = [materials.red, materials.blue, materials.green, materials.paper];
    box(parent, [0.12, 0.34, 0.19], [x + (x < 0 ? 0.08 : -0.08), 0.3 + (i % 3) * 0.48, z - 0.85 + i * 0.24], colors[i % colors.length], 'book');
  }
}

function addServerRack(parent, colliders, x, z) {
  solidBox(parent, colliders, [0.72, 2.25, 1.05], [x, 1.125, z], materials.metal, 'server-rack');
  for (let y = 0.42; y < 2.05; y += 0.38) {
    box(parent, [0.74, 0.035, 1.07], [x, y, z], materials.trim, 'server-shelf');
    for (let i = 0; i < 3; i++) {
      box(parent, [0.045, 0.045, 0.045], [x + (i - 1) * 0.19, y + 0.1, z + 0.54], i % 2 ? materials.green : materials.emergency, 'server-led');
    }
  }
}

function addRoomFurniture(parent, colliders, kind, chapterId) {
  switch (kind) {
    case 'reception':
      addDesk(parent, colliders, 0, -1.35, 2.5, 0.78, true);
      addDesk(parent, colliders, -1.45, 1.25, 1.05, 0.62);
      box(parent, [0.55, 0.85, 0.48], [1.65, 0.43, -1.4], materials.green, 'indoor-plant');
      break;
    case 'waiting':
      for (const x of [-1.25, 0, 1.25]) solidBox(parent, colliders, [0.95, 0.42, 0.42], [x, 0.42, 1.25], materials.wood, 'waiting-seat');
      box(parent, [2.6, 1.1, 0.08], [0, 1.45, -2.2], materials.paper, 'notice-board');
      break;
    case 'lecture':
      for (const z of [-1.25, 0, 1.25]) {
        addDesk(parent, colliders, -0.9, z, 1.25, 0.62);
        addDesk(parent, colliders, 0.9, z, 1.25, 0.62);
      }
      box(parent, [2.9, 1.25, 0.08], [0, 1.65, -2.2], materials.darkDoor, 'blackboard');
      box(parent, [0.85, 0.82, 0.58], [0, 0.41, -1.45], materials.desk, 'lectern');
      break;
    case 'office':
      addDesk(parent, colliders, -0.9, -1.0, 1.45, 0.72, true);
      addDesk(parent, colliders, 0.9, 0.85, 1.45, 0.72, true);
      addShelf(parent, colliders, 2.0, -0.9, 0.34, 1.6, materials.wood);
      break;
    case 'library':
      addShelf(parent, colliders, -1.95, 0, 0.34, 3.4, materials.wood);
      addShelf(parent, colliders, 1.95, 0, 0.34, 3.4, materials.wood);
      addDesk(parent, colliders, 0, 0.75, 1.75, 0.95);
      break;
    case 'archive':
      addShelf(parent, colliders, -1.95, -0.25, 0.36, 2.1, materials.wood);
      addShelf(parent, colliders, 1.95, -0.25, 0.36, 2.1, materials.wood);
      solidBox(parent, colliders, [1.2, 1.1, 0.8], [0, 0.55, 1.15], materials.metal, 'archive-cabinet');
      break;
    case 'laboratory':
      addDesk(parent, colliders, 0, 0, 2.45, 1.0);
      for (const x of [-1.75, 1.75]) {
        solidBox(parent, colliders, [0.5, 1.8, 0.65], [x, 0.9, -1.2], materials.metal, 'lab-cabinet');
        box(parent, [0.36, 0.62, 0.34], [x, 1.22, -1.2], materials.screen, 'lab-instrument');
      }
      break;
    case 'storage':
      for (const x of [-1.7, 0, 1.7]) {
        solidBox(parent, colliders, [0.9, 1.5, 0.82], [x, 0.75, -1.35], materials.wood, 'storage-cabinet');
        box(parent, [0.62, 0.5, 0.62], [x, 1.78, -1.35], materials.paper, 'storage-box');
      }
      solidBox(parent, colliders, [1.6, 0.75, 0.65], [0, 0.375, 1.2], materials.wood, 'storage-table');
      break;
    case 'server':
      addServerRack(parent, colliders, -1.75, -0.95);
      addServerRack(parent, colliders, 0, -0.95);
      addServerRack(parent, colliders, 1.75, -0.95);
      addDesk(parent, colliders, 0, 1.25, 1.65, 0.7, true);
      break;
    case 'equipment':
      for (const x of [-1.65, 1.65]) {
        solidBox(parent, colliders, [0.82, 1.8, 1.05], [x, 0.9, -0.85], materials.metal, 'equipment-cabinet');
        box(parent, [0.58, 0.42, 0.035], [x, 1.25, -0.29], materials.screen, 'equipment-display');
      }
      addDesk(parent, colliders, 0, 1.2, 1.8, 0.72);
      break;
    case 'clubroom':
      addDesk(parent, colliders, -1.0, -1.0, 1.45, 0.72, true);
      addDesk(parent, colliders, 0.95, -1.0, 1.45, 0.72, true);
      addDesk(parent, colliders, -1.0, 0.85, 1.45, 0.72, true);
      addShelf(parent, colliders, 1.95, 0.8, 0.34, 1.7, materials.wood);
      break;
    case 'corridor':
      for (const x of [-1.65, 1.65]) solidBox(parent, colliders, [0.3, 2.05, 1.45], [x, 1.025, -0.8], materials.metal, 'utility-cabinet');
      box(parent, [2.6, 0.08, 0.12], [0, 1.65, -2.2], materials.emergency, 'emergency-light');
      break;
    case 'control':
      addDesk(parent, colliders, 0, -1.15, 2.8, 0.85, true);
      for (const x of [-1.6, 1.6]) {
        box(parent, [0.7, 0.5, 0.06], [x, 1.45, -2.15], materials.metal, 'wall-monitor');
        box(parent, [0.62, 0.4, 0.02], [x, 1.46, -2.1], materials.screen, 'wall-screen');
      }
      break;
    case 'power':
      for (const x of [-1.45, 0, 1.45]) {
        solidBox(parent, colliders, [0.82, 1.95, 0.75], [x, 0.975, -1.25], materials.metal, 'power-unit');
        box(parent, [0.54, 0.44, 0.04], [x, 1.42, -0.85], materials.screen, 'power-display');
      }
      break;
    default:
      addDesk(parent, colliders, 0, 0, 1.65, 0.8, chapterId === 'clubroom');
  }
}

function addRoomDetails(parent, kind, chapterId, wallSide) {
  // roomContent is scaled to 1.3; keep wall-mounted details on the actual inner wall instead of beyond it.
  const backZ = (wallSide === 'north' ? -3.82 : 3.82) / 1.3;
  const faceDirection = wallSide === 'north' ? 1 : -1;
  const frame = materials.trim;

  const wallPanel = (x, y, width, height, color = materials.paper) => {
    box(parent, [width + 0.12, height + 0.12, 0.08], [x, y, backZ], frame, 'wall-panel-frame');
    box(parent, [width, height, 0.035], [x, y, backZ + faceDirection * 0.045], color, 'wall-panel');
  };

  const clock = (x = 2.65) => {
    const clockFace = new THREE.Mesh(new THREE.CylinderGeometry(0.32, 0.32, 0.07, 24), materials.paper);
    clockFace.position.set(x, 2.48, backZ + faceDirection * 0.06);
    clockFace.rotation.x = Math.PI / 2;
    clockFace.name = 'wall-clock';
    parent.add(clockFace);
    box(parent, [0.025, 0.2, 0.035], [x, 2.51, backZ + faceDirection * 0.115], materials.door, 'clock-hand');
    box(parent, [0.14, 0.025, 0.035], [x + 0.04, 2.41, backZ + faceDirection * 0.115], materials.door, 'clock-hand');
  };

  if (kind === 'lecture') {
    wallPanel(0, 2.05, 3.1, 1.05, materials.darkDoor);
    box(parent, [2.7, 0.035, 0.025], [0, 2.52, backZ + faceDirection * 0.08], materials.trim, 'blackboard-rail');
    clock(2.65);
    for (const x of [-1.15, 0, 1.15]) {
      box(parent, [0.055, 0.72, 0.04], [x, 2.05, backZ + faceDirection * 0.1], materials.paper, 'lecture-note');
    }
  } else if (kind === 'office' || kind === 'reception') {
    wallPanel(-2.3, 2.2, 1.25, 0.82, materials.blue);
    clock(2.55);
    box(parent, [0.9, 0.045, 0.06], [-2.45, 1.72, backZ + faceDirection * 0.1], materials.trim, 'wall-shelf');
  } else if (kind === 'library' || kind === 'archive') {
    wallPanel(0, 2.2, 1.7, 0.78, materials.wood);
    for (let i = 0; i < 5; i++) {
      box(parent, [0.16, 0.48, 0.06], [-0.62 + i * 0.31, 2.2, backZ + faceDirection * 0.1], [materials.red, materials.blue, materials.green, materials.paper, materials.metal][i], 'wall-book-display');
    }
    clock(2.55);
  } else if (kind === 'laboratory') {
    wallPanel(0, 2.15, 2.0, 0.78, materials.darkDoor);
    for (let i = 0; i < 4; i++) {
      box(parent, [0.36, 0.08, 0.045], [-0.6 + i * 0.4, 2.15, backZ + faceDirection * 0.1], i % 2 ? materials.paper : materials.emergency, 'lab-warning-mark');
    }
    box(parent, [2.2, 0.12, 0.08], [0, 1.55, backZ + faceDirection * 0.1], materials.green, 'lab-safety-strip');
  } else if (kind === 'server' || kind === 'equipment' || kind === 'power') {
    wallPanel(0, 2.25, 1.85, 0.9, materials.darkDoor);
    for (let i = 0; i < 5; i++) {
      box(parent, [0.22, 0.12, 0.045], [-0.65 + i * 0.32, 2.28, backZ + faceDirection * 0.1], i % 2 ? materials.green : materials.emergency, 'status-indicator');
    }
    box(parent, [1.45, 0.06, 0.06], [0, 1.65, backZ + faceDirection * 0.1], materials.trim, 'cable-tray');
  } else if (kind === 'clubroom') {
    wallPanel(-2.3, 2.2, 1.25, 0.85, materials.blue);
    wallPanel(0, 2.2, 1.25, 0.85, materials.green);
    wallPanel(2.3, 2.2, 1.25, 0.85, materials.darkDoor);
    for (const x of [-2.3, 0, 2.3]) {
      box(parent, [0.75, 0.035, 0.035], [x, 2.0, backZ + faceDirection * 0.1], materials.paper, 'clubroom-poster-line');
    }
  } else if (kind === 'control') {
    wallPanel(0, 2.25, 2.8, 1.0, materials.darkDoor);
    for (let i = 0; i < 6; i++) {
      box(parent, [0.32, 0.22, 0.045], [-1.05 + i * 0.42, 2.25, backZ + faceDirection * 0.1], i % 3 === 0 ? materials.emergency : materials.screen, 'control-indicator');
    }
  } else if (kind === 'waiting' || kind === 'corridor') {
    wallPanel(0, 2.15, 2.3, 0.9, materials.blue);
    clock(2.55);
  } else if (kind === 'storage') {
    wallPanel(0, 2.2, 1.65, 0.72, materials.wood);
    for (let i = 0; i < 3; i++) {
      box(parent, [0.36, 0.045, 0.045], [-0.45 + i * 0.45, 2.2, backZ + faceDirection * 0.1], materials.paper, 'storage-label');
    }
  }
  if (chapterId === 'dark-hall') {
    box(parent, [0.9, 0.16, 0.08], [0, 2.72, backZ + faceDirection * 0.1], materials.emergency, 'emergency-sign');
  }
}

function findOpenRoomPoint(colliders, entranceSide) {
  const preferredZ = entranceSide === 'north' ? 1.75 : -1.75;
  const candidates = [];
  for (const z of [preferredZ, preferredZ * 0.72, 0.55 * Math.sign(preferredZ), 0, -0.55 * Math.sign(preferredZ), -preferredZ * 0.72, -preferredZ]) {
    for (const x of [0, -1.45, 1.45, -0.85, 0.85]) candidates.push({ x, z });
  }

  const isClear = ({ x, z }) => Math.abs(x) <= ROOM_SIZE / 2 - 0.25 &&
    Math.abs(z) <= ROOM_SIZE / 2 - 0.25 &&
    colliders.every((box) =>
      x < box.minX - 0.28 || x > box.maxX + 0.28 ||
      z < box.minZ - 0.28 || z > box.maxZ + 0.28
    );
  const preferred = candidates.find(isClear);
  if (preferred) return preferred;

  // Furniture layouts can change. Search the whole walkable floor before giving
  // up; never silently put an item or interaction target at the blocked origin.
  const fallback = [];
  for (let z = -3.5; z <= 3.5001; z += 0.35) {
    for (let x = -3.5; x <= 3.5001; x += 0.35) fallback.push({ x, z });
  }
  fallback.sort((a, b) =>
    Math.hypot(a.x, a.z - preferredZ) - Math.hypot(b.x, b.z - preferredZ)
  );
  const clearPoint = fallback.find(isClear);
  if (!clearPoint) throw new Error('No unobstructed interaction point found in university room');
  return clearPoint;
}

function addRoomWindow(parent, slot) {
  const side = slot.x < 0 ? -1 : 1;
  const x = side * (ROOM_SIZE / 2 - 0.08);
  const z = 0;
  const frameWidth = 2.65;
  const frameHeight = 1.55;
  const glass = new THREE.MeshStandardMaterial({
    color: 0x7895a8,
    roughness: 0.24,
    metalness: 0.12,
    transparent: true,
    opacity: 0.48
  });
  const frame = materials.trim;
  box(parent, [0.12, frameHeight + 0.18, frameWidth + 0.18], [x, 2.15, z], materials.door, 'window-recess');
  box(parent, [0.045, frameHeight, frameWidth], [x - side * 0.075, 2.15, z], glass, 'room-window-glass');
  for (const dz of [-frameWidth / 2, frameWidth / 2]) {
    box(parent, [0.11, frameHeight + 0.12, 0.09], [x - side * 0.11, 2.15, z + dz], frame, 'window-frame');
  }
  for (const y of [2.15 - frameHeight / 2, 2.15 + frameHeight / 2]) {
    box(parent, [0.11, 0.09, frameWidth + 0.12], [x - side * 0.11, y, z], frame, 'window-frame');
  }
  box(parent, [0.13, 0.055, frameWidth + 0.22], [x - side * 0.13, 1.35, z], materials.trim, 'window-sill');
  box(parent, [0.045, frameHeight - 0.08, 0.055], [x - side * 0.13, 2.15, z], materials.trim, 'window-mullion');
}

function addRoomLighting(group, centerX, centerZ, dark = false, kind = 'office') {
  const colors = {
    waiting: 0xffe5bd,
    reception: 0xffe2b0,
    office: 0xffdfb2,
    lecture: 0xffe7c7,
    library: 0xffd8a0,
    archive: 0xffd09a,
    laboratory: 0xd7edff,
    server: 0x91baff,
    equipment: 0xb8d4ff,
    power: 0xffc66d,
    clubroom: 0xffe0b0,
    corridor: 0xffd6a0,
    control: 0x9dc8df,
    storage: 0xffd7a8
  };
  const intensities = {
    waiting: 1.65,
    reception: 1.9,
    office: 1.55,
    lecture: 1.8,
    library: 1.35,
    archive: 1.05,
    laboratory: 1.7,
    server: 1.25,
    equipment: 1.45,
    power: 1.1,
    clubroom: 2.05,
    corridor: 1.5,
    control: 1.3,
    storage: 0.95
  };
  const color = dark ? 0xff6666 : (colors[kind] || 0xffdfb2);
  const fixtureHousing = new THREE.MeshStandardMaterial({
    color: dark ? 0x493238 : 0xe5e7eb,
    roughness: 0.72,
    metalness: 0.08
  });
  const fixtureMaterial = new THREE.MeshBasicMaterial({ color });
  box(group, [1.32, 0.075, 0.34], [centerX, 3.62, centerZ], fixtureHousing, 'ceiling-light-housing');
  box(group, [1.16, 0.025, 0.22], [centerX, 3.565, centerZ], fixtureMaterial, 'ceiling-light');
  const light = new THREE.PointLight(color, dark ? 0.65 : (intensities[kind] || 1.5), 11.5, 2);
  light.position.set(centerX, 3.38, centerZ);
  light.userData.roomKind = kind;
  group.add(light);
  return light;
}

function makeEntity(group, name) {
  const entity = new THREE.Group();
  entity.name = 'entity-' + name;
  const bodyMat = new THREE.MeshStandardMaterial({ color: 0x090b10, roughness: 1 });
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 1.05, 4, 8), bodyMat);
  body.position.y = 0.88;
  entity.add(body);
  const eyeMat = new THREE.MeshBasicMaterial({ color: 0xb52323 });
  for (const x of [-0.1, 0.1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), eyeMat);
    eye.position.set(x, 1.42, 0.23);
    entity.add(eye);
  }
  entity.position.set(0, 0, -7.5);
  entity.visible = false;
  group.add(entity);
  return entity;
}

function addAreaShell(group, colliders) {
  const size = HALF_AREA * 2;
  box(group, [size, 0.14, size], [0, -0.07, 0], materials.floor, 'area-floor');
  box(group, [size, 0.14, size], [0, CEILING_H, 0], materials.ceiling, 'area-ceiling');

  addWallZWithWindows(group, colliders, -HALF_AREA, -HALF_AREA, HALF_AREA, ROOM_SLOTS.filter(slot => slot.x < 0).map(slot => slot.z));
  addWallZWithWindows(group, colliders, HALF_AREA, -HALF_AREA, HALF_AREA, ROOM_SLOTS.filter(slot => slot.x > 0).map(slot => slot.z));
  addWallWithOpenings(group, colliders, -HALF_AREA, -HALF_AREA, HALF_AREA, [[-DOOR_W / 2, DOOR_W / 2]]);
  addWallWithOpenings(group, colliders, HALF_AREA, -HALF_AREA, HALF_AREA, [[-DOOR_W / 2, DOOR_W / 2]]);

  // The cross corridor has one opening into each square room and a clear path between the two main doors.
  const corridorOpenings = [
    [-ROOM_CENTER - DOOR_W / 2, -ROOM_CENTER + DOOR_W / 2],
    [-CORRIDOR_SIZE / 2, CORRIDOR_SIZE / 2],
    [ROOM_CENTER - DOOR_W / 2, ROOM_CENTER + DOOR_W / 2]
  ];
  addWallWithOpenings(group, colliders, -CORRIDOR_SIZE / 2, -HALF_AREA, HALF_AREA, corridorOpenings);
  addWallWithOpenings(group, colliders, CORRIDOR_SIZE / 2, -HALF_AREA, HALF_AREA, corridorOpenings);

  for (const x of [-CORRIDOR_SIZE / 2, CORRIDOR_SIZE / 2]) {
    addWallZ(group, colliders, x, -HALF_AREA, -CORRIDOR_SIZE / 2, materials.innerWall, 'hall-wall');
    addWallZ(group, colliders, x, CORRIDOR_SIZE / 2, HALF_AREA, materials.innerWall, 'hall-wall');
  }
}

export function createUniversityWorld(chapters) {
  applySurfaceTextures();
  const sceneGroup = new THREE.Group();
  sceneGroup.name = 'university-world';
  const areas = {};
  const doors = [];
  const entities = [];
  const rooms = [];
  const points = [];

  chapters.forEach((chapter, index) => {
    const group = new THREE.Group();
    group.name = 'university-' + chapter.number;
    const areaId = 'university-' + chapter.number;
    const colliders = [];
    addAreaShell(group, colliders);

    const frontDoor = buildDoor(group, HALF_AREA - 0.08, 'front-door');
    const backDoor = buildDoor(group, -HALF_AREA + 0.08, 'back-door', -1);
    doors.push({ frontDoor, backDoor });

    const chapterRooms = [];
    const roomInteractionPoints = {};
    for (let slotIndex = 0; slotIndex < ROOM_SLOTS.length; slotIndex++) {
      const slot = ROOM_SLOTS[slotIndex];
      const definition = chapter.rooms?.[slotIndex] ?? {
        id: slot.id,
        name: slot.id,
        kind: 'office',
        kindLabel: 'ROOM'
      };
      const roomGroup = new THREE.Group();
      roomGroup.name = areaId + '-' + slot.id;
      roomGroup.position.set(slot.x, 0, slot.z);
      group.add(roomGroup);

      const floor = box(roomGroup, [ROOM_SIZE, 0.035, ROOM_SIZE], [0, 0.012, 0], materials.roomFloorByKind[definition.kind] || materials.roomFloor[slotIndex], 'room-floor');
      floor.userData.roomKind = definition.kind;
      floor.receiveShadow = true;
      box(roomGroup, [ROOM_SIZE, 0.08, ROOM_SIZE], [0, 3.72, 0], materials.ceiling, 'room-ceiling-panel');
      const roomContent = new THREE.Group();
      roomContent.scale.setScalar(1.3);
      roomGroup.add(roomContent);
      const roomColliders = [];
      addRoomFurniture(roomContent, roomColliders, definition.kind, chapter.id);
      addRoomDetails(roomContent, definition.kind, chapter.id, slot.side);
      addRoomWindow(roomGroup, slot);
      const localPoint = findOpenRoomPoint(roomColliders, slot.side);
      roomInteractionPoints[slot.id] = { x: localPoint.x * 1.3, z: localPoint.z * 1.3 };
      colliders.push(...roomColliders.map((collider) => ({
        ...collider,
        minX: collider.minX * 1.3 + slot.x,
        maxX: collider.maxX * 1.3 + slot.x,
        minZ: collider.minZ * 1.3 + slot.z,
        maxZ: collider.maxZ * 1.3 + slot.z
      })));
      addRoomFrame(group, slot, definition);
      chapterRooms.push({
        areaId,
        id: definition.id || slot.id,
        name: definition.name,
        kind: definition.kind,
        center: { x: slot.x, z: slot.z },
        bounds: {
          minX: slot.x - ROOM_SIZE / 2,
          maxX: slot.x + ROOM_SIZE / 2,
          minZ: slot.z - ROOM_SIZE / 2,
          maxZ: slot.z + ROOM_SIZE / 2
        },
        furnitureBounds: roomColliders.map(collider => ({
          minX: collider.minX * 1.3 + slot.x,
          maxX: collider.maxX * 1.3 + slot.x,
          minZ: collider.minZ * 1.3 + slot.z,
          maxZ: collider.maxZ * 1.3 + slot.z
        }))
      });
      addRoomLighting(group, slot.x, slot.z, chapter.id === 'dark-hall', definition.kind);
    }
    rooms.push(...chapterRooms);

    for (const z of [-8, -3, 3, 8]) {
      box(group, [0.8, 0.035, 0.16], [0, 3.62, z], chapter.id === 'dark-hall' ? materials.emergency : materials.light, 'hall-light');
    }

    // 中央通路の床に控えめな方向マーカーを置き、次の扉へ進む向きを示す。
    const routeMark = new THREE.MeshStandardMaterial({
      color: chapter.id === 'dark-hall' ? 0x8b5555 : 0x8796a5,
      roughness: 0.92,
      metalness: 0
    });
    for (const z of [6, 2, -2, -6]) {
      for (const side of [-1, 1]) {
        const marker = box(group, [0.07, 0.018, 0.58], [side * 0.14, 0.025, z], routeMark, 'floor-direction-marker');
        marker.rotation.y = side * -2.583;
      }
    }
    // 廊下の両端を細い連続ラインで示し、暗所でも通路幅と進行経路を把握しやすくする。
    const routeEdge = new THREE.MeshStandardMaterial({
      color: chapter.id === 'dark-hall' ? 0x75494b : 0x596d7c,
      roughness: 0.96,
      metalness: 0
    });
    for (const x of [-1.78, 1.78]) {
      box(group, [0.035, 0.012, 17.4], [x, 0.018, 0], routeEdge, 'corridor-edge-line');
    }
    const hallLight = new THREE.PointLight(chapter.id === 'dark-hall' ? 0xff5555 : 0xffdca8, chapter.id === 'dark-hall' ? 0.25 : 1.15, 10, 2);
    hallLight.position.set(0, 3.4, 0);
    group.add(hallLight);

    makeCanvasSign(group, chapter.name, 'DAISAN DENKEN UNIVERSITY  /  AREA ' + chapter.number, [0, 3.05, -HALF_AREA + 0.12], 0, [2.5, 0.72]);
    for (const z of [-HALF_AREA + 0.08, HALF_AREA - 0.08]) {
      for (const x of [-DOOR_W / 2, DOOR_W / 2]) {
        box(group, [0.09, DOOR_H, 0.18], [x, DOOR_H / 2, z], materials.trim, 'main-door-jamb');
      }
      box(group, [DOOR_W + 0.12, 0.1, 0.18], [0, DOOR_H, z], materials.trim, 'main-door-header');
    }

    const entity = chapter.encounter ? makeEntity(group, chapter.encounter.name) : null;
    if (entity) entities.push({ entity, chapterIndex: index });

    // 隠れ場所は実際に生成している家具の脇に配置する。
    // cover は家具のワールド座標AABB。プレイヤーは家具の裏側まで歩いて入る。
    const hidingSpots = chapter.id === 'library'
      ? [{
          id: 'library-shelf',
          name: '閉架書庫の本棚の陰',
          x: -9.2, z: -6.3,
          target: { x: -9.2, z: -6.3 },
          cover: { minX: -8.769, maxX: -8.301, minZ: -7.69, maxZ: -4.96 }
        }]
      : chapter.id === 'server'
        ? [{
            id: 'server-rack',
            name: 'サーバーラックの陰',
            x: 9.3, z: -7.15,
            target: { x: 9.3, z: -7.15 },
            cover: { minX: 7.807, maxX: 8.743, minZ: -7.918, maxZ: -6.552 }
          }]
        : chapter.id === 'basement'
          ? [{
              id: 'basement-power-unit',
              name: '電源ユニットの陰',
              x: 7.885, z: 5.5,
              target: { x: 7.885, z: 5.5 },
              cover: { minX: 7.352, maxX: 8.418, minZ: 3.888, maxZ: 4.862 }
            }]
          : [];

    const areaBounds = {
      minX: -HALF_AREA + 0.12,
      maxX: HALF_AREA - 0.12,
      minZ: -HALF_AREA + 0.12,
      maxZ: HALF_AREA - 0.12
    };
    areas[areaId] = {
      hidingSpots,
      bounds: areaBounds,
      camera: { margin: 0.5 },
      group,
      light: hallLight,
      colliders: () => colliders
    };
    const sideSlot = ROOM_SLOTS.find((slot) => slot.id === chapter.sideRoom?.quadrant) ?? ROOM_SLOTS[0];
    const sideLocal = roomInteractionPoints[sideSlot.id];
    const itemSlot = ROOM_SLOTS[0];
    const itemLocal = roomInteractionPoints[itemSlot.id];
    points.push({
      entry: { x: 0, z: HALF_AREA - 0.65, wz: HALF_AREA - 0.65 },
      exit: { x: 0, z: -HALF_AREA + 0.55, wz: -HALF_AREA + 0.55 },
      sideRoom: { x: sideSlot.x + sideLocal.x, z: sideSlot.z + sideLocal.z, wz: sideSlot.z + sideLocal.z },
      item: { x: itemSlot.x + itemLocal.x, z: itemSlot.z + itemLocal.z, wz: itemSlot.z + itemLocal.z },
      terminal: { x: ROOM_SLOTS[1].x + roomInteractionPoints[ROOM_SLOTS[1].id].x, z: ROOM_SLOTS[1].z + roomInteractionPoints[ROOM_SLOTS[1].id].z, wz: ROOM_SLOTS[1].z + roomInteractionPoints[ROOM_SLOTS[1].id].z },
      event: { x: 0, z: -1.8, wz: -1.8 },
      escapeZ: -HALF_AREA + 0.85,
      respawn: { x: 0, z: HALF_AREA - 1.05 }
    });

    group.visible = index === 0;
    sceneGroup.add(group);
  });

  return {
    group: sceneGroup,
    areas,
    doors,
    entities,
    rooms,
    points,
    layout: {
      roomSize: ROOM_SIZE,
      corridorSize: CORRIDOR_SIZE,
      areaSize: HALF_AREA * 2,
      roomsPerArea: ROOM_SLOTS.length
    }
  };
}
