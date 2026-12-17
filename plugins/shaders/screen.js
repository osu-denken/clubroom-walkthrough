// 画面全体に 1 枚の板を描き、断片シェーダーを通す
import * as THREE from 'three';

export const SCREEN_VERTEX = `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
// 板に使う素材の設定
export const SCREEN_MATERIAL = { depthTest: false, depthWrite: false, blending: THREE.NoBlending };

// 描画した画像を受け取るレンダーターゲット
export const createTarget = (options) =>
  new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...options });
// シーンを描くレンダーターゲット。奥行きも読み取れる
export const createSceneTarget = () =>
  createTarget({ depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(1, 1) });

// output の大きさ（null なら画面）を size に入れる
export function outputSize(renderer, output, size) {
  return output ? size.set(output.width, output.height) : renderer.getDrawingBufferSize(size);
}

export function createScreen(renderer) {
  const scene = new THREE.Scene();
  const camera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  return {
    run(material, output) {
      quad.material = material;
      renderer.setRenderTarget(output);
      renderer.render(scene, camera);
    },
    dispose: () => quad.geometry.dispose()
  };
}
