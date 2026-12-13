// 部室のアバターの動き。歩行・エモート・動作（腕を振る・拾う・調べる）・首の向き・表情は
// createPlayer（metaroom）が行い、ここでは部室の状態（家具を持つ姿勢・調べている物）を渡す
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import { applyBodyPose as applyPose, trackedHandsMessage } from 'metaroom/avatar/pose.js';
// ブラウザのテスト（tests/browser-smoke.mjs）が使う
export { applyAvatarHeadLook } from 'metaroom/avatar/pose.js';
import * as THREE from 'three';
import { addLang, host, pluginConfig } from '../../app.js';
import { player, playerRules } from '../player/index.js';
import { scene } from '../../app.js';
import { currentAvatarRoot, riggedBones } from './loader.js';
import { debugButton } from 'metaroom/debug.js';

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
// 家具の持ち運び（furniture-carry プラグイン）
const carrying = () => host.plugins.get('furniture-carry');
Object.assign(playerRules.pose, {
  context: () => ({ carry: carrying()?.getCarry() ?? null, debugGrip: debugPose.grip }),
  // context.carry（家具を持っている状態）から、持つ姿勢を求めて渡す
  apply: (phase, walk, run, sprint, sit, dt, context) =>
    applyPose(phase, walk, run, sprint, sit, dt, {
      ...context,
      carryPose: carrying()?.sampleCarry(context.carry, context.actor.position, context.actor.rotation.y) ?? null
    }),
  // 調べている物があればそれを見る（顔の向き連動の設定によらない）
  lookAt: () => {
    const it = host.plugins.get('inspect')?.current();
    return it ? inspectTarget.set(it.x, INSPECT_LOOK_Y, it.wz) : null;
  }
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

// デバッグパネル（debug プラグイン）: Alt を押しながらアバターをクリックすると材質を記録する。
// ポーズの確認として、指を握ったままにする・エモートを再生する・ボーンを表示する
if (host.registries.has('debug-bar')) {
  host.registries.register('debug-pick', 'avatar', () => currentAvatarRoot);
  host.registries.register('debug-bar', 'avatar-pose', (log) => {
    const poseInfo = document.createElement('span');
    poseInfo.textContent = 'ポーズ確認';
    // 認識した手首と指のボーンを表示する
    const showFingerInfo = () => {
      const fingers = riggedBones?.rightFingers || [];
      poseInfo.textContent = riggedBones
        ? `右手首: ${riggedBones.rightHand ? riggedBones.rightHand.name : 'なし'} / 指: ${fingers.length}本`
        : 'ボーンなし（初期アバター）';
      log('fingers', { hand: riggedBones?.rightHand?.name ?? null, bones: fingers.map((f) => f.bone.name) });
    };
    const gripButton = debugButton('指を握る', () => {
      debugPose.grip = !debugPose.grip;
      gripButton.textContent = debugPose.grip ? '指を開く' : '指を握る';
      showFingerInfo();
    });
    const emoteButtons = emoteRegistry.entries().map(([id, e]) => debugButton(e.label, () => playEmote(id)));
    const boneButton = debugButton('ボーン表示', () => {
      debugPose.showBones = !debugPose.showBones;
      updateDebugSkeleton();
    });
    return [poseInfo, gripButton, ...emoteButtons, boneButton];
  });
}
