// 天井からの光で、家具と人の影を落とす。描画する間だけ、シーンのライトの配分を変えて影を付ける。
// 影を付けるのはプレイヤーの周りだけとし、範囲の移動で影が揺れないよう、一定の間隔で動かす
import * as THREE from 'three';

const DIRECTION = new THREE.Vector3(0.9, 5, 0.6); // 光の来る方向
const RANGE = 6; // 影を付ける範囲（中心からの距離。m）
const STEP = 0.5;
const SCAN_SECONDS = 1;
// 影がはっきり見えるよう、全体を照らす光を弱め、天井からの光を強める
const AMBIENT = 0.72;
const DIRECT = 1.9;

export function createShadows(context) {
  const { renderer, scene } = context;
  let direct = null;
  const ambient = [];
  for (const light of scene.children) {
    if (light.isDirectionalLight) direct ??= light;
    else if (light.isAmbientLight || light.isHemisphereLight) ambient.push(light);
  }
  if (!direct) return { render: (draw) => draw(), dispose() {} };

  const { shadow } = direct;
  shadow.mapSize.set(2048, 2048);
  shadow.radius = 5;
  shadow.bias = -0.0005;
  shadow.normalBias = 0.02;
  Object.assign(shadow.camera, { left: -RANGE, right: RANGE, top: RANGE, bottom: -RANGE, near: 0.5, far: 14 });
  shadow.camera.updateProjectionMatrix();

  // 影の設定を付ける。後から入るアバターなどにも付くよう、一定の時間ごとに見直す
  let scannedAt = -Infinity;
  function scan() {
    const now = performance.now() / 1000;
    if (now - scannedAt < SCAN_SECONDS) return;
    scannedAt = now;
    scene.traverse((mesh) => {
      if (!mesh.isMesh) return;
      const materials = [].concat(mesh.material);
      mesh.receiveShadow = true;
      // 画面などの光る面、半透明の面、アバターの輪郭線は影を作らない
      mesh.castShadow = materials.some((m) => !m.isMeshBasicMaterial && !m.transparent && !m.isOutline);
      // 光の側を向いた面だけで影を作り、内側を向いた天井や壁の面が部屋全体を陰にしないようにする
      for (const m of materials) if (m.isMeshLambertMaterial) m.shadowSide = THREE.FrontSide;
    });
  }

  function render(draw) {
    scan();
    const position = direct.position.clone();
    const target = direct.target.position.clone();
    const levels = [direct, ...ambient].map((light) => light.intensity);
    const { enabled, type } = renderer.shadowMap;
    const at = context.player.group.position;
    direct.target.position.set(Math.round(at.x / STEP) * STEP, 0, Math.round(at.z / STEP) * STEP);
    direct.target.updateMatrixWorld();
    direct.position.copy(direct.target.position).addScaledVector(DIRECTION, 1.5);
    direct.intensity *= DIRECT;
    for (const light of ambient) light.intensity *= AMBIENT;
    direct.castShadow = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    try {
      draw();
    } finally {
      direct.castShadow = false;
      Object.assign(renderer.shadowMap, { enabled, type });
      [direct, ...ambient].forEach((light, i) => (light.intensity = levels[i]));
      direct.position.copy(position);
      direct.target.position.copy(target);
      direct.target.updateMatrixWorld();
    }
  }
  return {
    render,
    dispose() {
      shadow.dispose();
      shadow.map = null;
    }
  };
}
