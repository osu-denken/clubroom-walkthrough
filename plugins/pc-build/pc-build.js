// PC の組み立て台。床に置いたケースへ、マットの上のパーツを1つずつ取り付ける。
// 座標は組み立て台のローカル座標（m）。+Z がケースの開いた側面、-X がケースの背面、+Y が上
import * as THREE from 'three';
import { freezeStatic, mergeStaticMeshes } from 'metaroom/static-batch.js';

const DEG = Math.PI / 180;
const ease = (k) => THREE.MathUtils.smootherstep(k, 0, 1);
const easeOut = (k) => 1 - (1 - k) ** 3;
const phase = (t, start, dur) => THREE.MathUtils.clamp((t - start) / dur, 0, 1);

// ==========================================
// 形を作る補助
// ==========================================
const matCache = new Map();
function mat(color, emissive = null) {
  const key = `${color}:${emissive}`;
  if (!matCache.has(key)) {
    const m = new THREE.MeshLambertMaterial({ color });
    if (emissive) m.emissive.set(emissive);
    else m.userData.bakeColor = true;
    matCache.set(key, m);
  }
  return matCache.get(key);
}
function box(w, h, d, material, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}
// Z 軸方向を向いた円柱
function cylZ(r, len, material, x = 0, y = 0, z = 0, seg = 16) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, len, seg), material);
  m.rotation.x = Math.PI / 2;
  m.position.set(x, y, z);
  return m;
}

const C = {
  case: 0x1f2937,
  caseInner: 0x111827,
  pcb: 0x1e293b,
  slot: 0x0f172a,
  metal: 0x9ca3af,
  silver: 0xcbd5e1,
  gold: 0xd4a017,
  heatsink: 0x475569,
  fan: 0x0b0f17,
  ram: 0x334155,
  psu: 0x18181b,
  mat: 0x2563eb
};

// 光るパーツ（電源を入れると虹色に光る）
function rgbMaterial() {
  return new THREE.MeshLambertMaterial({ color: 0x334155, emissive: 0x000000 });
}

// +Z を向いたファン。rotor を Z 軸まわりに回す
function makeFan(size, rgb = null, ringSide = 1) {
  const g = new THREE.Group();
  const frameMat = mat(C.fan);
  const t = size * 0.06;
  g.add(
    box(size, t, 0.025, frameMat, 0, size / 2 - t / 2, 0),
    box(size, t, 0.025, frameMat, 0, -size / 2 + t / 2, 0),
    box(t, size, 0.025, frameMat, size / 2 - t / 2, 0, 0),
    box(t, size, 0.025, frameMat, -size / 2 + t / 2, 0, 0)
  );
  if (rgb) {
    const ring = new THREE.Mesh(new THREE.TorusGeometry(size * 0.44, 0.004, 6, 32), rgb);
    ring.position.z = 0.012 * ringSide;
    g.add(ring);
  }
  const rotor = new THREE.Group();
  rotor.add(cylZ(size * 0.16, 0.022, mat(0x1f2937)));
  const bladeMat = mat(0x1e293b);
  for (let i = 0; i < 7; i++) {
    const arm = new THREE.Group();
    arm.rotation.z = (i / 7) * Math.PI * 2;
    const blade = box(size * 0.3, size * 0.13, 0.002, bladeMat, size * 0.3, 0, 0);
    blade.rotation.x = 0.45;
    arm.add(blade);
    rotor.add(arm);
  }
  g.add(rotor);
  return { group: g, rotor };
}

// ==========================================
// 組み立て台
// ==========================================
// sfx(name): 効果音を鳴らす（click / screw / thunk / beep / power）
// hasPart(id): 手元にあるパーツか / t(key): 表示する文字列 / hooks: 省略可。判定のフック pc-build:start（パーツの id、電源なら null）で手順を取りやめられる
export function createPcBuild({ sfx = () => {}, hasPart = () => true, t: tr = (key) => key, hooks } = {}) {
  const group = new THREE.Group();
  const fans = []; // { rotor, speed, max }
  const rgbMats = [];
  const glow = []; // 電源を入れると白く光る材質

  // --- 作業マット ---
  const matTopY = 0.004;
  group.add(box(0.95, matTopY, 0.6, mat(C.mat), 0, matTopY / 2, 0.47));

  // --- ケース（+Z 側の側面は外してある） ---
  const caseMat = mat(C.case);
  const inner = mat(C.caseInner);
  const pcCase = new THREE.Group();
  const caseTopY = 0.48;
  pcCase.add(
    box(0.03, 0.012, 0.22, caseMat, -0.205, 0.016, 0),
    box(0.29, 0.012, 0.22, caseMat, 0.075, 0.016, 0),
    box(0.12, 0.012, 0.05, caseMat, -0.13, 0.016, -0.085),
    box(0.12, 0.012, 0.05, caseMat, -0.13, 0.016, 0.085),
    box(0.44, 0.012, 0.22, caseMat, 0, caseTopY - 0.006, 0),
    box(0.44, 0.47, 0.006, inner, 0, 0.245, -0.107),
    box(0.012, 0.034, 0.22, caseMat, -0.214, 0.125, 0),
    box(0.012, 0.086, 0.04, caseMat, -0.214, 0.065, -0.09),
    box(0.012, 0.086, 0.04, caseMat, -0.214, 0.065, 0.09),
    box(0.012, 0.022, 0.22, caseMat, -0.214, 0.457, 0),
    box(0.012, 0.304, 0.034, caseMat, -0.214, 0.294, 0.093),
    box(0.012, 0.304, 0.017, caseMat, -0.214, 0.294, -0.1015),
    box(0.012, 0.47, 0.026, caseMat, 0.214, 0.245, -0.097),
    box(0.012, 0.47, 0.026, caseMat, 0.214, 0.245, 0.097)
  );
  // 底面の電源吸気口。前後の床板とグリルの間から空気を通す
  for (let i = 0; i < 9; i++) {
    pcCase.add(box(0.003, 0.004, 0.12, mat(0x374151), -0.182 + i * 0.013, 0.014, 0));
  }
  // 脚
  [-0.18, 0.18].forEach((x) =>
    [-0.08, 0.08].forEach((z) => pcCase.add(box(0.04, 0.01, 0.03, mat(0x0b0f17), x, 0.005, z)))
  );
  // 背面の開口を I/O、排気ファン、拡張スロットに分ける
  pcCase.add(
    box(0.012, 0.033, 0.169, caseMat, -0.214, 0.2785, -0.0085),
    box(0.012, 0.151, 0.019, caseMat, -0.214, 0.3705, -0.0425),
    box(0.012, 0.04, 0.109, caseMat, -0.214, 0.315, 0.0215),
    box(0.012, 0.12, 0.039, caseMat, -0.214, 0.202, 0.0565),
    box(0.012, 0.006, 0.13, caseMat, -0.214, 0.187, -0.028),
    box(0.012, 0.006, 0.13, caseMat, -0.214, 0.259, -0.028)
  );
  // 背面スロットの下3段はブランクプレート、上2段は GPU 用
  for (let i = 0; i < 3; i++) {
    const y = 0.149 + i * 0.014;
    pcCase.add(box(0.004, 0.013, 0.13, mat(0x374151), -0.213, y, -0.028));
    for (const z of [-0.064, -0.04, -0.016, 0.008]) {
      pcCase.add(box(0.001, 0.003, 0.016, mat(C.slot), -0.2155, y, z));
    }
  }
  const gpuSlotCovers = new THREE.Group();
  for (const y of [0.207, 0.239]) {
    gpuSlotCovers.add(box(0.004, 0.031, 0.13, mat(0x374151), -0.213, y, -0.028));
  }
  pcCase.add(gpuSlotCovers);
  // ファンのフレームを受ける前面レールと、背面排気口のガード
  for (const z of [-0.061, 0.061]) {
    pcCase.add(box(0.012, 0.446, 0.013, caseMat, 0.214, 0.245, z));
    for (const y of [0.066, 0.174, 0.196, 0.304, 0.326, 0.434]) {
      const screw = cylZ(0.003, 0.002, mat(C.silver), 0.221, y, z, 8);
      screw.rotation.set(0, Math.PI / 2, 0);
      pcCase.add(screw);
    }
  }
  for (let i = 0; i < 6; i++) {
    pcCase.add(box(0.004, 0.003, 0.108, mat(0x374151), -0.214, 0.341 + i * 0.019, 0.021));
  }
  for (const z of [-0.03, 0.074]) {
    pcCase.add(box(0.013, 0.111, 0.006, caseMat, -0.2115, 0.39, z));
  }
  // 前面ファン3基と背面ファン
  [0.12, 0.25, 0.38].forEach((y) => {
    const rgb = rgbMaterial();
    rgbMats.push(rgb);
    const f = makeFan(0.12, rgb);
    f.group.rotation.y = -Math.PI / 2;
    f.group.position.set(0.1955, y, 0);
    pcCase.add(f.group);
    fans.push({ rotor: f.rotor, speed: 0, max: 26 });
  });
  const rearFan = makeFan(0.11);
  rearFan.group.rotation.y = Math.PI / 2;
  rearFan.group.position.set(-0.198, 0.39, 0.022);
  pcCase.add(rearFan.group);
  fans.push({ rotor: rearFan.rotor, speed: 0, max: 24 });
  // 天面の電源ボタン（押すと沈む）
  const powerLed = new THREE.MeshLambertMaterial({ color: 0x334155, emissive: 0x000000 });
  const powerButton = new THREE.Group();
  powerButton.position.set(0.17, caseTopY, 0.03);
  const btn = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.006, 20), mat(0x0b0f17));
  const ring = new THREE.Mesh(new THREE.TorusGeometry(0.012, 0.0015, 6, 20), powerLed);
  ring.rotation.x = Math.PI / 2;
  ring.position.y = 0.002;
  powerButton.add(btn, ring);
  pcCase.add(powerButton);
  group.add(pcCase);

  // --- パーツ ---
  // part.home: マット上の位置と向き。part.fit: 取り付けた位置と向き
  const parts = {};
  function addPart(id, object, home, fit) {
    object.position.copy(home.pos);
    object.quaternion.copy(home.quat);
    group.add(object);
    parts[id] = { id, object, home, fit };
    return parts[id];
  }
  const pose = (x, y, z, rx = 0, ry = 0, rz = 0) => ({
    pos: new THREE.Vector3(x, y, z),
    quat: new THREE.Quaternion().setFromEuler(new THREE.Euler(rx, ry, rz))
  });

  // マザーボード（ボードの中心を原点とし、部品は +Z 側）
  const BOARD = new THREE.Vector3(-0.083, 0.302, -0.095);
  const board = new THREE.Group();
  board.add(box(0.244, 0.305, 0.003, mat(C.pcb)));
  board.add(
    box(0.12, 0.022, 0.02, mat(C.heatsink), -0.026, 0.135, 0.011),
    box(0.022, 0.1, 0.018, mat(C.heatsink), -0.078, 0.066, 0.0105),
    box(0.012, 0.055, 0.013, mat(C.slot), 0.111, 0.064, 0.008),
    box(0.048, 0.048, 0.012, mat(C.heatsink), 0.077, -0.103, 0.0075)
  );
  // 背面 I/O と基板右端の SATA 端子
  for (const z of [0.003, 0.037]) {
    board.add(box(0.002, 0.15, 0.004, mat(C.metal), -0.134, 0.068, z));
  }
  for (const [i, y] of [0.107, 0.069, 0.036, 0.01].entries()) {
    board.add(box(0.034, 0.02, 0.032, mat(C.silver), -0.115, y, 0.018));
    board.add(box(0.002, 0.01, 0.019, mat(i < 2 ? 0x2563eb : C.slot), -0.133, y, 0.018));
  }
  for (const y of [-0.02, -0.037]) board.add(box(0.016, 0.011, 0.013, mat(C.slot), 0.111, y, 0.008));
  const SOCKET = new THREE.Vector3(-0.024, 0.058, 0);
  board.add(box(0.05, 0.05, 0.004, mat(C.metal), SOCKET.x, SOCKET.y, 0.003));
  // CPU ソケットのレバー（付け根を軸に起こす）
  const lever = new THREE.Group();
  lever.position.set(SOCKET.x + 0.031, SOCKET.y - 0.028, 0.006);
  const leverBar = new THREE.Mesh(new THREE.CylinderGeometry(0.0012, 0.0012, 0.056, 8), mat(C.silver));
  leverBar.position.y = 0.028;
  lever.add(leverBar);
  board.add(lever);
  // メモリスロット4本（2本目と4本目に挿す）と、両端のツメ
  const RAM_X = [0.037, 0.052, 0.067, 0.082];
  const latches = RAM_X.map((x) => {
    board.add(box(0.006, 0.14, 0.008, mat(C.slot), x, 0.05, 0.004));
    const make = (y, sign) => {
      const p = new THREE.Group();
      p.position.set(x, y, 0.004);
      p.add(box(0.006, 0.006, 0.014, mat(0x64748b), 0, 0, 0.007));
      p.userData.sign = sign;
      board.add(p);
      return p;
    };
    return [make(0.122, -1), make(-0.022, 1)];
  });
  // M.2 スロットと PCIe x16 スロット
  board.add(box(0.006, 0.024, 0.006, mat(C.slot), -0.045, -0.015, 0.003));
  board.add(box(0.09, 0.007, 0.011, mat(C.slot), -0.042, -0.065, 0.0055));
  board.add(box(0.075, 0.007, 0.008, mat(C.slot), -0.052, -0.109, 0.0055));
  // ねじ（取り付け後に締める）
  const boardScrews = [
    [-0.112, 0.142],
    [0.112, 0.142],
    [-0.112, 0],
    [0.112, 0],
    [-0.112, -0.142],
    [0.112, -0.142]
  ].map(([x, y]) => {
    pcCase.add(cylZ(0.0035, 0.0075, mat(C.gold), BOARD.x + x, BOARD.y + y, -0.10025, 10));
    const s = cylZ(0.0035, 0.004, mat(C.silver), x, y, 0.004, 10);
    s.visible = false;
    board.add(s);
    return s;
  });
  addPart('board', board, pose(-0.24, 0.006, 0.47, -90 * DEG), { pos: BOARD.clone(), quat: new THREE.Quaternion() });
  const onBoard = (x, y, z) => BOARD.clone().add(new THREE.Vector3(x, y, z));

  // CPU
  const cpu = new THREE.Group();
  cpu.add(box(0.0375, 0.0375, 0.0015, mat(0x14532d)), box(0.03, 0.03, 0.003, mat(C.silver), 0, 0, 0.002));
  addPart('cpu', cpu, pose(0.0, 0.004, 0.3, -90 * DEG), {
    pos: onBoard(SOCKET.x, SOCKET.y, 0.006),
    quat: new THREE.Quaternion()
  });

  // メモリ2枚（上端に光る帯）
  const makeRam = () => {
    const g = new THREE.Group();
    g.add(box(0.007, 0.133, 0.031, mat(C.ram)), box(0.0012, 0.12, 0.003, mat(C.gold), 0, 0, -0.0145));
    const strip = rgbMaterial();
    rgbMats.push(strip);
    g.add(box(0.008, 0.125, 0.004, strip, 0, 0, 0.017));
    return g;
  };
  addPart('ram1', makeRam(), pose(0.11, 0.0035, 0.275, 0, 0, 90 * DEG), {
    pos: onBoard(RAM_X[1], 0.05, 0.0235),
    quat: new THREE.Quaternion()
  });
  addPart('ram2', makeRam(), pose(0.11, 0.0035, 0.365, 0, 0, 90 * DEG), {
    pos: onBoard(RAM_X[3], 0.05, 0.0235),
    quat: new THREE.Quaternion()
  });

  // M.2 SSD（原点はコネクタ側の端。差し込んでから倒してねじで留める）
  const ssd = new THREE.Group();
  ssd.add(box(0.08, 0.022, 0.0015, mat(0x0b0f17), 0.04, 0, 0), box(0.03, 0.016, 0.001, mat(0xe2e8f0), 0.05, 0, 0.0012));
  addPart('ssd', ssd, pose(0.22, 0.00475, 0.29, -90 * DEG), {
    pos: onBoard(-0.042, -0.015, 0.005),
    quat: new THREE.Quaternion()
  });
  const ssdScrew = cylZ(0.003, 0.004, mat(C.silver), 0.038, -0.015, 0.008, 10);
  ssdScrew.visible = false;
  board.add(ssdScrew);

  // ケース前面下部の 3.5 インチベイ。側面開口からトレイごと差し込む
  const bayX = 0.113;
  const driveZ = 0.008;
  const trayRailY = 0.045;
  const bay = new THREE.Group();
  bay.position.set(bayX, 0, driveZ);
  for (const x of [-0.058, 0.058]) {
    bay.add(box(0.004, 0.086, 0.17, mat(0x64748b), x, 0.065, 0));
    bay.add(box(0.012, 0.006, 0.164, mat(C.heatsink), x * 0.88, trayRailY - 0.003, 0));
    bay.add(box(0.008, 0.01, 0.009, mat(C.silver), x, 0.052, 0.087));
    for (const z of [-0.061, 0.061]) {
      const screw = cylZ(0.003, 0.002, mat(C.silver), x + Math.sign(x) * 0.0025, 0.086, z, 8);
      screw.rotation.set(0, Math.PI / 2, 0);
      bay.add(screw);
    }
  }
  bay.add(box(0.112, 0.004, 0.17, mat(C.heatsink), 0, 0.108, 0));
  bay.add(box(0.112, 0.026, 0.004, mat(C.metal), 0, 0.077, -0.083));
  pcCase.add(bay);

  // HDD、SATA コネクタ、緩衝マウント付きのトレイ
  const hdd = new THREE.Group();
  hdd.add(
    box(0.102, 0.026, 0.147, mat(0x334155)),
    box(0.098, 0.002, 0.14, mat(C.silver), 0, 0.014, 0),
    box(0.067, 0.001, 0.085, mat(0xf8fafc), 0, 0.0155, -0.01),
    box(0.019, 0.006, 0.003, mat(C.gold), -0.026, -0.007, -0.0745),
    box(0.029, 0.006, 0.003, mat(C.gold), 0.002, -0.007, -0.0745),
    box(0.106, 0.003, 0.159, mat(C.heatsink), 0, -0.0175, 0)
  );
  for (const x of [-0.053, 0.053]) {
    hdd.add(box(0.004, 0.013, 0.154, mat(C.heatsink), x, -0.01, 0));
    for (const z of [-0.05, 0.05]) {
      const pin = cylZ(0.004, 0.002, mat(C.slot), x + Math.sign(x) * 0.002, -0.006, z, 10);
      pin.rotation.set(0, Math.PI / 2, 0);
      hdd.add(pin);
    }
  }
  const hddLatch = new THREE.Group();
  hddLatch.position.set(0, -0.015, 0.079);
  for (const x of [-0.024, 0.024]) {
    hddLatch.add(box(0.009, 0.025, 0.008, mat(C.slot), x, 0.0125, 0.004));
  }
  hddLatch.add(box(0.048, 0.008, 0.008, mat(C.slot), 0, 0.025, 0.004));
  hddLatch.rotation.x = Math.PI / 2;
  hdd.add(hddLatch);
  // 広げたラッチはトレイの底より下に出る。最下部をマットの表面から離す。
  const hddBottom = new THREE.Box3().setFromObject(hdd).min.y;
  const hddMatY = matTopY - hddBottom + 0.0005;
  addPart('hdd', hdd, pose(-0.31, hddMatY, 0.7, 0, 90 * DEG), {
    pos: new THREE.Vector3(bayX, trayRailY + 0.019, driveZ),
    quat: new THREE.Quaternion()
  });

  // CPU クーラー（原点は CPU に触れる底面。フィンは +Z 方向へ積み重なる）
  const cooler = new THREE.Group();
  cooler.add(box(0.04, 0.04, 0.008, mat(0xb45309), 0, 0, 0.004));
  [-0.012, -0.004, 0.004, 0.012].forEach((y) => cooler.add(cylZ(0.003, 0.15, mat(0xc2410c), 0, y, 0.08, 8)));
  for (let i = 0; i < 30; i++) cooler.add(box(0.05, 0.12, 0.0012, mat(0xd1d5db), 0, 0, 0.035 + i * 0.004));
  cooler.add(box(0.052, 0.122, 0.004, mat(0x111827), 0, 0, 0.157));
  // フィンの両側にファンを付け、ケース前面 (+X) から背面 (-X) へ流す
  for (const x of [-0.0375, 0.0375]) {
    const rgb = rgbMaterial();
    rgbMats.push(rgb);
    // 光る面は外側へ。排気側のファンも風向きは吸気側とそろえる
    const fan = makeFan(0.12, rgb, Math.sign(x));
    fan.group.rotation.y = Math.PI / 2;
    fan.group.position.set(x, 0, 0.095);
    cooler.add(fan.group);
    fans.push({ rotor: fan.rotor, speed: 0, max: 30 });
  }
  // クーラーを留める4本のねじと、締めるときだけ出すドライバー（先端を原点、柄を +Z 側に置く）
  const COOLER_SCREWS = [
    [-0.034, 0.034],
    [0.034, 0.034],
    [0.034, -0.034],
    [-0.034, -0.034]
  ];
  const coolerScrews = COOLER_SCREWS.map(([x, y]) => {
    const s = cylZ(0.0035, 0.004, mat(C.silver), x, y, 0.004, 10);
    s.visible = false;
    cooler.add(s);
    return s;
  });
  const driver = new THREE.Group();
  driver.add(cylZ(0.0018, 0.09, mat(C.silver), 0, 0, 0.045, 8));
  driver.add(cylZ(0.009, 0.075, mat(0xdc2626), 0, 0, 0.125, 12));
  driver.add(cylZ(0.0095, 0.012, mat(0x111827), 0, 0, 0.095, 12));
  driver.visible = false;
  cooler.add(driver);
  addPart('cooler', cooler, pose(0.3, 0.0, 0.62, -90 * DEG), {
    pos: onBoard(SOCKET.x, SOCKET.y, 0.007),
    quat: new THREE.Quaternion()
  });

  // グラフィックボード（ファンは下向き、背面 I/O 側の端に金属のブラケット）
  const gpu = new THREE.Group();
  gpu.add(box(0.28, 0.04, 0.11, mat(0x27272a)), box(0.28, 0.003, 0.11, mat(0x52525b), 0, 0.0215, 0));
  gpu.add(
    box(0.002, 0.066, 0.13, mat(C.silver), -0.141, 0.006, 0.0015),
    box(0.012, 0.004, 0.028, mat(C.silver), -0.147, 0.02, 0.067),
    box(0.07, 0.002, 0.012, mat(C.gold), -0.055, 0.02, -0.06)
  );
  for (const z of [-0.037, -0.009, 0.019, 0.045]) {
    gpu.add(box(0.002, 0.005, 0.014, mat(C.slot), -0.143, -0.007, z));
    gpu.add(box(0.002, 0.004, 0.02, mat(C.heatsink), -0.143, 0.017, z));
  }
  const gpuLogo = new THREE.MeshLambertMaterial({ color: 0x3f3f46, emissive: 0x000000 });
  glow.push(gpuLogo);
  gpu.add(box(0.12, 0.008, 0.002, gpuLogo, -0.03, 0, 0.056));
  [-0.065, 0.065].forEach((x) => {
    const f = makeFan(0.09);
    f.group.rotation.x = Math.PI / 2;
    f.group.position.set(x, -0.021, 0);
    gpu.add(f.group);
    fans.push({ rotor: f.rotor, speed: 0, max: 22 });
  });
  addPart('gpu', gpu, pose(0.06, 0.034, 0.64), { pos: onBoard(0.013, -0.085, 0.0655), quat: new THREE.Quaternion() });
  const gpuScrew = new THREE.Mesh(new THREE.CylinderGeometry(0.003, 0.003, 0.004, 10), mat(C.silver));
  gpuScrew.position.set(-0.217, 0.241, 0.038);
  gpuScrew.visible = false;
  pcCase.add(gpuScrew);

  // 電源ユニット。底面のファンが吸気し、AC 端子横の背面グリルから排気する
  const psu = new THREE.Group();
  const psuShell = mat(C.psu);
  psu.add(
    box(0.15, 0.004, 0.14, psuShell, 0, 0.041, 0),
    box(0.15, 0.078, 0.004, psuShell, 0, 0, -0.068),
    box(0.15, 0.078, 0.004, psuShell, 0, 0, 0.068),
    box(0.004, 0.078, 0.132, psuShell, 0.073, 0, 0),
    box(0.004, 0.078, 0.044, psuShell, -0.073, 0, 0.044),
    box(0.003, 0.028, 0.032, mat(C.slot), -0.0765, 0.005, 0.043),
    box(0.001, 0.016, 0.022, mat(0x030712), -0.0785, 0.005, 0.043),
    box(0.08, 0.04, 0.001, mat(0xe2e8f0), 0, 0, 0.0705)
  );
  for (let i = 0; i < 8; i++) {
    psu.add(box(0.004, 0.003, 0.088, mat(C.heatsink), -0.073, -0.035 + i * 0.01, -0.022));
  }
  const psuFan = makeFan(0.108);
  psuFan.group.rotation.x = Math.PI / 2;
  psuFan.group.position.y = -0.029;
  psu.add(psuFan.group);
  fans.push({ rotor: psuFan.rotor, speed: 0, max: 17 });
  addPart('psu', psu, pose(0.38, 0.043, 0.38, 0, 20 * DEG, 0), {
    pos: new THREE.Vector3(-0.13, 0.065, 0.0),
    quat: new THREE.Quaternion()
  });

  // 動かない部品を、動く部品ごとにまとめて描画の回数を減らす
  for (const object of [
    group,
    ...Object.values(parts).map((p) => p.object),
    ...fans.map((f) => f.rotor),
    ...latches.flat(),
    ...boardScrews,
    ...coolerScrews,
    ssdScrew,
    gpuScrew,
    gpuSlotCovers,
    powerButton,
    lever,
    hddLatch,
    driver
  ])
    object.userData.moving = true;
  freezeStatic([group]);
  mergeStaticMeshes([group], new Set());

  // ==========================================
  // 手順
  // insert: 差し込む向き（取り付け位置からこの分だけ離れた所から差し込む）
  // before / after: パーツを運ぶ前後の動き（k は 0〜1）
  // ==========================================
  const latchesOf = (slot) => latches[slot];
  const setLatches = (slot, open) =>
    latchesOf(slot).forEach((p) => {
      p.rotation.x = p.userData.sign * 0.6 * open;
    });
  // ねじを回しながら沈める（userData.z は締め終わった高さ）
  const spinScrew = (screw, k) => {
    screw.userData.z ??= screw.position.z;
    screw.visible = k > 0;
    screw.rotation.y = k * 14;
    screw.position.z = screw.userData.z + (1 - k) * 0.006;
  };
  const spinZ = (screw, k) => {
    screw.visible = k > 0;
    screw.rotation.y = k * 14;
    screw.position.z = 0.004 + (1 - k) * 0.006;
  };
  const steps = [
    {
      id: 'board',
      label: tr('pc-build.part.board'),
      twoHands: true,
      insert: new THREE.Vector3(0.016, 0, 0.16),
      after: {
        dur: 1.3,
        sounds: [0.1, 0.3, 0.5, 0.7, 0.9, 1.1].map((at) => [at, 'screw']),
        run: (t) => boardScrews.forEach((s, i) => spinScrew(s, phase(t, 0.1 + i * 0.2, 0.18)))
      }
    },
    {
      id: 'cpu',
      label: tr('pc-build.part.cpu'),
      requires: 'board',
      insert: new THREE.Vector3(0, 0, 0.05),
      before: { dur: 0.5, run: (t) => (lever.rotation.x = 1.4 * ease(phase(t, 0, 0.5))) },
      after: {
        dur: 0.7,
        sounds: [[0.5, 'click']],
        run: (t) => (lever.rotation.x = 1.4 * (1 - ease(phase(t, 0.1, 0.5))))
      }
    },
    ...[
      ['ram1', 1],
      ['ram2', 3]
    ].map(([id, slot]) => ({
      id,
      label: tr('pc-build.part.memory'),
      requires: 'board',
      insert: new THREE.Vector3(0, 0, 0.07),
      press: 0.003,
      before: { dur: 0.4, run: (t) => setLatches(slot, ease(phase(t, 0, 0.4))) },
      after: {
        dur: 0.45,
        sounds: [[0.05, 'click']],
        run: (t) => setLatches(slot, 1 - easeOut(phase(t, 0, 0.12)))
      }
    })),
    {
      id: 'ssd',
      label: tr('pc-build.part.ssd'),
      storage: true,
      requires: 'board',
      // 斜めに差し込んでから倒し、ねじで留める
      insert: new THREE.Vector3(-0.03, 0, 0.012),
      tilt: new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), -20 * DEG),
      after: {
        dur: 1.1,
        sounds: [
          [0.4, 'click'],
          [0.6, 'screw']
        ],
        run: (t, p) => {
          const k = ease(phase(t, 0, 0.4));
          p.object.quaternion.copy(p.tilt).slerp(p.fit.quat, k);
          spinScrew(ssdScrew, phase(t, 0.55, 0.45));
        }
      }
    },
    {
      id: 'hdd',
      label: tr('pc-build.part.hdd'),
      storage: true,
      insert: new THREE.Vector3(0, 0, 0.19),
      after: {
        dur: 0.5,
        sounds: [[0.42, 'click']],
        run: (t) => {
          hddLatch.rotation.x = (Math.PI / 2) * (1 - ease(phase(t, 0, 0.42)));
        }
      }
    },
    {
      id: 'cooler',
      label: tr('pc-build.part.cooler'),
      requires: 'cpu',
      twoHands: true,
      insert: new THREE.Vector3(0, 0, 0.09),
      press: 0.002,
      // ドライバーを取り出し、対角の順に4本のねじを締める
      tool: { object: driver, from: 0, to: 2.6 },
      after: {
        dur: 2.7,
        sounds: [0.35, 0.95, 1.55, 2.15].map((at) => [at, 'screw']),
        run: (t) => {
          const i = Math.min(3, Math.floor(t / 0.6));
          const u = t - i * 0.6;
          const [x, y] = COOLER_SCREWS[i];
          // 前のねじの位置から移り、押し当てて回す
          const [px, py] = COOLER_SCREWS[Math.max(0, i - 1)];
          const m = i === 0 ? 1 : ease(phase(u, 0, 0.15));
          driver.visible = t < 2.6;
          driver.position.set(px + (x - px) * m, py + (y - py) * m, 0.03 * (1 - ease(phase(u, 0.05, 0.12))) + 0.006);
          const k = phase(u, 0.15, 0.4);
          driver.rotation.z = k * 18;
          coolerScrews.forEach((s, j) => {
            if (j < i) spinZ(s, 1);
          });
          spinZ(coolerScrews[i], k);
          if (t >= 2.6) spinZ(coolerScrews[3], 1);
        }
      }
    },
    {
      id: 'gpu',
      label: tr('pc-build.part.gpu'),
      requires: 'board',
      twoHands: true,
      insert: new THREE.Vector3(0, 0, 0.08),
      press: 0.003,
      after: {
        dur: 0.9,
        sounds: [
          [0.02, 'click'],
          [0.35, 'screw']
        ],
        run: (t) => {
          const k = phase(t, 0.35, 0.45);
          gpuScrew.visible = k > 0;
          gpuScrew.rotation.y = k * 14;
          gpuScrew.position.y = 0.241 + (1 - k) * 0.008;
        }
      }
    },
    {
      id: 'psu',
      label: tr('pc-build.part.psu'),
      twoHands: true,
      insert: new THREE.Vector3(0, 0, 0.22),
      after: {
        dur: 0.8,
        sounds: [
          [0.15, 'screw'],
          [0.45, 'screw']
        ]
      }
    }
  ];
  steps.forEach((s) => {
    s.part = parts[s.id];
    if (s.tilt) s.part.tilt = s.part.fit.quat.clone().multiply(s.tilt);
  });

  // 1つの手順の時間割（秒）。reach はアバターが手を伸ばす時間で、その間パーツは動かない
  const T = { reach: 0.55, lift: 0.45, carry: 1.1, insert: 0.5, settle: 0.15 };
  const holdEnd = () => T.reach + T.lift + T.carry + T.insert + T.settle;
  const durationOf = (s) => (s.before ? s.before.dur : 0) + holdEnd(s) + (s.after ? s.after.dur : 0);

  const installed = new Set();
  const memorySteps = steps.filter((s) => s.id === 'ram1' || s.id === 'ram2');
  const canPower = () =>
    steps.every((s) => memorySteps.includes(s) || (hasPart(s.id) && (s.storage || installed.has(s.id)))) &&
    memorySteps.some((s) => installed.has(s.id)) &&
    steps.some((s) => s.storage && installed.has(s.id));
  const remaining = () => steps.filter((s) => !installed.has(s.id) && hasPart(s.id));
  let current = null; // { step, t, path, played }
  let replaying = false; // ほかの参加者が始めた手順を再生しているか
  let powered = false;
  let power = 0; // 0〜1（ファンの回転と光の強さ）
  let powerAnim = -1; // 電源ボタンを押す動きの経過時間

  function startCarry(step) {
    const p = step.part;
    const target = p.fit.pos;
    const approach = target.clone().add(step.insert);
    const lift = p.home.pos.clone().add(new THREE.Vector3(0, 0.22, 0));
    const mid = approach
      .clone()
      .lerp(lift, 0.5)
      .add(new THREE.Vector3(0, 0.08, 0.06));
    return {
      curve: new THREE.CatmullRomCurve3([p.home.pos.clone(), lift, mid, approach]),
      approach,
      startQuat: p.home.quat.clone(),
      approachQuat: p.tilt ? p.tilt.clone() : p.fit.quat.clone()
    };
  }
  // パーツを動かす（t は手順の開始からの秒）
  function animate(step, t, path) {
    const p = step.part;
    const pre = step.before ? step.before.dur : 0;
    if (step.before) step.before.run(Math.min(t, pre));
    const c = t - pre;
    const carryStart = T.reach;
    const carryEnd = T.reach + T.lift + T.carry;
    if (c < carryStart) return;
    if (c < carryEnd) {
      // 持ち上げてから、差し込む位置の手前まで運ぶ
      const k = ease((c - carryStart) / (T.lift + T.carry));
      path.curve.getPoint(k, p.object.position);
      const r = ease(phase(c, carryStart + T.lift * 0.6, T.carry));
      p.object.quaternion.copy(path.startQuat).slerp(path.approachQuat, r);
      return;
    }
    const insertEnd = carryEnd + T.insert;
    if (c < insertEnd + T.settle) {
      // まっすぐ差し込み、最後に少し押し込んで戻す
      const k = easeOut(phase(c, carryEnd, T.insert));
      p.object.position.lerpVectors(path.approach, p.fit.pos, k);
      p.object.quaternion.copy(path.approachQuat);
      if (step.press && c > insertEnd) {
        const s = Math.sin(phase(c, insertEnd, T.settle) * Math.PI);
        p.object.position.addScaledVector(step.insert.clone().normalize(), -step.press * s);
      }
      return;
    }
    p.object.position.copy(p.fit.pos);
    if (!p.tilt) p.object.quaternion.copy(p.fit.quat);
    if (step.after && step.after.run) step.after.run(c - insertEnd - T.settle, p);
  }

  function playSounds(step, prevT, t) {
    const base = (step.before ? step.before.dur : 0) + holdEnd(step);
    const crossed = (at) => prevT < at && t >= at;
    if (crossed((step.before ? step.before.dur : 0) + T.reach + T.lift + T.carry + T.insert)) sfx('thunk');
    if (step.after && step.after.sounds) {
      step.after.sounds.forEach(([at, name]) => {
        if (crossed(base + at)) sfx(name);
      });
    }
  }

  // 次に行う操作の名前（[E] の案内に出す）
  function nextVerb() {
    if (powered) return tr('pc-build.powerOff');
    if (canPower()) return remaining().length ? tr('pc-build.choosePowerOrPart') : tr('pc-build.powerOn');
    return remaining().some((s) => !missingPart(s)) ? tr('pc-build.choosePart') : tr('pc-build.checkMissing');
  }

  // 次の手順を始める。アバターの動きに使う情報を返す。
  // replay: true は、ほかの参加者が始めた手順を再生する。自分の手元のパーツと判定のフックは見ない
  function start(id, { replay = false } = {}) {
    if (current || powerAnim >= 0) return null;
    if (!replay && hooks && !hooks.check('pc-build:start', id ?? null)) return null;
    if (id === undefined && (replay || powered || canPower())) {
      replaying = replay;
      powerAnim = 0;
      powered = !powered;
      sfx('click');
      if (powered) {
        sfx('power');
        setTimeout(() => sfx('beep'), 1600);
      }
      return {
        kind: 'power',
        target: powerButton,
        duration: 1.2,
        pressAt: 0.45,
        label: powered ? tr('pc-build.start') : tr('pc-build.stop')
      };
    }
    const step = steps.find((s) => s.id === id);
    if (powered || !step || installed.has(id) || (!replay && (!hasPart(id) || missingPart(step)))) return null;
    if (id === 'gpu') gpuSlotCovers.visible = false;
    replaying = replay;
    current = { step, t: 0, path: startCarry(step) };
    const pre = step.before ? step.before.dur : 0;
    return {
      kind: 'part',
      label: step.label,
      target: step.part.object,
      twoHands: Boolean(step.twoHands),
      duration: durationOf(step),
      grabAt: pre + T.reach,
      releaseAt: pre + holdEnd(step),
      // 道具を使う時間（手順の開始からの秒）
      tool: step.tool && {
        object: step.tool.object,
        from: pre + holdEnd(step) + step.tool.from,
        to: pre + holdEnd(step) + step.tool.to
      }
    };
  }

  // 戻り値: 手順が終わったときは { done: label }
  function update(dt, time) {
    let result = null;
    Object.values(parts).forEach((p) => {
      p.object.visible = installed.has(p.id) || hasPart(p.id) || current?.step.part === p;
    });
    if (current) {
      const prev = current.t;
      current.t += dt;
      animate(current.step, current.t, current.path);
      playSounds(current.step, prev, current.t);
      if (current.t >= durationOf(current.step)) {
        const wasReady = canPower();
        installed.add(current.step.id);
        result = { done: current.step.label, ready: !wasReady && canPower() };
        current = null;
      }
    }
    if (powerAnim >= 0) {
      powerAnim += dt;
      // 押して戻るボタン
      powerButton.position.y = caseTopY - 0.003 * Math.sin(phase(powerAnim, 0.4, 0.25) * Math.PI);
      if (powerAnim > 1.2) {
        powerAnim = -1;
        result = { power: powered };
      }
    }
    // 電源を入れると、ファンが回り始めて光る（ボタンを押してから少し遅れて立ち上がる）
    const target = powered && (powerAnim < 0 || powerAnim > 0.5) ? 1 : 0;
    power = THREE.MathUtils.damp(power, target, powered ? 1.6 : 0.9, dt);
    fans.forEach((f) => {
      f.rotor.rotation.z += f.max * power * dt;
    });
    rgbMats.forEach((m, i) => m.emissive.setHSL((time * 0.12 + i * 0.09) % 1, 1, 0.5 * power));
    glow.forEach((m) => m.emissive.setScalar(0.9 * power));
    powerLed.emissive.setRGB(0.1 * power, 0.5 * power, power);
    return result;
  }

  // すべてのパーツをマットへ戻す
  function reset() {
    current = null;
    installed.clear();
    powered = false;
    powerAnim = -1;
    replaying = false;
    powerButton.position.y = caseTopY;
    Object.values(parts).forEach((p) => {
      p.object.position.copy(p.home.pos);
      p.object.quaternion.copy(p.home.quat);
    });
    lever.rotation.x = 0;
    hddLatch.rotation.x = Math.PI / 2;
    gpuSlotCovers.visible = true;
    RAM_X.forEach((_, i) => setLatches(i, 0));
    driver.visible = false;
    [...boardScrews, ...coolerScrews, ssdScrew, gpuScrew].forEach((s) => {
      s.visible = false;
    });
  }

  function missingPart(step) {
    if (step.requires && !installed.has(step.requires)) return steps.find((s) => s.id === step.requires).label;
    return '';
  }

  return {
    group,
    nextVerb,
    start,
    update,
    reset,
    canPower,
    get partIds() {
      return steps.map((step) => step.id);
    },
    clonePart(id) {
      const { object, home } = parts[id];
      const model = object.clone();
      model.position.set(0, 0, 0);
      model.quaternion.copy(home.quat);
      model.visible = true;
      return { label: steps.find((step) => step.id === id).label, model };
    },
    workTargets(id) {
      const part = parts[id];
      if (part) return { pickup: part.home.pos, fit: part.fit.pos };
      return { pickup: powerButton.position, fit: powerButton.position };
    },
    readSharedState: () =>
      JSON.stringify({ parts: steps.filter((s) => installed.has(s.id)).map((s) => s.id), powered }),
    applySharedState(value) {
      const state = JSON.parse(value);
      // 自分の作業中は反映しない。再生中なら打ち切って、届いた状態に合わせる
      // （再生が少し遅れている間に届いた結果を捨てると、取り付けたパーツが元に戻ってしまう）
      if ((current || powerAnim >= 0) && !replaying) return;
      reset();
      for (const step of steps) {
        if (!state.parts.includes(step.id)) continue;
        installed.add(step.id);
        step.part.object.position.copy(step.part.fit.pos);
        step.part.object.quaternion.copy(step.part.fit.quat);
        // 留め具とねじも、取り付け終えた状態にする
        step.before?.run(step.before.dur);
        step.after?.run?.(step.after.dur, step.part);
        if (step.id === 'gpu') gpuSlotCovers.visible = false;
      }
      powered = state.powered;
    },
    isInstalled: (id) => installed.has(id),
    get powered() {
      return powered;
    },
    get unfoundParts() {
      const hasInstalledMemory = memorySteps.some((part) => installed.has(part.id));
      return steps
        .filter((s) => !installed.has(s.id) && !hasPart(s.id) && !(memorySteps.includes(s) && hasInstalledMemory))
        .map((s) => s.label);
    },
    get remainingParts() {
      return remaining().map((s) => ({ id: s.id, label: s.label, needs: missingPart(s), object: s.part.object }));
    },
    get busy() {
      return Boolean(current) || powerAnim >= 0;
    },
    get progress() {
      return installed.size;
    },
    // ケースの占める範囲（当たり判定用、ローカル座標）
    footprint: { minX: -0.23, maxX: 0.23, minZ: -0.12, maxZ: 0.12, topY: caseTopY }
  };
}
