// 部室のアプリの土台（metaroom の createMetaroom）。言語・プラグインのホスト・描画・画面の枠・通知・ダイアログ・キー操作を作る。
// ほかのモジュールが画面の要素を探す前に作るため、script.js の最初に読み込む
import { createMetaroom, loadPlugins } from 'metaroom';
import plugins from 'virtual:metaroom-plugins';
import avatarCustomize, { lang as avatarCustomizeLang } from 'metaroom/plugins/avatar-customize';
import avatarExportForVrc, { lang as avatarExportForVrcLang } from 'metaroom/plugins/avatar-export-for-vrc';
import emoteCustomize, { lang as emoteCustomizeLang } from 'metaroom/plugins/emote-customize';
import emotes, { lang as emoteLang } from 'metaroom/plugins/emotes';
import expressionCustomize, { lang as expressionCustomizeLang } from 'metaroom/plugins/expression-customize';
import gamepad from 'metaroom/plugins/gamepad';
import { lang as gamepadLang } from 'metaroom/plugins/gamepad/lang/index.js';
import menu from 'metaroom/plugins/menu';
import vr, { lang as vrLang } from 'metaroom/plugins/vr';
import worldLink, { lang as worldLinkLang } from 'metaroom/plugins/world-link';
import { loadPref, savePref } from 'metaroom/prefs.js';
import { registerPwa } from 'metaroom/pwa/register.js';
import achievements from 'metaroom/plugins/achievements';
import audio from 'metaroom/plugins/audio';
import chat, { lang as chatLang } from 'metaroom/plugins/chat';
import shaderStyles from 'metaroom/plugins/shaders';
import assets, { shaders } from 'virtual:metaroom-assets';

const template = (id) => document.getElementById(id).content.cloneNode(true);
export const app = createMetaroom({
  title: '電研部室',
  assets,
  shaders,
  // 照明は部室が持つ（rooms/common/scene.js）
  lighting: false,
  help: template('help-content'),
  // ポインターロック中（視点の操作中）は上部のバーを出さない
  autoHide: () => !document.pointerLockElement,
  // キーの割り当ては、これまでと同じ key-bindings に保存する
  keys: {
    load: () => loadPref('key-bindings', {}, (v) => v !== null && !Array.isArray(v)),
    save: (value) => savePref('key-bindings', value)
  }
});
export const {
  t,
  addLang,
  translator,
  host,
  hooks,
  frame,
  scene,
  camera,
  renderer,
  showToast,
  dialog,
  modal,
  controls
} = app;
// ほかの画面（モニター・選択画面など）を開いている間は、ダイアログを開かない
hooks.guard('dialog:open', () => !modal.isOpen());
frame.toolbar.append(template('toolbar-items'));
frame.addButton({
  area: 'toolbarEnd',
  id: 'btn-settings',
  icon: 'gear',
  label: t('metaroom.settings.title'),
  onClick: () => app.settings.open()
});
frame.addButton({
  area: 'toolbarEnd',
  id: 'btn-toggle-help',
  label: '操作',
  shortcut: 'help',
  onClick: () => frame.toggleHelp()
});
// 画面中央の下寄り：近くで実行できる操作（調べる・拾う・座る）と「立つ」
frame.addButton({ area: 'action', id: 'btn-sit', className: 'hidden' });
frame.addButton({ area: 'action', id: 'btn-sit-sub', className: 'hidden' });
// 右下：メニュー・写真モード・視点切替
frame.addButton({
  area: 'view',
  id: 'btn-action-menu',
  label: 'メニュー',
  shortcut: 'menu',
  shortcutLabel: 'アクションメニュー'
});
frame.addButton({ area: 'view', id: 'btn-photo', label: '写真', shortcut: 'photo', shortcutLabel: '写真モード' });
frame.addButton({
  area: 'view',
  id: 'btn-view',
  label: '視点：3人称',
  shortcut: 'cycleView',
  shortcutLabel: '視点切替'
});

// config/<id>.json に置いた、プラグインの設定の上書き。ビルド時に読み込む
const configFiles = import.meta.glob('./config/*.json', { eager: true, import: 'default' });
export function pluginConfig(id) {
  return configFiles[`./config/${id}.json`] || {};
}

// アプリとしてのインストールとオフライン表示（metaroom の Service Worker を使用する）。キャッシュの名前は以前の版と同じにする
registerPwa({ name: 'clubroom-walkthrough' });

// 効果音（metaroom の audio プラグイン）。音は各プラグインの assets/ に置き、音ごとの音量は config/audio.json で決める
host.use(audio(pluginConfig('audio')));
// 部屋の中で鳴る効果音。at（{ x, y, z }）の位置の音として、参加者の画面でも鳴らす
export const playSfxAt = (name, at, options = {}) => host.plugins.get('audio').playSfx(name, { ...options, at });
// 自分の画面だけで鳴らす効果音。spatial（{ gain, pan }）で音量と左右を変える
export const playSfx = (name, delay = 0, spatial) =>
  host.plugins.get('audio').playSfx(name, { delay, spatial, share: false });

// 実績（アイテムの全回収と、自作PCの初回起動）。通知の表示は metaroom の achievements プラグインが行う
host.use(
  achievements({ onShow: ({ icon }) => playSfx('achievements/achievement', icon === 'computer' ? 0.63 : 0.025) })
);
// チャット。送信した発言はフック chat:send で multiplayer プラグインに渡る
addLang(chatLang);
host.use(chat({ config: pluginConfig('chat'), t, toolbar: document.querySelector('.toolbar') }));

// アクションメニューの入口（右下の「メニュー」ボタンと R キー、「設定」「操作ガイド」の項目。metaroom の menu プラグイン）
host.use(menu());

// エモートの一覧（metaroom の emotes プラグイン。config/emotes.json で選べる）。
// ほかのプラグインも context.register('emote', id, 定義) でエモートを追加できる
addLang(emoteLang);
host.use(emotes({ config: pluginConfig('emotes') }));

// 見た目（シェーダー）の切り替え（metaroom の shaders プラグイン）。物の素材に手を加えるため、物を置くプラグインより先に使う
host.use(shaderStyles(pluginConfig('shaders')));

// plugins/ のプラグイン。読み込む物と順番はビルド時に決まる（vite.config.js の metaroomPlugins）。
// 設定は config/<名前>.json で渡す
loadPlugins(host, plugins, {
  // player は createPlayer に渡す app を必要とする
  config: Object.fromEntries(
    plugins.map(({ name }) => [name, name === 'player' ? { ...pluginConfig(name), app } : pluginConfig(name)])
  )
});

// 標準アバターのカスタマイズ（metaroom の avatar-customize プラグイン）
addLang(avatarCustomizeLang);
host.use(avatarCustomize({ player: host.plugins.get('player') }));
// 表情とエモートのカスタマイズ（metaroom の expression-customize・emote-customize プラグイン）
addLang(expressionCustomizeLang);
addLang(emoteCustomizeLang);
host.use(expressionCustomize({ player: host.plugins.get('player') }));
host.use(emoteCustomize({ player: host.plugins.get('player') }));
// VRChat向けの書き出し（metaroom の avatar-export-for-vrc プラグイン）
addLang(avatarExportForVrcLang);
host.use(avatarExportForVrc({ player: host.plugins.get('player') }));

// ほかのワールドから移ってきたときに、URL に付いた値を外す（metaroom の world-link プラグイン）
addLang(worldLinkLang);
host.use(worldLink({ player: host.plugins.get('player') }));

// ゲームコントローラーと VR（metaroom の gamepad・vr プラグイン）。ボタンの操作・走る・VR のカメラはプラグインが扱う
addLang(gamepadLang);
addLang(vrLang);
host.use(gamepad());
host.use(
  vr({
    renderer: app.renderer,
    camera: app.camera,
    scene: app.scene,
    follow: () => {
      const player = host.plugins.get('player');
      return { position: player.group.position, yaw: player.view.state.yaw };
    }
  })
);
