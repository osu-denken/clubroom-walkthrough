import { readZipEntries, readUnityPackage } from './js/avatar-archive.js';
// アバターの読み込み（VRM / GLB / FBX / MMD / ZIP / UnityPackage）と、表示中のアバターの状態。
// 状態は export let で公開し、書き換えはこのモジュール内だけで行う
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { FBXLoader } from './vendor/FBXLoader.js'; // シェイプキーの生成を省ける改変版
import { MMDLoader } from 'three/addons/loaders/MMDLoader.js';
import { TGALoader } from 'three/addons/loaders/TGALoader.js';
import { VRMLoaderPlugin, VRMUtils } from '@pixiv/three-vrm';

// メッシュの材質を、単体・配列のどちらでも配列として返す
const materialsOf = (obj) => (Array.isArray(obj.material) ? obj.material : obj.material ? [obj.material] : []);

// script.js から受け取る共有オブジェクト
let scene, camera, renderer, playerGroup, debugLog, DEBUG, showToast;
export function initAvatarLoader(deps) {
  ({ scene, camera, renderer, playerGroup, debugLog, DEBUG, showToast } = deps);
  currentAvatarRoot = buildDefaultAvatar();
  playerGroup.add(currentAvatarRoot);
}

export let defaultAvatarParts = null;
function buildDefaultAvatar() {
  const g = new THREE.Group();
  const skinMat = new THREE.MeshLambertMaterial({ color: 0xfde2d2 });
  const hairMat = new THREE.MeshLambertMaterial({ color: 0x334155 });
  const shirtMat = new THREE.MeshLambertMaterial({ color: 0xf8fafc });
  const pantsMat = new THREE.MeshLambertMaterial({ color: 0x1e293b });

  // 胴体
  const torso = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.48, 0.2), shirtMat);
  torso.position.y = 1.02;
  g.add(torso);

  // 頭＆髪
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.24, 0.24), skinMat);
  head.position.y = 1.4;
  g.add(head);
  const hair = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.14, 0.26), hairMat);
  hair.position.y = 1.48;
  g.add(hair);

  // 肩・肘・股・膝のピボット（歩行と着座のポーズ用）
  const makeLimb = (x, y, upperLen, lowerLen, w, mat) => {
    const upper = new THREE.Group();
    upper.position.set(x, y, 0);
    const upperMesh = new THREE.Mesh(new THREE.BoxGeometry(w, upperLen, w), mat);
    upperMesh.position.y = -upperLen / 2;
    upper.add(upperMesh);
    const lower = new THREE.Group();
    lower.position.y = -upperLen;
    const lowerMesh = new THREE.Mesh(new THREE.BoxGeometry(w * 0.95, lowerLen, w * 0.95), mat);
    lowerMesh.position.y = -lowerLen / 2;
    lower.add(lowerMesh);
    upper.add(lower);
    g.add(upper);
    const tip = new THREE.Group();
    tip.position.y = -lowerLen;
    lower.add(tip);
    return { upper, lower, tip };
  };
  const leftArm = makeLimb(0.22, 1.22, 0.22, 0.22, 0.1, shirtMat);
  const rightArm = makeLimb(-0.22, 1.22, 0.22, 0.22, 0.1, shirtMat);
  for (const arm of [leftArm, rightArm]) {
    const hand = new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.085, 0.085), skinMat);
    hand.position.y = -0.035;
    arm.tip.add(hand);
  }
  const leftLeg = makeLimb(-0.1, 0.78, 0.38, 0.38, 0.13, pantsMat);
  const rightLeg = makeLimb(0.1, 0.78, 0.38, 0.38, 0.13, pantsMat);
  const torsoPivot = new THREE.Group();
  torsoPivot.position.y = 0.78;
  for (const part of [torso, head, hair, leftArm.upper, rightArm.upper]) {
    part.position.y -= torsoPivot.position.y;
    torsoPivot.add(part);
  }
  g.add(torsoPivot);

  const entry = (obj) => ({ bone: obj, baseQuat: obj.quaternion.clone(), axis: new THREE.Vector3(1, 0, 0) });
  defaultAvatarParts = {
    leftUpperArm: entry(leftArm.upper),
    rightUpperArm: entry(rightArm.upper),
    leftLowerArm: entry(leftArm.lower),
    rightLowerArm: entry(rightArm.lower),
    leftHand: leftArm.tip,
    rightHand: rightArm.tip,
    torsoPivot,
    leftUpperLeg: entry(leftLeg.upper),
    rightUpperLeg: entry(rightLeg.upper),
    leftLowerLeg: entry(leftLeg.lower),
    rightLowerLeg: entry(rightLeg.lower),
    hipY: 0.78
  };
  return g;
}

export let currentAvatarRoot = null;
const avatarSources = new WeakMap();
export function hasAvatarSource(root) { return avatarSources.has(root); }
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

const AVATAR_PART_NAME_RE =
  /hat|cap|helmet|headwear|hood|glasses|sunglasses|mask|earring|accessor|ribbon|bow|hairpin|crown|wing|tail|horn|halo|backpack|bag|scarf|coat|jacket|cape|skirt|dress|shoe|boot|glove|sock|outfit|clothing|帽子|眼鏡|メガネ|めがね|マスク|耳飾|ピアス|アクセ|リボン|髪飾|王冠|翼|羽|しっぽ|尻尾|角|バッグ|鞄|マフラー|コート|ジャケット|ケープ|スカート|ドレス|靴|ブーツ|手袋|靴下|衣装/i;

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
  sharedTexCache.forEach((t) => t.dispose());
  sharedTexCache.clear();
  // 前のアバターの Blob URL だけを解放する（読み込み中の新しいアバター分は残す）
  staleObjectUrls.forEach((u) => {
    URL.revokeObjectURL(u);
    deferredResizes.delete(u);
  });
  staleObjectUrls = [];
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
  staleObjectUrls = staleObjectUrls.concat(avatarObjectUrls);
  avatarObjectUrls = [];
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
const sharedTexLoader = new THREE.TextureLoader();
const sharedTexCache = new Map();
// 上限より大きく、まだ縮小していない画像（URL → { blob, width, height }）。
// 読み込み時には縮小せず、テクスチャとして使うときに縮小する（使わない画像の縮小を省く）
const deferredResizes = new Map();
function getCachedTexture(dataUrl) {
  if (!sharedTexCache.has(dataUrl)) {
    const deferred = deferredResizes.get(dataUrl);
    const t = deferred
      ? createResizedTexture(deferred)
      : sharedTexLoader.load(dataUrl, undefined, undefined, () =>
          debugLog('textureError', { url: dataUrl.slice(0, 60) })
        );
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = renderer.capabilities.getMaxAnisotropy();
    sharedTexCache.set(dataUrl, t);
  }
  return sharedTexCache.get(dataUrl);
}
// 画像を縮小したテクスチャを作る。デコードと縮小は createImageBitmap がメインスレッドの外で行い、
// PNG への再エンコードもしない。画像の準備ができるまでは image が空のテクスチャを返す
// 画像のデコードと縮小を Worker で行う。メインスレッドで createImageBitmap を呼ぶと、モデルの解析や描画と競合するため
let resizeWorker = null;
let resizeJobId = 0;
const resizeJobs = new Map();
function resizeInWorker(blob, options) {
  if (!resizeWorker) {
    const src = `onmessage = async (e) => {
      const { id, blob, options } = e.data;
      try {
        const bitmap = await createImageBitmap(blob, options);
        postMessage({ id, bitmap }, [bitmap]);
      } catch (err) {
        postMessage({ id, error: String(err) });
      }
    };`;
    resizeWorker = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    resizeWorker.onmessage = (e) => {
      const { id, bitmap, error } = e.data;
      const job = resizeJobs.get(id);
      resizeJobs.delete(id);
      if (error) job.reject(new Error(error));
      else job.resolve(bitmap);
    };
  }
  return new Promise((resolve, reject) => {
    const id = ++resizeJobId;
    resizeJobs.set(id, { resolve, reject });
    resizeWorker.postMessage({ id, blob, options });
  });
}
// 縮小した画像を作り始める（作成済みなら同じ結果を返す）。モデルの解析と並行して先に始めておける
function startResize(deferred) {
  if (!deferred.bitmap) {
    const { blob, width, height } = deferred;
    const scale = MAX_TEXTURE_DIM / Math.max(width, height);
    deferred.bitmap = resizeInWorker(blob, {
      resizeWidth: Math.round(width * scale),
      resizeHeight: Math.round(height * scale),
      resizeQuality: 'high',
      // ImageBitmap には flipY が効かないため、TextureLoader で読んだ画像と同じ向きになるよう作成時に反転する
      imageOrientation: 'flipY',
      premultiplyAlpha: 'none'
    });
  }
  return deferred.bitmap;
}
// .mat で使うと分かっている画像の縮小を先に始める
function prewarmTextures(urls) {
  urls.forEach((url) => {
    const deferred = deferredResizes.get(url);
    if (deferred) startResize(deferred).catch(() => {});
  });
}
function createResizedTexture(deferred) {
  const { blob } = deferred;
  const t = new THREE.Texture();
  startResize(deferred)
    .then((bmp) => {
      t.image = bmp;
      t.flipY = false;
      t.needsUpdate = true;
    })
    .catch(() => {
      // 縮小の指定に対応していないブラウザでは、縮小せずに読み込む
      new THREE.ImageLoader().load(URL.createObjectURL(blob), (img) => {
        URL.revokeObjectURL(img.src);
        t.image = img;
        t.needsUpdate = true;
      });
    });
  return t;
}

// TGAをPNG DataURLへ変換
async function tgaBlobToPngDataUrl(blob) {
  try {
    const buf = await blob.arrayBuffer();
    const tgaLoader = new TGALoader();
    const dataTex = tgaLoader.parse(buf);
    const { width, height, data } = dataTex.image;
    const cvs = document.createElement('canvas');
    cvs.width = width;
    cvs.height = height;
    const ctx = cvs.getContext('2d');
    const imgData = ctx.createImageData(width, height);
    const rowBytes = width * 4;
    for (let y = 0; y < height; y++) {
      const srcRow = (height - 1 - y) * rowBytes;
      imgData.data.set(data.subarray(srcRow, srcRow + rowBytes), y * rowBytes);
    }
    ctx.putImageData(imgData, 0, 0);
    const out = await new Promise((resolve) => cvs.toBlob(resolve, 'image/png'));
    return out ? trackObjectUrl(out) : '';
  } catch {
    return '';
  }
}

function guessMimeType(name) {
  const ext = name.split('.').pop().toLowerCase();
  if (ext === 'png') return 'image/png';
  if (ext === 'jpg' || ext === 'jpeg') return 'image/jpeg';
  if (ext === 'webp') return 'image/webp';
  if (ext === 'bmp') return 'image/bmp';
  return 'image/png';
}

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

// 読み込み中のアバター用に作った Blob URL（差し替え時に解放する）
let avatarObjectUrls = [];
let staleObjectUrls = [];
function trackObjectUrl(blob) {
  const url = URL.createObjectURL(blob);
  avatarObjectUrls.push(url);
  return url;
}
// ヘッダーだけ読んで PNG / JPEG の寸法を得る（全体をデコードしない）
async function readImageSize(blob) {
  const head = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
  if (head[0] === 0x89 && head[1] === 0x50) {
    const dv = new DataView(head.buffer);
    return { w: dv.getUint32(16), h: dv.getUint32(20) };
  }
  if (head[0] === 0xff && head[1] === 0xd8) {
    let i = 2;
    while (i + 9 < head.length) {
      if (head[i] !== 0xff) {
        i++;
        continue;
      }
      const marker = head[i + 1];
      const len = (head[i + 2] << 8) | head[i + 3];
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { h: (head[i + 5] << 8) | head[i + 6], w: (head[i + 7] << 8) | head[i + 8] };
      }
      i += 2 + len;
    }
  }
  return null;
}
const MAX_TEXTURE_DIM = 2048; // テクスチャの縦横の上限（これより大きい画像は縮小する）
// 画像を Blob URL にする（Base64 化しない）。上限より大きい画像は、ヘッダーから大きさが分かれば
// 縮小を後回しにし（getCachedTexture で縮小する）、分からなければここで縮小する
async function optimizeImageBlobToUrl(blob, mime, maxDim = MAX_TEXTURE_DIM) {
  try {
    const size = await readImageSize(blob);
    const typed = blob.type ? blob : new Blob([blob], { type: mime });
    if (size && size.w <= maxDim && size.h <= maxDim) return trackObjectUrl(typed);
    if (size) {
      const url = trackObjectUrl(typed);
      deferredResizes.set(url, { blob: typed, width: size.w, height: size.h });
      return url;
    }
    const bmp = await createImageBitmap(blob);
    let w = bmp.width;
    let h = bmp.height;
    if (w <= maxDim && h <= maxDim) {
      bmp.close();
      return trackObjectUrl(blob.type ? blob : new Blob([blob], { type: mime }));
    }
    const scale = maxDim / Math.max(w, h);
    w = Math.round(w * scale);
    h = Math.round(h * scale);
    const cvs = document.createElement('canvas');
    cvs.width = w;
    cvs.height = h;
    cvs.getContext('2d').drawImage(bmp, 0, 0, w, h);
    bmp.close();
    const out = await new Promise((resolve) =>
      cvs.toBlob(resolve, mime === 'image/jpeg' ? 'image/jpeg' : 'image/png', 0.92)
    );
    return out ? trackObjectUrl(out) : '';
  } catch {
    return trackObjectUrl(blob);
  }
}

// アバター表示に使うファイル（モデル・材質・画像）
// .prefab・.anim・FBX の .meta は、Unity 側のシェイプキーの既定値（表情パーツの表示・非表示）を読むために使う
const RELEVANT_FILE_RE = /\.(vrm|glb|gltf|bin|pmx|pmd|fbx|mat|png|jpe?g|bmp|webp|tga|sph|spa|prefab|anim|fbx\.meta)$/i;

// UnityPackage (tar.gz) 展開
// data は ArrayBuffer か Uint8Array（ZIP 内の .unitypackage はコピーせずにそのまま受け取る）

// ==========================================
// ボーン名の読み取り
// ツールごとに名前の付け方が違うため、接頭辞を外して単語に分け、左右と部位を読み取る。
//   Unity Humanoid / VRChat: UpperArm_L, LowerArm_L, Hand_L, UpperLeg_L, LowerLeg_L, Spine, Chest, Neck, Head
//   Mixamo:   mixamorig:LeftArm, LeftForeArm, LeftHand, LeftUpLeg, LeftLeg（すね）, Spine1（胸）
//   VRoid:    J_Bip_L_UpperArm, J_Bip_L_LowerArm, J_Bip_C_Chest
//   Rigify:   DEF-upper_arm.L, DEF-forearm.L, DEF-thigh.L, DEF-shin.L
//   Unreal:   upperarm_l, lowerarm_l, thigh_l, calf_l, spine_01, neck_01
//   3ds Max Biped: Bip01 L UpperArm, Bip01 L Forearm, Bip01 L Thigh, Bip01 L Calf
//   Character Creator: CC_Base_L_Upperarm, CC_Base_L_Forearm, CC_Base_L_Thigh, CC_Base_L_Calf
//   MMD:      左腕, 左ひじ, 左手首, 左足, 左ひざ, 上半身, 上半身2, 首, 頭
// ==========================================
const BONE_PREFIX =
  /^(mixamorig\d*[:_]|j_bip_[clr]_|j_bip_|j_adj_|def[-_]|org[-_]|cc_base_|valvebiped\.|bip0?1[\s_]*|armature[|:])/i;
function classifyBone(name) {
  let rest = name.replace(BONE_PREFIX, '');
  let side = null;
  if (/左/.test(rest)) side = 'L';
  else if (/右/.test(rest)) side = 'R';
  rest = rest.replace(/[左右]/g, '');
  // VRoid の J_Bip_L_ / J_Bip_R_ は接頭辞に左右が入っている
  const vroid = /^j_bip_([lr])_/i.exec(name);
  if (vroid) side = vroid[1].toUpperCase();
  const tokens = rest
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .split(/[\s_.\-:|]+/)
    .filter(Boolean)
    .map((t) => t.toLowerCase());
  const words = [];
  tokens.forEach((t) => {
    if (t === 'l' || t === 'left') side = side || 'L';
    else if (t === 'r' || t === 'right') side = side || 'R';
    else words.push(t);
  });
  return { side, key: words.join('') };
}
// 部位ごとの呼び名。完全に一致するものだけを使い、ねじり補助（twist）や IK などのボーンは対象にしない
const BONE_PARTS = {
  upperArm: ['upperarm', 'arm', 'uparm', '腕'],
  lowerArm: ['lowerarm', 'forearm', 'elbow', 'arm2', 'ひじ'],
  hand: ['hand', 'wrist', '手首'],
  upperLeg: ['upperleg', 'upleg', 'thigh', '足'],
  lowerLeg: ['lowerleg', 'calf', 'shin', 'knee', 'leg2', 'ひざ'],
  spine: ['spine', 'spine0', 'spine00', 'spine01', '上半身'],
  chest: ['chest', 'upperchest', 'spine1', 'spine02', '上半身2'],
  neck: ['neck', 'neck1', 'neck01', '首'],
  head: ['head', '頭']
};
// 「leg」だけの名前は、Mixamo のように太ももが「upleg」のモデルではすね、それ以外では太ももとみなす
function boneKeyToPart(key, hasUpLeg) {
  if (key === 'leg') return hasUpLeg ? 'lowerLeg' : 'upperLeg';
  return Object.keys(BONE_PARTS).find((part) => BONE_PARTS[part].includes(key)) || null;
}
// 指の種類（3ds Max Biped は Finger0 が親指、Finger1 が人差し指）
function fingerKind(name) {
  const n = name.toLowerCase();
  if (/thumb|親指|finger0/.test(n)) return 'thumb';
  if (/index|人差|人指|finger1/.test(n)) return 'index';
  return 'other';
}

// 自然なAポーズ（腕下ろし）適用＆歩行用ボーン抽出
export function setupNaturalPoseAndBones(root, vrm = null) {
  root.updateMatrixWorld(true);
  const bones = [];
  root.traverse((obj) => {
    if (obj.isBone) bones.push(obj);
  });
  if (bones.length === 0 && !vrm) return null;

  // VRM はヒューマノイド定義の正規化ボーンを使う（軸がモデル間で揃っている）
  const vrmBone = (name) => (vrm && vrm.humanoid ? vrm.humanoid.getNormalizedBoneNode(name) : null);
  // ボーン名から部位と左右を読み取って探す（classifyBone）。見つからなければ従来の名前のパターンで探す
  const hasUpLeg = bones.some((b) => classifyBone(b.name).key === 'upleg');
  const byPart = (part, side) =>
    bones.find((b) => {
      const info = classifyBone(b.name);
      return info.side === side && boneKeyToPart(info.key, hasUpLeg) === part;
    }) || null;
  const findBone = (part, side, vrmName, patterns = []) => {
    if (vrm) return vrmBone(vrmName);
    const found = bones.find((b) => b.userData.sharedHumanoid === vrmName) || byPart(part, side);
    if (found) return found;
    for (const p of patterns) {
      const match = bones.find((b) => p.test(b.name));
      if (match) return match;
    }
    return null;
  };

  const leftUpperArm = findBone('upperArm', 'L', 'leftUpperArm', [/left.*upper.*arm/i, /upperarm_l/i]);
  const rightUpperArm = findBone('upperArm', 'R', 'rightUpperArm', [/right.*upper.*arm/i, /upperarm_r/i]);
  const leftLowerArm = findBone('lowerArm', 'L', 'leftLowerArm', [/left.*(lower.*arm|forearm)/i, /lowerarm_l/i]);
  const rightLowerArm = findBone('lowerArm', 'R', 'rightLowerArm', [/right.*(lower.*arm|forearm)/i, /lowerarm_r/i]);
  const leftUpperLeg = findBone('upperLeg', 'L', 'leftUpperLeg', [/left.*(upper.*leg|thigh)/i, /upperleg_l/i]);
  const rightUpperLeg = findBone('upperLeg', 'R', 'rightUpperLeg', [/right.*(upper.*leg|thigh)/i, /upperleg_r/i]);
  const leftLowerLeg = findBone('lowerLeg', 'L', 'leftLowerLeg', [/left.*(lower.*leg|calf|shin)/i, /lowerleg_l/i]);
  const rightLowerLeg = findBone('lowerLeg', 'R', 'rightLowerLeg', [/right.*(lower.*leg|calf|shin)/i, /lowerleg_r/i]);

  // 背骨と胸（走るときに上体を前へ傾ける）
  const spine = findBone('spine', null, 'spine');
  const chest = findBone('chest', null, 'chest');
  // 首と頭（カメラの向きに顔を向ける）
  const neck = findBone('neck', null, 'neck');
  const head = findBone('head', null, 'head');
  // 手首（拾う動作で指を握る、エモートで手のひらの向きを合わせる）。
  // 名前で見つからなければ、前腕の子のボーンを手首とみなす
  const childJoint = (b) => (b ? nextJoint(b) : null);
  const rightHand = findBone('hand', 'R', 'rightHand') || childJoint(rightLowerArm);
  const leftHand = findBone('hand', 'L', 'leftHand') || childJoint(leftLowerArm);
  debugLog(
    'rig',
    Object.fromEntries(
      Object.entries({
        spine,
        chest,
        neck,
        head,
        rightHand,
        leftUpperArm,
        rightUpperArm,
        leftUpperLeg,
        rightUpperLeg
      }).map(([k, b]) => [k, b ? b.name : 'なし'])
    )
  );

  // Tポーズ（横向き腕）を検出して体側へ自然に下げる
  const relaxArm = (armBone, lowerArmBone) => {
    if (!armBone || !armBone.parent) return;
    const childTarget = lowerArmBone || armBone.children.find((c) => c.isBone) || armBone.children[0];
    if (!childTarget) return;

    armBone.updateWorldMatrix(true, false);
    childTarget.updateWorldMatrix(true, false);

    const pStart = new THREE.Vector3().setFromMatrixPosition(armBone.matrixWorld);
    const pEnd = new THREE.Vector3().setFromMatrixPosition(childTarget.matrixWorld);
    const curDirWorld = pEnd.clone().sub(pStart);
    if (curDirWorld.lengthSq() < 1e-6) return;
    curDirWorld.normalize();

    const sideSign = curDirWorld.x >= 0 ? 1 : -1;
    if (Math.abs(curDirWorld.y) < 0.65) {
      const desiredWorld = new THREE.Vector3(sideSign * 0.3, -0.94, 0.06).normalize();
      const parentWorldQuat = new THREE.Quaternion();
      armBone.parent.getWorldQuaternion(parentWorldQuat);
      const invParent = parentWorldQuat.clone().invert();

      const curLocal = curDirWorld.clone().applyQuaternion(invParent).normalize();
      const desLocal = desiredWorld.clone().applyQuaternion(invParent).normalize();
      const deltaQ = new THREE.Quaternion().setFromUnitVectors(curLocal, desLocal);
      armBone.quaternion.premultiply(deltaQ);
      armBone.updateMatrixWorld(true);
    }
  };

  relaxArm(leftUpperArm, leftLowerArm);
  relaxArm(rightUpperArm, rightLowerArm);
  // 指の曲げ方は、腕を下ろした後の姿勢で求める（T ポーズのままでは手のひらの向きを推定できない）
  const rightFingers = rightHand ? collectFingerBones(rightHand, [leftUpperLeg, rightUpperLeg]) : [];

  // 基準姿勢と、体の左右方向の軸を親ボーン空間へ変換したものを保存する。
  // ボーンのローカル軸はモデルごとに異なるため、ローカルX軸で回すと腕が横に振れる。
  const parentQ = new THREE.Quaternion();
  const storeBase = (b) => {
    if (!b) return null;
    b.parent.getWorldQuaternion(parentQ);
    // アバター空間（ラッパー）の +X（体の左右方向）を親ボーン空間へ
    const axis = new THREE.Vector3(1, 0, 0).applyQuaternion(parentQ.invert()).normalize();
    return { bone: b, baseQuat: b.quaternion.clone(), axis };
  };
  return {
    leftUpperArm: storeBase(leftUpperArm),
    rightUpperArm: storeBase(rightUpperArm),
    leftLowerArm: storeBase(leftLowerArm),
    rightLowerArm: storeBase(rightLowerArm),
    leftUpperLeg: storeBase(leftUpperLeg),
    rightUpperLeg: storeBase(rightUpperLeg),
    leftLowerLeg: storeBase(leftLowerLeg),
    rightLowerLeg: storeBase(rightLowerLeg),
    spine: storeBase(spine),
    rightFingers,
    neck: neck ? { bone: neck, baseQuat: neck.quaternion.clone() } : null,
    head: head && head !== neck ? { bone: head, baseQuat: head.quaternion.clone() } : null,
    // 腕を任意の方向へ向けるとき（エモート）に、前腕の向きを求めるのに使う
    leftHand,
    rightHand,
    leftPalm: palmInHandSpace(leftHand, [leftUpperLeg, rightUpperLeg]),
    rightPalm: palmInHandSpace(rightHand, [leftUpperLeg, rightUpperLeg]),
    chest: chest && chest !== spine ? storeBase(chest) : null,
    hipY: 0
  };
}

// 手首より先のボーン（指）を集め、指を曲げる回転軸を求める。
// 指の向き（ボーンから子ボーンへ）と手のひらの向きの外積を軸にすると、指先が手のひら側へ曲がる。
// 腕を下ろした姿勢では手のひらは体の中心（左右の脚の付け根の中点）を向くとみなす
// 手のひらが向く方向（世界座標）。人差し指と小指の付け根から手の面を求め、親指がある側を手のひら側とする。
// 指の名前が分からなければ、腕を下ろした姿勢で手のひらが体の中心（左右の脚の付け根の中点）を向くとみなす
const isJoint = (o) => o.isBone || o.type === 'Object3D';
// 子のボーンのうち、いちばん離れた位置にあるもの。
// FBXLoader は複数のメッシュが使うボーンの直下に、同じ位置の補助ボーンを追加するため、最初の子を使うと向きが求まらない
const _jointPos = new THREE.Vector3();
const _childPos = new THREE.Vector3();
function nextJoint(bone) {
  bone.getWorldPosition(_jointPos);
  let best = null;
  let bestD = 1e-10;
  bone.children.forEach((c) => {
    if (!isJoint(c)) return;
    const d = c.getWorldPosition(_childPos).distanceToSquared(_jointPos);
    if (d > bestD) {
      bestD = d;
      best = c;
    }
  });
  return best;
}
function palmNormal(hand, legBones) {
  const handPos = hand.getWorldPosition(new THREE.Vector3());
  const tipOf = (root) => {
    let o = root;
    for (let next = nextJoint(o); next; next = nextJoint(o)) o = next;
    return o.getWorldPosition(new THREE.Vector3()).sub(handPos);
  };
  const roots = hand.children.filter(isJoint);
  const byName = (re) => roots.find((r) => re.test(r.name));
  const index = byName(/index|人差|人指/i);
  const little = byName(/little|pinky|小指/i);
  const thumb = byName(/thumb|親指/i);
  if (index && little && thumb) {
    const a = index.getWorldPosition(new THREE.Vector3()).sub(handPos);
    const b = little.getWorldPosition(new THREE.Vector3()).sub(handPos);
    const palm = new THREE.Vector3().crossVectors(a, b);
    if (palm.lengthSq() > 1e-12) {
      palm.normalize();
      if (tipOf(thumb).dot(palm) < 0) palm.negate();
      return { palm, method: 'palm' };
    }
  }
  const center = new THREE.Vector3();
  const legs = legBones.filter(Boolean);
  legs.forEach((l) => center.add(l.getWorldPosition(new THREE.Vector3())));
  if (legs.length) center.divideScalar(legs.length);
  const palm = center.sub(handPos).setY(0);
  if (palm.lengthSq() < 1e-8) palm.set(1, 0, 0);
  return { palm: palm.normalize(), method: 'body' };
}
// 手のひらの向きを、手首のボーンの座標系で保存する（エモートで手のひらの向きを合わせるのに使う）
function palmInHandSpace(hand, legBones) {
  if (!hand) return null;
  hand.updateWorldMatrix(true, true);
  // 左右反転を含む階層でも正しく変換できるよう、クォータニオンではなく行列で戻す
  const inv = hand.matrixWorld.clone().invert();
  return palmNormal(hand, legBones).palm.transformDirection(inv);
}
// 手首より先のボーン（指）を集め、指を曲げる回転軸を求める。
// 指の向きと手のひらの向きの外積を軸にすると、指先が手のひら側へ曲がる
function collectFingerBones(hand, legBones) {
  const fingers = [];
  const pos = new THREE.Vector3();
  const childPos = new THREE.Vector3();
  hand.updateWorldMatrix(true, true);
  const { palm, method } = palmNormal(hand, legBones);
  hand.traverse((b) => {
    // 手に付いたアクセサリーのメッシュなどは除く（VRM の正規化ボーンは Object3D）
    if (b === hand || !isJoint(b)) return;
    const child = nextJoint(b);
    b.getWorldPosition(pos);
    // 先端のボーンは子がないため、親から自分への向きを使う
    const dir = child
      ? child.getWorldPosition(childPos).sub(pos)
      : pos.clone().sub(b.parent.getWorldPosition(childPos));
    if (dir.lengthSq() < 1e-10) return;
    dir.normalize();
    // 指の向きを手のひら側へ倒す回転の軸
    const axisWorld = new THREE.Vector3().crossVectors(dir, palm);
    if (axisWorld.lengthSq() < 1e-6) return;
    // 親の座標系へ行列で戻す。親が左右反転していれば回転の向きも逆になるため、軸を反転する
    const parentM = b.parent.matrixWorld;
    const axis = axisWorld.normalize().transformDirection(parentM.clone().invert());
    if (parentM.determinant() < 0) axis.negate();
    fingers.push({
      bone: b,
      baseQuat: b.quaternion.clone(),
      axis,
      thumb: fingerKind(b.name) === 'thumb',
      index: fingerKind(b.name) === 'index'
    });
  });
  debugLog('rightFingers', { hand: hand.name, method, bones: fingers.map((f) => f.bone.name) });
  if (fingers.length === 0) console.warn('右手の指のボーンが見つかりません', hand.name);
  return fingers;
}

// 衣装テクスチャ切替ボタン処理
btnCycleClothTex.addEventListener('click', () => {
  if (clothMaterialTargets.length === 0) return;
  // 各マテリアルを、それぞれのカラーバリエーションの中で順に切り替える
  clothTextureIndex++;
  const names = new Set();
  clothMaterialTargets.forEach((target) => {
    target.index = (target.index + 1) % target.variants.length;
    const entry = target.variants[target.index];
    target.mat.map = getCachedTexture(entry.dataUrl);
    target.mat.needsUpdate = true;
    names.add(entry.name);
  });
  showToast(`衣装テクスチャ: ${[...names].join(', ')}`);
});

// 法線・マスク・影・発光などベースカラー以外の画像（衣装テクスチャ候補から外す）
const NON_ALBEDO_TEX_RE =
  /(normal|bump|_n\.|_nrm|mask|shadow|_sdw|emi(ss|t)|emission|matcap|outline|rim|spec|metal|rough|smooth|_ao[._]|occlusion|height|alpha|_msk)/i;
// 拡張子・色番号などを除いた比較用の語幹
function texStem(name) {
  // 末尾が色名・番号のときだけ落とす
  const parts = name
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '')
    .split(/[\s_\-.]+/)
    .filter(Boolean);
  const last = parts[parts.length - 1] || '';
  const isVariantSuffix =
    /^(\d+|v\d+|[a-z]\d*|black|white|red|blue|green|yellow|pink|purple|gray|grey|brown|orange|navy|beige|cyan|mint|gold|silver|黒|白|赤|青|緑|黄|桃|紫|灰|茶)$/.test(
      last
    );
  return (parts.length >= 2 && isVariantSuffix ? parts.slice(0, -1) : parts).join('_');
}
// 綴りの差を測る（材質名と .mat 名の表記ゆれ対策）
function editDistance(a, b) {
  const dp = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let prev = dp[0];
    dp[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const tmp = dp[j];
      dp[j] = Math.min(dp[j] + 1, dp[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = tmp;
    }
  }
  return dp[b.length];
}
// モデル側の材質名に対応する .mat を探す（完全一致 → 語順違い → 綴りの差2文字以内）
function findMatInfo(map, name) {
  if (map.has(name)) return map.get(name);
  const sortedKey = (n) => nameTokens(n).sort().join('_');
  const key = sortedKey(name);
  let best = null;
  let bestD = 3;
  for (const [matName, info] of map) {
    if (key && sortedKey(matName) === key) return info;
    const d = editDistance(name, matName);
    if (d < bestD) {
      bestD = d;
      best = info;
    }
  }
  return best;
}
// 全 .mat に共通する接頭辞（アバター名など）を除いたうえで、5文字以上の共通部分が最も長い .mat を返す。
// 眉・目の材質は face / eye / brow を含む .mat を優先する
function findMatInfoLoose(map, name) {
  const names = [...map.keys()];
  if (names.length === 0) return null;
  let prefix = names[0];
  for (const n of names) {
    while (prefix && !n.startsWith(prefix)) prefix = prefix.slice(0, -1);
  }
  const strip = (n) => (prefix && n.startsWith(prefix) ? n.slice(prefix.length) : n).replace(/[^a-z0-9]/g, '');
  const target = strip(name.toLowerCase());
  const longestCommon = (a, b) => {
    let best = 0;
    for (let i = 0; i < a.length; i++) {
      for (let j = 0; j < b.length; j++) {
        let k = 0;
        while (a[i + k] && a[i + k] === b[j + k]) k++;
        if (k > best) best = k;
      }
    }
    return best;
  };
  const wantsFace = /(brow|eye|lash|mayu)/.test(target);
  let best = null;
  let bestScore = 4;
  for (const n of names) {
    let score = longestCommon(target, strip(n));
    if (score < 5) continue;
    if (wantsFace && /(face|eye|brow)/.test(n)) score += 3;
    if (score > bestScore) {
      bestScore = score;
      best = { name: n, info: map.get(n) };
    }
  }
  return best;
}
function nameTokens(name) {
  return name
    .toLowerCase()
    .replace(/\.[a-z0-9]+$/, '')
    .split(/[^a-z0-9\u3040-\u30ff\u4e00-\u9fff]+/)
    .filter((t) => t.length >= 2);
}

// マテリアルが参照する画像のデコード完了を待つ
function waitForTextures(root, timeoutMs = 8000) {
  const pending = [];
  root.traverse((obj) => {
    const mats = materialsOf(obj);
    mats.forEach((m) => {
      const img = m.map && m.map.image;
      if (img && img instanceof HTMLImageElement && !img.complete) {
        pending.push(
          new Promise((resolve) => {
            img.addEventListener('load', resolve, { once: true });
            img.addEventListener('error', resolve, { once: true });
          })
        );
      } else if (m.map && !img) {
        // TextureLoader の読み込み待ち（image が入るまで待つ）
        pending.push(
          new Promise((resolve) => {
            const t0 = performance.now();
            const check = () => (m.map.image || performance.now() - t0 > timeoutMs ? resolve() : setTimeout(check, 50));
            check();
          })
        );
      }
    });
  });
  return Promise.all(pending);
}

// LoadingManager で読み込み中の件数を数え、すべて終わる（成功・失敗を問わない）まで待つ関数を返す
function trackPendingLoads(manager) {
  let active = 0;
  let waiters = [];
  const itemStart = manager.itemStart.bind(manager);
  const itemEnd = manager.itemEnd.bind(manager);
  manager.itemStart = (url) => {
    active++;
    itemStart(url);
  };
  manager.itemEnd = (url) => {
    itemEnd(url);
    active--;
    if (active === 0) {
      waiters.forEach((resolve) => resolve());
      waiters = [];
    }
  };
  return () => (active === 0 ? Promise.resolve() : new Promise((resolve) => waiters.push(resolve)));
}

// 指定した材質グループの三角形を、つながった部分ごとに分け、左右反転した位置に
// 対になる部分があるものだけを残したジオメトリを作る（頂点データは元と共有する）
function buildSymmetricBrowGeometry(geo, materialIndices) {
  const pos = geo.attributes.position;
  if (!pos) return null;
  // FBX から読み込んだ形状は頂点番号表（インデックス）を持たないことが多い。その場合は並び順がそのまま番号になる
  const index = geo.index;
  const vertexAt = (i) => (index ? index.getX(i) : i);
  const total = index ? index.count : pos.count;
  const groups = geo.groups.length ? geo.groups : [{ start: 0, count: total, materialIndex: 0 }];
  const tris = [];
  groups.forEach((g) => {
    if (!materialIndices.includes(g.materialIndex)) return;
    for (let i = g.start; i < g.start + g.count; i += 3)
      tris.push([vertexAt(i), vertexAt(i + 1), vertexAt(i + 2), g.materialIndex]);
  });
  if (tris.length === 0) {
    debugLog('browFilter', { parts: 0, kept: 0, note: '眉の三角形なし' });
    return null;
  }
  // 同じ位置の頂点をまとめて、つながった部分を求める
  const parent = new Map();
  const find = (a) => {
    while (parent.get(a) !== a) {
      parent.set(a, parent.get(parent.get(a)));
      a = parent.get(a);
    }
    return a;
  };
  const union = (a, b) => {
    const ra = find(a);
    const rb = find(b);
    if (ra !== rb) parent.set(ra, rb);
  };
  const keyOf = (v) => `${pos.getX(v).toFixed(5)},${pos.getY(v).toFixed(5)},${pos.getZ(v).toFixed(5)}`;
  tris.forEach(([a, b, c]) =>
    [a, b, c].forEach((v) => {
      const k = keyOf(v);
      if (!parent.has(k)) parent.set(k, k);
    })
  );
  tris.forEach(([a, b, c]) => {
    union(keyOf(a), keyOf(b));
    union(keyOf(b), keyOf(c));
  });
  const comps = new Map();
  tris.forEach((t) => {
    const root = find(keyOf(t[0]));
    if (!comps.has(root)) comps.set(root, { tris: [], sx: 0, sy: 0, sz: 0, n: 0, minX: Infinity, maxX: -Infinity });
    const c = comps.get(root);
    c.tris.push(t);
    for (let k = 0; k < 3; k++) {
      const x = pos.getX(t[k]);
      c.sx += x;
      c.sy += pos.getY(t[k]);
      c.sz += pos.getZ(t[k]);
      c.n++;
      c.minX = Math.min(c.minX, x);
      c.maxX = Math.max(c.maxX, x);
    }
  });
  const list = [...comps.values()].map((c) => ({ ...c, cx: c.sx / c.n, cy: c.sy / c.n, cz: c.sz / c.n }));
  if (list.length < 2) {
    debugLog('browFilter', { parts: list.length, kept: list.length, note: '分割できず' });
    return null;
  }
  const spanX = Math.max(...list.map((c) => c.maxX)) - Math.min(...list.map((c) => c.minX));
  const tol = Math.max(spanX * 0.08, 1e-4);
  // 中心線（左右の中央）は、全体の X の中央とする
  const midX = (Math.max(...list.map((c) => c.maxX)) + Math.min(...list.map((c) => c.minX))) / 2;
  const isMirror = (c, o) =>
    o !== c && Math.abs(2 * midX - o.cx - c.cx) < tol && Math.abs(o.cy - c.cy) < tol && Math.abs(o.cz - c.cz) < tol;
  const paired = list.filter((c) => list.some((o) => isMirror(c, o)));
  // 左右の対のうち、眉毛は一番大きい対。表情用の小さな記号の対は除く
  // （眉毛が複数の部品に分かれている場合に備え、最大の対の半分以上の大きさの対は残す）
  const maxTris = paired.reduce((m, c) => Math.max(m, c.tris.length), 0);
  const kept = paired.filter((c) => c.tris.length >= maxTris * 0.5);
  debugLog('browFilter', {
    parts: list.length,
    paired: paired.length,
    kept: kept.length,
    sizes: list
      .map((c) => c.tris.length)
      .sort((a, b) => b - a)
      .slice(0, 12)
  });
  if (kept.length === 0 || kept.length === list.length) return null;
  const out = new THREE.BufferGeometry();
  Object.entries(geo.attributes).forEach(([name, attr]) => out.setAttribute(name, attr));
  // シェイプキー（反映済みの既定値で形が変わる）も元と共有する
  out.morphAttributes = geo.morphAttributes;
  out.morphTargetsRelative = geo.morphTargetsRelative;
  const idx = [];
  kept.forEach((c) => c.tris.forEach((t) => idx.push(t[0], t[1], t[2])));
  out.setIndex(idx);
  out.addGroup(0, idx.length, kept[0].tris[0][3]);
  out.boundingSphere = geo.boundingSphere;
  return out;
}

// ==========================================
// 表情（[R] のメニューから切り替える）
// VRChat のアバターには表情ごとのシェイプキーがあるため、名前から表情の種類を推定する。
// VRM は Expression（happy など）をそのまま使う
// ==========================================
const EXPRESSION_PRESETS = [
  { id: 'joy', label: '笑顔', vrm: 'happy', pattern: /笑|にこ|ニコ|smile|joy|happy|fun|egao/i },
  { id: 'angry', label: '怒り', vrm: 'angry', pattern: /怒|angry|ikari/i },
  { id: 'sad', label: '悲しみ', vrm: 'sad', pattern: /悲|困|泣|sad|sorrow|cry|komari/i },
  {
    id: 'mouthOpen',
    label: '口を開く',
    vrm: 'aa',
    pattern: /口[開あ]|開口|mouth.?open|jaw.?open|viseme.?aa|(^|[_\s.-])aa($|[_\s.-])|^あ$/i
  },
  { id: 'surprised', label: '驚き', vrm: 'surprised', pattern: /驚|びっくり|ビックリ|surprise|odoroki/i },
  { id: 'wink', label: 'ウィンク', vrm: 'blinkLeft', pattern: /ウィンク|ｳｨﾝｸ|wink/i, single: true },
  {
    id: 'blink',
    label: '目を閉じる',
    vrm: 'blink',
    pattern: /まばたき|瞬き|まぶた|瞼|目閉じ|閉じ目|blink|eyes?.*close|close.*eyes?/i
  },
  { id: 'jito', label: 'ジト目', vrm: 'relaxed', pattern: /じと|ジト|jito|半目/i }
];
const SIDED_MORPH = /([_.\s-](l|r|left|right)$)|左|右/i;
const AUTO_BLINK_KEY = 'clubroom-walkthrough:auto-blink';
export let autoBlinkEnabled = true;
try {
  autoBlinkEnabled = localStorage.getItem(AUTO_BLINK_KEY) !== 'false';
} catch {}
const NEMESIS_NAME = /nemesis|ネメシス/i;
const NEMESIS_PRESET_NAMES = {
  joy: ['笑い', 'にこり'],
  angry: ['怒り'],
  sad: ['困る'],
  mouthOpen: ['口開き', '口開け', 'あ'],
  surprised: ['びっくり'],
  wink: ['ウィンク'],
  blink: ['まばたき'],
  jito: ['じと目']
};
function isExpressionMorph(name) {
  return EXPRESSION_PRESETS.some((p) => p.pattern.test(name));
}

// 表情ごとの { mesh, index, base }（base は表情なしのときの重み）、VRM なら Expression 名
let expressionTargets = new Map();
let expressionVrm = null;
let activeExpression = null;
const faceTrackingWeights = new Map();

function collectExpressions(root, vrmInstance, fileName = '') {
  expressionTargets = new Map();
  faceTrackingWeights.clear();
  activeExpression = null;
  expressionVrm = vrmInstance;
  if (!root) return;
  if (vrmInstance && vrmInstance.expressionManager) {
    EXPRESSION_PRESETS.forEach((p) => {
      if (vrmInstance.expressionManager.getExpression(p.vrm)) expressionTargets.set(p.id, p.vrm);
    });
  } else {
    expressionTargets = collectMorphTargets(root, fileName);
  }
  debugLog(
    'expressions',
    Object.fromEntries(
      [...expressionTargets].map(([id, t]) => [
        id,
        typeof t === 'string'
          ? t
          : t.map(
              ({ mesh, index }) =>
                `${mesh.name}:${Object.keys(mesh.morphTargetDictionary).find((k) => mesh.morphTargetDictionary[k] === index)}`
            )
      ])
    )
  );
}

// このアバターで使える表情（メニューに並べる）
export function availableExpressions() {
  return EXPRESSION_PRESETS.filter((p) => expressionTargets.has(p.id)).map(({ id, label }) => ({ id, label }));
}
export function getActiveExpression() {
  return activeExpression;
}
// 同じ表情をもう一度選ぶと元に戻す
export function setExpression(id) {
  activeExpression = id === activeExpression ? null : id;
}

export function toggleAutoBlink() {
  autoBlinkEnabled = !autoBlinkEnabled;
  try {
    localStorage.setItem(AUTO_BLINK_KEY, String(autoBlinkEnabled));
  } catch {}
  showToast(autoBlinkEnabled ? '自動まばたき: オン' : '自動まばたき: オフ');
}

export function setFaceTrackingWeights(weights) {
  faceTrackingWeights.clear();
  if (!weights) return;
  Object.entries(weights).forEach(([id, weight]) => {
    faceTrackingWeights.set(id, THREE.MathUtils.clamp(weight, 0, 1));
  });
}

// 表情を滑らかに切り替える（毎フレーム呼ぶ）
export function getLocalExpressionBindings() {
  return { targets: expressionTargets, vrm: expressionVrm };
}
export function getLocalExpressionInput() {
  return { expression: activeExpression, face: Object.fromEntries(faceTrackingWeights), blink: autoBlinkEnabled };
}

// ==========================================
// Unity のシェイプキー既定値の読み取り
// VRChat 向けアバターは、表情用パーツ（怒りマークなど）をシェイプキーで隠している。
// その値は .prefab（m_BlendShapeWeights）と、既定の表情アニメーション（.anim）に書かれている
// ==========================================
let pendingBlendShapeDefaults = null;
async function readUnityBlendShapeDefaults(fileEntries, targetModel) {
  const result = { byIndex: new Map(), byName: new Map(), sources: [] }; // メッシュ名 → Map(番号|名前 → 0〜1)
  const setIndex = (mesh, idx, value) => {
    if (!result.byIndex.has(mesh)) result.byIndex.set(mesh, new Map());
    result.byIndex.get(mesh).set(idx, value / 100);
  };
  const setName = (mesh, name, value) => {
    if (!result.byName.has(mesh)) result.byName.set(mesh, new Map());
    result.byName.get(mesh).set(name, value / 100);
  };

  // モデルの GUID（.unitypackage なら付いている。フォルダなら .fbx.meta から読む）
  let modelGuid = (targetModel.guid || '').toLowerCase();
  const metaEntry = fileEntries.find(
    (f) =>
      f.name.toLowerCase() === `${targetModel.name.toLowerCase()}.meta` &&
      (f.path === `${targetModel.path}.meta` || !fileEntries.some((g) => g !== f && g.name === f.name))
  );
  const idToName = new Map(); // SkinnedMeshRenderer の内部 ID → メッシュ名
  if (metaEntry) {
    const meta = await metaEntry.blob.text();
    if (!modelGuid) modelGuid = ((meta.match(/^guid:\s*([a-f0-9]{32})/m) || [])[1] || '').toLowerCase();
    // 新しい形式: internalIDToNameTable / 古い形式: fileIDToRecycleName
    for (const m of meta.matchAll(/-\s*first:\s*\r?\n\s*137:\s*(-?\d+)\s*\r?\n\s*second:\s*(.+)/g))
      idToName.set(m[1], m[2].trim());
    for (const m of meta.matchAll(/^\s*(137\d{5}):\s*(.+)$/gm)) idToName.set(m[1], m[2].trim());
  }

  // .prefab: 通常のプレハブ（SkinnedMeshRenderer に重みが直接ある）と、モデルを元にしたプレハブ（変更点として書かれる）
  let bestPrefab = null;
  let prefabsSkipped = 0;
  for (const f of fileEntries.filter((e) => /\.prefab$/i.test(e.name))) {
    const txt = await f.blob.text();
    // モデルの GUID が分かっていれば、そのモデルを参照していないプレハブ（小物・別衣装など）は解析しない。
    // 正規表現での解析は、文字列の検索よりはるかに重い
    if (modelGuid && !txt.includes(modelGuid)) {
      prefabsSkipped++;
      continue;
    }
    const weights = []; // [mesh, idx, value]
    // 変更点（m_Modifications）
    for (const m of txt.matchAll(
      /target:\s*\{fileID:\s*(-?\d+),\s*guid:\s*([a-f0-9]{32})[^}]*\}\s*\r?\n\s*propertyPath:\s*m_BlendShapeWeights\.Array\.data\[(\d+)\]\s*\r?\n\s*value:\s*([-\d.eE]+)/g
    )) {
      if (modelGuid && m[2].toLowerCase() !== modelGuid) continue;
      const mesh = idToName.get(m[1]);
      if (mesh) weights.push([mesh, Number(m[3]), Number(m[4])]);
    }
    // 直接の値（GameObject 名 → SkinnedMeshRenderer）
    const goNames = new Map();
    for (const m of txt.matchAll(/--- !u!1 &(-?\d+)[\s\S]*?m_Name:\s*(.+)/g)) goNames.set(m[1], m[2].trim());
    for (const block of txt.split(/(?=--- !u!137 &)/).filter((b) => b.startsWith('--- !u!137'))) {
      const go = (block.match(/m_GameObject:\s*\{fileID:\s*(-?\d+)/) || [])[1];
      const meshGuid = ((block.match(/m_Mesh:\s*\{[^}]*guid:\s*([a-f0-9]{32})/) || [])[1] || '').toLowerCase();
      if (modelGuid && meshGuid && meshGuid !== modelGuid) continue;
      const list = block.match(/m_BlendShapeWeights:[ \t]*\r?\n((?:[ \t]*-[ \t]+[+\d.eE-]+[ \t]*\r?\n)+)/);
      const name = goNames.get(go);
      if (!list || !name) continue;
      list[1]
        .trim()
        .split(/\r?\n/)
        .forEach((line, i) => weights.push([name, i, Number(line.replace(/^\s*-\s+/, ''))]));
    }
    const nonZero = weights.filter((w) => w[2] !== 0).length;
    if (nonZero > 0 && (!bestPrefab || nonZero > bestPrefab.nonZero)) bestPrefab = { name: f.name, weights, nonZero };
  }
  if (bestPrefab) {
    bestPrefab.weights.forEach(([mesh, idx, v]) => setIndex(mesh, idx, v));
    result.sources.push(`${bestPrefab.name}(${bestPrefab.nonZero})`);
  }

  // 既定の表情アニメーション（名前に default を含むもの）。シェイプキー名で指定されている
  const animFiles = fileEntries.filter((e) => /\.anim$/i.test(e.name) && /default/i.test(e.name));
  // 同名のアニメーションが複数あれば、モデルと同じフォルダ階層に近いものを優先する
  const modelRoot = targetModel.path.split('/').slice(0, 2).join('/');
  animFiles.sort((a, b) => (b.path.startsWith(modelRoot) ? 1 : 0) - (a.path.startsWith(modelRoot) ? 1 : 0));
  const usedAnimNames = new Set();
  for (const f of animFiles) {
    if (usedAnimNames.has(f.name)) continue;
    usedAnimNames.add(f.name);
    const txt = await f.blob.text();
    let count = 0;
    for (const block of txt.split(/\n\s*-\s*curve:/).slice(1)) {
      const attr = (block.match(/attribute:\s*blendShape\.(.+)/) || [])[1];
      if (!attr) continue;
      const path = ((block.match(/path:\s*(.*)/) || [])[1] || '').trim();
      const value = Number((block.match(/value:\s*([-\d.eE]+)/) || [])[1]);
      if (Number.isNaN(value)) continue;
      setName(path.split('/').pop(), attr.trim(), value);
      count++;
    }
    if (count) result.sources.push(`${f.name}(${count})`);
  }
  debugLog('blendShapes', { sources: result.sources, metaMeshes: idToName.size, prefabsSkipped });
  return result.sources.length ? result : null;
}
// 読み取った既定値をモデルのシェイプキーへ反映する（メッシュ名で対応付け）
function applyBlendShapeDefaults(model, defaults) {
  let applied = 0;
  model.traverse((obj) => {
    if (!obj.isMesh || !obj.morphTargetInfluences) return;
    const byIdx = defaults.byIndex.get(obj.name);
    if (byIdx) {
      byIdx.forEach((v, i) => {
        if (i < obj.morphTargetInfluences.length) {
          obj.morphTargetInfluences[i] = v;
          applied++;
        }
      });
    }
    const byName = defaults.byName.get(obj.name);
    if (byName && obj.morphTargetDictionary) {
      byName.forEach((v, name) => {
        const i = obj.morphTargetDictionary[name];
        if (i !== undefined) {
          obj.morphTargetInfluences[i] = v;
          applied++;
        }
      });
    }
  });
  debugLog('blendShapesApplied', { applied });
}

// 描画しない材質（重ね描き用メッシュで眉毛以外の部分に使う）
const HIDDEN_MATERIAL = new THREE.MeshBasicMaterial({ visible: false });

// 重みが0のシェイプキーを捨てて GPU 転送と描画を軽くする。
// 体型調整などで重みが入っているものと、表情の切り替えに使うものだけ残す
function pruneMorphTargets(root) {
  let removed = 0;
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.geometry || !obj.geometry.morphAttributes) return;
    const g = obj.geometry;
    const keys = Object.keys(g.morphAttributes);
    if (keys.length === 0) return;
    const influences = obj.morphTargetInfluences || [];
    const names = [];
    Object.entries(obj.morphTargetDictionary || {}).forEach(([name, i]) => {
      names[i] = name;
    });
    const keep = influences
      .map((w, i) => (Math.abs(w) > 1e-4 || isExpressionMorph(names[i] || '') ? i : -1))
      .filter((i) => i >= 0);
    const total = (g.morphAttributes[keys[0]] || []).length;
    removed += total - keep.length;
    if (keep.length === 0) {
      g.morphAttributes = {};
      obj.morphTargetInfluences = undefined;
      obj.morphTargetDictionary = undefined;
    } else {
      keys.forEach((k) => {
        g.morphAttributes[k] = keep.map((i) => g.morphAttributes[k][i]);
      });
      const dict = {};
      Object.entries(obj.morphTargetDictionary || {}).forEach(([name, i]) => {
        const ni = keep.indexOf(i);
        if (ni >= 0) dict[name] = ni;
      });
      obj.morphTargetDictionary = dict;
      obj.morphTargetInfluences = keep.map((i) => influences[i]);
    }
  });
  return removed;
}

let mountCount = 0; // 表示に成功したアバターの数（保管の判定に使う）
const FACE_TEX_RE = /(face|eye|lash|brow|iris|顔|目|瞳)/i;
const BROW_RE = /(brow|mayu|眉)/i;

// 法線マップのみ除外し、マスクやシェード含む全画像を候補に保持（顔・瞳系は後半へ）
function buildTexturePool(imageEntries) {
  const nonNormal = imageEntries.filter((img) => !NON_ALBEDO_TEX_RE.test(img.name));
  const seen = new Set();
  const pool = (nonNormal.length > 0 ? nonNormal : [...imageEntries]).filter((im) => {
    if (seen.has(im.dataUrl)) return false;
    seen.add(im.dataUrl);
    return true;
  });
  return pool.sort((a, b) => (FACE_TEX_RE.test(a.name) ? 1 : 0) - (FACE_TEX_RE.test(b.name) ? 1 : 0));
}

// 輪郭線・涙など、通常時は描かない材質か判定する。隠す理由を返す
function hiddenMaterialReason(mName) {
  // 輪郭線用の材質は隠す。ただし「EyebrowOutline」のように眉や目の線画は残す
  if (/outline/i.test(mName) && !/(brow|mayu|eye|lash|眉|目)/i.test(mName)) return '輪郭線';
  // 涙は表情で表示を切り替える部位のため、通常時は隠す
  if (/(tear|namida|涙)/i.test(mName)) return '涙（表情用）';
  return null;
}

// 不透明の材質ではテクスチャのアルファ（マスク用途が多い）を無視する。
// .mat から判定できない場合は、モデル側の透過設定（アルファマップ等）を使う
function decideRenderMode(oldMat, mName, meshNameLower, matInfo) {
  let renderMode = matInfo ? matInfo.renderMode : null;
  const smallCutoff = matInfo && matInfo.cutoff != null && matInfo.cutoff < 0.05;
  // 名前に Transparent / Alpha を含み、モデル側でも透過指定（アルファマップ等）がある材質は半透明で描く。
  // 表情の記号（怒りマークなど）を透明度で出し入れする材質が多く、不透明で描くと常に見えてしまう
  if ((oldMat.transparent || oldMat.alphaMap || smallCutoff) && /(transparent|alpha)/i.test(mName))
    renderMode = 'transparent';
  // .mat の切り抜き値が既定の0.5から小さく変えてある材質（髪など）は、透明部分を使う設定とみなして切り抜く。
  // 不透明で描くと、画像の透明な領域に残っている色（模様など）が見えてしまう
  if (renderMode !== 'transparent' && smallCutoff) renderMode = 'cutout';
  if (!renderMode) {
    if (oldMat.transparent || oldMat.alphaMap || /transparent/i.test(mName)) renderMode = 'transparent';
    // 眉毛・睫毛はふちが半透明の画像が多く、切り抜くと細い線ごと消えるため半透明で描く
    else if (/(lash|brow|mayu|matsuge|まつ|眉)/i.test(mName + ' ' + meshNameLower)) renderMode = 'transparent';
    else renderMode = 'opaque';
  }
  return renderMode;
}

// 確かな対応が見つからない場合に、材質名・メッシュ名と画像名の一致度から最も近い画像を選ぶ
function guessTextureByName(mName, meshNameLower) {
  const names = mName + ' ' + meshNameLower;
  const isFaceMat = /(face|skin|head|brow|lash|eye|iris|mouth|cheek|顔|肌|目|瞳)/i.test(names);
  const isHairMat = /(hair|\bears?\b|kemomimi|tail|髪|耳|尻尾)/i.test(names);
  const matTokens = nameTokens(names);
  let bestEntry = null;
  let bestScore = -999;
  for (const cand of loadedTexturePool) {
    const cName = cand.name.toLowerCase();
    let score = 0;
    // マテリアル名・メッシュ名と共通する語が多い画像を優先する
    const candTokens = nameTokens(cName);
    for (const t of matTokens) {
      if (candTokens.some((c) => c === t || (t.length >= 4 && (c.includes(t) || t.includes(c))))) score += 15;
    }
    if (isFaceMat && /(face|skin|head|eye|iris|顔|肌|目)/i.test(cName)) score += 30;
    if (!isFaceMat && FACE_TEX_RE.test(cName)) score -= 50;
    if (isHairMat && /(hair|髪|耳)/i.test(cName)) score += 25;
    if (!isFaceMat && !isHairMat && /(cloth|costume|wear|body|main|tex|albedo|base|服|衣装)/i.test(cName)) score += 20;
    if (score > bestScore) {
      bestScore = score;
      bestEntry = cand;
    }
  }
  return bestEntry;
}

// 材質に貼る画像を決める。優先順は .mat → モデル内参照 → 類似名の .mat → 名前からの推定
function resolveMaterialTexture(oldMat, mName, meshNameLower, matInfo, imageEntries, unityMatTexGuidMap) {
  const fromEntry = (entry, source) => ({
    texture: getCachedTexture(entry.dataUrl),
    name: entry.name,
    source,
    browSolid: false
  });

  if (matInfo) {
    const found = imageEntries.find((im) => im.guid && im.guid.toLowerCase() === matInfo.guid);
    if (found) return fromEntry(found, '.mat');
  }
  // モデル内の参照は、読み込んだ画像と実際に結び付いたときだけ使う。
  // FBX 内部の仮名（base_color_texture など）で画像が見つからない場合は使わない
  const mapImage = oldMat.map && oldMat.map.image;
  const byData = mapImage ? imageEntries.find((im) => im.dataUrl === mapImage.src) : null;
  if (oldMat.map && (byData || (mapImage && mapImage.src && mapImage.src.startsWith('data:')))) {
    const texture = oldMat.map;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = renderer.capabilities.getMaxAnisotropy();
    return {
      texture,
      name: byData ? byData.name : texture.name || '埋め込み画像',
      source: 'モデル内参照',
      browSolid: false
    };
  }
  // 眉毛は形状そのものが眉の形をしていることが多い。確かな画像がない場合に別の画像を推定で
  // 貼ると模様が出るため、画像を使わず濃い色で塗る
  if (BROW_RE.test(mName)) return { texture: null, name: '', source: '単色（眉）', browSolid: true };
  // 名前の一部が共通する .mat を探す（例: Hair_Outline → Hair）
  if (!matInfo) {
    const loose = findMatInfoLoose(unityMatTexGuidMap, mName);
    if (loose) {
      const found = imageEntries.find((im) => im.guid && im.guid.toLowerCase() === loose.info.guid);
      if (found) return fromEntry(found, `.mat 類似(${loose.name})`);
    }
  }
  const guessed = loadedTexturePool.length > 0 ? guessTextureByName(mName, meshNameLower) : null;
  if (guessed) return fromEntry(guessed, '名前から推定');
  return { texture: null, name: '', source: 'なし', browSolid: false };
}

// アニメ調のアバターは陰影を強く付けない方が元の見た目に近く、計算も軽い Lambert を使う
function createAvatarMaterial(oldMat, tex, matInfo, renderMode) {
  const tint = matInfo ? matInfo.color : null;
  const mat = new THREE.MeshLambertMaterial({
    map: tex.texture,
    color: tex.browSolid
      ? 0x3f3a3a
      : tint
        ? new THREE.Color().setRGB(tint[0], tint[1], tint[2], THREE.SRGBColorSpace)
        : 0xffffff,
    // .mat で裏面カリングが指定されていれば片面描画にする（描画負荷が半分になる）
    side:
      matInfo && matInfo.cull === 2
        ? THREE.FrontSide
        : matInfo && matInfo.cull === 1
          ? THREE.BackSide
          : THREE.DoubleSide,
    // Unity の切り抜き値を使う。0 でも完全に透明な画素は描かない
    alphaTest:
      renderMode === 'cutout'
        ? THREE.MathUtils.clamp(matInfo?.cutoff ?? 0.5, 1e-6, 1)
        : renderMode === 'transparent'
          ? 0.01
          : 0,
    // 切り抜きの縁のギザギザを、アンチエイリアスで滑らかにする
    alphaToCoverage: renderMode === 'cutout',
    transparent: renderMode === 'transparent',
    depthWrite: renderMode !== 'transparent'
  });
  mat.name = oldMat.name;
  return mat;
}

function logMaterialConversion(obj, oldMat, matInfo, tex, renderMode) {
  // 記録する内容の組み立て自体が重いため、デバッグ時以外は何もしない
  if (!DEBUG) return;
  debugLog('material', {
    mesh: obj.name,
    material: oldMat.name,
    originalType: oldMat.type,
    originalColor: oldMat.color ? '#' + oldMat.color.getHexString() : null,
    originalOpacity: oldMat.opacity,
    originalTransparent: oldMat.transparent,
    originalAlphaTest: oldMat.alphaTest,
    originalMaps: ['map', 'alphaMap', 'emissiveMap', 'specularMap', 'normalMap', 'bumpMap', 'aoMap']
      .filter((k) => oldMat[k])
      .map(
        (k) =>
          `${k}=${oldMat[k].name || (oldMat[k].image && oldMat[k].image.src ? oldMat[k].image.src.slice(0, 40) : '?')}`
      ),
    matFile: matInfo
      ? {
          guid: matInfo.guid,
          renderMode: matInfo.renderMode,
          cull: matInfo.cull,
          cutoff: matInfo.cutoff,
          color: matInfo.color
        }
      : null,
    texture: tex.name || null,
    textureSource: tex.source,
    renderMode,
    tint: matInfo ? matInfo.color : null
  });
}

// 顔・髪以外のパーツは衣装テクスチャ切替ボタンの対象に登録する。
// 切替候補は、元のテクスチャと語幹が同じカラーバリエーションだけに絞る
function registerClothVariants(mat, texName, mName, meshNameLower) {
  const isFaceOrHair = /(face|skin|head|brow|lash|eye|iris|hair|\bears?\b|顔|肌|目|瞳|髪|耳)/i.test(
    mName + ' ' + meshNameLower
  );
  if (isFaceOrHair || !texName) return;
  const stem = texStem(texName);
  const variants = loadedTexturePool.filter((im) => stem.length >= 3 && texStem(im.name) === stem);
  if (variants.length < 2) return;
  const startIndex = Math.max(
    0,
    variants.findIndex((im) => im.name === texName)
  );
  clothMaterialTargets.push({ mat, variants, index: startIndex });
}

// 1つの材質を、アバター表示用の材質へ置き換える
function convertAvatarMaterial(obj, oldMat, ctx) {
  if (!oldMat) return oldMat;
  const mName = (oldMat.name || '').toLowerCase();
  const meshNameLower = (obj.name || '').toLowerCase();
  const hiddenReason = hiddenMaterialReason(mName);
  if (hiddenReason) {
    debugLog('hiddenMaterial', { mesh: obj.name, material: oldMat.name, reason: hiddenReason });
    oldMat.visible = false;
    return oldMat;
  }
  // Unity の .mat があればそれを正とし、なければモデル内のテクスチャ参照を使う
  const matInfo = findMatInfo(ctx.unityMatTexGuidMap, mName);
  // VRM でもモデル内参照の色空間と異方性フィルタを設定するため、先に画像を決める
  const tex = resolveMaterialTexture(oldMat, mName, meshNameLower, matInfo, ctx.imageEntries, ctx.unityMatTexGuidMap);
  if (ctx.vrmInstance) {
    if (oldMat.emissive) oldMat.emissiveIntensity = Math.min(oldMat.emissiveIntensity || 0, 0.25);
    return oldMat;
  }
  const renderMode = decideRenderMode(oldMat, mName, meshNameLower, matInfo);
  const mat = createAvatarMaterial(oldMat, tex, matInfo, renderMode);
  logMaterialConversion(obj, oldMat, matInfo, tex, renderMode);
  registerClothVariants(mat, tex.name, mName, meshNameLower);
  return mat;
}

// 透け眉: 眉毛の材質を、前髪に隠れても薄く見えるよう重ね描きする複製を作る。
// 顔と同じメッシュに入っている場合は、眉毛以外の材質を描かない複製を重ねる
function createBrowOverlay(obj) {
  const isBrowMat = (m) => m && m.visible !== false && m !== HIDDEN_MATERIAL && BROW_RE.test(m.name || '');
  const isMulti = Array.isArray(obj.material);
  const matList = isMulti ? obj.material : [obj.material];
  const singleBrowMesh = !isMulti && BROW_RE.test((obj.name || '').toLowerCase());
  if (!matList.some(isBrowMat) && !singleBrowMesh) return null;

  const overlayMat = (m) => {
    if (!(isBrowMat(m) || singleBrowMesh)) return HIDDEN_MATERIAL;
    const c = m.clone();
    c.transparent = true;
    c.opacity = 0.55;
    c.depthWrite = false;
    c.depthFunc = THREE.AlwaysDepth;
    return c;
  };
  const overlay = obj.clone();
  // 複製した眉のモーフも、表情を駆動する元メッシュと同じ重みを使う
  overlay.morphTargetInfluences = obj.morphTargetInfluences;
  overlay.material = isMulti ? obj.material.map(overlayMat) : overlayMat(obj.material);
  // 眉の材質に含まれる表情用の記号（「＊」など）は Unity では表情設定で隠れているため、
  // 左右で対になっている部分（眉毛）だけを重ね描きする
  const browGeo = buildSymmetricBrowGeometry(
    obj.geometry,
    isMulti ? obj.material.map((m, i) => (isBrowMat(m) ? i : -1)).filter((i) => i >= 0) : [0]
  );
  if (browGeo) overlay.geometry = browGeo;
  overlay.renderOrder = 10;
  overlay.userData.isBrowOverlay = true;
  return overlay;
}

// 輪郭線メッシュ非表示＆頂点カラー除去＆マテリアル自動紐づけ。
// 眉の重ね描きは、走査中に子を追加すると traverse が追加分も辿るため、追加せずに一覧で返す
function prepareAvatarMeshes(model, ctx) {
  const browQueue = [];
  model.traverse((obj) => {
    if (!obj.isMesh) return;
    obj.frustumCulled = false;
    if (/(collider|effect|particle|shadowplane|outline)/i.test(obj.name || '')) {
      debugLog('hiddenMesh', { mesh: obj.name, reason: '名前による除外' });
      obj.visible = false;
      return;
    }
    if (obj.geometry && obj.geometry.attributes && obj.geometry.attributes.color) {
      obj.geometry.deleteAttribute('color');
    }
    obj.material = Array.isArray(obj.material)
      ? obj.material.map((m) => convertAvatarMaterial(obj, m, ctx))
      : convertAvatarMaterial(obj, obj.material, ctx);
    const overlay = createBrowOverlay(obj);
    if (overlay) browQueue.push({ source: obj, overlay });
  });
  return browQueue;
}

function logAvatarMeshes(model) {
  const list = [];
  model.traverse((o) => {
    if (!o.isMesh) return;
    const mats = materialsOf(o)
      .map((m) => m.name)
      .join('+');
    const morph = o.morphTargetDictionary ? Object.keys(o.morphTargetDictionary).length : 0;
    list.push(`${o.name}${o.visible ? '' : '(非表示)'}[${mats}]${morph ? ' morph' + morph : ''}`);
  });
  debugLog('meshes', { list });
}

function avatarNodeKey(node, model) {
  const path = [];
  for (let current = node; current && current !== model; current = current.parent) {
    const siblings = current.parent ? current.parent.children.filter((child) => child.name === current.name) : [];
    path.unshift(`${current.name || current.type}[${siblings.indexOf(current)}]`);
  }
  return path.join('/');
}

function collectAvatarParts(model) {
  const candidates = [];
  const groupedNodes = new Set();
  const addCandidate = (target, key, label) => {
    if (!target.visible || candidates.some((candidate) => candidate.key === key || candidate.target === target)) return;
    candidates.push({ target, key, label: label || target.name || '名前なしパーツ' });
  };
  const hasVisibleMesh = (node) => {
    let found = false;
    node.traverse((child) => {
      if (child.isMesh && child.visible && !child.userData.isBrowOverlay) found = true;
    });
    return found;
  };

  model.traverse((node) => {
    if (!node.name || !AVATAR_PART_NAME_RE.test(node.name) || !node.visible || !hasVisibleMesh(node)) return;
    for (let parent = node.parent; parent && parent !== model; parent = parent.parent) {
      if (groupedNodes.has(parent)) return;
    }
    groupedNodes.add(node);
    addCandidate(node, `node:${avatarNodeKey(node, model)}`, node.name);
  });

  let meshIndex = 0;
  model.traverse((node) => {
    if (!node.isMesh || !node.visible || node.userData.isBrowOverlay) return;
    const index = meshIndex++;
    for (let parent = node.parent; parent && parent !== model; parent = parent.parent) {
      if (groupedNodes.has(parent)) return;
    }
    const nodeKey = avatarNodeKey(node, model);
    addCandidate(node, `mesh:${nodeKey}`, node.name || `メッシュ ${index + 1}`);

    if (!Array.isArray(node.material) || node.material.length < 2) return;
    node.material = node.material.map((material) => material.clone());
    node.material.forEach((material, materialIndex) => {
      const materialLabel = material.name || `材質 ${materialIndex + 1}`;
      addCandidate(
        material,
        `material:${nodeKey}:${materialIndex}`,
        `${node.name || `メッシュ ${index + 1}`} / ${materialLabel}`
      );
    });
  });

  const labelCounts = new Map();
  avatarParts = candidates.map(({ target, key, label }) => {
    const count = (labelCounts.get(label) || 0) + 1;
    labelCounts.set(label, count);
    return { target, key, label: count === 1 ? label : `${label} (${count})` };
  });
  if (pendingAvatarPartSettings) {
    const saved = new Map(pendingAvatarPartSettings.map(({ key, visible }) => [key, visible]));
    avatarParts.forEach((part) => {
      if (saved.has(part.key) && typeof saved.get(part.key) === 'boolean') {
        part.target.visible = saved.get(part.key);
      }
    });
  }
}

// SkinnedMeshのボーン変形を含めた実際のワールド表示サイズから身長 AVATAR_HEIGHT・足元Y=0へ正規化
const AVATAR_HEIGHT = 1.56;
function normalizeAvatarSize(wrapper, model) {
  wrapper.updateMatrixWorld(true);
  const box = new THREE.Box3().setFromObject(wrapper);
  if (box.isEmpty()) return;
  const size = new THREE.Vector3();
  box.getSize(size);
  model.scale.multiplyScalar(AVATAR_HEIGHT / Math.max(size.y, 0.01));
  wrapper.updateMatrixWorld(true);

  const box2 = new THREE.Box3().setFromObject(wrapper);
  const center = new THREE.Vector3();
  box2.getCenter(center);
  model.position.x -= center.x;
  model.position.z -= center.z;
  model.position.y -= box2.min.y;
  wrapper.updateMatrixWorld(true);
}

// 着座時の腰の沈み量を求めるため、股関節の高さを記録する
function recordHipHeight(bones) {
  if (!bones) return;
  if (bones.leftUpperLeg) {
    const hp = new THREE.Vector3();
    bones.leftUpperLeg.bone.getWorldPosition(hp);
    bones.hipY = hp.y;
  } else {
    bones.hipY = AVATAR_HEIGHT * 0.5;
  }
}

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

function centerVrmHairSprings(vrm) {
  const manager = vrm?.springBoneManager;
  const head = vrm?.humanoid?.getRawBoneNode('head');
  if (!manager || !head) return;

  const hairName = /hair|bangs?|fringe|髪/i;
  const updated = [];
  for (const joint of manager.joints) {
    if (joint.center) continue;
    let bone = joint.bone;
    let isHair = false;
    for (; bone && bone !== head; bone = bone.parent) {
      if (hairName.test(bone.name)) isHair = true;
    }
    if (bone === head && isHair) {
      // 基準が未指定の髪は頭を基準にして、移動の慣性で顔に向かって流れ込むのを抑える
      joint.center = head;
      updated.push(joint.bone.name);
    }
  }
  if (updated.length) manager.reset();
  debugLog('hairSpringCenter', { updated });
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

  const browQueue = prepareAvatarMeshes(model, { imageEntries, vrmInstance, unityMatTexGuidMap });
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
  collectAvatarParts(model);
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
  staleObjectUrls = staleObjectUrls.concat(avatarObjectUrls);
  avatarObjectUrls = [];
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
          const dUrl = isTga ? await tgaBlobToPngDataUrl(item.blob) : await optimizeImageBlobToUrl(item.blob, mime);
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
  prewarmTextures(imageEntries.filter((im) => im.guid && matGuids.has(im.guid.toLowerCase())).map((im) => im.dataUrl));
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
      urlMapByName.set(targetModel.name.toLowerCase(), trackObjectUrl(targetModel.blob));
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

export function collectMorphTargets(root, fileName = '') {
  const targets = new Map();
  let isNemesis = NEMESIS_NAME.test(fileName);
  root.traverse((obj) => {
    isNemesis ||= NEMESIS_NAME.test(obj.name);
  });
  root.traverse((obj) => {
    if (!obj.isMesh || !obj.morphTargetDictionary || obj.userData.isBrowOverlay) return;
    const entries = Object.entries(obj.morphTargetDictionary);
    const nemesisEntries = isNemesis ? new Map(entries.map((entry) => [entry[0].split('|').at(-1), entry])) : null;
    EXPRESSION_PRESETS.forEach((p) => {
      let hits = entries.filter(([name]) => p.pattern.test(name));
      if (nemesisEntries) {
        // 完成済みの表情を使い、まぶた・口などの別バリエーションが同時に動くのを防ぐ
        const preset = NEMESIS_PRESET_NAMES[p.id].map((name) => nemesisEntries.get(name)).find(Boolean);
        if (preset) hits = [preset];
      }
      // 左右で分かれたものと両目用があれば両目用を使う。ウィンクは片目だけ使う
      const both = hits.filter(([name]) => !SIDED_MORPH.test(name));
      if (p.single) hits = hits.slice(0, 1);
      else if (both.length) hits = both;
      if (!hits.length) return;
      const list = targets.get(p.id) || [];
      hits.forEach(([, index]) => list.push({ mesh: obj, index, base: obj.morphTargetInfluences[index] }));
      targets.set(p.id, list);
    });
  });
  const explicit = new Map();
  root.traverse((mesh) => {
    if (!mesh.morphTargetInfluences || !Array.isArray(mesh.userData.sharedExpressions)) return;
    for (const b of mesh.userData.sharedExpressions) {
      if (
        !EXPRESSION_PRESETS.some((p) => p.id === b.id) ||
        !Number.isInteger(b.index) ||
        b.index < 0 ||
        b.index >= mesh.morphTargetInfluences.length
      )
        continue;
      const list = explicit.get(b.id) || [];
      list.push({
        mesh,
        index: b.index,
        base: Number.isFinite(b.base) ? b.base : 0,
        weight: Number.isFinite(b.weight) ? Math.max(0, Math.min(1, b.weight)) : 1
      });
      explicit.set(b.id, list);
    }
  });
  let authoritative = false;
  root.traverse((o) => {
    if (o.userData.sharedExpressionSchema === 1) authoritative = true;
  });
  if (authoritative) targets.clear();
  for (const [id, list] of explicit) targets.set(id, list);
  return targets;
}
export function getFaceTrackingState() {
  return Object.fromEntries(faceTrackingWeights);
}

// Portable VRM semantics: annotate raw render bones and morph bindings, not runtime objects.
// Capture model-local transforms before any frame animation or spring simulation.
let sharedRestTransforms = new WeakMap();
function captureSharedRestPose(root) {
  sharedRestTransforms = new WeakMap();
  root.traverse((node) =>
    sharedRestTransforms.set(node, {
      position: node.position.clone(),
      quaternion: node.quaternion.clone(),
      scale: node.scale.clone(),
      morph: node.morphTargetInfluences?.slice()
    })
  );
}
export function annotateSharedVrm(source, target) {
  if (source !== currentAvatarRoot) return;
  const src = [],
    dst = [];
  source.traverse((o) => src.push(o));
  target.traverse((o) => dst.push(o));
  const map = new Map(src.map((o, i) => [o, dst[i]]));
  for (const [original, node] of map) {
    const rest = sharedRestTransforms.get(original);
    if (rest) {
      node.position.copy(rest.position);
      node.quaternion.copy(rest.quaternion);
      node.scale.copy(rest.scale);
      node.updateMatrix();
      if (rest.morph && node.morphTargetInfluences?.length === rest.morph.length)
        node.morphTargetInfluences = rest.morph.slice();
    }
  }
  target.position.set(0, 0, 0);
  target.rotation.set(0, 0, 0);
  for (const [id, bindings] of expressionTargets) {
    if (!Array.isArray(bindings)) continue;
    for (const b of bindings) {
      const node = map.get(b.mesh);
      if (!node?.morphTargetInfluences) continue;
      node.morphTargetInfluences[b.index] = b.base;
      (node.userData.sharedExpressions ??= []).push({ id, index: b.index, base: b.base, weight: 1 });
    }
  }
  target.userData.sharedExpressionSchema = 1;
  for (const [original, node] of map) {
    if (original.isMesh && node.morphTargetInfluences)
      node.userData.sharedMorphWeights = node.morphTargetInfluences.slice();
  }
  for (const [original, node] of map) {
    if (original.userData.isBrowOverlay) node.userData.isBrowOverlay = true;
  }
  if (!currentVrm) {
    // The exact FBX rig chosen at import time must survive glTF renaming
    // (FBX can contain several distinct bones with the same name).
    annotateSharedPoseRig(target, map, riggedBones || defaultAvatarParts);
    return;
  }
  const humanoid = currentVrm.humanoid;
  const model = map.get(currentVrm.scene);
  if (model && humanoid) {
    model.userData.sharedVrmModel = 1;
    for (const [name, bone] of Object.entries(humanoid.humanBones)) {
      const node = map.get(bone.node),
        rest = humanoid.rawRestPose[name];
      if (!node) continue;
      node.userData.sharedHumanoid = name;
      if (rest?.position) node.position.fromArray(rest.position);
      if (rest?.rotation) node.quaternion.fromArray(rest.rotation);
      node.updateMatrix();
    }
    // The recipient reconstructs a fresh normalized rig rather than exporting animated helpers.
    map.get(humanoid.normalizedHumanBonesRoot)?.removeFromParent();
  }
  if (!model) return;
  const definitions = [];
  for (const p of EXPRESSION_PRESETS) {
    const expression = currentVrm.expressionManager?.getExpression(p.vrm);
    if (!expression) continue;
    definitions.push({
      id: p.id,
      name: p.vrm,
      binary: expression.isBinary,
      blink: expression.overrideBlink,
      mouth: expression.overrideMouth,
      look: expression.overrideLookAt
    });
    // three-vrm 3.1.5 stores its binds in _binds.
    for (const bind of expression.binds ?? expression._binds ?? []) {
      if (!Number.isInteger(bind.index)) continue;
      for (const mesh of bind.primitives || []) {
        const node = map.get(mesh);
        if (!node?.morphTargetInfluences || bind.index < 0 || bind.index >= node.morphTargetInfluences.length) continue;
        node.morphTargetInfluences[bind.index] = 0;
        (node.userData.sharedExpressions ??= []).push({
          id: p.id,
          index: bind.index,
          weight: Number.isFinite(bind.weight) ? bind.weight : 1
        });
      }
    }
  }
  for (const node of map.values())
    if (node.isMesh && node.morphTargetInfluences)
      node.userData.sharedMorphWeights = node.morphTargetInfluences.slice();
  model.userData.sharedVrmExpressions = definitions;
  annotateSharedSprings(currentVrm, model, map);
}

export function getAutoBlinkEnabled() {
  return autoBlinkEnabled;
}

function annotateSharedSprings(vrm, model, map) {
  const manager = vrm.springBoneManager;
  if (!manager) return;
  let next = 1;
  const idFor = (original) => {
    const node = map.get(original);
    if (!node) return null;
    return (node.userData.sharedSpringId ??= next++);
  };
  const colliders = [],
    colliderIds = new Map(),
    joints = [];
  for (const joint of manager.joints) {
    const bone = idFor(joint.bone);
    if (bone === null) continue;
    const groups = [];
    for (const group of joint.colliderGroups) {
      const ids = [];
      for (const collider of group.colliders) {
        if (!colliderIds.has(collider)) {
          const parent = idFor(collider.parent),
            shape = collider.shape;
          if (parent === null || !['sphere', 'capsule'].includes(shape.type)) continue;
          const id = colliders.length;
          colliderIds.set(collider, id);
          colliders.push({
            parent,
            type: shape.type,
            offset: shape.offset.toArray(),
            tail: shape.tail?.toArray(),
            radius: shape.radius,
            inside: shape.inside,
            position: collider.position.toArray(),
            rotation: collider.quaternion.toArray(),
            scale: collider.scale.toArray()
          });
        }
        ids.push(colliderIds.get(collider));
      }
      groups.push(ids);
    }
    const { hitRadius, stiffness, gravityPower, gravityDir, dragForce } = joint.settings;
    joints.push({
      bone,
      child: idFor(joint.child),
      center: idFor(joint.center),
      groups,
      hitRadius,
      stiffness,
      gravityPower,
      gravityDir: gravityDir.toArray(),
      dragForce
    });
  }
  model.userData.sharedSprings = { colliders, joints };
}

const SHARED_POSE_JOINTS = [
  'leftUpperArm',
  'rightUpperArm',
  'leftLowerArm',
  'rightLowerArm',
  'leftUpperLeg',
  'rightUpperLeg',
  'leftLowerLeg',
  'rightLowerLeg',
  'spine',
  'chest',
  'neck',
  'head'
];
export function annotateSharedPoseRig(target, map, rig) {
  if (!rig) return;
  let next = 1;
  const idFor = (bone) => {
    const node = map.get(bone);
    if (!node) return null;
    return (node.userData.sharedPoseBoneId ??= next++);
  };
  const encodeJoint = (joint) => {
    if (!joint?.bone) return null;
    const id = idFor(joint.bone);
    if (id === null) return null;
    return {
      id,
      base: joint.baseQuat.toArray(),
      axis: joint.axis?.toArray(),
      thumb: joint.thumb === true,
      index: joint.index === true
    };
  };
  const joints = {};
  for (const key of SHARED_POSE_JOINTS) if (rig[key]) joints[key] = encodeJoint(rig[key]);
  target.userData.sharedPoseRig = {
    version: 1,
    joints,
    leftHand: idFor(rig.leftHand),
    rightHand: idFor(rig.rightHand),
    torsoPivot: idFor(rig.torsoPivot),
    leftPalm: rig.leftPalm?.toArray(),
    rightPalm: rig.rightPalm?.toArray(),
    rightFingers: (rig.rightFingers || []).map(encodeJoint).filter(Boolean),
    hipY: rig.hipY
  };
}
