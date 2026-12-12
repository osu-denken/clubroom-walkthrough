import { dialog, hooks } from '../app.js';
import { hideInspect, setUiModal, uiModal } from '../player/interact.js';
import { buildState } from '../plugins/pc-build/station.js';
import { releaseKeys } from '../player/input.js';
import { radial } from './radial-menu.js';

// ==========================================
// 共通のダイアログ（metaroom の createDialog）。部室では、ほかの画面を開いている間は開かない
// ==========================================
hooks.guard('dialog:open', () => !uiModal && !radial.open && buildState.phase === 'none');
hooks.on('dialog:open', () => {
  releaseKeys();
  hideInspect();
  setUiModal(true);
});
hooks.on('dialog:close', () => setUiModal(false));

// ダイアログは createMetaroom（app.js）が作る
export const { isDialogOpen, openDialog, closeDialog, onDialogClose, dialogIcon } = dialog;
