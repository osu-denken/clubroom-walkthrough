import * as THREE from 'three';
import { createPlayer } from 'metaroom';
import gamepad from 'metaroom/plugins/gamepad';
import { lang as gamepadLang } from 'metaroom/plugins/gamepad/lang/index.js';
import vr, { lang as vrLang } from 'metaroom/plugins/vr';
import { entranceGroup, roomGroup, ROOM_H, ROOM_Z_OFFSET, seats } from '../room8/structure.js';
import { corridorGroup } from '../corridor/structure.js';
import { adjacentRooms } from './adjacent-rooms.js';
import { initAvatarLoader, onAvatarChange } from '../../plugins/avatar/loader.js';
import { DEBUG } from '../../util.js';
import { debugLog } from '../../plugins/debug/log.js';

// ==========================================
// 1. シーン・レンダラー・ライティング
// ==========================================
// シーン・カメラ・レンダラーは createMetaroom（app.js）が作る
export { scene, camera, renderer } from '../../app.js';
import { addLang, app, camera, host, scene, renderer } from '../../app.js';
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
  onAltClick: null,
  pose: {},
  viewOverride: () => false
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
    prone: { label: 'うつ伏せ・起きる' },
    crouch: { key: 'KeyC', label: '深くしゃがむ', group: '姿勢' }
  },
  // 座るキーでは、その場の床に座る（座っていれば立つ）。近くの椅子には操作の案内から座る
  commands: { sit: () => (player.sitState.active ? player.sitting.standUp() : player.sitting.sitOnFloor()) },
  // 歩ける範囲・当たり判定・カメラの範囲は、各部屋（rooms/）のエリアで決める。
  // 座れるか・姿勢を変えられるかなどは、各モジュールがフックで渡す
  seats: () => seats,
  // 近くの操作の案内は、画面中央の下のボタン（btn-sit）に出す。座ったまま手が届く距離は 0.9 m
  interaction: { button: 'btn-sit', reach: 1.0, seatedReach: 0.9 },
  avatar: {
    debugLog,
    debug: DEBUG,
    // 保存先の名前は、以前の版で保存したアバターを引き継ぐため変えない
    session: { dbName: 'clubroom-walkthrough', cookieName: 'clubroom_avatar_session' },
    onChange: (info) => onAvatarChange(info)
  },
  sitting: {
    walkSpeed: () => player.movement.WALK_SPEED * 0.7,
    movement: {
      jumping: () => player.movement.jump.active,
      isProne: () => player.movement.isProne(),
      leaveProne: () => player.movement.leaveProne(),
      resolveCollisions: (pos) => player.movement.resolveCollisions(pos),
      advanceGait: (dt, speed) => player.gait.advance(dt, speed)
    }
  },
  look: {
    onAltClick: DEBUG ? (e) => rules.onAltClick?.(e) : null
  },
  photo: {
    filePrefix: 'clubroom',
    maxHeight: 2.6,
    keyHint: (binding, key) => `<span class="key-hint">（<span data-binding="${binding}">${key}</span>）</span>`
  },
  view: { override: (dt) => rules.viewOverride(dt) },
  pose: {
    context: () => rules.pose.context?.() ?? {},
    apply: (...args) => rules.pose.apply(...args),
    lookAt: () => rules.pose.lookAt?.() ?? null
  },
  showArms: false
});

// 各エリアの three.js のグループ。今いるエリアと移る先のエリアだけを表示する（開いたドア越しに見せる分は script.js の area:visible）
for (const [id, group] of [
  ['room8', roomArea],
  ['corridor', corridorGroup],
  ...Object.entries(adjacentRooms).map(([n, room]) => [`room${n}`, room.group])
])
  player.areas.get(id).group = group;
export const playerGroup = player.group;
playerGroup.rotation.y = Math.PI; // 部屋の奥(-Z)向きでスタート
// x と wz（ワールド座標の Z）を持つ物と、プレイヤーとの水平距離
export const distToPlayer = (target) =>
  Math.hypot(target.x - playerGroup.position.x, target.wz - playerGroup.position.z);

initAvatarLoader(player.avatar);

// ゲームコントローラーと VR（metaroom の gamepad・vr プラグイン）。ボタンの操作・走る・VR のカメラはプラグインが扱う
addLang(gamepadLang);
addLang(vrLang);
host.use(gamepad());
host.use(
  vr({
    renderer,
    camera,
    scene,
    follow: () => ({ position: playerGroup.position, yaw: player.view.state.yaw }),
    button: document.getElementById('top-bar') ?? document.body
  })
);
