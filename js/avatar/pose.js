import { loadPref, savePref } from 'metaroom/prefs.js';
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import {
  DEG,
  SIT_POSE,
  advanceEmote,
  applyBodyPose as applyPose,
  applyAvatarHeadLook,
  applyEmoteAim,
  clampHeadLook,
  createGait,
  createTrackedHands,
  headLookToward,
  keepAboveFloor,
  setTrackedHands,
  startEmote,
  trackedHandsMessage,
  updateAvatarHeadLook,
  updateRemoteHandTargets
} from 'metaroom/avatar/pose.js';
import { addLang } from '../core/i18n.js';
import { host } from '../core/plugin-host.js';
import { pluginConfig } from '../core/plugin-config.js';
import * as THREE from 'three';
import { avatarHeight, defaultAvatarParts, currentAvatarRoot, currentVrm, riggedBones } from './avatar-loader.js';
import { VIEW, showToast, wrapAngle } from '../core/util.js';
import { camera, playerGroup, scene } from '../core/scene.js';
import { camPitch, camYaw, viewMode } from '../player/camera.js';
import { movementState, jumpTuck } from '../player/movement.js';
import { playFootstep } from '../core/audio.js';
import { currentHipY, sitState } from '../player/sitting.js';
import { inspecting } from '../room/interact.js';
import { getFurnitureCarry, sampleFurnitureCarry } from '../room/furniture.js';

// 姿勢の計算は metaroom の avatar/pose.js が行う。ここでは部室の状態（視点・座る・家具を持つなど）を渡す
export { DEG, SIT_POSE, applyAvatarHeadLook, updateAvatarHeadLook, updateRemoteHandTargets };
const trackedHands = createTrackedHands();
export function getLocalPoseContext() {
  return {
    root: currentAvatarRoot,
    actor: playerGroup,
    rig: riggedBones || (!currentVrm ? defaultAvatarParts : null),
    emote: emoteState,
    crouch: movementState.crouchBlend,
    deep: movementState.deepCrouchBlend,
    prone: movementState.proneBlend,
    tuck: jumpTuck(),
    floor: !!sitState.seat?.floor,
    hipY: currentHipY(),
    height: avatarHeight,
    hands: trackedHands,
    local: true,
    firstPersonSwing: isFirstPersonSwing(),
    carry: getFurnitureCarry(),
    debugGrip: debugPose.grip
  };
}
// context.carry（家具を持っている状態）から、持つ姿勢を求めて渡す
export function applyBodyPose(phase, walkAmt, runAmt, sprintAmt, sitAmt, dt, context = getLocalPoseContext()) {
  if (context.local) firstPersonHands.length = 0;
  const carryPose = sampleFurnitureCarry(context.carry, context.actor.position, context.actor.rotation.y);
  applyPose(phase, walkAmt, runAmt, sprintAmt, sitAmt, dt, {
    ...context,
    carryPose,
    shownHands: context.local ? firstPersonHands : null
  });
}

export let proneFloorLift = 0;
export function keepProneAboveFloor() {
  proneFloorLift = 0;
  if (!movementState.proneBlend || !currentAvatarRoot) return;
  proneFloorLift = keepAboveFloor(currentAvatarRoot, playerGroup);
}

// エモートの一覧（metaroom の emotes プラグイン。config/emotes.json で選べる）
addLang(emoteLang);
// ほかのプラグインも context.register('emote', id, 定義) でエモートを追加できる
host.use(emotes({ config: pluginConfig('emotes') }));
export const emoteRegistry = host.registries.of('emote');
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
  if (rig) applyEmoteAim(rig, emoteState, playerGroup, false, firstPersonHands);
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
  startEmote(emoteState, id, def, params);
}
export function firstPersonActionFocus() {
  return emoteState.def?.viewTarget?.();
}
export function firstPersonActionFocusWeight() {
  return emoteState.blend * (emoteState.def?.viewWeight?.(emoteState.t) ?? 1);
}
// 始めと終わりは0.25秒かけて通常の腕の動きと混ぜる
export function updateEmote(dt) {
  if (!emoteState.id) return;
  // face があれば、その位置の方へ体を向ける（座っているときと、歩いているときは向かない）
  const face = emoteState.def.face;
  if (face && !sitState.active && movementState.proneBlend === 0 && walkBlend < 0.1) {
    const yaw = Math.atan2(face.x - playerGroup.position.x, face.z - playerGroup.position.z);
    playerGroup.rotation.y += wrapAngle(yaw - playerGroup.rotation.y) * Math.min(1, dt * 10);
  }
  advanceEmote(emoteState, dt);
}
export function setTrackedHandPose(hands) {
  setTrackedHands(trackedHands, hands);
}

// 顔の向き: 2人称・3人称とも、カメラの方へ首と頭を回す。
// アクションメニューの「設定 → アバター → 顔の向き連動」で切り替え、既定はオン
export let headLookEnabled = loadPref('head-look', true);
let trackedHeadPose = null;
const headLook = { yaw: 0, pitch: 0 };
const INSPECT_LOOK_Y = 0.9; // 調べる物を見るときの視線の高さ（m）
const inspectTarget = new THREE.Vector3();
export function toggleHeadLook() {
  headLookEnabled = !headLookEnabled;
  savePref('head-look', headLookEnabled);
  showToast(headLookEnabled ? '顔の向き連動: オン' : '顔の向き連動: オフ');
}
export function setTrackedHeadPose(pose) {
  trackedHeadPose = pose;
}
// 1人称ではカメラが頭の位置にあるため動かさない。座る・エモート中も体の向きに合わせる
// 調べている物があればそれを見る（顔の向き連動の設定によらない）。なければカメラの方を見る
export function getLocalHeadLookTarget() {
  const rig = riggedBones;
  if (!rig?.head) return { yaw: 0, pitch: 0 };
  const target =
    viewMode === VIEW.FIRST || movementState.proneBlend > 0
      ? null
      : inspecting
        ? inspectTarget.set(inspecting.x, INSPECT_LOOK_Y, inspecting.wz)
        : headLookEnabled && !emoteState.id
          ? camera.position
          : null;
  let look = { yaw: 0, pitch: 0 };
  if (trackedHeadPose && viewMode !== VIEW.FIRST && movementState.proneBlend <= 0 && !inspecting && !emoteState.id)
    look = clampHeadLook(trackedHeadPose.yaw, trackedHeadPose.pitch);
  else if (emoteState.id === 'swing' && viewMode !== VIEW.FIRST) look = { ...swingFacing };
  else if (target) look = headLookToward(rig, playerGroup, target);
  // 全力で走っている間は前を向く（「走る」に近づくほど、カメラの方を見る量を減らす）
  const focus = emoteState.id === 'swing' ? 1 : 1 - sprintBlend * walkBlend;
  return { yaw: look.yaw * focus, pitch: look.pitch * focus };
}
export function updateHeadLook(dt) {
  updateAvatarHeadLook(headLook, getLocalHeadLookTarget(), dt, getLocalPoseContext());
}
export function getLocalHeadLookState() {
  return headLook;
}

// 歩行の位相と混ぜ具合。片足が着くたびに足音を鳴らす
const gait = createGait({ onStep: (run, side) => playFootstep(run, side) });
export let walkCycle = 0; // 歩行の位相（ラジアン）
export let walkBlend = 0; // 歩行ポーズの強さ（0: 静止 〜 1: 歩行）
export let runBlend = 0; // 走行ポーズの強さ（0: 歩行 〜 1: 走行）
export let sprintBlend = 0; // 走行の強さ（0: 小走り 〜 1: 全力）
export let gaitSpeed = 0; // 直近の移動速度（m/s）
export function setWalkBlend(v) {
  gait.state.walk = v;
  return (walkBlend = v);
}
export function setRunBlend(v) {
  gait.state.run = v;
  return (runBlend = v);
}
export function setSprintBlend(v) {
  gait.state.sprint = v;
  return (sprintBlend = v);
}
export function advanceGait(dt, speed) {
  gait.advance(dt, speed);
  walkCycle = gait.state.cycle;
  gaitSpeed = gait.state.speed;
}

// マルチプレイで送る顔の向き。1人称では自分の頭を動かさない（カメラが頭の位置にある）ため、
// 代わりに視線（カメラの向き）から求める。Webカメラで追跡しているときは顔の向きを優先する
export function getHeadLookState() {
  if (viewMode !== VIEW.FIRST) return { yaw: headLook.yaw, pitch: headLook.pitch };
  if (!riggedBones?.head || movementState.proneBlend > 0) return { yaw: 0, pitch: 0 };
  const yaw = trackedHeadPose ? trackedHeadPose.yaw : headLookEnabled ? wrapAngle(camYaw - playerGroup.rotation.y) : 0;
  const pitch = trackedHeadPose ? trackedHeadPose.pitch : headLookEnabled ? camPitch : 0;
  return clampHeadLook(yaw, pitch);
}
export function getHandTrackingState() {
  return trackedHandsMessage(trackedHands);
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
      if (position && (context ? context.prone > 0.01 : movementState.proneBlend > 0.01)) {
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
  return id === 'pickup' || Object.hasOwn(INTERNAL_ACTIONS, id) || emoteRegistry.has(id);
}
export function resolveSharedEmote(id, params) {
  if (id === 'pickup') return pickupEmote(params ?? {});
  if (Object.hasOwn(INTERNAL_ACTIONS, id)) return INTERNAL_ACTIONS[id];
  return emoteRegistry.get(id) ?? null;
}
