import * as THREE from 'three';
import { DEBUG } from './util.js';
import { renderer } from './scene.js';

// ==========================================
// デバッグ表示（URL に ?debug または #debug を付けると有効）
// ==========================================
const debugEntries = [];
export let debugTextArea = null;
export function setDebugTextArea(v) {
  return (debugTextArea = v);
}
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
export function buildDebugText() {
  const env = {
    userAgent: navigator.userAgent,
    viewport: `${window.innerWidth}x${window.innerHeight} @${window.devicePixelRatio}`,
    three: THREE.REVISION,
    maxAnisotropy: renderer.capabilities.getMaxAnisotropy()
  };
  return ['```json', JSON.stringify({ env, entries: debugEntries }, null, 2), '```'].join(String.fromCharCode(10));
}
// 貼り付けやすい要約（1材質1行）
export function buildDebugSummary() {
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
