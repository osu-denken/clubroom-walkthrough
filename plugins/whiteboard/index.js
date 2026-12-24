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

// 性質 whiteboard を付けた物（板の絵は userData.texture の CanvasTexture）に、絵を描けるようにする。objects.json で
//   "whiteboard": { "shared": 共有する物の ID（既定 whiteboard.<物の ID>）, "storage": 保存先の名前（既定 whiteboard:<物の ID>） }
// と書く。操作 whiteboard.open（command）で、最後に置いたホワイトボードを開く（調べる物の command から呼ぶ）
export default function whiteboard() {
  return {
    id: 'whiteboard',
    lang,
    setup(context) {
      const { t } = context;
      const { dialog, showToast } = context.ui;
      let latest = null;
      context.register('object-trait', 'whiteboard', {
        apply({ id, value = {}, object }) {
          const { shared = `whiteboard.${id}`, storage = `whiteboard:${id}` } = value === true ? {} : value;
          // 文言と画面の部品は context から渡す（paint は options で受け取る）
          const api = paint({
            id: shared,
            dialogId: 'whiteboard',
            storageKey: storage,
            texture: object.userData.texture,
            title: () => t('whiteboard.title'),
            openDialog: dialog.openDialog,
            onDialogClose: dialog.onDialogClose,
            showToast
          }).setup(context);
          latest = api;
          return () => {
            if (latest === api) latest = null;
          };
        }
      });
      context.register('command', 'whiteboard.open', () => latest?.open());
      return { open: () => latest?.open(), current: () => latest };
    }
  };
}
