// 「カスタム」の見た目。画面で入力した GLSL の断片シェーダーを、画面全体に通す。
// コードは void main() で gl_FragColor に色（リニア）を書く。次の変数は宣言しなくても使える
import * as THREE from 'three';
import { createSceneTarget, createScreen, createTarget, outputSize, SCREEN_MATERIAL, SCREEN_VERTEX } from './screen.js';

const INPUTS = {
  image: 'uniform sampler2D image;', // 描画した画像
  depth: 'uniform sampler2D depth;', // 奥行き（0〜1）
  resolution: 'uniform vec2 resolution;', // 画面の大きさ（px）
  time: 'uniform float time;', // 経過した時間（秒）
  vUv: 'varying vec2 vUv;' // 画面上の位置（左下が 0、右上が 1）
};

export const SAMPLE_CODE = `// image, depth, resolution, time, vUv
void main() {
  vec4 color = texture2D(image, vUv);
  float wave = 0.5 + 0.5 * sin(time + vUv.x * 6.0);
  color.rgb *= mix(vec3(0.7, 0.9, 1.2), vec3(1.2, 0.9, 0.7), wave);
  gl_FragColor = color;
}
`;

// 入力したコードを、画面に出す色へ変換する main で包む。エラーの行番号は入力したコードの行に合わせる
function wrap(code) {
  const declarations = code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, ' ');
  const declared = (name) => new RegExp(`\\b(uniform|varying|in)\\s[^;]*\\b${name}\\s*;`).test(declarations);
  const inputs = Object.keys(INPUTS).filter((name) => !declared(name));
  return `${inputs.map((name) => INPUTS[name]).join('\n')}
#define main customMain
#line 1
${code}
#undef main
void main() {
  customMain();
  #include <colorspace_fragment>
}`;
}

const createMaterial = (code) =>
  new THREE.ShaderMaterial({
    ...SCREEN_MATERIAL,
    vertexShader: SCREEN_VERTEX,
    fragmentShader: wrap(code),
    uniforms: {
      image: { value: null },
      depth: { value: null },
      resolution: { value: new THREE.Vector2(1, 1) },
      time: { value: 0 }
    }
  });

// 小さい画像に描いてコンパイルする。エラーの文章を返し、なければ null を返す
function compile(renderer, screen, material) {
  const output = renderer.getRenderTarget();
  const { onShaderError } = renderer.debug;
  const target = createTarget();
  let error = null;
  renderer.debug.onShaderError = (gl, program, vertex, fragment) => {
    const log = gl.getShaderInfoLog(fragment) || gl.getProgramInfoLog(program) || 'Shader error';
    error = log.replaceAll('\0', '').trim();
  };
  try {
    screen.run(material, target);
  } catch (e) {
    // #include の名前の誤りなどは、three.js が例外にする
    error = e.message;
  } finally {
    renderer.debug.onShaderError = onShaderError;
    renderer.setRenderTarget(output);
    target.dispose();
  }
  return error;
}

// コードのエラーの文章を返す。なければ null を返す
export function checkCode({ renderer }, code) {
  const screen = createScreen(renderer);
  const material = createMaterial(code);
  const error = compile(renderer, screen, material);
  material.dispose();
  screen.dispose();
  return error;
}

// base: シーンの描き方（shadows.js の createShadows の戻り値）。コードにエラーがあれば base だけで描く
export function createCustomStyle({ renderer }, code, base) {
  const screen = createScreen(renderer);
  const material = createMaterial(code);
  const image = createSceneTarget();
  const failed = compile(renderer, screen, material) !== null;
  const { uniforms } = material;
  uniforms.image.value = image.texture;
  uniforms.depth.value = image.depthTexture;
  const startedAt = performance.now();

  function render(draw) {
    if (failed) return base.render(draw);
    const output = renderer.getRenderTarget();
    const { x, y } = outputSize(renderer, output, uniforms.resolution.value);
    image.setSize(x, y);
    uniforms.time.value = (performance.now() - startedAt) / 1000;
    try {
      renderer.setRenderTarget(image);
      base.render(draw);
      screen.run(material, output);
    } finally {
      renderer.setRenderTarget(output);
    }
  }
  return {
    render,
    dispose() {
      base.dispose();
      image.depthTexture.dispose();
      for (const item of [image, material, screen]) item.dispose();
    }
  };
}
