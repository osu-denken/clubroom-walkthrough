import { hooks, host as pluginHost } from '../core/plugin-host.js';
import { pluginConfig } from '../core/plugin-config.js';
import { addLang, t } from '../core/i18n.js';
import { lang } from './lang/index.js';

addLang(lang);
import { getLocalBlinkClock, validateBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import { nextRemoteFootstep, spatialFootstep } from 'metaroom/multiplayer/remote-footsteps.js';
import { playFootstep } from '../core/audio.js';
import { encodeState, decodeState, PROTOCOL_VERSION } from 'metaroom/multiplayer/state-codec.js';
import {
  getFurnitureCarry,
  validateFurnitureCarry,
  advanceRemoteCarry,
  updateCarriedFurniture,
  cancelFurnitureCarry
} from '../room/furniture.js';
import { SharedLocks } from '@metaroom/p2p/shared-locks.js';
import { acknowledge, CHUNK_SIZE, createChunkReceiver, sendChunks } from '@metaroom/p2p/chunk-transfer.js';
import { createSequenceFilter } from '@metaroom/p2p/links.js';
import { createMemberList } from '@metaroom/p2p/members.js';
import { createScreenShare } from '@metaroom/p2p/screen-share.js';
import { createChatRelay } from 'metaroom/plugins/chat/chat-relay.js';
import { createStarSession, peerJsTransport } from '@metaroom/p2p/session.js';
import { inviteUrl as roomInviteUrl, normalizeRoomCode, parseInviteHash } from '@metaroom/p2p/room-code.js';
import {
  setUiModal,
  uiModal,
  hideInspect
} from '../room/interact.js';
import { sitState, setSeatOccupiedCheck } from '../player/sitting.js';
import { movementState, jumpTuck } from '../player/movement.js';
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
import { StateSync } from '@metaroom/p2p/state-sync.js';
import { readSharePreference, writeSharePreference, matchSharePreference } from 'metaroom/multiplayer/avatar-share-preference.js';
import {
  MAX_NAME_LENGTH,
  cleanText,
  loadName,
  saveName
} from 'metaroom/plugins/chat/chat-text.js';
import { showChatMessage } from '../core/chat-overlay.js';
import { removeChatBubble, showChatBubble } from '../core/chat-overlay.js';
import { avatarHeight } from '../avatar/avatar-loader.js';
import {
  currentAvatarRoot,
  avatarSourceIdentity,
  hasAvatarSource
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
import { applyClothVariants, prepareRemoteAvatar } from '@metaroom/avatar/avatar-remote.js';
import * as THREE from 'three';
import { scene, camera, playerGroup } from '../core/scene.js';

let sharedDisplay = null;
let elapsed = 0,
  offerElapsed = 0;
// 接続の開始・切断・再接続とホストの中継は @metaroom/p2p の createStarSession が扱う。
// 位置などの状態は混雑した接続へは送らない
const session = createStarSession({
  transport: peerJsTransport({ load: () => import('peerjs') }),
  protocol: PROTOCOL_VERSION,
  idPrefix: 'den-room-',
  decode: decodeState,
  encode: (msg) => (msg.type === 'state' ? encodeStateFallback(msg) : msg),
  droppable: (msg) => msg.type === 'state',
  events: {
    status: showSessionStatus,
    open: onLinkOpen,
    message: onLinkMessage,
    close: onLinkClose,
    members: (ids) => updateMembers(ids),
    call: (c, p) => screens.receive(c, p),
    leave: resetRoom
  }
});
const links = session.links,
  remotes = new Map();
export const sharedLocks = new SharedLocks({
  broadcast,
  sendHost: (m) => broadcast(m),
  isHost: () => session.isHost,
  self: () => (session.peer?.open ? session.peer.id : null)
});
const stateSync = new StateSync({
  broadcast,
  send,
  isHost: () => session.isHost,
  authorize: (key, sender) =>
    key === 'room.8.pc' || key.startsWith('furniture.')
      ? sharedLocks.owner(key) === sender
      : !sharedLocks.owner(key) || sharedLocks.owner(key) === sender,
  isConnected: () => !!session.peer?.open && session.anyOpen()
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
  // 共有状態は、持ち主のモジュールやプラグインが pluginHost.shared.define で定義する
  for (const key of pluginHost.shared.keys()) stateSync.register(key, pluginHost.shared.get(key));
  stateSync.register('room.8.display', {
    read: () => sharedDisplay,
    apply: (value) => {
      sharedDisplay = value;
      if (value) window.dispatchEvent(new CustomEvent('multiplayer-display', { detail: value }));
    },
    validate: (v) => v === null || safeUrl(v) === v
  });
  syncInitialized = true;
}
const CHUNK = CHUNK_SIZE,
  // アバターの転送は位置などの状態と同じ通信路を通るため、送信待ちを少なく保ち、状態の送信を妨げない
  AVATAR_WINDOW_CHUNKS = 8,
  AVATAR_BUFFER_LIMIT = 64 * 1024,
  MAX_RECEIVING_BYTES = LOW_MEMORY_AVATAR_DEVICE ? COMPACT_AVATAR_LIMITS.maxBytes + 16 : 256 * 1024 * 1024;
let receiveAvatars = true;
function avatarProgress(message) {
  panel.querySelector('[data-avatar-progress]').textContent = message;
}
// 受信中のアバター。分割した受信と時間切れは @metaroom/p2p の createChunkReceiver が扱う
const receiver = createChunkReceiver({
  chunkSize: CHUNK,
  maxTotal: MAX_RECEIVING_BYTES,
  onTimeout: (transfer) => {
    pending.delete(transfer.id);
    avatarProgress(t('multiplayer.receive.timeout'));
  }
});
function clearTransfers(id) {
  receiver.clear((transfer) => transfer.id === id);
}
function transferKey(m) {
  return m.id + ':' + m.hash;
}
function nextHop(to) {
  return session.isHost ? links.get(to) : links.values().next().value;
}
const avatarUploads = new Map(),
  MAX_UPLOADS = 2;
const uploadQueue = [];
function drainUploads() {
  while (avatarUploads.size < MAX_UPLOADS && uploadQueue.length) {
    const { id, hash, compact } = uploadQueue.shift();
    if (members.has(id) && localAvatar?.hash === hash)
      startUpload(id, hash, compact).catch((error) => {
        avatarProgress(t('multiplayer.send.failed', { error: String(error?.message || error) }));
        if (session.peer?.open) routeAvatar({ type: 'avatar-failed', id: session.peer.id, to: id, hash });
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
      if (!root || root !== currentAvatarRoot) throw Error(t('multiplayer.avatar.changed'));
      routeAvatar({ type: 'avatar-wait', id: session.peer.id, to: id, hash });
      if (!a.compactPromise)
        a.compactPromise = encodeAvatar(
          root,
          'low',
          (size) => {
            if (localAvatar !== a || root !== currentAvatarRoot) throw Error(t('multiplayer.cancelled'));
            avatarProgress(t('multiplayer.compact.progress', { size }));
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
  const bytes = new Uint8Array(payload.bytes);
  const done = await sendChunks({
    connection: c,
    send,
    prefix: 'avatar',
    base: { id: session.peer.id, to, hash: a.hash },
    begin: { payloadHash: payload.hash, iv: payload.iv, key: payload.key },
    bytes,
    job,
    active: () => c.open && localAvatar === a && avatarUploads.get(to) === job && members.has(to),
    chunkSize: CHUNK,
    windowChunks: AVATAR_WINDOW_CHUNKS,
    bufferLimit: AVATAR_BUFFER_LIMIT,
    onProgress: (ratio) => avatarProgress(t('multiplayer.send.progress', { percent: Math.floor(ratio * 100) }))
  });
  if (done) avatarProgress(t('multiplayer.send.acked'));
}
// 参加者の一覧（自分を除く）は @metaroom/p2p の createMemberList が扱う
const members = createMemberList({
  onLeave: (id) => {
    systemMessage(t('multiplayer.member.left', { name: memberLabel(id) }));
    screens.close(id);
    remove(id);
  },
  // 表示名は接続の直後に届くため、少し待ってから知らせる
  onJoin: (id) =>
    setTimeout(() => {
      if (members.has(id)) systemMessage(t('multiplayer.member.joined', { name: memberLabel(id) }));
    }, 1500),
  onChange: () => {
    panel.querySelector('[data-count]').textContent = t('multiplayer.count', { count: members.size + 1 });
    for (const id of members) screens.call(id);
  }
});
// 画面共有は @metaroom/p2p の createScreenShare が扱う。届いた画面はモニターへイベントで渡す
const screens = createScreenShare({
  peer: () => session.peer,
  isMember: (id) => members.has(id),
  onStream: (stream, id) => window.dispatchEvent(new CustomEvent('multiplayer-screen', { detail: { stream, id } }))
});
function updateMembers(ids) {
  members.update(ids, session.peer?.id);
}
export function shareScreen(stream) {
  screens.share(stream, [...members]);
}
// 共有したときは 'ok'、未接続のときは 'offline'、共有できない URL のときは 'invalid' を返す
export function shareDisplayUrl(url) {
  if (!session.peer?.open) return 'offline';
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
panel.setAttribute('aria-label', t('multiplayer.title'));
// 文言は言語ファイル（lang/）から入れる。属性にも入れるため、記号を文字参照にする
const tx = (key, params) =>
  t(key, params).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
panel.innerHTML = `<h2>${tx('multiplayer.title')}</h2><div class="game-dialog-content multiplayer-form"><p data-count>${tx('multiplayer.count', { count: 0 })}</p><p data-status role="status">${tx('multiplayer.status.idle')}</p><label>${tx('multiplayer.panel.code')}</label><div class="multiplayer-row"><input aria-label="${tx('multiplayer.panel.code')}" autocomplete="off" maxlength="8" autocapitalize="characters" placeholder="${tx('multiplayer.panel.codePlaceholder')}"><button class="btn" data-copy>${tx('multiplayer.panel.copy')}</button><button class="btn" data-qr aria-expanded="false">QR</button></div><div class="multiplayer-qr" data-qr-box hidden></div><div class="multiplayer-row"><button class="btn btn-blue" data-host>${tx('multiplayer.panel.host')}</button><button class="btn" data-join>${tx('multiplayer.panel.join')}</button><button class="btn btn-slate" data-leave>${tx('multiplayer.panel.leave')}</button></div><label>${tx('multiplayer.panel.name')}</label><div class="multiplayer-row"><input data-name aria-label="${tx('multiplayer.panel.name')}" autocomplete="nickname" maxlength="${MAX_NAME_LENGTH}" placeholder="${tx('multiplayer.panel.namePlaceholder')}"></div><label>${tx('multiplayer.panel.avatar')}</label><div class="multiplayer-row"><select data-avatar aria-label="${tx('multiplayer.panel.avatar')}"><option value="local">${tx('multiplayer.panel.avatar.local')}</option><option value="private">${tx('multiplayer.panel.avatar.private')}</option><option value="public">${tx('multiplayer.panel.avatar.public')}</option></select><button class="btn" data-apply>${tx('multiplayer.panel.apply')}</button></div><label>${tx('multiplayer.panel.quality')}</label><div class="multiplayer-row"><select data-quality aria-label="${tx('multiplayer.panel.quality')}"><option value="original">${tx('multiplayer.quality.original')}</option><option value="high">${tx('multiplayer.panel.quality.high')}</option><option value="medium" selected>${tx('multiplayer.panel.quality.medium')}</option><option value="low">${tx('multiplayer.panel.quality.low')}</option></select></div><p data-avatar-progress role="status"></p><button class="btn" data-avatar-cancel>${tx('multiplayer.panel.avatarStop')}</button></div><div class="game-dialog-actions"><button class="btn" data-close>${tx('multiplayer.panel.close')}</button></div>`;
document.body.append(panel);

// ------------------------------------------
// 表示名とチャット
// ------------------------------------------
const nameInput = panel.querySelector('[data-name]');
const NAME_STORAGE_KEY = pluginConfig('chat').nameStorageKey;
// アバターの共有設定の保存先。以前の版の設定を引き継ぐため、名前は変えない
const SHARE_PREFERENCE_KEY = 'clubroom-walkthrough:avatar-sharing:v1';
nameInput.value = loadName(localStorage, NAME_STORAGE_KEY);
const myName = () => cleanText(nameInput.value, MAX_NAME_LENGTH);
// 画面共有の選択などで使用する、参加者の表示名（未設定なら ID の先頭）
export function memberLabel(id) {
  return relay.nameOf(id) || t('multiplayer.member.unnamed', { id: String(id).slice(0, 8) });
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
// 表示名とチャットの中継は chat プラグインの createChatRelay が扱う
const relay = createChatRelay({
  room: {
    selfId: () => (session.peer?.open ? session.peer.id : null),
    isHost: () => session.isHost,
    connected: () => links.size > 0,
    isMember: (id) => members.has(id),
    broadcast,
    send
  },
  myName,
  events: {
    name: () => window.dispatchEvent(new CustomEvent('multiplayer-names')),
    chat: (sender, chat) => {
      // プラグインはフック chat:receive で発言を書き換えられる。null を返すと表示しない
      const shown = hooks.applyFilters('chat:receive', { name: memberLabel(sender), text: chat.text }, sender);
      if (!shown) return;
      appendChat(shown.name, shown.text);
      showChatBubble(sender, shown.text, remoteHead(sender));
    }
  }
});
const sendProfile = () => relay.sendProfile();
nameInput.addEventListener('change', () => {
  saveName(localStorage, nameInput.value, NAME_STORAGE_KEY);
  nameInput.value = myName() || '';
  sendProfile();
});
// チャットの画面（chat-overlay.js）で入力された発言を送る
const CHAT_ERRORS = {
  offline: 'multiplayer.chat.offline',
  rate: 'multiplayer.chat.rate'
};
window.addEventListener('chat-send', ({ detail }) => {
  const sent = relay.sendChat(detail);
  if (sent.error) {
    if (CHAT_ERRORS[sent.error]) systemMessage(t(CHAT_ERRORS[sent.error]));
    return;
  }
  appendChat(sent.name || t('multiplayer.chat.self'), sent.text, true);
  showChatBubble('self', sent.text, selfHead);
});
const input = panel.querySelector('input'),
  status = panel.querySelector('[data-status]');
const button = document.createElement('button');
button.className = 'btn';
button.innerHTML = '<i class="icon fa-solid fa-users" aria-hidden="true"></i><span></span>';
button.querySelector('span').textContent = t('multiplayer.button');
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
function refreshConnectionUi() {
  const active = session.isActive;
  for (const key of ['host', 'join']) panel.querySelector('[data-' + key + ']').disabled = active;
  panel.querySelector('[data-leave]').disabled = !active;
  const canInvite = session.isHost && session.peer?.open;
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
const inviteUrl = () => roomInviteUrl(location, input.value);
panel.querySelector('[data-copy]').onclick = async () => {
  try {
    await navigator.clipboard.writeText(inviteUrl());
    say(t('multiplayer.invite.copied'));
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
    qrBox.firstElementChild.setAttribute('aria-label', t('multiplayer.invite.qrLabel'));
    showQr(true);
  } catch {
    say(t('multiplayer.invite.qrFailed'));
  }
};
// 相手から受け取るアバターを片付ける（相手が共有をやめた・変えたとき）。自分が相手へ送っている分は続ける
function releaseIncomingAvatar(id) {
  if (pending.has(id) && session.peer?.open) routeAvatar({ type: 'avatar-cancel', id: session.peer.id, to: id, hash: pending.get(id) });
  clearTransfers(id);
  avatarRefs.get(id)?.release();
  avatarRefs.delete(id);
  offers.delete(id);
  pending.delete(id);
  failedAvatars.delete(id);
}
// 相手とのアバターのやり取りをすべて片付ける（退出・共有の停止のとき）
function releaseAvatar(id) {
  const upload = avatarUploads.get(id);
  if (upload) cancelUpload(id, upload.hash);
  for (let i = uploadQueue.length - 1; i >= 0; i--) if (uploadQueue[i].id === id) uploadQueue.splice(i, 1);
  releaseIncomingAvatar(id);
}
function remove(id) {
  removeChatBubble(id);
  releaseAvatar(id);
  relay.forget(id);
  const r = remotes.get(id);
  if (!r) return;
  scene.remove(r.mesh);
  r.mesh.geometry.dispose();
  r.mesh.material.dispose();
  remotes.delete(id);
}
const SESSION_STATUS = {
  preparing: () => t('multiplayer.status.preparing'),
  hosting: ({ code }) => {
    input.value = code;
    return t('multiplayer.status.hosting');
  },
  joining: () => t('multiplayer.status.joining'),
  connected: ({ links }) => t('multiplayer.status.connected', { links }),
  reconnecting: () => t('multiplayer.status.reconnecting'),
  rejoin: () => t('multiplayer.status.rejoin'),
  'need-code': () => t('multiplayer.status.needCode'),
  error: ({ type }) => t('multiplayer.status.error', { type }),
  'load-failed': () => t('multiplayer.status.loadFailed'),
  protocol: () => t('multiplayer.status.protocol'),
  idle: () => t('multiplayer.status.idle')
};
function showSessionStatus(kind, detail = {}) {
  say(SESSION_STATUS[kind]?.(detail) ?? kind);
}
const leave = () => session.leave();
// ルームを離れたときに、参加者ごとの表示と共有中の状態を片付ける
function resetRoom() {
  cancelFurnitureCarry();
  relay.clear();
  uploadQueue.length = 0;
  avatarUploads.clear();
  receiveAvatars = true;
  sharedLocks.reset();
  stateSync.reset();
  sharedDisplay = null;
  avatarGeneration++;
  localAvatar = null;
  approvedRoot = null;
  // Leaving a room releases model bytes, not the user's sharing choice.
  if (approvedChoice) avatarProgress(t('multiplayer.share.kept'));
  for (const id of offers.keys()) releaseAvatar(id);
  screens.closeAll();
  members.reset();
  for (const id of remotes.keys()) remove(id);
  panel.querySelector('[data-count]').textContent = t('multiplayer.count', { count: 0 });
}
function send(c, msg) {
  return session.send(c, msg);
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
  session.broadcast(msg, except);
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
  if (!valid(p) || id === session.peer?.id) return;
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
// 接続ごとの受信の状態（状態の通し番号と、ホストが受け付けた時刻）
const linkState = new WeakMap();
function onLinkOpen(c) {
  linkState.set(c, { last: 0, sequences: createSequenceFilter() });
  if (session.isHost) {
    for (const [id, o] of offers) if (id !== c.peer) send(c, { type: 'avatar-offer', id, ...o });
    stateSync.initial(c);
    sharedLocks.initial(c);
  }
  stateSync.snapshot();
  sendProfile();
  // 後から参加した人にも、ほかの参加者の表示名を知らせる
  relay.introduce(c);
  announceAvatar();
}
function onLinkMessage(c, m) {
  if (sharedLocks.receive(c, m) || stateSync.receive(m, c.peer, c)) return;
  if (m.type?.startsWith?.('avatar-')) {
    handleAvatar(c, m).catch((error) => console.warn('Avatar transfer failed', error));
    return;
  }
  if (relay.receive(c, m)) return;
  if (m.type === 'display') return;
  const link = linkState.get(c);
  if (!link) return;
  if (m.type === 'state') {
    const sender = session.isHost ? c.peer : m.id;
    if (typeof sender !== 'string' || (!session.isHost && !members.has(sender)) || !link.sequences.accept(sender, m.seq)) return;
    const now = performance.now();
    if (session.isHost && now - link.last < 30) return;
    link.last = now;
    if (session.isHost) {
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
  } else if (!session.isHost && m.type === 'leave' && typeof m.id === 'string') {
    link.sequences.forget(m.id);
    remove(m.id);
  }
}
// 参加者の姿と表示名は、続いて届く参加者の一覧の退出（members の onLeave）で片付ける。
// 先に消すと、退出の知らせに表示名を出せない
function onLinkClose(c) {
  sharedLocks.drop(c.peer);
  if (!session.isHost) {
    sharedLocks.reset();
    stateSync.reset();
  }
}
const start = (asHost) => session.start(asHost, normalizeRoomCode(input.value));
panel.querySelector('[data-host]').onclick = () => start(true);
panel.querySelector('[data-join]').onclick = () => start(false);
panel.querySelector('[data-leave]').onclick = leave;
// 招待リンクから開いたときは、パネルを開いてそのまま参加する
const invited = parseInviteHash(location.hash);
if (invited) {
  history.replaceState(null, '', location.pathname + location.search);
  input.value = invited;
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
    if (session.peer?.open) avatarProgress(t('multiplayer.share.recheck'));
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
    if (session.peer?.open) announceAvatar();
  }
  elapsed += dt;
  if (elapsed < 0.066) return;
  elapsed = 0;
  if (!session.peer?.open) return;
  const { x, y, z } = playerGroup.position;
  const pose = [
    sitState.blend,
    movementState.crouchBlend,
    movementState.deepCrouchBlend,
    movementState.proneBlend,
    walkBlend,
    runBlend,
    sprintBlend
  ].map((v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : 0));
  pose.push(Number.isFinite(walkCycle) ? walkCycle % (2 * Math.PI) : 0);
  const state = {
    type: 'state',
    seq: (stateSequence = (stateSequence + 1) >>> 0),
    id: session.peer.id,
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
    id: session.peer?.id,
    hash: localAvatar?.hash || null,
    mode: localAvatar?.mode || 'local',
    source: localAvatar?.source || null
  });
}
function getStoredSharingChoice() {
  try {
    return readSharePreference(window.localStorage, SHARE_PREFERENCE_KEY);
  } catch {
    return null;
  }
}
function storeSharingChoice(value) {
  try {
    writeSharePreference(window.localStorage, value, SHARE_PREFERENCE_KEY);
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
      avatarProgress(t('multiplayer.share.otherAvatar'));
      return;
    }
    approvedChoice = { ...choice, root };
    panel.querySelector('[data-avatar]').value = choice.mode;
    panel.querySelector('[data-quality]').value = choice.quality;
    avatarProgress(t('multiplayer.share.restored'));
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
    !session.peer?.open ||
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
        avatarProgress(t('multiplayer.share.appearanceChanged'));
        return;
      }
      const a = await encodeAvatar(root, choice.quality, (size) => {
        if (!valid()) throw Error(t('multiplayer.cancelled'));
        avatarProgress(t('multiplayer.convert.progress', { size: Number.isFinite(size) ? size + 'px' : t('multiplayer.quality.original') }));
      });
      if (!valid()) return;
      localAvatar = { ...a, mode: choice.mode, source };
      announceAvatar();
      avatarProgress(t('multiplayer.share.model', { size: (a.bytes.byteLength / 1048576).toFixed(1) }));
    } catch (error) {
      if (valid()) {
        console.error('Avatar export failed', error);
        approvedRoot = null;
        avatarProgress(t('multiplayer.convert.failed', { error: String(error?.message || error).slice(0, 180) }));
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
    avatarProgress(t('multiplayer.share.savedLocal'));
    return;
  }
  if (!root || !confirm(t('multiplayer.share.confirm'))) {
    panel.querySelector('[data-avatar]').value = 'local';
    return;
  }
  try {
    const source = await avatarSourceIdentity(root);
    if (revision !== preferenceRevision || root !== currentAvatarRoot) return;
    approvedChoice = { root, source, mode, quality };
    if (source) storeSharingChoice({ source, mode, quality });
    avatarProgress(t('multiplayer.share.saved'));
    ensureSharePayload();
  } catch (error) {
    if (revision === preferenceRevision) {
      panel.querySelector('[data-avatar]').value = 'local';
      avatarProgress(t('multiplayer.share.failed', { error: String(error?.message || error).slice(0, 120) }));
    }
  }
};
function routeAvatar(m, except) {
  if (session.isHost) {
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
  avatarProgress(t('multiplayer.share.stopped'));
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
      !receiver.has(id + ':' + o.hash) &&
      !decodingAvatars.has(id)
    ) {
      pending.delete(id);
      if (session.peer?.open) routeAvatar({ type: 'avatar-cancel', id: session.peer.id, to: id, hash: o.hash });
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
      avatarProgress(t('multiplayer.share.reused'));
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
  routeAvatar({ type: 'avatar-request', id: session.peer.id, to: id, hash: o.hash, compact: LOW_MEMORY_AVATAR_DEVICE });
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
// 受け取ったアバターを整えて、参加者の表示に使う（整える処理は @metaroom/avatar の prepareRemoteAvatar）
function attachAvatarRef(id, hash, ref) {
  const r = remotes.get(id);
  if (!r || offers.get(id)?.hash !== hash || pending.get(id) !== hash) {
    ref.release();
    return;
  }
  prepareRemoteAvatar(ref, {
    createController: (ref) =>
      new AvatarController({
        root: ref.root,
        actor: ref.actor || ref.root,
        rig: ref.rig,
        height: ref.height,
        humanoid: ref.humanoid
      })
  });
  avatarRefs.get(id)?.release();
  avatarRefs.set(id, ref);
  r.mesh.visible = false;
  scene.add(ref.actor || ref.root);
  pending.delete(id);
}

async function handleAvatar(c, m) {
  if (session.isHost) m = { ...m, id: c.peer };
  if (typeof m.id !== 'string' || m.id.length > 80 || m.id === session.peer?.id) return;
  if (m.type === 'avatar-offer') {
    if (!members.has(m.id)) return;
    if (m.hash !== null && (!/^[a-f0-9]{64}$/.test(m.hash) || !['public', 'private'].includes(m.mode))) return;
    if (session.isHost) broadcast(m, c.peer);
    // 共有していない相手の知らせ（hash: null）は、記録がない状態と同じに扱う
    const known = offers.get(m.id);
    if ((known?.hash ?? null) === m.hash && (!m.hash || known.mode === m.mode)) {
      if (m.hash && !avatarRefs.has(m.id) && !pending.has(m.id)) requestAvatar(m.id);
      return;
    }
    releaseIncomingAvatar(m.id);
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
  if (m.to !== session.peer?.id) {
    if (session.isHost && links.has(m.to)) send(links.get(m.to), m);
    return;
  }
  if (m.type === 'avatar-chunk-ack') {
    const job = avatarUploads.get(m.id);
    if (job?.hash === m.hash) acknowledge(job, m.offset, MAX_AVATAR_BYTES + 16);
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
      routeAvatar({ type: 'avatar-wait', id: session.peer.id, to: m.id, hash: m.hash });
      return;
    }
    try {
      await startUpload(m.id, m.hash, m.compact === true);
    } catch (error) {
    avatarProgress(t('multiplayer.send.failed', { error: String(error?.message || error) }));
      routeAvatar({ type: 'avatar-failed', id: session.peer.id, to: m.id, hash: m.hash });
    }
    return;
  }
  if (m.type === 'avatar-ack' && localAvatar?.hash === m.hash) {
    avatarProgress(m.ok ? t('multiplayer.peer.loaded') : t('multiplayer.peer.loadFailed'));
    return;
  }
  if (pending.get(m.id) !== m.hash) return;
  if (m.type === 'avatar-failed') {
    failedAvatars.set(m.id, m.hash);
    pending.delete(m.id);
    clearTransfers(m.id);
    avatarProgress(t('multiplayer.peer.sendFailed'));
    return;
  }
  if (m.type === 'avatar-wait') {
    avatarProgress(t('multiplayer.peer.wait'));
    return;
  }
  const k = transferKey(m);
  if (m.type === 'avatar-begin') {
    if (!receiveAvatars || !Number.isInteger(m.size) || m.size < 20 || m.size > MAX_AVATAR_BYTES + 16 || receiver.has(k))
      return;
    if (!/^[a-f0-9]{64}$/.test(m.payloadHash || '') || m.size > MAX_RECEIVING_BYTES) {
      pending.delete(m.id);
      routeAvatar({ type: 'avatar-cancel', id: session.peer.id, to: m.id, hash: m.hash });
      avatarProgress(t('multiplayer.receive.tooLarge'));
      return;
    }
    const meta = { id: m.id, payloadHash: m.payloadHash, iv: m.iv, key: m.key, lastProgress: 0 };
    if (receiver.begin(k, m.size, meta) === 'full') {
      pending.delete(m.id);
      failedAvatars.set(m.id, m.hash);
      routeAvatar({ type: 'avatar-cancel', id: session.peer.id, to: m.id, hash: m.hash });
      avatarProgress(t('multiplayer.receive.full'));
    }
    return;
  }
  if (m.type === 'avatar-chunk') {
    const received = receiver.chunk(k, m.offset, m.bytes);
    if (!received) return;
    const transfer = received.transfer;
    if (received.ack)
      routeAvatar({ type: 'avatar-chunk-ack', id: session.peer.id, to: m.id, hash: m.hash, offset: transfer.offset });
    const now = performance.now();
    if (now - transfer.lastProgress > 250 || transfer.offset === transfer.bytes.length) {
      transfer.lastProgress = now;
      avatarProgress(
        t('multiplayer.receive.progress', {
          percent: Math.floor((transfer.offset / transfer.bytes.length) * 100),
          done: (transfer.offset / 1048576).toFixed(1),
          total: (transfer.bytes.length / 1048576).toFixed(1)
        })
      );
    }
    if (!received.done) return;
    const o = offers.get(m.id);
    if (!o) return;
    decodingAvatars.set(m.id, transfer);
    try {
      const bytes =
        o.mode === 'private' ? await decryptAvatar({ bytes: transfer.bytes.buffer, iv: transfer.iv, key: transfer.key }) : transfer.bytes.buffer;
      transfer.bytes = null;
      await installAvatar(m.id, m.hash, bytes, transfer.payloadHash);
      avatarProgress(
        t('multiplayer.receive.done', {
          used: Math.round(pool.estimatedBytes / 1048576),
          budget: Math.round(AVATAR_MEMORY_BUDGET / 1048576)
        })
      );
      routeAvatar({ type: 'avatar-ack', id: session.peer.id, to: m.id, hash: m.hash, ok: avatarRefs.has(m.id) });
    } catch (error) {
      routeAvatar({ type: 'avatar-ack', id: session.peer.id, to: m.id, hash: m.hash, ok: false });
      if (offers.get(m.id) === o) {
        pending.delete(m.id);
        failedAvatars.set(m.id, m.hash);
        avatarProgress(t('multiplayer.receive.failed', { error: String(error?.message || error).slice(0, 120) }));
      }
    } finally {
      if (decodingAvatars.get(m.id) === transfer) decodingAvatars.delete(m.id);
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
