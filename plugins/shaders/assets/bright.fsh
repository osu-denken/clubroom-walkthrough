// にじませる明るい部分を取り出す。白い壁は残さず、照明や画面だけを対象にする
uniform sampler2D image;
uniform vec2 texel;
varying vec2 vUv;
void main() {
  vec3 c = vec3(0.0);
  for (int x = -1; x <= 1; x += 2)
    for (int y = -1; y <= 1; y += 2) c += min(texture2D(image, vUv + vec2(x, y) * texel).rgb, vec3(2.0));
  c *= 0.25;
  float level = max(c.r, max(c.g, c.b));
  gl_FragColor = vec4(c * smoothstep(0.97, 1.0, level), 1.0);
}
