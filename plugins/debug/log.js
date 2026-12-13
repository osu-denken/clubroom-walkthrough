// デバッグ表示の記録（URL に ?debug または #debug を付けると有効）。metaroom の createDebugLog を使用する
import { createDebugLog } from 'metaroom/debug.js';
import { DEBUG } from '../../util.js';
import { renderer } from '../../rooms/common/player.js';

let log = null;
// scene.js と互いに読み込むため、最初に記録するときに作る
export function debugLog(kind, data) {
  log ??= createDebugLog({ enabled: DEBUG, renderer });
  log(kind, data);
}
export const getDebugLog = () => (log ??= createDebugLog({ enabled: DEBUG, renderer }));
