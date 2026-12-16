// 部屋の表示。ライティングと、各エリアの three.js のグループをシーンに置く。
// シーン・カメラ・レンダラーは createMetaroom（app.js）が、プレイヤーは player プラグイン（plugins/player）が作る
import * as THREE from 'three';
import { entranceGroup, roomGroup } from '../room8/structure.js';
import { corridorGroup } from '../corridor/structure.js';
import { adjacentRooms } from './adjacent-rooms.js';
import { player } from '../../plugins/player/index.js';
import { renderer, scene } from '../../app.js';

scene.background = new THREE.Color(0xe2e8f0);
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
// 影を落とすオブジェクトがないため、シャドウマップの描画は行わない
renderer.shadowMap.enabled = false;

// 蛍光灯の付いた部室らしい均一で明るいライティング（天井も暗くならない設定）
const ambientLight = new THREE.AmbientLight(0xffffff, 1.35);
const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdbe2ec, 0.75);
const dirLight = new THREE.DirectionalLight(0xffffff, 0.75);
dirLight.position.set(1.6, 4.8, 2.4);
scene.add(ambientLight, hemiLight, dirLight);

// 部屋の明るさ。照明のスイッチの状態は plugins/lights が持つ
export function updateRoomLighting(lit) {
  ambientLight.intensity = lit ? 1.35 : 0.22;
  hemiLight.intensity = lit ? 0.75 : 0.18;
  dirLight.intensity = lit ? 0.75 : 0.08;
}

const roomArea = new THREE.Group();
roomArea.add(roomGroup);
corridorGroup.visible = false;
for (const room of Object.values(adjacentRooms)) {
  room.group.visible = false;
  scene.add(room.group, room.entrance);
}
scene.add(roomArea, entranceGroup, corridorGroup);

// 各エリアの three.js のグループ。今いるエリアと移る先のエリアだけを表示する（開いたドア越しに見せる分は script.js の area:visible）
for (const [id, group] of [
  ['room8', roomArea],
  ['corridor', corridorGroup],
  ...Object.entries(adjacentRooms).map(([n, room]) => [`room${n}`, room.group])
])
  player.areas.get(id).group = group;
