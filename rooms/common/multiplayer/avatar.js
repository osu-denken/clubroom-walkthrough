// アバターの共有（@metaroom/avatar の avatar-share.js）に、表示中のアバターの情報を渡す
import { borrowLocalAvatar as borrow, encodeAvatar as encode } from '@metaroom/avatar/avatar-share.js';
import { annotateSharedVrm, avatarPartTargets, clothVariantTargets } from '../../../plugins/avatar/loader.js';

export {
  AVATAR_MEMORY_BUDGET,
  AvatarPool,
  COMPACT_AVATAR_LIMITS,
  LOW_MEMORY_AVATAR_DEVICE,
  MAX_AVATAR_BYTES,
  avatarHash,
  decryptAvatar,
  encryptAvatar,
  inspectSharedAvatar
} from '@metaroom/avatar/avatar-share.js';

const scene = { annotate: annotateSharedVrm, partTargets: avatarPartTargets, clothTargets: clothVariantTargets };
export const encodeAvatar = (root, quality, onProgress, limits) => encode(root, quality, onProgress, limits, scene);
export const borrowLocalAvatar = (source) => borrow(source, annotateSharedVrm);
