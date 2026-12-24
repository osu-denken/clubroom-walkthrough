// 廊下と隣の部屋（7・9）。壁に付いた名札や扉の配置は objects.json に書く
import { defineRoom } from 'metaroom';
import objects from './objects.json';
import { corrNorthZ, corrSouthZ, emptyRoomX, halfCorrL, halfD, halfW, modelRoomX } from '../common/layout.js';

// カメラが部屋の外へ出られる距離（壁が消える演出の範囲）
const CAMERA_MARGIN = 1.6;
// 隣の部屋（家具がなく、部室8と同じ寸法）
const emptyRoom = (id, x) =>
  defineRoom({
    id,
    bounds: { minX: x - halfW, maxX: x + halfW, minZ: -halfD, maxZ: halfD },
    camera: { margin: CAMERA_MARGIN }
  });
export const emptyRooms = [emptyRoom('room7', modelRoomX), emptyRoom('room9', emptyRoomX)];

export default defineRoom({
  id: 'corridor',
  requires: ['furniture'],
  objects,
  bounds: { minX: -halfCorrL, maxX: halfCorrL, minZ: corrNorthZ, maxZ: corrSouthZ },
  // 廊下にいる間も、カメラは部屋の奥まで引ける
  camera: { margin: CAMERA_MARGIN, bounds: { minX: -halfCorrL, maxX: halfCorrL, minZ: -halfD, maxZ: corrSouthZ } }
});
