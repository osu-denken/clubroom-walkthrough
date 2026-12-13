// 部室のアクションメニュー（[R]）。表示と操作は metaroom の createMetaroom、表情・エモート・速度・視点・
// アバター・座るの項目は createPlayer が加える。ここでは部室の項目と、開ける条件を加える
import { app, hooks, host } from '../app.js';
import { gameKeyboardLocked, helpCard, toggleGameFullscreen } from '../player/input.js';
import { toggleInventory } from '../plugins/collect/inventory.js';
import { canEditNearbyFurniture, editNearbyFurniture, uiModal } from '../player/interact.js';
import { monitorOpen } from '../plugins/monitor/monitor.js';
import { photoMode } from '../player/photo.js';
import { openSettings } from './settings.js';

host.menu.add('root', () => ({ label: '設定', icon: 'gear', order: 90, run: openSettings, dialog: true }));
host.menu.add('tools', () => [
  {
    label: '家具配置',
    icon: 'couch',
    order: 20,
    disabled: !canEditNearbyFurniture(),
    run: editNearbyFurniture,
    dialog: true
  },
  { label: 'インベントリ', icon: 'box', order: 30, run: toggleInventory, dialog: true },
  { label: '操作ガイド', icon: 'circle-question', order: 40, run: () => helpCard.classList.toggle('hidden') },
  {
    label: gameKeyboardLocked ? '全画面を終了' : '全画面（Ctrl対応）',
    icon: gameKeyboardLocked ? 'compress' : 'expand',
    order: 50,
    run: toggleGameFullscreen,
    dialog: true
  }
]);
// 調べている間・写真モード・モニターを開いている間は開かない
hooks.guard('menu:open', () => !uiModal && !photoMode && !monitorOpen);

export const radial = app.menu.state;
export const toggleRadialMenu = app.menu.toggle;
export const radialBack = app.menu.back;
document.getElementById('btn-action-menu').addEventListener('click', toggleRadialMenu);
