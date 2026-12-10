import { loadPref, savePref } from 'metaroom/prefs.js';
import * as THREE from 'three';
import { entranceGroup, roomGroup, ROOM_Z_OFFSET, roomLightBarMat, roomLightSwitchMat } from '../../structure/room.js';
import { corridorGroup, adjacentRooms } from '../../structure/corridor.js';
import { initAvatarLoader } from '../avatar/avatar-loader.js';
import { DEBUG, showToast } from './util.js';
import { debugLog } from './debug-log.js';

// ==========================================
// 1. シーン・レンダラー・ライティング
// ==========================================
const container = document.getElementById('canvas-container');
export const scene = new THREE.Scene();
scene.background = new THREE.Color(0xe2e8f0);

// 近距離まで寄っても欠けないよう near を小さくし、far は部屋の大きさに合わせて精度を確保する
export const camera = new THREE.PerspectiveCamera(60, window.innerWidth / window.innerHeight, 0.02, 30);

// alpha: モニターの画面の部分だけ透明にして、後ろに置いたページ（iframe）を見せるため
export const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: 'high-performance' });
renderer.setSize(window.innerWidth, window.innerHeight);
// 画質：描画の解像度。高いほどくっきりするが、GPU の負荷が上がる
export const RENDER_QUALITIES = { low: '省電力', standard: '標準', high: '高画質' };
export let renderQuality = loadPref('render-quality', 'standard', (v) => v in RENDER_QUALITIES);
function applyRenderQuality() {
  const dpr = window.devicePixelRatio || 1;
  const ratio = { low: Math.min(dpr, 1) * 0.75, standard: Math.min(dpr, 2), high: Math.min(dpr, 3) }[renderQuality];
  renderer.setPixelRatio(ratio);
}
export function setRenderQuality(value) {
  renderQuality = value;
  savePref('render-quality', value);
  applyRenderQuality();
}
applyRenderQuality();
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
// 影を落とすオブジェクトがないため、シャドウマップの描画は行わない
renderer.shadowMap.enabled = false;
container.appendChild(renderer.domElement);

// 蛍光灯の付いた部室らしい均一で明るいライティング（天井も暗くならない設定）
const ambientLight = new THREE.AmbientLight(0xffffff, 1.35);
scene.add(ambientLight);

const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdbe2ec, 0.75);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 0.75);
dirLight.position.set(1.6, 4.8, 2.4);
scene.add(dirLight);

export let roomLightsOn = true;
export function toggleRoomLights() {
  roomLightsOn = !roomLightsOn;
  roomLightBarMat.color.setHex(roomLightsOn ? 0xffffff : 0x777b80);
  roomLightSwitchMat.color.setHex(roomLightsOn ? 0xe2e8f0 : 0x94a3b8);
}
const adjacentLights = { 7: true, 9: true };
export const emptyLightsOn = (n) => adjacentLights[n];
export function toggleEmptyLights(n) {
  adjacentLights[n] = !adjacentLights[n];
  adjacentRooms[n].barMat.color.setHex(adjacentLights[n] ? 0xffffff : 0x777b80);
  adjacentRooms[n].switchMat.color.setHex(adjacentLights[n] ? 0xe2e8f0 : 0x94a3b8);
}
export function updateRoomLighting(inCorridor, inEmptyRoom = false, roomNumber = 9) {
  const lit = inCorridor || (inEmptyRoom ? emptyLightsOn(roomNumber) : roomLightsOn);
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
