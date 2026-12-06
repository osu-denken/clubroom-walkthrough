import { createPcBuild } from '../pc-build.js';
import * as THREE from 'three';
import { defaultAvatarParts, riggedBones } from '../avatar-loader.js';
import { showToast, toWorldZ, wrapAngle } from './util.js';
import { showAchievement } from './achievement.js';
import { playerGroup, scene } from './scene.js';
import { VIEW, viewMode } from './camera.js';
import { WALK_SPEED, colliders } from './movement.js';
import { advanceGait, playEmote } from './pose.js';
import { playSfx } from './audio.js';
import { sitState } from './sitting.js';
import { actionShown, setActionShown } from './interact.js';
import { clock } from '../script.js';

// ==========================================
// 11. PC の組み立て（部屋の中央、3連モニターの席の横の床。[E] でパーツを1つずつ取り付け、最後に電源を入れる）
// ==========================================
export const pcBuild = createPcBuild({ sfx: playSfx });
// 部屋の中央の通路に、ケースを奥、マットを入口側へ向けて置く。3連モニターの席に座ったままでも手が届く
pcBuild.group.position.set(0.1, 0, toWorldZ(-0.95));
pcBuild.group.rotation.y = 0;
scene.add(pcBuild.group);
pcBuild.group.updateMatrixWorld(true);
{
  const { minX, maxX, minZ, maxZ } = pcBuild.footprint;
  const a = pcBuild.group.localToWorld(new THREE.Vector3(minX, 0, minZ));
  const b = pcBuild.group.localToWorld(new THREE.Vector3(maxX, 0, maxZ));
  colliders.push({
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minZ: Math.min(a.z, b.z),
    maxZ: Math.max(a.z, b.z)
  });
}
// 作業する位置（マットの手前）と、操作できる範囲の中心
const pcWorkSpot = pcBuild.group.localToWorld(new THREE.Vector3(0, 0, 0.95));
const pcStationPos = pcBuild.group.localToWorld(new THREE.Vector3(0, 0, 0.45));
export const pcStation = { x: pcStationPos.x, wz: pcStationPos.z };
// phase: none / walk（作業位置へ歩く）/ work（取り付け中）
export const buildState = { phase: 'none', job: null };

export function startBuildStep() {
  if (pcBuild.busy || buildState.phase !== 'none') return;
  // 1人称と座っているときは、歩いて近づく動きを省き、その場で始める
  if (viewMode === VIEW.FIRST || sitState.active) {
    beginBuildWork();
    return;
  }
  buildState.phase = 'walk';
}
// 右肩（または左肩）から、指定した位置への向き（アバター基準）
const buildTmp = { shoulder: new THREE.Vector3(), target: new THREE.Vector3(), q: new THREE.Quaternion() };
function reachDirTo(worldPos, side, sideOffset = 0) {
  const rig = riggedBones || defaultAvatarParts;
  const upper = rig && rig[`${side}UpperArm`];
  if (!upper) return [0, -0.5, 1];
  upper.bone.getWorldPosition(buildTmp.shoulder);
  playerGroup.getWorldQuaternion(buildTmp.q).invert();
  const d = buildTmp.target.copy(worldPos).sub(buildTmp.shoulder).applyQuaternion(buildTmp.q);
  d.x += sideOffset;
  return [d.x, d.y, d.z];
}
function beginBuildWork() {
  const job = pcBuild.start();
  if (!job) return;
  buildState.phase = 'work';
  buildState.job = job;
  setActionShown(null);
  const targetPos = new THREE.Vector3();
  const stationPos = pcBuild.group.getWorldPosition(new THREE.Vector3());
  // 手を伸ばしてパーツを掴み、運んで差し込むまで、手はパーツを追いかける。
  // 床に近いほど深くしゃがむ。大きなパーツは両手で持つ
  playEmote('build', {
    duration: job.duration,
    face: { x: stationPos.x, z: stationPos.z },
    aim: (t) => {
      // ドライバーを使う間は、右手で柄を握ってねじの上へ運ぶ
      if (job.tool && t > job.tool.from && t < job.tool.to) {
        job.tool.object.localToWorld(targetPos.set(0, 0, 0.12));
        const dir = reachDirTo(targetPos, 'right', 0.02);
        return { rightUpper: dir, rightLower: dir, rightPalm: [0, -1, 0.3] };
      }
      job.target.getWorldPosition(targetPos);
      const hold = job.kind === 'power' ? t < job.pressAt + 0.3 : t < job.releaseAt;
      if (!hold) return {};
      const pose = {
        rightUpper: reachDirTo(targetPos, 'right', 0.04),
        rightLower: reachDirTo(targetPos, 'right', 0.04),
        rightPalm: [0, -1, 0.3]
      };
      if (job.twoHands) {
        pose.leftUpper = reachDirTo(targetPos, 'left', -0.04);
        pose.leftLower = pose.leftUpper;
        pose.leftPalm = [0, -1, 0.3];
      }
      return pose;
    },
    body: () => {
      job.target.getWorldPosition(targetPos);
      const low = THREE.MathUtils.clamp((0.75 - targetPos.y) / 0.7, 0, 1);
      return { lean: 12 + 28 * low, crouch: 0.6 * low };
    },
    grip: (t) =>
      (job.kind === 'part' && t > job.grabAt - 0.05 && t < job.releaseAt) ||
      (job.tool && t > job.tool.from && t < job.tool.to)
        ? 1
        : 0,
    hand: job.kind === 'power' ? 'point' : undefined
  });
}
export function updateBuild(dt, wantsToMove) {
  if (buildState.phase === 'walk') {
    // 移動の入力があればやめる
    if (wantsToMove) {
      buildState.phase = 'none';
      return false;
    }
    const dx = pcWorkSpot.x - playerGroup.position.x;
    const dz = pcWorkSpot.z - playerGroup.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.04) {
      beginBuildWork();
      return false;
    }
    const step = Math.min(dist, WALK_SPEED * 0.7 * dt);
    playerGroup.position.x += (dx / dist) * step;
    playerGroup.position.z += (dz / dist) * step;
    playerGroup.rotation.y += wrapAngle(Math.atan2(dx, dz) - playerGroup.rotation.y) * Math.min(1, dt * 12);
    advanceGait(dt, WALK_SPEED * 0.7);
    return true;
  }
  const result = pcBuild.update(dt, clock.elapsedTime);
  if (result) {
    buildState.phase = 'none';
    buildState.job = null;
    setActionShown(null);
    if (result.done) showToast(`${result.done}を取り付けました（${result.index}/${result.total}）`);
    if (result.done && result.index === result.total) showToast('組み立て完了。電源ボタンを押して起動しましょう');
    if (result.power && !buildState.celebrated) {
      buildState.celebrated = true;
      showAchievement(
        'computer',
        '自作PCが完成しました',
        'CPU・メモリ・SSD・クーラー・グラボ・電源を組み込み、起動に成功'
      );
    } else if (result.power !== undefined) showToast(result.power ? 'PCが起動しました' : 'PCの電源を切りました');
  }
  return false;
}
export function resetPcBuild() {
  if (pcBuild.busy) return;
  pcBuild.reset();
  buildState.phase = 'none';
  buildState.celebrated = false;
  setActionShown(null);
  showToast('PCを分解して、パーツをマットに戻しました');
}
