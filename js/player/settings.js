import { autoBlinkEnabled, toggleAutoBlink } from '../avatar/avatar-loader.js';
import { faceTrackingEnabled, toggleFaceTracking } from '../avatar/face-tracking.js';
import { headLookEnabled, toggleHeadLook } from '../avatar/pose.js';
import { masterVolume, playSfx, setMasterVolume } from '../core/audio.js';
import { RENDER_QUALITIES, renderQuality, setRenderQuality } from '../core/scene.js';
import { buildKeyBindingEditor, buildSettingRow, createSettings } from 'metaroom';
import { t } from '../core/i18n.js';
import { host as pluginHost } from '../core/plugin-host.js';
import { showToast } from '../core/util.js';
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
// 「キー設定」の内容（metaroom の buildKeyBindingEditor に部室の操作一覧を渡す）
function buildKeySettings() {
  return buildKeyBindingEditor({
    keyBindings: { bindings, setBinding, resetBindings },
    defaults: DEFAULT_BINDINGS,
    groups: KEY_GROUPS,
    labels: Object.fromEntries(Object.entries(controls).map(([action, [, label]]) => [action, label])),
    keyLabel,
    bindableKey,
    onDialogClose,
    showToast,
    t
  });
}

function buildDataSettings() {
  const panel = document.createDocumentFragment();
  const actions = [
    {
      label: 'アイテムをリセット',
      // 確認のダイアログを開くため、先に設定画面を閉じる
      run: () => {
        closeDialog();
        resetCollectibles(confirmItemReset);
      }
    },
    {
      label: 'PCを分解する',
      run: () => {
        closeDialog();
        void resetPcBuild();
      }
    }
  ];
  for (const action of actions) panel.append(buildSettingRow({ type: 'button', button: '実行', ...action }, []));
  return panel;
}

// プラグインが settings.addSection で加えた節は、データの前に並べる
const settings = createSettings({
  sections: () => {
    const list = sections();
    return [...list.slice(0, -1), ...pluginHost.settings.list(), list.at(-1)];
  },
  openDialog: (...args) => openDialog(...args),
  onDialogClose: (fn) => onDialogClose(fn),
  t
});
export function openSettings() {
  settings.open();
}
