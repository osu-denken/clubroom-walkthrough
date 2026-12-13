import { lang as paintLang } from 'metaroom/plugins/paint';
import whiteboard, { lang } from './index.js';
import { whiteboardTex } from '../../rooms/room8/structure.js';
import { addLang, t } from '../../app.js';
import { host as pluginHost } from '../../app.js';
import { showToast } from '../../util.js';
import { dialog } from '../../app.js';

const { onDialogClose, openDialog } = dialog;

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
