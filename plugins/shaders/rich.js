// 「リッチ」の見た目。天井からの光の影（shadows.js）、物の隅の陰（AO）、明るい部分のにじみ（ブルーム）、色の調整を画面全体に加える。
// 描画した画像と奥行きから、陰 → にじみ → 合成の順に描く。GLSL は assets/ に置く
import * as THREE from 'three';
import { createShadows } from './shadows.js';

const VERTEX = `varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;
const BLOOM_SCALE = 4;
const AO_SCALE = 2;

export function createRichStyle(context) {
  const { renderer, shaders } = context;
  const shadows = createShadows(context);
  const target = (options) =>
    new THREE.WebGLRenderTarget(1, 1, { type: THREE.HalfFloatType, depthBuffer: false, ...options });
  const image = target({ depthBuffer: true, samples: 4, depthTexture: new THREE.DepthTexture(1, 1) });
  const shade = target({ type: THREE.UnsignedByteType });
  const bloom = [target(), target()];

  const pass = (name, uniforms) =>
    shaders.material(`shaders/${name}`, {
      vertex: VERTEX,
      uniforms,
      depthTest: false,
      depthWrite: false,
      blending: THREE.NoBlending
    });
  const ao = pass('ao', {
    depth: { value: image.depthTexture },
    texel: { value: new THREE.Vector2() },
    projection: { value: new THREE.Matrix4() },
    inverseProjection: { value: new THREE.Matrix4() }
  });
  const bright = pass('bright', { image: { value: image.texture }, texel: { value: new THREE.Vector2() } });
  const blur = pass('blur', { image: { value: null }, direction: { value: new THREE.Vector2() } });
  const composite = pass('composite', {
    image: { value: image.texture },
    shade: { value: shade.texture },
    shadeTexel: { value: new THREE.Vector2() },
    bloom: { value: bloom[0].texture }
  });

  const scene = new THREE.Scene();
  const screenCamera = new THREE.Camera();
  const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
  quad.frustumCulled = false;
  scene.add(quad);
  const run = (material, output) => {
    quad.material = material;
    renderer.setRenderTarget(output);
    renderer.render(scene, screenCamera);
  };

  const size = new THREE.Vector2();
  function resize(output) {
    if (output) size.set(output.width, output.height);
    else renderer.getDrawingBufferSize(size);
    const scaled = (scale) => [Math.max(1, Math.round(size.x / scale)), Math.max(1, Math.round(size.y / scale))];
    image.setSize(size.x, size.y);
    shade.setSize(...scaled(AO_SCALE));
    for (const item of bloom) item.setSize(...scaled(BLOOM_SCALE));
    ao.uniforms.texel.value.set(1 / size.x, 1 / size.y);
    bright.uniforms.texel.value.set(1 / size.x, 1 / size.y);
    composite.uniforms.shadeTexel.value.set(1 / shade.width, 1 / shade.height);
  }

  function render(draw, camera) {
    const output = renderer.getRenderTarget();
    resize(output);
    try {
      renderer.setRenderTarget(image);
      shadows.render(draw);
      ao.uniforms.projection.value.copy(camera.projectionMatrix);
      ao.uniforms.inverseProjection.value.copy(camera.projectionMatrixInverse);
      run(ao, shade);
      run(bright, bloom[0]);
      // 幅を広げながら 2 回ぼかす
      for (const radius of [1, 2.5]) {
        blur.uniforms.image.value = bloom[0].texture;
        blur.uniforms.direction.value.set(radius / bloom[0].width, 0);
        run(blur, bloom[1]);
        blur.uniforms.image.value = bloom[1].texture;
        blur.uniforms.direction.value.set(0, radius / bloom[0].height);
        run(blur, bloom[0]);
      }
      run(composite, output);
    } finally {
      renderer.setRenderTarget(output);
    }
  }

  function dispose() {
    shadows.dispose();
    image.depthTexture.dispose();
    for (const item of [image, shade, ...bloom, ao, bright, blur, composite, quad.geometry]) item.dispose();
  }
  return { render, dispose };
}
