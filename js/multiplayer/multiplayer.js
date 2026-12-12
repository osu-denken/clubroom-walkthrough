// マルチプレイ。処理は metaroom の multiplayer プラグインが行い、ここでは部室のアバター・姿勢・画面を渡す
import { getLocalBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import multiplayer, { lang } from 'metaroom/plugins/multiplayer';
import {
  annotateSharedVrm,
  avatarHeight,
  avatarPartTargets,
  avatarSourceIdentity,
  clothVariantIndices,
  clothVariantTargets,
  currentAvatarRoot,
  getActiveExpression,
  getAutoBlinkEnabled,
  getFaceTrackingState,
  hasAvatarSource,
  hiddenAvatarParts
} from '../avatar/avatar-loader.js';
import { AvatarController } from '../avatar/avatar-controller.js';
import {
  emoteState,
  getHandTrackingState,
  getHeadLookState,
  isSharedEmote,
  runBlend,
  sprintBlend,
  walkBlend,
  walkCycle
} from '../avatar/pose.js';
import { playFootstep } from '../core/audio.js';
import { removeChatBubble, showChatBubble, showChatMessage } from '../core/chat-overlay.js';
import { addLang, t } from '../core/i18n.js';
import { pluginConfig } from '../core/plugin-config.js';
import { host as pluginHost } from '../core/plugin-host.js';
import { camera, playerGroup, scene } from '../core/scene.js';
import { jumpTuck, movementState } from '../player/movement.js';
import { setSeatOccupiedCheck, sitState } from '../player/sitting.js';
import { hideInspect, setUiModal, uiModal } from '../room/interact.js';

addLang(lang);

// metaroom の createAvatarLoader と同じ形で、表示中のアバターを渡す
const avatar = {
  get root() {
    return currentAvatarRoot;
  },
  get height() {
    return avatarHeight;
  },
  hasSource: hasAvatarSource,
  sourceIdentity: avatarSourceIdentity,
  annotateShared: annotateSharedVrm,
  partTargets: avatarPartTargets,
  clothVariantTargets,
  clothVariantIndices,
  hiddenParts: hiddenAvatarParts
};

pluginHost.use(
  multiplayer({
    t,
    scene,
    camera,
    player: playerGroup,
    avatar,
    localState: () => ({
      pose: [
        sitState.blend,
        movementState.crouchBlend,
        movementState.deepCrouchBlend,
        movementState.proneBlend,
        walkBlend,
        runBlend,
        sprintBlend,
        Number.isFinite(walkCycle) ? walkCycle : 0
      ],
      action: {
        steps: Math.floor(walkCycle / Math.PI) >>> 0,
        id: emoteState.id,
        params: emoteState.params,
        t: emoteState.t,
        blend: emoteState.blend,
        floor: !!sitState.seat?.floor,
        tuck: jumpTuck(),
        blink: getAutoBlinkEnabled(),
        blinkClock: getLocalBlinkClock(),
        expression: getActiveExpression(),
        look: Object.values(getHeadLookState()),
        hands: getHandTrackingState(),
        face: getFaceTrackingState()
      }
    }),
    isSharedEmote,
    // 家具を持つ姿勢などを反映するため、部室の AvatarController を使う
    createController: (ref) =>
      new AvatarController({ root: ref.root, actor: ref.actor || ref.root, rig: ref.rig, height: ref.height, humanoid: ref.humanoid }),
    playFootstep,
    chat: { show: showChatMessage, bubble: showChatBubble, removeBubble: removeChatBubble },
    ui: {
      isOpen: () => uiModal,
      open: () => {
        hideInspect();
        setUiModal(true);
      },
      close: () => setUiModal(false)
    },
    toolbar: document.querySelector('.toolbar'),
    // 以前の版と通信でき、保存した表示名とアバターの共有設定を引き継げるよう、ID の接頭辞と保存先は変えない
    idPrefix: 'den-room-',
    nameStorageKey: pluginConfig('chat').nameStorageKey,
    sharePreferenceKey: 'clubroom-walkthrough:avatar-sharing:v1'
  })
);
const mp = pluginHost.plugins.get('multiplayer');
// ほかの参加者が座っている椅子には座らない
setSeatOccupiedCheck(mp.isSeatOccupied);

export const sharedLocks = mp.locks;
export const { flush: flushSharedState, shareScreen, memberLabel } = mp;
export const updateMultiplayer = mp.update;
export function initMultiplayer() {}

// モニターで開いている URL を参加者と共有する（共有されたら、モニターに開くか確かめる）
let sharedDisplay = null;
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
pluginHost.shared.define('room.8.display', {
  read: () => sharedDisplay,
  apply: (value) => {
    sharedDisplay = value;
    if (value) window.dispatchEvent(new CustomEvent('multiplayer-display', { detail: value }));
  },
  validate: (v) => v === null || safeUrl(v) === v
});
pluginHost.hooks.on('multiplayer:leave', () => {
  sharedDisplay = null;
});
// 共有したときは 'ok'、未接続のときは 'offline'、共有できない URL のときは 'invalid' を返す
export function shareDisplayUrl(url) {
  if (!mp.isConnected()) return 'offline';
  const safe = safeUrl(url);
  if (!safe) return 'invalid';
  sharedDisplay = safe;
  return 'ok';
}
