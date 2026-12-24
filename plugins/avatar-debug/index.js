// デバッグパネル（debug プラグイン。URL に ?debug を付けたとき）に、アバターの確認の行と、Alt クリックで材質を調べる対象を加える。
// 行では、指を握ったままにする・エモートを再生する・ボーンを表示する
//
// API: gripping()（指を握ったままにしているか。player プラグインが姿勢に渡す）
import * as THREE from 'three';
import { debugButton } from 'metaroom/debug.js';

export default function avatarDebug() {
  return {
    id: 'avatar-debug',
    requires: ['player', 'debug'],
    setup(context) {
      const { player } = context;
      const emotes = context.registry('emote');
      let gripping = false;
      let skeleton = null;
      let showBones = false;
      // ボーンを線で表示する（指のボーンが正しく見つかっているかの確認用）
      function updateSkeleton() {
        if (skeleton) {
          context.render.scene.remove(skeleton);
          skeleton.dispose();
          skeleton = null;
        }
        if (!showBones || !player.avatar.root) return;
        skeleton = new THREE.SkeletonHelper(player.avatar.root);
        skeleton.material.depthTest = false;
        context.render.scene.add(skeleton);
      }
      context.register('debug-pick', 'avatar', () => player.avatar.root);
      context.register('debug-bar', 'avatar-pose', (log) => {
        const poseInfo = document.createElement('span');
        poseInfo.textContent = 'ポーズ確認';
        // 認識した手首と指のボーンを表示する
        const showFingerInfo = () => {
          const { bones } = player.avatar;
          const fingers = bones?.rightFingers || [];
          poseInfo.textContent = bones
            ? `右手首: ${bones.rightHand ? bones.rightHand.name : 'なし'} / 指: ${fingers.length}本`
            : 'ボーンなし（初期アバター）';
          log('fingers', { hand: bones?.rightHand?.name ?? null, bones: fingers.map((f) => f.bone.name) });
        };
        const gripButton = debugButton('指を握る', () => {
          gripping = !gripping;
          gripButton.textContent = gripping ? '指を開く' : '指を握る';
          showFingerInfo();
        });
        const emoteButtons = emotes.entries().map(([id, e]) => debugButton(e.label, () => player.playEmote(id)));
        const boneButton = debugButton('ボーン表示', () => {
          showBones = !showBones;
          updateSkeleton();
        });
        return [poseInfo, gripButton, ...emoteButtons, boneButton];
      });
      return { gripping: () => gripping };
    }
  };
}
