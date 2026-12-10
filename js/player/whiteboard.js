import { createWhiteboard, lang } from 'metaroom/plugins/whiteboard';
import { whiteboardTex } from '../../structure/room.js';
import { addLang, t } from '../core/i18n.js';
import { showToast } from '../core/util.js';
import { onDialogClose, openDialog } from './dialog.js';

// metaroom の whiteboard プラグインに、部室の板の絵とダイアログを渡す
addLang(lang);
export const { readWhiteboard, applyWhiteboard, openWhiteboard } = createWhiteboard({
  texture: whiteboardTex,
  storageKey: 'clubroom-walkthrough:whiteboard',
  openDialog,
  onDialogClose,
  showToast,
  t
});
