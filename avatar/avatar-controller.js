// 部室のアバターの毎フレームの更新。処理は metaroom の AvatarController が行い、
// ここでは部室の姿勢の状態（pose.js）と、エモートの定義の探し方を渡す
import { AvatarController as BaseController } from 'metaroom/avatar/avatar-controller.js';
import {
  applyBodyPose,
  getLocalHeadLookState,
  getLocalHeadLookTarget,
  getLocalPoseContext,
  resolveSharedEmote
} from './pose.js';

export class AvatarController extends BaseController {
  constructor({ local = false, ...options } = {}) {
    super({
      ...options,
      resolveEmote: resolveSharedEmote,
      // 家具を持つ姿勢などの部室の状態を反映するため、pose.js の applyBodyPose を使う
      applyPose: applyBodyPose,
      local: local
        ? { context: getLocalPoseContext, lookTarget: getLocalHeadLookTarget, look: getLocalHeadLookState() }
        : null
    });
  }
}
let localAvatarController = null;
export function getLocalAvatarController() {
  return (localAvatarController ??= new AvatarController({ local: true }));
}
