// 描画した画像に陰とにじみを加え、色を整える
uniform sampler2D image;
uniform sampler2D shade;
uniform sampler2D bloom;
uniform vec2 shadeTexel;
varying vec2 vUv;
void main() {
  vec4 base = texture2D(image, vUv);
  float ao = 0.0;
  for (int x = 0; x < 4; x++)
    for (int y = 0; y < 4; y++) ao += texture2D(shade, vUv + (vec2(x, y) - 1.5) * shadeTexel).r;
  ao /= 16.0;
  vec3 c = max(base.rgb, 0.0);
  // 陰は黒ではなく、少し青みのある色に寄せる
  c *= mix(vec3(0.16, 0.17, 0.24), vec3(1.0), ao);
  c += texture2D(bloom, vUv).rgb * 0.6;
  // 彩度とコントラストを上げ、明るい部分を暖色、暗い部分を寒色に寄せる
  float level = dot(c, vec3(0.2126, 0.7152, 0.0722));
  c = max(mix(vec3(level), c, 1.1), 0.0);
  c = pow(c, vec3(1.14)) * 1.02;
  c *= mix(vec3(0.95, 0.99, 1.08), vec3(1.04, 1.0, 0.94), smoothstep(0.05, 0.7, level));
  vec2 edge = vUv - 0.5;
  c *= 1.0 - 0.55 * dot(edge, edge);
  // モニターのページを見せる透明な部分は、そのまま透かす
  gl_FragColor = vec4(min(c, 1.0) * base.a, base.a);
  #include <colorspace_fragment>
}
