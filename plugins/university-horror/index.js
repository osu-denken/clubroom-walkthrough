import * as THREE from 'three';
import { createElement } from 'metaroom';
import chapters from '../../rooms/university/chapters.json';
import { createUniversityWorld } from '../../rooms/university/structure.js';

const STORAGE_KEY = 'university-horror:best-result';
const roomId = (index) => `university-${chapters[index].number}`;

// 線分と家具の水平AABBが交差するかを判定する。家具越しに見えない位置だけを隠れ場所として扱う。
function isBlockedByCover(cover, from, to) {
  if (!cover) return false;
  let min = 0, max = 1;
  for (const [origin, delta, lower, upper] of [
    [from.x, to.x - from.x, cover.minX, cover.maxX],
    [from.z, to.z - from.z, cover.minZ, cover.maxZ]
  ]) {
    if (Math.abs(delta) < 1e-8) {
      if (origin < lower || origin > upper) return false;
      continue;
    }
    let a = (lower - origin) / delta;
    let b = (upper - origin) / delta;
    if (a > b) [a, b] = [b, a];
    min = Math.max(min, a);
    max = Math.min(max, b);
    if (min > max) return false;
  }
  return max >= 0 && min <= 1;
}

const STYLE = `
.university-horror-panel{position:fixed;z-index:80;top:76px;left:16px;width:min(360px,calc(100vw - 32px));max-height:calc(100dvh - 100px);overflow:auto;padding:18px;background:rgba(12,16,23,.96);border:1px solid #596273;border-radius:10px;color:#edf1f7;font:14px/1.65 system-ui,sans-serif;box-shadow:0 12px 40px #0008}
.university-horror-panel[hidden]{display:none}
.university-horror-panel h2{margin:0 0 4px;font-size:19px}
.university-horror-panel p{margin:8px 0;color:#c6ced9}
.university-horror-panel .uh-muted{color:#929eae;font-size:12px}
.university-horror-panel .uh-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.university-horror-panel button{padding:9px 12px;border:1px solid #657184;border-radius:6px;background:#263142;color:#f4f6fa;font:inherit;cursor:pointer}
.university-horror-panel button:hover{background:#35445a}
.university-horror-panel .uh-primary{background:#e2e8f0;color:#111827;border-color:#e2e8f0}
.university-horror-panel .uh-warning{border-color:#8e6e54;color:#f1c9a5}
.university-horror-flashlight{position:fixed;z-index:79;right:18px;bottom:20px;display:flex;align-items:center;gap:12px;padding:10px 12px;background:rgba(12,16,23,.92);border:1px solid #596273;border-radius:8px;color:#edf1f7;font:13px/1.4 system-ui,sans-serif;box-shadow:0 8px 28px #0007}
.university-horror-flashlight[hidden]{display:none}
.university-horror-flashlight button{padding:8px 11px;border:1px solid #8793a3;border-radius:6px;background:#263142;color:#fff;font:inherit;cursor:pointer}
.university-horror-flashlight button[aria-pressed=true]{background:#d6b76a;color:#171717;border-color:#d6b76a}
.university-horror-flashlight .uh-battery{color:#aeb9c8;font-variant-numeric:tabular-nums}
`;

export default function universityHorror() {
  return {
    id: 'university-horror',
    requires: ['player', 'doors'],
    setup(context) {
      const world = createUniversityWorld(chapters);
      context.render.scene.add(world.group);
      context.onDispose(() => {
        world.group.removeFromParent();
        world.group.traverse((object) => {
          object.geometry?.dispose();
          if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
          else object.material?.dispose();
        });
      });
      for (const [id, room] of Object.entries(world.areas)) context.register('room', id, room);

      let currentIndex = 0;
      let gameActive = false;
      let lobbyRecordChecked = false;
      let laboratoryPowerOn = false;
      let networkLogRetrieved = false;
      let clubroomMessageRead = false;
      let basementPowerRestored = false;
      const lobbyRecord = new THREE.Group();
      lobbyRecord.name = 'university-lobby-entry-record';
      const recordBoard = new THREE.Mesh(
        new THREE.BoxGeometry(0.62, 0.42, 0.035),
        new THREE.MeshStandardMaterial({ color: 0x394654, roughness: 0.8 })
      );
      recordBoard.position.y = 0.92;
      lobbyRecord.add(recordBoard);
      const recordPaper = new THREE.Mesh(
        new THREE.PlaneGeometry(0.48, 0.29),
        new THREE.MeshBasicMaterial({ color: 0xd8d2b9 })
      );
      recordPaper.position.set(0, 0.93, 0.022);
      lobbyRecord.add(recordPaper);
      const recordPoint = world.points[0].terminal;
      lobbyRecord.position.set(recordPoint.x, 0, recordPoint.z);
      world.areas['university-001'].group.add(lobbyRecord);
      context.onDispose(() => lobbyRecord.traverse((object) => {
        object.geometry?.dispose();
        if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
        else object.material?.dispose();
      }));
      const basementPanel = new THREE.Group();
      basementPanel.name = 'university-basement-power-panel';
      const basementBody = new THREE.Mesh(new THREE.BoxGeometry(0.78, 1.02, 0.18), new THREE.MeshStandardMaterial({ color: 0x303943, metalness: 0.6, roughness: 0.4 }));
      basementBody.position.y = 1.15;
      basementPanel.add(basementBody);
      const basementStatus = new THREE.Mesh(new THREE.BoxGeometry(0.28, 0.12, 0.03), new THREE.MeshBasicMaterial({ color: 0xd65a42 }));
      basementStatus.name = 'university-basement-power-status';
      basementStatus.position.set(0, 1.42, 0.105);
      basementPanel.add(basementStatus);
      const basementSwitch = new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.22, 0.06), new THREE.MeshStandardMaterial({ color: 0xb7bdc5, metalness: 0.7, roughness: 0.3 }));
      basementSwitch.position.set(0, 0.88, 0.11);
      basementPanel.add(basementSwitch);
      const basementPoint = world.points[8].terminal;
      basementPanel.position.set(basementPoint.x, 0, basementPoint.z);
      world.areas['university-009'].group.add(basementPanel);
      context.onDispose(() => basementPanel.traverse((object) => {
        object.geometry?.dispose();
        if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
        else object.material?.dispose();
      }));
      const laboratoryPanel = new THREE.Group();
      laboratoryPanel.name = 'university-laboratory-power-panel';
      const panelBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.92, 0.16),
        new THREE.MeshStandardMaterial({ color: 0x303943, metalness: 0.55, roughness: 0.42 })
      );
      panelBody.position.y = 1.25;
      laboratoryPanel.add(panelBody);
      const panelScreenMaterial = new THREE.MeshBasicMaterial({ color: 0xd65a42 });
      const panelScreen = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.18, 0.025), panelScreenMaterial);
      panelScreen.position.set(0, 1.43, 0.095);
      laboratoryPanel.add(panelScreen);
      const panelSwitch = new THREE.Mesh(
        new THREE.BoxGeometry(0.14, 0.22, 0.06),
        new THREE.MeshStandardMaterial({ color: 0xb7bdc5, metalness: 0.7, roughness: 0.3 })
      );
      panelSwitch.position.set(0, 1.12, 0.105);
      laboratoryPanel.add(panelSwitch);
      laboratoryPanel.position.set(1.25, 0, 0.55);
      world.areas['university-005'].group.add(laboratoryPanel);
      const serverTerminal = new THREE.Group();
      serverTerminal.name = 'university-server-terminal';
      const terminalBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.92, 0.18),
        new THREE.MeshStandardMaterial({ color: 0x283541, metalness: 0.45, roughness: 0.48 })
      );
      terminalBody.position.y = 1.0;
      serverTerminal.add(terminalBody);
      const terminalScreenMaterial = new THREE.MeshBasicMaterial({ color: 0x4d9bc2 });
      const terminalScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.54, 0.38), terminalScreenMaterial);
      terminalScreen.position.set(0, 1.12, 0.101);
      serverTerminal.add(terminalScreen);
      const terminalStatus = new THREE.Mesh(
        new THREE.BoxGeometry(0.12, 0.035, 0.025),
        new THREE.MeshBasicMaterial({ color: 0xd65a42 })
      );
      terminalStatus.name = 'university-server-terminal-status';
      terminalStatus.position.set(0, 0.64, 0.105);
      serverTerminal.add(terminalStatus);
      const terminalPoint = world.points[5].terminal;
      serverTerminal.position.set(terminalPoint.x, 0, terminalPoint.z);
      world.areas['university-006'].group.add(serverTerminal);
      context.onDispose(() => {
        serverTerminal.traverse((object) => {
          object.geometry?.dispose();
          if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
          else object.material?.dispose();
        });
      });
      const clubroomPc = new THREE.Group();
      clubroomPc.name = 'university-clubroom-message-pc';
      const pcBody = new THREE.Mesh(
        new THREE.BoxGeometry(0.72, 0.42, 0.58),
        new THREE.MeshStandardMaterial({ color: 0x303943, metalness: 0.35, roughness: 0.5 })
      );
      pcBody.position.y = 0.72;
      clubroomPc.add(pcBody);
      const pcScreenMaterial = new THREE.MeshBasicMaterial({ color: 0x173d50 });
      const pcScreen = new THREE.Mesh(new THREE.PlaneGeometry(0.56, 0.31), pcScreenMaterial);
      pcScreen.position.set(0, 1.0, 0.27);
      clubroomPc.add(pcScreen);
      const pcPoint = world.points[6].terminal;
      clubroomPc.position.set(pcPoint.x, 0, pcPoint.z);
      world.areas['university-007'].group.add(clubroomPc);
      context.onDispose(() => clubroomPc.traverse((object) => {
        object.geometry?.dispose();
        if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
        else object.material?.dispose();
      }));
      let finished = false;
      const visited = new Set();
      const collected = new Set();
      const pickedUp = new Set();
      let batterySeconds = 0;
      let flashlightOn = false;
      let flashlightUiElapsed = 0;
      const flashlight = new THREE.SpotLight(0xffe6bd, 22, 10, Math.PI / 5, 0.72, 1.7);
      flashlight.position.set(0, 1.45, 0.12);
      flashlight.visible = false;
      const flashlightTarget = new THREE.Object3D();
      flashlightTarget.position.set(0, 1.05, -1);
      context.player.group.add(flashlight, flashlightTarget);
      flashlight.target = flashlightTarget;
      const flashlightHud = createElement('div', 'university-horror-flashlight');
      flashlightHud.hidden = true;
      const flashlightStatus = createElement('span');
      flashlightStatus.textContent = '懐中電灯';
      const batteryStatus = createElement('span', 'uh-battery');
      batteryStatus.textContent = '残量 00:45';
      const flashlightButton = createElement('button', '', { type: 'button', textContent: '点灯 [F]' });
      flashlightButton.addEventListener('click', () => toggleFlashlight());
      flashlightHud.append(flashlightStatus, batteryStatus, flashlightButton);
      document.body.append(flashlightHud);
      context.onDispose(() => {
        flashlightHud.remove();
        context.player.group.remove(flashlight, flashlightTarget);
      });
      const updateFlashlightHud = () => {
        flashlightHud.hidden = !collected.has('懐中電灯');
        flashlightStatus.textContent = flashlightOn ? '点灯中' : '懐中電灯';
        const seconds = Math.max(0, Math.ceil(batterySeconds));
        batteryStatus.textContent = `残量 ${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
        flashlightButton.textContent = flashlightOn ? '消灯 [F]' : '点灯 [F]';
        flashlightButton.setAttribute('aria-pressed', String(flashlightOn));
      };
      const toggleFlashlight = () => {
        if (!collected.has('懐中電灯')) return;
        if (!flashlightOn && batterySeconds <= 0) {
          context.ui.showToast('電池が切れている。電池を探そう。');
          return;
        }
        flashlightOn = !flashlightOn;
        flashlight.visible = flashlightOn;
        updateFlashlightHud();
      };
      const addItem = (item) => {
        if (!item) return;
        if (item === '電池') batterySeconds += 45;
        else collected.add(item);
        if (item === '懐中電灯' && batterySeconds <= 0) batterySeconds = 45;
        updateFlashlightHud();
      };
      const searched = new Set();
      const resolved = new Set();
      const style = document.createElement('style');
      style.textContent = STYLE;
      document.head.append(style);
      const panel = createElement('section', 'university-horror-panel');
      panel.hidden = true;
      panel.setAttribute('aria-label', '大産電研大学');
      document.body.append(panel);
      context.onDispose(() => { panel.remove(); style.remove(); });

      const addText = (parent, tag, className, value) => {
        const node = createElement(tag, className, { textContent: value });
        parent.append(node);
        return node;
      };
      const button = (parent, label, onClick, className = '') => {
        const node = createElement('button', className, { type: 'button', textContent: label });
        node.addEventListener('click', onClick);
        parent.append(node);
        return node;
      };
      const show = (title, message, choices = []) => {
        panel.replaceChildren();
        addText(panel, 'div', 'uh-muted', 'DAISAN DENKEN UNIVERSITY');
        addText(panel, 'h2', '', title);
        addText(panel, 'p', '', message);
        if (choices.length) {
          const actions = createElement('div', 'uh-actions');
          for (const choice of choices) button(actions, choice.label, choice.run, choice.primary ? 'uh-primary' : '');
          panel.append(actions);
        }
        panel.hidden = false;
      };
      const close = () => { panel.hidden = true; };

      const current = () => chapters[currentIndex];
      const entityFor = (index) => world.entities.find((entry) => entry.chapterIndex === index)?.entity;
      const showStatus = () => {
        if (!gameActive) {
          show('大産電研大学', '廊下にある「大産電研大学」のドアからゲームに入れます。部室や廊下は、これまでどおり自由に利用できます。', [
            { label: '閉じる', run: close }
          ]);
          return;
        }
        const c = current();
        show(`AREA ${c.number} / 010  ${c.name}`, `${c.description} 目標：${c.objective}`, [
          { label: '閉じる', run: close }
        ]);
      };

      let encounterRuntime = null;
      const finishEncounter = (message) => {
        const index = encounterRuntime?.index;
        if (index == null) return;
        resolved.add(index);
        const entity = entityFor(index);
        if (entity) entity.visible = false;
        const light = world.areas[roomId(index)]?.light;
        if (light) light.intensity = chapters[index].id === 'dark-hall' ? 0.16 : 3.2;
        encounterRuntime = null;
        context.ui.showToast(message);
        close();
      };
      const handleEncounter = () => {
        const c = current();
        if (!c.encounter || resolved.has(currentIndex) || encounterRuntime) return;
        const entity = entityFor(currentIndex);
        if (c.encounter.counter === 'final') {
          show(c.encounter.name, c.encounter.warning, [{
            label: '制御端末を停止する', primary: true, run: () => {
              resolved.add(currentIndex);
              show(c.encounter.name, '構内放送が止まり、正面の非常扉が開いた。', [{ label: '先へ進む', primary: true, run: close }]);
            }
          }]);
          return;
        }
        if (entity) {
          entity.visible = true;
          entity.position.set(0, 0, -7.5);
        }
        encounterRuntime = { index: currentIndex, counter: c.encounter.counter, phase: 'warning', elapsed: 0, lastX: context.player.group.position.x, lastZ: context.player.group.position.z, still: 0 };
        const hidingSpots = world.areas[roomId(currentIndex)]?.hidingSpots ?? [];
        const hidingNames = hidingSpots.map((spot) => spot.name).filter(Boolean);
        const hidingHint = hidingNames.length
          ? `「${hidingNames.join('」「')}」に近づいて「隠れる」を選び、その場で待とう。`
          : '近くの物陰を探して、動かずに待とう。';
        const hints = {
          wait: '動かずに音が止むのを待とう。',
          hide: hidingHint,
          run: '止まらずに、部屋の奥にある出口まで走ろう。',
          lookAway: hidingHint + ' モニターや怪異の方を見ないようにしよう。'
        };
        show(c.encounter.name, c.encounter.warning + ' ' + (hints[c.encounter.counter] || '周囲をよく見て行動しよう。'), [
          { label: '分かった', primary: true, run: close }
        ]);
      };

      // 敵ごとに対処方法を変える。移動・静止・隠れる場所で判定する。
      let previousPlayerPosition = null;
      context.hooks.on('frame', (dt) => {
        if (flashlightOn) {
          batterySeconds = Math.max(0, batterySeconds - dt);
          flashlightUiElapsed += dt;
          if (batterySeconds <= 0) {
            flashlightOn = false;
            flashlight.visible = false;
            context.ui.showToast('懐中電灯の電池が切れた。');
            updateFlashlightHud();
          } else if (flashlightUiElapsed >= 0.25) {
            flashlightUiElapsed = 0;
            updateFlashlightHud();
          }
        }
        // 怪異イベントは見えない調査ポイントを探さなくても、中央通路を進むと自動で始まる。
        // フレーム間にイベント地点を通過する速い移動も、移動線分との距離で検出する。
        const playerPosition = context.player.group.position;
        if (gameActive && !finished && !encounterRuntime) {
          const chapter = current();
          if (chapter.encounter && chapter.encounter.counter !== 'final' && !resolved.has(currentIndex)) {
            const point = world.points[currentIndex].event;
            const previous = previousPlayerPosition || playerPosition;
            const dx = playerPosition.x - previous.x;
            const dz = playerPosition.z - previous.z;
            const lengthSquared = dx * dx + dz * dz;
            const t = lengthSquared > 0
              ? THREE.MathUtils.clamp(((point.x - previous.x) * dx + (point.z - previous.z) * dz) / lengthSquared, 0, 1)
              : 0;
            const nearestX = previous.x + dx * t;
            const nearestZ = previous.z + dz * t;
            if (Math.hypot(playerPosition.x - point.x, playerPosition.z - point.z) <= 1.65 ||
                Math.hypot(nearestX - point.x, nearestZ - point.z) <= 1.65) {
              handleEncounter();
            }
          }
        }
        previousPlayerPosition = { x: playerPosition.x, z: playerPosition.z };

        if (!encounterRuntime || finished) return;
        const runtime = encounterRuntime;
        const cueLight = world.areas[roomId(runtime.index)]?.light;
        if (cueLight) {
          const baseIntensity = chapters[runtime.index].id === 'dark-hall' ? 0.16 : 3.2;
          if (runtime.phase === 'warning') {
            const flicker = Math.sin(runtime.elapsed * 19) > 0.35 || Math.sin(runtime.elapsed * 43) > 0.82;
            cueLight.intensity = flicker ? baseIntensity * 0.12 : baseIntensity;
          } else {
            cueLight.intensity = baseIntensity * 0.42;
          }
        }
        const player = context.player.group;
        const entity = entityFor(runtime.index);
        if (!entity) return;
        runtime.elapsed += dt;
        const moved = Math.hypot(player.position.x - runtime.lastX, player.position.z - runtime.lastZ);
        runtime.still = moved < 0.018 ? runtime.still + dt : 0;
        runtime.lastX = player.position.x;
        runtime.lastZ = player.position.z;

        if (runtime.phase === 'warning') {
          if (runtime.elapsed >= 2.8) {
            runtime.phase = 'active';
            runtime.elapsed = 0;
            const light = world.areas[roomId(runtime.index)]?.light;
            if (light) light.intensity *= 0.42;
            context.ui.showToast('何かが近づいてくる');
          }
          return;
        }

        const escaped = player.position.z < world.points[runtime.index].escapeZ;
        const hidingSpots = world.areas[roomId(runtime.index)]?.hidingSpots ?? [];
        const selectedSpot = hidingSpots.find((spot) => spot.id === runtime.hiddenSpot);
        const insideCover = selectedSpot &&
          Math.hypot(player.position.x - selectedSpot.x, player.position.z - selectedSpot.z) < 0.48 &&
          // 怪異が去り始めた後は、通り過ぎる途中で見通せる角度になっても、動かない限り隠れたままとする
          (runtime.passing || isBlockedByCover(selectedSpot.cover, entity.position, player.position));
        if (runtime.hiddenSpot && (!insideCover || moved > 0.018)) {
          runtime.hiddenSpot = null;
          runtime.passing = false;
        }

        // 残響：動くと音を拾われる。静止して音が止むのを待つ。
        if (runtime.counter === 'wait') {
          if (runtime.still >= 1.8) {
            entity.position.z = THREE.MathUtils.damp(entity.position.z, 7.5, 1.6, dt);
            if (entity.position.z > 7.1) finishEncounter('スピーカーのノイズが止んだ。先へ進もう。');
            return;
          }
          if (moved > 0.018) {
            const dx = player.position.x - entity.position.x;
            const dz = player.position.z - entity.position.z;
            const distance = Math.hypot(dx, dz);
            if (distance > 0.75) {
              const step = Math.min(0.85 * dt, distance - 0.7);
              entity.position.x += dx / distance * step;
              entity.position.z += dz / distance * step;
            }
          }
        // 閲覧者・巡回体：それぞれの部屋の物陰に入り、静止する。
        } else if (runtime.counter === 'hide' || runtime.counter === 'lookAway') {
          if (runtime.hiddenSpot && insideCover && runtime.still > 0.45) {
            runtime.passing = true;
            entity.position.z = THREE.MathUtils.damp(entity.position.z, 7.5, 1.8, dt);
            if (entity.position.z > 3.0) finishEncounter(runtime.counter === 'hide'
              ? '家具の向こうへ足音が消えた。'
              : 'モニターの光が消え、気配が遠ざかった。');
            return;
          }
          const dx = player.position.x - entity.position.x;
          const dz = player.position.z - entity.position.z;
          const distance = Math.hypot(dx, dz);
          if (distance > 0.72) {
            const step = Math.min(1.15 * dt, distance - 0.65);
            entity.position.x += dx / distance * step;
            entity.position.z += dz / distance * step;
            entity.rotation.y = Math.atan2(dx, dz);
          }
        // 追跡者：隠れずに出口まで走り抜ける。
        } else if (runtime.counter === 'run') {
          if (escaped) {
            finishEncounter('追跡者を振り切った。扉までたどり着いた。');
            return;
          }
          const dx = player.position.x - entity.position.x;
          const dz = player.position.z - entity.position.z;
          const distance = Math.hypot(dx, dz);
          if (distance > 0.68) {
            const step = Math.min(2.25 * dt, distance - 0.62);
            entity.position.x += dx / distance * step;
            entity.position.z += dz / distance * step;
            entity.rotation.y = Math.atan2(dx, dz);
          }
        }

        const dx = player.position.x - entity.position.x;
        const dz = player.position.z - entity.position.z;
        if (Math.hypot(dx, dz) <= 0.68) {
          player.position.set(world.points[runtime.index].respawn.x, 0, world.points[runtime.index].respawn.z);
          entity.position.set(0, 0, -7.5);
          runtime.phase = 'warning';
          runtime.elapsed = 0;
          runtime.still = 0;
          runtime.lastX = world.points[runtime.index].respawn.x;
          runtime.lastZ = world.points[runtime.index].respawn.z;
          context.ui.showToast(runtime.counter === 'run'
            ? '追いつかれた！ 出口まで止まらず走ろう。'
            : '見つかった！ 少し戻された。予兆を見て対処しよう。');
        }
      });

            const actionFor = (target, verb, name, run, available) => ({
        target, margin: 0.2, reach: 1.25, verb, name, run, available
      });
      context.register('interactable', 'university-explore', {
        action: () => {
          if (!gameActive) return [];
          const c = current();
          const actions = [];
          if (c.sideRoom && !searched.has(currentIndex))
            actions.push(actionFor(world.points[currentIndex].sideRoom, '調べる', c.sideRoom.name, () => {
              searched.add(currentIndex);
              if (c.sideRoom.item) addItem(c.sideRoom.item);
              show(c.sideRoom.name, c.sideRoom.description + (c.sideRoom.item ? ` 「${c.sideRoom.item}」を見つけた。` : ''), [
                { label: '戻る', primary: true, run: close }
              ]);
            }, () => !finished));
          if (c.id === 'lobby' && !lobbyRecordChecked) {
            actions.push(actionFor(
              world.points[currentIndex].terminal,
              '調べる',
              '受付の入構記録',
              () => {
                lobbyRecordChecked = true;
                recordPaper.material.color.setHex(0x9ac6a4);
                show('入構記録を確認', '記録には「最終講義の受講者は中央ホールへ進むこと」とある。受付の端末に残った記録を閉じた。', [
                  { label: '確認した', primary: true, run: close }
                ]);
              },
              () => !finished && !lobbyRecordChecked
            ));
          }
          if (c.id === 'clubroom' && !clubroomMessageRead) {
            actions.push(actionFor(
              world.points[currentIndex].terminal,
              '調べる',
              '部室のPC',
              () => {
                clubroomMessageRead = true;
                pcScreenMaterial.color.setHex(0x65c58a);
                show('PCに残されたメッセージ', '「地下設備区画の電源系統は中央制御室から切り離されている。設備を復旧する前に、監視記録を確認してほしい。」', [
                  { label: 'メッセージを読んだ', primary: true, run: close }
                ]);
              },
              () => !finished && !clubroomMessageRead
            ));
          }
          if (c.id === 'server' && !networkLogRetrieved) {
            actions.push(actionFor(
              world.points[currentIndex].terminal,
              '調べる',
              '構内ネットワーク端末',
              () => {
                if (!collected.has('ドライバー')) {
                  show('端末のカバーが固定されている', '機材室でドライバーを探そう。端末を開くには工具が必要だ。', [
                    { label: '戻る', primary: true, run: close }
                  ]);
                  return;
                }
                networkLogRetrieved = true;
                terminalScreenMaterial.color.setHex(0x65c58a);
                terminalStatus.material.color.setHex(0x65c58a);
                show('ネットワークログを取得', '端末のカバーを外し、構内ネットワークのログを読み出した。地下設備区画へ続く通信記録が残っている。', [
                  { label: 'ログを確認した', primary: true, run: close }
                ]);
              },
              () => !finished && !networkLogRetrieved
            ));
          }
          if (c.id === 'basement' && !basementPowerRestored) {
            actions.push(actionFor(world.points[currentIndex].terminal, '操作する', '地下設備の主電源盤', () => {
              if (basementPowerRestored) return;
              if (!collected.has('監視記録')) {
                show('電源盤の安全ロック', '監視記録に残された停止手順を確認してから操作しよう。先に監視室を調べる必要がある。', [
                  { label: '戻る', primary: true, run: close }
                ]);
                return;
              }
              basementPowerRestored = true;
              basementStatus.material.color.setHex(0x65c58a);
              basementSwitch.rotation.x = -0.45;
              context.ui.showToast('地下設備の電源を復旧した。北側の最終区画への扉が解錠された。');
              close();
            }, () => !finished && !basementPowerRestored));
          }
          if (c.id === 'laboratory' && !laboratoryPowerOn) {
            actions.push(actionFor(
              { x: 1.25, z: 1.05, wz: 1.05 },
              '操作する',
              '実験棟の電源盤',
              () => {
                if (laboratoryPowerOn) return;
                laboratoryPowerOn = true;
                panelScreenMaterial.color.setHex(0x65c58a);
                panelSwitch.rotation.x = -0.45;
                context.ui.showToast('電源盤を復旧した。北側の通路ロックが解除された。');
                close();
              },
              () => !finished && !laboratoryPowerOn
            ));
          }
          const itemPickupKey = c.item ? `${c.id}:${c.item}` : null;
          if (c.item && !pickedUp.has(itemPickupKey))
            actions.push(actionFor(world.points[currentIndex].item, '拾う', c.item, () => {
              if (pickedUp.has(itemPickupKey)) return;
              pickedUp.add(itemPickupKey);
              addItem(c.item);
              context.ui.showToast(`${c.item}を見つけた`);
            }, () => !finished));
          if (c.encounter && !resolved.has(currentIndex))
            actions.push(actionFor(world.points[currentIndex].event, '確認する', c.encounter.name, handleEncounter, () => !finished));
          if (encounterRuntime?.index === currentIndex && ['hide', 'lookAway'].includes(encounterRuntime.counter) && !encounterRuntime.hiddenSpot) {
            const spots = world.areas[roomId(currentIndex)]?.hidingSpots ?? [];
            for (const spot of spots) {
              const target = { x: spot.target.x, z: spot.target.z, wz: spot.target.z };
              actions.push(actionFor(target, '隠れる', spot.name, () => {
                const playerPosition = context.player.group.position;
                if (Math.hypot(playerPosition.x - spot.x, playerPosition.z - spot.z) >= 0.9) {
                  context.ui.showToast(spot.name + 'まで歩いて近づこう。');
                  return;
                }
                encounterRuntime.hiddenSpot = spot.id;
                encounterRuntime.still = 0;
                encounterRuntime.lastX = playerPosition.x;
                encounterRuntime.lastZ = playerPosition.z;
                context.ui.showToast(spot.name + 'に身を隠した。動かずに待とう。');
              }, () => !finished && encounterRuntime?.index === currentIndex &&
                Math.hypot(context.player.group.position.x - spot.x, context.player.group.position.z - spot.z) < 0.9));
            }
          }
          return actions;
        }
      });

      let portalsReady = false;
      const setupPortals = () => {
        if (portalsReady) return;
        let portalApi;
        try { portalApi = context.plugin('portal'); } catch { return; }
        portalsReady = true;
        chapters.slice(0, -1).forEach((chapter, index) => {
        const doors = world.doors[index];
        const anchor = {
          getWorldPosition(target) {
            const z = portalApi.room() === roomId(index) ? -9.85 : 9.85;
            return target.set(0, 1.0, z);
          }
        };
        context.onDispose(portalApi.add({
          id: `university-door-${chapter.number}`,
          rooms: [roomId(index), roomId(index + 1)],
          anchor,
          reach: 1.15,
          name: () => `次の部屋：${chapters[index + 1].name}`,
          verb: '開ける',
          canUse: () => currentIndex === index && (chapter.id !== 'lobby' || lobbyRecordChecked) && (!chapter.encounter || resolved.has(index)) && (chapter.id !== 'laboratory' || laboratoryPowerOn) && (chapter.id !== 'server' || networkLogRetrieved) && (chapter.id !== 'clubroom' || clubroomMessageRead) && (chapter.id !== 'basement' || basementPowerRestored),
          teleport: true,
          destination: () => ({ x: 0, z: 8.8 }),
          prepare(dt) {
            doors.backDoor.group.rotation.y = THREE.MathUtils.damp(doors.backDoor.group.rotation.y, -Math.PI / 2, 5, dt);
            return Math.abs(doors.backDoor.group.rotation.y + Math.PI / 2) < 0.04;
          },
          finish(dt) {
            doors.backDoor.group.rotation.y = THREE.MathUtils.damp(doors.backDoor.group.rotation.y, 0, 5, dt);
            return Math.abs(doors.backDoor.group.rotation.y) < 0.025;
          }
        }));
        });
      };
      // 廊下の南側の扉（doors プラグイン）から入る。初期エリアは既存ワールド側の room8 のままにする。
      context.hooks.on('frame', setupPortals);
      // Last door: the ending is a portal-like interaction, not a saved checkpoint.
      const lastDoor = world.doors.at(-1).backDoor;
      context.register('interactable', 'university-finale', {
        stage: 'first',
        action: () => currentIndex === chapters.length - 1 && !finished ? {
          target: world.points[currentIndex].exit,
          reach: 1.15,
          verb: '開ける',
          name: '正面の非常扉',
          run: () => {
            if (chapters.at(-1).encounter && !resolved.has(currentIndex)) return handleEncounter();
            finished = true;
            lastDoor.group.rotation.y = -Math.PI / 2;
            const result = { rooms: chapters.length, date: Date.now(), sideRooms: searched.size, items: collected.size };
            try {
              const previous = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
              if (!previous || result.rooms > previous.rooms || result.sideRooms > (previous.sideRooms || 0))
                localStorage.setItem(STORAGE_KEY, JSON.stringify(result));
            } catch {}
            show('探索完了', '大産電研大学から脱出した。', [
              { label: '最初から遊ぶ', primary: true, run: () => location.reload() },
              { label: '閉じる', run: close }
            ]);
          },
          available: () => gameActive && !finished
        } : null
      });

      context.hooks.on('portal:enter', ({ to }) => {
        const next = chapters.findIndex((chapter, index) => roomId(index) === to);
        if (next >= 0) {
          gameActive = true;
          previousPlayerPosition = null;
          currentIndex = next;
          visited.add(next);
          for (let i = 0; i < chapters.length; i++) {
            const light = world.areas[roomId(i)]?.light;
            if (light) light.intensity = chapters[i].id === 'dark-hall' ? 0.16 : 3.2;
          }
          const entity = entityFor(next);
          if (entity) entity.visible = false;
          close();
          context.ui.showToast(`AREA ${chapters[next].number}  ${chapters[next].name}`);
          return;
        }
        if (gameActive) {
          gameActive = false;
          currentIndex = 0;
          finished = false;
          lobbyRecordChecked = false;
          recordPaper.material.color.setHex(0xd8d2b9);
          laboratoryPowerOn = false;
          networkLogRetrieved = false;
          clubroomMessageRead = false;
          basementPowerRestored = false;
          basementStatus.material.color.setHex(0xd65a42);
          basementSwitch.rotation.x = 0;
          pcScreenMaterial.color.setHex(0x173d50);
          terminalScreenMaterial.color.setHex(0x4d9bc2);
          terminalStatus.material.color.setHex(0xd65a42);
          panelScreenMaterial.color.setHex(0xd65a42);
          panelSwitch.rotation.x = 0;
          encounterRuntime = null;
          visited.clear();
          collected.clear();
          pickedUp.clear();
          searched.clear();
          resolved.clear();
          batterySeconds = 0;
          flashlightOn = false;
          flashlight.visible = false;
          world.entities.forEach(({ entity }) => {
            entity.visible = false;
            entity.position.set(0, 0, -7.5);
          });
          for (let i = 0; i < chapters.length; i++) {
            const light = world.areas[roomId(i)]?.light;
            if (light) light.intensity = chapters[i].id === 'dark-hall' ? 0.16 : 3.2;
          }
          updateFlashlightHud();
          close();
          context.ui.showToast('探索を中断した。次に入ると最初から始まる。');
        }
      });

      const onFlashlightKey = (event) => {
        if (event.code !== 'KeyF' || event.repeat || event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement) return;
        if (!collected.has('懐中電灯')) return;
        event.preventDefault();
        toggleFlashlight();
      };
      window.addEventListener('keydown', onFlashlightKey);
      context.onDispose(() => window.removeEventListener('keydown', onFlashlightKey));
      context.register('command', 'university-horror.open', showStatus);
      context.menu.add('tools', () => ({
        label: '大産電研大学',
        icon: 'door-open',
        order: 5,
        run: showStatus,
        dialog: true
      }));
      return {
        current: () => gameActive ? roomId(currentIndex) : null,
        inventory: () => gameActive ? [...collected, ...(batterySeconds > 0 ? [`電池残量:${Math.ceil(batterySeconds)}秒`] : [])] : [],
        visited: () => [...visited]
      };
    }
  };
}
