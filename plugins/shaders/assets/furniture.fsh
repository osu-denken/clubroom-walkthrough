// 家具の艶と縁の光。元の色と環境光に掛けるため、照明を消すと弱くなる
uniform float strength;
void extendFragment(inout vec4 color) {
  if (strength <= 0.0) return;
  vec3 n = normalize(vNormal);
  vec3 v = normalize(vViewPosition);
  float rim = pow(1.0 - clamp(dot(n, v), 0.0, 1.0), 3.0);
  vec3 up = normalize((viewMatrix * vec4(0.15, 1.0, 0.1, 0.0)).xyz);
  float gloss = pow(max(dot(n, normalize(v + up)), 0.0), 48.0);
  float light = min(ambientLightColor.r, 1.0);
  // 白い家具が照明のようににじまない明るさに抑える
  vec3 limit = max(color.rgb, vec3(0.94));
  color.rgb *= 1.0 + 0.45 * rim * strength;
  color.rgb += vec3(1.0, 0.97, 0.92) * light * strength * (0.05 * gloss + 0.04 * rim);
  color.rgb = min(color.rgb, limit);
}
