// 部室の操作の選び方。近くの操作の案内と実行・椅子・「立つ」は createPlayer（metaroom）が行い、
// ここでは家具の持ち運び・ドア・廊下・伏せている間・モニター席など、部室の条件をフック action:select で加える
import { movableFurniture } from '../rooms/room8/structure.js';
import {
  editFurniture,
  beginFurnitureCarry,
  getFurnitureCarry,
  isFurnitureCarried,
  isFurnitureIdCarried,
  CARRY_REACH,
  canPlaceCarriedFurniture,
  placeCarriedFurniture,
  cancelFurnitureCarry
} from '../plugins/furniture/carry.js';
// ホワイトボード（調べる物の command whiteboard.open を登録する）
import '../plugins/whiteboard/setup.js';
import { findNearbyPickup } from '../plugins/collect/collect.js';
import { hideInspect, inspecting } from '../plugins/inspect/card.js';
import { hooks } from '../app.js';
import { distToPlayer, player } from './player.js';
import { isInEmptyRoom, isInCorridor, isProne, isUsingDoor } from './movement.js';
import { sitState } from './sitting.js';
import { openMonitor } from '../plugins/monitor/monitor.js';
import { photoMode } from './photo.js';
import { buildState, PC_ACTION, pcSelectionOpen } from '../plugins/pc-build/station.js';
export { hideInspect };

// モニター・調べる画面・パネルなどを開いている間（写真モードの間も含む）
export let uiModal = false;
export function setUiModal(v) {
  return (uiModal = v);
}

const MONITOR_ACTION = { verb: 'モニターを見る', name: '', opensUi: true, run: openMonitor };
const PLACE_FURNITURE_ACTION = { verb: '置く', name: '家具', run: placeCarriedFurniture };
const BLOCKED_FURNITURE_ACTION = { ...PLACE_FURNITURE_ACTION, verb: '配置できない位置' };
// パーツの選択画面や調べる画面を開いている間は、操作を選ばない（写真モードは除く）
hooks.guard('action:enabled', () => !pcSelectionOpen && !(uiModal && !photoMode));
// 持ち運んでいる家具の上にある椅子には座らない
hooks.guard('player:sit', (seat) => !isFurnitureCarried(seat));
hooks.filter(
  'action:select',
  (best, list) => {
    const action = selectAction(best, list);
    // 写真モードでは、画面を開く操作（モニターなど）を選ばない
    return photoMode && action?.opensUi ? null : action;
  },
  { priority: 100 }
);
function selectAction(best, list) {
  const carry = getFurnitureCarry();
  if (carry) {
    if (carry.phase !== 'hold') return null;
    return canPlaceCarriedFurniture() ? PLACE_FURNITURE_ACTION : BLOCKED_FURNITURE_ACTION;
  }
  if (isUsingDoor() || buildState.phase !== 'none') return null;
  // stage: 'first' の操作（ドアの出入口など）は、ほかより先に判定する
  const first = list.find(([entry]) => entry.stage === 'first');
  if (first) return first[1];
  if (isInCorridor() || isInEmptyRoom()) return null;
  if (isProne()) return findNearbyPickup(true);
  // 座ったままでも、手の届く範囲のアイテムを拾ったり PC を組み立てたりできる
  if (sitState.active && sitState.phase !== 'seated') return null;
  if (photoMode && distToPlayer(PC_ACTION.target) - PC_ACTION.margin < (sitState.active ? 0.9 : 1.0))
    return PC_ACTION.available() ? PC_ACTION : null;
  // モニター席でも、近くのアイテムを拾ってからモニターを開ける
  if (sitState.active && sitState.seat.hasMonitor) return findNearbyPickup(false) || MONITOR_ACTION;
  return best;
}
export const runAction = () => player.interaction.run();

// 家具を持つ・元に戻すボタンと、離れたときに説明カードを閉じる処理
hooks.on('frame', () => {
  const carrying = !!getFurnitureCarry();
  carryButton.style.display = !uiModal && nearbyEditableFurniture() ? 'block' : 'none';
  for (const b of carryControls) b.style.display = carrying && !uiModal ? 'block' : 'none';
  if (inspecting && distToPlayer(inspecting) > 1.6) hideInspect();
});

function nearestMovable() {
  return [...movableFurniture.values()]
    .filter((f) => !isFurnitureIdCarried(f.id) && distToPlayer(f.target) < CARRY_REACH)
    .sort((a, b) => distToPlayer(a.target) - distToPlayer(b.target))[0];
}
// 持ったり配置を変えたりできる近くの家具（なければ undefined）
function nearbyEditableFurniture() {
  if (getFurnitureCarry() || sitState.active || isProne() || isInCorridor() || isInEmptyRoom() || photoMode) return;
  return nearestMovable();
}
export function canEditNearbyFurniture() {
  return Boolean(nearbyEditableFurniture());
}
// アクションメニューの「ツール → 家具配置」から、近くの家具の位置と向きを数値で変える
export function editNearbyFurniture() {
  const f = nearbyEditableFurniture();
  if (f && !uiModal) editFurniture(f.id);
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
  if (uiModal || pcSelectionOpen || photoMode) return;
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
