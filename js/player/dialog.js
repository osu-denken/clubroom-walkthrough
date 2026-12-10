import { createElement } from '../core/util.js';
import { hideInspect, setUiModal, uiModal } from '../room/interact.js';
import { buildState } from '../room/pc-station.js';
import { releaseKeys } from './input.js';
import { radial } from './radial-menu.js';

// ==========================================
// 共通のダイアログ（設定・インベントリ・ホワイトボードなど）。一度に1つだけ開く
// ==========================================
const gameDialog = createElement('dialog', 'game-dialog');
gameDialog.setAttribute('aria-labelledby', 'game-dialog-title');
const dialogTitle = createElement('h2', '', { id: 'game-dialog-title' });
const dialogContent = createElement('div', 'game-dialog-content');
const dialogActions = createElement('div', 'game-dialog-actions');
const dialogClose = createElement('button', 'btn', { type: 'button', textContent: '閉じる' });
let dialogKind = '';
dialogClose.addEventListener('click', () => gameDialog.close());
gameDialog.addEventListener('close', () => {
  dialogKind = '';
  setUiModal(false);
});
// ダイアログの外（背景）をクリックしたら閉じる。中で押して外で離したときは閉じない
const outsideDialog = (e) => {
  const r = gameDialog.getBoundingClientRect();
  return e.target === gameDialog && (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom);
};
let pressedOutside = false;
gameDialog.addEventListener('pointerdown', (e) => (pressedOutside = outsideDialog(e)));
gameDialog.addEventListener('click', (e) => {
  if (pressedOutside && outsideDialog(e)) gameDialog.close();
  pressedOutside = false;
});
gameDialog.append(dialogTitle, dialogContent, dialogActions);
document.body.appendChild(gameDialog);

// 開いているダイアログの種類（kind を省くと、どれか開いているか）
export const isDialogOpen = (kind) => gameDialog.open && (kind === undefined || dialogKind === kind);

// confirm を渡すと「キャンセル」と並べて置く。開けなかったときは false を返す
export function openDialog(kind, title, content, confirm) {
  if (uiModal || radial.open || buildState.phase !== 'none') return false;
  dialogKind = kind;
  gameDialog.dataset.kind = kind;
  dialogClose.textContent = confirm ? 'キャンセル' : '閉じる';
  dialogActions.replaceChildren(dialogClose, ...(confirm ? [confirm] : []));
  dialogTitle.textContent = title;
  dialogContent.replaceChildren(content);
  if (document.pointerLockElement) document.exitPointerLock();
  releaseKeys();
  hideInspect();
  setUiModal(true);
  gameDialog.showModal();
  return true;
}
// 閉じるときの close イベントは後から届くため、続けて別のダイアログを開けるよう、ここで状態を戻す
export function closeDialog() {
  if (!gameDialog.open) return;
  gameDialog.close();
  dialogKind = '';
  setUiModal(false);
}
export function onDialogClose(listener) {
  gameDialog.addEventListener('close', listener, { once: true });
}
export function dialogIcon(icon) {
  const element = createElement('i', 'fa-solid fa-' + icon);
  element.setAttribute('aria-hidden', 'true');
  return element;
}
