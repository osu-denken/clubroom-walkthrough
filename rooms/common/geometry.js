import * as THREE from 'three';

export function makeCanvasTexture(w, h, drawFn, repeatX = 1, repeatY = 1) {
  const cvs = document.createElement('canvas');
  cvs.width = w;
  cvs.height = h;
  const ctx = cvs.getContext('2d');
  drawFn(ctx, w, h);
  const tex = new THREE.CanvasTexture(cvs);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (repeatX !== 1 || repeatY !== 1) {
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(repeatX, repeatY);
  }
  return tex;
}

// 天井ジプトーン模様
export const ceilingTex = makeCanvasTexture(
  256,
  256,
  (ctx, w, h) => {
    ctx.fillStyle = '#f8fafc';
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = '#cbd5e1';
    ctx.lineWidth = 2;
    ctx.strokeRect(2, 2, w - 4, h - 4);
    ctx.fillStyle = '#94a3b8';
    for (let i = 0; i < 48; i++) {
      ctx.fillRect((i * 53) % w, (i * 97) % h, 2, 2);
    }
  },
  6,
  16
);

// 壁と梁。userData.castShadow が false の素材は影を作らない（shaders プラグイン）。
// 影の光源は天井より上に置くため、照明と同じ高さの物や壁が影を作ると、その下が不自然に陰になる
export const wallMat = new THREE.MeshLambertMaterial({ color: 0xf8fafc, emissive: 0xe2e8f0, emissiveIntensity: 0.14 });
wallMat.userData.castShadow = false;

export const lightBarMat = new THREE.MeshBasicMaterial({ color: 0xffffff });

const boxMatCache = new Map();
const boxGeoCache = new Map();
export function addBox(w, h, d, colorOrMat, x, y, z, parent) {
  let mat = colorOrMat;
  if (!(colorOrMat instanceof THREE.Material)) {
    mat = boxMatCache.get(colorOrMat);
    if (!mat) {
      mat = new THREE.MeshLambertMaterial({ color: colorOrMat });
      mat.userData.bakeColor = true;
      boxMatCache.set(colorOrMat, mat);
    }
  }
  const geoKey = `${w},${h},${d}`;
  let geo = boxGeoCache.get(geoKey);
  if (!geo) {
    geo = new THREE.BoxGeometry(w, h, d);
    boxGeoCache.set(geoKey, geo);
  }
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}
