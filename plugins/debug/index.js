// デバッグ用のパネルと、アバターの材質の確認（URL に ?debug または #debug を付けると有効）。
// 共通部分は metaroom の debug.js を使用する。
//
// options.avatar: { root(), rig(), pose（grip・showBones を持つ）, emotes（エモートの登録先）, play(id), updateSkeleton() }
import { createDebugPanel, debugButton, pickObject } from 'metaroom/debug.js';
import { DEBUG, getDebugLog } from './log.js';

export default function debug({ avatar }) {
  return {
    id: 'debug',
    setup(context) {
      if (!DEBUG) return {};
      const { t, showToast } = context;
      const log = getDebugLog();
      // Alt を押しながらアバターをクリックすると、その位置に描かれている材質をログに出す
      context.hooks.filter('input:alt-click', (done, event) => {
        if (done) return done;
        pickObject({ root: avatar.root(), camera: context.camera, event, log, showToast, t });
        return true;
      });
      // ポーズの確認: 指を握ったままにする、エモートを再生する、ボーンを表示する
      const poseInfo = document.createElement('span');
      poseInfo.textContent = 'ポーズ確認';
      const gripButton = debugButton('指を握る', () => {
        avatar.pose.grip = !avatar.pose.grip;
        gripButton.textContent = avatar.pose.grip ? '指を開く' : '指を握る';
        showFingerInfo();
      });
      const emoteButtons = avatar.emotes.entries().map(([id, e]) => debugButton(e.label, () => avatar.play(id)));
      const boneButton = debugButton('ボーン表示', () => {
        avatar.pose.showBones = !avatar.pose.showBones;
        avatar.updateSkeleton();
      });
      // 認識した手首と指のボーンを表示する
      function showFingerInfo() {
        const rig = avatar.rig();
        const fingers = rig?.rightFingers || [];
        poseInfo.textContent = rig
          ? `右手首: ${rig.rightHand ? rig.rightHand.name : 'なし'} / 指: ${fingers.length}本`
          : 'ボーンなし（初期アバター）';
        log('fingers', { hand: rig?.rightHand?.name ?? null, bones: fingers.map((f) => f.bone.name) });
      }
      createDebugPanel({ log, t, bars: [[poseInfo, gripButton, ...emoteButtons, boneButton]] });
      return { log };
    }
  };
}
