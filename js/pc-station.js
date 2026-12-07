import { createPcBuild } from '../pc-build.js';
import COLLECTIBLES from '../data/collectibles.json' with { type: 'json' };
import * as THREE from 'three';
import { defaultAvatarParts, riggedBones } from '../avatar-loader.js';
import { VIEW, colliders, createElement, showToast, toWorldZ, wrapAngle } from './util.js';
import { showAchievement } from './achievement.js';
import { playerGroup, roomArea } from './scene.js';
import { viewMode } from './camera.js';
import { WALK_SPEED } from './movement.js';
import { advanceGait, playEmote } from './pose.js';
import { playSfx } from './audio.js';
import { sitState } from './sitting.js';
import { hasCollected, setActionShown, setUiModal, uiModal } from './interact.js';
import { clock } from '../script.js';

// ==========================================
// 11. PC の組み立て（部屋の中央、3連モニターの席の横の床。[E] でパーツを1つずつ取り付け、最後に電源を入れる）
// ==========================================
const partItems = new Map(COLLECTIBLES.filter((item) => item.pcPart).map((item) => [item.pcPart, item.id]));
export const pcBuild = createPcBuild({
  sfx: playSfx,
  hasPart: (id) => !partItems.has(id) || hasCollected(partItems.get(id))
});
// 部屋の中央の通路に、ケースを奥、マットを入口側へ向けて置く。3連モニターの席に座ったままでも手が届く
pcBuild.group.position.set(0.1, 0, toWorldZ(-0.95));
pcBuild.group.rotation.y = 0;
roomArea.add(pcBuild.group);
pcBuild.group.updateMatrixWorld(true);
{
  const { minX, maxX, minZ, maxZ } = pcBuild.footprint;
  const a = pcBuild.group.localToWorld(new THREE.Vector3(minX, 0, minZ));
  const b = pcBuild.group.localToWorld(new THREE.Vector3(maxX, 0, maxZ));
  colliders.push({
    minX: Math.min(a.x, b.x),
    maxX: Math.max(a.x, b.x),
    minZ: Math.min(a.z, b.z),
    maxZ: Math.max(a.z, b.z)
  });
}
// 作業する位置（マットの手前）と、操作できる範囲の中心
const pcWorkSpot = pcBuild.group.localToWorld(new THREE.Vector3(0, 0, 0.95));
const pcStationPos = pcBuild.group.localToWorld(new THREE.Vector3(0, 0, 0.45));
export const pcStation = { x: pcStationPos.x, wz: pcStationPos.z };
// phase: none / walk（作業位置へ歩く）/ work（取り付け中）
export const buildState = { phase: 'none', job: null };
let selectedPart;
let previousModal;
export let pcSelectionOpen = false;
const partPicker = createElement('section', 'pc-part-picker', { hidden: true });
partPicker.setAttribute('aria-labelledby', 'pc-part-picker-title');
partPicker.innerHTML = `
  <h2 id="pc-part-picker-title">マットの上のパーツを選ぶ</h2>
  <div class="pc-part-markers"></div>
  <div class="pc-part-controls">
    <p data-pc-message role="status"></p>
    <button type="button" data-pc-power hidden>電源を入れる</button>
    <button type="button" data-pc-cancel>戻る</button>
  </div>`;
document.body.appendChild(partPicker);
const markerLayer = partPicker.querySelector('.pc-part-markers');
const partMessage = partPicker.querySelector('[data-pc-message]');
const cancelButton = partPicker.querySelector('[data-pc-cancel]');
const powerButton = partPicker.querySelector('[data-pc-power]');
const workbenchCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.02, 30);
const markerPosition = new THREE.Vector3();
const partRay = new THREE.Raycaster();
const partPointer = new THREE.Vector2();
let markers = [];
let previousFocus = null;

export function closePcSelection() {
  pcSelectionOpen = false;
  document.body.classList.remove('pc-selection-open');
  partPicker.hidden = true;
  markers = [];
  markerLayer.replaceChildren();
  setUiModal(previousModal);
  previousFocus?.focus();
  previousFocus = null;
}
cancelButton.addEventListener('click', closePcSelection);
powerButton.addEventListener('click', () => {
  closePcSelection();
  moveToBuildWork();
});
partPicker.addEventListener('click', (e) => {
  if (e.target !== partPicker && e.target !== markerLayer) return;
  partPointer.set((e.clientX / window.innerWidth) * 2 - 1, 1 - (e.clientY / window.innerHeight) * 2);
  partRay.setFromCamera(partPointer, workbenchCamera);
  const [hit] = partRay.intersectObjects(markers.map(({ part }) => part.object));
  if (!hit) return;
  for (let object = hit.object; object && object !== pcBuild.group; object = object.parent) {
    const marker = markers.find(({ part }) => part.object === object);
    if (marker) {
      usePart(marker.part);
      return;
    }
  }
});
partPicker.addEventListener('keydown', (e) => {
  if (e.key !== 'Tab') return;
  const first = markers[0].button;
  if (e.shiftKey && e.target === first) {
    e.preventDefault();
    cancelButton.focus();
  } else if (!e.shiftKey && e.target === cancelButton) {
    e.preventDefault();
    first.focus();
  }
});

export function updatePcSelectionView() {
  if (!pcSelectionOpen) return null;
  const aspect = window.innerWidth / window.innerHeight;
  const halfHeight = Math.max(0.45, 0.54 / aspect);
  const halfWidth = halfHeight * aspect;
  workbenchCamera.left = -halfWidth;
  workbenchCamera.right = halfWidth;
  workbenchCamera.top = halfHeight;
  workbenchCamera.bottom = -halfHeight;
  workbenchCamera.updateProjectionMatrix();
  workbenchCamera.position.set(pcStation.x, 1.45, pcStation.wz);
  workbenchCamera.up.set(0, 0, -1);
  workbenchCamera.lookAt(pcStation.x, 0, pcStation.wz);
  workbenchCamera.updateMatrixWorld();
  for (const { part, button } of markers) {
    part.object.getWorldPosition(markerPosition).project(workbenchCamera);
    button.style.left = `${(markerPosition.x + 1) * 50}%`;
    button.style.top = `${(1 - markerPosition.y) * 50}%`;
  }
  return workbenchCamera;
}

function usePart(part) {
  if (part.needs) {
    partMessage.textContent = `${part.label}の前に${part.needs}を取り付けてください。`;
    return;
  }
  closePcSelection();
  moveToBuildWork(part.id);
}

export function handlePcSelectionKey(e) {
  if (e.repeat || e.altKey || e.ctrlKey || e.metaKey) return;
  if (e.key === 'Escape') {
    e.preventDefault();
    closePcSelection();
    return;
  }
  const number = Number(e.key);
  const marker = Number.isInteger(number) ? markers[number - 1] : undefined;
  if (!marker) return;
  e.preventDefault();
  marker.button.click();
}

export function startBuildStep() {
  if (pcBuild.busy || buildState.phase !== 'none' || pcSelectionOpen) return;
  if (!sitState.active && playerGroup.position.y > 0) return;
  const remaining = pcBuild.remainingParts;
  const ready = pcBuild.canPower();
  if (pcBuild.powered || (ready && remaining.length === 0)) {
    moveToBuildWork();
    return;
  }
  const unfound = pcBuild.unfoundParts;
  if (!remaining.some((part) => !part.needs) && unfound.length) {
    showToast(`部室で探すパーツ：${unfound.join('、')}`);
    return;
  }
  markers = remaining.map((part, index) => {
    const shortcut = String(index + 1);
    const button = createElement('button', 'pc-part-marker', {
      type: 'button',
      title: part.label,
      textContent: shortcut
    });
    button.setAttribute('aria-label', part.label);
    button.setAttribute('aria-keyshortcuts', shortcut);
    button.classList.toggle('is-blocked', Boolean(part.needs));
    button.addEventListener('click', () => usePart(part));
    markerLayer.append(button);
    return { part, button };
  });
  if (document.pointerLockElement) document.exitPointerLock();
  previousModal = uiModal;
  previousFocus = document.activeElement;
  setUiModal(true);
  pcSelectionOpen = true;
  document.body.classList.add('pc-selection-open');
  powerButton.hidden = !ready;
  partMessage.textContent = unfound.length ? `部室で探すパーツ：${unfound.join('、')}` : '';
  partPicker.hidden = false;
  markers[0].button.focus();
}

function moveToBuildWork(id) {
  selectedPart = id;
  // 1人称と座っているときは、歩いて近づく動きを省き、その場で始める
  if (viewMode === VIEW.FIRST || sitState.active) {
    beginBuildWork();
    return;
  }
  buildState.phase = 'walk';
}
// 右肩（または左肩）から、指定した位置への向き（アバター基準）
const buildTmp = { shoulder: new THREE.Vector3(), target: new THREE.Vector3(), q: new THREE.Quaternion() };
function reachDirTo(worldPos, side, sideOffset = 0) {
  const rig = riggedBones || defaultAvatarParts;
  const upper = rig && rig[`${side}UpperArm`];
  if (!upper) return [0, -0.5, 1];
  upper.bone.getWorldPosition(buildTmp.shoulder);
  playerGroup.getWorldQuaternion(buildTmp.q).invert();
  const d = buildTmp.target.copy(worldPos).sub(buildTmp.shoulder).applyQuaternion(buildTmp.q);
  d.x += sideOffset;
  return [d.x, d.y, d.z];
}
function beginBuildWork() {
  const job = pcBuild.start(selectedPart);
  selectedPart = undefined;
  buildState.phase = 'none';
  if (!job) return;
  buildState.phase = 'work';
  buildState.job = job;
  setActionShown(null);
  const targetPos = new THREE.Vector3();
  const stationPos = pcBuild.group.getWorldPosition(new THREE.Vector3());
  // 手を伸ばしてパーツを掴み、運んで差し込むまで、手はパーツを追いかける。
  // 床に近いほど深くしゃがむ。大きなパーツは両手で持つ
  playEmote('build', {
    duration: job.duration,
    face: { x: stationPos.x, z: stationPos.z },
    aim: (t) => {
      // ドライバーを使う間は、右手で柄を握ってねじの上へ運ぶ
      if (job.tool && t > job.tool.from && t < job.tool.to) {
        job.tool.object.localToWorld(targetPos.set(0, 0, 0.12));
        const dir = reachDirTo(targetPos, 'right', 0.02);
        return { rightUpper: dir, rightLower: dir, rightPalm: [0, -1, 0.3] };
      }
      job.target.getWorldPosition(targetPos);
      const hold = job.kind === 'power' ? t < job.pressAt + 0.3 : t < job.releaseAt;
      if (!hold) return {};
      const pose = {
        rightUpper: reachDirTo(targetPos, 'right', 0.04),
        rightLower: reachDirTo(targetPos, 'right', 0.04),
        rightPalm: [0, -1, 0.3]
      };
      if (job.twoHands) {
        pose.leftUpper = reachDirTo(targetPos, 'left', -0.04);
        pose.leftLower = pose.leftUpper;
        pose.leftPalm = [0, -1, 0.3];
      }
      return pose;
    },
    body: () => {
      job.target.getWorldPosition(targetPos);
      const low = THREE.MathUtils.clamp((0.75 - targetPos.y) / 0.7, 0, 1);
      return { lean: 12 + 28 * low, crouch: 0.6 * low };
    },
    grip: (t) =>
      (job.kind === 'part' && t > job.grabAt - 0.05 && t < job.releaseAt) ||
      (job.tool && t > job.tool.from && t < job.tool.to)
        ? 1
        : 0,
    hand: job.kind === 'power' ? 'point' : undefined
  });
}
export function updateBuild(dt, wantsToMove) {
  if (buildState.phase === 'walk') {
    // 移動の入力があればやめる
    if (wantsToMove) {
      buildState.phase = 'none';
      selectedPart = undefined;
      return false;
    }
    const dx = pcWorkSpot.x - playerGroup.position.x;
    const dz = pcWorkSpot.z - playerGroup.position.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.04) {
      beginBuildWork();
      return false;
    }
    const step = Math.min(dist, WALK_SPEED * 0.7 * dt);
    playerGroup.position.x += (dx / dist) * step;
    playerGroup.position.z += (dz / dist) * step;
    playerGroup.rotation.y += wrapAngle(Math.atan2(dx, dz) - playerGroup.rotation.y) * Math.min(1, dt * 12);
    advanceGait(dt, WALK_SPEED * 0.7);
    return true;
  }
  const result = pcBuild.update(dt, clock.elapsedTime);
  if (result) {
    buildState.phase = 'none';
    buildState.job = null;
    setActionShown(null);
    if (result.ready) showToast(`${result.done}を取り付けました。PCを起動できます`);
    else if (result.done) showToast(`${result.done}を取り付けました`);
    if (result.power && !buildState.celebrated) {
      buildState.celebrated = true;
      showAchievement('computer', '自作PC、無事に起動！', '組み立て完了');
    } else if (result.power !== undefined) showToast(result.power ? 'PCが起動しました' : 'PCの電源を切りました');
  }
  return false;
}
export function resetPcBuild() {
  if (pcBuild.busy) return;
  if (pcSelectionOpen) closePcSelection();
  pcBuild.reset();
  selectedPart = undefined;
  buildState.phase = 'none';
  buildState.celebrated = false;
  setActionShown(null);
  showToast('PCを分解して、パーツをマットに戻しました');
}
