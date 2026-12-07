import INSPECTABLES from '../data/inspectables.json' with { type: 'json' };
import COLLECTIBLE_DATA from '../data/collectibles.json' with { type: 'json' };
import * as THREE from 'three';
import { defaultAvatarParts, riggedBones, avatarHeight } from '../avatar-loader.js';
import { rackDoor, seats } from '../structure/room.js';
import { createElement, showToast, toWorldZ } from './util.js';
import { showAchievement } from './achievement.js';
import { distToPlayer, playerGroup, roomArea } from './scene.js';
import { canUseEntrance, canUseRack, isInCorridor, isProne, isUsingDoor, rackHandleDistance, setRackOpen, useEntrance } from './movement.js';
import { playEmote } from './pose.js';
import { sitDown, sitState, standUp } from './sitting.js';
import { openMonitor } from './monitor.js';
import { photoMode } from './photo.js';
import { buildState, pcBuild, pcSelectionOpen, pcStation, startBuildStep } from './pc-station.js';

// ==========================================
// 7. インタラクト（[E]: 調べる・拾う・座る・モニター、[C]: 座る/立つ）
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
const COLLECTIBLES = COLLECTIBLE_DATA.map((c) => ({ ...c }));
const COLLECT_KEY = 'clubroom-walkthrough:collected';
let collected = new Set();
try {
  collected = new Set(JSON.parse(localStorage.getItem(COLLECT_KEY) || '[]'));
} catch (e) {}
export const hasCollected = (id) => collected.has(id);
const saveCollected = () => {
  try {
    localStorage.setItem(COLLECT_KEY, JSON.stringify([...collected]));
  } catch (e) {}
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
COLLECTIBLES.forEach((c) => {
  const g = new THREE.Group();
  g.position.set(c.x, c.y + 0.04, toWorldZ(c.z));
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(...c.size),
    new THREE.MeshLambertMaterial({ color: c.color, emissive: c.color, emissiveIntensity: 0.35 })
  );
  const sparkle = new THREE.Mesh(sparkleGeo, sparkleMat);
  sparkle.position.y = 0.1;
  g.add(body, sparkle);
  g.visible = !collected.has(c.id);
  collectibleGroup.add(g);
  c.group = g;
  c.baseY = g.position.y;
  c.wz = g.position.z;
});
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
const PICKUP_DURATION = 1.5;
const PICKUP_GRAB = 0.45; // 手が届く時刻（秒）
const pickups = [];
function collectItem(c) {
  if (pickups.some((p) => p.item === c)) return;
  // 高さ 0（床）で 1、腰の高さ以上で 0
  const low = THREE.MathUtils.clamp((avatarHeight * 0.55 - c.baseY) / (avatarHeight * 0.5), 0, 1);
  playEmote('pickup', {
    duration: PICKUP_DURATION,
    // 腕をアイテムへまっすぐ伸ばし、掴んだら肘を曲げて胸の前へ引き寄せる
    aim: (t) => {
      // 掴むまでは元の位置へ向ける（掴んだ後はアイテムが手元へ動くため）
      const reach = pickupReachDir(c, t < PICKUP_GRAB);
      const pull = THREE.MathUtils.smoothstep(t, PICKUP_GRAB + 0.1, PICKUP_GRAB + 0.5);
      return {
        rightUpper: lerpDir(reach, [-0.25, -0.75, 0.35], pull),
        rightLower: lerpDir(reach, [0.45, 0.55, 0.7], pull),
        // 掴むときは手のひらを下（アイテム側）へ向ける
        rightPalm: lerpDir([0, -1, 0.2], [0.6, 0, -0.4], pull)
      };
    },
    face: { x: c.group.position.x, z: c.group.position.z },
    body: () => ({ lean: THREE.MathUtils.lerp(10, 40, low), crouch: 0.55 * low }),
    // 手が届くまでは開いておき、届いたら握る
    grip: (t) => THREE.MathUtils.smoothstep(t, PICKUP_GRAB - 0.05, PICKUP_GRAB + 0.12)
  });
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
const lerpDir = (a, b, k) => a.map((v, i) => THREE.MathUtils.lerp(v, b[i], k));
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
export function resetCollectibles() {
  if (pcBuild.busy || pcSelectionOpen || buildState.phase !== 'none') {
    return showToast('PC の作業が終わってから元に戻せます');
  }
  const returnable = COLLECTIBLES.filter((c) => collected.has(c.id) && !pcBuild.isInstalled(c.pcPart));
  if (!returnable.length) {
    return showToast(collected.size ? '取り付け済みのパーツを戻すには、先にPCを分解してください' : 'まだアイテムを拾っていません');
  }
  if (!window.confirm(`取り付け済みのパーツを除く ${returnable.length} 個のアイテムを元に戻しますか？`)) return;
  pickups.length = 0;
  returnable.forEach((c) => {
    collected.delete(c.id);
    c.group.visible = true;
    c.group.scale.setScalar(1);
    c.group.position.set(c.x, c.baseY, c.wz);
  });
  saveCollected();
  showToast('アイテムを元に戻しました');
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
  playEmote('inspect', {
    duration: 1.6,
    face: { x: it.x, z: it.wz },
    aim: () => ({}),
    body: (t) => ({ lean: 10 * Math.sin(Math.min(1, t / 1.6) * Math.PI) })
  });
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
// [E] で実行できる操作の候補。毎フレーム探すため、候補は先に作っておく。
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
const ENTRANCE_ACTION = { verb: '開けて移動', name: '部室の扉', run: useEntrance };
const OPEN_RACK_ACTION = { verb: '開ける', name: 'サーバーラック', run: () => setRackOpen(true) };
const CLOSE_RACK_ACTION = { ...OPEN_RACK_ACTION, verb: '閉める', run: () => setRackOpen(false) };
const actionTargets = [
  PC_ACTION,
  ...COLLECTIBLES.map((c) => ({
    target: c,
    margin: 0.3,
    verb: '拾う',
    name: c.name,
    seatedOk: true,
    run: () => collectItem(c),
    available: () => c.group.visible && !collected.has(c.id)
  })),
  ...seats.map((seat) => ({
    target: seat,
    margin: 0.1,
    verb: '座る',
    name: seat.label,
    available: () => playerGroup.position.y <= 0,
    run: () => sitDown(seat)
  })),
  ...inspectables.map((it) => ({
    target: it,
    margin: 0.15,
    verb: '調べる',
    opensUi: true,
    name: it.title,
    run: () => (inspecting === it ? hideInspect() : showInspect(it))
  }))
];
const MONITOR_ACTION = { verb: 'モニターを見る', name: '', opensUi: true, run: openMonitor };
function findAction() {
  if (isProne() || isUsingDoor() || buildState.phase !== 'none') return null;
  if (!sitState.active && !photoMode && buildState.phase === 'none' && canUseEntrance()) return ENTRANCE_ACTION;
  if (isInCorridor()) return null;
  // 座ったままでも、手の届く範囲のアイテムを拾ったり PC を組み立てたりできる
  if (sitState.active && sitState.phase !== 'seated') return null;
  const reach = sitState.active ? SEATED_REACH : ACTION_RANGE;
  if (photoMode && distToPlayer(PC_ACTION.target) - PC_ACTION.margin < reach) {
    return PC_ACTION.available() ? PC_ACTION : null;
  }
  // モニターのある席では、モニターを優先する
  if (sitState.active && sitState.seat.hasMonitor) return MONITOR_ACTION;
  let best = null;
  let bestD = reach;
  for (const action of actionTargets) {
    if (sitState.active && !action.seatedOk) continue;
    if (action.available && !action.available()) continue;
    const d = distToPlayer(action.target) - action.margin;
    if (d < bestD) {
      bestD = d;
      best = action;
    }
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
function renderActionPrompt(el, key, verb, name = '') {
  el.replaceChildren(
    createElement('kbd', 'key-cap', { textContent: key }),
    createElement('span', 'action-verb', { textContent: verb }),
    ...(name ? [createElement('span', 'action-target', { textContent: name })] : [])
  );
  // 表示し直すたびに出現のアニメーションをやり直す
  el.classList.remove('prompt-enter');
  void el.offsetWidth;
  el.classList.add('prompt-enter');
}
export function updateInteraction() {
  // 写真モードでも、画面を出さない操作（拾う・組み立てる・座る）は案内を出さずに使える
  currentAction = pcSelectionOpen || (uiModal && !photoMode) ? null : findAction();
  if (photoMode && currentAction && currentAction.opensUi) currentAction = null;
  if (currentAction !== actionShown) {
    actionShown = currentAction;
    if (currentAction) renderActionPrompt(btnSit, 'E', currentAction.verb, currentAction.name);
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
renderActionPrompt(btnSitSub, 'C', '立つ');
btnSit.addEventListener('click', runAction);
btnSitSub.addEventListener('click', () => {
  if (sitState.active) standUp();
});
