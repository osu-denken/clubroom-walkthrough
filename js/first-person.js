import * as THREE from 'three';
import { currentAvatarRoot, currentVrm, defaultAvatarParts, riggedBones } from '../avatar-loader.js';

let preparedRoot;
const armViews = new Map();

// VRM のポーズは正規化ボーンで動かすが、頂点のウェイトは元のボーンを参照する。
function armBones(sides) {
  const rig = riggedBones || defaultAvatarParts;
  const bones = new Map();
  const shoulders = [];
  const head = currentVrm ? currentVrm.humanoid.getRawBoneNode('head') : rig?.head?.bone;
  const headBones = new Set();
  head?.traverse((object) => headBones.add(object));
  for (const side of sides) {
    const arm = currentVrm ? currentVrm.humanoid.getRawBoneNode(side + 'UpperArm') : rig?.[side + 'UpperArm']?.bone;
    const elbow = currentVrm ? currentVrm.humanoid.getRawBoneNode(side + 'LowerArm') : rig?.[side + 'LowerArm']?.bone;
    if (!arm) continue;
    const shoulder = { arm, elbow };
    shoulders.push(shoulder);
    arm.traverse((object) => bones.set(object, shoulder));
  }
  return { bones, shoulders, headBones };
}

function armGeometry(mesh, { bones, shoulders, headBones }) {
  const source = mesh.geometry;
  const position = source.getAttribute('position');
  const joints = source.getAttribute('skinIndex');
  const weights = source.getAttribute('skinWeight');
  if (!position || !joints || !weights) return null;
  const jointBones = mesh.skeleton.bones;
  const influences = jointBones.map((bone) => bones.get(bone));
  const inverse = new THREE.Matrix4();
  const bindPosition = (bone) => {
    const index = mesh.skeleton.bones.indexOf(bone);
    if (index === -1) return null;
    return new THREE.Vector3().setFromMatrixPosition(inverse.copy(mesh.skeleton.boneInverses[index]).invert());
  };
  const axes = new Map();
  for (const shoulder of shoulders) {
    const start = bindPosition(shoulder.arm);
    const end = bindPosition(shoulder.elbow);
    if (!start || !end) continue;
    const axis = end.sub(start);
    const lengthSq = axis.lengthSq();
    if (lengthSq > 0) {
      axes.set(shoulder, {
        start,
        axis: axis.divideScalar(lengthSq),
        radius: Math.sqrt(lengthSq) * 0.68
      });
    }
  }
  if (!influences.some(Boolean) && !axes.size) return null;

  const armFade = new Float32Array(joints.count);
  const vertex = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const components = ['getX', 'getY', 'getZ', 'getW'];
  for (let i = 0; i < joints.count; i++) {
    vertex.fromBufferAttribute(position, i).applyMatrix4(mesh.bindMatrix);
    let headWeight = 0;
    for (const component of components) {
      const joint = joints[component](i);
      const shoulder = influences[joint];
      const weight = weights[component](i);
      if (headBones.has(jointBones[joint])) headWeight += weight;
      if (!shoulder || weight <= 0) continue;
      const projection = jointBones[joint] === shoulder.arm ? axes.get(shoulder) : null;
      const along = projection ? offset.copy(vertex).sub(projection.start).dot(projection.axis) : 1;
      armFade[i] += weight * THREE.MathUtils.smoothstep(along, -0.28, 0.18);
    }
    // 肩の周囲は胴のボーンで動く頂点も含め、襟や服が袖の付け根につながるようにする。
    if (headWeight < 0.25) {
      for (const { start, radius } of axes.values()) {
        const distance = vertex.distanceTo(start) / radius;
        const shoulderFade = 1 - THREE.MathUtils.smoothstep(distance, 0.54, 1);
        armFade[i] = Math.max(armFade[i], shoulderFade * (1 - headWeight * 4));
      }
    }
  }

  const indices = [];
  const groups = [];
  const count = source.index?.count ?? joints.count;
  const start = source.drawRange.start;
  const end = Math.min(count, start + source.drawRange.count);
  const ranges = Array.isArray(mesh.material) ? source.groups : [{ start: 0, count }];
  for (const range of ranges) {
    const offset = indices.length;
    const limit = Math.min(end, range.start + range.count);
    for (let i = Math.max(start, range.start); i + 2 < limit; i += 3) {
      const a = source.index ? source.index.getX(i) : i;
      const b = source.index ? source.index.getX(i + 1) : i + 1;
      const c = source.index ? source.index.getX(i + 2) : i + 2;
      if (armFade[a] > 0 || armFade[b] > 0 || armFade[c] > 0) indices.push(a, b, c);
    }
    if (indices.length > offset) {
      groups.push({ start: offset, count: indices.length - offset, materialIndex: range.materialIndex });
    }
  }
  if (!indices.length) return null;
  const geometry = new THREE.BufferGeometry();
  for (const [name, attribute] of Object.entries(source.attributes)) geometry.setAttribute(name, attribute);
  geometry.setAttribute('armFade', new THREE.BufferAttribute(armFade, 1));
  geometry.morphAttributes = source.morphAttributes;
  geometry.morphTargetsRelative = source.morphTargetsRelative;
  geometry.setIndex(indices);
  for (const group of groups) geometry.addGroup(group.start, group.count, group.materialIndex);
  return geometry;
}

function defaultShoulderGeometry(mesh, shoulder) {
  if (!shoulder || mesh.parent !== shoulder.arm) return null;
  const geometry = mesh.geometry.clone();
  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const position = geometry.getAttribute('position');
  const fade = new Float32Array(position.count);
  for (let i = 0; i < fade.length; i++) {
    const along = (max.y - position.getY(i)) / (max.y - min.y);
    fade[i] = THREE.MathUtils.smoothstep(along, -0.13, 0.21);
  }
  geometry.setAttribute('armFade', new THREE.BufferAttribute(fade, 1));
  return geometry;
}

function fadeMaterial(source) {
  const material = source.clone();
  material.transparent = true;
  material.onBeforeCompile = (shader, renderer) => {
    source.onBeforeCompile(shader, renderer);
    shader.vertexShader =
      'attribute float armFade; varying float vArmFade;\n' +
      shader.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvArmFade = armFade;');
    shader.fragmentShader =
      'varying float vArmFade;\n' +
      shader.fragmentShader.replace(
        '#include <alphatest_fragment>',
        '#include <alphatest_fragment>\nif (vArmFade <= 0.015) discard;\ndiffuseColor.a *= clamp(vArmFade, 0.0, 1.0);'
      );
  };
  material.customProgramCacheKey = () => source.customProgramCacheKey() + ':shoulder-alpha';
  return material;
}

function prepareArms(root, sides) {
  if (root !== preparedRoot) {
    for (const views of armViews.values()) {
      for (const { geometry, material } of views) {
        geometry?.dispose();
        for (const item of Array.isArray(material) ? material : [material]) item?.dispose();
      }
    }
    armViews.clear();
    preparedRoot = root;
  }
  const key = sides.join(',');
  if (armViews.has(key)) return armViews.get(key);
  const meshViews = [];
  const arms = armBones(sides);
  root.traverse((mesh) => {
    if (!mesh.isMesh) return;
    const shoulder = arms.bones.get(mesh);
    const geometry = mesh.isSkinnedMesh
      ? armGeometry(mesh, arms)
      : !currentVrm && !riggedBones
        ? defaultShoulderGeometry(mesh, shoulder)
        : null;
    const material = geometry
      ? Array.isArray(mesh.material)
        ? mesh.material.map(fadeMaterial)
        : fadeMaterial(mesh.material)
      : null;
    meshViews.push({
      mesh,
      geometry,
      material,
      show: Boolean(geometry) || (!mesh.isSkinnedMesh && arms.bones.has(mesh))
    });
  });
  armViews.set(key, meshViews);
  return meshViews;
}

// 一人称の描画中だけ、アバターの腕を元の骨・材質のまま表示する。
export function renderAvatarArms(render, sides) {
  const root = currentAvatarRoot;
  if (!root || !sides.length) return render();
  const meshViews = prepareArms(root, sides);
  const wasVisible = root.visible;
  root.visible = true;
  for (const view of meshViews) {
    const { mesh, geometry, material, show } = view;
    view.mask = mesh.layers.mask;
    if (!show) mesh.layers.mask = 0;
    if (geometry) {
      view.original = mesh.geometry;
      view.originalMaterial = mesh.material;
      const originals = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      const faded = Array.isArray(material) ? material : [material];
      for (let i = 0; i < faded.length; i++) {
        if (faded[i].map !== originals[i].map) {
          faded[i].map = originals[i].map;
          faded[i].needsUpdate = true;
        }
      }
      mesh.geometry = geometry;
      mesh.material = material;
    }
  }
  try {
    return render();
  } finally {
    for (const view of meshViews) {
      view.mesh.layers.mask = view.mask;
      if (view.geometry) {
        view.mesh.geometry = view.original;
        view.mesh.material = view.originalMaterial;
      }
    }
    root.visible = wasVisible;
  }
}
