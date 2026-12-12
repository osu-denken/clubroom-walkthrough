// 1人称の腕の表示。処理は metaroom の createFirstPersonArms が行う
import { createFirstPersonArms } from 'metaroom/avatar/first-person.js';
import { currentAvatarRoot, currentVrm, defaultAvatarParts, riggedBones } from './avatar-loader.js';

export const renderAvatarArms = createFirstPersonArms({
  get root() {
    return currentAvatarRoot;
  },
  get vrm() {
    return currentVrm;
  },
  get bones() {
    return riggedBones;
  },
  get defaultParts() {
    return defaultAvatarParts;
  }
});
