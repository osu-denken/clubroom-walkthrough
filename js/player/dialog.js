import { createDialog } from 'metaroom';
import { t } from '../core/i18n.js';
import { hooks } from '../core/plugin-host.js';
import { hideInspect, setUiModal, uiModal } from '../room/interact.js';
import { buildState } from '../room/pc-station.js';
import { releaseKeys } from './input.js';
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

export const { isDialogOpen, openDialog, closeDialog, onDialogClose, dialogIcon } = createDialog({ t, hooks });
