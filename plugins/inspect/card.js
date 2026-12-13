// 調べたときの説明カードと、調べる操作。調べられる物は部屋の objects.json で inspect を付けた物（index.js が集める）
import { host as pluginHost } from '../../app.js';
import { distToPlayer } from '../../rooms/common/player.js';
import { playEmote, resolveSharedEmote } from '../avatar/pose.js';
import { createElement } from '../../util.js';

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

const inspectActions = () =>
  (pluginHost.plugins.get('inspect')?.list ?? []).map((it) => ({
    target: it,
    margin: 0.15,
    verb: it.verb ?? '調べる',
    opensUi: true,
    name: it.title,
    run: () => {
      if (it.command) pluginHost.registries.of('command').get(it.command)?.();
      else if (inspecting === it) hideInspect();
      else showInspect(it);
    }
  }));
pluginHost.registries.register('interactable', 'inspectables', { action: inspectActions });

// 離れたら説明カードを閉じる
pluginHost.hooks.on('frame', () => {
  if (inspecting && distToPlayer(inspecting) > 1.6) hideInspect();
});
// Esc で説明カードを閉じる（ほかに開いているものがなければ）
pluginHost.hooks.filter('escape', (done) => done || (inspecting ? (hideInspect(), true) : false), { priority: 60 });
// 写真モードを始めたら、説明カードを閉じる
pluginHost.hooks.on('photo:change', (state) => state.active && hideInspect());
// ダイアログを開いたら、説明カードを閉じる
pluginHost.hooks.on('dialog:open', () => hideInspect());
