// 拾う物（隠しアイテムと、PC の組み立てに使うパーツ）。データは rooms/room8/items.json（y は置く高さ、size は箱の幅・高さ・奥行き）。
// 集めた記録はブラウザーに保存し、集めた PC パーツは参加者と共有する
import * as THREE from 'three';
import { loadPref, savePref } from 'metaroom/prefs.js';
import COLLECTIBLE_DATA from '../../rooms/room8/items.json' with { type: 'json' };
import { host as pluginHost } from '../../app.js';
import { avatarHeight, defaultAvatarParts, riggedBones } from '../avatar/loader.js';
import { pickupEmote, playEmote } from '../avatar/pose.js';
import { showAchievement } from '../achievements/achievement.js';
import { distToPlayer, player, playerGroup, roomArea } from '../../rooms/common/player.js';
const isProne = () => player.movement.isProne();
import { showToast } from '../../app.js';
import { toWorldZ } from '../../rooms/room8/structure.js';
import { buildState, pcBuild, pcSelectionOpen } from '../pc-build/station.js';

export const SEATED_REACH = 0.9; // 座ったまま手が届く距離（m）

const COLLECTIBLES = [];
const missingPcParts = new Set();
// 通常の隠しアイテムの記録を引き継ぎ、PCパーツの回収はプレイごとに管理する。
const persistentItems = COLLECTIBLE_DATA.filter((item) => !item.pcPart);
const persistentIds = new Set(persistentItems.map((item) => item.id));
let collected = new Set(loadPref('collected', [], Array.isArray).filter((id) => persistentIds.has(id)));
export function hasPcPart(id) {
  return !missingPcParts.has(id) || collected.has('pc-' + id);
}
const itemIcons = {
  usb: 'plug',
  resistor: 'bolt',
  sticker: 'note-sticky',
  raspi: 'microchip',
  cat: 'cat',
  battery: 'battery-full',
  iron: 'screwdriver',
  cable: 'ethernet',
  board: 'microchip',
  cpu: 'microchip',
  ram1: 'memory',
  ram2: 'memory',
  ssd: 'hard-drive',
  hdd: 'hard-drive',
  cooler: 'fan',
  gpu: 'server',
  psu: 'plug'
};
export function inventoryEntries() {
  const items = COLLECTIBLES.filter((item) => collected.has(item.id)).map((item) => ({
    name: item.name,
    installed: item.pcPart && pcBuild.isInstalled(item.pcPart),
    icon: itemIcons[item.pcPart || item.id] || 'box'
  }));
  return { items, total: COLLECTIBLES.length };
}
const saveCollected = () =>
  savePref(
    'collected',
    [...collected].filter((id) => persistentIds.has(id))
  );
// アイテムは浮いて回るため、行列を固定した部屋とは別のグループに置く
const collectibleGroup = new THREE.Group();
roomArea.add(collectibleGroup);
const sparkleMat = new THREE.MeshBasicMaterial({
  color: 0xfff7cc,
  transparent: true,
  opacity: 0.55,
  depthWrite: false
});
const sparkleGeo = new THREE.OctahedronGeometry(0.03);
function addCollectible(c, model) {
  const g = new THREE.Group();
  g.position.set(c.x, c.y + 0.04, toWorldZ(c.z));
  const body =
    model ||
    new THREE.Mesh(
      new THREE.BoxGeometry(...c.size),
      new THREE.MeshLambertMaterial({ color: c.color, emissive: c.color, emissiveIntensity: 0.35 })
    );
  const sparkle = new THREE.Mesh(sparkleGeo, sparkleMat);
  const bounds = new THREE.Box3().setFromObject(body);
  body.position.y -= bounds.min.y;
  sparkle.position.y = bounds.max.y - bounds.min.y + 0.045;
  g.add(body, sparkle);
  g.visible = !collected.has(c.id);
  collectibleGroup.add(g);
  c.group = g;
  c.baseY = g.position.y;
  c.wz = g.position.z;
  COLLECTIBLES.push(c);
}
export function initCollectibles() {
  for (const item of persistentItems) addCollectible({ ...item });
  const slots = COLLECTIBLE_DATA.filter((item) => item.pcPart);
  const candidates = pcBuild.partIds;
  const randomPart = () => candidates.splice(Math.floor(Math.random() * candidates.length), 1)[0];
  const selected = slots.map(randomPart);
  const selectionKey = 'clubroom-walkthrough:previous-missing-parts';
  const signature = () => [...selected].sort().join(',');
  try {
    if (localStorage.getItem(selectionKey) === signature()) {
      selected[Math.floor(Math.random() * selected.length)] = randomPart();
    }
    localStorage.setItem(selectionKey, signature());
  } catch {}
  slots.forEach((slot, index) => {
    const pcPart = selected[index];
    const { label: name, model } = pcBuild.clonePart(pcPart);
    missingPcParts.add(pcPart);
    addCollectible({ ...slot, id: 'pc-' + pcPart, pcPart, name }, model);
  });
  collectibleActions.push(...COLLECTIBLES.map(collectibleAction));
  pluginHost.registries.register('interactable', 'collectibles', { action: () => collectibleActions });
}
export function updateCollectibles(t) {
  COLLECTIBLES.forEach((c, i) => {
    if (!c.group.visible) return;
    c.group.rotation.y = t * 1.6 + i;
    if (pickups.some((p) => p.item === c)) return;
    c.group.position.y = c.baseY + Math.sin(t * 2.4 + i) * 0.015;
  });
}

// 拾う動作: アイテムの方を向いて右手を伸ばし、低い位置なら腰を曲げてしゃがむ。
// 手が届いたころにアイテムが手元へ吸い寄せられて消える
const PICKUP_GRAB = 0.45; // 手が届く時刻（秒）
const pickups = [];
function collectItem(c) {
  if (pickups.some((p) => p.item === c)) return;
  // 高さ 0（床）で 1、腰の高さ以上で 0
  const low = THREE.MathUtils.clamp((avatarHeight * 0.55 - c.baseY) / (avatarHeight * 0.5), 0, 1);
  const pickupPosition = c.group.getWorldPosition(new THREE.Vector3());
  const params = { low, target: pickupReachDir(c, true), position: pickupPosition.toArray() };
  playEmote('pickup', pickupEmote(params), params);
  pickups.push({ item: c, t: 0, from: c.group.position.clone() });
  collected.add(c.id);
  saveCollected();
}
// 右肩からアイテムへの向き（アバター基準）
const reachTmp = { shoulder: new THREE.Vector3(), q: new THREE.Quaternion() };
function pickupReachDir(c, update) {
  if (!update && c.reachDir) return c.reachDir;
  const rig = riggedBones || defaultAvatarParts;
  if (!rig || !rig.rightUpperArm) return [0, -0.5, 1];
  rig.rightUpperArm.bone.getWorldPosition(reachTmp.shoulder);
  const d = c.group.position.clone().sub(reachTmp.shoulder);
  playerGroup.getWorldQuaternion(reachTmp.q).invert();
  d.applyQuaternion(reachTmp.q);
  c.reachDir = [d.x, d.y, d.z];
  return c.reachDir;
}
const tmpHand = new THREE.Vector3();
export function updatePickups(dt) {
  for (let i = pickups.length - 1; i >= 0; i--) {
    const p = pickups[i];
    p.t += dt;
    if (p.t < PICKUP_GRAB) continue;
    // 手元（右手のあたり）へ吸い寄せながら小さくする
    const k = THREE.MathUtils.smoothstep((p.t - PICKUP_GRAB) / 0.45, 0, 1);
    const rig = riggedBones || defaultAvatarParts;
    const hand = (rig && (rig.rightHand || (rig.rightLowerArm && rig.rightLowerArm.bone))) || playerGroup;
    hand.getWorldPosition(tmpHand);
    p.item.group.position.lerpVectors(p.from, tmpHand, k);
    p.item.group.scale.setScalar(1 - k);
    if (k < 1) continue;
    p.item.group.visible = false;
    p.item.group.scale.setScalar(1);
    p.item.group.position.copy(p.from);
    pickups.splice(i, 1);
    announceCollected(p.item);
  }
}
// 集めた記録を消し、すべてのアイテムを元の場所に戻す
export function resetCollectibles(confirmReset) {
  if (pcBuild.busy || pcSelectionOpen || buildState.phase !== 'none') {
    return showToast('PC の作業が終わってから元に戻せます');
  }
  const returnable = COLLECTIBLES.filter((c) => collected.has(c.id) && !pcBuild.isInstalled(c.pcPart));
  if (!returnable.length) {
    return showToast(
      collected.size ? '取り付け済みのパーツを戻すには、先にPCを分解してください' : 'まだアイテムを拾っていません'
    );
  }
  confirmReset(returnable.length, () => {
    pickups.length = 0;
    returnable.forEach((c) => {
      collected.delete(c.id);
      c.group.visible = true;
      c.group.scale.setScalar(1);
      c.group.position.set(c.x, c.baseY, c.wz);
    });
    saveCollected();
    showToast('アイテムを元に戻しました');
  });
}
function announceCollected(c) {
  if (collected.size >= COLLECTIBLES.length) {
    showAchievement('trophy', '隠しアイテム、全部見つけた！', `回収数 ${collected.size} / ${COLLECTIBLES.length}`);
  } else {
    showToast(`${c.name}を見つけました（${collected.size}/${COLLECTIBLES.length}）`);
  }
}

const pickupShoulder = new THREE.Vector3();
const pickupWorldPosition = new THREE.Vector3();
const collectibleActions = [];
// 手の届くアイテムを拾う操作（prone: 伏せているときは右肩からの距離で選ぶ）
// 伏せている間は、床に落ちているアイテムを拾うことだけができる
pluginHost.hooks.filter('action:select', (best) => (isProne() ? findNearbyPickup(true) : best), { priority: 20 });
export function findNearbyPickup(prone) {
  const rig = riggedBones || defaultAvatarParts;
  const shoulder = rig?.rightUpperArm?.bone;
  if (prone) {
    if (shoulder) shoulder.getWorldPosition(pickupShoulder);
    else pickupShoulder.set(playerGroup.position.x, playerGroup.position.y + 0.24, playerGroup.position.z);
  }
  let best = null;
  let bestDistance = prone ? avatarHeight * 0.47 : SEATED_REACH;
  for (const action of collectibleActions) {
    if (!action.available()) continue;
    const distance = prone
      ? pickupShoulder.distanceTo(action.target.group.getWorldPosition(pickupWorldPosition))
      : distToPlayer(action.target) - action.margin;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = action;
    }
  }
  return best;
}

function collectibleAction(c) {
  return {
    target: c,
    margin: 0.3,
    verb: '拾う',
    name: c.name,
    seatedOk: true,
    run: () => collectItem(c),
    available: () => c.group.visible && !collected.has(c.id)
  };
}

// Share session PC parts only; personal achievements remain local.
export function readSharedItems() {
  return JSON.stringify(
    COLLECTIBLES.filter((c) => c.pcPart && collected.has(c.id))
      .map((c) => c.id)
      .sort()
  );
}
export function validateSharedItems(value) {
  try {
    if (typeof value !== 'string' || value.length > 4096) return false;
    const ids = JSON.parse(value);
    return (
      Array.isArray(ids) &&
      new Set(ids).size === ids.length &&
      ids.every((id) => COLLECTIBLES.some((c) => c.pcPart && c.id === id))
    );
  } catch {
    return false;
  }
}
// 集めた PC パーツを参加者と共有する
pluginHost.shared.define('room.8.items', {
  read: readSharedItems,
  apply: applySharedItems,
  validate: validateSharedItems
});
export function applySharedItems(value) {
  const ids = new Set(JSON.parse(value));
  for (const c of COLLECTIBLES) {
    if (!c.pcPart) continue;
    if (ids.has(c.id)) collected.add(c.id);
    else collected.delete(c.id);
    c.group.visible = !collected.has(c.id);
  }
}
