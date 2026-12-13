// 部室のアバターの動き。歩行・エモート・動作（腕を振る・拾う・調べる）・首の向き・表情は
// createPlayer（metaroom）が行う。ここでは player の機能をほかのモジュールから呼べる形で公開する。
// 部室の状態（家具を持つ姿勢・調べている物）を渡すのと、デバッグ表示は avatar プラグイン（index.js）が行う
import { trackedHandsMessage } from 'metaroom/avatar/pose.js';
// ブラウザのテスト（tests/browser-smoke.mjs）が使う
export { applyAvatarHeadLook } from 'metaroom/avatar/pose.js';
import { player } from '../player/index.js';

// エモートの登録先（avatar プラグインの setup で決まる）
export let emoteRegistry = null;
export const setEmoteRegistry = (registry) => (emoteRegistry = registry);
export const emoteState = player.emote;
export const applyBodyPose = (...args) => player.applyPose(...args);
export const getHeadLookState = () => player.sharedLook();
export const getHandTrackingState = () => trackedHandsMessage(player.trackedHands);
export const foregroundHandTarget = (...args) => player.actions.foregroundHandTarget(...args);
export const pickupEmote = (params) => player.actions.pickup(params);
export const startSwing = () => player.startSwing();
export const toggleHeadLook = () => player.toggleHeadLook();
export const headLookEnabled = () => player.display.headLook;
export const advanceGait = (dt, speed) => player.gait.advance(dt, speed);
export function playEmote(id, def, params = null) {
  player.playEmote(id, def ?? player.resolveEmote(id), params);
}
// 内部の動作（腕を振る・拾う・調べる）は同期するが、エモートの一覧には出さない
export const isSharedEmote = (id) => player.isSharedEmote(id);
export const resolveSharedEmote = (id, params) => player.resolveEmote(id, params);
