// ゲームコントローラーと VR（metaroom の gamepad・vr プラグイン）。ボタンで呼ぶ操作を command に登録する
import gamepad from 'metaroom/plugins/gamepad';
import { lang as gamepadLang } from 'metaroom/plugins/gamepad/lang/index.js';
import vr, { lang as vrLang } from 'metaroom/plugins/vr';
import { camera, playerGroup, renderer, scene } from '../core/scene.js';
import { showToast } from '../core/util.js';
import { addLang } from '../core/i18n.js';
import { hooks, host } from '../core/plugin-host.js';
import { camPitch, camYaw, setCamPitch, setCamYaw } from './camera.js';
import { setSprintHeld } from './input.js';
import { runAction, uiModal } from '../room/interact.js';
import { radial } from './radial-menu.js';
import { closeDialog, isDialogOpen } from './dialog.js';

// jump・menu・crouch などキーと同じ操作は input.js が登録する
const COMMANDS = {
  action: () => runAction(),
  back: () => (isDialogOpen() ? closeDialog() : window.dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape' }))),
  settings: () => import('./settings.js').then((m) => m.openSettings())
};
for (const [id, run] of Object.entries(COMMANDS)) host.registries.register('command', id, run);

const blocked = () => uiModal || isDialogOpen();
addLang(vrLang);
addLang(gamepadLang);
host.use(
  gamepad({
    canPress: (id) => !blocked() || id === 'back' || id === 'settings',
    canMove: () => !blocked() && !radial.open
  })
);
host.use(
  vr({
    renderer,
    camera,
    scene,
    follow: () => ({ position: playerGroup.position, yaw: camYaw }),
    button: document.getElementById('top-bar') ?? document.body
  })
);
// host.use は host を返すため、API は host.plugins から得る
const pad = host.plugins.get('gamepad');
export const isVrPresenting = host.plugins.get('vr').isPresenting;

hooks.on('gamepad:connect', ({ connected }) =>
  showToast(connected ? 'コントローラーを接続しました' : 'コントローラーを切断しました')
);
hooks.on('look:rotate', ({ dx, dy }) => {
  setCamYaw(camYaw - dx);
  setCamPitch(camPitch - dy);
});
// 左スティックの押し込みで走る
let sprinting = false;
hooks.on('frame', () => {
  const held = pad.held('sprint');
  if (held !== sprinting) setSprintHeld(held);
  sprinting = held;
});
