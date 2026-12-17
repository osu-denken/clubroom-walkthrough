// 天井からの光で、家具と人の影を落とす。描画する間だけ、シーンのライトの配分を変えて影を付ける。
// 影を付けるのはプレイヤーの周りだけとし、範囲の移動で影の縁が揺れないよう、影の画像の 1 画素ずつ動かす
import * as THREE from 'three';

const DIRECTION = new THREE.Vector3(0.9, 5, 0.6).normalize(); // 光の来る方向
const DISTANCE = 7.7; // 範囲の中心から光源までの距離（m）
const RANGE = 6; // 影を付ける範囲（中心からの距離。m）
const SCAN_SECONDS = 1;
const MIN_RADIUS = 0.06; // これより小さい部品は影を作らない（PC パーツの細かい部品など。影がほぼ見えず、描画の回数だけが増えるため）

// options
//   ambient・direct: 全体を照らす光と、天井からの光に掛ける値。差を付けるほど影がはっきりする
//   size: 影の画像の大きさ / blur: 影の縁のぼかし
export function createShadows(context, { ambient: ambientScale, direct: directScale, size, blur }) {
  const { renderer, scene } = context;
  let direct = null;
  const ambient = [];
  for (const light of scene.children) {
    if (light.isDirectionalLight) direct ??= light;
    else if (light.isAmbientLight || light.isHemisphereLight) ambient.push(light);
  }
  if (!direct) return { render: (draw) => draw(), dispose() {} };

  const { shadow } = direct;
  shadow.mapSize.set(size, size);
  shadow.radius = blur;
  shadow.bias = -0.0005;
  // 影の画像の 1 画素の大きさ（m）。粗いほど、光とほぼ平行な面に縞が出やすいため、判定をずらす量を増やす
  const texel = (RANGE * 2) / size;
  shadow.normalBias = texel * 4;
  Object.assign(shadow.camera, { left: -RANGE, right: RANGE, top: RANGE, bottom: -RANGE, near: 0.5, far: 14 });
  shadow.camera.updateProjectionMatrix();

  // 影の設定を付ける。後から入るアバターなどにも付くよう、一定の時間ごとに、新しい物と素材の変わった物を調べる
  let scannedAt = -Infinity;
  const scanned = new WeakMap(); // メッシュ → 調べたときの素材
  const isLarge = (mesh) => {
    if (mesh.isSkinnedMesh) return true;
    if (!mesh.geometry.boundingSphere) mesh.geometry.computeBoundingSphere();
    return mesh.geometry.boundingSphere.radius * mesh.matrixWorld.getMaxScaleOnAxis() >= MIN_RADIUS;
  };
  // 画面などの光る面、半透明の面、アバターの輪郭線、userData.castShadow が false の素材（天井や壁）は影を作らない
  const casts = (m) => !m.isMeshBasicMaterial && !m.transparent && !m.isOutline && m.userData.castShadow !== false;
  function prepare(mesh) {
    if (!mesh.isMesh || scanned.get(mesh) === mesh.material) return;
    scanned.set(mesh, mesh.material);
    const materials = [].concat(mesh.material);
    mesh.receiveShadow = true;
    mesh.castShadow = materials.some(casts) && isLarge(mesh);
    // 光の側を向いた面だけで影を作り、内側を向いた天井や壁の面が部屋全体を陰にしないようにする
    for (const m of materials) if (m.isMeshLambertMaterial) m.shadowSide = THREE.FrontSide;
  }
  function scan() {
    const now = performance.now() / 1000;
    if (now - scannedAt < SCAN_SECONDS) return;
    scannedAt = now;
    scene.traverse(prepare);
  }

  // 影の画像の横・縦の向き（影のカメラの向きと同じ）
  const right = new THREE.Vector3(0, 1, 0).cross(DIRECTION).normalize();
  const up = DIRECTION.clone().cross(right);
  const snap = (v) => Math.round(v / texel) * texel;
  // プレイヤーの位置を、影の画像の画素に合わせた範囲の中心にする
  function center(out, { x, z }) {
    const across = snap(x * right.x + z * right.z);
    const along = snap(x * up.x + z * up.z);
    const depth = x * DIRECTION.x + z * DIRECTION.z;
    return out.set(0, 0, 0).addScaledVector(right, across).addScaledVector(up, along).addScaledVector(DIRECTION, depth);
  }

  const lights = [direct, ...ambient];
  const levels = [];
  const position = new THREE.Vector3();
  const target = new THREE.Vector3();
  function render(draw) {
    scan();
    position.copy(direct.position);
    target.copy(direct.target.position);
    for (let i = 0; i < lights.length; i++) levels[i] = lights[i].intensity;
    const { enabled, type } = renderer.shadowMap;
    center(direct.target.position, context.player.group.position);
    direct.target.updateMatrixWorld();
    direct.position.copy(direct.target.position).addScaledVector(DIRECTION, DISTANCE);
    direct.intensity *= directScale;
    for (const light of ambient) light.intensity *= ambientScale;
    direct.castShadow = true;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFShadowMap;
    try {
      draw();
    } finally {
      direct.castShadow = false;
      renderer.shadowMap.enabled = enabled;
      renderer.shadowMap.type = type;
      for (let i = 0; i < lights.length; i++) lights[i].intensity = levels[i];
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
