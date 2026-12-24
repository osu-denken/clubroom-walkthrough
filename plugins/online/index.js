// マルチプレイ。metaroom の multiplayer プラグインに、部室の画面の開閉と設定を渡して使う。
// プレイヤー・アバター・エリア・チャットとの接続は multiplayer プラグインが行う
//
// options（config/online.json）: idPrefix（PeerJS の ID の接頭辞）・nameStorageKey・sharePreferenceKey（保存先）
import multiplayer, { lang } from 'metaroom/plugins/multiplayer';

export default function online({ idPrefix, nameStorageKey, sharePreferenceKey } = {}) {
  return {
    id: 'online',
    lang,
    requires: ['player'],
    setup(context) {
      const { modal } = context.ui;
      context.use(
        multiplayer({
          ui: {
            isOpen: () => modal.isOpen('multiplayer'),
            open: () => modal.open('multiplayer'),
            close: () => modal.close('multiplayer')
          },
          toolbar: document.querySelector('.toolbar'),
          idPrefix,
          nameStorageKey,
          sharePreferenceKey
        })
      );
      return {};
    }
  };
}
