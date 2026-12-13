import * as THREE from 'three';
import { createPlayer } from 'metaroom';
import { entranceGroup, roomGroup, ROOM_H, ROOM_Z_OFFSET, seats } from '../rooms/room8/structure.js';
import { corridorGroup } from '../rooms/corridor/structure.js';
import { adjacentRooms } from '../rooms/common/adjacent-rooms.js';
import { initAvatarLoader, onAvatarChange } from '../avatar/avatar-loader.js';
import { DEBUG } from '../util.js';
import { debugLog } from '../ui/debug-log.js';

// ==========================================
// 1. シーン・レンダラー・ライティング
// ==========================================
// シーン・カメラ・レンダラーは createMetaroom（app.js）が作る
export { scene, camera, renderer } from '../app.js';
import { app, scene, renderer } from '../app.js';
scene.background = new THREE.Color(0xe2e8f0);
// 画質：描画の解像度（metaroom の createRenderQuality）
export const RENDER_QUALITIES = { low: '省電力', standard: '標準', high: '高画質' };
const quality = app.quality;
export let renderQuality = quality.state.quality;
export function setRenderQuality(value) {
  quality.set(value);
  renderQuality = value;
}
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.NoToneMapping;
// 影を落とすオブジェクトがないため、シャドウマップの描画は行わない
renderer.shadowMap.enabled = false;

// 蛍光灯の付いた部室らしい均一で明るいライティング（天井も暗くならない設定）
const ambientLight = new THREE.AmbientLight(0xffffff, 1.35);
scene.add(ambientLight);

const hemiLight = new THREE.HemisphereLight(0xffffff, 0xdbe2ec, 0.75);
scene.add(hemiLight);

const dirLight = new THREE.DirectionalLight(0xffffff, 0.75);
dirLight.position.set(1.6, 4.8, 2.4);
scene.add(dirLight);

// 部屋の明るさ。照明のスイッチの状態は plugins/lights が持つ
export function updateRoomLighting(lit) {
  ambientLight.intensity = lit ? 1.35 : 0.22;
  hemiLight.intensity = lit ? 0.75 : 0.18;
  dirLight.intensity = lit ? 0.75 : 0.08;
}

export const roomArea = new THREE.Group();
roomArea.add(roomGroup);
corridorGroup.visible = false;
for (const room of Object.values(adjacentRooms)) {
  room.group.visible = false;
  scene.add(room.group);
}
scene.add(roomArea, entranceGroup, corridorGroup);

// ==========================================
// 2. プレイヤー（標準アバター＆VRM/MMD/FBX対応）
// ==========================================
// プレイヤーは metaroom の createPlayer が作る（アバター・移動・座る・視点・視点入力・写真・Webカメラ追跡）。
// 部室の条件（扉・PCの作業・モニターなど）は、後から読み込まれるモジュールが playerRules に設定する。
// ここで直接読み込むと循環して初期化前の値を参照するため、関数を通して呼ぶ
export const playerRules = {
  world: { clampToArea: () => true, colliders: () => [], supports: () => [] },
  canChangePosture: () => true,
  canLieDown: () => true,
  canStandFromProne: () => true,
  canSit: () => true,
  canStand: () => true,
  isSeatOccupied: () => false,
  playFootstep: () => {},
  showCrouch: () => {},
  showProne: () => {},
  lookBlocked: () => false,
  isPinching: () => false,
  onAltClick: null,
  onLookClick: () => {},
  onLockChange: () => {},
  canPress: () => true,
  sprintTapActions: () => ['forward', 'backward', 'left', 'right'],
  preventDefault: () => false,
  photo: {
    render: () => {},
    bounds: () => ({ minX: -Infinity, maxX: Infinity, minZ: -Infinity, maxZ: Infinity }),
    canStart: () => true,
    onChange: () => {}
  },
  clampCamera: () => {},
  pose: {},
  view: { hideAvatar: () => false, override: () => false, showArms: () => true }
};
const rules = playerRules;
export const player = createPlayer(app, {
  spawn: [0, 0, 3.0 + ROOM_Z_OFFSET],
  radius: 0.26,
  ceiling: ROOM_H,
  // キーの割り当てと操作は metaroom の既定を使い、部室で違うところだけ変える
  keys: {
    sprint: 'Control',
    sneak: { key: 'Shift', label: 'スニーク・写真で下降' },
    jump: { label: 'ジャンプ・写真で上昇' },
    prone: { label: 'うつ伏せ・起きる' }
  },
  // 座るキーでは、その場の床に座る（座っていれば立つ）。近くの椅子には操作の案内から座る
  commands: { sit: () => (player.sitState.active ? player.sitting.standUp() : player.sitting.sitOnFloor()) },
  // タッチの「座る」ボタンは、近くの椅子にも座れるよう部室の player/input.js が扱う
  input: { touchButtons: { sit: null } },
  world: {
    clampToArea: (pos, r) => rules.world.clampToArea(pos, r),
    colliders: () => rules.world.colliders(),
    supports: () => rules.world.supports()
  },
  seats: () => seats,
  // 近くの操作の案内は、画面中央の下のボタン（btn-sit）に出す。座ったまま手が届く距離は 0.9 m
  interaction: { button: 'btn-sit', reach: 1.0, seatedReach: 0.9 },
  clampCamera: (pos) => rules.clampCamera(pos),
  avatar: {
    debugLog,
    debug: DEBUG,
    // 保存先の名前は、以前の版で保存したアバターを引き継ぐため変えない
    session: { dbName: 'clubroom-walkthrough', cookieName: 'clubroom_avatar_session' },
    onChange: (info) => onAvatarChange(info)
  },
  movement: {
    canChangePosture: () => rules.canChangePosture(),
    canLieDown: () => rules.canLieDown(),
    canStandFromProne: () => rules.canStandFromProne()
  },
  sitting: {
    walkSpeed: () => player.movement.WALK_SPEED * 0.7,
    movement: {
      jumping: () => player.movement.jump.active,
      isProne: () => player.movement.isProne(),
      leaveProne: () => player.movement.leaveProne(),
      resolveCollisions: (pos) => player.movement.resolveCollisions(pos),
      advanceGait: (dt, speed) => player.gait.advance(dt, speed)
    },
    canSit: (seat) => rules.canSit(seat),
    canStand: () => rules.canStand(),
    isSeatOccupied: (seat) => rules.isSeatOccupied(seat)
  },
  look: {
    blocked: () => rules.lookBlocked(),
    onAltClick: DEBUG ? (e) => rules.onAltClick?.(e) : null
  },
  keyboard: {
    canPress: (e) => rules.canPress(e),
    sprintTapActions: () => rules.sprintTapActions(),
    preventDefault: (e) => rules.preventDefault(e)
  },
  photo: {
    render: () => rules.photo.render(),
    bounds: () => rules.photo.bounds(),
    filePrefix: 'clubroom',
    maxHeight: 2.6,
    keyHint: (binding, key) => `<span class="key-hint">（<span data-binding="${binding}">${key}</span>）</span>`,
    canStart: () => rules.photo.canStart(),
    onChange: (state) => rules.photo.onChange(state)
  },
  view: {
    hideAvatar: () => rules.view.hideAvatar(),
    override: (dt) => rules.view.override(dt),
    showArms: () => rules.view.showArms()
  },
  pose: {
    context: () => rules.pose.context?.() ?? {},
    apply: (...args) => rules.pose.apply(...args),
    lookAt: () => rules.pose.lookAt?.() ?? null
  },
  showArms: false
});
export const playerGroup = player.group;
playerGroup.rotation.y = Math.PI; // 部屋の奥(-Z)向きでスタート
// x と wz（ワールド座標の Z）を持つ物と、プレイヤーとの水平距離
export const distToPlayer = (target) =>
  Math.hypot(target.x - playerGroup.position.x, target.wz - playerGroup.position.z);

initAvatarLoader(player.avatar);
