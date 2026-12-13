// 部室の操作の選び方。近くの操作の案内と実行・椅子・「立つ」は createPlayer（metaroom）が行い、
// ここでは家具を持っている間・ドア・廊下・伏せている間・モニター席など、部室の条件をフック action:select で加える
import { getFurnitureCarry, carryAction } from '../plugins/furniture/controls.js';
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
import { buildState, PC_ACTION } from '../plugins/pc-build/station.js';

const MONITOR_ACTION = { verb: 'モニターを見る', name: '', opensUi: true, run: openMonitor };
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
  if (getFurnitureCarry()) return carryAction();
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

// 離れたら説明カードを閉じる
hooks.on('frame', () => {
  if (inspecting && distToPlayer(inspecting) > 1.6) hideInspect();
});
