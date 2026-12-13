// 部室の家具を持ち運ぶ操作：近くの家具を持つ・置く・元に戻すボタン、「置く」の操作、ラジアルメニューの家具配置
import { movableFurniture } from '../../rooms/room8/structure.js';
import {
  editFurniture,
  beginFurnitureCarry,
  getFurnitureCarry,
  isFurnitureCarried,
  isFurnitureIdCarried,
  CARRY_REACH,
  canPlaceCarriedFurniture,
  placeCarriedFurniture,
  cancelFurnitureCarry,
  furnitureCarryBusy,
  portableFurnitureColliders
} from './carry.js';
import { hooks, host, modal } from '../../app.js';
import { distToPlayer, player } from '../../rooms/common/player.js';
import { isInEmptyRoom, isInCorridor } from '../../rooms/common/doors.js';
export { getFurnitureCarry };

const PLACE_ACTION = { verb: '置く', name: '家具', run: placeCarriedFurniture };
const BLOCKED_ACTION = { ...PLACE_ACTION, verb: '配置できない位置' };
// 家具を持っている間の操作（持ち上げている途中は null）
export function carryAction() {
  if (getFurnitureCarry()?.phase !== 'hold') return null;
  return canPlaceCarriedFurniture() ? PLACE_ACTION : BLOCKED_ACTION;
}
// 家具を持っている間は、操作は「置く」だけにする（ほかの部屋の条件より後に決める）
hooks.filter('action:select', (best) => (getFurnitureCarry() ? carryAction() : best), { priority: 40 });
// 家具を持ち上げる・置く間は移動せず、持っている間は速さを 1.6 m/s までにする
host.registries.register('movement', 'furniture-carry', { active: furnitureCarryBusy, update: () => false });
hooks.filter('player:speed', (speed) => (getFurnitureCarry() ? Math.min(speed, 1.6) : speed), { priority: 100 });
// アクションメニューの「ツール → 家具配置」から、近くの家具の位置と向きを数値で変える
host.menu.add('tools', () => ({
  label: '家具配置',
  icon: 'couch',
  order: 20,
  disabled: !canEditNearbyFurniture(),
  run: editNearbyFurniture,
  dialog: true
}));
// Esc で、持っている家具を元の位置に戻す（いちばん先に判定する）
hooks.filter('escape', (done) => done || cancelFurnitureCarry(), { priority: 10 });
// キー G で、近くの家具を持つ・持っている家具を置く
host.registries.register('command', 'carry', () => toggleFurnitureCarry());
host.registries.register('keybind', 'carry', { key: 'KeyG', label: '家具を持つ・置く', group: '操作' });
// 持ち運んでいる家具の上にある椅子には座らない
hooks.guard('player:sit', (seat) => !seat || !isFurnitureCarried(seat));
// 部室にいる間は、置いた家具（持ち運べる物）にも当たる
hooks.filter('player:colliders', (list) =>
  player.areas.currentId() === 'room8' ? [...list, ...portableFurnitureColliders()] : list
);
hooks.on('frame', () => {
  const open = modal.isOpen();
  carryButton.style.display = !open && nearbyEditableFurniture() ? 'block' : 'none';
  for (const b of carryControls) b.style.display = getFurnitureCarry() && !open ? 'block' : 'none';
});

function nearestMovable() {
  return [...movableFurniture.values()]
    .filter((f) => !isFurnitureIdCarried(f.id) && distToPlayer(f.target) < CARRY_REACH)
    .sort((a, b) => distToPlayer(a.target) - distToPlayer(b.target))[0];
}
// 持ったり配置を変えたりできる近くの家具（なければ undefined）
function nearbyEditableFurniture() {
  if (getFurnitureCarry() || player.sitState.active || player.movement.isProne() || isInCorridor() || isInEmptyRoom())
    return;
  return nearestMovable();
}
export function canEditNearbyFurniture() {
  return Boolean(nearbyEditableFurniture());
}
// アクションメニューの「ツール → 家具配置」から、近くの家具の位置と向きを数値で変える
export function editNearbyFurniture() {
  const f = nearbyEditableFurniture();
  if (f && !modal.isOpen()) editFurniture(f.id);
}
function furnitureToolbarButton(label, run) {
  const button = document.createElement('button');
  button.textContent = label;
  button.className = 'btn';
  button.style.display = 'none';
  button.onclick = run;
  document.querySelector('.toolbar').append(button);
  return button;
}
export function toggleFurnitureCarry() {
  if (modal.isOpen()) return;
  if (getFurnitureCarry()) {
    void placeCarriedFurniture();
    return;
  }
  const f = nearestMovable();
  if (f) void beginFurnitureCarry(f.id);
}
const carryButton = furnitureToolbarButton('家具を持つ', toggleFurnitureCarry);
carryButton.dataset.shortcut = 'carry';
carryButton.dataset.shortcutLabel = '家具を持つ・置く';
const carryControls = [furnitureToolbarButton('元に戻す', cancelFurnitureCarry)];
