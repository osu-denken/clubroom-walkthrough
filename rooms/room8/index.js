// 部室（8）。置いてある物の配置と性質は objects.json に書く
import { defineRoom } from 'metaroom';
import objects from './objects.json';
import { halfD, halfW } from '../common/layout.js';
import { objects as placed } from './structure.js';

// カメラが部屋の外へ出られる距離（壁が消える演出の範囲）
const CAMERA_MARGIN = 1.6;

export default defineRoom({
  id: 'room8',
  requires: ['furniture', 'inspect'],
  objects,
  areas: {
    room8: {
      bounds: { minX: -halfW, maxX: halfW, minZ: -halfD, maxZ: halfD },
      camera: { margin: CAMERA_MARGIN },
      // 大型の什器（objects.json で collider を付けた物）。机などには乗れる
      colliders: () => placed.colliders,
      supports: () => placed.colliders
    }
  }
});
