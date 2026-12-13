// 部室の椅子と床に座る動作。処理は metaroom の createSitting が行い、ここでは部室の椅子・扉・PCの作業などの条件を渡す
import { hooks, modal } from '../app.js';
import { defaultAvatarParts, riggedBones, avatarHeight } from '../avatar/avatar-loader.js';
import { player } from './player.js';
import { isInCorridor, isUsingDoor } from './movement.js';
import { buildState } from '../plugins/pc-build/station.js';

export const sitState = player.sitState;
export function currentHipY() {
  const rig = riggedBones || defaultAvatarParts;
  return rig?.hipY ? rig.hipY : avatarHeight * 0.5;
}
const sitting = player.sitting;
// 扉の通過中は座らず、廊下では椅子に座らない。PC を組み立てている間は立たない
hooks.guard('player:sit', (seat) => !isUsingDoor() && (!seat || !isInCorridor()));
hooks.guard('player:stand', () => buildState.phase !== 'work');

export const sitOnFloor = sitting.sitOnFloor;
export const sitDown = sitting.sitDown;
export const standUp = sitting.standUp;
export function toggleSitKey() {
  if (modal.isOpen()) return;
  sitting.toggle({ allowSeats: !isInCorridor() });
}
// 座る・立つ動作を進める。歩いて椅子へ向かっている間は true を返す（歩行ポーズに使う）
export function updateSitting(dt, wantsToMove) {
  return sitting.update(dt, wantsToMove);
}
