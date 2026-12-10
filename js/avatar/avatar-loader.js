import { readZipEntries, readUnityPackage } from '@metaroom/avatar/avatar-archive.js';
// アバターの読み込み（VRM / GLB / FBX / MMD / ZIP / UnityPackage）と、表示中のアバターの状態。
// 状態は export let で公開し、書き換えはこのモジュール内だけで行う
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from '@metaroom/avatar/vendor/FBXLoader.js'; // シェイプキーの生成を省ける改変版
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';
import { avatarContext } from '@metaroom/avatar/avatar-context.js';
import { setupNaturalPoseAndBones } from '@metaroom/avatar/avatar-bones.js';
import {
  AVATAR_HEIGHT,
  buildTexturePool,
  centerVrmHairSprings,
  collectAvatarParts,
  createDefaultAvatar,
  logAvatarMeshes,
  normalizeAvatarSize,
  prepareAvatarMeshes,
  recordHipHeight
} from '@metaroom/avatar/avatar-convert.js';
import {
  createAvatarTextures,
  guessMimeType,
  materialsOf,
  trackPendingLoads,
  waitForTextures
} from '@metaroom/avatar/avatar-textures.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import {
  applyBlendShapeDefaults,
  pruneMorphTargets,
  readUnityBlendShapeDefaults
} from '@metaroom/avatar/avatar-mesh.js';
import {
  collectExpressions,
  isExpressionMorph,
  setAutoBlinkEnabled,
  toggleAutoBlink as toggleAutoBlinkState
} from '@metaroom/avatar/avatar-expression-state.js';
import { annotateSharedVrm as annotateVrm, captureSharedRestPose } from '@metaroom/avatar/avatar-shared-rig.js';

// 分割したモジュールの公開関数は、これまでどおり avatar-loader.js からも読み込めるようにする
export { setupNaturalPoseAndBones } from '@metaroom/avatar/avatar-bones.js';
export {
  autoBlinkEnabled,
  availableExpressions,
  collectMorphTargets,
  getActiveExpression,
  getAutoBlinkEnabled,
  getFaceTrackingState,
  getLocalExpressionBindings,
  getLocalExpressionInput,
  setExpression,
  setFaceTrackingWeights
} from '@metaroom/avatar/avatar-expression-state.js';
export { annotateSharedPoseRig } from '@metaroom/avatar/avatar-shared-rig.js';

setAutoBlinkEnabled(loadPref('auto-blink', true));
export function toggleAutoBlink() {
  savePref('auto-blink', toggleAutoBlinkState());
}
// マルチプレイで送るアバターの複製に、表示中のアバターの情報を書き込む
export function annotateSharedVrm(source, target) {
  annotateVrm(source, target, { root: currentAvatarRoot, vrm: currentVrm, rig: riggedBones || defaultAvatarParts });
}

// script.js から受け取る共有オブジェクト
let scene, camera, renderer, playerGroup, debugLog, DEBUG, showToast;
export function initAvatarLoader(deps) {
  ({ scene, camera, renderer, playerGroup, debugLog, DEBUG, showToast } = deps);
  avatarContext.debugLog = debugLog;
  avatarContext.showToast = showToast;
  currentAvatarRoot = buildDefaultAvatar();
  playerGroup.add(currentAvatarRoot);
}

export let defaultAvatarParts = null;
function buildDefaultAvatar() {
  const { root, parts } = createDefaultAvatar();
  defaultAvatarParts = parts;
  return root;
}

let mountCount = 0; // 表示に成功したアバターの数（保管の判定に使う）

export let currentAvatarRoot = null;
const avatarSources = new WeakMap();
export function hasAvatarSource(root) {
  return avatarSources.has(root);
}
export async function avatarSourceIdentity(root) {
  const source = avatarSources.get(root);
  if (!source) return null;
  if (!source.hash)
    source.hash = (async () => {
      const rows = [];
      for (const item of source.entries) {
        const b = await crypto.subtle.digest('SHA-256', await item.blob.arrayBuffer());
        rows.push([
          item.path || item.name,
          item.guid || '',
          Array.from(new Uint8Array(b), (v) => v.toString(16).padStart(2, '0')).join('')
        ]);
      }
      rows.sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)));
      const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(rows)));
      return Array.from(new Uint8Array(digest), (v) => v.toString(16).padStart(2, '0')).join('');
    })();
  const visibility = [];
  root.traverse((o) => {
    if (o.isMesh) visibility.push(o.visible ? 1 : 0);
  });
  return (await source.hash) + ':' + visibility.join('') + ':' + clothTextureIndex;
}

export let currentVrm = null;
export let riggedBones = null;
export let browOverlays = [];
export let avatarHeight = 1.56;
let avatarParts = [];
let pendingAvatarPartSettings = null;
let loadedTexturePool = [];
let clothTextureIndex = 0;
let clothMaterialTargets = [];

// マルチプレイの共有で、パーツの表示状態を送るために使用する
export function avatarPartTargets() {
  return avatarParts.map((part) => part.target);
}
// 衣装テクスチャの切り替え候補と、現在選んでいる番号（マルチプレイの共有で使用する）
export function clothVariantTargets() {
  return clothMaterialTargets.map((t) => ({
    mat: t.mat,
    variants: t.variants.map((v) => v.dataUrl),
    index: t.index
  }));
}
export function clothVariantIndices() {
  return clothMaterialTargets.map((t) => t.index);
}
export function hiddenAvatarParts() {
  const hidden = [];
  avatarParts.forEach((part, index) => {
    if (!part.target.visible) hidden.push(index);
  });
  return hidden;
}
export function availableAvatarParts() {
  return avatarParts.map(({ target, label }, index) => ({ index, label, visible: target.visible }));
}

export function toggleAvatarPart(index) {
  const part = avatarParts[index];
  if (!part) return;
  part.target.visible = !part.target.visible;
  persistAvatarPartSettings().catch((e) => console.warn('アバターパーツ設定の保管に失敗しました', e));
}

const avatarNameLabel = document.getElementById('avatar-name-label');
const btnResetAvatar = document.getElementById('btn-reset-avatar');
const btnCycleClothTex = document.getElementById('btn-cycle-cloth-tex');

function clearCustomModel() {
  collectExpressions(null, null);
  if (currentVrm) {
    VRMUtils.deepDispose(currentVrm.scene);
    currentVrm = null;
  }
  if (currentAvatarRoot) {
    playerGroup.remove(currentAvatarRoot);
    // 前のアバターのジオメトリ・マテリアル・テクスチャを GPU から解放する
    currentAvatarRoot.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
      const mats = materialsOf(obj);
      mats.forEach((m) => {
        Object.values(m).forEach((v) => {
          if (v && v.isTexture) v.dispose();
        });
        m.dispose();
      });
    });
    currentAvatarRoot = null;
  }
  // 前のアバターの Blob URL だけを解放する（読み込み中の新しいアバター分は残す）
  textures.release();
  riggedBones = null;
  browOverlays = [];
  avatarParts = [];
  loadedTexturePool = [];
  clothMaterialTargets = [];
  clothTextureIndex = 0;
  btnCycleClothTex.classList.add('hidden');
}

btnResetAvatar.addEventListener('click', () => {
  if (isLoadingAvatar) return;
  textures.retire();
  clearCustomModel();
  currentAvatarRoot = buildDefaultAvatar();
  playerGroup.add(currentAvatarRoot);
  avatarHeight = 1.56;
  avatarNameLabel.textContent = '標準アバター';
  btnResetAvatar.classList.add('hidden');
  clearAvatarSession();
  showToast('標準アバターに戻しました');
});

// ==========================================
// 3. アバター読み込み（VRM / GLB / FBX / MMD / ZIP / UnityPackage）
// ==========================================
const textures = createAvatarTextures({
  anisotropy: () => renderer.capabilities.getMaxAnisotropy(),
  onError: (url) => debugLog('textureError', { url: url.slice(0, 60) })
});

// ==========================================
// 読み込んだアバターの保管（PWA は期限なし、通常ブラウザは最長24時間）
// ファイル本体は IndexedDB に置き、ブラウザ終了で消えるセッション Cookie を目印にする。
// 起動時に Cookie がなければブラウザが再起動されたとみなし、保管分を削除する
// ==========================================
const AVATAR_DB = 'clubroom-walkthrough';
const AVATAR_STORE = 'avatar';
const AVATAR_COOKIE = 'clubroom_avatar_session';
const AVATAR_MAX_AGE_MS = 24 * 60 * 60 * 1000;
let avatarSessionQueue = Promise.resolve();
function openAvatarDb() {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(AVATAR_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(AVATAR_STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function avatarDbRun(mode, fn) {
  const db = await openAvatarDb();
  try {
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(AVATAR_STORE, mode);
      const req = fn(tx.objectStore(AVATAR_STORE));
      tx.oncomplete = () => resolve(req ? req.result : undefined);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}
const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const avatarStorageKey = () => (isStandalone() ? 'pwa-current' : 'current');
const hasSessionCookie = () => document.cookie.split('; ').some((c) => c.startsWith(AVATAR_COOKIE + '='));
function serializeAvatarPartSettings() {
  return avatarParts.map(({ key, target }) => ({ key, visible: target.visible }));
}
function enqueueAvatarSessionWrite(write) {
  avatarSessionQueue = avatarSessionQueue.catch(() => {}).then(write);
  return avatarSessionQueue;
}
async function saveAvatarSession(fileEntries) {
  // 同じ名前・サイズ・GUID のファイルは1つにまとめる
  const seen = new Set();
  const entries = fileEntries
    .filter((f) => {
      const key = `${f.name}:${f.blob.size}:${f.guid}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .map((f) => ({ path: f.path, name: f.name, guid: f.guid, blob: f.blob }));
  const parts = serializeAvatarPartSettings();
  // Expires を付けないセッション Cookie（ブラウザを閉じると消える）
  if (!isStandalone()) document.cookie = `${AVATAR_COOKIE}=1; path=/; SameSite=Lax`;
  await enqueueAvatarSessionWrite(() =>
    avatarDbRun('readwrite', (st) => st.put({ savedAt: Date.now(), entries, parts }, avatarStorageKey()))
  );
}
function persistAvatarPartSettings() {
  if (!window.indexedDB || (!isStandalone() && !hasSessionCookie())) return Promise.resolve();
  const parts = serializeAvatarPartSettings();
  return enqueueAvatarSessionWrite(async () => {
    const saved = await avatarDbRun('readonly', (st) => st.get(avatarStorageKey()));
    if (!saved) return;
    await avatarDbRun('readwrite', (st) => st.put({ ...saved, parts }, avatarStorageKey()));
  });
}
function clearAvatarSession() {
  if (!isStandalone()) document.cookie = `${AVATAR_COOKIE}=; path=/; max-age=0`;
  const key = avatarStorageKey();
  enqueueAvatarSessionWrite(() => avatarDbRun('readwrite', (st) => st.delete(key))).catch(() => {});
}
export async function restoreAvatarSession() {
  try {
    if (!window.indexedDB) return;
    if (!isStandalone() && !hasSessionCookie()) {
      await avatarDbRun('readwrite', (st) => st.delete(avatarStorageKey()));
      return;
    }
    const saved = await avatarDbRun('readonly', (st) => st.get(avatarStorageKey()));
    if (!saved || !saved.entries || (!isStandalone() && Date.now() - saved.savedAt > AVATAR_MAX_AGE_MS)) {
      clearAvatarSession();
      return;
    }
    if (isLoadingAvatar) return;
    pendingAvatarPartSettings = Array.isArray(saved.parts) ? saved.parts : [];
    isLoadingAvatar = true;
    loadingUI.show();
    loadingUI.set('images', 0, '前回のアバターを復元しています');
    await nextFrame();
    try {
      await loadAvatarEntries(saved.entries, true);
    } finally {
      pendingAvatarPartSettings = null;
      isLoadingAvatar = false;
      loadingUI.hide();
    }
  } catch (e) {
    console.warn('アバターの復元に失敗しました', e);
  }
}

// ==========================================
// 読み込み進捗の表示（重い処理の合間に描画を挟み、固まって見えないようにする）
// ==========================================
const nextFrame = () => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

// デバッグ表示用のストップウォッチ。lap() で直前からの経過時間を区間名つきで記録し、
// end() でまとめてデバッグログに出す（?debug のときだけ表示される）
function createStopwatch(label) {
  const start = performance.now();
  let last = start;
  const laps = {};
  return {
    lap(name) {
      const now = performance.now();
      laps[name] = (laps[name] || 0) + Math.round(now - last);
      last = now;
    },
    end(extra = {}) {
      debugLog('timing', { [label]: { ...laps, 合計: Math.round(performance.now() - start), ...extra } });
    }
  };
}
const loadingUI = (() => {
  // 見た目は style.css の .loading-* で定義する
  const div = (className) => Object.assign(document.createElement('div'), { className });
  const el = div('loading-panel center-x');
  const label = div('');
  const detail = div('loading-detail');
  const track = div('loading-track');
  const bar = div('loading-bar');
  // 処理中であることを示す流れる帯。transform のアニメーションはメインスレッドが
  // 解析で止まっている間も動き続けるため、固まっていないことが分かる
  const shimmer = div('loading-shimmer');
  shimmer.animate([{ transform: 'translateX(-100%)' }, { transform: 'translateX(250%)' }], {
    duration: 1100,
    iterations: Infinity
  });
  track.append(bar, shimmer);
  el.append(label, detail, track);
  document.body.appendChild(el);
  // 工程ごとの全体に占める割合
  const STAGES = { extract: [0, 0.3], images: [0.3, 0.6], parse: [0.6, 0.8], setup: [0.8, 0.9], upload: [0.9, 1] };
  const NAMES = {
    extract: 'ファイルを展開しています',
    images: 'テクスチャを準備しています',
    parse: 'モデルを解析しています',
    setup: 'マテリアルとボーンを設定しています',
    upload: 'GPU へ転送しています'
  };
  // 工程ごとの所要時間（ミリ秒）。読み込みが終わったらデバッグログに出す
  let timings = {};
  let currentStage = null;
  let stageStart = 0;
  const finishStage = () => {
    if (currentStage) timings[currentStage] = (timings[currentStage] || 0) + Math.round(performance.now() - stageStart);
  };
  return {
    show() {
      el.style.display = 'block';
      bar.style.width = '0';
      timings = {};
      currentStage = null;
    },
    hide() {
      el.style.display = 'none';
      finishStage();
      currentStage = null;
      debugLog('timing', { ...timings, total: Object.values(timings).reduce((x, y) => x + y, 0) });
    },
    set(stage, ratio = 0, text = '') {
      if (stage !== currentStage) {
        finishStage();
        currentStage = stage;
        stageStart = performance.now();
      }
      const [a, b] = STAGES[stage];
      label.textContent = `${NAMES[stage]}（${Math.round((a + (b - a) * Math.min(1, ratio)) * 100)}%）`;
      detail.textContent = text;
      bar.style.width = `${(a + (b - a) * Math.min(1, ratio)) * 100}%`;
    }
  };
})();
let isLoadingAvatar = false;

// アバター表示に使うファイル（モデル・材質・画像）
// .prefab・.anim・FBX の .meta は、Unity 側のシェイプキーの既定値（表情パーツの表示・非表示）を読むために使う
const RELEVANT_FILE_RE = /\.(vrm|glb|gltf|bin|pmx|pmd|fbx|mat|png|jpe?g|bmp|webp|tga|sph|spa|prefab|anim|fbx\.meta)$/i;

// UnityPackage (tar.gz) 展開
// data は ArrayBuffer か Uint8Array（ZIP 内の .unitypackage はコピーせずにそのまま受け取る）

// 衣装テクスチャ切替ボタン処理
btnCycleClothTex.addEventListener('click', () => {
  if (clothMaterialTargets.length === 0) return;
  // 各マテリアルを、それぞれのカラーバリエーションの中で順に切り替える
  clothTextureIndex++;
  const names = new Set();
  clothMaterialTargets.forEach((target) => {
    target.index = (target.index + 1) % target.variants.length;
    const entry = target.variants[target.index];
    target.mat.map = textures.get(entry.dataUrl);
    target.mat.needsUpdate = true;
    names.add(entry.name);
  });
  showToast(`衣装テクスチャ: ${[...names].join(', ')}`);
});

let pendingBlendShapeDefaults = null;
// シェーダーのコンパイルとテクスチャ転送を先に済ませ、表示した瞬間の引っかかりを防ぐ
async function preuploadAvatar(wrapper, sw) {
  try {
    await waitForTextures(wrapper);
    sw.lap('テクスチャのデコード待ち');
    playerGroup.add(wrapper);
    wrapper.visible = false;
    if (renderer.compileAsync) await renderer.compileAsync(scene, camera);
    sw.lap('シェーダーのコンパイル');
    wrapper.traverse((obj) => {
      const mats = materialsOf(obj);
      mats.forEach((m) => {
        if (m.map && m.map.image) renderer.initTexture(m.map);
      });
    });
    sw.lap('テクスチャの GPU 転送');
  } catch (e) {
    console.warn(e);
  }
  wrapper.visible = true;
}

async function mountLoadedAvatar(
  model,
  fileName,
  facingPositiveZ = false,
  imageEntries = [],
  vrmInstance = null,
  unityMatTexGuidMap = new Map(),
  texturesSettled = null
) {
  const sw = createStopwatch('表示の準備');
  loadingUI.set('setup', 0, fileName);
  await nextFrame();
  sw.lap('進捗表示の描画');
  // モデル内のテクスチャ参照が読み込まれたかを判定できるよう、先に読み込みの完了を待つ（最大1.5秒）。
  // 読み込みに失敗した参照も「完了」として扱うため、見つからない画像があっても上限まで待たない
  const timeout = new Promise((resolve) => setTimeout(resolve, 1500));
  await Promise.race([texturesSettled ? texturesSettled() : waitForTextures(model), timeout]);
  sw.lap('モデル内のテクスチャの読み込み待ち');
  // VRM は表情をモーフで動かすため対象外
  if (!vrmInstance) {
    // Unity の既定値を先に反映し、重みが入ったシェイプキーを残す
    if (pendingBlendShapeDefaults) applyBlendShapeDefaults(model, pendingBlendShapeDefaults);
    pendingBlendShapeDefaults = null;
    debugLog('morphPruned', { removed: pruneMorphTargets(model) });
  }
  sw.lap('シェイプキーの整理');
  clearCustomModel();
  sw.lap('前のアバターの破棄');
  currentVrm = vrmInstance;
  loadedTexturePool = buildTexturePool(imageEntries);

  const wrapper = new THREE.Group();
  wrapper.add(model);
  if (facingPositiveZ) model.rotation.y = Math.PI;

  const browQueue = prepareAvatarMeshes(model, {
    imageEntries,
    vrmInstance,
    unityMatTexGuidMap,
    texturePool: loadedTexturePool,
    textures,
    anisotropy: renderer.capabilities.getMaxAnisotropy(),
    debug: DEBUG,
    clothTargets: clothMaterialTargets
  });
  sw.lap('材質の変換');
  if (DEBUG) logAvatarMeshes(model);
  browQueue.forEach(({ source, overlay }) => source.parent.add(overlay));
  browOverlays = browQueue.map((q) => q.overlay);
  debugLog('browOverlay', { meshes: browOverlays.map((o) => o.name) });

  // VRMでない場合は自然なAポーズを適用
  sw.lap('眉の重ね描き');
  riggedBones = setupNaturalPoseAndBones(model, vrmInstance);
  sw.lap('ポーズとボーン');
  normalizeAvatarSize(wrapper, model);
  recordHipHeight(riggedBones);
  sw.lap('大きさの調整');

  loadingUI.set('upload', 0, fileName);
  await nextFrame();
  await preuploadAvatar(wrapper, sw);
  loadingUI.set('upload', 1, fileName);

  currentAvatarRoot = wrapper;
  captureSharedRestPose(wrapper);
  playerGroup.add(currentAvatarRoot);
  centerVrmHairSprings(vrmInstance);
  collectExpressions(wrapper, vrmInstance, fileName);
  avatarParts = collectAvatarParts(model, pendingAvatarPartSettings);
  pendingAvatarPartSettings = null;
  avatarHeight = AVATAR_HEIGHT;
  avatarNameLabel.textContent = fileName;
  btnResetAvatar.classList.remove('hidden');
  if (!vrmInstance && clothMaterialTargets.length > 0) {
    btnCycleClothTex.classList.remove('hidden');
  }

  debugLog('loaded', {
    file: fileName,
    texturePool: loadedTexturePool.map((im) => im.name),
    clothTargets: clothMaterialTargets.map((t) => ({ material: t.mat.name, variants: t.variants.map((v) => v.name) }))
  });
  mountCount++;
  showToast(`${fileName} を読み込みました！`);
  sw.end();
}

async function handleAvatarFiles(fileList) {
  const files = Array.from(fileList || []);
  // ここから作る URL は新しいアバター用。前のアバター分は表示を差し替えた後に解放する
  textures.retire();
  if (files.length === 0) return;
  if (isLoadingAvatar) {
    showToast('別のモデルを読み込み中です。完了してからもう一度お試しください');
    return;
  }
  isLoadingAvatar = true;
  loadingUI.show();
  loadingUI.set('extract', 0, `${files.length}個のファイル`);
  await nextFrame();
  try {
    await loadAvatarFiles(files);
  } catch (error) {
    console.error('Avatar archive extraction failed', error);
    showToast('アバターの読み込みに失敗: ' + String(error?.message || error));
  } finally {
    isLoadingAvatar = false;
    loadingUI.hide();
  }
}

// ZIP からアバターに使うファイル（モデル・材質・画像・.unitypackage）だけを取り出す。
// fflate の非同期版はワーカーで並列に解凍するため、JSZip より速く、画面も固まらない

async function loadAvatarFiles(files) {
  const fileEntries = [];
  for (let fi = 0; fi < files.length; fi++) {
    const f = files[fi];
    const lower = f.name.toLowerCase();
    const progress = (done, total, name = f.name) =>
      loadingUI.set(
        'extract',
        (fi + (total ? done / total : 0)) / files.length,
        name + ' (' + (done / 1048576).toFixed(1) + ' / ' + (total / 1048576).toFixed(1) + ' MiB)'
      );
    const readPackage = (blob, name) =>
      readUnityPackage(
        blob,
        (path) => RELEVANT_FILE_RE.test(path),
        window.fflate,
        (done, total) => progress(done, total, name)
      );
    progress(0, f.size);
    if (lower.endsWith('.zip')) {
      await readZipEntries(
        f,
        (name) => !name.endsWith('/') && (/\.unitypackage$/i.test(name) || RELEVANT_FILE_RE.test(name)),
        async (relPath, blob) => {
          const path = relPath.replace(/\\/g, '/'),
            name = path.split('/').pop();
          if (/\.unitypackage$/i.test(name)) {
            fileEntries.push(...(await readPackage(blob, name)));
          } else {
            fileEntries.push({ path, name, guid: '', blob });
          }
        },
        window.fflate,
        (index, count, name, done, total) => {
          loadingUI.set(
            'extract',
            (fi + (index + (total && index < count ? done / total : 0)) / Math.max(1, count)) / files.length,
            name + ' (' + (done / 1048576).toFixed(1) + ' / ' + (total / 1048576).toFixed(1) + ' MiB)'
          );
        }
      );
    } else if (lower.endsWith('.unitypackage')) {
      fileEntries.push(...(await readPackage(f, f.name)));
    } else if (RELEVANT_FILE_RE.test(f.name)) {
      const p = (f.webkitRelativePath || f.name).replace(/\\/g, '/');
      fileEntries.push({ path: p, name: f.name, guid: '', blob: f });
    }
  }
  await loadAvatarEntries(fileEntries);
}

// 展開済みのファイル一覧からアバターを組み立てる（保管したアバターの復元でも使う）
async function loadAvatarEntries(fileEntries, restoring = false) {
  const mountBefore = mountCount;
  const sw = createStopwatch('読み込み');
  const urlMapByPath = new Map();
  const urlMapByName = new Map();
  const imageEntries = [];
  const unityMatTexGuidMap = new Map();

  // Unity .mat ファイル解析（マテリアル名 -> _MainTex GUID）
  const matFiles = fileEntries.filter((item) => item.name.toLowerCase().endsWith('.mat'));
  for (const mf of matFiles) {
    try {
      const txt = await mf.blob.text();
      const mNameMatch = txt.match(/m_Name:\s*([^\r\n]+)/);
      const matName = (mNameMatch ? mNameMatch[1] : mf.name.replace(/\.mat$/i, '')).trim().toLowerCase();
      // 直後の m_Texture 行だけを見る（未設定時に次の項目の GUID を拾わないようにする）
      const texMatch = txt.match(
        /-\s*(?:_MainTex|_BaseMap|_BaseColorMap):\s*\r?\n\s*m_Texture:\s*\{[^}]*guid:\s*([a-f0-9]{32})/i
      );
      const colMatch = txt.match(
        /-\s*(?:_Color|_BaseColor):\s*\{r:\s*([\d.eE-]+),\s*g:\s*([\d.eE-]+),\s*b:\s*([\d.eE-]+)/
      );
      if (texMatch && matName) {
        // 描画モード（lilToon の _TransparentMode、または RenderType / 描画キューから判定）
        const ltMode = txt.match(/-\s*_TransparentMode:\s*(\d+)/);
        const renderType = (txt.match(/RenderType:\s*(\w+)/) || [])[1] || '';
        const queue = Number((txt.match(/m_CustomRenderQueue:\s*(-?\d+)/) || [])[1] || -1);
        let renderMode = null; // 判定材料がなければ null（モデル側の設定に任せる）
        if (ltMode) {
          renderMode = ['opaque', 'cutout', 'transparent'][Number(ltMode[1])] || 'transparent';
        } else if (/TransparentCutout/i.test(renderType) || (queue >= 2450 && queue < 3000)) {
          renderMode = 'cutout';
        } else if (/Transparent/i.test(renderType) || queue >= 3000) {
          renderMode = 'transparent';
        } else if (renderType || queue >= 0) {
          renderMode = 'opaque';
        }
        unityMatTexGuidMap.set(matName, {
          renderMode,
          guid: texMatch[1].toLowerCase(),
          cull: (() => {
            const m = txt.match(/-\s*_Cull:\s*(\d+)/);
            return m ? Number(m[1]) : null;
          })(),
          cutoff: (() => {
            const m = txt.match(/-\s*_Cutoff:\s*([\d.eE-]+)/);
            return m ? Number(m[1]) : null;
          })(),
          color: colMatch ? [Number(colMatch[1]), Number(colMatch[2]), Number(colMatch[3])] : null
        });
      }
    } catch {}
  }

  sw.lap('.mat の読み取り');

  // 画像ファイルの変換・登録
  const imageFiles = fileEntries.filter((item) => /\.(png|jpg|jpeg|bmp|webp|tga|sph|spa)$/i.test(item.name));
  // 同じ名前・同じサイズの画像（Unity 側と配布フォルダの重複など）は1回だけ変換する
  const imageUrlCache = new Map();
  const pooledImageKeys = new Set();
  const imageTimes = []; // 画像ごとの変換時間（デバッグ表示用）
  let imagesDone = 0;
  loadingUI.set('images', 0, `${imageFiles.length}枚`);
  await Promise.all(
    imageFiles.map(async (item) => {
      const dupKey = `${item.name.toLowerCase()}:${item.blob.size}`;
      let dUrlPromise = imageUrlCache.get(dupKey);
      const isFirst = !dUrlPromise;
      if (isFirst) {
        dUrlPromise = (async () => {
          const t0 = performance.now();
          const isTga = /\.tga$/i.test(item.name);
          const mime = guessMimeType(item.name);
          const dUrl = isTga ? await textures.addTga(item.blob) : await textures.addImage(item.blob, mime);
          imageTimes.push(
            `${item.name} ${Math.round(performance.now() - t0)}ms (${Math.round(item.blob.size / 1024)}KB)`
          );
          return dUrl;
        })();
        imageUrlCache.set(dupKey, dUrlPromise);
      }
      const dUrl = await dUrlPromise;
      imagesDone++;
      loadingUI.set('images', imagesDone / imageFiles.length, item.name);
      if (!dUrl) return;
      urlMapByPath.set(item.path, dUrl);
      urlMapByName.set(item.name.toLowerCase(), dUrl);
      if (item.guid) {
        urlMapByName.set(item.guid.toLowerCase(), dUrl);
      }
      // GUID 照合用に重複分も登録するが、候補一覧（名前一致での選択や切替）には1枚だけ入れる
      if (/\.(png|jpg|jpeg|bmp|webp|tga)$/i.test(item.name)) {
        if (!item.guid && pooledImageKeys.has(dupKey)) return;
        pooledImageKeys.add(dupKey);
        imageEntries.push({ name: item.name, path: item.path, guid: item.guid || '', dataUrl: dUrl });
      }
    })
  );

  sw.lap('画像の準備');
  // .mat に割り当てられた画像は表示に使うため、モデルの解析と並行して縮小を始めておく
  const matGuids = new Set([...unityMatTexGuidMap.values()].map((v) => v.guid));
  textures.prewarm(imageEntries.filter((im) => im.guid && matGuids.has(im.guid.toLowerCase())).map((im) => im.dataUrl));
  // 時間のかかった順に並べる
  debugLog('timing', {
    画像ごと: imageTimes.sort((a, b) => parseInt(b.split(' ').at(-2), 10) - parseInt(a.split(' ').at(-2), 10))
  });

  // モデル本体ファイルを検索（優先度: vrm > glb/gltf > pmx/pmd > fbx、最大サイズ選択）
  debugLog('files', {
    files: fileEntries.map((f) => `${f.path}${f.guid ? ' [' + f.guid + ']' : ''} (${f.blob.size} B)`),
    matFiles: Object.fromEntries(
      [...unityMatTexGuidMap].map(([k, v]) => {
        const img = imageEntries.find((im) => im.guid && im.guid.toLowerCase() === v.guid);
        return [k, { ...v, tex: img ? img.name : '(画像なし)' }];
      })
    ),
    images: imageEntries.map((im) => im.name)
  });
  const modelCandidates = fileEntries.filter((item) => /\.(vrm|glb|gltf|pmx|pmd|fbx)$/i.test(item.name));
  if (modelCandidates.length === 0) {
    showToast('対応モデル（.vrm / .pmx / .fbx / .glb）が見つかりませんでした');
    return;
  }

  const priority = (n) => {
    const l = n.toLowerCase();
    if (l.endsWith('.vrm')) return 4;
    if (l.endsWith('.glb') || l.endsWith('.gltf')) return 3;
    if (l.endsWith('.pmx') || l.endsWith('.pmd')) return 2;
    return 1;
  };
  modelCandidates.sort((a, b) => priority(b.name) - priority(a.name) || b.blob.size - a.blob.size);
  const targetModel = modelCandidates[0];
  const ext = targetModel.name.split('.').pop().toLowerCase();
  // Unity 側のシェイプキー既定値を読む（表示時に FBX へ反映する）
  loadingUI.set('parse', 0, '表情の設定を読み込んでいます');
  try {
    pendingBlendShapeDefaults = await readUnityBlendShapeDefaults(fileEntries, targetModel);
  } catch (e) {
    console.warn(e);
    pendingBlendShapeDefaults = null;
  }
  sw.lap('表情の設定の読み取り');

  // LoadingManager でローカル/アーカイブ内テクスチャ解決
  const manager = new THREE.LoadingManager();
  const texturesSettled = trackPendingLoads(manager);
  manager.setURLModifier((url) => {
    if (url.startsWith('data:')) return url;
    const clean = decodeURIComponent(url).replace(/\\/g, '/');
    if (urlMapByPath.has(clean)) return urlMapByPath.get(clean);
    const base = clean.split('/').pop().toLowerCase();
    if (urlMapByName.has(base)) return urlMapByName.get(base);
    return url;
  });

  try {
    if (ext === 'vrm' || ext === 'glb' || ext === 'gltf') {
      const loader = new GLTFLoader(manager);
      if (ext === 'vrm') {
        loader.register((parser) => new VRMLoaderPlugin(parser));
      }
      const buf = await targetModel.blob.arrayBuffer();
      loadingUI.set('parse', 0.1, targetModel.name);
      await nextFrame();
      let gltf;
      try {
        gltf = await loader.parseAsync(buf, '');
        sw.lap('モデルの解析');
      } catch (err) {
        console.error(err);
        showToast('GLTF/VRMの解析に失敗しました');
        return;
      }
      const vrm = gltf.userData.vrm || null;
      if (vrm) {
        VRMUtils.rotateVRM0(vrm);
        await mountLoadedAvatar(
          vrm.scene,
          targetModel.name,
          false,
          imageEntries,
          vrm,
          unityMatTexGuidMap,
          texturesSettled
        );
      } else {
        await mountLoadedAvatar(
          gltf.scene,
          targetModel.name,
          false,
          imageEntries,
          null,
          unityMatTexGuidMap,
          texturesSettled
        );
      }
    } else if (ext === 'fbx') {
      const loader = new FBXLoader(manager);
      // 使わないシェイプキーは表示後に削除する（pruneMorphTargets）ため、最初から生成しない
      // （数百個あると、その生成が解析時間の大半を占める）。生成するのは、表情の切り替えに使うものと、
      // Unity 側で重みが名前で設定されたものだけにする。番号で設定されている場合は、番号がずれないよう全部生成する
      const defaults = pendingBlendShapeDefaults;
      if (!defaults) {
        loader.morphTargetFilter = isExpressionMorph;
      } else if (defaults.byIndex.size === 0) {
        const named = new Set([...defaults.byName.values()].flatMap((m) => [...m.keys()]));
        loader.morphTargetFilter = (name) => isExpressionMorph(name) || named.has(name);
      }
      const buf = await targetModel.blob.arrayBuffer();
      // FBX の解析は分割できないため、直前に進捗表示を描画しておく
      loadingUI.set('parse', 0.1, `${targetModel.name}（${(buf.byteLength / 1048576).toFixed(1)} MB）`);
      await nextFrame();
      const fbxObj = loader.parse(buf, '');
      sw.lap('モデルの解析');
      await mountLoadedAvatar(fbxObj, targetModel.name, false, imageEntries, null, unityMatTexGuidMap, texturesSettled);
    } else if (ext === 'pmx' || ext === 'pmd') {
      urlMapByName.set(targetModel.name.toLowerCase(), textures.track(targetModel.blob));
      const loader = new MMDLoader(manager);
      loadingUI.set('parse', 0.1, targetModel.name);
      await nextFrame();
      let mmdMesh;
      try {
        mmdMesh = await loader.loadAsync(targetModel.name);
        sw.lap('モデルの解析');
      } catch (err) {
        console.error(err);
        showToast('MMDモデルの解析に失敗しました');
        return;
      }
      await mountLoadedAvatar(mmdMesh, targetModel.name, true, imageEntries, null, unityMatTexGuidMap, texturesSettled);
    }
  } catch (err) {
    console.error(err);
    showToast('モデルの読み込み中にエラーが発生しました');
  }
  sw.lap('表示の準備（内訳は「表示の準備」の行）');
  sw.end();
  if (mountCount !== mountBefore) avatarSources.set(currentAvatarRoot, { entries: fileEntries });
  // 表示できたアバターだけを保管する（復元時は保管済みのため不要）
  if (!restoring && mountCount !== mountBefore) {
    saveAvatarSession(fileEntries).catch((e) => console.warn('アバターの保管に失敗しました', e));
  }
}

document.getElementById('avatar-file-input').addEventListener('change', (e) => {
  handleAvatarFiles(e.target.files);
  e.target.value = '';
});
document.getElementById('avatar-folder-input').addEventListener('change', (e) => {
  handleAvatarFiles(e.target.files);
  e.target.value = '';
});

// ドラッグ＆ドロップ
const dropOverlay = document.getElementById('drop-overlay');
let dragCounter = 0;
window.addEventListener('dragenter', (e) => {
  e.preventDefault();
  dragCounter++;
  dropOverlay.classList.remove('hidden');
});
window.addEventListener('dragleave', (e) => {
  e.preventDefault();
  dragCounter--;
  if (dragCounter <= 0) {
    dragCounter = 0;
    dropOverlay.classList.add('hidden');
  }
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragCounter = 0;
  dropOverlay.classList.add('hidden');
  if (e.dataTransfer && e.dataTransfer.files) {
    handleAvatarFiles(e.dataTransfer.files);
  }
});
