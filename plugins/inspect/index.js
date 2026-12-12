// 「調べる」性質（物の inspect）。部屋の objects.json で、物に { title, text, verb?, command? } を付ける。
// command を付けると、説明を出す代わりに command レジストリのその操作を実行する（ホワイトボードの編集など）。
// 操作の候補と説明カードは player/interact.js と plugins/inspect/card.js が出す
import * as THREE from 'three';

export default function inspect() {
  return {
    id: 'inspect',
    setup(context) {
      const list = [];
      const position = new THREE.Vector3();
      context.register('object-trait', 'inspect', {
        apply({ id, value, object }) {
          object.getWorldPosition(position);
          const item = { id, ...value, x: position.x, z: position.z, wz: position.z };
          list.push(item);
          return () => list.splice(list.indexOf(item), 1);
        }
      });
      return { list };
    }
  };
}
