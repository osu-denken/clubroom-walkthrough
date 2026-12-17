// マルチプレイ。metaroom の multiplayer プラグインに、部室のアバター・姿勢・チャットの表示を渡して使う。
// いるエリアを送り、表示していないエリアにいる参加者は隠す。ほかの参加者が座っている椅子には座らない
//
// options（config/online.json）: idPrefix（PeerJS の ID の接頭辞）・nameStorageKey・sharePreferenceKey（保存先）
import { getLocalBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import { getLocalExpressionInput } from '@metaroom/avatar/avatar-expression-state.js';
import multiplayer, { lang } from 'metaroom/plugins/multiplayer';
import { AvatarController } from '../avatar/controller.js';
import {
  annotateSharedVrm,
  avatarCustomization,
  avatarHeight,
  avatarPartTargets,
  avatarSourceIdentity,
  clothVariantIndices,
  clothVariantTargets,
  currentAvatarRoot,
  defaultAvatarId,
  defaultAvatars,
  getActiveExpression,
  getAutoBlinkEnabled,
  hasAvatarSource,
  hiddenAvatarParts
} from '../avatar/loader.js';
import { getHandTrackingState, getHeadLookState, isSharedEmote } from '../avatar/pose.js';

// metaroom の createAvatarLoader と同じ形で、表示中のアバターを渡す
const avatar = {
  get root() {
    return currentAvatarRoot;
  },
  get height() {
    return avatarHeight;
  },
  get modelId() {
    return defaultAvatarId();
  },
  get customization() {
    return avatarCustomization();
  },
  defaultAvatars,
  hasSource: hasAvatarSource,
  sourceIdentity: avatarSourceIdentity,
  annotateShared: annotateSharedVrm,
  partTargets: avatarPartTargets,
  clothVariantTargets,
  clothVariantIndices,
  hiddenParts: hiddenAvatarParts
};

export default function online({ idPrefix, nameStorageKey, sharePreferenceKey } = {}) {
  return {
    id: 'online',
    lang,
    requires: ['player', 'avatar'],
    setup(context) {
      const { hooks, modal } = context;
      const player = () => context.player;
      const chat = context.plugin('chat', { optional: true });
      context.use(
        multiplayer({
          avatar,
          localState: () => {
            const p = player();
            return {
              pose: [
                p.sitState.blend,
                p.movement.state.crouchBlend,
                p.movement.state.deepCrouchBlend,
                p.movement.state.proneBlend,
                p.gait.state.walk,
                p.gait.state.run,
                p.gait.state.sprint,
                Number.isFinite(p.gait.state.cycle) ? p.gait.state.cycle : 0
              ],
              action: {
                steps: Math.floor(p.gait.state.cycle / Math.PI) >>> 0,
                id: p.emote.id,
                params: p.emote.params,
                t: p.emote.t,
                blend: p.emote.blend,
                floor: !!p.sitState.seat?.floor,
                tuck: p.movement.jumpTuck(),
                blink: getAutoBlinkEnabled(),
                blinkClock: getLocalBlinkClock(),
                expression: getActiveExpression(),
                look: Object.values(getHeadLookState()),
                hands: getHandTrackingState(),
                // カメラで追跡した表情と、カスタマイズした表情
                face: getLocalExpressionInput().face
              }
            };
          },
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
          chat: chat && { show: chat.overlay.show, bubble: chat.bubbles.show, removeBubble: chat.bubbles.remove },
          ui: {
            isOpen: () => modal.isOpen('multiplayer'),
            open: () => modal.open('multiplayer'),
            close: () => modal.close('multiplayer')
          },
          toolbar: document.querySelector('.toolbar'),
          idPrefix,
          nameStorageKey,
          sharePreferenceKey
        })
      );
      const mp = context.plugin('multiplayer');
      // ほかの参加者が座っている椅子には座らない
      hooks.filter('player:seat-occupied', (taken, seat) => taken || mp.isSeatOccupied(seat));
      // いるエリアを送り、表示していないエリアにいる参加者は隠す
      hooks.filter('multiplayer:action', (action) => ({ ...action, area: player().areas.currentId() }));
      hooks.filter('multiplayer:receive-action', (action, raw) => ({
        ...action,
        area: typeof raw.area === 'string' && player().areas.get(raw.area) ? raw.area : null
      }));
      hooks.guard(
        'multiplayer:remote-visible',
        (remote) => !remote.action?.area || (player().areas.get(remote.action.area)?.group?.visible ?? true)
      );
      // 毎フレーム、参加者を更新する
      hooks.on('player:update', (dt) => mp.update(dt));
      return {};
    }
  };
}
