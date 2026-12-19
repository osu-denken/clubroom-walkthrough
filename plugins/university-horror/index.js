import { createElement } from 'metaroom';
import chapters from '../../rooms/university/chapters.json';

const STORAGE_KEY = 'university-horror:best-result';

const STYLE = `
.university-horror-panel{position:fixed;z-index:80;top:76px;left:16px;width:min(360px,calc(100vw - 32px));max-height:calc(100dvh - 100px);overflow:auto;padding:18px;background:rgba(12,16,23,.96);border:1px solid #596273;border-radius:10px;color:#edf1f7;font:14px/1.65 system-ui,sans-serif;box-shadow:0 12px 40px #0008}
.university-horror-panel[hidden]{display:none}
.university-horror-panel h2{margin:0 0 4px;font-size:19px}
.university-horror-panel p{margin:8px 0;color:#c6ced9}
.university-horror-panel .uh-muted{color:#929eae;font-size:12px}
.university-horror-panel .uh-progress{height:4px;margin:12px 0;background:#343c49;border-radius:9px;overflow:hidden}
.university-horror-panel .uh-progress span{display:block;height:100%;background:#b8c5d6;transition:width .2s}
.university-horror-panel .uh-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:14px}
.university-horror-panel button{padding:9px 12px;border:1px solid #657184;border-radius:6px;background:#263142;color:#f4f6fa;font:inherit;cursor:pointer}
.university-horror-panel button:hover{background:#35445a}
.university-horror-panel button:disabled{opacity:.45;cursor:default}
.university-horror-panel .uh-primary{background:#e2e8f0;color:#111827;border-color:#e2e8f0}
.university-horror-panel .uh-warning{border-color:#8e6e54;color:#f1c9a5}
`;

export default function universityHorror() {
  return {
    id: 'university-horror',
    setup(context) {
      const style = document.createElement('style');
      style.textContent = STYLE;
      document.head.append(style);
      const panel = createElement('section', 'university-horror-panel');
      panel.hidden = true;
      panel.setAttribute('aria-label', '大産電研大学 探索状況');
      document.body.append(panel);
      context.onDispose(() => {
        panel.remove();
        style.remove();
      });

      let started = false;
      let finished = false;
      let index = 0;
      let phase = 'intro';
      let sideRoomVisited = new Set();
      let inventory = new Set();
      let resolvedEncounters = new Set();
      let best = null;
      try {
        best = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      } catch {}

      const chapter = () => chapters[index];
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
      const open = () => {
        panel.hidden = false;
        render();
      };
      const close = () => {
        panel.hidden = true;
      };
      function render() {
        panel.replaceChildren();
        const top = createElement('div', 'uh-muted', { textContent: 'DAISAN DENKEN UNIVERSITY' });
        panel.append(top);
        if (!started) {
          addText(panel, 'h2', '', '大産電研大学');
          addText(panel, 'p', '', '夜の大学に閉じ込められた。正面玄関から、奥へ続く扉をひとつずつ進んでいこう。');
          addText(panel, 'p', 'uh-muted', '全10エリア / 一本道 + 寄り道 / 途中セーブなし');
          if (best) addText(panel, 'p', 'uh-muted', `前回の記録：${best.rooms}エリア到達`);
          const actions = createElement('div', 'uh-actions');
          button(actions, '探索を始める', () => {
            started = true;
            index = 0;
            phase = 'intro';
            inventory.clear();
            sideRoomVisited.clear();
            resolvedEncounters.clear();
            render();
          }, 'uh-primary');
          panel.append(actions);
          return;
        }
        if (finished) {
          addText(panel, 'h2', '', '探索終了');
          addText(panel, 'p', '', '大学の外に出ることができた。');
          addText(panel, 'p', 'uh-muted', `到達エリア：${chapters.length} / ${chapters.length}　寄り道：${sideRoomVisited.size}`);
          const actions = createElement('div', 'uh-actions');
          button(actions, 'もう一度遊ぶ', () => {
            started = false;
            finished = false;
            render();
          }, 'uh-primary');
          panel.append(actions);
          return;
        }

        const current = chapter();
        addText(panel, 'div', 'uh-muted', `AREA ${current.number} / 010`);
        addText(panel, 'h2', '', current.name);
        const progress = createElement('div', 'uh-progress');
        const fill = createElement('span');
        fill.style.width = `${((index + 1) / chapters.length) * 100}%`;
        progress.append(fill);
        panel.append(progress);
        addText(panel, 'p', '', current.description);
        addText(panel, 'p', '', `目的：${current.objective}`);

        const actions = createElement('div', 'uh-actions');
        if (phase === 'intro') {
          if (current.item && !inventory.has(current.item)) {
            button(actions, `${current.item}を見つける`, () => {
              inventory.add(current.item);
              phase = 'encounter';
              render();
            });
          } else {
            button(actions, '周囲を調べる', () => {
              phase = 'encounter';
              render();
            }, 'uh-primary');
          }
        } else if (phase === 'encounter' && current.encounter && !resolvedEncounters.has(current.id)) {
          addText(panel, 'p', 'uh-warning', current.encounter.warning);
          const responses = {
            wait: ['音が止むまで待つ', 'wait'],
            hide: ['物陰に隠れる', 'hide'],
            run: ['出口まで走る', 'run'],
            lookAway: ['モニターから目をそらす', 'lookAway'],
            final: ['端末を停止する', 'final']
          };
          const [label] = responses[current.encounter.counter] || ['先へ進む'];
          button(actions, label, () => {
            resolvedEncounters.add(current.id);
            phase = 'ready';
            render();
          }, 'uh-primary');
        } else {
          phase = 'ready';
          button(actions, '次の扉を開ける', advance, 'uh-primary');
        }

        if (current.sideRoom && !sideRoomVisited.has(current.id)) {
          button(actions, `寄り道：${current.sideRoom.name}`, () => {
            sideRoomVisited.add(current.id);
            if (current.sideRoom.item) inventory.add(current.sideRoom.item);
            phase = 'ready';
            render();
          });
        } else if (current.sideRoom) {
          addText(panel, 'p', 'uh-muted', `探索済み：${current.sideRoom.name}`);
        }
        if (inventory.size) addText(panel, 'p', 'uh-muted', `所持品：${[...inventory].join('、')}`);
        panel.append(actions);
        const footer = createElement('div', 'uh-actions');
        button(footer, '閉じる', close);
        panel.append(footer);
      }

      function advance() {
        if (index >= chapters.length - 1) {
          finished = true;
          try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify({ rooms: chapters.length, date: Date.now() }));
          } catch {}
        } else {
          index += 1;
          phase = 'intro';
        }
        render();
      }

      context.register('command', 'university-horror', open);
      context.menu.add('tools', () => ({
        label: '大産電研大学',
        icon: 'door-open',
        order: 5,
        run: open,
        dialog: true
      }));
      return { open, close, current: () => chapter()?.id ?? null };
    }
  };
}
