// 部室のホワイトボード。metaroom の paint プラグインで、板の絵を描けるようにする
import paint from 'metaroom/plugins/paint';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

// options: texture（板に貼る CanvasTexture）・openDialog・onDialogClose・showToast・t・sharedKey
export default function whiteboard({ t, ...options }) {
  return paint({
    id: 'whiteboard',
    dialogId: 'whiteboard',
    storageKey: 'clubroom-walkthrough:whiteboard',
    title: () => t('whiteboard.title'),
    t,
    ...options
  });
}
