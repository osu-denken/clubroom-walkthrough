import { lang as paintLang } from 'metaroom/plugins/paint';
import whiteboard, { lang } from '../../plugins/whiteboard/index.js';
import { whiteboardTex } from '../../rooms/room8/structure.js';
import { addLang, t } from '../core/i18n.js';
import { host as pluginHost } from '../core/plugin-host.js';
import { showToast } from '../core/util.js';
import { onDialogClose, openDialog } from './dialog.js';

// 部室のホワイトボード（plugins/whiteboard）を登録する。絵は参加者と共有する
addLang(paintLang);
addLang(lang);
pluginHost.use(
  whiteboard({ texture: whiteboardTex, openDialog, onDialogClose, showToast, t, sharedKey: 'room.8.whiteboard' })
);
export const {
  read: readWhiteboard,
  apply: applyWhiteboard,
  open: openWhiteboard
} = pluginHost.plugins.get('whiteboard');
// objects.json のホワイトボード（inspect の command）から開く
pluginHost.registries.register('command', 'whiteboard.open', () => openWhiteboard());
