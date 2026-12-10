import { movableFurniture, seats, halfW, halfD, ROOM_Z_OFFSET, fanRotor } from '../../structure/room.js';
import { colliders, showToast, wrapAngle } from '../core/util.js';
export function readFurniture(id) {
  const f = movableFurniture.get(id);
  return f ? [f.group.position.x, f.group.position.z, f.group.rotation.y] : null;
}
export function validateFurniture(id, v) {
  const f = movableFurniture.get(id);
  if (!f || !Array.isArray(v) || v.length !== 3 || !v.every(Number.isFinite) || Math.abs(v[2]) > Math.PI * 2)
    return false;
  if (v.every((n, i) => n === f.initial[i])) return true;
  const [x, z] = v,
    r = f.radius || 0.34;
  if (Math.abs(x) + r > halfW || Math.abs(z) + r > halfD || z > halfD - 0.85) return false;
  if (colliders.some((c) => x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ)) return false;
  return (
    !seats.some((seat) => seat !== f.seat && Math.hypot(x - seat.x, z - seat.z) < r + 0.28) &&
    ![...movableFurniture.values()].some(
      (other) => other !== f && !other.seat && Math.hypot(x - other.target.x, z - other.target.z) < r + other.radius
    )
  );
}
export function applyFurniture(id, v) {
  if (!validateFurniture(id, v)) return false;
  const f = movableFurniture.get(id),
    [x, z, yaw] = v,
    delta = yaw - f.group.rotation.y;
  f.group.position.set(x, 0, z);
  f.group.rotation.y = yaw;
  f.group.updateMatrix();
  f.group.updateMatrixWorld(true);
  f.target.x = x;
  f.target.z = z;
  f.target.wz = z + ROOM_Z_OFFSET;
  if (f.seat) {
    f.seat.faceYaw += delta;
    if (Number.isFinite(f.seat.approachYaw)) f.seat.approachYaw += delta;
  }
  return true;
}

export async function editFurniture(id) {
  const f = movableFurniture.get(id);
  if (!f || carryingFurniture || carryPending || carriedVisuals.has(id)) return;
  const [{ sharedLocks, flushSharedState }, { sitState }, { playerGroup }, { showToast }] = await Promise.all([
    import('../multiplayer/multiplayer.js'),
    import('../player/sitting.js'),
    import('../core/scene.js'),
    import('../core/util.js')
  ]);
  const { uiModal, setUiModal, hideInspect } = await import('./interact.js');
  if (sitState.active || uiModal) return;
  const key = 'furniture.' + id;
  if (!(await sharedLocks.acquire(key))) {
    showToast('他の参加者が操作中です');
    return;
  }
  const dialog = document.createElement('dialog');
  if (uiModal || sitState.active) {
    sharedLocks.release(key);
    return;
  }
  dialog.className = 'game-dialog';
  dialog.dataset.kind = 'furniture';
  dialog.setAttribute('aria-label', f.label);
  const title = document.createElement('h3');
  title.textContent = f.label;
  dialog.append(title);
  const draft = readFurniture(id);
  const inputs = ['X (m)', 'Z (m)', '回転 (度)'].map((label, i) => {
    const row = document.createElement('label');
    row.className = 'furniture-field';
    row.textContent = label;
    const input = document.createElement('input');
    input.type = 'number';
    input.step = i === 2 ? '15' : '0.1';
    input.value = String(i === 2 ? Math.round((draft[i] * 180) / Math.PI) : Math.round(draft[i] * 100) / 100);
    row.append(input);
    dialog.append(row);
    return input;
  });
  const preview = f.group.clone(true);
  const previewMaterials = new Set();
  preview.traverse((o) => {
    if (o.isMesh) {
      const make = (m) => {
        const c = m.clone();
        c.transparent = true;
        c.opacity = 0.38;
        c.depthWrite = false;
        previewMaterials.add(c);
        return c;
      };
      o.material = Array.isArray(o.material) ? o.material.map(make) : make(o.material);
    }
  });
  f.group.parent.add(preview);
  const status = document.createElement('p');
  dialog.append(status);
  function values() {
    return inputs.map((input, i) => (i === 2 ? (input.valueAsNumber * Math.PI) / 180 : input.valueAsNumber));
  }
  function refresh() {
    const v = values();
    preview.visible = v.every(Number.isFinite);
    if (!preview.visible) return;
    preview.position.set(v[0], 0, v[1]);
    preview.rotation.y = v[2];
    preview.updateMatrix();
    preview.updateMatrixWorld(true);
    const ok =
      validateFurniture(id, v) &&
      Math.hypot(v[0] - playerGroup.position.x, v[1] + ROOM_Z_OFFSET - playerGroup.position.z) >= 0.5;
    for (const m of previewMaterials) if (m.color) m.color.set(ok ? 0x66ddaa : 0xff5555);
    status.textContent = ok ? '配置可能' : '配置できない位置';
  }
  inputs.forEach((input) => input.addEventListener('input', refresh));
  const controls = document.createElement('div');
  controls.className = 'furniture-controls';
  dialog.append(controls);
  for (const [label, i, delta] of [
    ['奥', 1, -0.1],
    ['手前', 1, 0.1],
    ['左', 0, -0.1],
    ['右', 0, 0.1],
    ['左回転', 2, -15],
    ['右回転', 2, 15]
  ]) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = label;
    b.onclick = () => {
      if (finishing) return;
      inputs[i].value = String(Math.round(((inputs[i].valueAsNumber || 0) + delta) * 100) / 100);
      refresh();
    };
    controls.append(b);
  }
  refresh();
  const actions = document.createElement('div');
  actions.className = 'game-dialog-actions';
  dialog.append(actions);
  function button(label, fn, className = 'btn') {
    const b = document.createElement('button');
    b.className = className;
    b.textContent = label;
    b.onclick = fn;
    actions.append(b);
    return b;
  }
  let finishing = false;
  const timer = setInterval(() => sharedLocks.renew(key), 1000);
  dialog.addEventListener(
    'close',
    () => {
      setUiModal(false);
      clearInterval(timer);
      preview.removeFromParent();
      for (const m of previewMaterials) m.dispose();
      sharedLocks.release(key);
      dialog.remove();
    },
    { once: true }
  );
  dialog.addEventListener('cancel', (e) => {
    if (finishing) e.preventDefault();
  });
  button('初期位置', () => {
    f.initial.forEach((v, i) => (inputs[i].value = String(i === 2 ? (v * 180) / Math.PI : v)));
    refresh();
  });
  const cancel = button('キャンセル', () => dialog.close());
  const save = button(
    '配置確定',
    async () => {
      if (finishing) return;
      const v = values();
      if (
        sitState.active ||
        Math.hypot(v[0] - playerGroup.position.x, v[1] + ROOM_Z_OFFSET - playerGroup.position.z) < 0.5 ||
        !validateFurniture(id, v)
      ) {
        status.textContent = 'この位置には配置できません';
        return;
      }
      finishing = true;
      save.disabled = cancel.disabled = true;
      if (!applyFurniture(id, v) || !(await flushSharedState(key))) showToast('家具の同期に失敗しました');
      dialog.close();
    },
    'btn btn-blue'
  );
  if (document.pointerLockElement) document.exitPointerLock();
  hideInspect();
  setUiModal(true);
  document.body.append(dialog);
  dialog.showModal();
}

// The committed chair stays at its last valid position until the carrier places it.
// Only a transient visual is moved, so the shared furniture state is never invalid.
export const CARRY_DISTANCE = 0.72;
export const CARRY_REACH = 0.95;
const LIFT_SECONDS = 0.9,
  LOWER_SECONDS = 0.8;
export const CARRY_LIFT = 0.32;
let carryingFurniture = null;
let carryPending = false;
const carriedVisuals = new Map();
export const getFurnitureCarry = () =>
  carryingFurniture && !carryingFurniture.finishing
    ? { id: carryingFurniture.id, yaw: carryingFurniture.yaw, phase: carryingFurniture.phase, t: carryingFurniture.t }
    : null;
export function validateFurnitureCarry(value) {
  return value &&
    typeof value === 'object' &&
    movableFurniture.has(value.id) &&
    Number.isFinite(value.yaw) &&
    Math.abs(value.yaw) <= Math.PI
    ? {
        id: value.id,
        yaw: value.yaw,
        phase: ['lift', 'hold', 'lower'].includes(value.phase) ? value.phase : 'hold',
        t: Number.isFinite(value.t) ? Math.max(0, Math.min(1, value.t)) : 1
      }
    : null;
}
export function advanceRemoteCarry(carry, age) {
  if (!carry || carry.phase === 'hold') return carry;
  const duration = carry.phase === 'lift' ? LIFT_SECONDS : LOWER_SECONDS;
  return { ...carry, t: Math.min(1, carry.t + Math.max(0, Math.min(0.15, age)) / duration) };
}
export function carryPlacement(position, heading, offset) {
  return [
    position.x + Math.sin(heading) * CARRY_DISTANCE,
    position.z - ROOM_Z_OFFSET + Math.cos(heading) * CARRY_DISTANCE,
    wrapAngle(heading + offset)
  ];
}
export function isFurnitureIdCarried(id) {
  return carriedVisuals.has(id) || carryingFurniture?.id === id;
}
export function isFurnitureCarried(seat) {
  if (!seat) return false;
  for (const [id, f] of movableFurniture) if (f.seat === seat) return isFurnitureIdCarried(id);
  return false;
}
export function portableFurnitureColliders() {
  return [...movableFurniture.values()]
    .filter((f) => !f.seat && !isFurnitureIdCarried(f.id))
    .map((f) => ({
      minX: f.target.x - f.radius,
      maxX: f.target.x + f.radius,
      minZ: f.target.wz - f.radius,
      maxZ: f.target.wz + f.radius
    }));
}
export const furnitureCarryBusy = () =>
  !!carryingFurniture && (carryingFurniture.phase !== 'hold' || carryingFurniture.finishing);
const smooth = (t) => {
  t = Math.max(0, Math.min(1, t));
  return t * t * (3 - 2 * t);
};
const lerp = (a, b, t) => a + (b - a) * t;
// Shared by both the object animation and the avatar's hand IK.
export function sampleFurnitureCarry(carry, position, heading) {
  const f = movableFurniture.get(carry?.id);
  if (!f) return null;
  const phase = carry.phase || 'hold',
    t = carry.t ?? 1;
  let [x, z, yaw] = carryPlacement(position, heading, carry.yaw);
  let y = position.y + f.lift,
    bend = 0,
    weight = 1;
  if (phase === 'lift') {
    const u = smooth((t - 0.28) / 0.72);
    const from = readFurniture(f.id);
    x = lerp(from[0], x, u);
    z = lerp(from[1], z, u);
    yaw = from[2] + wrapAngle(yaw - from[2]) * u;
    y *= u;
    bend = Math.sin(Math.PI * smooth(t)) * (f.gripHeight < 0.3 ? 0.75 : 0.48);
    weight = smooth(t / 0.24);
  } else if (phase === 'lower') {
    const u = smooth(t / 0.78);
    y *= 1 - u;
    bend = Math.sin(Math.PI * smooth(t)) * (f.gripHeight < 0.3 ? 0.75 : 0.48);
    weight = 1 - smooth((t - 0.78) / 0.22);
  }
  return { x, y, z, yaw, bend, weight, gripHeight: f.gripHeight, gripWidth: f.gripWidth, radius: f.radius };
}
function carryVisual(id, position, heading, carry) {
  const f = movableFurniture.get(id);
  if (!f) return;
  let entry = carriedVisuals.get(id);
  if (!entry) {
    const model = f.group.clone(true);
    model.visible = true;
    f.group.parent.add(model);
    entry = {
      model,
      original: f.group,
      wasVisible: f.group.visible,
      rotor: id === 'fan' ? model.getObjectByName('portable-fan-rotor') : null
    };
    carriedVisuals.set(id, entry);
    f.group.visible = false;
  }
  const sample = sampleFurnitureCarry(carry, position, heading);
  entry.model.position.set(sample.x, sample.y, sample.z);
  entry.model.rotation.y = sample.yaw;
  if (entry.rotor) {
    entry.rotor.rotation.z = fanRotor.rotation.z;
    entry.rotor.updateMatrix();
  }
  entry.model.updateMatrix();
  entry.model.updateMatrixWorld(true);
}
function removeCarryVisual(id) {
  const entry = carriedVisuals.get(id);
  if (!entry) return;
  entry.model.removeFromParent();
  entry.original.visible = entry.wasVisible;
  carriedVisuals.delete(id);
}
export function updateCarriedFurniture(remote = [], dt = 0) {
  const active = new Set();
  const c = carryingFurniture;
  if (c && !c.finishing) {
    if (c.invalid() || (c.self && c.locks.owner(c.key) !== c.self)) {
      cancelFurnitureCarry();
    } else {
      c.locks.renew(c.key);
      if (c.phase === 'lift') {
        c.t = Math.min(1, c.t + dt / LIFT_SECONDS);
        c.player.rotation.y += wrapAngle(c.heading - c.player.rotation.y) * Math.min(1, dt * 12);
        if (c.t === 1) {
          c.player.rotation.y = c.heading;
          c.phase = 'hold';
        }
      } else if (c.phase === 'lower') {
        c.t = Math.min(1, c.t + dt / LOWER_SECONDS);
        if (c.t === 1) {
          void commitFurniturePlacement(c);
        }
      }
      if (!c.finishing) {
        active.add(c.id);
        carryVisual(c.id, c.player.position, c.player.rotation.y, c);
      }
    }
  }
  for (const item of remote) {
    if (active.has(item.id)) continue;
    active.add(item.id);
    carryVisual(item.id, item.position, item.heading, item);
  }
  for (const id of carriedVisuals.keys()) if (!active.has(id)) removeCarryVisual(id);
}
export async function beginFurnitureCarry(id) {
  const f = movableFurniture.get(id);
  if (!f || carryingFurniture || carryPending || carriedVisuals.has(id)) return;
  carryPending = true;
  let locked = false;
  let locks;
  const key = 'furniture.' + id;
  try {
    const [{ sharedLocks, flushSharedState }, { sitState }, { playerGroup }, movement, interaction, photo] =
      await Promise.all([
        import('../multiplayer/multiplayer.js'),
        import('../player/sitting.js'),
        import('../core/scene.js'),
        import('../player/movement.js'),
        import('./interact.js'),
        import('../player/photo.js')
      ]);
    locks = sharedLocks;
    const self = locks.self();
    const invalid = () =>
      locks.self() !== self ||
      sitState.active ||
      movement.isProne() ||
      movement.jump.active ||
      movement.isUsingDoor() ||
      movement.isInCorridor() ||
      movement.isInEmptyRoom() ||
      photo.photoMode ||
      interaction.uiModal;
    const nearby = () =>
      Math.hypot(f.target.x - playerGroup.position.x, f.target.wz - playerGroup.position.z) < CARRY_REACH;
    if (invalid() || !nearby()) return;
    locked = await locks.acquire(key);
    if (!locked) {
      showToast('他の参加者が操作中です');
      return;
    }
    if (invalid() || !nearby() || (self && locks.owner(key) !== self) || carriedVisuals.has(id)) return;
    interaction.hideInspect();
    const heading = Math.atan2(f.target.x - playerGroup.position.x, f.target.wz - playerGroup.position.z);
    carryingFurniture = {
      id,
      key,
      locks,
      self,
      player: playerGroup,
      invalid,
      flush: flushSharedState,
      yaw: wrapAngle(f.group.rotation.y - heading),
      heading,
      phase: 'lift',
      t: 0,
      finishing: false
    };
    locked = false;
    carryVisual(id, playerGroup.position, playerGroup.rotation.y, carryingFurniture);
    showToast('家具を持ちました。右クリックで置く・Escで戻す');
  } finally {
    carryPending = false;
    if (locked) locks.release(key);
  }
}
export function rotateCarriedFurniture(angle) {
  if (carryingFurniture?.phase === 'hold' && !carryingFurniture.finishing)
    carryingFurniture.yaw = wrapAngle(carryingFurniture.yaw + angle);
}
export function canPlaceCarriedFurniture() {
  const c = carryingFurniture;
  if (!c || c.finishing || c.phase !== 'hold' || c.invalid()) return false;
  return validateFurniture(c.id, carryPlacement(c.player.position, c.player.rotation.y, c.yaw));
}
export async function placeCarriedFurniture() {
  const c = carryingFurniture;
  if (!c || c.finishing || c.phase !== 'hold') return;
  if ((c.self && c.locks.owner(c.key) !== c.self) || c.invalid()) {
    cancelFurnitureCarry();
    return;
  }
  const v = carryPlacement(c.player.position, c.player.rotation.y, c.yaw);
  if (!validateFurniture(c.id, v)) {
    showToast('この位置には置けません');
    return;
  }
  c.phase = 'lower';
  c.t = 0;
  c.placement = v;
}
async function commitFurniturePlacement(c) {
  if (carryingFurniture !== c || c.finishing) return;
  const v = c.placement;
  if (!validateFurniture(c.id, v)) {
    c.phase = 'hold';
    c.t = 1;
    showToast('この位置には置けません');
    return;
  }
  c.finishing = true;
  const previous = readFurniture(c.id);
  removeCarryVisual(c.id);
  try {
    if (!applyFurniture(c.id, v) || !(await c.flush(c.key))) {
      applyFurniture(c.id, previous);
      showToast('家具の同期に失敗しました');
    }
  } finally {
    if (carryingFurniture === c) carryingFurniture = null;
    c.locks.release(c.key);
  }
}
export function cancelFurnitureCarry() {
  const c = carryingFurniture;
  if (!c || c.finishing) return false;
  carryingFurniture = null;
  removeCarryVisual(c.id);
  c.locks.release(c.key);
  return true;
}
