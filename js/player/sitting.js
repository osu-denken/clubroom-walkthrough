// 部室の椅子と床に座る動作。処理は metaroom の createSitting が行い、ここでは部室の椅子・扉・PCの作業などの条件を渡す
import { createSitState, createSitting } from 'metaroom/player/sitting.js';
import { hooks } from '../core/plugin-host.js';
import { seats } from '../../rooms/room8/structure.js';
import { defaultAvatarParts, riggedBones, avatarHeight } from '../avatar/avatar-loader.js';
import { t } from '../core/i18n.js';
import { showToast } from '../core/util.js';
import { playerGroup } from '../core/scene.js';
import { WALK_SPEED, isInCorridor, isProne, isUsingDoor, jump, leaveProne, resolveCollisions } from './movement.js';
import { advanceGait } from '../avatar/pose.js';
import { uiModal, updateInteraction } from '../room/interact.js';
import { photoMode } from './photo.js';
import { buildState } from '../room/pc-station.js';

export const sitState = createSitState();
export function currentHipY() {
  const rig = riggedBones || defaultAvatarParts;
  return rig?.hipY ? rig.hipY : avatarHeight * 0.5;
}
// ほかの参加者が座っている椅子かどうか。マルチプレイの接続中に multiplayer.js が設定する
let isSeatOccupied = () => false;
export function setSeatOccupiedCheck(check) {
  isSeatOccupied = check;
}

const sitting = createSitting({
  state: sitState,
  actor: playerGroup,
  seats: () => seats,
  hipY: currentHipY,
  walkSpeed: () => WALK_SPEED * 0.7,
  movement: {
    jumping: () => jump.active,
    isProne: () => isProne(),
    leaveProne: () => leaveProne(),
    resolveCollisions: (pos) => resolveCollisions(pos),
    advanceGait: (dt, speed) => advanceGait(dt, speed)
  },
  // 扉の通過中と廊下では椅子に座らない。プラグインはフック player:sit で着席を取りやめられる
  canSit: (seat) => !isUsingDoor() && (!seat || (!isInCorridor() && hooks.check('player:sit', seat))),
  canStand: () => buildState.phase !== 'work',
  isSeatOccupied: (seat) => isSeatOccupied(seat),
  showToast,
  t
});

export const sitOnFloor = sitting.sitOnFloor;
export const sitDown = sitting.sitDown;
export const standUp = sitting.standUp;
export function toggleSitKey() {
  if (uiModal && !photoMode) return;
  sitting.toggle({ allowSeats: !isInCorridor() });
}
// 座るキーでは、その場の床に座る（座っていれば立つ）
export function toggleFloorSit() {
  if (uiModal && !photoMode) return;
  if (sitState.active) standUp();
  else sitOnFloor();
}
// 座る・立つ動作を進める。歩いて椅子へ向かっている間は true を返す（歩行ポーズに使う）
export function updateSitting(dt, wantsToMove) {
  const walking = sitting.update(dt, wantsToMove);
  updateInteraction();
  return walking;
}
