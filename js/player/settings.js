import { autoBlinkEnabled, toggleAutoBlink } from '../avatar/avatar-loader.js';
import { faceTrackingEnabled, toggleFaceTracking } from '../avatar/face-tracking.js';
import { headLookEnabled, toggleHeadLook } from '../avatar/pose.js';
import { masterVolume, playSfx, setMasterVolume } from '../core/audio.js';
import { RENDER_QUALITIES, renderQuality, setRenderQuality } from '../core/scene.js';
import { createElement, showToast } from '../core/util.js';
import { resetCollectibles } from '../room/interact.js';
import { resetPcBuild } from '../room/pc-station.js';
import {
  browOverlayEnabled,
  firstPersonFov,
  firstPersonHandsEnabled,
  setFirstPersonFov,
  toggleBrowOverlay,
  toggleFirstPersonHands
} from './camera.js';
import { closeDialog, onDialogClose, openDialog } from './dialog.js';
import {
  TOUCH_UI_MODES,
  invertLookY,
  lookSensitivity,
  setLookSensitivity,
  setTouchUiMode,
  toggleInvertLookY,
  touchUiMode
} from './input.js';
import { confirmItemReset } from './inventory.js';
import {
  DEFAULT_BINDINGS,
  KEY_GROUPS,
  bindableKey,
  bindings,
  controls,
  keyLabel,
  resetBindings,
  setBinding
} from './key-bindings.js';

// ==========================================
// 設定画面（アクションメニューの「設定」）。左のサイドバーで項目を選び、右に内容を出す
// ==========================================

// 設定の項目。value は開くたびと変更のたびに読み直す（キー操作など、ほかの操作でも変わるため）
// type: toggle（スイッチ）、range（スライダー）、select（選択肢）。
// input.js と互いに読み込み合っているため、読み込み時ではなく開くときに作る
const sections = () => [
  {
    id: 'controls',
    label: '操作',
    icon: 'computer-mouse',
    items: [
      {
        type: 'range',
        label: '視点の感度',
        min: 0.2,
        max: 3,
        step: 0.1,
        format: (v) => v.toFixed(1) + '倍',
        value: () => lookSensitivity,
        set: setLookSensitivity
      },
      { type: 'toggle', label: '視点の上下反転', value: () => invertLookY, set: toggleInvertLookY },
      {
        type: 'select',
        label: 'タッチ操作ボタン',
        note: '「自動」では、タッチで操作しているときだけ表示する',
        options: TOUCH_UI_MODES,
        value: () => touchUiMode,
        set: setTouchUiMode
      }
    ]
  },
  {
    id: 'display',
    label: '表示',
    icon: 'display',
    items: [
      {
        type: 'select',
        label: '画質',
        note: '動作が重いときは「省電力」にする',
        options: RENDER_QUALITIES,
        value: () => renderQuality,
        set: setRenderQuality
      },
      {
        type: 'range',
        label: '1人称の視野角',
        min: 50,
        max: 90,
        step: 1,
        format: (v) => v + '°',
        value: firstPersonFov,
        set: setFirstPersonFov
      },
      { type: 'toggle', label: '1人称の手表示', value: () => firstPersonHandsEnabled, set: toggleFirstPersonHands },
      { type: 'toggle', label: '透け眉', value: () => browOverlayEnabled, set: toggleBrowOverlay }
    ]
  },
  {
    id: 'sound',
    label: 'サウンド',
    icon: 'volume-high',
    items: [
      {
        type: 'range',
        label: '音量',
        min: 0,
        max: 1,
        step: 0.05,
        format: (v) => (v === 0 ? 'ミュート' : Math.round(v * 100) + '%'),
        value: () => masterVolume,
        set: setMasterVolume,
        // 動かし終えたときに、変更後の音量で鳴らして確かめられるようにする
        commit: () => playSfx('click')
      }
    ]
  },
  {
    id: 'avatar',
    label: 'アバター',
    icon: 'user',
    items: [
      { type: 'toggle', label: '顔の向き連動', value: () => headLookEnabled, set: toggleHeadLook },
      { type: 'toggle', label: '自動まばたき', value: () => autoBlinkEnabled, set: toggleAutoBlink },
      {
        type: 'toggle',
        label: 'Webカメラ追跡',
        note: '映像は外部へ送信せず、ブラウザー内で処理する',
        value: () => faceTrackingEnabled,
        set: toggleFaceTracking
      }
    ]
  },
  { id: 'keys', label: 'キー設定', icon: 'keyboard', build: buildKeySettings },
  { id: 'data', label: 'データ', icon: 'database', build: buildDataSettings }
];
let currentSection = 'controls';

function settingText(item) {
  const text = createElement('span');
  text.append(createElement('strong', '', { textContent: item.label }));
  if (item.note) text.append(createElement('small', '', { textContent: item.note }));
  return text;
}

// 1行分の入力欄を作り、値を画面へ反映する関数を refreshers に加える
function buildSettingRow(item, refreshers) {
  const row = createElement('label');
  let control;
  if (item.type === 'toggle') {
    control = createElement('input', '', { type: 'checkbox', role: 'switch' });
    control.addEventListener('change', () => {
      item.set();
      control.checked = item.value();
    });
    refreshers.push(() => {
      control.checked = item.value();
    });
  } else if (item.type === 'select') {
    control = createElement('select');
    for (const [value, label] of Object.entries(item.options)) {
      control.append(createElement('option', '', { value, textContent: label }));
    }
    control.addEventListener('change', () => item.set(control.value));
    refreshers.push(() => {
      control.value = item.value();
    });
  } else {
    control = createElement('span');
    const input = createElement('input', '', { type: 'range', min: item.min, max: item.max, step: item.step });
    const output = createElement('output');
    const show = () => {
      output.textContent = item.format(Number(input.value));
      input.style.setProperty('--fill', ((input.value - item.min) / (item.max - item.min)) * 100 + '%');
    };
    input.addEventListener('input', () => {
      item.set(Number(input.value));
      show();
    });
    if (item.commit) input.addEventListener('change', item.commit);
    // スライダーを操作している間は、定期的な読み直しで値を戻さない
    refreshers.push(() => {
      if (document.activeElement === input) return;
      input.value = item.value();
      show();
    });
    control.append(input, output);
  }
  row.append(settingText(item), control);
  return row;
}

// 「キー設定」の内容。キーの枠を押してから、割り当てるキーを押す
function buildKeySettings() {
  const settings = document.createDocumentFragment();
  const caps = new Map();
  let waiting = null; // キーの入力を待っている操作
  const render = () => {
    for (const [action, cap] of caps) {
      const isWaiting = action === waiting;
      cap.textContent = isWaiting ? 'キーを押す…' : keyLabel(bindings[action]);
      cap.setAttribute('aria-pressed', String(isWaiting));
      // 初期設定から変えたキーは色を変える
      cap.toggleAttribute('data-changed', bindings[action] !== DEFAULT_BINDINGS[action]);
    }
  };
  const stopWaiting = () => {
    waiting = null;
    window.removeEventListener('keydown', onKey, true);
    render();
  };
  // ダイアログの Esc（閉じる）より先に受け取る
  function onKey(e) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (e.code === 'Escape') return stopWaiting();
    const key = bindableKey(e.code);
    if (!key) {
      showToast('このキーは割り当てられません（英数字・Ctrl・Shift・Alt・Space）');
      return;
    }
    const swapped = setBinding(waiting, key);
    if (swapped) showToast(`「${controls[swapped][1]}」を ${keyLabel(bindings[swapped])} に入れ替えました`);
    stopWaiting();
  }
  onDialogClose(stopWaiting);

  const grouped = new Set(KEY_GROUPS.flatMap(([, actions]) => actions));
  const rest = Object.keys(controls).filter((action) => !grouped.has(action));
  for (const [title, actions] of [...KEY_GROUPS, ['その他', rest]]) {
    if (!actions.length) continue;
    settings.append(createElement('h4', '', { textContent: title }));
    for (const action of actions) {
      const row = createElement('div');
      const label = createElement('strong', '', { textContent: controls[action][1] });
      const cap = createElement('button', 'key-bind', { type: 'button' });
      cap.setAttribute('aria-label', controls[action][1] + 'のキーを変更');
      cap.addEventListener('click', () => {
        if (waiting === action) return stopWaiting();
        if (!waiting) window.addEventListener('keydown', onKey, true);
        waiting = action;
        render();
      });
      caps.set(action, cap);
      row.append(label, cap);
      settings.append(row);
    }
  }
  const reset = createElement('button', 'btn', { type: 'button', textContent: '初期設定に戻す' });
  reset.addEventListener('click', () => {
    resetBindings();
    stopWaiting();
  });
  settings.append(
    createElement('p', '', { textContent: 'キーを押してから、割り当てるキーを押します。Escで取り消し。' }),
    reset
  );
  render();
  return settings;
}

function buildDataSettings() {
  const panel = document.createDocumentFragment();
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
    const row = createElement('div');
    const button = createElement('button', 'btn', { type: 'button', textContent: '実行' });
    button.addEventListener('click', action.run);
    row.append(settingText(action), button);
    panel.append(row);
  }
  return panel;
}

export function openSettings() {
  const layout = createElement('div', 'settings');
  const nav = createElement('nav');
  nav.setAttribute('aria-label', '設定の項目');
  const body = createElement('section');
  const refreshers = [];
  const navButtons = new Map();
  const SECTIONS = sections();

  const show = (id) => {
    const section = SECTIONS.find((s) => s.id === id) || SECTIONS[0];
    currentSection = section.id;
    for (const [sid, button] of navButtons) button.setAttribute('aria-current', String(sid === section.id));
    refreshers.length = 0;
    let content;
    if (section.items) {
      content = document.createDocumentFragment();
      for (const item of section.items) content.append(buildSettingRow(item, refreshers));
    } else {
      content = section.build();
    }
    body.replaceChildren(createElement('h3', '', { textContent: section.label }), content);
    for (const refresh of refreshers) refresh();
  };

  for (const section of SECTIONS) {
    const button = createElement('button', '', { type: 'button' });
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
