// マルチプレイ。処理は metaroom の multiplayer プラグインが行い、ここでは部室のアバター・姿勢・画面を渡す
import { getLocalBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import multiplayer, { lang } from 'metaroom/plugins/multiplayer';
import { safeUrl } from 'metaroom/plugins/screen';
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
} from '../avatar/loader.js';
import { AvatarController } from '../avatar/controller.js';
import { emoteState, getHandTrackingState, getHeadLookState, isSharedEmote } from '../avatar/pose.js';
import { removeChatBubble, showChatBubble, showChatMessage } from '../chat/chat.js';
import { addLang, t } from '../../app.js';
import { pluginConfig } from '../../app.js';
import { modal, host as pluginHost } from '../../app.js';
import { camera, player, playerGroup, scene } from '../../rooms/common/player.js';
import { hideInspect } from '../inspect/card.js';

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
        player.sitState.blend,
        player.movement.state.crouchBlend,
        player.movement.state.deepCrouchBlend,
        player.movement.state.proneBlend,
        player.gait.state.walk,
        player.gait.state.run,
        player.gait.state.sprint,
        Number.isFinite(player.gait.state.cycle) ? player.gait.state.cycle : 0
      ],
      action: {
        steps: Math.floor(player.gait.state.cycle / Math.PI) >>> 0,
        id: emoteState.id,
        params: emoteState.params,
        t: emoteState.t,
        blend: emoteState.blend,
        floor: !!player.sitState.seat?.floor,
        tuck: player.movement.jumpTuck(),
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
      new AvatarController({
        root: ref.root,
        actor: ref.actor || ref.root,
        rig: ref.rig,
        height: ref.height,
        humanoid: ref.humanoid
      }),
    chat: { show: showChatMessage, bubble: showChatBubble, removeBubble: removeChatBubble },
    ui: {
      isOpen: () => modal.isOpen('multiplayer'),
      open: () => {
        hideInspect();
        modal.open('multiplayer');
      },
      close: () => modal.close('multiplayer')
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
pluginHost.hooks.filter('player:seat-occupied', (taken, seat) => taken || mp.isSeatOccupied(seat));
// いるエリアを送り、表示していないエリアにいる参加者は隠す
pluginHost.hooks.filter('multiplayer:action', (action) => ({ ...action, area: player.areas.currentId() }));
pluginHost.hooks.filter('multiplayer:receive-action', (action, raw) => ({
  ...action,
  area: typeof raw.area === 'string' && player.areas.get(raw.area) ? raw.area : null
}));
pluginHost.hooks.guard(
  'multiplayer:remote-visible',
  (remote) => !remote.action?.area || (player.areas.get(remote.action.area)?.group?.visible ?? true)
);

export const sharedLocks = mp.locks;
export const { flush: flushSharedState, shareScreen, memberLabel } = mp;
export const updateMultiplayer = mp.update;
export function initMultiplayer() {}

// モニターで開いている URL を参加者と共有する（共有されたら、モニターに開くか確かめる）
let sharedDisplay = null;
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
