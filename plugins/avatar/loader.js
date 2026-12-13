// 部室のアバター。読み込みと状態は metaroom の createAvatarLoader が行い、ここでは上部のバーのボタンとつなぐ。
// 表示中のアバターの状態は、これまでどおり export let で公開する（読み込むたびに更新する）
import { bindFileDrop, bindFileInputs } from 'metaroom/ui/file-drop.js';
import { loadPref, savePref } from 'metaroom/prefs.js';
import {
  setAutoBlinkEnabled,
  toggleAutoBlink as toggleAutoBlinkState
} from '@metaroom/avatar/avatar-expression-state.js';

export { setupNaturalPoseAndBones } from '@metaroom/avatar/avatar-bones.js';
export {
  autoBlinkEnabled,
  availableExpressions,
  collectMorphTargets,
  getActiveExpression,
  getAutoBlinkEnabled,
  getFaceTrackingState,
  getLocalExpressionBindings,
  getLocalExpressionInput,
  setExpression,
  setFaceTrackingWeights
} from '@metaroom/avatar/avatar-expression-state.js';
export { annotateSharedPoseRig } from '@metaroom/avatar/avatar-shared-rig.js';

setAutoBlinkEnabled(loadPref('auto-blink', true));
export function toggleAutoBlink() {
  savePref('auto-blink', toggleAutoBlinkState());
}

export let currentAvatarRoot = null;
export let currentVrm = null;
export let riggedBones = null;
export let browOverlays = [];
export let avatarHeight = 1.56;
export let defaultAvatarParts = null;

let loader = null;
function sync() {
  currentAvatarRoot = loader.root;
  currentVrm = loader.vrm;
  riggedBones = loader.bones;
  browOverlays = loader.browOverlays;
  avatarHeight = loader.height;
  defaultAvatarParts = loader.defaultParts;
}

const avatarNameLabel = document.getElementById('avatar-name-label');
const btnResetAvatar = document.getElementById('btn-reset-avatar');
const btnCycleClothTex = document.getElementById('btn-cycle-cloth-tex');

// アバターの読み込みは createPlayer（rooms/common/player.js）が作る。読み込むたびに onAvatarChange を呼ぶ
export function initAvatarLoader(avatarLoader) {
  loader = avatarLoader;
  sync();
}
export function onAvatarChange({ name, isDefault, hasClothVariants }) {
  sync();
  avatarNameLabel.textContent = name;
  btnResetAvatar.classList.toggle('hidden', isDefault);
  btnCycleClothTex.classList.toggle('hidden', !hasClothVariants);
}

btnResetAvatar.addEventListener('click', () => loader.reset());
btnCycleClothTex.addEventListener('click', () => loader.cycleClothTexture());
bindFileInputs(
  [document.getElementById('avatar-file-input'), document.getElementById('avatar-folder-input')],
  (files) => loader.loadFiles(files)
);
bindFileDrop({ overlay: document.getElementById('drop-overlay'), onFiles: (files) => loader.loadFiles(files) });

export const restoreAvatarSession = () => loader.restore();
export const hasAvatarSource = (root) => loader.hasSource(root);
export const avatarSourceIdentity = (root) => loader.sourceIdentity(root);
export const avatarPartTargets = () => loader.partTargets();
export const clothVariantTargets = () => loader.clothVariantTargets();
export const clothVariantIndices = () => loader.clothVariantIndices();
export const hiddenAvatarParts = () => loader.hiddenParts();
export const availableAvatarParts = () => loader.availableParts();
export const toggleAvatarPart = (index) => loader.togglePart(index);
export const annotateSharedVrm = (source, target) => loader.annotateShared(source, target);
