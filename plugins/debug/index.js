// デバッグ用のパネルと、アバターの材質の確認。共通部分は metaroom の debug.js を使用する
import { currentAvatarRoot, riggedBones } from '../avatar/loader.js';
import { createDebugPanel, debugButton, pickObject } from 'metaroom/debug.js';
import { DEBUG, showToast } from '../../util.js';
import { t } from '../../app.js';
import { getDebugLog } from './log.js';
import { camera, playerRules } from '../../rooms/common/player.js';
import { debugPose, emoteRegistry, playEmote, updateDebugSkeleton } from '../avatar/pose.js';

// Alt を押しながらクリックすると、アバターの材質を調べる
playerRules.onAltClick = debugPickAvatar;
export function setupDebugPanel() {
  if (!DEBUG) return;
  const log = getDebugLog();
  // ポーズの確認: 指を握ったままにする、エモートを再生する、ボーンを表示する
  const poseInfo = document.createElement('span');
  poseInfo.textContent = 'ポーズ確認';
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
  // 認識した手首と指のボーンを表示する
  function showFingerInfo() {
    const rig = riggedBones;
    const fingers = rig?.rightFingers || [];
    poseInfo.textContent = rig
      ? `右手首: ${rig.rightHand ? rig.rightHand.name : 'なし'} / 指: ${fingers.length}本`
      : 'ボーンなし（初期アバター）';
    log('fingers', { hand: rig?.rightHand?.name ?? null, bones: fingers.map((f) => f.bone.name) });
  }
  createDebugPanel({ log, t, bars: [[poseInfo, gripButton, ...emoteButtons, boneButton]] });
}

// デバッグ: Alt を押しながらアバターをクリックすると、その位置に描かれている材質をログに出す
export function debugPickAvatar(event) {
  pickObject({ root: currentAvatarRoot, camera, event, log: getDebugLog(), showToast, t });
}
