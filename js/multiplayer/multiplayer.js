import { hooks } from '../core/plugin-host.js';
import { getLocalBlinkClock, validateBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import { nextRemoteFootstep, spatialFootstep } from './remote-footsteps.js';
import { playFootstep } from '../core/audio.js';
import { encodeState, decodeState, PROTOCOL_VERSION } from 'metaroom/multiplayer/state-codec.js';
import { movableFurniture } from '../../structure/room.js';
import {
  readFurniture,
  applyFurniture,
  validateFurniture,
  getFurnitureCarry,
  validateFurnitureCarry,
  advanceRemoteCarry,
  updateCarriedFurniture,
  cancelFurnitureCarry
} from '../room/furniture.js';
import { SharedLocks } from '@metaroom/p2p/shared-locks.js';
import {
  readSharedItems,
  validateSharedItems,
  applySharedItems,
  setUiModal,
  uiModal,
  hideInspect
} from '../room/interact.js';
import { pcBuild } from '../room/pc-station.js';
import { sitState, setSeatOccupiedCheck } from '../player/sitting.js';
import { crouchBlend, deepCrouchBlend, proneBlend, jumpTuck } from '../player/movement.js';
import {
  walkBlend,
  runBlend,
  sprintBlend,
  walkCycle,
  emoteState,
  isSharedEmote,
  getHeadLookState,
  getHandTrackingState
} from '../avatar/pose.js';
import {
  getActiveExpression,
  getFaceTrackingState,
  getAutoBlinkEnabled,
  hiddenAvatarParts,
  clothVariantIndices
} from '../avatar/avatar-loader.js';
import { applyRemoteRack, readEntranceOpen, applyRemoteEntrance } from '../player/movement.js';
import { rackDoor, readFridgeOpen, setFridgeOpen } from '../../structure/room.js';
import { readWhiteboard, applyWhiteboard } from '../player/whiteboard.js';
import { StateSync } from '@metaroom/p2p/state-sync.js';
import { readSharePreference, writeSharePreference, matchSharePreference } from './avatar-share-preference.js';
import {
  MAX_NAME_LENGTH,
  MAX_TEXT_LENGTH,
  cleanText,
  createRateLimiter,
  loadName,
  saveName,
  validateChat
} from 'metaroom/plugins/chat/chat-text.js';
import { showChatMessage } from '../core/chat-overlay.js';
import { removeChatBubble, showChatBubble } from '../core/chat-overlay.js';
import { avatarHeight } from '../avatar/avatar-loader.js';
import {
  currentAvatarRoot,
  avatarSourceIdentity,
  hasAvatarSource,
  setupNaturalPoseAndBones
} from '../avatar/avatar-loader.js';
import {
  borrowLocalAvatar,
  AvatarPool,
  encodeAvatar,
  encryptAvatar,
  decryptAvatar,
  MAX_AVATAR_BYTES,
  AVATAR_MEMORY_BUDGET,
  LOW_MEMORY_AVATAR_DEVICE,
  COMPACT_AVATAR_LIMITS
} from './multiplayer-avatar.js';
import { AvatarController } from '../avatar/avatar-controller.js';
import { createSharedVrmRig, readSharedPoseRig } from '@metaroom/avatar/avatar-rig.js';
import * as THREE from 'three';
import {
  scene,
  camera,
  playerGroup,
  roomLightsOn,
  emptyLightsOn,
  toggleRoomLights,
  toggleEmptyLights
} from '../core/scene.js';
import { fanOn, toggleFan } from '../../structure/room.js';

let sharedDisplay = null;
let peer,
  host = false,
  elapsed = 0,
  offerElapsed = 0;
const links = new Map(),
  remotes = new Map();
export const sharedLocks = new SharedLocks({
  broadcast,
  sendHost: (m) => broadcast(m),
  isHost: () => host,
  self: () => (peer?.open ? peer.id : null)
});
const stateSync = new StateSync({
  broadcast,
  send,
  isHost: () => host,
  authorize: (key, sender) =>
    key === 'room.8.pc' || key.startsWith('furniture.')
      ? sharedLocks.owner(key) === sender
      : !sharedLocks.owner(key) || sharedLocks.owner(key) === sender,
  isConnected: () => !!peer?.open && Array.from(links.values()).some((c) => c.open)
});
const booleanField = (read, toggle) => ({
  read,
  apply: (value) => {
    if (read() !== value) toggle();
  },
  validate: (value) => typeof value === 'boolean'
});
const pool = new AvatarPool(),
  avatarRefs = new Map(),
  offers = new Map(),
  pending = new Map(),
  failedAvatars = new Map();
const decodingAvatars = new Map();
let localAvatar = null,
  avatarGeneration = 0,
  approvedRoot = null,
  observedRoot = null;
let approvedChoice = null,
  preferenceRevision = 0,
  restoreChecked = false;
let encodingAvatar = false,
  encodingAttempt = -1;
let syncInitialized = false;
export function initMultiplayer() {
  if (syncInitialized) return;
  // ほかの参加者が座っている椅子には座らない（腰を下ろした参加者が、座面の近くにいるか）
  setSeatOccupiedCheck((seat) => {
    for (const r of remotes.values()) {
      const sit = r.renderPose?.[0] ?? r.pose?.[0] ?? 0;
      if (sit > 0.3 && Math.hypot(r.mesh.position.x - seat.x, r.mesh.position.z - seat.wz) < 0.45) return true;
    }
    return false;
  });
  stateSync.register(
    'room.7.light',
    booleanField(
      () => emptyLightsOn(7),
      () => toggleEmptyLights(7)
    )
  );
  for (const id of movableFurniture.keys())
    stateSync.register('furniture.' + id, {
      read: () => readFurniture(id),
      apply: (v) => applyFurniture(id, v),
      validate: (v) => validateFurniture(id, v),
      equal: (a, b) => Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((x, i) => x === b[i])
    });
  stateSync.register(
    'room.8.light',
    booleanField(() => roomLightsOn, toggleRoomLights)
  );
  stateSync.register(
    'room.9.light',
    booleanField(
      () => emptyLightsOn(9),
      () => toggleEmptyLights(9)
    )
  );
  stateSync.register(
    'room.8.fan',
    booleanField(() => fanOn, toggleFan)
  );
  stateSync.register('room.8.rack', {
    read: () => !!rackDoor.userData.open,
    apply: applyRemoteRack,
    validate: (v) => typeof v === 'boolean'
  });
  for (const part of ['upper', 'lower'])
    stateSync.register('room.8.fridge.' + part, {
      read: () => readFridgeOpen(part),
      apply: (value) => setFridgeOpen(part, value),
      validate: (value) => typeof value === 'boolean'
    });
  for (const n of [7, 8, 9])
    stateSync.register('room.' + n + '.door', {
      read: () => readEntranceOpen(n),
      apply: (v) => applyRemoteEntrance(n, v),
      validate: (v) => typeof v === 'boolean'
    });
  stateSync.register('room.8.whiteboard', {
    read: readWhiteboard,
    apply: applyWhiteboard,
    validate: (value) =>
      typeof value === 'string' && value.length <= 524288 && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
  });
  stateSync.register('room.8.display', {
    read: () => sharedDisplay,
    apply: (value) => {
      sharedDisplay = value;
      if (value) window.dispatchEvent(new CustomEvent('multiplayer-display', { detail: value }));
    },
    validate: (v) => v === null || safeUrl(v) === v
  });
  stateSync.register('room.8.items', { read: readSharedItems, apply: applySharedItems, validate: validateSharedItems });
  stateSync.register('room.8.pc', {
    read: () => pcBuild.readSharedState(),
    apply: (v) => pcBuild.applySharedState(v),
    validate: (v) => {
      try {
        if (typeof v !== 'string' || v.length > 4096) return false;
        const s = JSON.parse(v);
        return (
          Array.isArray(s.parts) &&
          s.parts.length <= pcBuild.partIds.length &&
          new Set(s.parts).size === s.parts.length &&
          s.parts.every((id) => pcBuild.partIds.includes(id)) &&
          typeof s.powered === 'boolean'
        );
      } catch {
        return false;
      }
    }
  });
  syncInitialized = true;
}
const transfers = new Map(),
  CHUNK = 16 * 1024,
  // アバターの転送は位置などの状態と同じ通信路を通るため、送信待ちを少なく保ち、状態の送信を妨げない
  AVATAR_WINDOW_CHUNKS = 4,
  AVATAR_BUFFER_LIMIT = 64 * 1024,
  MAX_RECEIVING_BYTES = LOW_MEMORY_AVATAR_DEVICE ? COMPACT_AVATAR_LIMITS.maxBytes + 16 : 256 * 1024 * 1024;
let receiveAvatars = true;
function avatarProgress(message) {
  panel.querySelector('[data-avatar-progress]').textContent = message;
}
function refreshTransferTimer(k, t) {
  clearTimeout(t.timer);
  t.timer = setTimeout(() => {
    if (transfers.get(k) === t) {
      transfers.delete(k);
      pending.delete(t.id);
      avatarProgress('アバター受信がタイムアウトした');
    }
  }, 60000);
}

function clearTransfers(id) {
  for (const [k, t] of transfers)
    if (t.id === id) {
      clearTimeout(t.timer);
      transfers.delete(k);
    }
}
function transferKey(m) {
  return m.id + ':' + m.hash;
}
function nextHop(to) {
  return host ? links.get(to) : links.values().next().value;
}
const avatarUploads = new Map(),
  MAX_UPLOADS = 2;
const uploadQueue = [];
function drainUploads() {
  while (avatarUploads.size < MAX_UPLOADS && uploadQueue.length) {
    const { id, hash, compact } = uploadQueue.shift();
    if (members.has(id) && localAvatar?.hash === hash)
      startUpload(id, hash, compact).catch((error) => {
        avatarProgress('送信失敗: ' + String(error?.message || error));
        if (peer?.open) routeAvatar({ type: 'avatar-failed', id: peer.id, to: id, hash });
      });
  }
}
async function startUpload(id, hash, compact = false) {
  if (avatarUploads.has(id) || localAvatar?.hash !== hash) return;
  const a = localAvatar,
    job = { hash, acked: 0 };
  avatarUploads.set(id, job);
  try {
    let variant = a;
    if (
      compact &&
      (a.bytes.byteLength > COMPACT_AVATAR_LIMITS.maxBytes || a.estimated > COMPACT_AVATAR_LIMITS.maxDecoded)
    ) {
      const root = approvedRoot;
      if (!root || root !== currentAvatarRoot) throw Error('アバターが変更されました');
      routeAvatar({ type: 'avatar-wait', id: peer.id, to: id, hash });
      if (!a.compactPromise)
        a.compactPromise = encodeAvatar(
          root,
          'low',
          (size) => {
            if (localAvatar !== a || root !== currentAvatarRoot) throw Error('キャンセル');
            avatarProgress('端末向け軽量化中: ' + size + 'px');
          },
          COMPACT_AVATAR_LIMITS
        ).catch((error) => {
          a.compactPromise = null;
          throw error;
        });
      variant = await a.compactPromise;
    }
    if (localAvatar !== a || avatarUploads.get(id) !== job) return;
    const payload = a.mode === 'private' ? await encryptAvatar(variant.bytes) : { bytes: variant.bytes };
    payload.hash = variant.hash;
    if (localAvatar === a && avatarUploads.get(id) === job) await sendAvatarChunks(id, a, payload, job);
  } finally {
    if (avatarUploads.get(id) === job) avatarUploads.delete(id);
    drainUploads();
  }
}
function cancelUpload(id, hash) {
  if (avatarUploads.get(id)?.hash === hash) avatarUploads.delete(id);
  for (let i = uploadQueue.length - 1; i >= 0; i--)
    if (uploadQueue[i].id === id && uploadQueue[i].hash === hash) uploadQueue.splice(i, 1);
  drainUploads();
}
async function sendAvatarChunks(to, a, payload, job) {
  const c = nextHop(to);
  if (!c?.open) return;
  const bytes = new Uint8Array(payload.bytes),
    base = { id: peer.id, to, hash: a.hash };
  const active = () => c.open && localAvatar === a && avatarUploads.get(to) === job && members.has(to);
  if (!active()) return;
  if (
    !send(c, {
      ...base,
      type: 'avatar-begin',
      size: bytes.length,
      payloadHash: payload.hash,
      iv: payload.iv,
      key: payload.key
    })
  )
    throw Error('転送開始失敗');
  let lastProgress = 0;
  for (let offset = 0; offset < bytes.length; offset += CHUNK) {
    const deadline = performance.now() + 30000;
    while (active() && offset - job.acked >= CHUNK * AVATAR_WINDOW_CHUNKS) {
      if (performance.now() > deadline) throw Error('受信確認が30秒間ありません');
      await new Promise((r) => setTimeout(r, 20));
    }
    while (active() && (c.bufferSize > 2 || (c.dataChannel?.bufferedAmount || 0) > AVATAR_BUFFER_LIMIT)) {
      if (performance.now() > deadline) throw Error('送信バッファが30秒間解放されませんでした');
      await new Promise((r) => setTimeout(r, 30));
    }
    if (!active()) return;
    const chunk = bytes.slice(offset, offset + CHUNK);
    if (!send(c, { ...base, type: 'avatar-chunk', offset, bytes: chunk.buffer })) throw Error('チャンク送信失敗');
    if (offset % (CHUNK * 8) === 0) await new Promise((resolve) => setTimeout(resolve, 0));
    const now = performance.now();
    if (now - lastProgress > 250 || offset + chunk.length === bytes.length) {
      lastProgress = now;
      avatarProgress('送信中: ' + Math.floor((job.acked / bytes.length) * 100) + '%');
    }
  }
  const deadline = performance.now() + 30000;
  while (active() && job.acked < bytes.length) {
    if (performance.now() > deadline) throw Error('最終チャンクの受信確認がありません');
    await new Promise((r) => setTimeout(r, 20));
  }
  if (active()) avatarProgress('全チャンク受信確認済み・モデル展開待ち');
}
const members = new Set(),
  outgoing = new Map(),
  incoming = new Map();
let screenStream = null;
const screenEvent = (stream, id) =>
  window.dispatchEvent(new CustomEvent('multiplayer-screen', { detail: { stream, id } }));
function closeMedia(map, id) {
  const c = map.get(id);
  map.delete(id);
  c?.close();
  if (map === incoming) screenEvent(null, id);
}
function closeCall(id) {
  closeMedia(outgoing, id);
  closeMedia(incoming, id);
}
function bindCall(c, map) {
  map.set(c.peer, c);
  if (map === incoming)
    c.on('stream', (stream) => {
      if (map.get(c.peer) === c) screenEvent(stream, c.peer);
    });
  const end = () => {
    if (map.get(c.peer) === c) {
      map.delete(c.peer);
      if (map === incoming) screenEvent(null, c.peer);
    }
  };
  c.on('close', end);
  c.on('error', () => {
    end();
    c.close();
  });
}
function callScreen(id) {
  if (!screenStream || outgoing.has(id) || !peer?.open || !members.has(id)) return;
  const c = peer.call(id, screenStream, { metadata: { kind: 'screen' } });
  if (c) bindCall(c, outgoing);
}
// 参加した直後の一覧では、すでにいる参加者を「参加しました」と知らせない
let membersKnown = false;
function updateMembers(ids) {
  const next = new Set(ids.filter((id) => typeof id === 'string' && id.length <= 80 && id !== peer?.id).slice(0, 7));
  for (const id of members)
    if (!next.has(id)) {
      systemMessage(memberLabel(id) + ' が退出しました');
      closeCall(id);
      remove(id);
    }
  // 表示名は接続の直後に届くため、少し待ってから知らせる
  for (const id of next)
    if (membersKnown && !members.has(id))
      setTimeout(() => {
        if (members.has(id)) systemMessage(memberLabel(id) + ' が参加しました');
      }, 1500);
  members.clear();
  for (const id of next) members.add(id);
  membersKnown = true;
  panel.querySelector('[data-count]').textContent = '参加者: ' + (members.size + 1);
  for (const id of members) callScreen(id);
}
function publishMembers() {
  if (!peer?.open) return;
  const ids = [
    peer.id,
    ...Array.from(links.values())
      .filter((c) => c.open)
      .map((c) => c.peer)
  ];
  updateMembers(ids);
  broadcast({ type: 'members', ids });
}
export function shareScreen(stream) {
  for (const id of outgoing.keys()) closeMedia(outgoing, id);
  screenStream = stream;
  if (stream) for (const id of members) callScreen(id);
}
// 共有したときは 'ok'、未接続のときは 'offline'、共有できない URL のときは 'invalid' を返す
export function shareDisplayUrl(url) {
  if (!peer?.open) return 'offline';
  const safe = safeUrl(url);
  if (!safe) return 'invalid';
  sharedDisplay = safe;
  return 'ok';
}
function safeUrl(value) {
  try {
    if (typeof value !== 'string' || value.length > 2048) return null;
    const u = new URL(value);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash) return null;
    return u.href;
  } catch {
    return null;
  }
}
const panel = document.createElement('dialog');
panel.className = 'game-dialog';
panel.dataset.kind = 'multiplayer';
panel.setAttribute('aria-label', 'マルチプレイ');
panel.innerHTML =
  '<h2>マルチプレイ</h2><div class="game-dialog-content multiplayer-form"><p data-count>参加者: 0</p><p data-status role="status">未接続</p><label>招待コード</label><div class="multiplayer-row"><input aria-label="招待コード" autocomplete="off" maxlength="8" autocapitalize="characters" placeholder="8文字のコード"><button class="btn" data-copy>リンクをコピー</button><button class="btn" data-qr aria-expanded="false">QR</button></div><div class="multiplayer-qr" data-qr-box hidden></div><div class="multiplayer-row"><button class="btn btn-blue" data-host>ルーム作成</button><button class="btn" data-join>参加</button><button class="btn btn-slate" data-leave>退出</button></div><label>表示名</label><div class="multiplayer-row"><input data-name aria-label="表示名" autocomplete="nickname" maxlength="' +
  MAX_NAME_LENGTH +
  '" placeholder="ほかの参加者に表示する名前"></div><label>アバター共有</label><div class="multiplayer-row"><select data-avatar aria-label="アバター共有"><option value="local">共有しない</option><option value="private">Private（暗号化）</option><option value="public">Public（通常転送）</option></select><button class="btn" data-apply>適用</button></div><label>共有画質</label><div class="multiplayer-row"><select data-quality aria-label="共有画質"><option value="original">オリジナル</option><option value="high">高</option><option value="medium" selected>中</option><option value="low">低</option></select></div><p data-avatar-progress role="status"></p><button class="btn" data-avatar-cancel>共有・受信を停止</button></div><div class="game-dialog-actions"><button class="btn" data-close>閉じる</button></div>';
document.body.append(panel);

// ------------------------------------------
// 表示名とチャット
// ------------------------------------------
const names = new Map(); // 参加者の ID → 表示名
const chatLimiter = createRateLimiter();
const nameInput = panel.querySelector('[data-name]');
nameInput.value = loadName(localStorage);
const myName = () => cleanText(nameInput.value, MAX_NAME_LENGTH);
// 画面共有の選択などで使用する、参加者の表示名（未設定なら ID の先頭）
export function memberLabel(id) {
  return names.get(id) || '参加者 ' + String(id).slice(0, 8);
}
function appendChat(label, text, self = false) {
  showChatMessage({ name: label, text, kind: self ? 'self' : 'chat' });
}
const systemMessage = (text) => showChatMessage({ text, kind: 'system' });
// 吹き出しを出す頭の上の位置。共有アバターがあればその高さ、なければ標準の高さを使用する
const BUBBLE_GAP = 0.28;
const remoteHead = (id) => (target) => {
  const r = remotes.get(id);
  if (!r) return null;
  const height = avatarRefs.get(id)?.height ?? avatarHeight;
  return target.set(r.mesh.position.x, r.mesh.position.y - 0.72 + height + BUBBLE_GAP, r.mesh.position.z);
};
const selfHead = (target) =>
  target.set(playerGroup.position.x, playerGroup.position.y + avatarHeight + BUBBLE_GAP, playerGroup.position.z);
function rememberName(id, name) {
  if (name) names.set(id, name);
  else names.delete(id);
  window.dispatchEvent(new CustomEvent('multiplayer-names'));
}
// 表示名を全員へ知らせる。参加者はホストへ送り、ホストが送信者の ID を付けて中継する
function sendProfile() {
  if (!peer?.open) return;
  const name = myName();
  broadcast(host ? { type: 'profile', id: peer.id, name } : { type: 'profile', name });
}
nameInput.addEventListener('change', () => {
  saveName(localStorage, nameInput.value);
  nameInput.value = myName() || '';
  sendProfile();
});
// チャットの画面（chat-overlay.js）で入力された発言を送る
window.addEventListener('chat-send', ({ detail }) => {
  const text = cleanText(detail, MAX_TEXT_LENGTH);
  if (!text) return;
  if (!peer?.open || !links.size) {
    systemMessage('ルームに接続していないため、送信できません（マルチのパネルから参加）');
    return;
  }
  if (!chatLimiter.allow(peer.id)) {
    systemMessage('送信の間隔が短すぎます');
    return;
  }
  const name = myName();
  broadcast(host ? { type: 'chat', id: peer.id, name, text } : { type: 'chat', name, text });
  appendChat(name || '自分', text, true);
  showChatBubble('self', text, selfHead);
});
// チャットと表示名のメッセージを処理したら true を返す
function receiveSocial(c, m) {
  if (m.type !== 'chat' && m.type !== 'profile') return false;
  const sender = host ? c.peer : m.id;
  if (typeof sender !== 'string' || sender === peer?.id || (host && !members.has(sender))) return true;
  if (m.type === 'profile') {
    const name = cleanText(m.name, MAX_NAME_LENGTH);
    rememberName(sender, name);
    if (host) broadcast({ type: 'profile', id: sender, name }, c.peer);
    return true;
  }
  const chat = validateChat(m);
  if (!chat || (host && !chatLimiter.allow(sender))) return true;
  if (chat.name) rememberName(sender, chat.name);
  if (host) broadcast({ type: 'chat', id: sender, name: chat.name, text: chat.text }, c.peer);
  // プラグインはフック chat:receive で発言を書き換えられる。null を返すと表示しない
  const shown = hooks.applyFilters('chat:receive', { name: memberLabel(sender), text: chat.text }, sender);
  if (!shown) return true;
  appendChat(shown.name, shown.text);
  showChatBubble(sender, shown.text, remoteHead(sender));
  return true;
}
const input = panel.querySelector('input'),
  status = panel.querySelector('[data-status]');
const button = document.createElement('button');
button.className = 'btn';
button.innerHTML = '<i class="icon fa-solid fa-users" aria-hidden="true"></i><span>マルチ</span>';
document.querySelector('.toolbar').append(button);
function openPanel() {
  if (uiModal || panel.open) return false;
  document.exitPointerLock?.();
  hideInspect();
  setUiModal(true);
  panel.showModal();
  return true;
}
button.onclick = openPanel;
panel.addEventListener('close', () => setUiModal(false));
panel.querySelector('[data-close]').onclick = () => panel.close();
let starting = false,
  sessionGeneration = 0;
function refreshConnectionUi() {
  const active = starting || !!peer;
  for (const key of ['host', 'join']) panel.querySelector('[data-' + key + ']').disabled = active;
  panel.querySelector('[data-leave]').disabled = !active;
  const canInvite = host && peer?.open;
  panel.querySelector('[data-copy]').disabled = panel.querySelector('[data-qr]').disabled = !canInvite;
  if (!canInvite) showQr(false);
  input.readOnly = active;
}
const say = (s) => {
  status.textContent = s;
  refreshConnectionUi();
};
refreshConnectionUi();
// 招待リンク：開くとこのページでルームに参加する（#join=招待コード）
const INVITE_HASH = /^#join=([A-HJ-NP-Z2-9]{8})$/;
const inviteUrl = () => location.origin + location.pathname + '#join=' + input.value;
panel.querySelector('[data-copy]').onclick = async () => {
  try {
    await navigator.clipboard.writeText(inviteUrl());
    say('招待リンクをコピーした');
  } catch {
    input.select();
  }
};
// 招待リンクの QR コード。ライブラリは初めて表示するときに読み込む
// 接続の表示を更新する処理（refreshConnectionUi）から先に呼ばれるため、要素はその都度取り出す
function showQr(visible) {
  panel.querySelector('[data-qr-box]').hidden = !visible;
  panel.querySelector('[data-qr]').setAttribute('aria-expanded', String(visible));
}
const qrBox = panel.querySelector('[data-qr-box]');
const qrButton = panel.querySelector('[data-qr]');
qrButton.onclick = async () => {
  if (!qrBox.hidden) return showQr(false);
  try {
    const { default: qrcode } = await import('qrcode-generator');
    const qr = qrcode(0, 'M');
    qr.addData(inviteUrl());
    qr.make();
    qrBox.innerHTML = qr.createSvgTag({ cellSize: 4, margin: 2, scalable: true });
    qrBox.firstElementChild.setAttribute('aria-label', '招待リンクの QR コード');
    showQr(true);
  } catch {
    say('QR コードを作れなかった');
  }
};
function releaseAvatar(id) {
  if (pending.has(id) && peer?.open) routeAvatar({ type: 'avatar-cancel', id: peer.id, to: id, hash: pending.get(id) });
  const upload = avatarUploads.get(id);
  if (upload) cancelUpload(id, upload.hash);
  for (let i = uploadQueue.length - 1; i >= 0; i--) if (uploadQueue[i].id === id) uploadQueue.splice(i, 1);
  clearTransfers(id);
  avatarRefs.get(id)?.release();
  avatarRefs.delete(id);
  offers.delete(id);
  pending.delete(id);
  failedAvatars.delete(id);
}
function remove(id) {
  removeChatBubble(id);
  releaseAvatar(id);
  chatLimiter.forget(id);
  if (names.delete(id)) window.dispatchEvent(new CustomEvent('multiplayer-names'));
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.mesh);
  r.mesh.geometry.dispose();
  r.mesh.material.dispose();
  remotes.delete(id);
}
let reconnectTimer = null,
  reconnectAttempt = 0,
  joinCode = null;
function connectToHost(p) {
  return p.connect(joinCode, { reliable: true, metadata: { protocol: PROTOCOL_VERSION } });
}
function scheduleReconnect() {
  if (host || !peer || !joinCode || reconnectTimer) return;
  const p = peer;
  const delay = Math.min(30000, 1000 * 2 ** Math.min(reconnectAttempt++, 5));
  say('再接続待機中');
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (peer !== p || host) return;
    if (p.destroyed) {
      say('再参加が必要です');
      return;
    }
    if (p.disconnected) {
      try {
        p.reconnect();
      } catch {}
      scheduleReconnect();
      return;
    }
    if (!p.open) {
      scheduleReconnect();
      return;
    }
    if (!links.size) {
      try {
        attach(connectToHost(p));
      } catch {
        scheduleReconnect();
      }
    }
  }, delay);
}
function leave() {
  membersKnown = false;
  cancelFurnitureCarry();
  if (names.size) {
    names.clear();
    window.dispatchEvent(new CustomEvent('multiplayer-names'));
  }
  uploadQueue.length = 0;
  avatarUploads.clear();
  receiveAvatars = true;
  sessionGeneration++;
  starting = false;
  clearTimeout(reconnectTimer);
  reconnectTimer = null;
  reconnectAttempt = 0;
  joinCode = null;
  const old = peer;
  peer = undefined;
  sharedLocks.reset();
  stateSync.reset();
  sharedDisplay = null;
  avatarGeneration++;
  localAvatar = null;
  approvedRoot = null;
  // Leaving a room releases model bytes, not the user's sharing choice.
  if (approvedChoice) avatarProgress('共有設定を保持しています');
  for (const id of offers.keys()) releaseAvatar(id);
  shareScreen(null);
  for (const id of incoming.keys()) closeMedia(incoming, id);
  members.clear();
  for (const c of links.values()) c.close();
  links.clear();
  old?.destroy();
  for (const id of remotes.keys()) remove(id);
  panel.querySelector('[data-count]').textContent = '参加者: 0';
  say('未接続');
}
function send(c, msg) {
  if (!c?.open) return false;
  try {
    const payload = msg.type === 'state' ? encodeStateFallback(msg) : msg;
    if (!payload) return false;
    c.send(payload);
    return true;
  } catch (error) {
    console.warn('Multiplayer send failed', error);
    return false;
  }
}
// action が codec の上限を超えたときは、重要度の低い項目から省いて送る（位置と姿勢は必ず届ける）
const OPTIONAL_ACTION_FIELDS = [
  ['face', {}],
  ['hands', null],
  ['hidden', []],
  ['cloth', []],
  ['look', [0, 0]],
  ['params', null]
];
// 共有された衣装テクスチャは data URL だけを受け付ける（外部への読み込みをさせない）
const SAFE_IMAGE_URL = /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/;
const clothTextureLoader = new THREE.TextureLoader();
function applyClothVariants(ref, indices) {
  for (const [target, entry] of ref.clothTargets) {
    const index = indices[target];
    if (!Number.isInteger(index) || index >= entry.images.length) continue;
    let texture = entry.textures[index];
    if (!texture) {
      const base = [...entry.materials][0].map;
      texture = entry.textures[index] = clothTextureLoader.load(entry.images[index]);
      if (base) {
        texture.colorSpace = base.colorSpace;
        texture.flipY = base.flipY;
        texture.wrapS = base.wrapS;
        texture.wrapT = base.wrapT;
        texture.repeat.copy(base.repeat);
        texture.offset.copy(base.offset);
      }
      (ref.clothTextures ??= new Set()).add(texture);
    }
    for (const m of entry.materials) {
      m.map = texture;
      m.needsUpdate = true;
    }
  }
}
function encodeStateFallback(msg) {
  let payload = encodeState(msg);
  if (payload || !msg.action) return payload;
  const action = { ...msg.action };
  for (const [field, empty] of OPTIONAL_ACTION_FIELDS) {
    action[field] = empty;
    payload = encodeState({ ...msg, action });
    if (payload) return payload;
  }
  return encodeState({ ...msg, action: null });
}
function broadcast(msg, except) {
  let payload = msg.type === 'state' ? encodeStateFallback(msg) : msg;
  if (!payload) return;
  for (const [id, c] of links)
    if (id !== except && c.open) {
      if (msg.type === 'state' && (c.bufferSize > 8 || (c.dataChannel?.bufferedAmount || 0) > 512 * 1024)) continue;
      try {
        c.send(payload);
      } catch (error) {
        console.debug('Multiplayer send failed', error);
      }
    }
}
function valid(p) {
  return (
    Array.isArray(p) &&
    p.length === 4 &&
    p.every(Number.isFinite) &&
    Math.abs(p[0]) <= 12 &&
    p[1] >= -1 &&
    p[1] <= 5 &&
    Math.abs(p[2]) <= 12 &&
    Math.abs(p[3]) <= 10000
  );
}
function receive(id, p, pose, action) {
  if (!valid(p) || id === peer?.id) return;
  let r = remotes.get(id);
  if (!r) {
    if (remotes.size >= 7) return;
    const mesh = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.23, 0.95, 4, 8),
      new THREE.MeshLambertMaterial({ color: 0x60a5fa })
    );
    mesh.position.set(p[0], p[1] + 0.72, p[2]);
    scene.add(mesh);
    r = { mesh, target: new THREE.Vector3(), yaw: 0, footsteps: {} };
    remotes.set(id, r);
  }
  r.target.set(p[0], p[1] + 0.72, p[2]);
  r.action =
    action && typeof action === 'object'
      ? {
          id: typeof action.id === 'string' && isSharedEmote(action.id) ? action.id : null,
          t: Number.isFinite(action.t) ? Math.max(0, Math.min(10, action.t)) : 0,
          blend: Number.isFinite(action.blend) ? Math.max(0, Math.min(1, action.blend)) : 0,
          floor: action.floor === true,
          tuck: Number.isFinite(action.tuck) ? Math.max(0, Math.min(1, action.tuck)) : 0,
          blink: action.blink !== false,
          blinkClock: validateBlinkClock(action.blinkClock),
          expression: typeof action.expression === 'string' ? action.expression.slice(0, 64) : null,
          cloth: Array.isArray(action.cloth)
            ? action.cloth.slice(0, 32).map((i) => (Number.isInteger(i) && i >= 0 && i < 16 ? i : 0))
            : [],
          hidden: Array.isArray(action.hidden)
            ? action.hidden.slice(0, 64).filter((i) => Number.isInteger(i) && i >= 0 && i < 256)
            : [],
          look: [0, 1].map((i) =>
            Number.isFinite(action.look?.[i]) ? Math.max(-1.3, Math.min(1.3, action.look[i])) : 0
          ),
          face: Object.fromEntries(
            Object.entries(action.face && typeof action.face === 'object' ? action.face : {})
              .slice(0, 16)
              .filter(([k, v]) => k.length <= 32 && Number.isFinite(v))
              .map(([k, v]) => [k, Math.max(0, Math.min(1, v))])
          )
        }
      : null;
  if (r.action) r.action.params = cleanEmoteParams(action.params);
  if (r.action)
    r.action.hands = Object.fromEntries(
      ['left', 'right']
        .filter(
          (k) =>
            Array.isArray(action.hands?.[k]) && action.hands[k].length === 3 && action.hands[k].every(Number.isFinite)
        )
        .map((k) => [k, action.hands[k].map((v, i) => Math.max(i === 2 ? -0.5 : 0, Math.min(i === 2 ? 0.5 : 1, v)))])
    );
  if (r.action) r.action.carry = validateFurnitureCarry(action.carry);
  r.actionAt = performance.now();
  if (r.action && Number.isInteger(action.steps) && action.steps >= 0 && action.steps <= 0xffffffff) {
    r.action.steps = action.steps;
    const side = nextRemoteFootstep(r.footsteps, action.steps, r.actionAt);
    if (side !== null) {
      camera.updateWorldMatrix(true, false);
      const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      const spatial = spatialFootstep({ x: p[0], y: p[1], z: p[2] }, playerGroup.position, right);
      const run = Number.isFinite(pose?.[5]) ? Math.max(0, Math.min(1, pose[5])) : 0;
      playFootstep(run, side, spatial);
    }
  }
  if (offers.has(id) && !avatarRefs.has(id) && !pending.has(id)) requestAvatar(id);
  r.yaw = p[3];
  if (Array.isArray(pose) && pose.length === 8 && pose.every(Number.isFinite))
    r.pose = pose.map((v, i) => (i === 7 ? Math.max(-10000, Math.min(10000, v)) : Math.max(0, Math.min(1, v))));
}
let stateSequence = 0;
function attach(c) {
  if (links.size >= (host ? 7 : 1) || links.has(c.peer)) {
    c.close();
    return;
  }
  links.set(c.peer, c);
  let last = 0;
  const sequences = new Map();
  const connectTimeout = setTimeout(() => {
    if (!c.open) c.close();
  }, 12000);
  c.on('open', () => {
    if (links.get(c.peer) !== c) {
      c.close();
      return;
    }
    clearTimeout(connectTimeout);
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
    reconnectAttempt = 0;
    say('接続中: ' + links.size + ' 接続');
    if (host) {
      publishMembers();
      for (const [id, o] of offers) if (id !== c.peer) send(c, { type: 'avatar-offer', id, ...o });
      stateSync.initial(c);
      sharedLocks.initial(c);
    }
    stateSync.snapshot();
    sendProfile();
    // 後から参加した人にも、ほかの参加者の表示名を知らせる
    if (host) for (const [id, name] of names) if (id !== c.peer) send(c, { type: 'profile', id, name });
    announceAvatar();
  });
  c.on('data', (m) => {
    if (links.get(c.peer) !== c) return;
    if (ArrayBuffer.isView(m)) m = m.buffer.slice(m.byteOffset, m.byteOffset + m.byteLength);
    if (m instanceof ArrayBuffer) m = decodeState(m);
    if (!m || typeof m !== 'object') return;
    if (m.type === 'protocol-error' && !host) {
      leave();
      say('バージョンが異なります。ページを更新してください。');
      return;
    }
    if (sharedLocks.receive(c, m) || stateSync.receive(m, c.peer, c)) return;
    if (m.type?.startsWith?.('avatar-')) {
      handleAvatar(c, m).catch((error) => console.warn('Avatar transfer failed', error));
      return;
    }
    if (receiveSocial(c, m)) return;
    if (m.type === 'members' && !host && Array.isArray(m.ids)) {
      updateMembers(m.ids);
      return;
    }
    if (m.type === 'display') return;
    if (m.type === 'state') {
      const sender = host ? c.peer : m.id;
      if (
        typeof sender !== 'string' ||
        (!host && !members.has(sender)) ||
        !Number.isInteger(m.seq) ||
        m.seq < 0 ||
        m.seq > 0xffffffff
      )
        return;
      const prev = sequences.get(sender);
      if (prev !== undefined && (m.seq - prev) >>> 0 >= 0x80000000) return;
      if (prev === m.seq) return;
      sequences.set(sender, m.seq);
      const now = performance.now();
      if (host && now - last < 30) return;
      last = now;
      if (host) {
        if (!valid(m.p) || !members.has(c.peer)) return;
        receive(c.peer, m.p, m.pose, m.action);
        broadcast(
          {
            type: 'state',
            seq: m.seq,
            id: c.peer,
            p: m.p,
            pose: remotes.get(c.peer)?.pose,
            action: remotes.get(c.peer)?.action
          },
          c.peer
        );
      } else if (typeof m.id === 'string' && members.has(m.id)) receive(m.id, m.p, m.pose, m.action);
    } else if (!host && m.type === 'leave' && typeof m.id === 'string') {
      sequences.delete(m.id);
      remove(m.id);
    }
  });
  c.on('close', () => {
    clearTimeout(connectTimeout);
    if (links.get(c.peer) !== c) return;
    links.delete(c.peer);
    sharedLocks.drop(c.peer);
    closeCall(c.peer);
    remove(c.peer);
    if (host) {
      broadcast({ type: 'leave', id: c.peer });
      publishMembers();
    } else {
      sharedLocks.reset();
      stateSync.reset();
      updateMembers([]);
      scheduleReconnect();
    }
  });
  c.on('error', () => c.close());
}
async function start(asHost) {
  if (starting || peer) return;
  leave();
  host = asHost;
  const code = input.value.trim().toUpperCase();
  if (!host && !/^[A-HJ-NP-Z2-9]{8}$/.test(code)) {
    say('招待コードを入力');
    return;
  }
  joinCode = host ? null : 'den-room-' + code;
  const generation = ++sessionGeneration;
  starting = true;
  say('接続準備中');
  try {
    const { Peer } = await import('peerjs');
    if (generation !== sessionGeneration) return;
    let retries = 0;
    function createPeer() {
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
      const roomCode = Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) => alphabet[n % 32]).join('');
      const p = asHost ? new Peer('den-room-' + roomCode) : new Peer();
      peer = p;
      p.on('open', () => {
        if (peer !== p) return;
        starting = false;
        if (asHost) {
          input.value = roomCode;
          say('招待リンクを共有して参加を待つ');
        } else {
          say('ルームに接続中');
          attach(connectToHost(p));
        }
      });
      p.on('call', (c) => {
        if (peer !== p || c.metadata?.kind !== 'screen') {
          c.close();
          return;
        }
        const accept = () => {
          if (peer !== p || !members.has(c.peer) || incoming.has(c.peer)) {
            c.close();
            return;
          }
          bindCall(c, incoming);
          c.answer();
        };
        if (members.has(c.peer)) accept();
        else setTimeout(accept, 1200);
      });
      p.on('connection', (c) => {
        if (peer !== p || !asHost) c.close();
        else if (c.metadata?.protocol !== PROTOCOL_VERSION) {
          c.on('open', () => {
            send(c, { type: 'protocol-error', version: PROTOCOL_VERSION });
            setTimeout(() => c.close(), 500);
          });
        } else attach(c);
      });
      p.on('disconnected', () => {
        if (peer !== p) return;
        if (asHost) {
          try {
            p.reconnect();
          } catch {}
        } else scheduleReconnect();
      });
      p.on('error', (e) => {
        if (peer !== p) return;
        if (asHost && e.type === 'unavailable-id' && starting && retries++ < 5) {
          peer = undefined;
          p.destroy();
          createPeer();
          return;
        }
        if (!asHost && !p.destroyed) {
          for (const c of links.values()) if (!c.open) c.close();
          scheduleReconnect();
        } else {
          leave();
          say('接続エラー: ' + e.type);
        }
      });
    }
    createPeer();
  } catch {
    if (generation === sessionGeneration) {
      leave();
      say('PeerJSの読み込みに失敗');
    }
  }
}
panel.querySelector('[data-host]').onclick = () => start(true);
panel.querySelector('[data-join]').onclick = () => start(false);
panel.querySelector('[data-leave]').onclick = leave;
// 招待リンクから開いたときは、パネルを開いてそのまま参加する
const invited = INVITE_HASH.exec(location.hash);
if (invited) {
  history.replaceState(null, '', location.pathname + location.search);
  input.value = invited[1];
  if (openPanel()) void start(false);
}
// タブが裏にある間は描画のループが止まるため、一定間隔で同期だけを続ける（止まると相手からは固まって見える）
let backgroundTimer = null;
let backgroundTick = 0;
document.addEventListener('visibilitychange', () => {
  clearInterval(backgroundTimer);
  backgroundTimer = null;
  if (!document.hidden) return;
  backgroundTick = performance.now();
  backgroundTimer = setInterval(() => {
    const now = performance.now();
    const dt = Math.min(1, (now - backgroundTick) / 1000);
    backgroundTick = now;
    try {
      updateMultiplayer(dt);
    } catch (error) {
      console.warn('Background multiplayer update failed', error);
    }
  }, 250);
});
export function updateMultiplayer(dt) {
  initMultiplayer();
  try {
    sharedLocks.tick();
    stateSync.tick();
  } catch (error) {
    console.warn('Shared state update failed', error);
  }
  if (observedRoot !== currentAvatarRoot) {
    for (const [id, ref] of avatarRefs) {
      if (ref.localSource) {
        ref.release();
        avatarRefs.delete(id);
        const r = remotes.get(id);
        if (r) r.mesh.visible = true;
      }
    }
    observedRoot = currentAvatarRoot;
    preferenceRevision++;
    restoreChecked = false;
    approvedChoice = null;
    avatarGeneration++;
    localAvatar = null;
    approvedRoot = null;
    panel.querySelector('[data-avatar]').value = 'local';
    announceAvatar();
    if (peer?.open) avatarProgress('アバターが変更されたため共有設定を確認中');
  }
  if (!restoreChecked && observedRoot && hasAvatarSource(observedRoot)) {
    restoreChecked = true;
    void restoreSharingChoice(observedRoot);
  }
  ensureSharePayload();
  for (const r of remotes.values()) {
    r.mesh.position.lerp(r.target, 1 - Math.exp(-12 * dt));
    r.mesh.rotation.y +=
      Math.atan2(Math.sin(r.yaw - r.mesh.rotation.y), Math.cos(r.yaw - r.mesh.rotation.y)) * (1 - Math.exp(-12 * dt));
    if (r.pose) {
      if (!r.renderPose) r.renderPose = r.pose.slice();
      for (let i = 0; i < 7; i++) r.renderPose[i] = THREE.MathUtils.damp(r.renderPose[i], r.pose[i], 15, dt);
      const phase = r.pose[7],
        delta = Math.atan2(Math.sin(phase - r.renderPose[7]), Math.cos(phase - r.renderPose[7]));
      r.renderPose[7] += delta * (1 - Math.exp(-20 * dt));
      const [sit, crouch, deep, prone] = r.renderPose;
      r.mesh.scale.y = 1 - Math.max(sit * 0.45, crouch * 0.25, deep * 0.5, prone * 0.75);
      r.mesh.rotation.x = (prone * Math.PI) / 2;
    }
  }
  const carried = [];
  const carriers = new Set();
  const now = performance.now();
  for (const [id, r] of remotes) {
    const carry = r.action?.carry;
    if (!carry || now - r.actionAt > 1500 || sharedLocks.owner('furniture.' + carry.id) !== id) continue;
    carriers.add(id);
    r.renderCarry = advanceRemoteCarry(carry, (now - r.actionAt) / 1000);
    carried.push({
      ...r.renderCarry,
      position: { x: r.mesh.position.x, y: r.mesh.position.y - 0.72, z: r.mesh.position.z },
      heading: r.mesh.rotation.y
    });
  }
  updateCarriedFurniture(carried, dt);
  const updatedMaterials = new Set();
  for (const [id, ref] of avatarRefs) {
    const r = remotes.get(id);
    if (!r) continue;
    const a = { ...r.action, carry: carriers.has(id) ? r.renderCarry : null },
      actor = ref.actor || ref.root;
    const clothKey = (a.cloth || []).join(',');
    if (ref.clothTargets?.size && ref.clothKey !== clothKey) {
      ref.clothKey = clothKey;
      applyClothVariants(ref, a.cloth || []);
    }
    const hiddenKey = (a.hidden || []).join(',');
    if (ref.partNodes?.size && ref.hiddenParts !== hiddenKey) {
      ref.hiddenParts = hiddenKey;
      const hidden = new Set(a.hidden);
      for (const [index, node] of ref.partNodes) node.visible = !hidden.has(index);
    }
    actor.position.copy(r.mesh.position);
    actor.position.y -= 0.72;
    actor.rotation.y = r.mesh.rotation.y;
    try {
      ref.controller.update(dt, {
        pose: r.renderPose,
        action: a,
        actionAge: Math.max(0, (performance.now() - (r.actionAt || performance.now())) / 1000)
      });
      if (!ref.localSource)
        for (const material of ref.animatedMaterials || []) {
          if (!updatedMaterials.has(material)) {
            material.update(dt);
            updatedMaterials.add(material);
          }
        }
    } catch (error) {
      console.warn('Remote avatar update failed', error);
      releaseAvatar(id);
      r.mesh.visible = true;
    }
  }
  offerElapsed += dt;
  if (offerElapsed > 5) {
    offerElapsed = 0;
    if (peer?.open) announceAvatar();
  }
  elapsed += dt;
  if (elapsed < 0.066) return;
  elapsed = 0;
  if (!peer?.open) return;
  const { x, y, z } = playerGroup.position;
  const pose = [sitState.blend, crouchBlend, deepCrouchBlend, proneBlend, walkBlend, runBlend, sprintBlend].map((v) =>
    Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0
  );
  pose.push(Number.isFinite(walkCycle) ? walkCycle % (2 * Math.PI) : 0);
  const state = {
    type: 'state',
    seq: (stateSequence = (stateSequence + 1) >>> 0),
    id: peer.id,
    p: [x, y, z, playerGroup.rotation.y],
    pose,
    action: {
      steps: Math.floor(walkCycle / Math.PI) >>> 0,
      carry: getFurnitureCarry(),
      id: emoteState.id,
      params: cleanEmoteParams(emoteState.params),
      t: emoteState.t,
      blend: emoteState.blend,
      floor: !!sitState.seat?.floor,
      tuck: jumpTuck(),
      blink: getAutoBlinkEnabled(),
      blinkClock: getLocalBlinkClock(),
      expression: getActiveExpression(),
      hidden: hiddenAvatarParts().slice(0, 64),
      cloth: clothVariantIndices().slice(0, 32),
      look: Object.values(getHeadLookState()).map((v) => Math.round(v * 1000) / 1000),
      hands: getHandTrackingState(),
      face: Object.fromEntries(
        Object.entries(getFaceTrackingState())
          .slice(0, 16)
          .map(([k, v]) => [k, Math.round(v * 100) / 100])
      )
    }
  };
  broadcast(state);
}

// Names plus occurrence index preserve duplicate bone names in a model.
function announceAvatar() {
  broadcast({
    type: 'avatar-offer',
    id: peer?.id,
    hash: localAvatar?.hash || null,
    mode: localAvatar?.mode || 'local',
    source: localAvatar?.source || null
  });
}
function getStoredSharingChoice() {
  try {
    return readSharePreference(window.localStorage);
  } catch {
    return null;
  }
}
function storeSharingChoice(value) {
  try {
    writeSharePreference(window.localStorage, value);
  } catch {}
}
function clearSharingChoice() {
  preferenceRevision++;
  restoreChecked = true;
  approvedChoice = null;
  approvedRoot = null;
  avatarGeneration++;
  localAvatar = null;
  storeSharingChoice(null);
  announceAvatar();
}
async function restoreSharingChoice(root) {
  const saved = getStoredSharingChoice();
  if (!saved) return;
  const revision = preferenceRevision;
  try {
    const source = await avatarSourceIdentity(root);
    if (revision !== preferenceRevision || root !== currentAvatarRoot) return;
    const choice = matchSharePreference(saved, source);
    if (!choice) {
      storeSharingChoice(null);
      avatarProgress('別のアバターのため共有しません');
      return;
    }
    approvedChoice = { ...choice, root };
    panel.querySelector('[data-avatar]').value = choice.mode;
    panel.querySelector('[data-quality]').value = choice.quality;
    avatarProgress('前回の共有設定を復元しました');
    ensureSharePayload();
  } catch (error) {
    console.warn('Avatar sharing preference restoration failed', error);
  }
}
function ensureSharePayload() {
  const choice = approvedChoice;
  if (
    !choice ||
    choice.root !== currentAvatarRoot ||
    localAvatar ||
    encodingAvatar ||
    encodingAttempt === avatarGeneration ||
    !peer?.open ||
    ![...links.values()].some((c) => c.open)
  )
    return;
  const gen = avatarGeneration,
    root = choice.root;
  encodingAttempt = gen;
  encodingAvatar = true;
  approvedRoot = root;
  const valid = () => gen === avatarGeneration && root === currentAvatarRoot && approvedChoice === choice;
  void (async () => {
    try {
      const source = await avatarSourceIdentity(root);
      if (!valid()) return;
      if (choice.source && source !== choice.source) {
        clearSharingChoice();
        panel.querySelector('[data-avatar]').value = 'local';
        avatarProgress('アバターの外観が変更されたため再設定してください');
        return;
      }
      const a = await encodeAvatar(root, choice.quality, (size) => {
        if (!valid()) throw Error('キャンセル');
        avatarProgress('変換中: ' + (Number.isFinite(size) ? size + 'px' : 'オリジナル'));
      });
      if (!valid()) return;
      localAvatar = { ...a, mode: choice.mode, source };
      announceAvatar();
      avatarProgress('共有モデル: ' + (a.bytes.byteLength / 1048576).toFixed(1) + ' MiB');
    } catch (error) {
      if (valid()) {
        console.error('Avatar export failed', error);
        approvedRoot = null;
        avatarProgress('アバター変換に失敗: ' + String(error?.message || error).slice(0, 180));
      }
    } finally {
      encodingAvatar = false;
    }
  })();
}
panel.querySelector('[data-apply]').onclick = async () => {
  receiveAvatars = true;
  failedAvatars.clear();
  const mode = panel.querySelector('[data-avatar]').value;
  const quality = panel.querySelector('[data-quality]').value;
  const root = currentAvatarRoot;
  observedRoot = root;
  clearSharingChoice();
  const revision = preferenceRevision;
  if (mode === 'local') {
    avatarProgress('共有しない設定を保存しました');
    return;
  }
  if (!root || !confirm('この共有方法が作者の規約で許可され、不正抽出を完全には防げないことを確認した？')) {
    panel.querySelector('[data-avatar]').value = 'local';
    return;
  }
  try {
    const source = await avatarSourceIdentity(root);
    if (revision !== preferenceRevision || root !== currentAvatarRoot) return;
    approvedChoice = { root, source, mode, quality };
    if (source) storeSharingChoice({ source, mode, quality });
    avatarProgress('共有設定を保存しました。接続時にモデルを準備します');
    ensureSharePayload();
  } catch (error) {
    if (revision === preferenceRevision) {
      panel.querySelector('[data-avatar]').value = 'local';
      avatarProgress('共有設定に失敗: ' + String(error?.message || error).slice(0, 120));
    }
  }
};
function routeAvatar(m, except) {
  if (host) {
    if (m.to) send(links.get(m.to) || {}, m);
    else broadcast(m, except);
  } else broadcast(m);
}
panel.querySelector('[data-avatar-cancel]').onclick = () => {
  receiveAvatars = false;
  uploadQueue.length = 0;
  avatarUploads.clear();
  clearSharingChoice();
  panel.querySelector('[data-avatar]').value = 'local';
  for (const id of [...offers.keys()]) {
    releaseAvatar(id);
    const r = remotes.get(id);
    if (r) r.mesh.visible = true;
  }
  avatarProgress('アバター共有・受信を停止した');
};
async function requestAvatar(id) {
  if (
    !receiveAvatars ||
    pending.has(id) ||
    (LOW_MEMORY_AVATAR_DEVICE && (pending.size > 0 || decodingAvatars.size > 0))
  )
    return;
  const o = offers.get(id);
  if (!o?.hash || !remotes.has(id) || failedAvatars.get(id) === o.hash) return;
  pending.set(id, o.hash);
  setTimeout(() => {
    if (
      pending.get(id) === o.hash &&
      !avatarRefs.has(id) &&
      !transfers.has(id + ':' + o.hash) &&
      !decodingAvatars.has(id)
    ) {
      pending.delete(id);
      if (peer?.open) routeAvatar({ type: 'avatar-cancel', id: peer.id, to: id, hash: o.hash });
    }
  }, 180000);
  const root = currentAvatarRoot;
  let source = null;
  try {
    source = await avatarSourceIdentity(root);
  } catch (error) {
    console.warn('Avatar identity failed', error);
  }
  if (pending.get(id) !== o.hash || offers.get(id) !== o) return;
  if (
    root &&
    root === currentAvatarRoot &&
    ((o.source && source === o.source) || (localAvatar && localAvatar.hash === o.hash))
  ) {
    try {
      attachAvatarRef(id, o.hash, borrowLocalAvatar(root));
      avatarProgress('同一アバターの描画リソースを共有');
      return;
    } catch (error) {
      console.warn('Local avatar reuse failed', error);
    }
  }
  if (pool.entries.has(o.hash)) {
    installAvatar(id, o.hash).catch(() => {
      pending.delete(id);
    });
    return;
  }
  routeAvatar({ type: 'avatar-request', id: peer.id, to: id, hash: o.hash, compact: LOW_MEMORY_AVATAR_DEVICE });
}
async function installAvatar(id, hash, bytes, poolHash = hash) {
  const ref = await pool.acquire(poolHash, bytes);
  try {
    attachAvatarRef(id, hash, ref);
  } catch (error) {
    ref.release();
    throw error;
  }
}
function attachAvatarRef(id, hash, ref) {
  let sharedRig = null;
  try {
    sharedRig = createSharedVrmRig(ref.root);
  } catch (error) {
    console.warn('Shared VRM rig reconstruction failed', error);
  }
  ref.rig = sharedRig?.rig || readSharedPoseRig(ref.root) || setupNaturalPoseAndBones(ref.root);
  ref.humanoid = sharedRig?.humanoid || null;
  if (ref.rig) {
    if (!ref.rig.hipY && ref.rig.leftUpperLeg)
      ref.rig.hipY = ref.rig.leftUpperLeg.bone.getWorldPosition(new THREE.Vector3()).y;
    ref.actor = new THREE.Group();
    ref.actor.add(ref.root);
    const release = ref.release;
    ref.release = () => {
      ref.actor.removeFromParent();
      release();
    };
  }
  const r = remotes.get(id);
  if (!r || offers.get(id)?.hash !== hash || pending.get(id) !== hash) {
    ref.release();
    return;
  }
  ref.animatedMaterials = new Set();
  ref.root.traverse((o) => {
    for (const m of [].concat(o.material || []))
      if (m.isMToonMaterial && typeof m.update === 'function') ref.animatedMaterials.add(m);
  });
  ref.height = Math.max(0.1, new THREE.Box3().setFromObject(ref.root).getSize(new THREE.Vector3()).y);
  // 着せ替えパーツ（共有時に番号を付けた物）。表示状態は相手の状態に合わせて切り替える
  ref.partNodes = new Map();
  ref.root.traverse((o) => {
    if (Number.isInteger(o.userData.sharedPart)) ref.partNodes.set(o.userData.sharedPart, o);
  });
  ref.hiddenParts = '';
  // 衣装テクスチャの切り替え候補（共有時に data URL で入れた物）
  // 同じモデルを使用する参加者どうしでマテリアルを共有しているため、切り替える物だけ参加者ごとに複製する
  ref.clothTargets = new Map();
  const ownMaterials = new Map();
  const own = (m) => {
    const index = m?.userData?.sharedClothVariant;
    const images = m?.userData?.sharedClothImages;
    if (!Number.isInteger(index) || !Array.isArray(images) || images.length > 16) return m;
    if (!images.every((u) => typeof u === 'string' && SAFE_IMAGE_URL.test(u))) return m;
    if (!ownMaterials.has(m)) {
      const copy = m.clone();
      if (copy.isMToonMaterial && typeof copy.update === 'function') ref.animatedMaterials?.add(copy);
      ownMaterials.set(m, copy);
      if (!ref.clothTargets.has(index)) ref.clothTargets.set(index, { materials: new Set(), images, textures: [] });
      ref.clothTargets.get(index).materials.add(copy);
    }
    return ownMaterials.get(m);
  };
  ref.root.traverse((o) => {
    if (o.isMesh) o.material = Array.isArray(o.material) ? o.material.map(own) : own(o.material);
  });
  ref.clothMaterials = [...ownMaterials.values()];
  if (ref.clothMaterials.length) {
    const release = ref.release;
    ref.release = () => {
      for (const texture of ref.clothTextures || []) texture.dispose();
      for (const material of ref.clothMaterials) material.dispose();
      ref.clothMaterials = [];
      ref.clothTextures = null;
      return release.call(ref);
    };
  }
  ref.clothKey = '';
  ref.controller = new AvatarController({
    root: ref.root,
    actor: ref.actor || ref.root,
    rig: ref.rig,
    height: ref.height,
    humanoid: ref.humanoid
  });
  avatarRefs.get(id)?.release();
  avatarRefs.set(id, ref);
  ref.root.traverse((o) => {
    if (o.isMesh) {
      o.castShadow = false;
      o.receiveShadow = false;
    }
  });
  r.mesh.visible = false;
  scene.add(ref.actor || ref.root);
  pending.delete(id);
}
async function handleAvatar(c, m) {
  if (host) m = { ...m, id: c.peer };
  if (typeof m.id !== 'string' || m.id.length > 80 || m.id === peer?.id) return;
  if (m.type === 'avatar-offer') {
    if (!members.has(m.id)) return;
    if (m.hash !== null && (!/^[a-f0-9]{64}$/.test(m.hash) || !['public', 'private'].includes(m.mode))) return;
    if (host) broadcast(m, c.peer);
    if (offers.get(m.id)?.hash === m.hash && offers.get(m.id)?.mode === m.mode) {
      if (m.hash && !avatarRefs.has(m.id) && !pending.has(m.id)) requestAvatar(m.id);
      return;
    }
    releaseAvatar(m.id);
    const r = remotes.get(m.id);
    if (r) r.mesh.visible = true;
    if (m.hash) {
      offers.set(m.id, {
        hash: m.hash,
        mode: m.mode,
        source: typeof m.source === 'string' && m.source.length <= 12000 ? m.source : null
      });
      requestAvatar(m.id);
    }
    return;
  }
  if (typeof m.to !== 'string' || !members.has(m.id)) return;
  if (m.to !== peer?.id) {
    if (host && links.has(m.to)) send(links.get(m.to), m);
    return;
  }
  if (m.type === 'avatar-chunk-ack') {
    const job = avatarUploads.get(m.id);
    if (
      job?.hash === m.hash &&
      Number.isSafeInteger(m.offset) &&
      m.offset >= job.acked &&
      m.offset <= MAX_AVATAR_BYTES + 16
    )
      job.acked = m.offset;
    return;
  }
  if (m.type === 'avatar-cancel') {
    cancelUpload(m.id, m.hash);
    return;
  }
  if (m.type === 'avatar-request' && localAvatar?.hash === m.hash) {
    if (avatarUploads.has(m.id) || uploadQueue.some((j) => j.id === m.id)) return;
    if (avatarUploads.size >= MAX_UPLOADS) {
      uploadQueue.push({ id: m.id, hash: m.hash, compact: m.compact === true });
      routeAvatar({ type: 'avatar-wait', id: peer.id, to: m.id, hash: m.hash });
      return;
    }
    try {
      await startUpload(m.id, m.hash, m.compact === true);
    } catch (error) {
      avatarProgress('送信失敗: ' + String(error?.message || error));
      routeAvatar({ type: 'avatar-failed', id: peer.id, to: m.id, hash: m.hash });
    }
    return;
  }
  if (m.type === 'avatar-ack' && localAvatar?.hash === m.hash) {
    avatarProgress(m.ok ? '相手側でアバター読み込み完了' : '相手側でアバター読み込み失敗');
    return;
  }
  if (pending.get(m.id) !== m.hash) return;
  if (m.type === 'avatar-failed') {
    failedAvatars.set(m.id, m.hash);
    pending.delete(m.id);
    clearTransfers(m.id);
    avatarProgress('相手側でアバター送信に失敗');
    return;
  }
  if (m.type === 'avatar-wait') {
    avatarProgress('アバター送信待ち');
    return;
  }
  const k = transferKey(m);
  if (m.type === 'avatar-begin') {
    if (
      !receiveAvatars ||
      !Number.isInteger(m.size) ||
      m.size < 20 ||
      m.size > MAX_AVATAR_BYTES + 16 ||
      transfers.has(k)
    )
      return;
    if ([...transfers.values()].reduce((n, t) => n + t.bytes.length, 0) + m.size > MAX_RECEIVING_BYTES) {
      pending.delete(m.id);
      failedAvatars.set(m.id, m.hash);
      routeAvatar({ type: 'avatar-cancel', id: peer.id, to: m.id, hash: m.hash });
      avatarProgress('同時受信容量の上限に達した');
      return;
    }
    if (!/^[a-f0-9]{64}$/.test(m.payloadHash || '') || m.size > MAX_RECEIVING_BYTES) {
      pending.delete(m.id);
      routeAvatar({ type: 'avatar-cancel', id: peer.id, to: m.id, hash: m.hash });
      avatarProgress('端末の受信容量を超えています');
      return;
    }
    const t = {
      id: m.id,
      payloadHash: m.payloadHash,
      bytes: new Uint8Array(m.size),
      offset: 0,
      iv: m.iv,
      key: m.key,
      lastProgress: 0
    };
    transfers.set(k, t);
    refreshTransferTimer(k, t);
    return;
  }
  if (m.type === 'avatar-chunk') {
    const t = transfers.get(k);
    if (ArrayBuffer.isView(m.bytes))
      m.bytes = m.bytes.buffer.slice(m.bytes.byteOffset, m.bytes.byteOffset + m.bytes.byteLength);
    if (
      !t ||
      !(m.bytes instanceof ArrayBuffer) ||
      m.offset !== t.offset ||
      m.bytes.byteLength !== Math.min(CHUNK, t.bytes.length - t.offset)
    )
      return;
    t.bytes.set(new Uint8Array(m.bytes), t.offset);
    t.offset += m.bytes.byteLength;
    refreshTransferTimer(k, t);
    if (t.offset % (CHUNK * 8) === 0 || t.offset === t.bytes.length)
      routeAvatar({ type: 'avatar-chunk-ack', id: peer.id, to: m.id, hash: m.hash, offset: t.offset });
    const now = performance.now();
    if (now - t.lastProgress > 250 || t.offset === t.bytes.length) {
      t.lastProgress = now;
      avatarProgress(
        '受信中: ' +
          Math.floor((t.offset / t.bytes.length) * 100) +
          '% (' +
          (t.offset / 1048576).toFixed(1) +
          ' / ' +
          (t.bytes.length / 1048576).toFixed(1) +
          ' MiB)'
      );
    }
    if (t.offset !== t.bytes.length) return;
    clearTimeout(t.timer);
    transfers.delete(k);
    const o = offers.get(m.id);
    if (!o) return;
    decodingAvatars.set(m.id, t);
    try {
      const bytes =
        o.mode === 'private' ? await decryptAvatar({ bytes: t.bytes.buffer, iv: t.iv, key: t.key }) : t.bytes.buffer;
      t.bytes = null;
      await installAvatar(m.id, m.hash, bytes, t.payloadHash);
      avatarProgress(
        'アバター受信完了（推定メモリ ' +
          Math.round(pool.estimatedBytes / 1048576) +
          ' / ' +
          Math.round(AVATAR_MEMORY_BUDGET / 1048576) +
          ' MiB）'
      );
      routeAvatar({ type: 'avatar-ack', id: peer.id, to: m.id, hash: m.hash, ok: avatarRefs.has(m.id) });
    } catch (error) {
      routeAvatar({ type: 'avatar-ack', id: peer.id, to: m.id, hash: m.hash, ok: false });
      if (offers.get(m.id) === o) {
        pending.delete(m.id);
        failedAvatars.set(m.id, m.hash);
        avatarProgress('受信失敗: ' + String(error?.message || error).slice(0, 120));
      }
    } finally {
      if (decodingAvatars.get(m.id) === t) decodingAvatars.delete(m.id);
    }
  }
}

window.addEventListener('multiplayer-flush-state', () => stateSync.tick());

export async function flushSharedState(key) {
  stateSync.tick();
  return stateSync.settled(key);
}

function cleanEmoteParams(p) {
  if (!p || typeof p !== 'object') return null;
  const vec = (v, n, max) =>
    Array.isArray(v) && v.length === n && v.every(Number.isFinite)
      ? v.map((x) => Math.round(Math.max(-max, Math.min(max, x)) * 1000) / 1000)
      : undefined;
  return {
    low: Number.isFinite(p.low) ? Math.max(0, Math.min(1, p.low)) : undefined,
    target: vec(p.target, 3, 12),
    position: vec(p.position, 3, 32),
    facing: vec(p.facing, 2, Math.PI)
  };
}
