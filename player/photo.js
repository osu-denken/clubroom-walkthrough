// 写真モード（[P]: UI を隠して撮影し、PNG で保存）。処理は metaroom の createPhotoMode が行い、
// ここでは部室の描画（モニターの画面を含む）と、カメラを動かせる範囲（部室か廊下か）を渡す
import { PHOTO_LIFT_SPEED } from 'metaroom/player/photo.js';
import { camera, player, playerRules } from './player.js';
import { hooks } from '../app.js';
import { hideInspect } from '../plugins/inspect/card.js';
import { updateKeyHints } from './key-bindings.js';
import { renderWithMonitorTexture } from '../plugins/monitor/monitor.js';

export { PHOTO_LIFT_SPEED };
export let photoMode = false;
export let photoMovesAvatar = false;

const photo = player.photo;
playerRules.photo = {
  render: () => renderWithMonitorTexture(() => player.render(camera))
};
hooks.on('photo:change', (state) => {
  const started = state.active && !photoMode;
  photoMode = state.active;
  photoMovesAvatar = state.movesAvatar;
  updateKeyHints();
  if (started) hideInspect();
});
// 写真モードでカメラを上下・水平に動かした量（m）
export const photoState = photo.state;
export const photoShift = photo.state.shift;
export const togglePhotoMode = photo.toggle;
export const liftPhotoCamera = photo.lift;
document.getElementById('btn-photo').addEventListener('click', togglePhotoMode);
