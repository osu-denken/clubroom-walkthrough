// 部室のホワイトボード。metaroom の paint プラグインで、板の絵を描けるようにする。
// 操作 whiteboard.open（command）で開く（objects.json のホワイトボードの inspect の command から呼ぶ）
import paint, { lang as paintLang } from 'metaroom/plugins/paint';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

// paint プラグインの文言に、ホワイトボードの文言を重ねる
export const lang = {
  ja_jp: { ...paintLang.ja_jp, ...ja_jp },
  en_us: { ...paintLang.en_us, ...en_us }
};

// options: texture（板に貼る CanvasTexture）・sharedKey（参加者と共有する状態のキー）
export default function whiteboard(options) {
  return {
    id: 'whiteboard',
    lang,
    setup(context) {
      const { t, dialog, showToast } = context;
      // 文言と画面の部品は context から渡す（paint は options で受け取る）
      const api = paint({
        id: 'whiteboard',
        dialogId: 'whiteboard',
        storageKey: 'clubroom-walkthrough:whiteboard',
        title: () => t('whiteboard.title'),
        openDialog: dialog.openDialog,
        onDialogClose: dialog.onDialogClose,
        showToast,
        ...options
      }).setup(context);
      context.register('command', 'whiteboard.open', () => api.open());
      return api;
    }
  };
}
