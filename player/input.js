// 部室の入力の条件。キー・Esc・右クリック・タッチのボタン・ピンチ・照準・全画面は createPlayer（metaroom）が扱い、
// ここでは部室の操作（command）と、選択画面・モニター・調べる画面を開いている間の扱いを渡す
import { host, hooks } from '../app.js';
import { cancelFurnitureCarry } from '../plugins/furniture/carry.js';
import { VIEW } from '../util.js';
import { debugPickAvatar } from '../ui/debug.js';
import { player, playerRules } from './player.js';
import { isProne, isUsingDoor, startJump, toggleDeepCrouch, toggleProne } from './movement.js';
import { toggleFloorSit, toggleSitKey } from './sitting.js';
import { hideInspect, runAction, uiModal, toggleFurnitureCarry } from './interact.js';
import {
  closeMonitor,
  fullscreenByPage,
  monitorFullscreen,
  monitorOpen,
  setMonitorFullscreen
} from '../plugins/monitor/monitor.js';
import { photoMode, togglePhotoMode } from './photo.js';
import { buildState, handlePcSelectionKey, pcSelectionOpen } from '../plugins/pc-build/station.js';
import { radial } from '../ui/radial-menu.js';
import { openChat } from '../plugins/chat/chat.js';
import { closeDialog, isDialogOpen } from '../ui/dialog.js';
import { toggleInventory } from '../plugins/collect/inventory.js';
import { bindings, matchesBinding } from './key-bindings.js';

// 押下中のキーと二度押しの走行は createPlayer の keyboard が扱う。
// 1人称は前（W・↑）だけ、2人称・3人称は体が進む向きへ回るため、どの方向のキーでも走れる
const keyboard = player.keyboard;
Object.assign(playerRules, {
  canPress: () => !pcSelectionOpen && !(uiModal && !photoMode),
  sprintTapActions: () => (player.view.state.mode === VIEW.FIRST ? ['forward'] : ['forward', 'backward', 'left', 'right']),
  preventDefault: (e) => !photoMode && matchesBinding(e.code, bindings.sprint),
  lookBlocked: () => monitorOpen || pcSelectionOpen || radial.open,
  onAltClick: debugPickAvatar
});
export function setSprintHeld(v) {
  return (keyboard.state.sprintHeld = v);
}
// ダイアログを開くと keyup が届かず、押したままの扱いになるため、すべて離した扱いにする
export const releaseKeys = () => keyboard.releaseKeys();
export const bindingHeld = (action) => keyboard.bindingHeld(action);
export const movementKeyHeld = (action) => keyboard.movementKeyHeld(action);
export const joyVec = player.joystick.vector;

// 写真モードで Alt を押している間は、移動キーで本人を動かす。
// Alt を離したときにブラウザーのメニューへ移らないよう、既定の動作を止める
for (const type of ['keydown', 'keyup'])
  window.addEventListener(type, (e) => {
    if (e.key === 'Alt' && photoMode) e.preventDefault();
  });

// インベントリを開いている間は、同じキーで閉じる。パーツの選択画面を開いている間は、選択画面がキーを受け取る
hooks.guard('input:keydown', (e) => {
  if (isDialogOpen()) {
    if (!e.repeat && isDialogOpen('inventory') && matchesBinding(e.code, bindings.inventory)) {
      e.preventDefault();
      closeDialog();
      return false;
    }
    return true;
  }
  if (!pcSelectionOpen) return true;
  handlePcSelectionKey(e);
  return false;
});
// 調べる画面を開いている間は、写真モードを除いて部屋の操作をしない
hooks.filter('input:command', (ok) => ok && !(uiModal && !photoMode));
// Esc は、いちばん手前に開いているものを1つだけ閉じる（メニュー・写真モードは createPlayer が閉じる）
hooks.filter('escape', (done) => done || cancelFurnitureCarry(), { priority: 10 });
hooks.filter(
  'escape',
  (done) => {
    if (done || !monitorOpen) return done;
    if (monitorFullscreen && !fullscreenByPage) setMonitorFullscreen(false);
    else closeMonitor();
    return true;
  },
  { priority: 30 }
);
hooks.filter('escape', (done) => done || (hideInspect(), true), { priority: 60 });
// 右クリックで近くの物を操作する（モニターと選択画面を開いている間は除く）
hooks.guard('input:interact-click', () => !monitorOpen && !pcSelectionOpen);
// クリックで腕を振る（調べている間・伏せている間・ドアや組み立ての動作中は振らない）
hooks.guard('player:swing', () => !uiModal && !isProne() && !isUsingDoor() && buildState.phase === 'none');

// タッチの「座る」ボタンは、近くに椅子があればそこに座る
document.getElementById('btn-touch-sit').addEventListener('click', toggleSitKey);

// キーやゲームコントローラーから ID で呼ぶ操作（metaroom の command レジストリ）
const COMMANDS = {
  firstView: () => player.view.setMode(VIEW.FIRST),
  secondView: () => player.view.setMode(VIEW.SECOND),
  thirdView: () => player.view.setMode(VIEW.THIRD),
  cycleView: () => player.view.cycle(),
  prone: toggleProne,
  jump: startJump,
  photo: togglePhotoMode,
  brow: () => player.toggleBrowOverlay(),
  inventory: toggleInventory,
  carry: toggleFurnitureCarry,
  // チャットの入力欄を開く（chat-overlay.js）
  chat: openChat,
  sit: toggleFloorSit,
  crouch: toggleDeepCrouch,
  interact: runAction
};
for (const [id, run] of Object.entries(COMMANDS)) host.registries.register('command', id, run);
