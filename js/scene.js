import * as THREE from 'three';
import { roomGroup, ROOM_Z_OFFSET } from '../room.js';
import { initAvatarLoader, browOverlays } from '../avatar-loader.js';
import { showToast } from './util.js';
import { DEBUG, debugLog } from './debug.js';
import { VIEW, updateCameraFov, viewMode } from './camera.js';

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
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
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

scene.add(roomGroup);

// リサイズ対応
window.addEventListener('resize', () => {
  updateCameraFov();
  renderer.setSize(window.innerWidth, window.innerHeight);
});

// ==========================================
// 2. プレイヤー（標準アバター＆VRM/MMD/FBX対応）
// ==========================================
export const playerGroup = new THREE.Group();
playerGroup.position.set(0.0, 0, 3.0 + ROOM_Z_OFFSET);
playerGroup.rotation.y = Math.PI; // 部屋の奥(-Z)向きでスタート
scene.add(playerGroup);

initAvatarLoader({ scene, camera, renderer, playerGroup, debugLog, DEBUG, showToast });

export let browOverlayEnabled = false; // 透け眉（前髪越しに眉毛を見せる）。既定はオフで、[B] で切り替える
export function toggleBrowOverlay() {
  browOverlayEnabled = !browOverlayEnabled;
  showToast(browOverlayEnabled ? '透け眉: オン' : '透け眉: オフ');
}
// 透け眉は顔の正面側から見ているときだけ表示する（後頭部から透けて見えないように）
export function updateBrowOverlays() {
  if (browOverlays.length === 0) return;
  const toCamX = camera.position.x - playerGroup.position.x;
  const toCamZ = camera.position.z - playerGroup.position.z;
  const front = Math.sin(playerGroup.rotation.y) * toCamX + Math.cos(playerGroup.rotation.y) * toCamZ;
  const show = front > 0.15 && viewMode !== VIEW.FIRST;
  for (const o of browOverlays) o.visible = show && browOverlayEnabled;
}
