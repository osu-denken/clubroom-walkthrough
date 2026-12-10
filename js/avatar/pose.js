import { loadPref, savePref } from 'metaroom/prefs.js';
import * as THREE from 'three';
import { avatarHeight, defaultAvatarParts, currentAvatarRoot, currentVrm, riggedBones } from './avatar-loader.js';
import { VIEW, showToast, wrapAngle } from '../core/util.js';
import { camera, playerGroup, scene } from '../core/scene.js';
import { camPitch, camYaw, viewMode } from '../player/camera.js';
import { crouchBlend, deepCrouchBlend, jumpTuck, proneBlend } from '../player/movement.js';
import { playFootstep } from '../core/audio.js';
import { currentHipY, sitState } from '../player/sitting.js';
import { inspecting } from '../room/interact.js';
import { getFurnitureCarry, sampleFurnitureCarry } from '../room/furniture.js';

// ==========================================
// 6. 歩行・着座
// 角度は歩行の関節角度の文献値を目安にしている
// （股関節: 屈曲約30°・伸展約10°、膝: 遊脚期に最大約60°、腕振り: 約±15°）
// ==========================================
export const DEG = Math.PI / 180;
const tmpSwingQuat = new THREE.Quaternion();
function setJoint(entry, angle) {
  if (!entry) return;
  tmpSwingQuat.setFromAxisAngle(entry.axis, angle);
  entry.bone.quaternion.copy(entry.baseQuat).premultiply(tmpSwingQuat);
}
// 歩行周期（足が着いた瞬間を0、次に同じ足が着く瞬間を1とする）ごとの関節角度。屈曲（前へ振る）を正とする。
// 歩行: 股関節は接地時に約25°屈曲し、蹴り出しで約10°伸展、膝は遊脚期に最大約60°
// 走行: 立脚期は周期の約35%と短く、その後は両足が浮く。股関節は遊脚期に約40°（小走り）〜60°（走る）屈曲し、
//       膝は遊脚期の中ごろに約90〜110°曲がる。肘は約90°に曲げたまま、肩から腕を振る
const GAIT_KEYS = {
  walk: {
    hip: [
      [0, 25],
      [0.5, -10],
      [0.62, -5],
      [0.85, 30],
      [1, 25]
    ],
    knee: [
      [0, 5],
      [0.15, 15],
      [0.4, 5],
      [0.72, 60],
      [0.97, 5],
      [1, 5]
    ]
  },
  run: {
    hip: [
      [0, 28],
      [0.35, -12],
      [0.55, 15],
      [0.85, 'peak'],
      [1, 28]
    ],
    knee: [
      [0, 22],
      [0.15, 40],
      [0.35, 15],
      [0.6, 'peak'],
      [0.92, 30],
      [1, 22]
    ]
  }
};
// キーフレームの間を滑らかに補間する。'peak' の箇所は、速さに応じた最大値に置き換える
function sampleGait(keysList, u, peak) {
  for (let i = 1; i < keysList.length; i++) {
    const [u1, v1] = keysList[i];
    if (u <= u1) {
      const [u0, v0] = keysList[i - 1];
      const k = THREE.MathUtils.smoothstep((u - u0) / (u1 - u0), 0, 1);
      const a = v0 === 'peak' ? peak : v0;
      const b = v1 === 'peak' ? peak : v1;
      return THREE.MathUtils.lerp(a, b, k);
    }
  }
  return keysList[keysList.length - 1][1];
}
// runAmt: 0 で歩行、1 で走行。sprintAmt: 走行の強さ（小走り 0 〜 全力 1）
function legAngles(u, runAmt, sprintAmt) {
  const hipPeak = THREE.MathUtils.lerp(42, 60, sprintAmt);
  const kneePeak = THREE.MathUtils.lerp(90, 110, sprintAmt);
  const hip = THREE.MathUtils.lerp(
    sampleGait(GAIT_KEYS.walk.hip, u, 0),
    sampleGait(GAIT_KEYS.run.hip, u, hipPeak),
    runAmt
  );
  const knee = THREE.MathUtils.lerp(
    sampleGait(GAIT_KEYS.walk.knee, u, 0),
    sampleGait(GAIT_KEYS.run.knee, u, kneePeak),
    runAmt
  );
  return { hip: hip * DEG, knee: knee * DEG };
}
// 座った姿勢。椅子は太ももを水平にし、床はお尻を着けて脚を前へ伸ばし、膝を軽く立てる
export const SIT_POSE = {
  chair: { hip: 88 * DEG, knee: 90 * DEG, upperArm: 22 * DEG, lowerArm: 45 * DEG },
  floor: { hip: 130 * DEG, knee: 98 * DEG, upperArm: 28 * DEG, lowerArm: 20 * DEG, lean: 14 * DEG }
};
export function getLocalPoseContext() {
  return {
    root: currentAvatarRoot,
    actor: playerGroup,
    rig: riggedBones || (!currentVrm ? defaultAvatarParts : null),
    emote: emoteState,
    crouch: crouchBlend,
    deep: deepCrouchBlend,
    prone: proneBlend,
    tuck: jumpTuck(),
    floor: !!sitState.seat?.floor,
    hipY: currentHipY(),
    height: avatarHeight,
    hands: trackedHands,
    local: true,
    firstPerson: viewMode === VIEW.FIRST,
    firstPersonSwing: isFirstPersonSwing(),
    carry: getFurnitureCarry(),
    debugGrip: debugPose.grip
  };
}
export function applyBodyPose(phase, walkAmt, runAmt, sprintAmt, sitAmt, dt, context = getLocalPoseContext()) {
  if (context.local) firstPersonHands.length = 0;
  const { root, actor, emote, crouch = 0, deep = 0, prone = 0, tuck: tuckValue = 0, rig } = context;
  if (!rig) return;
  const u = (((phase / (Math.PI * 2)) % 1) + 1) % 1;
  const l = legAngles(u, runAmt, sprintAmt);
  const r = legAngles((u + 0.5) % 1, runAmt, sprintAmt);
  // 腕は反対側の脚と同じ向きに振る（左脚が後ろへ蹴り出すときに左腕が前）
  // 小走りでは歩くときに近い腕の振り方にし、全力に近づくほど大きく振る
  const armAmp = THREE.MathUtils.lerp(14, THREE.MathUtils.lerp(14, 42, sprintAmt), runAmt) * DEG;
  const armL = armAmp * Math.cos(Math.PI * 2 * (u - 0.45));
  const armR = -armL;
  const elbow = THREE.MathUtils.lerp(12, THREE.MathUtils.lerp(30, 90, sprintAmt), runAmt) * DEG;
  // ジャンプ中は腕を少し前へ上げて釣り合いを取る
  const jumpArm = 35 * DEG * tuckValue;
  const rest = 6 * DEG * (1 - walkAmt) * (1 - sitAmt);

  const mix = (walk, sit) => THREE.MathUtils.lerp(walk * walkAmt, sit, sitAmt);
  const sit = context.floor ? SIT_POSE.floor : SIT_POSE.chair;
  // エモートでしゃがむときは、股関節と膝を曲げて腰を落とす
  const body = emoteBody(emote);
  const carryPose = sampleFurnitureCarry(context.carry, actor.position, actor.rotation.y);
  if (carryPose) {
    body.crouch = Math.max(body.crouch, carryPose.bend);
    body.lean += carryPose.bend * 32 * DEG;
  }
  // しゃがむときは腰を落として上体を少し前へ傾ける
  // 座っている間は脚を座った姿勢に保ち、エモートのしゃがむ量は上体の前傾だけにする
  body.lean += body.crouch * 25 * DEG * sitAmt;
  body.crouch *= 1 - sitAmt;
  body.crouch = Math.max(body.crouch, Math.max(0.45 * crouch, 0.9 * deep) * (1 - sitAmt));
  body.lean += (18 + 12 * deep) * DEG * crouch * (1 - sitAmt);
  const crouchHip = 70 * DEG * body.crouch;
  const crouchKnee = 120 * DEG * body.crouch;
  // ジャンプ中は膝を胸へ引き寄せる（腰は下げない）
  const tuck = tuckValue;
  const tuckHip = 55 * DEG * tuck;
  const tuckKnee = 80 * DEG * tuck;
  const proneAmt = THREE.MathUtils.smoothstep(prone, 0, 1);
  const crawlSwing = Math.sin(phase) * walkAmt;
  const proneMix = (normal, degrees) => THREE.MathUtils.lerp(normal, degrees * DEG, proneAmt);
  setJoint(rig.leftUpperLeg, proneMix(-(mix(l.hip, sit.hip) + crouchHip + tuckHip), 4 * crawlSwing));
  setJoint(rig.rightUpperLeg, proneMix(-(mix(r.hip, sit.hip) + crouchHip + tuckHip * 0.8), -4 * crawlSwing));
  setJoint(
    rig.leftLowerLeg,
    proneMix(mix(l.knee, sit.knee) + crouchKnee + tuckKnee, 12 + 13 * Math.max(0, crawlSwing))
  );
  setJoint(
    rig.rightLowerLeg,
    proneMix(mix(r.knee, sit.knee) + crouchKnee + tuckKnee, 12 + 13 * Math.max(0, -crawlSwing))
  );
  // 肘は歩行中も軽く曲げ、座ると手を膝に置く程度に曲げる
  const arms = {
    leftUpper: mix(armL, sit.upperArm) + jumpArm,
    rightUpper: mix(armR, sit.upperArm) + jumpArm,
    leftLower: mix(elbow + Math.max(0, armL) * 0.5, sit.lowerArm) + rest,
    rightLower: mix(elbow + Math.max(0, armR) * 0.5, sit.lowerArm) + rest
  };
  setJoint(rig.leftUpperArm, proneMix(-arms.leftUpper, -108 + 15 * crawlSwing));
  setJoint(rig.rightUpperArm, proneMix(-arms.rightUpper, -108 - 15 * crawlSwing));
  setJoint(rig.leftLowerArm, proneMix(-arms.leftLower, -45 - 10 * crawlSwing));
  setJoint(rig.rightLowerArm, proneMix(-arms.rightLower, -45 + 10 * crawlSwing));
  // 指を曲げて握る（親指は浅く曲げる）。指さしでは人差し指だけ伸ばす
  const grip = Math.max(emoteGrip(emote), carryPose?.weight || 0, context.debugGrip ? 1 : 0);
  const pointing = emote.def && emote.def.hand === 'point';
  if (rig.rightFingers) {
    rig.rightFingers.forEach((f) => setJoint(f, (pointing && f.index ? 0 : grip) * (f.thumb ? 35 : 75) * DEG));
  }

  if (!root) return;
  // 上下動: 歩行は両脚支持期（u=0, 0.5）で低く、走行は立脚期の中ごろ（u≈0.17）で低く、両足が浮く間に高い
  const low = THREE.MathUtils.lerp(0, 0.17, runAmt);
  const amp = THREE.MathUtils.lerp(0.015, THREE.MathUtils.lerp(0.035, 0.05, sprintAmt), runAmt);
  const dip = (1 + Math.cos(Math.PI * 4 * (u - low))) / 2;
  // しゃがむ量に応じて、脚が縮んだ分だけ体を下げる（太もも・すねを脚の長さの半分ずつとみなす）
  const hipY = context.hipY ?? 0.8;
  const legDrop = hipY * (1 - (Math.cos(crouchHip) + Math.cos(crouchHip - crouchKnee)) / 2);
  const standingY = -amp * walkAmt * (1 - sitAmt) * dip - legDrop;
  // 走るときは上体を前へ傾ける（小走り約5°、全力約20°）。
  // 背骨と胸のボーンに分けて背中を丸め、体全体は少しだけ傾ける。ボーンがなければ体全体を傾ける
  const runLean = THREE.MathUtils.lerp(5, 20, sprintAmt) * DEG * runAmt * walkAmt * (1 - sitAmt);
  // 床に座ったときは、手を膝に置くように上体を少し前へ傾ける
  const lean = (runLean + (sit.lean || 0) * sitAmt + body.lean) * (1 - proneAmt);
  const spineShare = rig.chest ? 0.45 : 0.8;
  // 背骨は脚と回転の向きが逆で、正の回転で前へ曲がる
  if (rig.spine) setJoint(rig.spine, lean * spineShare);
  if (rig.chest) setJoint(rig.chest, lean * 0.35);
  if (rig.torsoPivot) rig.torsoPivot.rotation.x = lean;
  const standingTilt = rig.spine ? runLean * 0.2 : runLean * 0.8;
  const tilt = proneMix(standingTilt, 88);
  root.rotation.x = tilt;
  // 腰を支点にして体を倒し、頭と足を前後に伸ばす
  const proneHipY = 0.18 - actor.position.y;
  root.position.y =
    THREE.MathUtils.lerp(hipY * Math.cos(standingTilt) + standingY, proneHipY, proneAmt) - hipY * Math.cos(tilt);
  root.position.z = hipY * (Math.sin(standingTilt) * (1 - proneAmt) - Math.sin(tilt));
  // エモートの腕は、上体の傾きなどを反映したあとの姿勢から向きを合わせる
  if ((!proneAmt || emote.def?.allowProne) && !context.firstPersonSwing)
    applyEmoteAim(rig, emote, actor, !context.local);
  if (carryPose) {
    const heading = actor.rotation.y,
      sin = Math.sin(heading),
      cos = Math.cos(heading);
    for (const side of ['left', 'right']) {
      const upper = rig[side + 'UpperArm'],
        lower = rig[side + 'LowerArm'],
        hand = rig[side + 'Hand'];
      if (!upper || !lower || !hand) continue;
      const width = (side === 'left' ? 1 : -1) * carryPose.gripWidth;
      const near = carryPose.radius * 0.45;
      const target = new THREE.Vector3(
        carryPose.x + cos * width - sin * near,
        carryPose.y + carryPose.gripHeight,
        carryPose.z - sin * width - cos * near
      );
      reachHand(upper.bone, lower.bone, hand, target, carryPose.weight);
      if (context.local && carryPose.weight > 0) firstPersonHands.push(side);
    }
  } else applyTrackedHandPose(rig, dt, proneAmt, context);
}

const floorSampleCache = new WeakMap();
const floorSample = new THREE.Vector3();
export let proneFloorLift = 0;

function getFloorSamples(root) {
  const cached = floorSampleCache.get(root);
  if (cached) return cached;

  const meshes = [];
  root.traverse((mesh) => {
    if (mesh.isMesh && mesh.geometry.attributes.position?.count && !mesh.userData.isBrowOverlay) meshes.push(mesh);
  });
  // 頂点を毎フレーム全走査せず、各メッシュの描画対象から代表点を選ぶ
  const samplesPerMesh = Math.max(16, Math.floor(1200 / Math.max(1, meshes.length)));
  const samples = meshes.map((mesh) => {
    const { index, groups, attributes } = mesh.geometry;
    const ranges = Array.isArray(mesh.material)
      ? groups.filter(({ materialIndex }) => {
          const material = mesh.material[materialIndex];
          return material && material.visible && material.opacity > 0;
        })
      : [{ start: 0, count: index?.count ?? attributes.position.count }];
    const vertices = new Set();
    const count = Math.max(4, Math.floor(samplesPerMesh / Math.max(1, ranges.length)));
    for (const range of ranges) {
      const size = Math.min(count, range.count);
      for (let i = 0; i < size; i++) {
        const offset = Math.floor((i * (range.count - 1)) / Math.max(1, size - 1));
        const vertex = range.start + offset;
        vertices.add(index ? index.getX(vertex) : vertex);
      }
    }
    return { mesh, vertices };
  });
  floorSampleCache.set(root, samples);
  return samples;
}

export function keepProneAboveFloor() {
  proneFloorLift = 0;
  if (!proneBlend || !currentAvatarRoot) return;

  // スキンと VRM のボーンが今の姿勢を反映したあとで、床に近い点を測る
  playerGroup.updateMatrixWorld(true);
  let lowestY = Infinity;
  for (const { mesh, vertices } of getFloorSamples(currentAvatarRoot)) {
    let visible = true;
    for (let node = mesh; node && node !== currentAvatarRoot; node = node.parent) {
      if (!node.visible) {
        visible = false;
        break;
      }
    }
    if (!visible || (!Array.isArray(mesh.material) && (!mesh.material.visible || mesh.material.opacity === 0)))
      continue;
    for (const vertex of vertices) {
      mesh.getVertexPosition(vertex, floorSample).applyMatrix4(mesh.matrixWorld);
      if (Number.isFinite(floorSample.y)) lowestY = Math.min(lowestY, floorSample.y);
    }
  }
  proneFloorLift = Math.max(0, 0.012 - lowestY);
  currentAvatarRoot.position.y += proneFloorLift;
}

// エモート（腕の動き）。角度は前へ振る向きを正とし、時間 t（秒）で動かす
// エモート。腕は「どちらを向くか」で指定する（アバター基準の [x, y, z]。x は体の左、y は上、z は前）。
// 右腕の値を書けば、左腕は x を反転して使える
const mirror = ([x, y, z]) => [-x, y, z];
export const EMOTES = {
  // 肘を肩の高さ近くまで上げ、前腕を立てて左右に振る
  wave: {
    label: '手を振る',
    icon: 'hand',
    duration: 2.6,
    aim: (t) => ({
      rightUpper: [-0.8, 0.25, 0.35],
      rightLower: [-0.25 + 0.35 * Math.sin(t * 9), 1, 0.2],
      rightPalm: [0, 0, 1]
    })
  },
  // 両腕を斜め上へ伸ばし、弾むように上下させる
  cheer: {
    label: 'バンザイ',
    icon: 'child-reaching',
    duration: 2.2,
    aim: (t) => {
      const up = [-0.38, 1, 0.12 + 0.12 * Math.sin(t * 9)];
      const palm = [0.4, 0, 0.6];
      return {
        rightUpper: up,
        rightLower: up,
        rightPalm: palm,
        leftUpper: mirror(up),
        leftLower: mirror(up),
        leftPalm: mirror(palm)
      };
    }
  },
  // 右腕を胸の高さでまっすぐ前へ伸ばす
  point: {
    label: '指さす',
    icon: 'hand-point-right',
    duration: 2.4,
    aim: () => ({ rightUpper: [-0.2, 0.05, 1], rightLower: [-0.1, 0.1, 1], rightPalm: [0.6, -1, 0] }),
    hand: 'point',
    grip: () => 1
  },
  // 脇を締めて肘を体の前で曲げ、手のひらを向かい合わせて体の中心で打ち合わせる
  clap: {
    label: '拍手',
    icon: 'hands-clapping',
    duration: 2.4,
    aim: (t) => {
      const open = 0.5 + 0.5 * Math.sin(t * 15);
      // 前腕はわずかに内側へ向けるだけで、両手が体の中心で触れる（向けすぎると腕が交差する）
      const upper = [-0.15, -0.6, 0.8];
      const lower = [0.14 + 0.16 * (1 - open), 0.5, 0.85];
      const palm = [1, 0, 0];
      return {
        rightUpper: upper,
        rightLower: lower,
        rightPalm: palm,
        leftUpper: mirror(upper),
        leftLower: mirror(lower),
        leftPalm: mirror(palm)
      };
    }
  }
};
// def: EMOTES の値と同じ形。body(t) を持つものは上体の前傾（lean、度）としゃがむ量（crouch、0〜1）も動かす
export const emoteState = { id: null, def: null, t: 0, blend: 0 };
export const firstPersonHands = [];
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
const SWING_DURATION = 0.58;
// 構え、振り出し、一瞬の伸び、戻りに別々の間隔を割り当てる。
const SWING_KEYS = [
  [0, 0],
  [0.075, -0.19],
  [0.19, 1],
  [0.25, 0.93],
  [0.41, 0.12],
  [0.51, -0.09],
  [SWING_DURATION, 0]
];
const swingTarget = new THREE.Vector3();
const swingReach = new THREE.Vector3();
const swingShoulder = new THREE.Vector3();
const swingOffset = new THREE.Vector3();
const swingElbow = new THREE.Vector3();
const swingBend = new THREE.Vector3();
const bodyRotation = new THREE.Quaternion();
const swingFacing = { yaw: 0, pitch: 0 };
const swingRotation = new THREE.Quaternion();
const swingAngles = new THREE.Euler(0, 0, 0, 'YXZ');
const handViewDirection = new THREE.Vector3();
export function foregroundHandTarget(target, side, depth = 0.32) {
  const scale = avatarHeight / 1.56;
  const sign = side === 'right' ? 1 : -1;
  const direction = camera.getWorldDirection(handViewDirection);
  const lookingDown = THREE.MathUtils.smoothstep(-direction.y, 0.4, 0.94);
  // 見下ろすほど手を少し前に送る。手首が肩の真下に折れ込むのを防ぐ。
  target
    .set(sign * 0.15, depth * THREE.MathUtils.lerp(-0.38, 0.28, lookingDown), -depth * (1 + 0.18 * lookingDown))
    .multiplyScalar(scale);
  return camera.localToWorld(target);
}
export function isFirstPersonSwing() {
  return viewMode === VIEW.FIRST && emoteState.id === 'swing';
}
export function applyFirstPersonSwing() {
  const rig = riggedBones || (!currentVrm ? defaultAvatarParts : null);
  if (rig) applyEmoteAim(rig);
}
function swingExtension(t) {
  for (let i = 1; i < SWING_KEYS.length; i++) {
    const [end, to] = SWING_KEYS[i];
    if (t <= end) {
      const [start, from] = SWING_KEYS[i - 1];
      return THREE.MathUtils.lerp(from, to, THREE.MathUtils.smoothstep(t, start, end));
    }
  }
  return 0;
}
const swingPose = {
  duration: SWING_DURATION,
  showHands: true,
  blendTime: 0.08,
  aim(t, context = null) {
    const extension = swingExtension(t);
    const palm = [0.44 * (1 - Math.max(0, extension)), -1, 0];
    const rig = context?.rig || riggedBones || defaultAvatarParts;
    if (!rig?.rightUpperArm || !rig.rightLowerArm || !rig.rightHand) return {};
    const shoulder = rig.rightUpperArm.bone.getWorldPosition(swingShoulder);
    const elbow = rig.rightLowerArm.bone.getWorldPosition(swingElbow);
    const wrist = rig.rightHand.getWorldPosition(swingOffset);
    const armLength = shoulder.distanceTo(elbow) + elbow.distanceTo(wrist);
    if (!context && viewMode === VIEW.FIRST) {
      const aim = Math.max(0, extension);
      foregroundHandTarget(swingTarget, 'right', 0.31 + Math.min(0, extension) * 0.22);
      const lookDirection = camera.getWorldDirection(handViewDirection);
      swingOffset.copy(shoulder).sub(camera.position);
      const along = swingOffset.dot(lookDirection);
      const acrossSq = Math.max(0, swingOffset.lengthSq() - along * along);
      const radius = armLength * 0.96;
      // 照準線と腕の可動範囲が交わる位置まで手首を伸ばす。
      const depth = Math.max(0.12, along + Math.sqrt(Math.max(0, radius * radius - acrossSq)));
      swingReach.copy(camera.position).addScaledVector(lookDirection, depth);
      const rightTarget = swingTarget.lerp(swingReach, aim);
      swingBend.set(0.65, -1, 0).transformDirection(camera.matrixWorld);
      return {
        rightTarget,
        rightBend: swingBend,
        rightPalm: palm
      };
    }
    swingOffset.set(
      THREE.MathUtils.lerp(-0.27, 0.17, extension),
      THREE.MathUtils.lerp(-0.35, 0.04, extension),
      THREE.MathUtils.lerp(0.31, 0.91, extension)
    );
    (context?.actor || playerGroup).getWorldQuaternion(bodyRotation);
    const facing = context?.params?.facing || [swingFacing.yaw, swingFacing.pitch];
    swingAngles.set(facing[1], facing[0], 0);
    swingRotation.setFromEuler(swingAngles).premultiply(bodyRotation);
    swingOffset.multiplyScalar(armLength).applyQuaternion(swingRotation);
    swingBend.set(-0.65, -1, 0).applyQuaternion(swingRotation);
    return { rightTarget: shoulder.add(swingOffset), rightBend: swingBend, rightPalm: palm };
  },
  body: (t) => ({ lean: 6 * Math.max(0, swingExtension(t - 0.025)) }),
  grip: () => 1
};
export function startSwing() {
  if (emoteState.id === 'pickup' || emoteState.id === 'swing') return;
  const face = viewMode !== VIEW.FIRST && riggedBones?.head ? headLook : null;
  swingFacing.yaw = face?.yaw ?? 0;
  swingFacing.pitch = face?.pitch ?? 0;
  playEmote('swing', swingPose, { facing: [swingFacing.yaw, swingFacing.pitch] });
}
export function playEmote(id, def = resolveSharedEmote(id), params = null) {
  emoteState.params = params;
  emoteState.id = id;
  emoteState.def = def;
  emoteState.t = 0;
  emoteState.blend = 0;
}
export function firstPersonActionFocus() {
  return emoteState.def?.viewTarget?.();
}
export function firstPersonActionFocusWeight() {
  return emoteState.blend * (emoteState.def?.viewWeight?.(emoteState.t) ?? 1);
}
// 右手の握り具合（0: 開く 〜 1: 握る）
function emoteGrip(emote = emoteState) {
  if (!emote.def || !emote.def.grip) return 0;
  return emote.def.grip(emote.t) * emote.blend;
}
function emoteBody(emote = emoteState) {
  if (!emote.def || !emote.def.body) return { lean: 0, crouch: 0 };
  const { lean = 0, crouch = 0 } = emote.def.body(emote.t);
  return { lean: lean * DEG * emote.blend, crouch: crouch * emote.blend };
}
// 始めと終わりは0.25秒かけて通常の腕の動きと混ぜる
export function updateEmote(dt) {
  if (!emoteState.id) return;
  emoteState.t += dt;
  const { duration, face, blendTime = 0.25 } = emoteState.def;
  // face があれば、その位置の方へ体を向ける（座っているときと、歩いているときは向かない）
  if (face && !sitState.active && proneBlend === 0 && walkBlend < 0.1) {
    const yaw = Math.atan2(face.x - playerGroup.position.x, face.z - playerGroup.position.z);
    playerGroup.rotation.y += wrapAngle(yaw - playerGroup.rotation.y) * Math.min(1, dt * 10);
  }
  emoteState.blend = Math.min(1, emoteState.t / blendTime, (duration - emoteState.t) / blendTime);
  if (emoteState.t >= duration) {
    emoteState.id = null;
    emoteState.def = null;
    emoteState.blend = 0;
  }
}
// 腕の骨を、指定した向き（アバター基準）へ向ける。weight は 0〜1（0 なら今の姿勢のまま）
const IDENTITY_QUAT = new THREE.Quaternion();
const aimTmp = {
  from: new THREE.Vector3(),
  to: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  q: new THREE.Quaternion(),
  world: new THREE.Quaternion(),
  parent: new THREE.Quaternion(),
  body: new THREE.Quaternion()
};
// 世界座標での回転 q をボーンに加える。親の座標系への変換は行列で行う。
// FBX には左右反転（負のスケール）を含む階層があり、クォータニオンへの分解では回転の向きが逆になるため
const boneTmp = {
  m: new THREE.Matrix4(),
  p: new THREE.Matrix4(),
  pInv: new THREE.Matrix4(),
  local: new THREE.Matrix4()
};
function rotateBoneWorld(bone, q) {
  bone.parent.updateWorldMatrix(true, false);
  boneTmp.p.copy(bone.parent.matrixWorld).setPosition(0, 0, 0);
  boneTmp.pInv.copy(boneTmp.p).invert();
  boneTmp.m.makeRotationFromQuaternion(q);
  // 親の座標系での回転 = 親⁻¹ × q × 親。これを今のローカル回転に掛ける
  boneTmp.local.makeRotationFromQuaternion(bone.quaternion);
  boneTmp.local.premultiply(boneTmp.p).premultiply(boneTmp.m).premultiply(boneTmp.pInv);
  bone.quaternion.setFromRotationMatrix(boneTmp.local).normalize();
  bone.updateMatrixWorld(true);
}
function aimBoneWorld(bone, child, direction, weight) {
  if (!bone || !child || weight <= 0) return;
  bone.getWorldPosition(aimTmp.from);
  child.getWorldPosition(aimTmp.to);
  const current = aimTmp.to.sub(aimTmp.from);
  if (current.lengthSq() < 1e-10 || direction.lengthSq() < 1e-10) return;
  current.normalize();
  aimTmp.q.setFromUnitVectors(current, direction.normalize());
  aimTmp.q.slerp(IDENTITY_QUAT, 1 - weight);
  rotateBoneWorld(bone, aimTmp.q);
}
function aimBone(bone, child, dir, weight, actor = playerGroup) {
  actor.getWorldQuaternion(aimTmp.body);
  aimTmp.dir.set(dir[0], dir[1], dir[2]).applyQuaternion(aimTmp.body);
  aimBoneWorld(bone, child, aimTmp.dir, weight);
}

const handIk = {
  shoulder: new THREE.Vector3(),
  elbow: new THREE.Vector3(),
  wrist: new THREE.Vector3(),
  axis: new THREE.Vector3(),
  bend: new THREE.Vector3(),
  direction: new THREE.Vector3()
};
function reachHand(upper, lower, hand, target, weight, bendHint) {
  const { shoulder, elbow, wrist, axis, bend, direction } = handIk;
  upper.getWorldPosition(shoulder);
  lower.getWorldPosition(elbow);
  hand.getWorldPosition(wrist);
  const arm = shoulder.distanceTo(elbow);
  const forearm = elbow.distanceTo(wrist);
  axis.copy(target).sub(shoulder);
  if (arm < 1e-5 || forearm < 1e-5 || axis.lengthSq() < 1e-10) return;
  const reach = THREE.MathUtils.clamp(axis.length(), Math.abs(arm - forearm) + 1e-6, arm + forearm - 1e-6);
  axis.normalize();
  if (bendHint) bend.copy(bendHint);
  else bend.copy(elbow).sub(shoulder);
  bend.addScaledVector(axis, -bend.dot(axis));
  if (bend.lengthSq() < 1e-8) {
    if (Math.abs(axis.y) < 0.95) bend.set(0, -1, 0);
    else bend.set(1, 0, 0);
    bend.addScaledVector(axis, -bend.dot(axis));
  }
  // 上腕と前腕の長さを保つ三角形から、肘の位置を求める
  const along = (arm * arm - forearm * forearm + reach * reach) / (2 * reach);
  const offset = Math.sqrt(Math.max(0, arm * arm - along * along));
  direction.copy(axis).multiplyScalar(along).addScaledVector(bend.normalize(), offset);
  aimBoneWorld(upper, lower, direction, weight);
  lower.getWorldPosition(elbow);
  direction.copy(shoulder).addScaledVector(axis, reach).sub(elbow);
  aimBoneWorld(lower, hand, direction, weight);
}
const trackedHands = {
  left: { weight: 0, targetWeight: 0, x: 0.65, targetX: 0.65, y: 0.7, targetY: 0.7, z: 0, targetZ: 0 },
  right: { weight: 0, targetWeight: 0, x: 0.35, targetX: 0.35, y: 0.7, targetY: 0.7, z: 0, targetZ: 0 }
};
const trackedHandSides = ['left', 'right'];
const trackedHandTargets = {
  left: new THREE.Vector3(),
  right: new THREE.Vector3()
};
export function setTrackedHandPose(hands) {
  trackedHandSides.forEach((side) => {
    const state = trackedHands[side];
    const hand = hands?.[side];
    state.targetWeight = hand ? 1 : 0;
    if (!hand) return;
    state.targetX = THREE.MathUtils.clamp(hand.x, 0, 1);
    state.targetY = THREE.MathUtils.clamp(hand.y, 0, 1);
    state.targetZ = THREE.MathUtils.clamp(hand.z, -0.5, 0.5);
  });
}
function applyTrackedHandPose(rig, dt, proneAmt, context = null) {
  const height = Math.max(context.height ?? 1.6, 0.1);
  trackedHandSides.forEach((side) => {
    const state = context.hands?.[side];
    if (!state) return;
    state.weight = THREE.MathUtils.damp(state.weight, state.targetWeight, 12, dt);
    state.x = THREE.MathUtils.damp(state.x, state.targetX, 12, dt);
    state.y = THREE.MathUtils.damp(state.y, state.targetY, 12, dt);
    state.z = THREE.MathUtils.damp(state.z, state.targetZ, 12, dt);
    const upper = rig[`${side}UpperArm`];
    const lower = rig[`${side}LowerArm`];
    const hand = rig[`${side}Hand`];
    if (
      state.weight < 0.001 ||
      (!context && viewMode === VIEW.FIRST) ||
      proneAmt > 0.01 ||
      context.emote?.id ||
      !upper ||
      !lower ||
      !hand
    )
      return;
    const target = trackedHandTargets[side].set(
      (0.5 - state.x) * height,
      (1.15 - state.y * 0.85) * height,
      (0.15 - state.z * 0.8) * height
    );
    context.actor.localToWorld(target);
    reachHand(upper.bone, lower.bone, hand, target, state.weight, null);
  });
}
// 前腕をねじり、手のひらを指定した向き（アバター基準）へ近づける
const twistTmp = {
  axis: new THREE.Vector3(),
  cur: new THREE.Vector3(),
  want: new THREE.Vector3(),
  a: new THREE.Vector3(),
  q: new THREE.Quaternion()
};
function twistToPalm(lower, hand, palmLocal, dir, weight, actor = playerGroup) {
  if (!lower || !hand || !palmLocal || weight <= 0) return;
  lower.getWorldPosition(twistTmp.a);
  hand.getWorldPosition(twistTmp.axis).sub(twistTmp.a);
  if (twistTmp.axis.lengthSq() < 1e-10) return;
  twistTmp.axis.normalize();
  hand.updateWorldMatrix(true, false);
  twistTmp.cur.copy(palmLocal).transformDirection(hand.matrixWorld);
  actor.getWorldQuaternion(aimTmp.body);
  twistTmp.want.set(dir[0], dir[1], dir[2]).applyQuaternion(aimTmp.body);
  // 前腕の軸に垂直な面へ投影し、その面内での角度だけ回す
  twistTmp.cur.addScaledVector(twistTmp.axis, -twistTmp.cur.dot(twistTmp.axis));
  twistTmp.want.addScaledVector(twistTmp.axis, -twistTmp.want.dot(twistTmp.axis));
  if (twistTmp.cur.lengthSq() < 1e-8 || twistTmp.want.lengthSq() < 1e-8) return;
  const angle = Math.atan2(
    twistTmp.a.crossVectors(twistTmp.cur, twistTmp.want).dot(twistTmp.axis),
    twistTmp.cur.dot(twistTmp.want)
  );
  twistTmp.q.setFromAxisAngle(twistTmp.axis, angle * weight);
  rotateBoneWorld(lower, twistTmp.q);
}
function applyEmoteAim(rig, emote = emoteState, actor = playerGroup, remote = false) {
  if (!emote.def || !emote.def.aim) return;
  const pose = emote.def.aim(emote.t, remote ? { rig, actor, params: emote.params, prone: emote.prone } : null);
  const w = emote.blend * (pose.weight ?? 1);
  const firstChild = (entry) => entry && entry.bone.children.find((c) => c.isBone || c.type === 'Object3D' || c.isMesh);
  [
    ['right', rig.rightHand],
    ['left', rig.leftHand]
  ].forEach(([side, hand]) => {
    const upper = rig[`${side}UpperArm`];
    const lower = rig[`${side}LowerArm`];
    const wrist = hand || firstChild(lower);
    const target = pose[`${side}Target`];
    const upperDirection = pose[`${side}Upper`];
    const lowerDirection = pose[`${side}Lower`];
    if (
      !remote &&
      emote.def.showHands &&
      w > 0 &&
      upper &&
      lower &&
      wrist &&
      (target || upperDirection || lowerDirection)
    ) {
      firstPersonHands.push(side);
    }
    if (target && upper && lower && wrist) {
      reachHand(upper.bone, lower.bone, wrist, target, w, pose[`${side}Bend`]);
    } else {
      if (upperDirection && upper && lower) aimBone(upper.bone, lower.bone, upperDirection, w, actor);
      if (lowerDirection && lower) aimBone(lower.bone, wrist, lowerDirection, w, actor);
    }
    if (pose[`${side}Palm`] && lower) twistToPalm(lower.bone, hand, rig[`${side}Palm`], pose[`${side}Palm`], w, actor);
  });
}

// 顔の向き: 2人称・3人称とも、カメラの方へ首と頭を回す。
// アクションメニューの「設定 → アバター → 顔の向き連動」で切り替え、既定はオン
export let headLookEnabled = loadPref('head-look', true);
let trackedHeadPose = null;
const HEAD_YAW_MAX = 70 * DEG;
const HEAD_PITCH_UP = 35 * DEG;
const HEAD_PITCH_DOWN = 45 * DEG;
const headLook = { yaw: 0, pitch: 0 };
const INSPECT_LOOK_Y = 0.9; // 調べる物を見るときの視線の高さ（m）
const headTmp = {
  target: new THREE.Vector3(),
  dir: new THREE.Vector3(),
  body: new THREE.Quaternion(),
  q: new THREE.Quaternion(),
  axis: new THREE.Vector3(),
  head: new THREE.Vector3()
};
export function toggleHeadLook() {
  headLookEnabled = !headLookEnabled;
  savePref('head-look', headLookEnabled);
  showToast(headLookEnabled ? '顔の向き連動: オン' : '顔の向き連動: オフ');
}
export function setTrackedHeadPose(pose) {
  trackedHeadPose = pose;
}
// 上下・左右とも可動域を制限し、首が裏返ったり真後ろへ回ったりしないようにする
export function getLocalHeadLookTarget() {
  const rig = riggedBones;
  if (!rig || !rig.head) return { yaw: 0, pitch: 0 };
  // 1人称ではカメラが頭の位置にあるため動かさない。座る・エモート中も体の向きに合わせる
  // 調べている物があればそれを見る（顔の向き連動の設定によらない）。なければカメラの方を見る
  const target =
    viewMode === VIEW.FIRST || proneBlend > 0
      ? null
      : inspecting
        ? headTmp.target.set(inspecting.x, INSPECT_LOOK_Y, inspecting.wz)
        : headLookEnabled && !emoteState.id
          ? camera.position
          : null;
  let yaw = 0;
  let pitch = 0;
  const useTrackedPose = trackedHeadPose && viewMode !== VIEW.FIRST && proneBlend <= 0 && !inspecting && !emoteState.id;
  if (useTrackedPose) {
    yaw = THREE.MathUtils.clamp(trackedHeadPose.yaw, -HEAD_YAW_MAX, HEAD_YAW_MAX);
    pitch = THREE.MathUtils.clamp(trackedHeadPose.pitch, -HEAD_PITCH_UP, HEAD_PITCH_DOWN);
  } else if (emoteState.id === 'swing' && viewMode !== VIEW.FIRST) {
    ({ yaw, pitch } = swingFacing);
  } else if (target) {
    playerGroup.getWorldQuaternion(headTmp.body);
    rig.head.bone.getWorldPosition(headTmp.head);
    headTmp.dir.copy(target).sub(headTmp.head);
    headTmp.dir.applyQuaternion(headTmp.body.clone().invert()).normalize();
    yaw = THREE.MathUtils.clamp(Math.atan2(headTmp.dir.x, headTmp.dir.z), -HEAD_YAW_MAX, HEAD_YAW_MAX);
    // カメラが真後ろにあるときは首を正面に戻す（左右に振り切れて反対側へ跳ばないように）
    if (Math.abs(Math.atan2(headTmp.dir.x, headTmp.dir.z)) > 150 * DEG) yaw = 0;
    pitch = THREE.MathUtils.clamp(
      -Math.asin(THREE.MathUtils.clamp(headTmp.dir.y, -1, 1)),
      -HEAD_PITCH_UP,
      HEAD_PITCH_DOWN
    );
  }
  // 全力で走っている間は前を向く（「走る」に近づくほど、カメラの方を見る量を減らす）
  const focus = emoteState.id === 'swing' ? 1 : 1 - sprintBlend * walkBlend;
  return { yaw: yaw * focus, pitch: pitch * focus };
}
export function updateAvatarHeadLook(state, target, dt, context) {
  state.yaw = THREE.MathUtils.damp(state.yaw, target.yaw, 8, dt);
  state.pitch = THREE.MathUtils.damp(state.pitch, target.pitch, 8, dt);
  applyAvatarHeadLook(context.rig, context.actor, context.root, state.yaw, state.pitch, context.prone);
}
export function updateHeadLook(dt) {
  updateAvatarHeadLook(headLook, getLocalHeadLookTarget(), dt, getLocalPoseContext());
}
export function getLocalHeadLookState() {
  return headLook;
}

export let walkCycle = 0; // 歩行の位相（ラジアン）
export let walkBlend = 0;
export function setWalkBlend(v) {
  return (walkBlend = v);
} // 歩行ポーズの強さ（0: 静止 〜 1: 歩行）
export let runBlend = 0;
export function setRunBlend(v) {
  return (runBlend = v);
} // 走行ポーズの強さ（0: 歩行 〜 1: 走行）
export let sprintBlend = 0;
export function setSprintBlend(v) {
  return (sprintBlend = v);
} // 走行の強さ（0: 小走り 〜 1: 全力）
export let gaitSpeed = 0; // 直近の移動速度（m/s）

// 1周期（2歩）で進む距離は速いほど長くなる。片足が着くたびに足音を鳴らす
export function advanceGait(dt, speed) {
  gaitSpeed = speed;
  const stride = 0.9 + 0.4 * speed;
  const before = Math.floor(walkCycle / Math.PI);
  walkCycle += dt * speed * ((Math.PI * 2) / stride);
  const after = Math.floor(walkCycle / Math.PI);
  if (after !== before) playFootstep(runBlend, after % 2 === 0 ? -1 : 1);
}

// マルチプレイで送る顔の向き。1人称では自分の頭を動かさない（カメラが頭の位置にある）ため、
// 代わりに視線（カメラの向き）から求める。Webカメラで追跡しているときは顔の向きを優先する
export function getHeadLookState() {
  if (viewMode !== VIEW.FIRST) return { yaw: headLook.yaw, pitch: headLook.pitch };
  if (!riggedBones?.head || proneBlend > 0) return { yaw: 0, pitch: 0 };
  const yaw = trackedHeadPose ? trackedHeadPose.yaw : headLookEnabled ? wrapAngle(camYaw - playerGroup.rotation.y) : 0;
  const pitch = trackedHeadPose ? trackedHeadPose.pitch : headLookEnabled ? camPitch : 0;
  return {
    yaw: THREE.MathUtils.clamp(yaw, -HEAD_YAW_MAX, HEAD_YAW_MAX),
    pitch: THREE.MathUtils.clamp(pitch, -HEAD_PITCH_UP, HEAD_PITCH_DOWN)
  };
}
export function applyAvatarHeadLook(rig, actor, root, yaw, pitch, prone = 0) {
  if (!rig?.head) return;
  const parts = [rig.neck, rig.head].filter(Boolean);
  parts.forEach((p) => p.bone.quaternion.copy(p.baseQuat));
  if (prone > 0) {
    const proneAmt = THREE.MathUtils.smoothstep(prone, 0, 1);
    const torsoTilt = root?.rotation.x ?? 0;
    const correction = (8 * DEG - torsoTilt) * proneAmt;
    actor.getWorldQuaternion(headTmp.body);
    headTmp.axis.set(1, 0, 0).applyQuaternion(headTmp.body);
    for (const part of parts) {
      const share = parts.length === 1 ? 1 : part === rig.neck ? 0.45 : 0.55;
      headTmp.q.setFromAxisAngle(headTmp.axis, correction * share);
      rotateBoneWorld(part.bone, headTmp.q);
    }
  }

  actor.getWorldQuaternion(headTmp.body);
  for (const p of parts) {
    const share = parts.length === 1 ? 1 : p === rig.neck ? 0.4 : 0.6;
    headTmp.axis.set(0, 1, 0).applyQuaternion(headTmp.body);
    headTmp.q.setFromAxisAngle(headTmp.axis, yaw * share);
    rotateBoneWorld(p.bone, headTmp.q);
    headTmp.axis.set(1, 0, 0).applyQuaternion(headTmp.body);
    headTmp.q.setFromAxisAngle(headTmp.axis, pitch * share);
    rotateBoneWorld(p.bone, headTmp.q);
  }
}

export function getHandTrackingState() {
  return Object.fromEntries(
    trackedHandSides
      .filter((side) => trackedHands[side].targetWeight > 0)
      .map((side) => {
        const h = trackedHands[side];
        return [side, [h.targetX, h.targetY, h.targetZ].map((v) => Math.round(v * 1000) / 1000)];
      })
  );
}
export function updateRemoteHandTargets(states, input) {
  for (const side of trackedHandSides) {
    const h = input?.[side];
    const state = (states[side] ??= { weight: 0, x: 0.5, y: 0.7, z: 0, targetX: 0.5, targetY: 0.7, targetZ: 0 });
    state.targetWeight = h ? 1 : 0;
    if (h) [state.targetX, state.targetY, state.targetZ] = h;
  }
}

const INTERNAL_ACTIONS = {
  swing: swingPose,
  inspect: { duration: 1.6, aim: () => ({}), body: (t) => ({ lean: 10 * Math.sin(Math.min(1, t / 1.6) * Math.PI) }) }
};
export function pickupEmote(params = {}) {
  const low = params.low || 0,
    position = Array.isArray(params.position) ? new THREE.Vector3(...params.position) : null;
  const target = new THREE.Vector3(),
    rotation = new THREE.Quaternion();
  const mix = (a, b, k) => a.map((v, i) => THREE.MathUtils.lerp(v, b[i], k));
  return {
    duration: 1.5,
    allowProne: true,
    showHands: true,
    face: position ? { x: position.x, z: position.z } : null,
    viewTarget: () => position,
    viewWeight: (t) => 1 - THREE.MathUtils.smoothstep(t, 0.45, 0.78),
    body: () => ({ lean: THREE.MathUtils.lerp(10, 40, low), crouch: 0.55 * low }),
    grip: (t) => THREE.MathUtils.smoothstep(t, 0.4, 0.57),
    aim(t, context = null) {
      const pull = THREE.MathUtils.smoothstep(t, 0.55, 0.95),
        rightPalm = mix([0, -1, 0.2], [0.6, 0, -0.4], pull);
      const rig = context?.rig || riggedBones || defaultAvatarParts,
        actor = context?.actor || playerGroup;
      if (position && !context && viewMode === VIEW.FIRST)
        return { rightTarget: foregroundHandTarget(target, 'right').lerp(position, 1 - pull), rightPalm };
      if (position && (context ? context.prone > 0.01 : proneBlend > 0.01)) {
        if (!rig?.rightHand) return { rightTarget: position, rightPalm };
        return { rightTarget: rig.rightHand.getWorldPosition(target).lerp(position, 1 - pull), rightPalm };
      }
      let reach = params.target || [0, -0.5, 1];
      if (position && rig?.rightUpperArm && t < 0.45) {
        rig.rightUpperArm.bone.getWorldPosition(target);
        target.subVectors(position, target);
        actor.getWorldQuaternion(rotation).invert();
        reach = target.applyQuaternion(rotation).toArray();
      }
      return {
        rightUpper: mix(reach, [-0.25, -0.75, 0.35], pull),
        rightLower: mix(reach, [0.45, 0.55, 0.7], pull),
        rightPalm
      };
    }
  };
}
// Internal interactions are synchronized but are not selectable emotes.
export function isSharedEmote(id) {
  return id === 'pickup' || Object.hasOwn(INTERNAL_ACTIONS, id) || Object.hasOwn(EMOTES, id);
}
export function resolveSharedEmote(id, params) {
  if (id === 'pickup') return pickupEmote(params ?? {});
  if (Object.hasOwn(INTERNAL_ACTIONS, id)) return INTERNAL_ACTIONS[id];
  return Object.hasOwn(EMOTES, id) ? EMOTES[id] : null;
}
