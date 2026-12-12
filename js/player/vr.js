// VR（metaroom の createVr）。カメラを足もとの rig に付け、左スティックで移動、右スティックで向きを変える
import * as THREE from 'three';
import { createVr, createVrButton } from 'metaroom';
import { camera, playerGroup, renderer, scene } from '../core/scene.js';
import { camYaw, setCamYaw } from './camera.js';
import { padVec } from './gamepad.js';
import { runAction } from '../room/interact.js';

const rig = new THREE.Group();
scene.add(rig);
const vr = createVr({ renderer, camera, rig });
export const isVrPresenting = vr.isPresenting;
const SNAP = Math.PI / 6;
let snapped = false;
let triggerHeld = false;
export function updateVr() {
  if (!vr.isPresenting()) return;
  const { move, look, buttons } = vr.controllers();
  // 移動は既存のスティック入力として渡す（向きは頭ではなく rig の向き基準）
  Object.assign(padVec, { x: padVec.x + move.x, y: padVec.y + move.y });
  // 右スティックは30°ずつ回す（酔いにくい）
  if (Math.abs(look.x) > 0.6 && !snapped) setCamYaw(camYaw - Math.sign(look.x) * SNAP);
  snapped = Math.abs(look.x) > 0.6;
  if (buttons.rightTrigger && !triggerHeld) runAction();
  triggerHeld = Boolean(buttons.rightTrigger);
  rig.position.copy(playerGroup.position);
  rig.rotation.y = camYaw;
}
void createVrButton(vr, { container: document.getElementById('top-bar') ?? document.body });
