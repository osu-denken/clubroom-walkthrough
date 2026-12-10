import {
  applyBodyPose,
  getLocalPoseContext,
  getLocalHeadLookTarget,
  getLocalHeadLookState,
  updateAvatarHeadLook,
  updateRemoteHandTargets,
  resolveSharedEmote
} from './pose.js';
import { createSharedExpressions, createSharedSprings } from '@metaroom/avatar/avatar-vrm-runtime.js';
import { createExpressionController, getLocalBlinkClock, extrapolateBlinkClock } from '@metaroom/avatar/avatar-expression.js';
import { collectMorphTargets, getLocalExpressionBindings, getLocalExpressionInput } from './avatar-loader.js';

export class AvatarController {
  constructor({ root, actor = root, rig = null, height = 1.6, local = false, humanoid = null } = {}) {
    this.root = root;
    this.actor = actor;
    this.rig = rig;
    this.height = height;
    this.local = local;
    this.humanoid = humanoid;
    this.hands = {};
    this.look = local ? getLocalHeadLookState() : { yaw: 0, pitch: 0 };
    this.sharedExpressions = local ? null : createSharedExpressions(root);
    this.springs = local ? null : createSharedSprings(root);
    this.springPosition = null;
    this.expression = local
      ? null
      : createExpressionController(
          this.sharedExpressions?.targets || collectMorphTargets(root),
          this.sharedExpressions
        );
  }
  getPoseContext(action, pose, actionAge) {
    if (this.local) return getLocalPoseContext();
    const [, crouch, deep, prone] = pose;
    updateRemoteHandTargets(this.hands, action.hands);
    const def = resolveSharedEmote(action.id, action.params || {});
    const t = (action.t || 0) + Math.max(0, actionAge);
    const active = def && t < def.duration,
      fade = def?.blendTime || 0.25;
    const blend = active ? Math.max(0, Math.min(1, t / fade, (def.duration - t) / fade)) : 0;
    return {
      root: this.root,
      actor: this.actor,
      rig: this.rig,
      hands: this.hands,
      height: this.height,
      hipY: this.rig?.hipY || 0.8,
      crouch,
      deep,
      prone,
      tuck: action.tuck || 0,
      floor: action.floor,
      carry: action.carry,
      emote: { id: active ? action.id : null, def: active ? def : null, t, blend, params: action.params, prone }
    };
  }
  update(dt, { pose, action = {}, actionAge = 0 } = {}) {
    if (pose) {
      const context = this.getPoseContext(action, pose, actionAge);
      const [sit, , , , walk, run, sprint, phase] = pose;
      if (context.rig) {
        if (!context.local) {
          context.root.position.set(0, 0, 0);
          context.root.rotation.set(0, 0, 0);
        }
        applyBodyPose(phase, walk, run, sprint, sit, dt, context);
      }
      if (context.rig) {
        const target = this.local
          ? getLocalHeadLookTarget()
          : { yaw: action.look?.[0] || 0, pitch: action.look?.[1] || 0 };
        updateAvatarHeadLook(this.look, target, dt, context);
      }
    }
    if (this.local) {
      const { targets, vrm } = getLocalExpressionBindings();
      if (this.expressionTargets !== targets || this.expressionVrm !== vrm) {
        this.expressionTargets = targets;
        this.expressionVrm = vrm;
        this.expression = createExpressionController(targets, vrm);
      }
    }
    const input = this.local
      ? { ...getLocalExpressionInput(), blinkClock: getLocalBlinkClock() }
      : { expression: action.expression, face: action.face || {}, blink: action.blink !== false,
          blinkClock: extrapolateBlinkClock(action.blinkClock, actionAge) };
    this.expression.update(dt, input);
    this.humanoid?.update();
    this.sharedExpressions?.expressionManager.update();
    if (this.springs) {
      // 毎フレームの割り当てを避けるため、前回と今回の位置のベクトルを入れ替えて使用する
      const position = this.actor.getWorldPosition(this.springProbe || this.actor.position.clone());
      const reset = !this.springPosition || this.springPosition.distanceToSquared(position) > 0.5 * 0.5;
      this.springProbe = this.springPosition;
      this.springPosition = position;
      this.actor.updateMatrixWorld(true);
      if (reset) this.springs.reset();
      else this.springs.update(Math.min(dt, 0.05));
    }
  }
}
let localAvatarController = null;
export function getLocalAvatarController() {
  return (localAvatarController ??= new AvatarController({ local: true }));
}
