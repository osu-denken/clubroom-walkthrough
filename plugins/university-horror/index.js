import * as THREE from 'three';
import { createElement, VIEW } from 'metaroom';
import portal from 'metaroom/plugins/portal';
import chapters from '../../rooms/university/chapters.json';
import { createUniversityWorld } from '../../rooms/university/structure.js';

const STORAGE_KEY = 'university-horror:best-result';
const roomId = (index) => `university-${chapters[index].number}`;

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
`;

export default function universityHorror() {
  return {
    id: 'university-horror',
    requires: ['player'],
    setup(context) {
      const world = createUniversityWorld(chapters);
      context.scene.add(world.group);
      context.onDispose(() => {
        world.group.removeFromParent();
        world.group.traverse((object) => {
          object.geometry?.dispose();
          if (Array.isArray(object.material)) object.material.forEach((material) => material.dispose());
          else object.material?.dispose();
        });
      });
      for (const [id, area] of Object.entries(world.areas)) context.register('area', id, area);

      let currentIndex = 0;
      let finished = false;
      const visited = new Set([0]);
      const collected = new Set();
      const searched = new Set();
      const resolved = new Set();
      const player = context.player;
      const style = document.createElement('style');
      style.textContent = STYLE;
      document.head.append(style);
      const panel = createElement('section', 'university-horror-panel');
      panel.hidden = true;
      panel.setAttribute('aria-label', '大産電研大学');
      document.body.append(panel);
      context.onDispose(() => { panel.remove(); style.remove(); });

      let best = null;
      try { best = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null'); } catch {}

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
        const c = current();
        show(`AREA ${c.number} / 010  ${c.name}`, c.description, [
          { label: '閉じる', run: close }
        ]);
      };

      const handleEncounter = () => {
        const c = current();
        if (!c.encounter || resolved.has(currentIndex)) return;
        const entity = entityFor(currentIndex);
        if (entity) entity.visible = true;
        const responses = {
          wait: { label: '音が止むまで待つ', result: 'ノイズが消えた。今のうちに先へ進もう。' },
          hide: { label: '物陰に隠れる', result: '足音が遠ざかっていく。気づかれずに済んだようだ。' },
          run: { label: '出口まで走る', result: '背後の足音を振り切った。立ち止まらずに進もう。' },
          lookAway: { label: 'モニターから目をそらす', result: '画面が暗転した。もう何も映っていない。' },
          final: { label: '制御端末を停止する', result: '構内放送が止まり、正面の非常扉が開いた。' }
        };
        const response = responses[c.encounter.counter] || responses.wait;
        show(c.encounter.name, c.encounter.warning, [
          { label: response.label, primary: true, run: () => {
            resolved.add(currentIndex);
            if (entity) entity.visible = false;
            show(c.encounter.name, response.result, [{ label: '先へ進む', primary: true, run: close }]);
          }}
        ]);
      };

      const sideTarget = { x: 1.75, z: 0.8, wz: 0.8 };
      const itemTarget = { x: -1.35, z: 0.75, wz: 0.75 };
      const eventTarget = { x: 0, z: -1.1, wz: -1.1 };
      const actionFor = (target, verb, name, run, available) => ({
        target, margin: 0.2, reach: 1.25, verb, name, run, available
      });
      context.register('interactable', 'university-explore', {
        action: () => {
          const c = current();
          const actions = [];
          if (c.sideRoom && !searched.has(currentIndex))
            actions.push(actionFor(sideTarget, '調べる', c.sideRoom.name, () => {
              searched.add(currentIndex);
              if (c.sideRoom.item) collected.add(c.sideRoom.item);
              show(c.sideRoom.name, c.sideRoom.description + (c.sideRoom.item ? ` 「${c.sideRoom.item}」を見つけた。` : ''), [
                { label: '戻る', primary: true, run: close }
              ]);
            }, () => !finished));
          if (c.item && !collected.has(c.item))
            actions.push(actionFor(itemTarget, '拾う', c.item, () => {
              collected.add(c.item);
              context.showToast?.(`${c.item}を見つけた`);
            }, () => !finished));
          if (c.encounter && !resolved.has(currentIndex))
            actions.push(actionFor(eventTarget, '確認する', c.encounter.name, handleEncounter, () => !finished));
          return actions;
        }
      });

      const portalPlugin = portal({
        area: roomId(0),
        player: { group: player.group, radius: 0.26 },
        view: { firstPerson: () => player.view.state.mode === VIEW.FIRST, yaw: () => player.view.state.yaw },
        posture: {
          isProne: () => player.movement.isProne(),
          isJumping: () => player.movement.jump.active,
          isSitting: () => player.sitState.active
        },
        canUse: () => !finished,
        advanceGait: (dt, speed) => player.gait.advance(dt, speed)
      });
      context.use(portalPlugin);
      const portalApi = context.plugin('portal');
      chapters.slice(0, -1).forEach((chapter, index) => {
        const doors = world.doors[index];
        let opening = false;
        let closing = false;
        const anchor = {
          getWorldPosition(target) {
            const z = portalApi.area() === roomId(index) ? -4.1 : 4.1;
            return target.set(0, 1.0, z);
          }
        };
        context.onDispose(portalApi.add({
          id: `university-door-${chapter.number}`,
          areas: [roomId(index), roomId(index + 1)],
          anchor,
          reach: 1.15,
          name: () => `次の部屋：${chapters[index + 1].name}`,
          verb: '開ける',
          canUse: () => currentIndex === index && (!chapter.encounter || resolved.has(index)),
          teleport: true,
          destination: () => ({ x: 0, z: 3.05 }),
          prepare(dt) {
            opening = true;
            closing = false;
            doors.backDoor.group.rotation.y = THREE.MathUtils.damp(doors.backDoor.group.rotation.y, -Math.PI / 2, 5, dt);
            return Math.abs(doors.backDoor.group.rotation.y + Math.PI / 2) < 0.04;
          },
          finish(dt) {
            closing = true;
            doors.backDoor.group.rotation.y = THREE.MathUtils.damp(doors.backDoor.group.rotation.y, 0, 5, dt);
            return Math.abs(doors.backDoor.group.rotation.y) < 0.025;
          }
        }));
      });
      // Last door: the ending is a portal-like interaction, not a saved checkpoint.
      const lastDoor = world.doors.at(-1).backDoor;
      context.register('interactable', 'university-finale', {
        stage: 'first',
        action: () => currentIndex === chapters.length - 1 && !finished ? {
          target: { x: 0, z: -4.1, wz: -4.1 },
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
          available: () => !finished
        } : null
      });

      context.on('portal:enter', ({ to }) => {
        const next = chapters.findIndex((chapter) => roomId(chapters.indexOf(chapter)) === to);
        if (next >= 0) {
          currentIndex = next;
          visited.add(next);
          const entity = entityFor(next);
          if (entity) entity.visible = false;
          close();
          context.showToast?.(`AREA ${chapters[next].number}  ${chapters[next].name}`);
        }
      });

      context.register('command', 'university-horror.open', showStatus);
      context.menu.add('tools', () => ({
        label: '大産電研大学',
        icon: 'door-open',
        order: 5,
        run: showStatus,
        dialog: true
      }));
      return {
        current: () => roomId(currentIndex),
        inventory: () => [...collected],
        visited: () => [...visited]
      };
    }
  };
}
