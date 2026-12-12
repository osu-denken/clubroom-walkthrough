// 相手のアバターの毎フレームの更新。処理は metaroom の AvatarController が行い、
// ここでは部室の姿勢（家具を持つ姿勢など）とエモート・動作の定義の探し方を渡す
import { AvatarController as BaseController } from 'metaroom/avatar/avatar-controller.js';
import { applyBodyPose, resolveSharedEmote } from './pose.js';

export class AvatarController extends BaseController {
  constructor(options = {}) {
    super({ ...options, resolveEmote: resolveSharedEmote, applyPose: applyBodyPose });
  }
}
