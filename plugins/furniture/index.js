// 部室の家具の種類（見た目の作り方と、既定の性質）。配置は rooms/ で行う
import * as THREE from 'three';
import { addBox } from '../../rooms/common/geometry.js';
import { FURNITURE_TYPES } from './types.js';

// キャスター付きのオフィスチェア。params: { backColor, jacket }（jacket で背もたれにジャケットを掛ける）
function officeChair({ backColor = 0x1e293b, jacket = false }) {
  const g = new THREE.Group();
  addBox(0.44, 0.03, 0.44, 0x111827, 0, 0.02, 0, g);
  addBox(0.05, 0.4, 0.05, 0x111827, 0, 0.22, 0, g);
  // 前縁（ローカル -X）を引き、座ったときにすねが座面を通らないようにする。
  addBox(0.4, 0.06, 0.46, 0x1f2937, 0.04, 0.44, 0, g);
  addBox(0.06, 0.48, 0.44, backColor, 0.22, 0.72, 0, g);
  if (jacket) {
    const mat = new THREE.MeshLambertMaterial({ color: 0x505f37 });
    addBox(0.09, 0.45, 0.41, mat, 0.26, 0.74, 0, g);
    addBox(0.11, 0.055, 0.43, mat, 0.23, 0.96, 0, g);
    for (const z of [-0.22, 0.22]) {
      const sleeve = addBox(0.085, 0.39, 0.09, mat, 0.25, 0.7, z, g);
      sleeve.rotation.x = -Math.sign(z) * 0.19;
    }
  }
  return g;
}

// 白いフレームに水色の座面のパイプ椅子（ローカル -Z が前）
function pipeChair() {
  const g = new THREE.Group();
  const legMat = 0x94a3b8;
  for (const [lx, lz] of [
    [-0.18, -0.18],
    [0.18, -0.18],
    [-0.18, 0.18],
    [0.18, 0.18]
  ])
    addBox(0.025, 0.43, 0.025, legMat, lx, 0.215, lz, g);
  addBox(0.42, 0.035, 0.4, 0x38bdf8, 0, 0.44, 0, g);
  addBox(0.025, 0.36, 0.025, legMat, -0.17, 0.62, 0.18, g);
  addBox(0.025, 0.36, 0.025, legMat, 0.17, 0.62, 0.18, g);
  addBox(0.4, 0.24, 0.03, 0xf8fafc, 0, 0.72, 0.19, g);
  return g;
}

const chairMovable = { radius: 0.34, gripHeight: 0.44, gripWidth: 0.21, lift: 0.32 };

export default function furniture() {
  return {
    id: 'furniture',
    setup(context) {
      context.register('object-type', 'office-chair', {
        create: officeChair,
        traits: { seat: { height: 0.47, face: -90 }, movable: chairMovable }
      });
      context.register('object-type', 'pipe-chair', {
        create: pipeChair,
        // 机に入り込まないよう、座る人の背中側（通路側）から近づく
        traits: { seat: { height: 0.4575, face: 180, approach: 0 }, movable: chairMovable }
      });
      // 机・棚・冷蔵庫などの什器（types.js）
      for (const [name, type] of Object.entries(FURNITURE_TYPES)) context.register('object-type', name, type);
    }
  };
}
