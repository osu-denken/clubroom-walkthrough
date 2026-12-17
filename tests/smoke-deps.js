// ブラウザのスモークテストが、ページ内でアプリと同じライブラリを使うためのモジュール。
// ページ内で import('three') と書いても Vite は解決しないため、このファイルを経由して読み込む
export * as THREE from 'three';
export * as vrm from '@pixiv/three-vrm';
export * as gltfExporter from 'three/addons/exporters/GLTFExporter.js';
export * as avatarRig from '@metaroom/avatar/avatar-rig.js';
export * as avatarShare from '@metaroom/avatar/avatar-share.js';
export * as avatarSharedRig from '@metaroom/avatar/avatar-shared-rig.js';
export * as avatarPose from 'metaroom/avatar/pose.js';
export * as avatarArchive from '@metaroom/avatar/avatar-archive.js';
export * as fflate from 'fflate';
