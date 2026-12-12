// 部室のアバターの動き。歩行・エモート・動作（腕を振る・拾う・調べる）・首の向き・表情は
// createPlayer（metaroom）が行い、ここでは部室の状態（家具を持つ姿勢・調べている物）を渡す
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import { applyBodyPose as applyPose, trackedHandsMessage } from 'metaroom/avatar/pose.js';
// ブラウザのテスト（tests/browser-smoke.mjs）が使う
export { applyAvatarHeadLook } from 'metaroom/avatar/pose.js';
import * as THREE from 'three';
import { addLang, host, pluginConfig } from '../app.js';
import { player, playerRules, scene } from '../player/player.js';
import { playFootstep } from '../audio.js';
import { inspecting } from '../plugins/inspect/card.js';
import { getFurnitureCarry, sampleFurnitureCarry } from '../plugins/furniture/carry.js';
import { currentAvatarRoot } from './avatar-loader.js';

// エモートの一覧（metaroom の emotes プラグイン。config/emotes.json で選べる）
addLang(emoteLang);
// ほかのプラグインも context.register('emote', id, 定義) でエモートを追加できる
host.use(emotes({ config: pluginConfig('emotes') }));
export const emoteRegistry = host.registries.of('emote');

// デバッグパネルからの確認用（?debug のときだけ使う）
export const debugPose = { grip: false, showBones: false, helper: null };
// ボーンを線で表示する（指のボーンが正しく見つかっているかの確認用）
export function updateDebugSkeleton() {
  if (debugPose.helper) {
    scene.remove(debugPose.helper);
    debugPose.helper.dispose();
    debugPose.helper = null;
  }
  if (!debugPose.showBones || !currentAvatarRoot) return;
  debugPose.helper = new THREE.SkeletonHelper(currentAvatarRoot);
  debugPose.helper.material.depthTest = false;
  scene.add(debugPose.helper);
}

// 部室の状態を createPlayer の pose に渡す
const INSPECT_LOOK_Y = 0.9; // 調べる物を見るときの視線の高さ（m）
const inspectTarget = new THREE.Vector3();
Object.assign(playerRules.pose, {
  footstep: (run, side) => playFootstep(run, side),
  context: () => ({ carry: getFurnitureCarry(), debugGrip: debugPose.grip }),
  // context.carry（家具を持っている状態）から、持つ姿勢を求めて渡す
  apply: (phase, walk, run, sprint, sit, dt, context) =>
    applyPose(phase, walk, run, sprint, sit, dt, {
      ...context,
      carryPose: sampleFurnitureCarry(context.carry, context.actor.position, context.actor.rotation.y)
    }),
  // 調べている物があればそれを見る（顔の向き連動の設定によらない）
  lookAt: () => (inspecting ? inspectTarget.set(inspecting.x, INSPECT_LOOK_Y, inspecting.wz) : null)
});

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
