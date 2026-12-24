// デバッグ用のパネル（URL に ?debug=1 または #debug を付けると有効）。本体は metaroom の debug プラグイン。
// 記録先は、ほかのプラグインが読み込み中から使う log.js と共有する
import debugPanel from 'metaroom/plugins/debug';
import { getDebugLog, setDebugRenderer } from './log.js';

export default function debug() {
  const panel = debugPanel({ log: getDebugLog() });
  return {
    ...panel,
    id: 'debug',
    setup(context) {
      setDebugRenderer(context.render.renderer);
      return panel.setup(context);
    }
  };
}
