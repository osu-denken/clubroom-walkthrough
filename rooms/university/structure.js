import * as THREE from 'three';

const ROOM_W = 4.8;
const ROOM_D = 9.2;
const HALF_W = ROOM_W / 2;
const HALF_D = ROOM_D / 2;
const DOOR_W = 1.35;
const DOOR_H = 2.18;

const mat = (color, roughness = 0.9) =>
  new THREE.MeshStandardMaterial({ color, roughness, metalness: 0.02 });
const materials = {
  floor: mat(0x343942),
  wall: mat(0x777d84),
  ceiling: mat(0x292e36),
  trim: mat(0xadb4bd),
  door: mat(0x454d59),
  darkDoor: mat(0x242a33),
  wood: mat(0x604b3c),
  desk: mat(0x51463d),
  metal: mat(0x59616b),
  paper: mat(0xd8d2bd),
  red: mat(0x8c3438),
  light: new THREE.MeshBasicMaterial({ color: 0xffe6b0 })
};

function box(parent, size, position, material, name) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.position.set(...position);
  mesh.name = name || '';
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  parent.add(mesh);
  return mesh;
}

function makeSign(parent, number, name) {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 192;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#202630';
  ctx.fillRect(0, 0, 512, 192);
  ctx.fillStyle = '#d7dde5';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText(`DAISAN DENKEN UNIVERSITY  /  ${number}`, 24, 54);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 58px sans-serif';
  ctx.fillText(name, 24, 132);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sign = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.82), new THREE.MeshBasicMaterial({ map: texture }));
  sign.position.set(0, 1.55, -HALF_D + 0.035);
  parent.add(sign);
}

function buildDoor(parent, z, label, hingeSide = 1) {
  const group = new THREE.Group();
  group.position.set(hingeSide * (DOOR_W / 2), 0, z);
  parent.add(group);
  const leaf = box(group, [DOOR_W, DOOR_H, 0.1], [-hingeSide * DOOR_W / 2, DOOR_H / 2, 0], materials.door, label);
  box(group, [0.035, DOOR_H + 0.08, 0.14], [-hingeSide * DOOR_W, DOOR_H / 2, 0], materials.trim);
  box(group, [0.035, DOOR_H + 0.08, 0.14], [0, DOOR_H / 2, 0], materials.trim);
  const handle = box(group, [0.045, 0.14, 0.08], [-hingeSide * 0.18, 1.02, 0.07], materials.trim);
  return { group, leaf, handle };
}

function addFurniture(group, id) {
  const addDesk = (x, z) => {
    box(group, [1.45, 0.12, 0.72], [x, 0.78, z], materials.desk);
    for (const dx of [-0.62, 0.62])
      for (const dz of [-0.27, 0.27]) box(group, [0.07, 0.76, 0.07], [x + dx, 0.38, z + dz], materials.metal);
  };
  if (['lecture', 'tutorial', 'control'].includes(id)) {
    addDesk(-1.1, -1.3);
    addDesk(0.75, -1.3);
    addDesk(-1.1, 0.7);
    addDesk(0.75, 0.7);
  } else if (id === 'library') {
    for (const x of [-1.65, 1.65]) {
      box(group, [0.28, 2.1, 2.5], [x, 1.05, -0.4], materials.wood);
      for (let y = 0.48; y < 2; y += 0.48) box(group, [0.32, 0.045, 2.5], [x, y, -0.4], materials.trim);
      for (let i = 0; i < 7; i++)
        box(group, [0.16, 0.34, 0.22], [x + (x < 0 ? 0.18 : -0.18), 0.3 + (i % 3) * 0.48, -1.3 + i * 0.29], mat([0x8b5544, 0x536a82, 0x9a845d][i % 3]));
    }
  } else if (['laboratory', 'server', 'basement'].includes(id)) {
    for (const x of [-1.55, 1.55]) {
      box(group, [0.72, 1.85, 0.9], [x, 0.93, -0.55], materials.metal);
      for (let y = 0.42; y < 1.7; y += 0.42) box(group, [0.76, 0.035, 0.94], [x, y, -0.55], materials.trim);
    }
  } else if (id === 'clubroom') {
    addDesk(-1.05, -0.5);
    box(group, [0.75, 1.55, 0.42], [1.55, 0.78, -1.2], materials.wood);
    for (let y = 0.3; y < 1.5; y += 0.28) box(group, [0.77, 0.035, 0.44], [1.55, y, -1.2], materials.trim);
  } else if (id === 'dark-hall') {
    for (const x of [-1.7, 1.7]) {
      box(group, [0.16, 2.1, 0.5], [x, 1.05, -0.4], materials.metal);
      box(group, [0.2, 0.08, 0.55], [x, 0.2, 1.1], materials.red);
    }
  }
}

function addEntity(group, name) {
  const entity = new THREE.Group();
  entity.name = `entity-${name}`;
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
  entity.position.set(0, 0, -2.6);
  entity.visible = false;
  group.add(entity);
  return entity;
}

export function createUniversityWorld(chapters) {
  const sceneGroup = new THREE.Group();
  sceneGroup.name = 'university-world';
  const areas = {};
  const doors = [];
  const entities = [];

  chapters.forEach((chapter, index) => {
    const group = new THREE.Group();
    group.name = `university-${chapter.number}`;
    const areaId = `university-${chapter.number}`;
    const floor = box(group, [ROOM_W, 0.12, ROOM_D], [0, -0.06, 0], materials.floor);
    floor.receiveShadow = true;
    box(group, [ROOM_W, 0.12, ROOM_D], [0, 2.92, 0], materials.ceiling);
    // Side walls leave no gaps; the main doors are visible in the end walls.
    box(group, [0.12, 2.85, ROOM_D], [-HALF_W, 1.36, 0], materials.wall);
    box(group, [0.12, 2.85, ROOM_D], [HALF_W, 1.36, 0], materials.wall);
    for (const z of [-HALF_D, HALF_D]) {
      box(group, [(ROOM_W - DOOR_W) / 2, 2.85, 0.12], [-(ROOM_W + DOOR_W) / 4, 1.36, z], materials.wall);
      box(group, [(ROOM_W - DOOR_W) / 2, 2.85, 0.12], [(ROOM_W + DOOR_W) / 4, 1.36, z], materials.wall);
      box(group, [DOOR_W, 0.67, 0.12], [0, 2.51, z], materials.wall);
    }
    const frontDoor = buildDoor(group, HALF_D - 0.07, 'front-door');
    const backDoor = buildDoor(group, -HALF_D + 0.07, 'back-door', -1);
    doors.push({ frontDoor, backDoor });
    makeSign(group, chapter.number, chapter.name);
    addFurniture(group, chapter.id);

    // Fluorescent fixtures and a restrained pool of warm light.
    const fixtureMaterial = chapter.id === 'dark-hall'
      ? new THREE.MeshBasicMaterial({ color: 0x9b3030 })
      : materials.light;
    for (const z of [-2.8, 0, 2.8]) {
      box(group, [0.78, 0.035, 0.18], [0, 2.82, z], fixtureMaterial);
    }
    const ceilingLight = new THREE.PointLight(0xffdca8, chapter.id === 'dark-hall' ? 0.16 : 3.2, chapter.id === 'dark-hall' ? 4.5 : 8, 2);
    ceilingLight.position.set(0, 2.55, 0);
    group.add(ceilingLight);
    const entity = chapter.encounter ? addEntity(group, chapter.encounter.name) : null;
    if (entity) entities.push({ entity, chapterIndex: index });

    // A side-room doorway is a visual landmark; the actual room is represented by its own interaction.
    if (chapter.sideRoom) {
      box(group, [0.08, 2.25, 0.12], [HALF_W - 0.05, 1.12, 0.8], materials.trim);
      box(group, [0.06, 2.1, 0.9], [HALF_W - 0.12, 1.05, 0.8], materials.darkDoor);
      box(group, [0.035, 0.12, 0.06], [HALF_W - 0.07, 1.0, 0.55], materials.trim);
    }

    group.visible = index === 0;
    sceneGroup.add(group);
    const hidingSpots = chapter.id === 'library'
      ? [{ id: 'library-shelf', name: '本棚の陰', x: -1.98, z: -0.4, target: { x: -1.78, z: -0.4 } }]
      : chapter.id === 'server'
        ? [{ id: 'server-rack', name: 'サーバーラックの陰', x: 1.98, z: -0.55, target: { x: 1.78, z: -0.55 } }]
        : chapter.id === 'basement'
          ? [{ id: 'basement-cabinet', name: '設備棚の陰', x: 1.98, z: -0.55, target: { x: 1.78, z: -0.55 } }]
          : [];
    areas[areaId] = {
      hidingSpots,
      bounds: { minX: -HALF_W + 0.12, maxX: HALF_W - 0.12, minZ: -HALF_D + 0.12, maxZ: HALF_D - 0.12 },
      camera: { margin: 0.45 },
      group,
      light: ceilingLight,
      colliders: () => [
        { minX: -HALF_W, maxX: -HALF_W + 0.12, minZ: -HALF_D, maxZ: HALF_D },
        { minX: HALF_W - 0.12, maxX: HALF_W, minZ: -HALF_D, maxZ: HALF_D },
        { minX: -HALF_W, maxX: -DOOR_W / 2, minZ: -HALF_D, maxZ: -HALF_D + 0.12 },
        { minX: DOOR_W / 2, maxX: HALF_W, minZ: -HALF_D, maxZ: -HALF_D + 0.12 },
        { minX: -HALF_W, maxX: -DOOR_W / 2, minZ: HALF_D - 0.12, maxZ: HALF_D },
        { minX: DOOR_W / 2, maxX: HALF_W, minZ: HALF_D - 0.12, maxZ: HALF_D }
      ]
    };
  });

  return { group: sceneGroup, areas, doors, entities };
}
