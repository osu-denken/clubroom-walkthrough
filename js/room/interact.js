import { movableFurniture } from '../../rooms/room8/structure.js';
import { createActionFinder, keyCapIcon, mouseRightIcon, renderActionPrompt } from 'metaroom';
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
} from './furniture.js';
// ホワイトボード（調べる物の command whiteboard.open を登録する）
import '../player/whiteboard.js';
import { findNearbyPickup, SEATED_REACH } from '../../plugins/collect/collect.js';
import { hideInspect, inspecting } from '../../plugins/inspect/card.js';
import { seats } from '../../rooms/room8/structure.js';
import { host as pluginHost } from '../../app.js';
import { distToPlayer, playerGroup } from '../core/scene.js';
import { isInEmptyRoom, isInCorridor, isProne, isUsingDoor } from '../player/movement.js';
import { sitDown, sitState, standUp } from '../player/sitting.js';
import { openMonitor } from '../../plugins/monitor/monitor.js';
import { photoMode } from '../player/photo.js';
import { buildState, pcBuild, pcSelectionOpen, pcStation, startBuildStep } from '../../plugins/pc-build/station.js';
export { hideInspect };

// ==========================================
// 7. インタラクト（右クリックの操作を選んで実行する。座る・モニターを開く・PC の組み立て・家具の持ち運び）
// ==========================================
export let uiModal = false;
export function setUiModal(v) {
  return (uiModal = v);
} // モニター・写真モード表示中
const btnSit = document.getElementById('btn-sit');
const btnSitSub = document.getElementById('btn-sit-sub');

// 近くで実行できる操作を1つ選ぶ（近いものを優先し、アイテムは少し優先する）
const ACTION_RANGE = 1.0;
// 右クリックで実行できる操作の候補。毎フレーム探すため、候補は先に作っておく。
// margin は物の大きさの分だけ距離を縮める値で、同じ距離なら先に並んだ候補を優先する
// PC の組み立て（案内の文言は進み具合で変わる）
const PC_ACTION = {
  target: {
    get x() {
      return pcStation.x;
    },
    get wz() {
      return pcStation.wz;
    }
  },
  margin: 0.35,
  seatedOk: true,
  get verb() {
    return pcBuild.nextVerb();
  },
  name: '',
  run: () => startBuildStep(),
  available: () => !pcBuild.busy && buildState.phase === 'none' && (sitState.active || playerGroup.position.y <= 0)
};
// 部室の操作（PC・座席）を、metaroom の登録先 interactable に登録する。調べる物は plugins/inspect、拾う物は plugins/collect が登録する
pluginHost.registries.register('interactable', 'pc', { action: () => PC_ACTION });
const seatActions = [
  ...seats.map((seat) => ({
    target: seat,
    margin: 0.1,
    verb: '座る',
    name: seat.label,
    available: () => playerGroup.position.y <= 0 && !isFurnitureCarried(seat),
    run: () => sitDown(seat)
  }))
];
pluginHost.registries.register('interactable', 'seats', { action: () => seatActions });
// 近くの操作を選ぶ。座っている間は、座ったまま使える操作（seatedOk）だけを候補にする
const actionFinder = createActionFinder({
  registries: pluginHost.registries,
  distanceTo: distToPlayer,
  reach: () => (sitState.active ? SEATED_REACH : ACTION_RANGE),
  accept: (action) => !sitState.active || action.seatedOk
});
const MONITOR_ACTION = { verb: 'モニターを見る', name: '', opensUi: true, run: openMonitor };
const PLACE_FURNITURE_ACTION = { verb: '置く', name: '家具', run: placeCarriedFurniture };
const BLOCKED_FURNITURE_ACTION = { ...PLACE_FURNITURE_ACTION, verb: '配置できない位置' };
function findAction() {
  const carry = getFurnitureCarry();
  if (carry) {
    if (carry.phase !== 'hold') return null;
    return canPlaceCarriedFurniture() ? PLACE_FURNITURE_ACTION : BLOCKED_FURNITURE_ACTION;
  }
  if (isUsingDoor() || buildState.phase !== 'none') return null;
  // stage: 'first' の操作（ドアの出入口など）は、ほかより先に判定する
  const first = actionFinder.candidates().find(([entry]) => entry.stage === 'first');
  if (first) return first[1];
  if (isInCorridor() || isInEmptyRoom()) return null;
  if (isProne()) return findNearbyPickup(true);
  // 座ったままでも、手の届く範囲のアイテムを拾ったり PC を組み立てたりできる
  if (sitState.active && sitState.phase !== 'seated') return null;
  const reach = sitState.active ? SEATED_REACH : ACTION_RANGE;
  if (photoMode && distToPlayer(PC_ACTION.target) - PC_ACTION.margin < reach) {
    return PC_ACTION.available() ? PC_ACTION : null;
  }
  // モニター席でも、近くのアイテムを拾ってからモニターを開ける。
  if (sitState.active && sitState.seat.hasMonitor) return findNearbyPickup(false) || MONITOR_ACTION;
  return actionFinder.find();
}
let currentAction = null;
export let actionShown = null;
export function setActionShown(v) {
  return (actionShown = v);
}
export function updateInteraction() {
  const carrying = !!getFurnitureCarry();
  const nearbyFurniture = !uiModal && nearbyEditableFurniture();
  carryButton.style.display = nearbyFurniture ? 'block' : 'none';
  for (const b of carryControls) b.style.display = carrying && !uiModal ? 'block' : 'none';
  // 写真モードでも、画面を出さない操作（拾う・組み立てる・座る）は案内を出さずに使える
  currentAction = pcSelectionOpen || (uiModal && !photoMode) ? null : findAction();
  if (photoMode && currentAction && currentAction.opensUi) currentAction = null;
  if (currentAction !== actionShown) {
    actionShown = currentAction;
    if (currentAction) {
      renderActionPrompt(btnSit, mouseRightIcon('右クリック'), currentAction.verb, currentAction.name);
    }
    btnSit.classList.toggle('hidden', !currentAction);
  }
  // 座っている間は「立つ」も出す
  const showStand = sitState.phase === 'seated' && !uiModal;
  if (btnSitSub.classList.contains('hidden') === showStand) btnSitSub.classList.toggle('hidden', !showStand);
  // 離れたら説明カードを閉じる
  if (inspecting && distToPlayer(inspecting) > 1.6) hideInspect();
}
export function runAction() {
  if (pcSelectionOpen || (uiModal && !photoMode)) return;
  const action = findAction();
  if (action && (!photoMode || !action.opensUi)) action.run();
}
export function setStandKeyHint(key) {
  renderActionPrompt(btnSitSub, keyCapIcon(key), '立つ');
}
btnSit.addEventListener('click', runAction);
btnSitSub.addEventListener('click', () => {
  if (sitState.active) standUp();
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
