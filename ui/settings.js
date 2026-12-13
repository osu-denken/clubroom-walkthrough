// 設定画面（アクションメニューの「設定」）。画質・キー設定は createMetaroom、表示・アバターは createPlayer、
// サウンドは audio プラグインが加える。ここでは部室の「データ」の節を加える
import { buildSettingRow } from 'metaroom';
import { app, host } from '../app.js';
import { resetCollectibles } from '../plugins/collect/collect.js';
import { resetPcBuild } from '../plugins/pc-build/station.js';
import { confirmItemReset } from '../plugins/collect/inventory.js';
import { closeDialog } from './dialog.js';

host.settings.add({
  id: 'data',
  order: 100,
  label: 'データ',
  icon: 'database',
  build: () => {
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
});

export const openSettings = () => app.settings.open();
