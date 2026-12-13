// アバターのプラグイン。部室の状態（家具を持つ姿勢・調べている物）を player の姿勢に渡し、
// デバッグパネル（debug プラグイン）にポーズの確認の行と、Alt クリックで材質を調べる対象を登録する。
// 読み込みは loader.js、player の機能を呼ぶ関数は pose.js にある
import * as THREE from 'three';
import { applyBodyPose as applyPose } from 'metaroom/avatar/pose.js';
import { debugButton } from 'metaroom/debug.js';
import { playerRules } from '../player/index.js';
import { currentAvatarRoot, riggedBones } from './loader.js';
import { playEmote, setEmoteRegistry } from './pose.js';

const INSPECT_LOOK_Y = 0.9; // 調べる物を見るときの視線の高さ（m）

export default function avatar() {
  return {
    id: 'avatar',
    requires: ['player'],
    optional: ['debug'],
    setup(context) {
      const emotes = context.registry('emote');
      setEmoteRegistry(emotes);
      const inspectTarget = new THREE.Vector3();
      // 家具の持ち運び（furniture-carry プラグイン）・調べる（inspect プラグイン）
      const carrying = () => context.plugin('furniture-carry', { optional: true });
      const debugPose = { grip: false, showBones: false, helper: null };
      Object.assign(playerRules.pose, {
        context: () => ({ carry: carrying()?.getCarry() ?? null, debugGrip: debugPose.grip }),
        // context.carry（家具を持っている状態）から、持つ姿勢を求めて渡す
        apply: (phase, walk, run, sprint, sit, dt, poseContext) =>
          applyPose(phase, walk, run, sprint, sit, dt, {
            ...poseContext,
            carryPose:
              carrying()?.sampleCarry(poseContext.carry, poseContext.actor.position, poseContext.actor.rotation.y) ??
              null
          }),
        // 調べている物があればそれを見る（顔の向き連動の設定によらない）
        lookAt: () => {
          const it = context.plugin('inspect', { optional: true })?.current();
          return it ? inspectTarget.set(it.x, INSPECT_LOOK_Y, it.wz) : null;
        }
      });

      if (!context.plugin('debug', { optional: true })) return {};
      // ボーンを線で表示する（指のボーンが正しく見つかっているかの確認用）
      function updateSkeleton() {
        if (debugPose.helper) {
          context.scene.remove(debugPose.helper);
          debugPose.helper.dispose();
          debugPose.helper = null;
        }
        if (!debugPose.showBones || !currentAvatarRoot) return;
        debugPose.helper = new THREE.SkeletonHelper(currentAvatarRoot);
        debugPose.helper.material.depthTest = false;
        context.scene.add(debugPose.helper);
      }
      // Alt を押しながらアバターをクリックすると材質を記録する。
      // ポーズの確認として、指を握ったままにする・エモートを再生する・ボーンを表示する
      context.register('debug-pick', 'avatar', () => currentAvatarRoot);
      context.register('debug-bar', 'avatar-pose', (log) => {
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
        const emoteButtons = emotes.entries().map(([id, e]) => debugButton(e.label, () => playEmote(id)));
        const boneButton = debugButton('ボーン表示', () => {
          debugPose.showBones = !debugPose.showBones;
          updateSkeleton();
        });
        return [poseInfo, gripButton, ...emoteButtons, boneButton];
      });
      return {};
    }
  };
}
