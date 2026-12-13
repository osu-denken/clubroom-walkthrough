import { createElement } from '../../util.js';
import { host } from '../../app.js';
import { inventoryEntries } from './collect.js';
import { closeDialog, dialogIcon, isDialogOpen, openDialog } from '../../ui/dialog.js';

// ==========================================
// インベントリ（拾ったアイテムの一覧）と、アイテムを元に戻すときの確認
// ==========================================
// キー E でインベントリを開く（開いている間は、同じキーで createPlayer が閉じる）
host.registries.register('command', 'inventory', () => toggleInventory());
host.registries.register('keybind', 'inventory', { key: 'KeyE', label: 'インベントリ', group: '操作' });
export function toggleInventory() {
  if (isDialogOpen('inventory')) return closeDialog();
  const { items, total } = inventoryEntries();
  const panel = createElement('div', 'inventory');
  const count = createElement('p', 'inventory-count', { textContent: '回収済み ' + items.length + ' / ' + total });
  const progress = createElement('progress', 'inventory-progress', { value: items.length, max: total });
  progress.setAttribute('aria-label', 'アイテムの回収状況');
  panel.append(count, progress);
  if (items.length) {
    const list = createElement('ul', 'inventory-grid');
    for (const { name, installed, icon } of items) {
      const slot = createElement('li', 'inventory-slot');
      slot.append(dialogIcon(icon), createElement('span', 'inventory-name', { textContent: name }));
      if (installed) slot.append(createElement('span', 'inventory-installed', { textContent: '取り付け済み' }));
      list.append(slot);
    }
    panel.append(list);
  } else {
    const empty = createElement('div', 'inventory-empty');
    empty.append(dialogIcon('box-open'), createElement('p', '', { textContent: 'まだアイテムを拾っていません' }));
    panel.append(empty);
  }
  openDialog('inventory', 'インベントリ', panel);
}
export function confirmItemReset(count, reset) {
  const message = createElement('p', '', {
    textContent: '取り付け済みのパーツを除く ' + count + ' 個のアイテムを元の場所に戻します。'
  });
  const confirm = createElement('button', 'btn game-dialog-confirm', { type: 'button', textContent: 'アイテムを戻す' });
  confirm.addEventListener('click', () => {
    closeDialog();
    reset();
  });
  openDialog('reset', 'アイテムをリセット', message, confirm);
}
