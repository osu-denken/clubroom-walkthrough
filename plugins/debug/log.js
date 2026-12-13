// デバッグ表示の記録（URL に ?debug または #debug を付けると有効）。metaroom の createDebugLog を使用する
import { createDebugLog } from 'metaroom/debug.js';

// デバッグ表示（URL に ?debug または #debug を付けると有効）
export const DEBUG = new URLSearchParams(location.search).has('debug') || location.hash === '#debug';

// 描画の情報は、debug プラグインの setup で渡す renderer から読む
let renderer = null;
export const setDebugRenderer = (value) => (renderer = value);
let log = null;
export const getDebugLog = () => (log ??= createDebugLog({ enabled: DEBUG, renderer: () => renderer }));
export const debugLog = (kind, data) => getDebugLog()(kind, data);
