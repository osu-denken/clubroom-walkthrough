// 「調べる」性質（物の inspect）。部屋の objects.json で、物に { title, text, verb?, command? } を付ける。
// 近くで「調べる」と、物の方を向いてのぞき込み、説明カードを出す。
// command を付けると、説明を出す代わりに command レジストリのその操作を実行する（ホワイトボードの編集など）。
//
// options: closeDistance（この距離より離れたら説明カードを閉じる。既定 1.6 m）
// API: list（調べられる物）/ current()（調べている物か null）/ hide()（説明カードを閉じる）
import * as THREE from 'three';
import { createElement } from 'metaroom';

export default function inspect({ closeDistance = 1.6 } = {}) {
  return {
    id: 'inspect',
    setup(context) {
      const list = [];
      const actions = []; // list と同じ順の、調べる操作
      const position = new THREE.Vector3();
      context.register('object-trait', 'inspect', {
        apply({ id, value, object }) {
          object.getWorldPosition(position);
          const item = { id, ...value, x: position.x, z: position.z, wz: position.z };
          const action = actionOf(item);
          list.push(item);
          actions.push(action);
          return () => {
            list.splice(list.indexOf(item), 1);
            actions.splice(actions.indexOf(action), 1);
          };
        }
      });

      const card = createElement('div', 'inspect-card center-x');
      document.body.appendChild(card);
      context.onDispose(() => card.remove());
      let current = null;
      const distanceTo = (it) => {
        const p = context.player.group.position;
        return Math.hypot(it.x - p.x, it.wz - p.z);
      };
      // 調べる動作: 物の方を向き、少しのぞき込むように前かがみになる（顔は物を見続ける）
      function show(it) {
        current = it;
        const { player } = context;
        player.playEmote('inspect', { ...player.resolveEmote('inspect'), face: { x: it.x, z: it.wz } });
        card.replaceChildren(
          createElement('div', 'inspect-card-title', { textContent: it.title }),
          createElement('div', '', { textContent: it.text })
        );
        card.style.display = 'block';
      }
      function hide() {
        current = null;
        card.style.display = 'none';
      }

      function actionOf(it) {
        return {
          target: it,
          margin: 0.15,
          verb: it.verb ?? '調べる',
          opensUi: true,
          name: it.title,
          run: () => {
            if (it.command) context.registry('command').get(it.command)?.();
            else if (current === it) hide();
            else show(it);
          }
        };
      }
      context.register('interactable', 'inspectables', { action: () => actions });
      // 離れたら閉じる
      context.hooks.on('frame', () => {
        if (current && distanceTo(current) > closeDistance) hide();
      });
      // Esc で閉じる（ほかに開いているものがなければ）
      context.hooks.filter('escape', (done) => done || (current ? (hide(), true) : false), { priority: 60 });
      // 写真モードを始めたときと、ダイアログやほかの画面（モニターなど）を開いたときも閉じる
      context.hooks.on('photo:change', (state) => state.active && hide());
      context.hooks.on('dialog:open', () => hide());
      context.hooks.on('modal:change', (open) => open && hide());
      return { list, current: () => current, hide };
    }
  };
}
