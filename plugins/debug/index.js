// デバッグ用のパネル（URL に ?debug または #debug を付けると有効）。共通部分は metaroom の debug.js を使用する。
//
// 登録先
//   debug-bar: パネルに加える行。値は bar(log)（要素の配列を返す）
//   debug-pick: Alt を押しながらクリックしたとき、描かれている材質を調べる物。値は root()（three.js のオブジェクト）
// パネルは最初のフレームで作る（ほかの機能が登録し終えてから）
// API: { log }
import { createDebugPanel, pickObject } from 'metaroom/debug.js';
import { DEBUG, getDebugLog, setDebugRenderer } from './log.js';

export default function debug() {
  return {
    id: 'debug',
    setup(context) {
      context.registries.define('debug-bar');
      context.registries.define('debug-pick');
      setDebugRenderer(context.renderer);
      const log = getDebugLog();
      if (!DEBUG) return { log };
      const { t, showToast } = context;
      context.hooks.filter('input:alt-click', (done, event) => {
        if (done) return done;
        for (const [, root] of context.registries.of('debug-pick').entries()) {
          const object = root();
          if (object) pickObject({ root: object, camera: context.camera, event, log, showToast, t });
        }
        return true;
      });
      let created = false;
      context.on('frame', () => {
        if (created) return;
        created = true;
        const bars = context.registries
          .of('debug-bar')
          .entries()
          .map(([, bar]) => bar(log));
        createDebugPanel({ log, t, bars });
      });
      return { log };
    }
  };
}
