import { createWhiteboard, lang } from 'metaroom/plugins/whiteboard';
import { whiteboardTex } from '../../structure/room.js';
import { addLang, t } from '../core/i18n.js';
import { host as pluginHost } from '../core/plugin-host.js';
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

// ホワイトボードの絵を参加者と共有する（PNG の data URL、512 KiB まで）
pluginHost.shared.define('room.8.whiteboard', {
  read: readWhiteboard,
  apply: applyWhiteboard,
  validate: (value) =>
    typeof value === 'string' && value.length <= 524288 && /^data:image\/png;base64,[A-Za-z0-9+/]+={0,2}$/.test(value)
});
