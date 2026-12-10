import { autoBlinkEnabled, toggleAutoBlink } from '../avatar/avatar-loader.js';
import { faceTrackingEnabled, toggleFaceTracking } from '../avatar/face-tracking.js';
import { headLookEnabled, toggleHeadLook } from '../avatar/pose.js';
import { createElement } from '../core/util.js';
import { resetCollectibles } from '../room/interact.js';
import { resetPcBuild } from '../room/pc-station.js';
import { browOverlayEnabled, firstPersonHandsEnabled, toggleBrowOverlay, toggleFirstPersonHands } from './camera.js';
import {
  buildKeySettings,
  closeDialog,
  confirmItemReset,
  onDialogClose,
  openDialog,
  toggleTouchUi,
  touchUiVisible
} from './input.js';

// ==========================================
// 設定画面（アクションメニューの「設定」）。左のサイドバーで項目を選び、右に内容を出す
// ==========================================

// 切り替える設定。value は開くたびと変更のたびに読み直す（ほかの操作でも変わるため）
const SECTIONS = [
  {
    id: 'display',
    label: '表示',
    icon: 'display',
    toggles: [
      { label: '一人称の手表示', value: () => firstPersonHandsEnabled, toggle: toggleFirstPersonHands },
      { label: '透け眉', value: () => browOverlayEnabled, toggle: toggleBrowOverlay },
      {
        label: 'タッチ操作ボタン',
        note: '既定では、タッチで操作しているときだけ表示する',
        value: () => touchUiVisible,
        toggle: toggleTouchUi
      }
    ]
  },
  {
    id: 'avatar',
    label: 'アバター',
    icon: 'user',
    toggles: [
      { label: '顔の向き連動', value: () => headLookEnabled, toggle: toggleHeadLook },
      { label: '自動まばたき', value: () => autoBlinkEnabled, toggle: toggleAutoBlink },
      {
        label: 'Webカメラ追跡',
        note: '映像は外部へ送信せず、ブラウザー内で処理する',
        value: () => faceTrackingEnabled,
        toggle: toggleFaceTracking
      }
    ]
  },
  { id: 'keys', label: 'キー設定', icon: 'keyboard', build: buildKeySettings },
  { id: 'data', label: 'データ', icon: 'database', build: buildDataSettings }
];
let currentSection = SECTIONS[0].id;

function buildToggles(section, refreshers) {
  const list = createElement('div', 'settings-toggles');
  for (const item of section.toggles) {
    const row = createElement('label', 'settings-toggle');
    const text = createElement('span', 'settings-toggle-text');
    text.append(createElement('span', 'settings-toggle-label', { textContent: item.label }));
    if (item.note) text.append(createElement('span', 'settings-note', { textContent: item.note }));
    const input = createElement('input', '', { type: 'checkbox', role: 'switch' });
    input.addEventListener('change', () => {
      item.toggle();
      input.checked = item.value();
    });
    refreshers.push(() => {
      input.checked = item.value();
    });
    row.append(text, input);
    list.append(row);
  }
  return list;
}

function buildDataSettings() {
  const panel = createElement('div', 'settings-actions');
  const actions = [
    {
      label: 'アイテムをリセット',
      note: '拾ったアイテムを元の場所に戻す（取り付け済みのパーツを除く）',
      // 確認のダイアログを開くため、先に設定画面を閉じる
      run: () => {
        closeDialog();
        resetCollectibles(confirmItemReset);
      }
    },
    {
      label: 'PCを分解する',
      note: '取り付けたパーツを外す',
      run: () => {
        closeDialog();
        void resetPcBuild();
      }
    }
  ];
  for (const action of actions) {
    const row = createElement('div', 'settings-action');
    const text = createElement('span', 'settings-toggle-text');
    text.append(
      createElement('span', 'settings-toggle-label', { textContent: action.label }),
      createElement('span', 'settings-note', { textContent: action.note })
    );
    const button = createElement('button', 'btn', { type: 'button', textContent: '実行' });
    button.addEventListener('click', action.run);
    row.append(text, button);
    panel.append(row);
  }
  return panel;
}

export function openSettings() {
  const layout = createElement('div', 'settings-layout');
  const nav = createElement('nav', 'settings-nav');
  nav.setAttribute('aria-label', '設定の項目');
  const body = createElement('div', 'settings-body');
  const refreshers = [];
  const navButtons = new Map();

  const show = (id) => {
    const section = SECTIONS.find((s) => s.id === id) || SECTIONS[0];
    currentSection = section.id;
    for (const [sid, button] of navButtons) button.setAttribute('aria-current', String(sid === section.id));
    refreshers.length = 0;
    const content = section.toggles ? buildToggles(section, refreshers) : section.build();
    body.replaceChildren(createElement('h3', 'settings-heading', { textContent: section.label }), content);
    for (const refresh of refreshers) refresh();
  };

  for (const section of SECTIONS) {
    const button = createElement('button', 'settings-nav-item', { type: 'button' });
    const icon = createElement('i', 'fa-solid fa-' + section.icon);
    icon.setAttribute('aria-hidden', 'true');
    button.append(icon, createElement('span', '', { textContent: section.label }));
    button.addEventListener('click', () => show(section.id));
    navButtons.set(section.id, button);
    nav.append(button);
  }
  layout.append(nav, body);
  show(currentSection);

  // Webカメラ追跡のように、切り替えが後から反映される設定に追従する
  const timer = setInterval(() => {
    for (const refresh of refreshers) refresh();
  }, 500);
  if (openDialog('settings', '設定', layout)) onDialogClose(() => clearInterval(timer));
  else clearInterval(timer);
}
