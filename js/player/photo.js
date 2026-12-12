// 写真モード（[P]: UI を隠して撮影し、PNG で保存）。処理は metaroom の createPhotoMode が行い、
// ここでは部室の描画（モニターの画面を含む）と、カメラを動かせる範囲（部室か廊下か）を渡す
import { PHOTO_LIFT_SPEED } from 'metaroom/player/photo.js';
import { corrNorthZ, corrSouthZ, halfCorrL } from '../../rooms/common/layout.js';
import { halfW, worldMinZ, worldMaxZ } from '../../rooms/room8/structure.js';
import { camera, player, playerRules, scene } from '../core/scene.js';
import { renderRoom, } from './camera.js';
import { hideInspect, setUiModal } from '../room/interact.js';
import { updateKeyHints } from './key-bindings.js';
import { isInCorridor } from './movement.js';
import { monitorOpen, renderWithMonitorTexture } from '../../plugins/monitor/monitor.js';

export { PHOTO_LIFT_SPEED };
export let photoMode = false;
export let photoMovesAvatar = false;
export let frameDt = 1 / 60; // 直前のフレームの経過時間（秒）
export function setFrameDt(v) {
  return (frameDt = v);
}

const photo = player.photo;
playerRules.photo = {
  render: () => renderWithMonitorTexture(() => renderRoom(scene, camera)),
  // 撮影位置の基準点を、アバターがいる区画の内側にとどめる
  bounds: () =>
    isInCorridor()
      ? { minX: -halfCorrL, maxX: halfCorrL, minZ: corrNorthZ, maxZ: corrSouthZ }
      : { minX: -halfW, maxX: halfW, minZ: worldMinZ, maxZ: worldMaxZ },
  canStart: () => !monitorOpen,
  onChange(state) {
    const started = state.active && !photoMode;
    photoMode = state.active;
    photoMovesAvatar = state.movesAvatar;
    setUiModal(photoMode);
    updateKeyHints();
    if (started) hideInspect();
  }
};
// 写真モードでカメラを上下・水平に動かした量（m）
export const photoState = photo.state;
export const photoShift = photo.state.shift;
export const togglePhotoMode = photo.toggle;
export const movePhotoCamera = (forward, right) => photo.move(forward, right, frameDt);
export const liftPhotoCamera = photo.lift;
document.getElementById('btn-photo').addEventListener('click', togglePhotoMode);
