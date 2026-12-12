import * as THREE from 'three';
import { entranceGroup, roomGroup, ROOM_Z_OFFSET } from '../../rooms/room8/structure.js';
import { corridorGroup } from '../../rooms/corridor/structure.js';
import { adjacentRooms } from '../../rooms/common/adjacent-rooms.js';
import { initAvatarLoader } from '../avatar/avatar-loader.js';
import { DEBUG, showToast } from './util.js';
import { debugLog } from './debug-log.js';

// ==========================================
// 1. シーン・レンダラー・ライティング
// ==========================================
// シーン・カメラ・レンダラーは createMetaroom（app.js）が作る
export { scene, camera, renderer } from '../../app.js';
import { app, camera, scene, renderer } from '../../app.js';
scene.background = new THREE.Color(0xe2e8f0);
// 画質：描画の解像度（metaroom の createRenderQuality）
export const RENDER_QUALITIES = { low: '省電力', standard: '標準', high: '高画質' };
const quality = app.quality;
export let renderQuality = quality.state.quality;
export function setRenderQuality(value) {
  quality.set(value);
  renderQuality = value;
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
// 影を落とすオブジェクトがないため、シャドウマップの描画は行わない
renderer.shadowMap.enabled = false;

// 蛍光灯の付いた部室らしい均一で明るいライティング（天井も暗くならない設定）
const ambientLight = new THREE.AmbientLight(0xffffff, 1.35);
scene.add(ambientLight);

const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdbe2ec, 0.75);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 0.75);
dirLight.position.set(1.6, 4.8, 2.4);
scene.add(dirLight);

// 部屋の明るさ。照明のスイッチの状態は plugins/lights が持つ
export function updateRoomLighting(lit) {
  ambientLight.intensity = lit ? 1.35 : 0.22;
  hemiLight.intensity = lit ? 0.75 : 0.18;
  dirLight.intensity = lit ? 0.75 : 0.08;
}

export const roomArea = new THREE.Group();
roomArea.add(roomGroup);
corridorGroup.visible = false;
for (const room of Object.values(adjacentRooms)) {
  room.group.visible = false;
  scene.add(room.group);
}
scene.add(roomArea, entranceGroup, corridorGroup);

// ==========================================
// 2. プレイヤー（標準アバター＆VRM/MMD/FBX対応）
// ==========================================
export const playerGroup = new THREE.Group();
playerGroup.position.set(0.0, 0, 3.0 + ROOM_Z_OFFSET);
playerGroup.rotation.y = Math.PI; // 部屋の奥(-Z)向きでスタート
scene.add(playerGroup);
// x と wz（ワールド座標の Z）を持つ物と、プレイヤーとの水平距離
export const distToPlayer = (target) =>
  Math.hypot(target.x - playerGroup.position.x, target.wz - playerGroup.position.z);

initAvatarLoader({ scene, camera, renderer, playerGroup, debugLog, DEBUG, showToast });
