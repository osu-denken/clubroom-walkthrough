import { movableFurniture } from '../../structure/room.js';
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
  rotateCarriedFurniture
} from './furniture.js';
import { adjacentRooms } from '../../structure/corridor.js';
import { openWhiteboard } from '../player/input.js';
import INSPECTABLES from '../../data/inspectables.json' with { type: 'json' };
import COLLECTIBLE_DATA from '../../data/collectibles.json' with { type: 'json' };
import * as THREE from 'three';
import { defaultAvatarParts, riggedBones, avatarHeight } from '../avatar/avatar-loader.js';
import {
  rackDoor,
  seats,
  roomLightSwitch,
  fanOn,
  toggleFan,
  fridgeTarget,
  readFridgeOpen,
  setFridgeOpen
} from '../../structure/room.js';
import { createElement, showToast, toWorldZ } from '../core/util.js';
import { playSfx } from '../core/audio.js';
import { showAchievement } from '../core/achievement.js';
import {
  distToPlayer,
  playerGroup,
  roomArea,
  roomLightsOn,
  toggleRoomLights,
  emptyLightsOn,
  toggleEmptyLights
} from '../core/scene.js';
import {
  crouchBlend,
  jump,
  canUseEntrance,
  canUseEmptyDoor,
  useEmptyDoor,
  isInEmptyRoom,
  getAdjacentRoomNumber,
  canUseRack,
  isInCorridor,
  isProne,
  isUsingDoor,
  rackHandleDistance,
  setRackOpen,
  useEntrance
} from '../player/movement.js';
import { playEmote, pickupEmote, resolveSharedEmote } from '../avatar/pose.js';
import { sitDown, sitState, standUp } from '../player/sitting.js';
import { openMonitor } from './monitor.js';
import { photoMode } from '../player/photo.js';
import { buildState, pcBuild, pcSelectionOpen, pcStation, startBuildStep } from './pc-station.js';

// ==========================================
// 7. インタラクト（右クリックで調べる・拾う・座る・モニターを開く）
// ==========================================
export let uiModal = false;
export function setUiModal(v) {
  return (uiModal = v);
} // モニター・写真モード表示中
const btnSit = document.getElementById('btn-sit');
const btnSitSub = document.getElementById('btn-sit-sub');

// 調べられる物（座標は部屋のローカル座標で、家具と同じだけ奥へずらす）
const inspectables = INSPECTABLES.map((it) => ({ ...it, wz: toWorldZ(it.z) }));

// 隠しアイテム。データは data/collectibles.json（y は置く高さ、size は箱の幅・高さ・奥行き）
const COLLECTIBLES = [];
const missingPcParts = new Set();
// 通常の隠しアイテムの記録を引き継ぎ、PCパーツの回収はプレイごとに管理する。
const persistentItems = COLLECTIBLE_DATA.filter((item) => !item.pcPart);
const persistentIds = new Set(persistentItems.map((item) => item.id));
const COLLECT_KEY = 'clubroom-walkthrough:collected';
let collected = new Set();
try {
  collected = new Set(JSON.parse(localStorage.getItem(COLLECT_KEY) || '[]').filter((id) => persistentIds.has(id)));
} catch {}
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
const saveCollected = () => {
  try {
    localStorage.setItem(COLLECT_KEY, JSON.stringify([...collected].filter((id) => persistentIds.has(id))));
  } catch {}
};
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
  actionTargets.splice(1, 0, ...collectibleActions);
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

// 調べたときの説明カード
const inspectCard = createElement('div', 'inspect-card center-x');
document.body.appendChild(inspectCard);
export let inspecting = null;
// 調べる動作: 物の方を向き、少しのぞき込むように前かがみになる（顔は物を見続ける）
function showInspect(it) {
  inspecting = it;
  playEmote('inspect', { ...resolveSharedEmote('inspect'), face: { x: it.x, z: it.wz } });
  inspectCard.innerHTML = '';
  const h = createElement('div', 'inspect-card-title', { textContent: it.title });
  const b = document.createElement('div');
  b.textContent = it.text;
  inspectCard.append(h, b);
  inspectCard.style.display = 'block';
}
export function hideInspect() {
  inspecting = null;
  inspectCard.style.display = 'none';
}

// 近くで実行できる操作を1つ選ぶ（近いものを優先し、アイテムは少し優先する）
const ACTION_RANGE = 1.0;
const SEATED_REACH = 0.9; // 座ったまま手が届く距離（m）
const pickupShoulder = new THREE.Vector3();
const pickupWorldPosition = new THREE.Vector3();
const collectibleActions = [];
function findNearbyPickup(prone) {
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
const LIGHT_OFF_ACTION = { verb: '電気を消す', name: '照明スイッチ', run: toggleRoomLights };
const LIGHT_ON_ACTION = { verb: '電気をつける', name: '照明スイッチ', run: toggleRoomLights };
const EMPTY_LIGHT_OFF_ACTION = { ...LIGHT_OFF_ACTION, run: () => toggleEmptyLights(getAdjacentRoomNumber()) };
const EMPTY_LIGHT_ON_ACTION = { ...LIGHT_ON_ACTION, run: () => toggleEmptyLights(getAdjacentRoomNumber()) };
const EMPTY_DOOR_ACTION = { verb: '開けて移動', name: '空き部屋の扉', run: useEmptyDoor };
const ENTRANCE_ACTION = { verb: '開けて移動', name: '部室の扉', run: useEntrance };
const OPEN_RACK_ACTION = { verb: '開ける', name: 'サーバーラック', run: () => setRackOpen(true) };
const CLOSE_RACK_ACTION = { ...OPEN_RACK_ACTION, verb: '閉める', run: () => setRackOpen(false) };
const fridgeActions = Object.fromEntries(
  ['upper', 'lower'].map((part) => {
    const name = part === 'upper' ? '冷蔵庫（上段）' : '冷蔵庫（下段）';
    return [
      part,
      [false, true].map((open) => ({
        verb: open ? '閉める' : '開ける',
        name,
        run: () => {
          setFridgeOpen(part, !open);
          playSfx(open ? 'rack-close' : 'rack-open');
        }
      }))
    ];
  })
);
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
const fanTarget = movableFurniture.get('fan').target;
const FAN_ON_ACTION = {
  target: fanTarget,
  margin: 0.15,
  verb: '電源を入れる',
  name: '扇風機',
  run: toggleFan,
  available: () => !isFurnitureIdCarried('fan')
};
const FAN_OFF_ACTION = { ...FAN_ON_ACTION, verb: '電源を切る' };
const actionTargets = [
  PC_ACTION,
  ...seats.map((seat) => ({
    target: seat,
    margin: 0.1,
    verb: '座る',
    name: seat.label,
    available: () => playerGroup.position.y <= 0 && !isFurnitureCarried(seat),
    run: () => sitDown(seat)
  })),
  ...inspectables
    .filter((it) => it.title !== '扇風機')
    .map((it) => ({
      target: it,
      margin: 0.15,
      verb: it.title === 'ホワイトボード' ? '編集する' : '調べる',
      opensUi: true,
      name: it.title,
      run: () =>
        it.title === 'ホワイトボード' ? openWhiteboard() : inspecting === it ? hideInspect() : showInspect(it)
    }))
];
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
  if (
    !sitState.active &&
    !isInCorridor() &&
    !isInEmptyRoom() &&
    !isProne() &&
    playerGroup.position.y <= 0 &&
    distToPlayer(roomLightSwitch) < 0.65
  ) {
    return roomLightsOn ? LIGHT_OFF_ACTION : LIGHT_ON_ACTION;
  }
  if (!sitState.active && !photoMode && buildState.phase === 'none' && canUseEntrance()) return ENTRANCE_ACTION;
  if (!sitState.active && !photoMode && canUseEmptyDoor()) return EMPTY_DOOR_ACTION;
  if (
    isInEmptyRoom() &&
    !sitState.active &&
    !isProne() &&
    playerGroup.position.y <= 0 &&
    distToPlayer(adjacentRooms[getAdjacentRoomNumber()].lightSwitch) < 0.65
  ) {
    return emptyLightsOn(getAdjacentRoomNumber()) ? EMPTY_LIGHT_OFF_ACTION : EMPTY_LIGHT_ON_ACTION;
  }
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
  let best = null;
  let bestD = reach;
  for (const action of [...actionTargets, fanOn ? FAN_OFF_ACTION : FAN_ON_ACTION]) {
    if (sitState.active && !action.seatedOk) continue;
    if (action.available && !action.available()) continue;
    const d = distToPlayer(action.target) - action.margin;
    if (d < bestD) {
      bestD = d;
      best = action;
    }
  }
  if (!sitState.active && !jump.active && playerGroup.position.y <= 0 && distToPlayer(fridgeTarget) <= 0.72) {
    const part = crouchBlend > 0.45 ? 'lower' : 'upper';
    return fridgeActions[part][Number(readFridgeOpen(part))];
  }
  if (!photoMode && canUseRack() && rackHandleDistance() + 0.3 < bestD) {
    return rackDoor.userData.open ? CLOSE_RACK_ACTION : OPEN_RACK_ACTION;
  }
  return best;
}
let currentAction = null;
export let actionShown = null;
export function setActionShown(v) {
  return (actionShown = v);
}
// 操作の案内を「キーのアイコン・動作・対象」の形で表示する（ゲームでよく使われる形式）
function renderActionPrompt(el, icon, verb, name = '') {
  el.replaceChildren(
    icon,
    createElement('span', 'action-verb', { textContent: verb }),
    ...(name ? [createElement('span', 'action-target', { textContent: name })] : [])
  );
  // 表示し直すたびに出現のアニメーションをやり直す
  el.classList.remove('prompt-enter');
  void el.offsetWidth;
  el.classList.add('prompt-enter');
}
export function updateInteraction() {
  const carrying = !!getFurnitureCarry();
  const nearbyFurniture =
    !carrying &&
    !uiModal &&
    !sitState.active &&
    !isProne() &&
    !isInCorridor() &&
    !isInEmptyRoom() &&
    !photoMode &&
    nearestMovable();
  furnitureButton.style.display = nearbyFurniture ? 'block' : 'none';
  carryButton.style.display = nearbyFurniture ? 'block' : 'none';
  for (const b of carryControls) b.style.display = carrying && !uiModal ? 'block' : 'none';
  // 写真モードでも、画面を出さない操作（拾う・組み立てる・座る）は案内を出さずに使える
  currentAction = pcSelectionOpen || (uiModal && !photoMode) ? null : findAction();
  if (photoMode && currentAction && currentAction.opensUi) currentAction = null;
  if (currentAction !== actionShown) {
    actionShown = currentAction;
    if (currentAction) {
      const mouse = createElement('span', 'mouse-right-icon', { title: '右クリック' });
      mouse.setAttribute('role', 'img');
      mouse.setAttribute('aria-label', '右クリック');
      renderActionPrompt(btnSit, mouse, currentAction.verb, currentAction.name);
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
  renderActionPrompt(btnSitSub, createElement('kbd', 'key-cap', { textContent: key }), '立つ');
}
btnSit.addEventListener('click', runAction);
btnSitSub.addEventListener('click', () => {
  if (sitState.active) standUp();
});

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
export function applySharedItems(value) {
  const ids = new Set(JSON.parse(value));
  for (const c of COLLECTIBLES) {
    if (!c.pcPart) continue;
    if (ids.has(c.id)) collected.add(c.id);
    else collected.delete(c.id);
    c.group.visible = !collected.has(c.id);
  }
}

const furnitureButton = document.createElement('button');
furnitureButton.textContent = '家具配置';
furnitureButton.className = 'btn';
furnitureButton.style.display = 'none';
document.querySelector('.toolbar').append(furnitureButton);
function nearestMovable() {
  return [...movableFurniture.values()]
    .filter((f) => !isFurnitureIdCarried(f.id) && distToPlayer(f.target) < CARRY_REACH)
    .sort((a, b) => distToPlayer(a.target) - distToPlayer(b.target))[0];
}
furnitureButton.onclick = () => {
  const f = nearestMovable();
  if (f && !sitState.active) editFurniture(f.id);
};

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
const carryControls = [
  furnitureToolbarButton('左回転', () => rotateCarriedFurniture(-Math.PI / 12)),
  furnitureToolbarButton('右回転', () => rotateCarriedFurniture(Math.PI / 12)),
  furnitureToolbarButton('元に戻す', cancelFurnitureCarry)
];
