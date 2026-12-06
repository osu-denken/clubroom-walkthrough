import * as THREE from 'three';
import {
  initAvatarLoader,
  restoreAvatarSession,
  defaultAvatarParts,
  currentAvatarRoot,
  currentVrm,
  riggedBones,
  browOverlays,
  avatarHeight,
  availableExpressions,
  getActiveExpression,
  setExpression,
  updateExpression
} from './avatar-loader.js';
import {
  roomGroup,
  seats,
  monitorScreens,
  wallSides,
  ROOM_H,
  ROOM_Z_OFFSET,
  FURNITURE_SHIFT_Z,
  halfW,
  halfD,
  worldMinZ,
  worldMaxZ
} from './room.js';
import { createPcBuild } from './pc-build.js';
import INSPECTABLES from './data/inspectables.json' with { type: 'json' };
import COLLECTIBLE_DATA from './data/collectibles.json' with { type: 'json' };

// ==========================================
// 共通ユーティリティ
// ==========================================
// DOM 要素を作り、クラス（見た目は style.css）とプロパティ（textContent など）をまとめて設定する
function createElement(tag, className = '', props = {}) {
  return Object.assign(document.createElement(tag), { className, ...props });
}

const toastBox = document.getElementById('toast-box');
let toastTimer = null;
function showToast(msg, duration = 3500) {
  toastBox.textContent = msg;
  toastBox.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastBox.classList.add('hidden'), duration);
}

// ------------------------------------------
// 達成の表示（アイテムをすべて集めた・PCを完成させた）。紙吹雪と短いファンファーレを添える
// ------------------------------------------
const CONFETTI_COLORS = ['#38bdf8', '#a78bfa', '#f472b6', '#facc15', '#4ade80'];
let achievementTimer = null;
function showAchievement(icon, title, detail) {
  document.querySelector('.achievement')?.remove();
  const box = createElement('div', 'achievement');
  box.innerHTML = `<i class="achievement-icon fa-solid fa-${icon}"></i><div class="achievement-label">達成</div>`;
  box.append(
    createElement('div', 'achievement-title', { textContent: title }),
    createElement('div', 'achievement-detail', { textContent: detail })
  );
  for (let i = 0; i < 40; i++) {
    const piece = createElement('span', 'confetti');
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    piece.style.animationDelay = `${Math.random() * 0.6}s`;
    piece.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`);
    piece.style.setProperty('--spin', `${360 + Math.random() * 720}deg`);
    box.append(piece);
  }
  box.addEventListener('click', () => box.remove());
  document.body.append(box);
  clearTimeout(achievementTimer);
  achievementTimer = setTimeout(() => {
    box.classList.add('is-leaving');
    setTimeout(() => box.remove(), 400);
  }, 5000);
  playFanfare();
}
// ド・ミ・ソ・ドの分散和音を三角波で鳴らす
function playFanfare() {
  const ctx = getAudio();
  const t0 = ctx.currentTime + 0.05;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = t0 + i * 0.11;
    const len = i === 3 ? 0.7 : 0.18;
    osc.type = 'triangle';
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.12, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + len);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + len + 0.05);
  });
}

const toWorldZ = (localZ) => localZ + FURNITURE_SHIFT_Z + ROOM_Z_OFFSET;
// 椅子の座標は家具のずらし込みが済んだ部屋のローカル座標のため、部屋の位置だけを足す
seats.forEach((seat) => {
  seat.wz = seat.z + ROOM_Z_OFFSET;
});
// x と wz（ワールド座標の Z）を持つ物と、プレイヤーとの水平距離
const distToPlayer = (target) => Math.hypot(target.x - playerGroup.position.x, target.wz - playerGroup.position.z);
// 角度の差を -π〜π に収める
const wrapAngle = (a) => THREE.MathUtils.euclideanModulo(a + Math.PI, Math.PI * 2) - Math.PI;

// ==========================================
// デバッグ表示（URL に ?debug または #debug を付けると有効）
// ==========================================
const DEBUG = new URLSearchParams(location.search).has('debug') || location.hash === '#debug';
const debugEntries = [];
let debugTextArea = null;
let debugRefreshQueued = false;
function debugLog(kind, data) {
  if (!DEBUG) return;
  debugEntries.push({ kind, ...data });
  console.log('[debug]', kind, data);
  // 大量に記録してもまとめて1回だけ書き換える
  if (debugTextArea && !debugRefreshQueued) {
    debugRefreshQueued = true;
    requestAnimationFrame(() => {
      debugRefreshQueued = false;
      debugTextArea.value = buildDebugSummary();
    });
  }
}
function buildDebugText() {
  const env = {
    userAgent: navigator.userAgent,
    viewport: `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}`,
    three: THREE.REVISION,
    maxAnisotropy: renderer.capabilities.getMaxAnisotropy()
  };
  return ['```json', JSON.stringify({ env, entries: debugEntries }, null, 2), '```'].join(String.fromCharCode(10));
}
// 貼り付けやすい要約（1材質1行）
function buildDebugSummary() {
  const NL = String.fromCharCode(10);
  const lines = [
    `env: three r${THREE.REVISION} / ${window.innerWidth}x${window.innerHeight}@${window.devicePixelRatio}`
  ];
  for (const e of debugEntries) {
    const format = DEBUG_SUMMARY_FORMATS[e.kind] || formatDebugEntryAsJson;
    lines.push(...format(e));
  }
  return ['```', ...lines, '```'].join(NL);
}
// ログの種類ごとの要約の書式。各関数は出力する行の配列を返す
const formatDebugError = (e) => [`ERROR ${e.message || ''} ${e.at || e.url || ''}`];
const formatDebugEntryAsJson = (e) => [
  `${e.kind}: ${JSON.stringify(Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'kind')))}`
];
const DEBUG_SUMMARY_FORMATS = {
  files: (e) => [
    `files: ${e.files.length}件 / images: ${[...new Set(e.images)].join(', ')}`,
    'mat: ' +
      Object.entries(e.matFiles)
        .map(
          ([k, v]) =>
            `${k}(${v.tex || '?'},${v.renderMode || '?'}${v.cull != null ? ',cull' + v.cull : ''}${v.cutoff != null ? ',cut' + v.cutoff : ''})`
        )
        .join(', ')
  ],
  material: (e) => [
    `M ${e.mesh} / ${e.material} -> ${e.texture || 'なし'} [${e.textureSource}] ${e.renderMode}${e.originalTransparent ? ' 元透過' : ''}${e.originalMaps.length ? ' 元:' + e.originalMaps.map((m) => m.split('=')[0]).join('+') : ''}`
  ],
  meshes: (e) => ['meshes: ' + e.list.join(', ')],
  loaded: (e) => [`loaded: ${e.file} / pool: ${e.texturePool.join(', ')}`],
  error: formatDebugError,
  textureError: formatDebugError
};
function setupDebugPanel() {
  if (!DEBUG) return;
  const panel = createElement('div', 'debug-panel');
  const bar = createElement('div', 'debug-panel-bar');
  const title = createElement('span', '', { textContent: 'デバッグログ' });
  const mkBtn = (label, fn) => {
    const b = createElement('button', '', { textContent: label });
    b.addEventListener('click', fn);
    return b;
  };
  debugTextArea = createElement('textarea', '', { readOnly: true });
  const copyBtn = mkBtn('コピー', async () => {
    debugTextArea.value = buildDebugSummary();
    try {
      await navigator.clipboard.writeText(debugTextArea.value);
    } catch (e) {
      debugTextArea.select();
      document.execCommand('copy');
    }
    copyBtn.textContent = 'コピー済み';
    setTimeout(() => {
      copyBtn.textContent = 'コピー';
    }, 1500);
  });
  const hideBtn = mkBtn('閉じる', () => {
    const hidden = debugTextArea.style.display === 'none';
    debugTextArea.style.display = hidden ? '' : 'none';
    hideBtn.textContent = hidden ? '閉じる' : '開く';
  });
  // パネル上の操作で視点やキー操作が反応しないようにする
  ['pointerdown', 'wheel', 'touchstart', 'keydown'].forEach((ev) =>
    panel.addEventListener(ev, (e) => e.stopPropagation())
  );
  // 詳細（JSON 全体）はコンソールとこのボタンから取得する
  const fullBtn = mkBtn('詳細', async () => {
    debugTextArea.value = buildDebugText();
    try {
      await navigator.clipboard.writeText(debugTextArea.value);
    } catch (e) {}
    fullBtn.textContent = '詳細コピー済み';
    setTimeout(() => {
      fullBtn.textContent = '詳細';
    }, 1500);
  });
  bar.append(title, copyBtn, fullBtn, hideBtn);
  // ポーズの確認: 指を握ったままにする、エモートを再生する、ボーンを表示する
  const poseBar = createElement('div', 'debug-panel-bar');
  const poseInfo = createElement('span', '', { textContent: 'ポーズ確認' });
  const gripBtn = mkBtn('指を握る', () => {
    debugPose.grip = !debugPose.grip;
    gripBtn.textContent = debugPose.grip ? '指を開く' : '指を握る';
    showFingerInfo();
  });
  const emoteBtns = Object.entries(EMOTES).map(([id, e]) => mkBtn(e.label, () => playEmote(id)));
  const boneBtn = mkBtn('ボーン表示', () => {
    debugPose.showBones = !debugPose.showBones;
    updateDebugSkeleton();
  });
  // 認識した手首と指のボーンを表示する
  function showFingerInfo() {
    const rig = riggedBones;
    const fingers = (rig && rig.rightFingers) || [];
    poseInfo.textContent = rig
      ? `右手首: ${rig.rightHand ? rig.rightHand.name : 'なし'} / 指: ${fingers.length}本`
      : 'ボーンなし（初期アバター）';
    debugLog('fingers', {
      hand: rig && rig.rightHand ? rig.rightHand.name : null,
      bones: fingers.map((f) => f.bone.name)
    });
  }
  poseBar.append(poseInfo, gripBtn, ...emoteBtns, boneBtn);
  panel.append(bar, poseBar, debugTextArea);
  document.body.appendChild(panel);
  window.addEventListener('error', (e) =>
    debugLog('error', { message: e.message, at: `${e.filename}:${e.lineno}:${e.colno}` })
  );
  debugTextArea.value = buildDebugSummary();
}

// デバッグ: Alt を押しながらアバターをクリックすると、その位置に描かれている材質をログに出す
const debugRaycaster = new THREE.Raycaster();
function debugPickAvatar(e) {
  if (!currentAvatarRoot) return;
  const ndc = new THREE.Vector2((e.clientX / window.innerWidth) * 2 - 1, -(e.clientY / window.innerHeight) * 2 + 1);
  debugRaycaster.setFromCamera(ndc, camera);
  const hits = debugRaycaster.intersectObject(currentAvatarRoot, true).filter((h) => h.object.visible);
  const describeHit = (h) => {
    const obj = h.object;
    const m = Array.isArray(obj.material)
      ? h.face
        ? obj.material[h.face.materialIndex]
        : obj.material[0]
      : obj.material;
    const prefix = obj.userData.isBrowOverlay ? '[透け眉] ' : '';
    const mode = m && m.transparent ? '半透明' : m && m.alphaTest ? '切り抜き' : '不透明';
    const noImage = m && m.map ? '' : ', 画像なし';
    const uv = h.uv ? `${h.uv.x.toFixed(3)},${h.uv.y.toFixed(3)}` : '-';
    return `${prefix}${obj.name} / ${m ? m.name : '?'} (${mode}${noImage}) uv=${uv}`;
  };
  const list = hits.slice(0, 4).map(describeHit);
  debugLog('pick', { hits: list.length ? list : ['（アバターに当たりませんでした）'] });
  showToast(list[0] || 'アバターに当たりませんでした');
}

// ==========================================
// 1. シーン・レンダラー・ライティング
// ==========================================
const container = document.getElementById('canvas-container');
const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe2e8f0);

// 近距離まで寄っても欠けないよう near を小さくし、far は部屋の大きさに合わせて精度を確保する
const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.02, 30);

// alpha: モニターの画面の部分だけ透明にして、後ろに置いたページ（iframe）を見せるため
const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
// 影を落とすオブジェクトがないため、シャドウマップの描画は行わない
renderer.shadowMap.enabled = false;
container.appendChild(renderer.domElement);

// 蛍光灯の付いた部室らしい均一で明るいライティング（天井も暗くならない設定）
const ambientLight = new THREE.AmbientLight(0xffffff, 1.35);
scene.add(ambientLight);

const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdbe2ec, 0.75);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 0.75);
dirLight.position.set(1.6, 4.8, 2.4);
scene.add(dirLight);

scene.add(roomGroup);

// リサイズ対応
window.addEventListener('resize', () => {
  updateCameraFov();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ==========================================
// 2. プレイヤー（標準アバター＆VRM/MMD/FBX対応）
// ==========================================
const playerGroup = new THREE.Group();
playerGroup.position.set(0.0, 0, 3.0 + ROOM_Z_OFFSET);
playerGroup.rotation.y = Math.PI; // 部屋の奥(-Z)向きでスタート
scene.add(playerGroup);

initAvatarLoader({ scene, camera, renderer, playerGroup, debugLog, DEBUG, showToast });

let browOverlayEnabled = false; // 透け眉（前髪越しに眉毛を見せる）。既定はオフで、[B] で切り替える
function toggleBrowOverlay() {
  browOverlayEnabled = !browOverlayEnabled;
  showToast(browOverlayEnabled ? '透け眉: オン' : '透け眉: オフ');
}
// 透け眉は顔の正面側から見ているときだけ表示する（後頭部から透けて見えないように）
function updateBrowOverlays() {
  if (browOverlays.length === 0) return;
  const toCamX = camera.position.x - playerGroup.position.x;
  const toCamZ = camera.position.z - playerGroup.position.z;
  const front = Math.sin(playerGroup.rotation.y) * toCamX + Math.cos(playerGroup.rotation.y) * toCamZ;
  const show = front > 0.15 && viewMode !== VIEW.FIRST;
  for (const o of browOverlays) o.visible = show && browOverlayEnabled;
}

// ==========================================
// 3. 視点・カメラ（1人称・2人称・3人称）
// ==========================================
// 視点モード。視点ボタンと [V] で 1人称 → 2人称 → 3人称 → 1人称 の順に切り替える
const VIEW = { FIRST: 1, SECOND: 2, THIRD: 3 };
// 視点ごとの垂直視野角。広角ほど顔の中央（鼻先）が大きく写り、輪郭が引き伸ばされる。
// ポートレート撮影で好まれる中望遠（35mm判 85mm 前後 ≒ 垂直16°）に寄せるほど顔の歪みが減るが、
// 狭い部室では引きが取れないため、顔を見る2人称は35°、追従する3人称は45°とし、
// 視野角を狭めた分だけカメラを離して写る大きさを保つ。
const VIEW_VFOV = { [VIEW.FIRST]: 60, [VIEW.SECOND]: 35, [VIEW.THIRD]: 45 };
const REFERENCE_VFOV = 60; // camDist はこの視野角での距離として扱う
let viewVfov = VIEW_VFOV[VIEW.THIRD]; // 現在の視点の垂直視野角
// 縦長画面でも水平視野角がこの値を下回らないよう、垂直視野角を広げる（上限90°）
const MIN_HFOV = 60;
let zoomFovScale = 1; // 1人称のズーム倍率（視野角を狭めて拡大）
function updateCameraFov() {
  const aspect = window.innerWidth / window.innerHeight;
  const vFromH = THREE.MathUtils.radToDeg(2 * Math.atan(Math.tan(THREE.MathUtils.degToRad(MIN_HFOV / 2)) / aspect));
  const baseFov = Math.min(90, Math.max(viewVfov, vFromH));
  camera.aspect = aspect;
  camera.fov = baseFov * zoomFovScale;
  camera.updateProjectionMatrix();
}
updateCameraFov();

let viewMode = VIEW.THIRD;
let camYaw = Math.PI; // 部屋の奥(-Z)を見る初期向き
let camPitch = 0.08;
let camDist = 2.45;

const VIEW_LABELS = { [VIEW.FIRST]: '1人称', [VIEW.SECOND]: '2人称', [VIEW.THIRD]: '3人称' };
const btnView = document.getElementById('btn-view');
function setViewMode(mode) {
  if (mode !== VIEW.FIRST) zoomFovScale = 1;
  viewVfov = VIEW_VFOV[mode];
  updateCameraFov();
  // 2人称は正面から、ほかは背後から見るため、2人称への出入りではカメラの向きをアバターの向きに合わせ直す
  if ((mode === VIEW.SECOND) !== (viewMode === VIEW.SECOND)) camYaw = playerGroup.rotation.y;
  viewMode = mode;
  btnView.textContent = `視点：${VIEW_LABELS[mode]}`;
  // 1人称時は自分の頭部が視界を遮らないよう非表示
  if (currentAvatarRoot) {
    currentAvatarRoot.visible = mode !== VIEW.FIRST;
  }
}
const cycleViewMode = () => setViewMode((viewMode % 3) + 1);
btnView.addEventListener('click', cycleViewMode);

// ズーム: 2・3人称はカメラ距離（ドリー）、1人称は視野角で拡大する
const CAM_DIST_MIN = 0.35;
const CAM_DIST_MAX = 4.2;
function applyZoom(factor) {
  if (viewMode === VIEW.FIRST) {
    zoomFovScale = THREE.MathUtils.clamp(zoomFovScale * factor, 0.3, 1);
    updateCameraFov();
  } else {
    camDist = THREE.MathUtils.clamp(camDist * factor, CAM_DIST_MIN, CAM_DIST_MAX);
  }
}
renderer.domElement.addEventListener(
  'wheel',
  (e) => {
    applyZoom(Math.exp(e.deltaY * 0.0012));
  },
  { passive: true }
);

// 視野角を狭めた分、同じ大きさに写るようカメラを離す倍率
function fovDistanceScale() {
  const half = (deg) => Math.tan(THREE.MathUtils.degToRad(deg / 2));
  return half(REFERENCE_VFOV) / half(viewVfov);
}
// カメラがどれだけ寄っているか（距離 1.2 m 以上で 0、0.35 m で 1）。寄るほど注視点を顔へ近づける
const closeUpAmount = () => THREE.MathUtils.clamp((1.2 - camDist) / 0.85, 0, 1);

// カメラが部屋の外へ出られる距離（壁が消える演出の範囲）
const CAM_OUTSIDE_MARGIN = 1.6;
const roomCenterX = 0;
const roomCenterZ = ROOM_Z_OFFSET;
function updateWallCutaway(camPos) {
  wallSides.left.visible = camPos.x > -halfW;
  wallSides.right.visible = camPos.x < halfW;
  wallSides.front.visible = camPos.z < worldMaxZ;
  wallSides.back.visible = camPos.z > worldMinZ;
}
function clampCamera(camPos) {
  camPos.x = THREE.MathUtils.clamp(
    camPos.x,
    roomCenterX - halfW - CAM_OUTSIDE_MARGIN,
    roomCenterX + halfW + CAM_OUTSIDE_MARGIN
  );
  camPos.z = THREE.MathUtils.clamp(
    camPos.z,
    roomCenterZ - halfD - CAM_OUTSIDE_MARGIN,
    roomCenterZ + halfD + CAM_OUTSIDE_MARGIN
  );
}

const tmpHeadPos = new THREE.Vector3();
const tmpCamPos = new THREE.Vector3();
// 1人称：アバター目線から前を見る
function updateFirstPersonCamera(headPos) {
  camera.position.copy(headPos);
  camera.lookAt(
    headPos.x + Math.sin(camYaw) * Math.cos(camPitch),
    headPos.y - Math.sin(camPitch),
    headPos.z + Math.cos(camYaw) * Math.cos(camPitch)
  );
}

// 2人称：アバターの正面側から顔・全身を見る
// カメラ位置はアバターの向きではなく視点操作（camYaw）で決める。
// アバターの向きに追従させると、歩いて向きが変わるたびにカメラが回り込んで操作が狂う
function updateSecondPersonCamera(headPos) {
  const dist = Math.min(camDist, 1.8) * fovDistanceScale();
  const near = closeUpAmount();
  tmpCamPos.set(
    headPos.x + Math.sin(camYaw) * dist,
    THREE.MathUtils.clamp(headPos.y + 0.12, 0.35, ROOM_H - 0.2),
    headPos.z + Math.cos(camYaw) * dist
  );
  clampCamera(tmpCamPos);
  camera.position.copy(tmpCamPos);
  camera.lookAt(
    headPos.x,
    playerGroup.position.y + photoLift + avatarHeight * THREE.MathUtils.lerp(0.62, 0.9, near),
    headPos.z
  );
}

// 3人称：背後から追従（全身と部屋が見やすい高さに注視）
function updateThirdPersonCamera(headPos) {
  const viewDist = camDist * fovDistanceScale();
  const horizDist = viewDist * Math.cos(camPitch);
  const vertOffset = viewDist * Math.sin(camPitch);
  const near = closeUpAmount();
  // 写真モードでずらした分（photoShift・photoLift）は、カメラと注視点を一緒に平行移動する
  const targetY = playerGroup.position.y + photoLift + avatarHeight * THREE.MathUtils.lerp(0.68, 0.9, near);
  tmpCamPos.set(
    headPos.x - Math.sin(camYaw) * horizDist,
    THREE.MathUtils.clamp(targetY + 0.25 * (1 - near) + vertOffset, 0.2, ROOM_H - 0.22),
    headPos.z - Math.cos(camYaw) * horizDist
  );
  clampCamera(tmpCamPos);
  camera.position.copy(tmpCamPos);
  camera.lookAt(headPos.x, targetY, headPos.z);
}

function updateCamera(dt) {
  // しゃがんで腰を落とした分だけ、目の高さも下げる
  const crouchDrop = currentAvatarRoot ? Math.min(0, currentAvatarRoot.position.y) : 0;
  const eyeY = avatarHeight * 0.9 + crouchDrop;
  // 写真モードでは Space で上、Shift で下へカメラを動かせる（床から天井の手前まで）
  if (photoMode) {
    const dir = (keys['Space'] ? 1 : 0) - (crouchKeyHeld() ? 1 : 0);
    photoLift = THREE.MathUtils.clamp(photoLift + dir * PHOTO_LIFT_SPEED * dt, 0.15 - eyeY, 2.6 - eyeY);
  }
  tmpHeadPos.set(
    playerGroup.position.x + photoShift.x,
    playerGroup.position.y + eyeY + photoLift,
    playerGroup.position.z + photoShift.z
  );
  if (monitorOpen) return updateMonitorCamera(dt);

  switch (viewMode) {
    case VIEW.FIRST:
      updateFirstPersonCamera(tmpHeadPos);
      break;
    case VIEW.SECOND:
      updateSecondPersonCamera(tmpHeadPos);
      break;
    default:
      updateThirdPersonCamera(tmpHeadPos);
  }
}

// ==========================================
// 4. 入力（キーボード・マウス・タッチ）
// ==========================================
// 押下中のキー（移動入力用）。キーごとの操作は「キー操作」にまとめる
const keys = {};
// W（↑）を素早く2回押すと、離すまで走る
const DOUBLE_TAP_MS = 300;
let lastForwardTap = 0;
let sprintHeld = false;
window.addEventListener('keydown', (e) => {
  keys[e.code] = true;
  if ((e.code === 'KeyW' || e.code === 'ArrowUp') && !e.repeat) {
    if (e.timeStamp - lastForwardTap < DOUBLE_TAP_MS) sprintHeld = true;
    lastForwardTap = e.timeStamp;
  }
});
window.addEventListener('keyup', (e) => {
  keys[e.code] = false;
  if (!keys['KeyW'] && !keys['ArrowUp']) sprintHeld = false;
});
// 写真モードで Alt を押している間は、移動キーで本人を動かす。
// Alt を離したときにブラウザのメニューへ移らないよう、既定の動作を止める
['keydown', 'keyup'].forEach((ev) =>
  window.addEventListener(ev, (e) => {
    if (e.key === 'Alt' && photoMode) e.preventDefault();
  })
);
// ウィンドウから離れると keyup が届かず、押したままの扱いになって勝手に動くため、すべて離した扱いにする
window.addEventListener('blur', () => {
  for (const code in keys) keys[code] = false;
  sprintHeld = false;
});
function altHeld() {
  return !!(keys['AltLeft'] || keys['AltRight']);
}
function crouchKeyHeld() {
  return !!(keys['ShiftLeft'] || keys['ShiftRight']);
}

// マウスドラッグ＆ポインターロック視点操作
const LOOK_SENSITIVITY_LOCKED = 0.003; // ポインターロック中（1 px あたりのラジアン）
const LOOK_SENSITIVITY_DRAG = 0.0055; // ドラッグ・タッチ操作中
const PITCH_MIN = -1.15; // 見上げる限度
const PITCH_MAX = 1.25; // 見下ろす限度
function rotateLook(dx, dy, sensitivity) {
  camYaw -= dx * sensitivity;
  camPitch = THREE.MathUtils.clamp(camPitch + dy * sensitivity, PITCH_MIN, PITCH_MAX);
}
let isDraggingLook = false;
let lastPointerX = 0;
let lastPointerY = 0;

let pointerDownX = 0;
let pointerDownY = 0;
renderer.domElement.addEventListener('pointerdown', (e) => {
  isDraggingLook = true;
  lastPointerX = pointerDownX = e.clientX;
  lastPointerY = pointerDownY = e.clientY;
});

// マウス操作モード: 画面をクリック（ドラッグせずに離す）するとカーソルを隠して視点を動かせる。
// ESC キーで解除される（ブラウザ標準の動作）
const crosshair = createElement('div', 'crosshair');
document.body.appendChild(crosshair);
renderer.domElement.addEventListener('pointerup', (e) => {
  if (DEBUG && e.altKey) {
    debugPickAvatar(e);
    return;
  }
  if (e.pointerType !== 'mouse' || e.button !== 0) return;
  if (Math.hypot(e.clientX - pointerDownX, e.clientY - pointerDownY) > 5) return;
  if (document.pointerLockElement !== renderer.domElement && renderer.domElement.requestPointerLock) {
    const req = renderer.domElement.requestPointerLock();
    if (req && req.catch) req.catch(() => {});
  }
});
document.addEventListener('pointerlockchange', () => {
  const locked = document.pointerLockElement === renderer.domElement;
  crosshair.style.display = locked && viewMode === VIEW.FIRST ? 'block' : 'none';
  isDraggingLook = false;
});
window.addEventListener('pointermove', (e) => {
  // 円形メニューを開いている間は、マウスの動きで項目を選ぶ
  if (radial.open) {
    moveRadialCursor(e);
    return;
  }
  if (document.pointerLockElement === renderer.domElement) {
    rotateLook(e.movementX, e.movementY, LOOK_SENSITIVITY_LOCKED);
    return;
  }
  if (!isDraggingLook) return;
  rotateLook(e.clientX - lastPointerX, e.clientY - lastPointerY, LOOK_SENSITIVITY_DRAG);
  lastPointerX = e.clientX;
  lastPointerY = e.clientY;
});
window.addEventListener('pointerup', () => {
  isDraggingLook = false;
});

// 2本指ピンチでズーム
let pinchStartDist = 0;
const touchDistance = (touches) =>
  Math.hypot(touches[0].clientX - touches[1].clientX, touches[0].clientY - touches[1].clientY);
renderer.domElement.addEventListener(
  'touchstart',
  (e) => {
    if (e.touches.length === 2) {
      pinchStartDist = touchDistance(e.touches);
      isDraggingLook = false;
    }
  },
  { passive: true }
);
renderer.domElement.addEventListener(
  'touchmove',
  (e) => {
    if (e.touches.length !== 2 || pinchStartDist <= 0) return;
    const d = touchDistance(e.touches);
    applyZoom(pinchStartDist / d);
    pinchStartDist = d;
    isDraggingLook = false;
  },
  { passive: true }
);
renderer.domElement.addEventListener(
  'touchend',
  () => {
    pinchStartDist = 0;
  },
  { passive: true }
);

// バーチャルスティック（スマホ・タブレット用）
const joyBase = document.getElementById('joystick-base');
const joyKnob = document.getElementById('joystick-knob');
let joyVec = { x: 0, y: 0 };
let joyTouchId = null;

function updateJoystick(clientX, clientY) {
  const rect = joyBase.getBoundingClientRect();
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  const maxR = rect.width * 0.36;
  let dx = clientX - cx;
  let dy = clientY - cy;
  const dist = Math.hypot(dx, dy);
  if (dist > maxR) {
    dx = (dx / dist) * maxR;
    dy = (dy / dist) * maxR;
  }
  joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
  joyVec.x = dx / maxR;
  joyVec.y = dy / maxR;
}

joyBase.addEventListener(
  'touchstart',
  (e) => {
    e.stopPropagation();
    const t = e.changedTouches[0];
    joyTouchId = t.identifier;
    updateJoystick(t.clientX, t.clientY);
  },
  { passive: true }
);

joyBase.addEventListener(
  'touchmove',
  (e) => {
    e.stopPropagation();
    for (const t of e.changedTouches) {
      if (t.identifier === joyTouchId) {
        updateJoystick(t.clientX, t.clientY);
      }
    }
  },
  { passive: true }
);

const resetJoystick = (e) => {
  for (const t of e.changedTouches) {
    if (t.identifier === joyTouchId) {
      joyTouchId = null;
      joyVec = { x: 0, y: 0 };
      joyKnob.style.transform = 'translate(0px, 0px)';
    }
  }
};
joyBase.addEventListener('touchend', resetJoystick);
joyBase.addEventListener('touchcancel', resetJoystick);

// 操作ガイドトグル
const helpCard = document.getElementById('help-card');
document.getElementById('btn-toggle-help').addEventListener('click', () => {
  helpCard.classList.toggle('hidden');
});

// キー操作（移動の WASD・矢印・Shift は animate() で keys を参照する）
// Esc は、いちばん手前に開いているものを1つだけ閉じる
function onEscape() {
  if (radial.open) return radialBack();
  if (monitorOpen && monitorFullscreen) return setMonitorFullscreen(false);
  if (monitorOpen) return closeMonitor();
  if (photoMode) return togglePhotoMode();
  hideInspect();
}
const KEY_ACTIONS = {
  Digit1: () => setViewMode(VIEW.FIRST),
  Digit2: () => setViewMode(VIEW.SECOND),
  Digit3: () => setViewMode(VIEW.THIRD),
  KeyV: cycleViewMode,
  KeyH: () => helpCard.classList.toggle('hidden'),
  KeyE: runAction,
  KeyC: toggleSitKey,
  Space: startJump,
  ControlLeft: toggleDeepCrouch,
  ControlRight: toggleDeepCrouch,
  KeyP: togglePhotoMode,
  KeyR: toggleRadialMenu,
  KeyB: toggleBrowOverlay,
  Escape: onEscape
};
window.addEventListener('keydown', (e) => {
  // 押しっぱなしによる繰り返し入力では、切り替え操作を連続で実行しない
  if (e.repeat) return;
  // Space でフォーカス中のボタンが押されたり、ページがスクロールしたりしないようにする
  if (e.code === 'Space' && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) e.preventDefault();
  const action = KEY_ACTIONS[e.code];
  if (action) action();
});

// ==========================================
// 5. 移動・当たり判定
// ==========================================
const tmpForward = new THREE.Vector3();
const tmpRight = new THREE.Vector3();
const tmpMove = new THREE.Vector3();

// 簡易当たり判定ボックス（壁＆大型什器）
const colliders = [
  // 左壁沿いデスク・サーバーラック
  { minX: -1.9, maxX: -1.05, minZ: 1.5, maxZ: 3.0 }, // 入口側PCデスク
  { minX: -1.9, maxX: -1.05, minZ: -0.9, maxZ: 1.0 }, // 奥側PCデスク
  { minX: -1.8, maxX: -1.16, minZ: 1.29, maxZ: 1.54 }, // 低いネットワーク機器テーブル
  { minX: -1.9, maxX: -1.2, minZ: -2.25, maxZ: -1.25 }, // サーバーラック
  // 右壁沿いテーブル・冷蔵庫・ラック・本棚
  { minX: 1.12, maxX: 1.9, minZ: 1.65, maxZ: 3.25 }, // 白テーブル
  { minX: 1.22, maxX: 1.9, minZ: 0.25, maxZ: 0.85 }, // 冷蔵庫
  { minX: 1.25, maxX: 1.9, minZ: -2.6, maxZ: -0.4 } // 機材ラック＋本棚
];
// 家具自体は縮めず、部屋と同じ量だけ当たり判定を奥行き方向へ移動
colliders.forEach((c) => {
  c.minZ += ROOM_Z_OFFSET + FURNITURE_SHIFT_Z;
  c.maxZ += ROOM_Z_OFFSET + FURNITURE_SHIFT_Z;
});

const PLAYER_RADIUS = 0.26;
// 移動速度（m/s）。アクションメニューの「速度」で選ぶ。
// W の二度押しで走る（通常は「小走り」、小走り以上を選んでいるときは「走る」）。Shift でしゃがむ間は遅くする
const SPEED_LEVELS = [
  { label: 'ゆっくり歩く', speed: 1.0 },
  { label: '歩く', speed: 1.6 },
  { label: '早歩き', speed: 2.15 },
  { label: '小走り', speed: 3.0 },
  { label: '走る', speed: 4.2 }
];
let speedLevel = 2;
const WALK_SPEED = SPEED_LEVELS[2].speed;
function setSpeedLevel(i) {
  speedLevel = i;
  showToast(`速度: ${SPEED_LEVELS[i].label}`);
}
function currentMoveSpeed() {
  if (crouching) return deepCrouch ? 0.6 : 0.8;
  const level = sprintHeld ? (speedLevel < 3 ? 3 : 4) : speedLevel;
  return SPEED_LEVELS[level].speed;
}
// 壁と什器にめり込んだ位置を、めり込みの最も浅い方向へ押し戻す
function resolveCollisions(pos) {
  const r = PLAYER_RADIUS;
  pos.x = THREE.MathUtils.clamp(pos.x, -halfW + r, halfW - r);
  pos.z = THREE.MathUtils.clamp(pos.z, worldMinZ + r, worldMaxZ - r);
  for (const c of colliders) {
    if (pos.x + r > c.minX && pos.x - r < c.maxX && pos.z + r > c.minZ && pos.z - r < c.maxZ) {
      // 4方向それぞれへ押し出す場合のめり込み量と、押し出し後の座標
      const pushes = [
        { depth: pos.x + r - c.minX, axis: 'x', to: c.minX - r },
        { depth: c.maxX - (pos.x - r), axis: 'x', to: c.maxX + r },
        { depth: pos.z + r - c.minZ, axis: 'z', to: c.minZ - r },
        { depth: c.maxZ - (pos.z - r), axis: 'z', to: c.maxZ + r }
      ];
      const push = pushes.reduce((a, b) => (b.depth < a.depth ? b : a));
      pos[push.axis] = push.to;
    }
  }
}

// キーボードとジョイスティックから、画面基準の前後・左右の入力量を求める
function readMoveInput() {
  // モニターの操作中は移動しない
  if (uiModal && !photoMode) return { forward: 0, right: 0 };
  let forward = 0;
  let right = 0;
  if (keys['KeyW'] || keys['ArrowUp']) forward += 1;
  if (keys['KeyS'] || keys['ArrowDown']) forward -= 1;
  if (keys['KeyD'] || keys['ArrowRight']) right += 1;
  if (keys['KeyA'] || keys['ArrowLeft']) right -= 1;
  if (Math.abs(joyVec.x) > 0.08 || Math.abs(joyVec.y) > 0.08) {
    forward -= joyVec.y;
    right += joyVec.x;
  }
  // 写真モードでは通常、アバターを置いたままカメラだけを動かす（Alt を押しながら、またはボタンで本人を動かす）
  if (photoMode && !photoMovesAvatar && !altHeld()) {
    movePhotoCamera(forward, right);
    return { forward: 0, right: 0 };
  }
  if (buildState.phase === 'work') return { forward: 0, right: 0 };
  return { forward, right };
}

// ------------------------------------------
// しゃがむ（Shift）・ジャンプ（Space）
// ------------------------------------------
let crouching = false;
let crouchBlend = 0;
// Ctrl で深くしゃがむ（VRChat の屈む操作に近い）。Ctrl+W でタブが閉じないよう、押すたびに切り替える
let deepCrouch = false;
let deepCrouchBlend = 0;
function toggleDeepCrouch() {
  if (!deepCrouch && !canJumpOrCrouch()) return;
  deepCrouch = !deepCrouch;
}
const jump = { active: false, y: 0, vy: 0, t: 0 };
const JUMP_SPEED = 3.2; // 跳ぶ瞬間の上向きの速さ（m/s）。約0.5 m 上がる
const GRAVITY = 9.8;
function canJumpOrCrouch() {
  return !photoMode && !uiModal && !sitState.active && buildState.phase !== 'work';
}
function startJump() {
  if (jump.active || !canJumpOrCrouch()) return;
  deepCrouch = false;
  jump.active = true;
  jump.vy = JUMP_SPEED;
  jump.t = 0;
  playFootstep(1, 1);
}
function updateCrouchJump(dt) {
  if (sitState.active) deepCrouch = false;
  crouching = (crouchKeyHeld() || deepCrouch) && canJumpOrCrouch() && !jump.active;
  deepCrouchBlend = THREE.MathUtils.damp(deepCrouchBlend, deepCrouch && !jump.active ? 1 : 0, 10, dt);
  if (crouching) sprintHeld = false;
  crouchBlend = THREE.MathUtils.damp(crouchBlend, crouching ? 1 : 0, 12, dt);
  if (!jump.active) return;
  jump.t += dt;
  jump.vy -= GRAVITY * dt;
  jump.y += jump.vy * dt;
  if (jump.y <= 0) {
    jump.active = false;
    jump.y = 0;
    playFootstep(1, -1);
    playFootstep(1, 1);
  }
  playerGroup.position.y = jump.y;
}
// ジャンプ中の脚の曲げ（0〜1）。踏み切り直後は伸ばし、頂点付近で膝を引き寄せ、着地に向けて伸ばす
function jumpTuck() {
  if (!jump.active) return 0;
  const air = (2 * JUMP_SPEED) / GRAVITY;
  const u = THREE.MathUtils.clamp(jump.t / air, 0, 1);
  return Math.sin(Math.PI * u) ** 2;
}

const SCOOT_SPEED = 0.45; // 床に座ったまま移動する速さ（m/s）
function scootOnFloor(dt, moveLen) {
  tmpMove.divideScalar(Math.max(moveLen, 1));
  sitState.seatPos.addScaledVector(tmpMove, SCOOT_SPEED * Math.min(moveLen, 1) * dt);
  resolveCollisions(sitState.seatPos);
  playerGroup.position.x = sitState.seatPos.x;
  playerGroup.position.z = sitState.seatPos.z;
  // 進む方へ体を向ける（1人称はカメラの向き）。立つときはその場で立ち上がる
  const yaw = viewMode === VIEW.FIRST ? camYaw : Math.atan2(tmpMove.x, tmpMove.z);
  playerGroup.rotation.y += wrapAngle(yaw - playerGroup.rotation.y) * Math.min(1, dt * 6);
  sitState.seat.faceYaw = playerGroup.rotation.y;
  sitState.front.set(sitState.seatPos.x, 0, sitState.seatPos.z);
}

// プレイヤーを移動・回転させる。移動したかどうかを返す
function updatePlayerMovement(dt, input) {
  // 移動は画面基準。2人称はカメラがアバターの正面側から見ているため、前後左右を反転する
  const viewSign = viewMode === VIEW.SECOND ? -1 : 1;
  tmpForward.set(Math.sin(camYaw) * viewSign, 0, Math.cos(camYaw) * viewSign);
  tmpRight.set(Math.cos(camYaw) * viewSign, 0, -Math.sin(camYaw) * viewSign);
  tmpMove.set(0, 0, 0).addScaledVector(tmpForward, input.forward).addScaledVector(tmpRight, -input.right);

  const moveLen = tmpMove.length();
  const isMoving = moveLen > 0.01;
  if (sitState.active) {
    if (!(sitState.seat.floor && sitState.phase === 'seated')) return isMoving;
    // 床に座っているときは、立たずに座ったままゆっくりずれて移動する
    if (isMoving) scootOnFloor(dt, moveLen);
    return false;
  }
  if (!isMoving) {
    // 1人称で立ち止まっているときも、体をカメラの向きに合わせる
    if (viewMode === VIEW.FIRST) playerGroup.rotation.y = camYaw;
    return false;
  }
  tmpMove.divideScalar(Math.max(moveLen, 1));
  const speed = currentMoveSpeed() * Math.min(moveLen, 1);
  playerGroup.position.addScaledVector(tmpMove, speed * dt);
  resolveCollisions(playerGroup.position);

  // アバターの向きを移動方向へスムーズに回転（1人称時はカメラ向きに追従）
  const targetRot = viewMode === VIEW.FIRST ? camYaw : Math.atan2(tmpMove.x, tmpMove.z);
  playerGroup.rotation.y += wrapAngle(targetRot - playerGroup.rotation.y) * Math.min(1, dt * 12);

  if (!jump.active) advanceGait(dt, speed);
  return true;
}

// ==========================================
// 6. 歩行・着座
// 角度は歩行の関節角度の文献値を目安にしている
// （股関節: 屈曲約30°・伸展約10°、膝: 遊脚期に最大約60°、腕振り: 約±15°）
// ==========================================
const DEG = Math.PI / 180;
const tmpSwingQuat = new THREE.Quaternion();
function setJoint(entry, angle) {
  if (!entry) return;
  tmpSwingQuat.setFromAxisAngle(entry.axis, angle);
  entry.bone.quaternion.copy(entry.baseQuat).premultiply(tmpSwingQuat);
}
// 歩行周期（足が着いた瞬間を0、次に同じ足が着く瞬間を1とする）ごとの関節角度。屈曲（前へ振る）を正とする。
// 歩行: 股関節は接地時に約25°屈曲し、蹴り出しで約10°伸展、膝は遊脚期に最大約60°
// 走行: 立脚期は周期の約35%と短く、その後は両足が浮く。股関節は遊脚期に約40°（小走り）〜60°（走る）屈曲し、
//       膝は遊脚期の中ごろに約90〜110°曲がる。肘は約90°に曲げたまま、肩から腕を振る
const GAIT_KEYS = {
  walk: {
    hip: [
      [0, 25],
      [0.5, -10],
      [0.62, -5],
      [0.85, 30],
      [1, 25]
    ],
    knee: [
      [0, 5],
      [0.15, 15],
      [0.4, 5],
      [0.72, 60],
      [0.97, 5],
      [1, 5]
    ]
  },
  run: {
    hip: [
      [0, 28],
      [0.35, -12],
      [0.55, 15],
      [0.85, 'peak'],
      [1, 28]
    ],
    knee: [
      [0, 22],
      [0.15, 40],
      [0.35, 15],
      [0.6, 'peak'],
      [0.92, 30],
      [1, 22]
    ]
  }
};
// キーフレームの間を滑らかに補間する。'peak' の箇所は、速さに応じた最大値に置き換える
function sampleGait(keysList, u, peak) {
  for (let i = 1; i < keysList.length; i++) {
    const [u1, v1] = keysList[i];
    if (u <= u1) {
      const [u0, v0] = keysList[i - 1];
      const k = THREE.MathUtils.smoothstep((u - u0) / (u1 - u0), 0, 1);
      const a = v0 === 'peak' ? peak : v0;
      const b = v1 === 'peak' ? peak : v1;
      return THREE.MathUtils.lerp(a, b, k);
    }
  }
  return keysList[keysList.length - 1][1];
}
// runAmt: 0 で歩行、1 で走行。sprintAmt: 走行の強さ（小走り 0 〜 全力 1）
function legAngles(u, runAmt, sprintAmt) {
  const hipPeak = THREE.MathUtils.lerp(42, 60, sprintAmt);
  const kneePeak = THREE.MathUtils.lerp(90, 110, sprintAmt);
  const hip = THREE.MathUtils.lerp(
    sampleGait(GAIT_KEYS.walk.hip, u, 0),
    sampleGait(GAIT_KEYS.run.hip, u, hipPeak),
    runAmt
  );
  const knee = THREE.MathUtils.lerp(
    sampleGait(GAIT_KEYS.walk.knee, u, 0),
    sampleGait(GAIT_KEYS.run.knee, u, kneePeak),
    runAmt
  );
  return { hip: hip * DEG, knee: knee * DEG };
}
// 座った姿勢。椅子は太ももを水平にし、床はお尻を着けて脚を前へ伸ばし、膝を軽く立てる
const SIT_POSE = {
  chair: { hip: 88 * DEG, knee: 90 * DEG, upperArm: 22 * DEG, lowerArm: 45 * DEG },
  floor: { hip: 130 * DEG, knee: 98 * DEG, upperArm: 28 * DEG, lowerArm: 20 * DEG, lean: 14 * DEG }
};
function applyBodyPose(phase, walkAmt, runAmt, sprintAmt, sitAmt) {
  const rig = riggedBones || (!currentVrm ? defaultAvatarParts : null);
  if (!rig) return;
  const u = (((phase / (Math.PI * 2)) % 1) + 1) % 1;
  const l = legAngles(u, runAmt, sprintAmt);
  const r = legAngles((u + 0.5) % 1, runAmt, sprintAmt);
  // 腕は反対側の脚と同じ向きに振る（左脚が後ろへ蹴り出すときに左腕が前）
  // 小走りでは歩くときに近い腕の振り方にし、全力に近づくほど大きく振る
  const armAmp = THREE.MathUtils.lerp(14, THREE.MathUtils.lerp(14, 42, sprintAmt), runAmt) * DEG;
  const armL = armAmp * Math.cos(Math.PI * 2 * (u - 0.45));
  const armR = -armL;
  const elbow = THREE.MathUtils.lerp(12, THREE.MathUtils.lerp(30, 90, sprintAmt), runAmt) * DEG;
  // ジャンプ中は腕を少し前へ上げて釣り合いを取る
  const jumpArm = 35 * DEG * jumpTuck();
  const rest = 6 * DEG * (1 - walkAmt) * (1 - sitAmt);

  const mix = (walk, sit) => THREE.MathUtils.lerp(walk * walkAmt, sit, sitAmt);
  const sit = sitState.seat && sitState.seat.floor ? SIT_POSE.floor : SIT_POSE.chair;
  // エモートでしゃがむときは、股関節と膝を曲げて腰を落とす
  const body = emoteBody();
  // Shift でしゃがむときは腰を落として上体を少し前へ傾ける
  // 座っている間は脚を座った姿勢に保ち、エモートのしゃがむ量は上体の前傾だけにする
  body.lean += body.crouch * 25 * DEG * sitAmt;
  body.crouch *= 1 - sitAmt;
  body.crouch = Math.max(body.crouch, 0.45 * crouchBlend, 0.9 * deepCrouchBlend);
  body.lean += (18 + 12 * deepCrouchBlend) * DEG * crouchBlend;
  const crouchHip = 70 * DEG * body.crouch;
  const crouchKnee = 120 * DEG * body.crouch;
  // ジャンプ中は膝を胸へ引き寄せる（腰は下げない）
  const tuck = jumpTuck();
  const tuckHip = 55 * DEG * tuck;
  const tuckKnee = 80 * DEG * tuck;
  setJoint(rig.leftUpperLeg, -(mix(l.hip, sit.hip) + crouchHip + tuckHip));
  setJoint(rig.rightUpperLeg, -(mix(r.hip, sit.hip) + crouchHip + tuckHip * 0.8));
  setJoint(rig.leftLowerLeg, mix(l.knee, sit.knee) + crouchKnee + tuckKnee);
  setJoint(rig.rightLowerLeg, mix(r.knee, sit.knee) + crouchKnee + tuckKnee);
  // 肘は歩行中も軽く曲げ、座ると手を膝に置く程度に曲げる
  const arms = {
    leftUpper: mix(armL, sit.upperArm) + jumpArm,
    rightUpper: mix(armR, sit.upperArm) + jumpArm,
    leftLower: mix(elbow + Math.max(0, armL) * 0.5, sit.lowerArm) + rest,
    rightLower: mix(elbow + Math.max(0, armR) * 0.5, sit.lowerArm) + rest
  };
  setJoint(rig.leftUpperArm, -arms.leftUpper);
  setJoint(rig.rightUpperArm, -arms.rightUpper);
  setJoint(rig.leftLowerArm, -arms.leftLower);
  setJoint(rig.rightLowerArm, -arms.rightLower);
  // 指を曲げて握る（親指は浅く曲げる）。指さしでは人差し指だけ伸ばす
  const grip = Math.max(emoteGrip(), debugPose.grip ? 1 : 0);
  const pointing = emoteState.def && emoteState.def.hand === 'point';
  if (rig.rightFingers) {
    rig.rightFingers.forEach((f) => setJoint(f, (pointing && f.index ? 0 : grip) * (f.thumb ? 35 : 75) * DEG));
  }

  if (!currentAvatarRoot) return;
  // 上下動: 歩行は両脚支持期（u=0, 0.5）で低く、走行は立脚期の中ごろ（u≈0.17）で低く、両足が浮く間に高い
  const low = THREE.MathUtils.lerp(0, 0.17, runAmt);
  const amp = THREE.MathUtils.lerp(0.015, THREE.MathUtils.lerp(0.035, 0.05, sprintAmt), runAmt);
  const dip = (1 + Math.cos(Math.PI * 4 * (u - low))) / 2;
  // しゃがむ量に応じて、脚が縮んだ分だけ体を下げる（太もも・すねを脚の長さの半分ずつとみなす）
  const legDrop = currentHipY() * (1 - (Math.cos(crouchHip) + Math.cos(crouchHip - crouchKnee)) / 2);
  currentAvatarRoot.position.y = -amp * walkAmt * (1 - sitAmt) * dip - legDrop;
  // 走るときは上体を前へ傾ける（小走り約5°、全力約20°）。
  // 背骨と胸のボーンに分けて背中を丸め、体全体は少しだけ傾ける。ボーンがなければ体全体を傾ける
  const runLean = THREE.MathUtils.lerp(5, 20, sprintAmt) * DEG * runAmt * walkAmt * (1 - sitAmt);
  // 床に座ったときは、手を膝に置くように上体を少し前へ傾ける
  const lean = runLean + (sit.lean || 0) * sitAmt + body.lean;
  const spineShare = rig.chest ? 0.45 : 0.8;
  // 背骨は脚と回転の向きが逆で、正の回転で前へ曲がる
  if (rig.spine) setJoint(rig.spine, lean * spineShare);
  if (rig.chest) setJoint(rig.chest, lean * 0.35);
  currentAvatarRoot.rotation.x = rig.spine ? runLean * 0.2 : runLean * 0.8;
  // エモートの腕は、上体の傾きなどを反映したあとの姿勢から向きを合わせる
  applyEmoteAim(rig);
}

// エモート（腕の動き）。角度は前へ振る向きを正とし、時間 t（秒）で動かす
// エモート。腕は「どちらを向くか」で指定する（アバター基準の [x, y, z]。x は体の左、y は上、z は前）。
// 右腕の値を書けば、左腕は x を反転して使える
const mirror = ([x, y, z]) => [-x, y, z];
const EMOTES = {
  // 肘を肩の高さ近くまで上げ、前腕を立てて左右に振る
  wave: {
    label: '手を振る',
    icon: 'hand',
    duration: 2.6,
    aim: (t) => ({
      rightUpper: [-0.8, 0.25, 0.35],
      rightLower: [-0.25 + 0.35 * Math.sin(t * 9), 1, 0.2],
      rightPalm: [0, 0, 1]
    })
  },
  // 両腕を斜め上へ伸ばし、弾むように上下させる
  cheer: {
    label: 'バンザイ',
    icon: 'child-reaching',
    duration: 2.2,
    aim: (t) => {
      const up = [-0.38, 1, 0.12 + 0.12 * Math.sin(t * 9)];
      const palm = [0.4, 0, 0.6];
      return {
        rightUpper: up,
        rightLower: up,
        rightPalm: palm,
        leftUpper: mirror(up),
        leftLower: mirror(up),
        leftPalm: mirror(palm)
      };
    }
  },
  // 右腕を胸の高さでまっすぐ前へ伸ばす
  point: {
    label: '指さす',
    icon: 'hand-point-right',
    duration: 2.4,
    aim: () => ({ rightUpper: [-0.2, 0.05, 1], rightLower: [-0.1, 0.1, 1], rightPalm: [0.6, -1, 0] }),
    hand: 'point',
    grip: () => 1
  },
  // 脇を締めて肘を体の前で曲げ、手のひらを向かい合わせて体の中心で打ち合わせる
  clap: {
    label: '拍手',
    icon: 'hands-clapping',
    duration: 2.4,
    aim: (t) => {
      const open = 0.5 + 0.5 * Math.sin(t * 15);
      // 前腕はわずかに内側へ向けるだけで、両手が体の中心で触れる（向けすぎると腕が交差する）
      const upper = [-0.15, -0.6, 0.8];
      const lower = [0.14 + 0.16 * (1 - open), 0.5, 0.85];
      const palm = [1, 0, 0];
      return {
        rightUpper: upper,
        rightLower: lower,
        rightPalm: palm,
        leftUpper: mirror(upper),
        leftLower: mirror(lower),
        leftPalm: mirror(palm)
      };
    }
  }
};
// def: EMOTES の値と同じ形。body(t) を持つものは上体の前傾（lean、度）としゃがむ量（crouch、0〜1）も動かす
const emoteState = { id: null, def: null, t: 0, blend: 0 };
// デバッグパネルからの確認用（?debug のときだけ使う）
const debugPose = { grip: false, showBones: false, helper: null };
// ボーンを線で表示する（指のボーンが正しく見つかっているかの確認用）
function updateDebugSkeleton() {
  if (debugPose.helper) {
    scene.remove(debugPose.helper);
    debugPose.helper.dispose();
    debugPose.helper = null;
  }
  if (!debugPose.showBones || !currentAvatarRoot) return;
  debugPose.helper = new THREE.SkeletonHelper(currentAvatarRoot);
  debugPose.helper.material.depthTest = false;
  scene.add(debugPose.helper);
}
function playEmote(id, def = EMOTES[id]) {
  // 1人称では自分の体はほとんど見えないため、体の動きは付けない
  if (viewMode === VIEW.FIRST) return;
  emoteState.id = id;
  emoteState.def = def;
  emoteState.t = 0;
}
// 右手の握り具合（0: 開く 〜 1: 握る）
function emoteGrip() {
  if (!emoteState.def || !emoteState.def.grip) return 0;
  return emoteState.def.grip(emoteState.t) * emoteState.blend;
}
function emoteBody() {
  if (!emoteState.def || !emoteState.def.body) return { lean: 0, crouch: 0 };
  const { lean = 0, crouch = 0 } = emoteState.def.body(emoteState.t);
  return { lean: lean * DEG * emoteState.blend, crouch: crouch * emoteState.blend };
}
// 始めと終わりは0.25秒かけて通常の腕の動きと混ぜる
function updateEmote(dt) {
  if (!emoteState.id) return;
  emoteState.t += dt;
  const { duration, face } = emoteState.def;
  // face があれば、その位置の方へ体を向ける（座っているときと、歩いているときは向かない）
  if (face && !sitState.active && walkBlend < 0.1) {
    const yaw = Math.atan2(face.x - playerGroup.position.x, face.z - playerGroup.position.z);
    playerGroup.rotation.y += wrapAngle(yaw - playerGroup.rotation.y) * Math.min(1, dt * 10);
  }
  emoteState.blend = Math.min(1, emoteState.t / 0.25, (duration - emoteState.t) / 0.25);
  if (emoteState.t >= duration) {
    emoteState.id = null;
    emoteState.def = null;
    emoteState.blend = 0;
  }
}
// 腕の骨を、指定した向き（アバター基準）へ向ける。weight は 0〜1（0 なら今の姿勢のまま）
const IDENTITY_QUAT = new THREE.Quaternion();
const aimTmp = {
  from: new THREE.Vector3(),
  to: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  world: new THREE.Quaternion(),
  parent: new THREE.Quaternion(),
  body: new THREE.Quaternion()
};
// 世界座標での回転 q をボーンに加える。親の座標系への変換は行列で行う。
// FBX には左右反転（負のスケール）を含む階層があり、クォータニオンへの分解では回転の向きが逆になるため
const boneTmp = {
  m: new THREE.Matrix4(),
  p: new THREE.Matrix4(),
  pInv: new THREE.Matrix4(),
  local: new THREE.Matrix4()
};
function rotateBoneWorld(bone, q) {
  bone.parent.updateWorldMatrix(true, false);
  boneTmp.p.copy(bone.parent.matrixWorld).setPosition(0, 0, 0);
  boneTmp.pInv.copy(boneTmp.p).invert();
  boneTmp.m.makeRotationFromQuaternion(q);
  // 親の座標系での回転 = 親⁻¹ × q × 親。これを今のローカル回転に掛ける
  boneTmp.local.makeRotationFromQuaternion(bone.quaternion);
  boneTmp.local.premultiply(boneTmp.p).premultiply(boneTmp.m).premultiply(boneTmp.pInv);
  bone.quaternion.setFromRotationMatrix(boneTmp.local).normalize();
  bone.updateMatrixWorld(true);
}
function aimBone(bone, child, dir, weight) {
  if (!bone || !child || weight <= 0) return;
  bone.getWorldPosition(aimTmp.from);
  child.getWorldPosition(aimTmp.to);
  const current = aimTmp.to.sub(aimTmp.from);
  if (current.lengthSq() < 1e-10) return;
  current.normalize();
  playerGroup.getWorldQuaternion(aimTmp.body);
  aimTmp.dir.set(dir[0], dir[1], dir[2]).normalize().applyQuaternion(aimTmp.body);
  aimTmp.q.setFromUnitVectors(current, aimTmp.dir);
  aimTmp.q.slerp(IDENTITY_QUAT, 1 - weight);
  rotateBoneWorld(bone, aimTmp.q);
}
// 前腕をねじり、手のひらを指定した向き（アバター基準）へ近づける
const twistTmp = {
  axis: new THREE.Vector3(),
  cur: new THREE.Vector3(),
  want: new THREE.Vector3(),
  a: new THREE.Vector3(),
  q: new THREE.Quaternion()
};
function twistToPalm(lower, hand, palmLocal, dir, weight) {
  if (!lower || !hand || !palmLocal || weight <= 0) return;
  lower.getWorldPosition(twistTmp.a);
  hand.getWorldPosition(twistTmp.axis).sub(twistTmp.a);
  if (twistTmp.axis.lengthSq() < 1e-10) return;
  twistTmp.axis.normalize();
  hand.updateWorldMatrix(true, false);
  twistTmp.cur.copy(palmLocal).transformDirection(hand.matrixWorld);
  playerGroup.getWorldQuaternion(aimTmp.body);
  twistTmp.want.set(dir[0], dir[1], dir[2]).applyQuaternion(aimTmp.body);
  // 前腕の軸に垂直な面へ投影し、その面内での角度だけ回す
  twistTmp.cur.addScaledVector(twistTmp.axis, -twistTmp.cur.dot(twistTmp.axis));
  twistTmp.want.addScaledVector(twistTmp.axis, -twistTmp.want.dot(twistTmp.axis));
  if (twistTmp.cur.lengthSq() < 1e-8 || twistTmp.want.lengthSq() < 1e-8) return;
  const angle = Math.atan2(
    twistTmp.a.crossVectors(twistTmp.cur, twistTmp.want).dot(twistTmp.axis),
    twistTmp.cur.dot(twistTmp.want)
  );
  twistTmp.q.setFromAxisAngle(twistTmp.axis, angle * weight);
  rotateBoneWorld(lower, twistTmp.q);
}
function applyEmoteAim(rig) {
  if (!emoteState.def || !emoteState.def.aim) return;
  const pose = emoteState.def.aim(emoteState.t);
  const w = emoteState.blend;
  const firstChild = (entry) => entry && entry.bone.children.find((c) => c.isBone || c.type === 'Object3D' || c.isMesh);
  [
    ['right', rig.rightHand],
    ['left', rig.leftHand]
  ].forEach(([side, hand]) => {
    const upper = rig[`${side}UpperArm`];
    const lower = rig[`${side}LowerArm`];
    if (pose[`${side}Upper`] && upper && lower) aimBone(upper.bone, lower.bone, pose[`${side}Upper`], w);
    if (pose[`${side}Lower`] && lower) aimBone(lower.bone, hand || firstChild(lower), pose[`${side}Lower`], w);
    if (pose[`${side}Palm`] && lower) twistToPalm(lower.bone, hand, rig[`${side}Palm`], pose[`${side}Palm`], w);
  });
}

// 顔の向き: 2人称・3人称とも、カメラの方へ首と頭を回す。
// アクションメニューの「その他 → 顔の向き連動」で切り替え、既定はオン
let headLookEnabled = true;
const HEAD_YAW_MAX = 70 * DEG;
const HEAD_PITCH_UP = 35 * DEG;
const HEAD_PITCH_DOWN = 45 * DEG;
const headLook = { yaw: 0, pitch: 0 };
const INSPECT_LOOK_Y = 0.9; // 調べる物を見るときの視線の高さ（m）
const headTmp = {
  target: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  body: new THREE.Quaternion(),
  q: new THREE.Quaternion(),
  axis: new THREE.Vector3(),
  head: new THREE.Vector3()
};
function toggleHeadLook() {
  headLookEnabled = !headLookEnabled;
  showToast(headLookEnabled ? '顔の向き連動: オン' : '顔の向き連動: オフ');
}
// 上下・左右とも可動域を制限し、首が裏返ったり真後ろへ回ったりしないようにする
function updateHeadLook(dt) {
  const rig = riggedBones;
  if (!rig || !rig.head) return;
  const parts = [rig.neck, rig.head].filter(Boolean);
  parts.forEach((p) => p.bone.quaternion.copy(p.baseQuat));
  // 1人称ではカメラが頭の位置にあるため動かさない。座る・エモート中も体の向きに合わせる
  // 調べている物があればそれを見る（顔の向き連動の設定によらない）。なければカメラの方を見る
  const target =
    viewMode === VIEW.FIRST
      ? null
      : inspecting
        ? headTmp.target.set(inspecting.x, INSPECT_LOOK_Y, inspecting.wz)
        : headLookEnabled && !emoteState.id
          ? camera.position
          : null;
  let yaw = 0;
  let pitch = 0;
  if (target) {
    playerGroup.getWorldQuaternion(headTmp.body);
    rig.head.bone.getWorldPosition(headTmp.head);
    headTmp.dir.copy(target).sub(headTmp.head);
    headTmp.dir.applyQuaternion(headTmp.body.clone().invert()).normalize();
    yaw = THREE.MathUtils.clamp(Math.atan2(headTmp.dir.x, headTmp.dir.z), -HEAD_YAW_MAX, HEAD_YAW_MAX);
    // カメラが真後ろにあるときは首を正面に戻す（左右に振り切れて反対側へ跳ばないように）
    if (Math.abs(Math.atan2(headTmp.dir.x, headTmp.dir.z)) > 150 * DEG) yaw = 0;
    pitch = THREE.MathUtils.clamp(
      -Math.asin(THREE.MathUtils.clamp(headTmp.dir.y, -1, 1)),
      -HEAD_PITCH_UP,
      HEAD_PITCH_DOWN
    );
  }
  // 全力で走っている間は前を向く（「走る」に近づくほど、カメラの方を見る量を減らす）
  const focus = 1 - sprintBlend * walkBlend;
  headLook.yaw = THREE.MathUtils.damp(headLook.yaw, yaw * focus, 8, dt);
  headLook.pitch = THREE.MathUtils.damp(headLook.pitch, pitch * focus, 8, dt);
  if (Math.abs(headLook.yaw) < 1e-4 && Math.abs(headLook.pitch) < 1e-4) return;
  // 首と頭で分けて回す（首 4 割、頭 6 割）
  playerGroup.getWorldQuaternion(headTmp.body);
  parts.forEach((p) => {
    const share = parts.length === 2 ? (p === rig.neck ? 0.4 : 0.6) : 1;
    headTmp.axis.set(0, 1, 0).applyQuaternion(headTmp.body);
    headTmp.q.setFromAxisAngle(headTmp.axis, headLook.yaw * share);
    rotateBoneWorld(p.bone, headTmp.q);
    headTmp.axis.set(1, 0, 0).applyQuaternion(headTmp.body);
    headTmp.q.setFromAxisAngle(headTmp.axis, headLook.pitch * share);
    rotateBoneWorld(p.bone, headTmp.q);
  });
}

let walkCycle = 0; // 歩行の位相（ラジアン）
let walkBlend = 0; // 歩行ポーズの強さ（0: 静止 〜 1: 歩行）
let runBlend = 0; // 走行ポーズの強さ（0: 歩行 〜 1: 走行）
let sprintBlend = 0; // 走行の強さ（0: 小走り 〜 1: 全力）
let gaitSpeed = 0; // 直近の移動速度（m/s）

// 1周期（2歩）で進む距離は速いほど長くなる。片足が着くたびに足音を鳴らす
function advanceGait(dt, speed) {
  gaitSpeed = speed;
  const stride = 0.9 + 0.4 * speed;
  const before = Math.floor(walkCycle / Math.PI);
  walkCycle += dt * speed * ((Math.PI * 2) / stride);
  const after = Math.floor(walkCycle / Math.PI);
  if (after !== before) playFootstep(runBlend, after % 2 === 0 ? -1 : 1);
}

// 足音（音声ファイルを使わず、ノイズを加工して鳴らす）。
// 歩行は「かかと → つま先」の2音、走行は前足部で着く1音にする
let audioCtx = null;
let noiseBuffer = null;
function getAudio() {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    noiseBuffer = audioCtx.createBuffer(1, Math.round(audioCtx.sampleRate * 0.3), audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    // 高音が強すぎないよう、白色ノイズを軽くならす
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = last * 0.6 + (Math.random() * 2 - 1) * 0.4;
      data[i] = last;
    }
  }
  return audioCtx;
}
// ブラウザは操作があるまで音を出せないため、最初の操作で音声を有効にする
['pointerdown', 'keydown', 'touchstart'].forEach((ev) =>
  window.addEventListener(
    ev,
    () => {
      const ctx = getAudio();
      if (ctx.state === 'suspended') ctx.resume();
    },
    { once: true }
  )
);
// 1回の接地音（低い「トッ」と、靴底の短い「カッ」を重ねる）
function footImpact(when, gain, pan, bright) {
  const out = audioCtx.createStereoPanner();
  out.pan.value = pan;
  out.connect(audioCtx.destination);
  const layers = [
    { type: 'lowpass', freq: 260 + 80 * bright, q: 0.7, level: gain, decay: 0.07 },
    { type: 'bandpass', freq: 1800 + 1200 * bright, q: 0.9, level: gain * 0.35, decay: 0.025 }
  ];
  layers.forEach(({ type, freq, q, level, decay }) => {
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const filter = audioCtx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq * (0.9 + Math.random() * 0.2);
    filter.Q.value = q;
    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(level, when + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0005, when + decay);
    src.connect(filter).connect(env).connect(out);
    src.start(when, Math.random() * 0.1);
    src.stop(when + decay + 0.02);
  });
}
// 組み立ての効果音（ノイズと発振音を加工して鳴らす）
function playSfx(name) {
  if (!audioCtx || audioCtx.state !== 'running') return;
  const now = audioCtx.currentTime;
  const noise = (when, type, freq, q, level, decay) => {
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(level, when + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0005, when + decay);
    src.connect(filter).connect(env).connect(audioCtx.destination);
    src.start(when, Math.random() * 0.1);
    src.stop(when + decay + 0.02);
  };
  switch (name) {
    case 'click': // ツメやレバーが「カチッ」とはまる音
      noise(now, 'bandpass', 3200, 2, 0.5, 0.018);
      noise(now + 0.012, 'bandpass', 2200, 2, 0.3, 0.025);
      break;
    case 'screw': // ドライバーでねじを締める「チチチッ」
      for (let i = 0; i < 7; i++) noise(now + i * 0.045, 'bandpass', 4200 + Math.random() * 600, 3, 0.12, 0.012);
      break;
    case 'thunk': // パーツを置いた音
      noise(now, 'lowpass', 500, 0.8, 0.45, 0.06);
      break;
    case 'beep': {
      // 起動時の「ピッ」
      const osc = audioCtx.createOscillator();
      osc.frequency.value = 1050;
      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0.06, now);
      env.gain.setValueAtTime(0.06, now + 0.16);
      env.gain.linearRampToValueAtTime(0, now + 0.18);
      osc.connect(env).connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
      break;
    }
    case 'power': {
      // ファンが回り始める「フォーン」
      const src = audioCtx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(150, now);
      filter.frequency.exponentialRampToValueAtTime(900, now + 1.2);
      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(0.08, now + 0.8);
      env.gain.linearRampToValueAtTime(0, now + 2.4);
      src.connect(filter).connect(env).connect(audioCtx.destination);
      src.start(now);
      src.stop(now + 2.5);
      break;
    }
  }
}
function playFootstep(runAmt, side) {
  if (!audioCtx || audioCtx.state !== 'running') return;
  const now = audioCtx.currentTime;
  const volume = THREE.MathUtils.lerp(0.35, 0.6, runAmt) * (0.85 + Math.random() * 0.3);
  const pan = side * 0.15;
  if (runAmt > 0.5) {
    footImpact(now, volume, pan, 1);
    return;
  }
  footImpact(now, volume, pan, 0);
  footImpact(now + 0.05 + Math.random() * 0.02, volume * 0.45, pan, 0.5);
}

// 座る動作は「椅子の前まで歩く → 振り向く → 腰を下ろす」、立つ動作は「立ち上がる」の順に進める
// phase: none（立っている）/ approach / turn / lower / seated / rise
const sitState = {
  active: false,
  phase: 'none',
  seat: null,
  blend: 0,
  t: 0,
  front: new THREE.Vector3(),
  seatPos: new THREE.Vector3()
};
const SIT_RANGE = 0.9;
const SIT_FRONT = 0.42; // 椅子の前で振り向く位置（座面中心からの距離）
const SIT_DURATION = 0.9;
const RISE_DURATION = 0.75;
const btnSit = document.getElementById('btn-sit');
const btnSitSub = document.getElementById('btn-sit-sub');

function nearestSeat() {
  let best = null;
  let bestD = SIT_RANGE;
  for (const seat of seats) {
    const d = distToPlayer(seat);
    if (d < bestD) {
      bestD = d;
      best = seat;
    }
  }
  return best;
}
function currentHipY() {
  const rig = riggedBones || defaultAvatarParts;
  return rig && rig.hipY ? rig.hipY : avatarHeight * 0.5;
}
// 床に座ったときの股関節の高さ。脚の長さ（立ったときの股関節の高さ）を太ももとすねで半分ずつとみなし、
// 足が床に着き、お尻も床より下に沈まない高さにする
function floorSitHipHeight() {
  const leg = currentHipY();
  const { hip, knee } = SIT_POSE.floor;
  const footDepth = ((Math.cos(hip) + Math.cos(hip - knee)) * leg) / 2; // 股関節から足首までの高さの差
  const ANKLE = 0.06; // 足首から足の裏まで
  const SEAT = 0.1; // 股関節からお尻の下まで
  return Math.max(footDepth + ANKLE, SEAT);
}
// 床に座る（近くに椅子がないとき）。その場で、今の向きのまま腰を下ろす
function sitOnFloor() {
  const yaw = playerGroup.rotation.y;
  sitState.active = true;
  sitState.phase = 'turn';
  sitState.seat = { floor: true, faceYaw: yaw, hasMonitor: false };
  sitState.front.set(playerGroup.position.x, 0, playerGroup.position.z);
  // 脚を前へ伸ばすため、お尻はその場より少しだけ後ろに着く
  const back = 0.08;
  sitState.seatPos.set(
    playerGroup.position.x - Math.sin(yaw) * back,
    floorSitHipHeight() - currentHipY(),
    playerGroup.position.z - Math.cos(yaw) * back
  );
  resolveCollisions(sitState.seatPos);
}
function sitDown(seat) {
  sitState.active = true;
  sitState.phase = 'approach';
  sitState.seat = seat;
  sitState.front.set(seat.x + Math.sin(seat.faceYaw) * SIT_FRONT, 0, seat.wz + Math.cos(seat.faceYaw) * SIT_FRONT);
  // 机の下に入り込まないよう、振り向く位置は当たり判定の外に置く
  resolveCollisions(sitState.front);
  // 股関節を座面中心より少し背もたれ寄りに置き、太ももの厚み分だけ浮かせる
  const back = 0.05;
  sitState.seatPos.set(
    seat.x - Math.sin(seat.faceYaw) * back,
    seat.seatY + 0.07 - currentHipY(),
    seat.wz - Math.cos(seat.faceYaw) * back
  );
}
function standUp() {
  if (sitState.phase !== 'seated' && sitState.phase !== 'lower') return;
  sitState.phase = 'rise';
  sitState.t = 0;
}
function cancelSit() {
  sitState.active = false;
  sitState.phase = 'none';
}
function toggleSitKey() {
  if (uiModal && !photoMode) return;
  if (sitState.active) {
    standUp();
    return;
  }
  const seat = nearestSeat();
  if (seat) sitDown(seat);
  else sitOnFloor();
}
function turnToward(yaw, dt, rate) {
  const diff = wrapAngle(yaw - playerGroup.rotation.y);
  playerGroup.rotation.y += diff * Math.min(1, dt * rate);
  return Math.abs(diff);
}
// 腰の高さと前後位置を別々の曲線で動かす（先にお尻を後ろへ引き、そのあと腰を落とす）
function placeOnSitCurve(t) {
  const back = THREE.MathUtils.smootherstep(t, 0, 0.7);
  const down = THREE.MathUtils.smootherstep(t, 0.15, 1);
  playerGroup.position.x = THREE.MathUtils.lerp(sitState.front.x, sitState.seatPos.x, back);
  playerGroup.position.z = THREE.MathUtils.lerp(sitState.front.z, sitState.seatPos.z, back);
  playerGroup.position.y = THREE.MathUtils.lerp(0, sitState.seatPos.y, down);
  sitState.blend = THREE.MathUtils.smootherstep(t, 0, 0.85);
}

// 座る・立つ動作を進める。歩いて椅子へ向かっている間は true を返す（歩行ポーズに使う）
function updateSitting(dt, wantsToMove) {
  let walking = false;
  switch (sitState.phase) {
    case 'approach': {
      // 移動の入力があれば座るのをやめる
      if (wantsToMove) {
        cancelSit();
        break;
      }
      const dx = sitState.front.x - playerGroup.position.x;
      const dz = sitState.front.z - playerGroup.position.z;
      const dist = Math.hypot(dx, dz);
      if (dist < 0.03) {
        sitState.phase = 'turn';
        break;
      }
      const step = Math.min(dist, WALK_SPEED * 0.7 * dt);
      playerGroup.position.x += (dx / dist) * step;
      playerGroup.position.z += (dz / dist) * step;
      turnToward(Math.atan2(dx, dz), dt, 12);
      advanceGait(dt, WALK_SPEED * 0.7);
      walking = true;
      break;
    }
    case 'turn':
      if (wantsToMove) {
        cancelSit();
        break;
      }
      if (turnToward(sitState.seat.faceYaw, dt, 9) < 0.06) {
        sitState.phase = 'lower';
        sitState.t = 0;
      }
      break;
    case 'lower':
      sitState.t = Math.min(1, sitState.t + dt / SIT_DURATION);
      turnToward(sitState.seat.faceYaw, dt, 10);
      placeOnSitCurve(sitState.t);
      if (sitState.t >= 1) sitState.phase = 'seated';
      break;
    case 'seated':
      if (wantsToMove) standUp();
      break;
    case 'rise':
      sitState.t = Math.min(1, sitState.t + dt / RISE_DURATION);
      placeOnSitCurve(1 - sitState.t);
      if (sitState.t >= 1) {
        playerGroup.position.set(sitState.front.x, 0, sitState.front.z);
        sitState.blend = 0;
        cancelSit();
      }
      break;
  }
  updateInteraction();
  return walking;
}

// ==========================================
// 7. インタラクト（[E]: 調べる・拾う・座る・モニター、[C]: 座る/立つ）
// ==========================================
let uiModal = false; // モニター・写真モード表示中

// 調べられる物（座標は部屋のローカル座標で、家具と同じだけ奥へずらす）
const inspectables = INSPECTABLES.map((it) => ({ ...it, wz: toWorldZ(it.z) }));

// 隠しアイテム。データは data/collectibles.json（y は置く高さ、size は箱の幅・高さ・奥行き）
const COLLECTIBLES = COLLECTIBLE_DATA.map((c) => ({ ...c }));
const COLLECT_KEY = 'clubroom-walkthrough:collected';
let collected = new Set();
try {
  collected = new Set(JSON.parse(localStorage.getItem(COLLECT_KEY) || '[]'));
} catch (e) {}
const saveCollected = () => {
  try {
    localStorage.setItem(COLLECT_KEY, JSON.stringify([...collected]));
  } catch (e) {}
};
// アイテムは浮いて回るため、行列を固定した部屋とは別のグループに置く
const collectibleGroup = new THREE.Group();
scene.add(collectibleGroup);
const sparkleMat = new THREE.MeshBasicMaterial({
  color: 0xfff7cc,
  transparent: true,
  opacity: 0.55,
  depthWrite: false
});
const sparkleGeo = new THREE.OctahedronGeometry(0.03);
COLLECTIBLES.forEach((c) => {
  const g = new THREE.Group();
  g.position.set(c.x, c.y + 0.04, toWorldZ(c.z));
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(...c.size),
    new THREE.MeshLambertMaterial({ color: c.color, emissive: c.color, emissiveIntensity: 0.35 })
  );
  const sparkle = new THREE.Mesh(sparkleGeo, sparkleMat);
  sparkle.position.y = 0.1;
  g.add(body, sparkle);
  g.visible = !collected.has(c.id);
  collectibleGroup.add(g);
  c.group = g;
  c.baseY = g.position.y;
  c.wz = g.position.z;
});
function updateCollectibles(t) {
  COLLECTIBLES.forEach((c, i) => {
    if (!c.group.visible) return;
    c.group.rotation.y = t * 1.6 + i;
    if (pickups.some((p) => p.item === c)) return;
    c.group.position.y = c.baseY + Math.sin(t * 2.4 + i) * 0.015;
  });
}

// 拾う動作: アイテムの方を向いて右手を伸ばし、低い位置なら腰を曲げてしゃがむ。
// 手が届いたころにアイテムが手元へ吸い寄せられて消える
const PICKUP_DURATION = 1.5;
const PICKUP_GRAB = 0.45; // 手が届く時刻（秒）
const pickups = [];
function collectItem(c) {
  if (pickups.some((p) => p.item === c)) return;
  // 高さ 0（床）で 1、腰の高さ以上で 0
  const low = THREE.MathUtils.clamp((avatarHeight * 0.55 - c.baseY) / (avatarHeight * 0.5), 0, 1);
  playEmote('pickup', {
    duration: PICKUP_DURATION,
    // 腕をアイテムへまっすぐ伸ばし、掴んだら肘を曲げて胸の前へ引き寄せる
    aim: (t) => {
      // 掴むまでは元の位置へ向ける（掴んだ後はアイテムが手元へ動くため）
      const reach = pickupReachDir(c, t < PICKUP_GRAB);
      const pull = THREE.MathUtils.smoothstep(t, PICKUP_GRAB + 0.1, PICKUP_GRAB + 0.5);
      return {
        rightUpper: lerpDir(reach, [-0.25, -0.75, 0.35], pull),
        rightLower: lerpDir(reach, [0.45, 0.55, 0.7], pull),
        // 掴むときは手のひらを下（アイテム側）へ向ける
        rightPalm: lerpDir([0, -1, 0.2], [0.6, 0, -0.4], pull)
      };
    },
    face: { x: c.group.position.x, z: c.group.position.z },
    body: () => ({ lean: THREE.MathUtils.lerp(10, 40, low), crouch: 0.55 * low }),
    // 手が届くまでは開いておき、届いたら握る
    grip: (t) => THREE.MathUtils.smoothstep(t, PICKUP_GRAB - 0.05, PICKUP_GRAB + 0.12)
  });
  pickups.push({ item: c, t: 0, from: c.group.position.clone() });
  collected.add(c.id);
  saveCollected();
}
// 右肩からアイテムへの向き（アバター基準）
const reachTmp = { shoulder: new THREE.Vector3(), q: new THREE.Quaternion() };
function pickupReachDir(c, update) {
  if (!update && c.reachDir) return c.reachDir;
  const rig = riggedBones || defaultAvatarParts;
  if (!rig || !rig.rightUpperArm) return [0, -0.5, 1];
  rig.rightUpperArm.bone.getWorldPosition(reachTmp.shoulder);
  const d = c.group.position.clone().sub(reachTmp.shoulder);
  playerGroup.getWorldQuaternion(reachTmp.q).invert();
  d.applyQuaternion(reachTmp.q);
  c.reachDir = [d.x, d.y, d.z];
  return c.reachDir;
}
const lerpDir = (a, b, k) => a.map((v, i) => THREE.MathUtils.lerp(v, b[i], k));
const tmpHand = new THREE.Vector3();
function updatePickups(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.t += dt;
    if (p.t < PICKUP_GRAB) continue;
    // 手元（右手のあたり）へ吸い寄せながら小さくする
    const k = THREE.MathUtils.smoothstep((p.t - PICKUP_GRAB) / 0.45, 0, 1);
    const rig = riggedBones || defaultAvatarParts;
    const hand = (rig && (rig.rightHand || (rig.rightLowerArm && rig.rightLowerArm.bone))) || playerGroup;
    hand.getWorldPosition(tmpHand);
    p.item.group.position.lerpVectors(p.from, tmpHand, k);
    p.item.group.scale.setScalar(1 - k);
    if (k < 1) continue;
    p.item.group.visible = false;
    p.item.group.scale.setScalar(1);
    p.item.group.position.copy(p.from);
    pickups.splice(i, 1);
    announceCollected(p.item);
  }
}
// 集めた記録を消し、すべてのアイテムを元の場所に戻す
function resetCollectibles() {
  if (collected.size === 0) return showToast('まだアイテムを拾っていません');
  if (!window.confirm(`拾ったアイテム（${collected.size}個）を元に戻しますか？`)) return;
  pickups.length = 0;
  collected.clear();
  saveCollected();
  COLLECTIBLES.forEach((c) => {
    c.group.visible = true;
    c.group.scale.setScalar(1);
    c.group.position.set(c.x, c.baseY, c.wz);
  });
  showToast('アイテムを元に戻しました');
}
function announceCollected(c) {
  if (collected.size >= COLLECTIBLES.length) {
    showAchievement('trophy', '隠しアイテムをすべて集めました', `${COLLECTIBLES.length}個のアイテムをコンプリート`);
  } else {
    showToast(`${c.name}を見つけました（${collected.size}/${COLLECTIBLES.length}）`);
  }
}

// 調べたときの説明カード
const inspectCard = createElement('div', 'inspect-card center-x');
document.body.appendChild(inspectCard);
let inspecting = null;
// 調べる動作: 物の方を向き、少しのぞき込むように前かがみになる（顔は物を見続ける）
function showInspect(it) {
  inspecting = it;
  playEmote('inspect', {
    duration: 1.6,
    face: { x: it.x, z: it.wz },
    aim: () => ({}),
    body: (t) => ({ lean: 10 * Math.sin(Math.min(1, t / 1.6) * Math.PI) })
  });
  inspectCard.innerHTML = '';
  const h = createElement('div', 'inspect-card-title', { textContent: it.title });
  const b = document.createElement('div');
  b.textContent = it.text;
  inspectCard.append(h, b);
  inspectCard.style.display = 'block';
}
function hideInspect() {
  inspecting = null;
  inspectCard.style.display = 'none';
}

// 近くで実行できる操作を1つ選ぶ（近いものを優先し、アイテムは少し優先する）
const ACTION_RANGE = 1.0;
const SEATED_REACH = 0.9; // 座ったまま手が届く距離（m）
// [E] で実行できる操作の候補。毎フレーム探すため、候補は先に作っておく。
// margin は物の大きさの分だけ距離を縮める値で、同じ距離なら先に並んだ候補を優先する
const actionTargets = [
  // PC の組み立て（案内の文言は進み具合で変わる）
  {
    target: {
      get x() {
        return pcStation.x;
      },
      get wz() {
        return pcStation.wz;
      }
    },
    margin: 0.35,
    seatedOk: true,
    get verb() {
      return pcBuild.nextVerb();
    },
    name: '',
    run: () => startBuildStep(),
    available: () => !pcBuild.busy && buildState.phase === 'none'
  },
  ...COLLECTIBLES.map((c) => ({
    target: c,
    margin: 0.3,
    verb: '拾う',
    name: c.name,
    seatedOk: true,
    run: () => collectItem(c),
    available: () => c.group.visible
  })),
  ...seats.map((seat) => ({ target: seat, margin: 0.1, verb: '座る', name: seat.label, run: () => sitDown(seat) })),
  ...inspectables.map((it) => ({
    target: it,
    margin: 0.15,
    verb: '調べる',
    opensUi: true,
    name: it.title,
    run: () => (inspecting === it ? hideInspect() : showInspect(it))
  }))
];
const MONITOR_ACTION = { verb: 'モニターを見る', name: '', opensUi: true, run: openMonitor };
function findAction() {
  // 座ったままでも、手の届く範囲のアイテムを拾ったり PC を組み立てたりできる
  if (sitState.active && sitState.phase !== 'seated') return null;
  // モニターのある席では、モニターを優先する
  if (sitState.active && sitState.seat.hasMonitor) return MONITOR_ACTION;
  let best = null;
  let bestD = sitState.active ? SEATED_REACH : ACTION_RANGE;
  for (const action of actionTargets) {
    if (sitState.active && !action.seatedOk) continue;
    if (action.available && !action.available()) continue;
    const d = distToPlayer(action.target) - action.margin;
    if (d < bestD) {
      bestD = d;
      best = action;
    }
  }
  return best;
}
let currentAction = null;
let actionShown = null;
// 操作の案内を「キーのアイコン・動作・対象」の形で表示する（ゲームでよく使われる形式）
function renderActionPrompt(el, key, verb, name = '') {
  el.replaceChildren(
    createElement('kbd', 'key-cap', { textContent: key }),
    createElement('span', 'action-verb', { textContent: verb }),
    ...(name ? [createElement('span', 'action-target', { textContent: name })] : [])
  );
  // 表示し直すたびに出現のアニメーションをやり直す
  el.classList.remove('prompt-enter');
  void el.offsetWidth;
  el.classList.add('prompt-enter');
}
function updateInteraction() {
  // 写真モードでも、画面を出さない操作（拾う・組み立てる・座る）は案内を出さずに使える
  currentAction = uiModal && !photoMode ? null : findAction();
  if (photoMode && currentAction && currentAction.opensUi) currentAction = null;
  if (currentAction !== actionShown) {
    actionShown = currentAction;
    if (currentAction) renderActionPrompt(btnSit, 'E', currentAction.verb, currentAction.name);
    btnSit.classList.toggle('hidden', !currentAction);
  }
  // 座っている間は「立つ」も出す
  const showStand = sitState.phase === 'seated' && !uiModal;
  if (btnSitSub.classList.contains('hidden') === showStand) btnSitSub.classList.toggle('hidden', !showStand);
  // 離れたら説明カードを閉じる
  if (inspecting && distToPlayer(inspecting) > 1.6) hideInspect();
}
function runAction() {
  if (uiModal && !photoMode) return;
  if (currentAction) currentAction.run();
}
renderActionPrompt(btnSitSub, 'C', '立つ');
btnSit.addEventListener('click', runAction);
btnSitSub.addEventListener('click', () => {
  if (sitState.active) standUp();
});

// ==========================================
// 8. モニター（座った状態で [E]）
// 3D のモニター画面の位置にブラウザの画面要素を重ね（CSS3DRenderer）、カメラを画面の正面へ寄せる
// ==========================================
const SITE_URL = 'https://osu-denken.net/';
const SCREEN_PX_W = 1280; // 画面要素の解像度（横）。3D の画面幅に合わせて縮小して重ねる
let monitorOpen = false;
// 画面の中身を入れる枠。カメラが画面の正面に来るため、3D の画面の4隅を画面座標へ変換した
// 長方形にそのまま重ねる（3D 変形を使わないので、クリックや入力が通常のページと同じく効く）
const screenFrame = createElement('div', 'monitor-frame');
document.body.appendChild(screenFrame);

// 画面の中身（サイト・コード・デスクトップ）
const screenEl = createElement('div', 'monitor-screen');
screenEl.style.width = `${SCREEN_PX_W}px`;
screenEl.innerHTML = `
      <div data-pane="site" style="width:100%;height:100%;display:flex;flex-direction:column;background:#e2e8f0;">
        <div data-browser-tabs style="display:flex;gap:4px;align-items:flex-end;padding:8px 8px 0;background:#cbd5e1;font-size:18px;"></div>
        <form data-browser-address style="display:flex;gap:8px;padding:8px;background:#f8fafc;border-bottom:1px solid #cbd5e1;">
          <button type="button" data-browser-reload title="再読み込み" aria-label="再読み込み" style="width:40px;height:40px;display:flex;align-items:center;justify-content:center;border-radius:999px;color:#334155;" onmouseenter="this.style.background='#e2e8f0'" onmouseleave="this.style.background='transparent'"><i class="fa-solid fa-rotate-right" style="font-size:18px" aria-hidden="true"></i></button>
          <input name="url" style="flex:1;padding:6px 12px;border-radius:999px;border:1px solid #cbd5e1;font-size:18px;user-select:text;-webkit-user-select:text;" />
        </form>
        <div data-browser-views style="flex:1;position:relative;background:#fff;"></div>
      </div>
      <pre data-pane="code" style="width:100%;height:100%;margin:0;padding:28px;background:#0b1220;color:#cbd5e1;font:22px/1.6 ui-monospace,Consolas,monospace;display:none;box-sizing:border-box;"></pre>
      <div data-pane="desktop" style="width:100%;height:100%;display:none;align-items:center;justify-content:center;flex-direction:column;background:linear-gradient(135deg,#e0e7ff,#f8fafc);color:#1e3a8a;">
        <div style="font-size:44px;font-weight:700;color:#475569;">大阪産業大学</div>
        <div style="font-size:84px;font-weight:800;">電子計算研究部</div>
      </div>`;
screenEl.querySelector('[data-pane="code"]').textContent = [
  '// 部室ウォークスルーのメインループ（抜粋）',
  'function animate() {',
  '  requestAnimationFrame(animate);',
  '  const dt = Math.min(clock.getDelta(), 0.05);',
  '  updatePlayer(dt);',
  '  updateCamera(dt);',
  '  renderer.render(scene, camera);',
  '}'
].join(String.fromCharCode(10));
screenFrame.appendChild(screenEl);

// 画面の下に出す操作バー（通常の UI として表示）
const monitorBar = createElement('div', 'monitor-bar center-x');
monitorBar.innerHTML = `
      <button data-tab="site">部のサイト</button>
      <button data-tab="code">コード</button>
      <button data-tab="desktop">デスクトップ</button>
      <button data-newtab>モニター内で新しいタブ</button>
      <button data-fullscreen>全画面</button>
      <button data-close>戻る [ESC]</button>`;
document.body.appendChild(monitorBar);
['pointerdown', 'wheel', 'touchstart'].forEach((ev) => {
  monitorBar.addEventListener(ev, (e) => e.stopPropagation());
  screenEl.addEventListener(ev, (e) => e.stopPropagation());
});
function setMonitorTab(tab) {
  screenEl.querySelectorAll('[data-pane]').forEach((el) => {
    // サイトとデスクトップは縦並び（flex）の枠なので、block にすると中身の高さが0になる
    el.style.display = el.dataset.pane === tab ? (tab === 'code' ? 'block' : 'flex') : 'none';
  });
  monitorBar.querySelectorAll('[data-tab]').forEach((b) => {
    b.style.background = b.dataset.tab === tab ? '#2563eb' : '#334155';
  });
  // サイトは表示したときに初めて読み込む
  if (tab === 'site' && browserTabs.length === 0) openBrowserTab(SITE_URL);
}

// ------------------------------------------
// モニター内の小さなブラウザ（タブ・アドレス欄）
// ------------------------------------------
const browserTabsEl = screenEl.querySelector('[data-browser-tabs]');
const browserViewsEl = screenEl.querySelector('[data-browser-views]');
const addressForm = screenEl.querySelector('[data-browser-address]');
const browserTabs = []; // { frame, url, title }
let activeBrowserTab = null;
function normalizeUrl(text) {
  const t = text.trim();
  if (!t) return null;
  if (/^https?:\/\//i.test(t)) return t;
  return `https://${t}`;
}
function renderBrowserTabs() {
  browserTabsEl.innerHTML = '';
  browserTabs.forEach((tab) => {
    const el = createElement('div', tab === activeBrowserTab ? 'browser-tab is-active' : 'browser-tab');
    const label = createElement('span', 'browser-tab-title', { textContent: tab.title || tab.url });
    const close = createElement('span', 'browser-tab-close', { textContent: '×' });
    close.addEventListener('click', (e) => {
      e.stopPropagation();
      closeBrowserTab(tab);
    });
    el.append(label, close);
    el.addEventListener('click', () => activateBrowserTab(tab));
    browserTabsEl.appendChild(el);
  });
  const plus = createElement('div', 'browser-tab-new', { textContent: '＋', title: '新しいタブ' });
  plus.addEventListener('click', () => openBrowserTab(SITE_URL));
  browserTabsEl.appendChild(plus);
}
function activateBrowserTab(tab) {
  activeBrowserTab = tab;
  browserTabs.forEach((t) => {
    t.frame.style.display = t === tab ? 'block' : 'none';
  });
  addressForm.url.value = tab ? tab.url : '';
  renderBrowserTabs();
}
// 同じドメインのページなら、別タブで開くリンクと window.open をモニター内のタブへ振り向ける。
// 別ドメインのページはブラウザの制限で中身に触れられないため、そのまま（別タブで開く）
function hookFrame(tab) {
  try {
    const win = tab.frame.contentWindow;
    const doc = tab.frame.contentDocument;
    if (!win || !doc) return;
    tab.url = win.location.href;
    tab.title = doc.title || tab.url;
    win.open = (url) => {
      if (url) openBrowserTab(new URL(url, win.location.href).href);
      return null;
    };
    doc.addEventListener(
      'click',
      (e) => {
        const a = e.target.closest && e.target.closest('a[href]');
        if (a && (a.target === '_blank' || e.ctrlKey || e.metaKey || e.button === 1)) {
          e.preventDefault();
          openBrowserTab(a.href);
        }
      },
      true
    );
  } catch (e) {
    // 別ドメイン
  }
  if (tab === activeBrowserTab) addressForm.url.value = tab.url;
  renderBrowserTabs();
}
function openBrowserTab(url) {
  const frame = createElement('iframe', 'browser-frame');
  frame.setAttribute('referrerpolicy', 'no-referrer');
  // サイト内の動画などが使う全画面表示を許可する
  frame.setAttribute('allow', 'fullscreen');
  frame.setAttribute('allowfullscreen', '');
  // ブラウザゲームがマウスを固定（ポインターロック）できるよう許可する
  frame.setAttribute('sandbox', 'allow-scripts allow-same-origin allow-popups allow-forms allow-pointer-lock');
  const tab = { frame, url, title: '' };
  frame.addEventListener('load', () => hookFrame(tab));
  frame.src = url;
  browserViewsEl.appendChild(frame);
  browserTabs.push(tab);
  activateBrowserTab(tab);
}
function closeBrowserTab(tab) {
  const i = browserTabs.indexOf(tab);
  if (i < 0) return;
  tab.frame.remove();
  browserTabs.splice(i, 1);
  activateBrowserTab(browserTabs[Math.min(i, browserTabs.length - 1)] || null);
}
// サイト側から「この URL を新しいタブで開きたい」と知らされたら、モニター内のタブで開く。
// 別ドメインのページの中身には触れられないため、サイト側に送信用のスクリプトを入れてもらう方式にしている
// （送信側のスクリプトは README を参照）
window.addEventListener('message', (e) => {
  const data = e.data;
  if (!data || data.type !== 'clubroom:open' || typeof data.url !== 'string') return;
  if (!browserTabs.some((t) => t.frame.contentWindow === e.source)) return; // モニター内のページからだけ受け付ける
  try {
    const url = new URL(data.url, e.origin).href;
    if (!/^https?:/i.test(url)) return;
    openBrowserTab(url);
  } catch (err) {}
});
addressForm.addEventListener('submit', (e) => {
  e.preventDefault();
  const url = normalizeUrl(addressForm.url.value);
  if (!url) return;
  if (!activeBrowserTab) {
    openBrowserTab(url);
    return;
  }
  activeBrowserTab.url = url;
  activeBrowserTab.title = '';
  activeBrowserTab.frame.src = url;
  renderBrowserTabs();
});
screenEl.querySelector('[data-browser-reload]').addEventListener('click', () => {
  if (activeBrowserTab) activeBrowserTab.frame.src = activeBrowserTab.frame.src;
});
// アドレス欄の入力中は、部屋の操作キー（WASD・E など）を反応させない
screenEl.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') e.stopPropagation();
});
screenEl.addEventListener('keyup', (e) => e.stopPropagation());
monitorBar
  .querySelectorAll('[data-tab]')
  .forEach((b) => b.addEventListener('click', () => setMonitorTab(b.dataset.tab)));
monitorBar.querySelector('[data-close]').addEventListener('click', () => closeMonitor());
// 全画面: タブとアドレス欄を隠し、ページをモニター画面いっぱいに表示する
let monitorFullscreen = false;
const fullscreenBtn = monitorBar.querySelector('[data-fullscreen]');
function setMonitorFullscreen(on) {
  monitorFullscreen = on;
  fullscreenBtn.textContent = on ? '全画面を終了' : '全画面';
  fullscreenBtn.style.background = on ? '#2563eb' : '#334155';
  browserTabsEl.style.display = on ? 'none' : 'flex';
  addressForm.style.display = on ? 'none' : 'flex';
  if (on) {
    // 入力がページ側へ移ると ESC がこちらに届かない。ブラウザの全画面表示は ESC で必ず解除されるため、
    // ページ全体を全画面にしておき、その解除をきっかけに元へ戻す
    // Keyboard Lock API に対応したブラウザ（Chrome・Edge）では ESC を確保し、短押しはページ（ゲーム）へ渡す。
    // この状態では ESC の長押しだけが全画面の解除になる
    const canLockEsc = !!(navigator.keyboard && navigator.keyboard.lock);
    const req = document.documentElement.requestFullscreen
      ? document.documentElement.requestFullscreen()
      : Promise.reject(new Error('fullscreen unsupported'));
    req.then(() => (canLockEsc ? navigator.keyboard.lock(['Escape']) : null)).catch(() => {});
    // マウスとキーボードの入力をページ（ゲームなど）へ移す
    if (activeBrowserTab) activeBrowserTab.frame.focus();
    showToast(
      canLockEsc
        ? '全画面中は入力がモニター内のページに入ります。ESC を長押しすると戻ります'
        : '全画面中は入力がモニター内のページに入ります。ESC で戻ります',
      4500
    );
  } else {
    if (navigator.keyboard && navigator.keyboard.unlock) navigator.keyboard.unlock();
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
    window.focus();
  }
}
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement && monitorFullscreen) setMonitorFullscreen(false);
});
fullscreenBtn.addEventListener('click', () => setMonitorFullscreen(!monitorFullscreen));
monitorBar.querySelector('[data-newtab]').addEventListener('click', () => {
  setMonitorTab('site');
  openBrowserTab(SITE_URL);
});

// カメラの移動先（画面の正面）
const monitorView = {
  screen: null,
  camPos: new THREE.Vector3(),
  target: new THREE.Vector3(),
  quat: new THREE.Quaternion(),
  size: [1, 1]
};
const tmpCorner = new THREE.Vector3();
const tmpScreenQuat = new THREE.Quaternion();
const tmpScreenNormal = new THREE.Vector3();
function openMonitor() {
  if (!sitState.active) return;
  // 座っている椅子に一番近い画面を使う
  const seatPos = new THREE.Vector3(sitState.seat.x, 1, sitState.seat.wz);
  let best = null;
  let bestD = Infinity;
  const wp = new THREE.Vector3();
  for (const scr of monitorScreens) {
    scr.getWorldPosition(wp);
    const d = wp.distanceTo(seatPos);
    if (d < bestD) {
      bestD = d;
      best = scr;
    }
  }
  if (!best) return;
  if (document.pointerLockElement) document.exitPointerLock();
  const [sw, sh] = best.userData.screenSize;
  best.getWorldPosition(monitorView.target);
  best.getWorldQuaternion(tmpScreenQuat);
  tmpScreenNormal.set(0, 0, 1).applyQuaternion(tmpScreenQuat);
  // 画面の縦横比に合わせた解像度で中身を作る
  screenEl.style.height = `${Math.round((SCREEN_PX_W * sh) / sw)}px`;
  monitorView.size = [sw, sh];
  monitorView.quat.copy(tmpScreenQuat);
  screenFrame.style.display = 'block';
  screenFrame.style.opacity = '0';
  // 画面の高さが視野の約8割になる距離まで寄る
  const halfV = THREE.MathUtils.degToRad(camera.fov / 2);
  const distV = sh / 2 / Math.tan(halfV) / 0.8;
  const halfH = Math.atan(Math.tan(halfV) * camera.aspect);
  const distH = sw / 2 / Math.tan(halfH) / 0.9;
  monitorView.camPos.copy(monitorView.target).addScaledVector(tmpScreenNormal, Math.max(distV, distH));
  monitorView.screen = best;
  hideLiveScreen();
  monitorOpen = true;
  uiModal = true;
  monitorBar.style.display = 'flex';
  if (currentAvatarRoot) currentAvatarRoot.visible = false;
  hideInspect();
  setMonitorTab('site');
}
function closeMonitor() {
  if (monitorFullscreen) setMonitorFullscreen(false);
  monitorOpen = false;
  uiModal = photoMode;
  monitorBar.style.display = 'none';
  showLiveScreen(monitorView.screen);
  if (currentAvatarRoot) currentAvatarRoot.visible = viewMode !== VIEW.FIRST;
}
// ------------------------------------------
// モニターから離れても、最後に見ていたページをその画面に表示し続ける。
// 別サイトのページは画像として取り出せないため、ページの要素をそのまま 3D の画面の位置へ射影変換して
// キャンバスの後ろに置き、画面のメッシュは透明な「穴」にして後ろを見せる（手前の物体は正しく画面を隠す）
// ------------------------------------------
const SCREEN_HOLE = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, blending: THREE.NoBlending });
const live = { screen: null, material: null, size: [1, 1] };
function showLiveScreen(screen) {
  if (!screen) {
    screenFrame.style.display = 'none';
    return;
  }
  live.screen = screen;
  live.material = screen.material;
  live.size = screen.userData.screenSize;
  screen.material = SCREEN_HOLE;
  screenFrame.classList.add('is-live');
  screenFrame.style.opacity = '1';
  screenFrame.style.pointerEvents = 'none';
}
function hideLiveScreen() {
  if (live.screen) live.screen.material = live.material;
  live.screen = null;
  screenFrame.classList.remove('is-live');
}
// 要素の4隅（左上・右上・右下・左下）を画面上の4点へ写す射影変換を、CSS の matrix3d で表す
function quadTransform(w, h, p) {
  const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p;
  const dx3 = x0 - x1 + x2 - x3;
  const dy3 = y0 - y1 + y2 - y3;
  let g = 0;
  let k = 0;
  if (Math.abs(dx3) > 1e-9 || Math.abs(dy3) > 1e-9) {
    const dx1 = x1 - x2;
    const dx2 = x3 - x2;
    const dy1 = y1 - y2;
    const dy2 = y3 - y2;
    const det = dx1 * dy2 - dx2 * dy1;
    g = (dx3 * dy2 - dx2 * dy3) / det;
    k = (dx1 * dy3 - dx3 * dy1) / det;
  }
  const a = (x1 - x0 + g * x1) / w;
  const b = (x3 - x0 + k * x3) / h;
  const d = (y1 - y0 + g * y1) / w;
  const e = (y3 - y0 + k * y3) / h;
  return `matrix3d(${a},${d},0,${g / w},${b},${e},0,${k / h},0,0,1,0,${x0},${y0},0,1)`;
}
const liveTmp = {
  q: new THREE.Quaternion(),
  center: new THREE.Vector3(),
  v: new THREE.Vector3(),
  view: new THREE.Vector3()
};
function projectLiveScreen() {
  const scr = live.screen;
  if (!scr) return;
  const [sw, sh] = live.size;
  scr.getWorldPosition(liveTmp.center);
  scr.getWorldQuaternion(liveTmp.q);
  // 画面の裏側から見ているときと、画面の一部がカメラの後ろにあるときは表示しない
  liveTmp.v.set(0, 0, 1).applyQuaternion(liveTmp.q);
  const facing = liveTmp.view.copy(camera.position).sub(liveTmp.center).dot(liveTmp.v) > 0;
  const pts = [];
  for (const [cx, cy] of [
    [-1, 1],
    [1, 1],
    [1, -1],
    [-1, -1]
  ]) {
    const v = liveTmp.v
      .set((cx * sw) / 2, (cy * sh) / 2, 0)
      .applyQuaternion(liveTmp.q)
      .add(liveTmp.center);
    if (v.clone().applyMatrix4(camera.matrixWorldInverse).z > -camera.near) {
      screenFrame.style.visibility = 'hidden';
      return;
    }
    v.project(camera);
    pts.push([((v.x + 1) / 2) * window.innerWidth, ((1 - v.y) / 2) * window.innerHeight]);
  }
  screenFrame.style.visibility = facing ? 'visible' : 'hidden';
  screenFrame.style.transform = quadTransform(screenEl.offsetWidth, screenEl.offsetHeight, pts);
}

// 開いている間は、カメラを画面の正面へ滑らかに寄せる
function updateMonitorCamera(dt) {
  const k = 1 - Math.exp(-8 * dt);
  camera.position.lerp(monitorView.camPos, k);
  camera.lookAt(monitorView.target);
}
// 3D の画面の4隅を画面座標へ変換し、その外接長方形に中身を重ねる
function placeScreenFrame() {
  const [sw, sh] = monitorView.size;
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const [cx, cy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1]
  ]) {
    tmpCorner
      .set((cx * sw) / 2, (cy * sh) / 2, 0)
      .applyQuaternion(monitorView.quat)
      .add(monitorView.target)
      .project(camera);
    const x = ((tmpCorner.x + 1) / 2) * window.innerWidth;
    const y = ((1 - tmpCorner.y) / 2) * window.innerHeight;
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  const scale = (maxX - minX) / SCREEN_PX_W;
  screenFrame.style.transform = `translate(${minX}px, ${minY}px) scale(${scale}, ${(maxY - minY) / ((SCREEN_PX_W * sh) / sw)})`;
  // カメラが寄り切ってから表示する（移動中は 3D の画面と形がずれるため）
  const settled = camera.position.distanceTo(monitorView.camPos) < 0.01;
  screenFrame.style.opacity = settled ? '1' : '0';
  screenFrame.style.pointerEvents = settled ? 'auto' : 'none';
}

// ==========================================
// 9. 写真モード（[P]: UI を隠して撮影し、PNG で保存）
// ==========================================
let photoMode = false;
let photoLift = 0; // 写真モードでカメラを上下に動かした量（m）
let frameDt = 1 / 60; // 直前のフレームの経過時間（秒）
const photoShift = new THREE.Vector3(); // 写真モードでアバターを置いたままカメラを水平に動かした量
function movePhotoCamera(forward, right) {
  if (!forward && !right) return;
  const dt = frameDt;
  const sign = viewMode === VIEW.SECOND ? -1 : 1;
  const f = Math.sin(camYaw) * sign;
  const g = Math.cos(camYaw) * sign;
  photoShift.x += (f * forward - g * right) * 1.2 * dt;
  photoShift.z += (g * forward + f * right) * 1.2 * dt;
  // 部屋の中にとどめる
  const p = playerGroup.position;
  photoShift.x = THREE.MathUtils.clamp(photoShift.x, -halfW + 0.15 - p.x, halfW - 0.15 - p.x);
  photoShift.z = THREE.MathUtils.clamp(photoShift.z, worldMinZ + 0.15 - p.z, worldMaxZ - 0.15 - p.z);
}
const PHOTO_LIFT_SPEED = 0.9;
const photoBar = createElement('div', 'center-x', { id: 'photo-bar' });
const shutterBtn = createElement('button', 'is-primary', { textContent: '撮影' });
const photoExitBtn = createElement('button', '', { textContent: '終了（P）' });
// 移動キーで動かす対象（カメラ／本人）の切り替え
const photoMoveBtn = createElement('button');
let photoMovesAvatar = false;
function renderPhotoMoveBtn() {
  photoMoveBtn.textContent = photoMovesAvatar ? '移動: 本人' : '移動: カメラ（Alt で本人）';
}
function togglePhotoMoveTarget() {
  if (!photoMode) return;
  photoMovesAvatar = !photoMovesAvatar;
  renderPhotoMoveBtn();
}
renderPhotoMoveBtn();
photoMoveBtn.addEventListener('click', togglePhotoMoveTarget);
photoBar.append(shutterBtn, photoMoveBtn, photoExitBtn);
document.body.appendChild(photoBar);
['pointerdown', 'touchstart'].forEach((ev) => photoBar.addEventListener(ev, (e) => e.stopPropagation()));
function togglePhotoMode() {
  if (monitorOpen) return;
  photoMode = !photoMode;
  uiModal = photoMode;
  photoLift = 0;
  photoShift.set(0, 0, 0);
  photoMovesAvatar = false;
  renderPhotoMoveBtn();
  document.body.classList.toggle('photo-mode', photoMode);
  photoBar.style.display = photoMode ? 'flex' : 'none';
  if (photoMode) hideInspect();
}
function takePhoto() {
  // 描画直後に読み出せば preserveDrawingBuffer なしでも画像を取得できる
  renderer.render(scene, camera);
  renderer.domElement.toBlob((blob) => {
    if (!blob) return;
    const d = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `clubroom-${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}.png`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    showToast('写真を保存しました');
  }, 'image/png');
}
shutterBtn.addEventListener('click', takePhoto);
photoExitBtn.addEventListener('click', togglePhotoMode);
document.getElementById('btn-photo').addEventListener('click', togglePhotoMode);

// ==========================================
// 10. アクションメニュー（[R]: VRChat のような円形メニュー）
// マウスを動かした方向の項目が選ばれ、クリックで決定する。数字キーでも選べる。
// 中央（または右クリック・Esc・Backspace）で1つ前の階層へ戻り、最上位では閉じる
// ==========================================
const RADIAL_DEADZONE = 40; // 中央からこの距離（px）までは何も選ばない
const RADIAL_RADIUS = 150;
const radial = { open: false, relock: false, path: [], items: [], hover: -1, cursor: { x: 0, y: 0 } };
const radialEl = createElement('div', 'hidden', { id: 'radial-menu' });
const radialHighlight = createElement('div', 'radial-highlight');
const radialItemsEl = createElement('div', 'radial-items');
const radialCenter = createElement('button', 'radial-center');
const radialCursor = createElement('div', 'radial-cursor');
radialEl.append(radialHighlight, radialItemsEl, radialCenter, radialCursor);
document.body.appendChild(radialEl);

// 階層ごとの項目。children は開くたびに作る（アバターや状態で中身が変わるため）
const RADIAL_ROOT = {
  label: 'メニュー',
  children: () => [
    { label: '表情', icon: 'face-smile', children: expressionItems },
    { label: 'エモート', icon: 'hand', children: emoteItems },
    { label: '速度', icon: 'person-running', children: speedItems },
    { label: '視点', icon: 'video', children: viewItems },
    { label: 'その他', icon: 'gear', children: otherItems }
  ]
};
// メニューのアイコン（Font Awesome の名前から fa- を除いたもの）
const EXPRESSION_ICONS = {
  joy: 'face-laugh-beam',
  angry: 'face-angry',
  sad: 'face-sad-tear',
  surprised: 'face-surprise',
  wink: 'face-grin-wink',
  blink: 'face-tired',
  jito: 'face-rolling-eyes'
};
const SPEED_ICONS = [
  'person-walking',
  'person-walking',
  'person-walking-arrow-right',
  'person-running',
  'person-running'
];
const VIEW_ICONS = { [VIEW.FIRST]: 'eye', [VIEW.SECOND]: 'user', [VIEW.THIRD]: 'street-view' };
function expressionItems() {
  const active = getActiveExpression();
  const list = availableExpressions().map(({ id, label }) => ({
    label,
    icon: EXPRESSION_ICONS[id],
    active: id === active,
    run: () => setExpression(id)
  }));
  if (list.length === 0) return [{ label: '表情がありません', disabled: true }];
  if (active) list.push({ label: '元に戻す', icon: 'rotate-left', run: () => setExpression(active) });
  return list;
}
function emoteItems() {
  return Object.entries(EMOTES).map(([id, e]) => ({
    label: e.label,
    icon: e.icon,
    active: emoteState.id === id,
    run: () => playEmote(id)
  }));
}
function speedItems() {
  return SPEED_LEVELS.map((level, i) => ({
    label: level.label,
    icon: SPEED_ICONS[i],
    active: speedLevel === i,
    run: () => setSpeedLevel(i)
  }));
}
function viewItems() {
  return [
    ...[VIEW.FIRST, VIEW.SECOND, VIEW.THIRD].map((mode) => ({
      label: VIEW_LABELS[mode],
      icon: VIEW_ICONS[mode],
      active: viewMode === mode,
      run: () => setViewMode(mode)
    })),
    { label: '写真モード', icon: 'camera', run: togglePhotoMode }
  ];
}
function otherItems() {
  return [
    // メニューからはその場の床に座る（椅子には [C] か [E] で座る）
    {
      label: sitState.active ? '立つ' : '座る',
      icon: 'chair',
      run: () => (sitState.active ? standUp() : sitOnFloor())
    },
    { label: '顔の向き連動', icon: 'face-smile-beam', active: headLookEnabled, run: toggleHeadLook },
    { label: '透け眉', icon: 'eye', active: browOverlayEnabled, run: toggleBrowOverlay },
    { label: '操作ガイド', icon: 'circle-question', run: () => helpCard.classList.toggle('hidden') },
    { label: 'アイテムをリセット', icon: 'box-open', run: resetCollectibles },
    { label: 'PCを分解する', icon: 'screwdriver-wrench', run: resetPcBuild }
  ];
}

function radialLevel() {
  return radial.path[radial.path.length - 1];
}
function renderRadial() {
  const level = radialLevel();
  radial.items = level.children();
  radial.hover = -1;
  const span = 360 / radial.items.length;
  radialItemsEl.replaceChildren(
    ...radial.items.map((item, i) => {
      // 上を0°として時計回りに並べる
      const rad = i * span * DEG;
      const el = createElement('button', 'radial-item', {
        innerHTML: `<i class="radial-icon fa-solid fa-${item.icon || 'circle'}" aria-hidden="true"></i><span>${item.label}</span><kbd class="key-cap">${i + 1}</kbd>`
      });
      el.classList.toggle('is-active', Boolean(item.active));
      el.classList.toggle('is-disabled', Boolean(item.disabled));
      el.style.left = `${50 + 34 * Math.sin(rad)}%`;
      el.style.top = `${50 - 34 * Math.cos(rad)}%`;
      el.addEventListener('pointerenter', () => setRadialHover(i));
      el.addEventListener('click', (e) => {
        e.stopPropagation();
        chooseRadialItem(i);
      });
      return el;
    })
  );
  radialCenter.textContent = radial.path.length > 1 ? '戻る' : '閉じる';
  radialCenter.title = level.label;
  setRadialHover(-1);
}
function setRadialHover(i) {
  radial.hover = i;
  [...radialItemsEl.children].forEach((el, j) => el.classList.toggle('is-hover', j === i));
  radialHighlight.style.display = i < 0 ? 'none' : 'block';
  if (i < 0) return;
  const span = 360 / radial.items.length;
  radialHighlight.style.setProperty('--from', `${i * span - span / 2}deg`);
  radialHighlight.style.setProperty('--span', `${span}deg`);
}

// 開いている間はポインターロックを外す（Esc でロック解除ではなくメニューの「戻る」になるように）。
// 閉じるときに元の状態へ戻す
function openRadialMenu() {
  if (photoMode || monitorOpen) return;
  radial.relock = document.pointerLockElement === renderer.domElement;
  if (radial.relock) document.exitPointerLock();
  radial.open = true;
  radial.path = [RADIAL_ROOT];
  radial.cursor = { x: 0, y: 0 };
  radialCursor.style.transform = 'translate(-50%, -50%)';
  renderRadial();
  radialEl.classList.remove('hidden');
}
function closeRadialMenu() {
  radial.open = false;
  radialEl.classList.add('hidden');
  if (radial.relock && renderer.domElement.requestPointerLock) {
    const req = renderer.domElement.requestPointerLock();
    if (req && req.catch) req.catch(() => {});
  }
  radial.relock = false;
}
function toggleRadialMenu() {
  if (radial.open) closeRadialMenu();
  else openRadialMenu();
}
function radialBack() {
  if (radial.path.length <= 1) return closeRadialMenu();
  radial.path.pop();
  renderRadial();
}
function chooseRadialItem(i) {
  const item = radial.items[i];
  if (!item || item.disabled) return;
  if (item.children) {
    radial.path.push(item);
    radial.cursor = { x: 0, y: 0 };
    renderRadial();
    return;
  }
  closeRadialMenu();
  item.run();
}

// メニューの中心からのマウスの方向で、選ぶ項目を決める
function moveRadialCursor(e) {
  if (e.pointerType !== 'mouse') return;
  const rect = radialItemsEl.getBoundingClientRect();
  radial.cursor.x = e.clientX - (rect.left + rect.width / 2);
  radial.cursor.y = e.clientY - (rect.top + rect.height / 2);
  const len = Math.hypot(radial.cursor.x, radial.cursor.y);
  if (len > RADIAL_RADIUS) {
    radial.cursor.x *= RADIAL_RADIUS / len;
    radial.cursor.y *= RADIAL_RADIUS / len;
  }
  radialCursor.style.transform = `translate(calc(-50% + ${radial.cursor.x}px), calc(-50% + ${radial.cursor.y}px))`;
  if (len < RADIAL_DEADZONE) return setRadialHover(-1);
  const angle = (Math.atan2(radial.cursor.x, -radial.cursor.y) / DEG + 360) % 360;
  const span = 360 / radial.items.length;
  setRadialHover(Math.round(angle / span) % radial.items.length);
}

// 項目の上でなくても、選んでいる方向の項目をクリックで決定する
radialEl.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.target.closest('.radial-item, .radial-center')) return;
  e.preventDefault();
  if (radial.hover >= 0) chooseRadialItem(radial.hover);
  else closeRadialMenu();
});
radialEl.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  radialBack();
});
radialCenter.addEventListener('click', (e) => {
  e.stopPropagation();
  radialBack();
});
['pointerdown', 'touchstart'].forEach((ev) => radialEl.addEventListener(ev, (e) => e.stopPropagation()));
document.getElementById('btn-action-menu').addEventListener('click', toggleRadialMenu);

// 開いている間は、数字キーで項目を選び、Backspace で戻る（視点切替の数字キーより先に処理する）
window.addEventListener(
  'keydown',
  (e) => {
    if (e.repeat || !radial.open) return;
    if (e.code === 'Backspace') {
      e.stopImmediatePropagation();
      radialBack();
      return;
    }
    const match = /^Digit([1-9])$/.exec(e.code);
    if (!match) return;
    e.stopImmediatePropagation();
    chooseRadialItem(Number(match[1]) - 1);
  },
  true
);

// ==========================================
// 11. PC の組み立て（部屋の中央、3連モニターの席の横の床。[E] でパーツを1つずつ取り付け、最後に電源を入れる）
// ==========================================
const pcBuild = createPcBuild({ sfx: playSfx });
// 部屋の中央の通路に、ケースを奥、マットを入口側へ向けて置く。3連モニターの席に座ったままでも手が届く
pcBuild.group.position.set(0.1, 0, toWorldZ(-0.95));
pcBuild.group.rotation.y = 0;
scene.add(pcBuild.group);
pcBuild.group.updateMatrixWorld(true);
{
  const { minX, maxX, minZ, maxZ } = pcBuild.footprint;
  const a = pcBuild.group.localToWorld(new THREE.Vector3(minX, 0, minZ));
  const b = pcBuild.group.localToWorld(new THREE.Vector3(maxX, 0, maxZ));
  colliders.push({
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minZ: Math.min(a.z, b.z),
    maxZ: Math.max(a.z, b.z)
  });
}
// 作業する位置（マットの手前）と、操作できる範囲の中心
const pcWorkSpot = pcBuild.group.localToWorld(new THREE.Vector3(0, 0, 0.95));
const pcStationPos = pcBuild.group.localToWorld(new THREE.Vector3(0, 0, 0.45));
const pcStation = { x: pcStationPos.x, wz: pcStationPos.z };
// phase: none / walk（作業位置へ歩く）/ work（取り付け中）
const buildState = { phase: 'none', job: null };

function startBuildStep() {
  if (pcBuild.busy || buildState.phase !== 'none') return;
  // 1人称と座っているときは、歩いて近づく動きを省き、その場で始める
  if (viewMode === VIEW.FIRST || sitState.active) {
    beginBuildWork();
    return;
  }
  buildState.phase = 'walk';
}
// 右肩（または左肩）から、指定した位置への向き（アバター基準）
const buildTmp = { shoulder: new THREE.Vector3(), target: new THREE.Vector3(), q: new THREE.Quaternion() };
function reachDirTo(worldPos, side, sideOffset = 0) {
  const rig = riggedBones || defaultAvatarParts;
  const upper = rig && rig[`${side}UpperArm`];
  if (!upper) return [0, -0.5, 1];
  upper.bone.getWorldPosition(buildTmp.shoulder);
  playerGroup.getWorldQuaternion(buildTmp.q).invert();
  const d = buildTmp.target.copy(worldPos).sub(buildTmp.shoulder).applyQuaternion(buildTmp.q);
  d.x += sideOffset;
  return [d.x, d.y, d.z];
}
function beginBuildWork() {
  const job = pcBuild.start();
  if (!job) return;
  buildState.phase = 'work';
  buildState.job = job;
  actionShown = null;
  const targetPos = new THREE.Vector3();
  const stationPos = pcBuild.group.getWorldPosition(new THREE.Vector3());
  // 手を伸ばしてパーツを掴み、運んで差し込むまで、手はパーツを追いかける。
  // 床に近いほど深くしゃがむ。大きなパーツは両手で持つ
  playEmote('build', {
    duration: job.duration,
    face: { x: stationPos.x, z: stationPos.z },
    aim: (t) => {
      // ドライバーを使う間は、右手で柄を握ってねじの上へ運ぶ
      if (job.tool && t > job.tool.from && t < job.tool.to) {
        job.tool.object.localToWorld(targetPos.set(0, 0, 0.12));
        const dir = reachDirTo(targetPos, 'right', 0.02);
        return { rightUpper: dir, rightLower: dir, rightPalm: [0, -1, 0.3] };
      }
      job.target.getWorldPosition(targetPos);
      const hold = job.kind === 'power' ? t < job.pressAt + 0.3 : t < job.releaseAt;
      if (!hold) return {};
      const pose = {
        rightUpper: reachDirTo(targetPos, 'right', 0.04),
        rightLower: reachDirTo(targetPos, 'right', 0.04),
        rightPalm: [0, -1, 0.3]
      };
      if (job.twoHands) {
        pose.leftUpper = reachDirTo(targetPos, 'left', -0.04);
        pose.leftLower = pose.leftUpper;
        pose.leftPalm = [0, -1, 0.3];
      }
      return pose;
    },
    body: () => {
      job.target.getWorldPosition(targetPos);
      const low = THREE.MathUtils.clamp((0.75 - targetPos.y) / 0.7, 0, 1);
      return { lean: 12 + 28 * low, crouch: 0.6 * low };
    },
    grip: (t) =>
      (job.kind === 'part' && t > job.grabAt - 0.05 && t < job.releaseAt) ||
      (job.tool && t > job.tool.from && t < job.tool.to)
        ? 1
        : 0,
    hand: job.kind === 'power' ? 'point' : undefined
  });
}
function updateBuild(dt, wantsToMove) {
  if (buildState.phase === 'walk') {
    // 移動の入力があればやめる
    if (wantsToMove) {
      buildState.phase = 'none';
      return false;
    }
    const dx = pcWorkSpot.x - playerGroup.position.x;
    const dz = pcWorkSpot.z - playerGroup.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.04) {
      beginBuildWork();
      return false;
    }
    const step = Math.min(dist, WALK_SPEED * 0.7 * dt);
    playerGroup.position.x += (dx / dist) * step;
    playerGroup.position.z += (dz / dist) * step;
    playerGroup.rotation.y += wrapAngle(Math.atan2(dx, dz) - playerGroup.rotation.y) * Math.min(1, dt * 12);
    advanceGait(dt, WALK_SPEED * 0.7);
    return true;
  }
  const result = pcBuild.update(dt, clock.elapsedTime);
  if (result) {
    buildState.phase = 'none';
    buildState.job = null;
    actionShown = null;
    if (result.done) showToast(`${result.done}を取り付けました（${result.index}/${result.total}）`);
    if (result.done && result.index === result.total) showToast('組み立て完了。電源ボタンを押して起動しましょう');
    if (result.power && !buildState.celebrated) {
      buildState.celebrated = true;
      showAchievement(
        'computer',
        '自作PCが完成しました',
        'CPU・メモリ・SSD・クーラー・グラボ・電源を組み込み、起動に成功'
      );
    } else if (result.power !== undefined) showToast(result.power ? 'PCが起動しました' : 'PCの電源を切りました');
  }
  return false;
}
function resetPcBuild() {
  if (pcBuild.busy) return;
  pcBuild.reset();
  buildState.phase = 'none';
  buildState.celebrated = false;
  actionShown = null;
  showToast('PCを分解して、パーツをマットに戻しました');
}

// ==========================================
// 12. メインループ
// ==========================================
const clock = new THREE.Clock();

function animate() {
  requestAnimationFrame(animate);
  const dt = Math.min(clock.getDelta(), 0.05);
  frameDt = dt;

  updateCrouchJump(dt);
  const isMoving = updatePlayerMovement(dt, readMoveInput());
  const walkingToSeat = updateSitting(dt, isMoving);
  updateCollectibles(clock.elapsedTime);
  updatePickups(dt);
  const walkingToPc = updateBuild(dt, isMoving);

  // 歩行・走行の振り幅は急に切り替えず、滑らかに増減させる
  const walking = sitState.active ? walkingToSeat : (isMoving && !jump.active) || walkingToPc;
  walkBlend = THREE.MathUtils.damp(walkBlend, walking ? 1 : 0, 10, dt);
  // 速度が小走り（約2.6 m/s）を超えたら走るフォームにする
  const speedNow = walking ? gaitSpeed : 0;
  runBlend = THREE.MathUtils.damp(runBlend, THREE.MathUtils.smoothstep(speedNow, 2.4, 2.9), 6, dt);
  sprintBlend = THREE.MathUtils.damp(sprintBlend, THREE.MathUtils.smoothstep(speedNow, 3.0, 4.2), 6, dt);
  applyBodyPose(walkCycle, walkBlend, runBlend, sprintBlend, sitState.blend);
  updateHeadLook(dt);
  updateExpression(dt);
  updateEmote(dt);
  if (currentVrm) currentVrm.update(dt);

  updateCamera(dt);
  updateWallCutaway(camera.position);
  updateBrowOverlays();
  renderer.render(scene, camera);
  if (monitorOpen) placeScreenFrame();
  else projectLiveScreen();
}

// 部屋の什器は動かないため、行列の毎フレーム再計算を止める
roomGroup.updateMatrixWorld(true);
roomGroup.traverse((obj) => {
  obj.matrixAutoUpdate = false;
});

// デバッグパネルはエモートなどを参照するため、すべての定義が終わってから作る
setupDebugPanel();
animate();
restoreAvatarSession();
