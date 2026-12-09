import { movableFurniture, seats, halfW, halfD, ROOM_Z_OFFSET } from '../../structure/room.js';
import { colliders } from '../core/util.js';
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
    r = 0.34;
  if (Math.abs(x) + r > halfW || Math.abs(z) + r > halfD || z > halfD - 0.85) return false;
  if (colliders.some((c) => x + r > c.minX && x - r < c.maxX && z + r > c.minZ && z - r < c.maxZ)) return false;
  return !seats.some((seat) => seat !== f.seat && Math.hypot(x - seat.x, z - seat.z) < 0.62);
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
  f.seat.x = x;
  f.seat.z = z;
  f.seat.wz = z + ROOM_Z_OFFSET;
  f.seat.faceYaw += delta;
  if (Number.isFinite(f.seat.approachYaw)) f.seat.approachYaw += delta;
  return true;
}

export async function editFurniture(id) {
  const f = movableFurniture.get(id);
  if (!f) return;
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
  function button(label, fn) {
    const b = document.createElement('button');
    b.className = 'btn';
    b.textContent = label;
    b.onclick = fn;
    dialog.append(b);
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
  const save = button('配置確定', async () => {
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
  });
  if (document.pointerLockElement) document.exitPointerLock();
  hideInspect();
  setUiModal(true);
  document.body.append(dialog);
  dialog.showModal();
}
