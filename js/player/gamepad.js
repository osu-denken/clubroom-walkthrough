// ゲームコントローラー（metaroom の createGamepadInput）。左スティックで移動、右スティックで視点
import { createGamepadInput } from 'metaroom';
import { camPitch, camYaw, setCamPitch, setCamYaw } from './camera.js';
import { setSprintHeld } from './input.js';
import { startJump, toggleDeepCrouch } from './movement.js';
import { runAction, uiModal } from '../room/interact.js';
import { radial, toggleRadialMenu } from './radial-menu.js';
import { closeDialog, isDialogOpen } from './dialog.js';
import { showToast } from '../core/util.js';

const LOOK_SPEED = 2.6; // ラジアン／秒
const PRESS = {
  jump: () => startJump(),
  action: () => runAction(),
  menu: () => toggleRadialMenu(),
  crouch: () => toggleDeepCrouch(),
  back: () => (isDialogOpen() ? closeDialog() : window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }))),
  settings: () => import('./settings.js').then((m) => m.openSettings())
};
const gamepad = createGamepadInput({
  onPress: (action) => {
    if ((uiModal || isDialogOpen()) && action !== 'back' && action !== 'settings') return;
    PRESS[action]?.();
  },
  onConnect: (connected) => showToast(connected ? 'コントローラーを接続しました' : 'コントローラーを切断しました')
});
export const padVec = gamepad.state.move;
export function updateGamepad(dt) {
  const { move, look, connected } = gamepad.poll();
  Object.assign(padVec, move);
  if (!connected) return;
  if (gamepad.held('sprint')) setSprintHeld(true);
  if (radial.open || uiModal) return;
  if (look.x || look.y) {
    setCamYaw(camYaw - look.x * LOOK_SPEED * dt);
    setCamPitch(camPitch - look.y * LOOK_SPEED * dt);
  }
}
