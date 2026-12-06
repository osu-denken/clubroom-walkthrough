import * as THREE from 'three';
import { currentAvatarRoot, riggedBones } from '../avatar-loader.js';
import { createElement, showToast } from './util.js';
import { camera, renderer } from './scene.js';
import { EMOTES, debugPose, playEmote, updateDebugSkeleton } from './pose.js';

// ==========================================
// デバッグ表示（URL に ?debug または #debug を付けると有効）
// ==========================================
export const DEBUG = new URLSearchParams(location.search).has('debug') || location.hash === '#debug';
const debugEntries = [];
let debugTextArea = null;
let debugRefreshQueued = false;
export function debugLog(kind, data) {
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
export function setupDebugPanel() {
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
export function debugPickAvatar(e) {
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
