import { dialog, hooks, modal } from '../app.js';
import { hideInspect } from '../plugins/inspect/card.js';
import { buildState } from '../plugins/pc-build/station.js';
import { releaseKeys } from '../player/input.js';
import { radial } from './radial-menu.js';

// ==========================================
// 共通のダイアログ（metaroom の createDialog）。部室では、ほかの画面を開いている間は開かない
// ==========================================
hooks.guard('dialog:open', () => !modal.isOpen() && !photoMode && !radial.open && buildState.phase === 'none');
hooks.on('dialog:open', () => {
  releaseKeys();
  hideInspect();
});

// ダイアログは createMetaroom（app.js）が作る
export const { isDialogOpen, openDialog, closeDialog, onDialogClose, dialogIcon } = dialog;
