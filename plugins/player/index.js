// プレイヤー。metaroom の createPlayer で作る（アバター・移動・座る・視点・視点入力・写真・Webカメラ追跡）。
// 作った player は context.player と、このモジュールの player で使える。
//
// 登録先 seats: 座れる場所の一覧を返す関数（部屋ごとに登録する）
// アバターの姿勢には、持っている家具（furniture-carry）・調べている物（inspect）・デバッグの設定（avatar-debug）を反映する。
// これらはこのプラグインより後に読み込まれるため、使うときに引く
// options（config/player.json）: spawn・heading（度）・radius・ceiling・keys・interaction・session・photo
import { createPlayer } from 'metaroom';
import * as THREE from 'three';
import { applyBodyPose } from 'metaroom/avatar/pose.js';
import { bindFileDrop, bindFileInputs } from 'metaroom/ui/file-drop.js';
import avatarSettings from '../../avatars/avatars.json';
import { DEBUG, debugLog } from '../debug/log.js';

// 動作確認用: URL に ?noavatar を付けると、標準アバターのモデルを読み込まない（箱型のアバターのままにする）
const NO_AVATAR = new URLSearchParams(location.search).has('noavatar');

// 標準アバター。avatars/ に置いた VRM を自動で一覧に加える（id はファイル名）。
// avatars/avatars.json に書いたものを先に並べ、名前と身長（耳の先まで。m）を反映する
const AVATAR_FILES = Object.fromEntries(
  Object.entries(import.meta.glob('../../avatars/*.vrm', { query: '?url', import: 'default', eager: true })).map(
    ([path, url]) => [
      path
        .split('/')
        .pop()
        .replace(/\.vrm$/, ''),
      url
    ]
  )
);
const AVATARS = [...new Set([...Object.keys(avatarSettings), ...Object.keys(AVATAR_FILES)])]
  .filter((id) => AVATAR_FILES[id])
  .map((id) => ({ id, name: id, ...avatarSettings[id], url: AVATAR_FILES[id] }));

const INSPECT_LOOK_Y = 0.9; // 調べる物を見るときの視線の高さ（m）

export let player = null;

// 上部のバーの、アバターの名前とボタン・ファイルの選択
function createAvatarBar() {
  const nameLabel = document.getElementById('avatar-name-label');
  const resetButton = document.getElementById('btn-reset-avatar');
  const clothButton = document.getElementById('btn-cycle-cloth-tex');
  return {
    show({ name, isDefault, hasClothVariants }) {
      nameLabel.textContent = name;
      resetButton.classList.toggle('hidden', isDefault);
      clothButton.classList.toggle('hidden', !hasClothVariants);
    },
    bind(avatar) {
      resetButton.addEventListener('click', () => avatar.reset());
      clothButton.addEventListener('click', () => avatar.cycleClothTexture());
      const onFiles = (files) => avatar.loadFiles(files);
      bindFileInputs(
        [document.getElementById('avatar-file-input'), document.getElementById('avatar-folder-input')],
        onFiles
      );
      bindFileDrop({ overlay: document.getElementById('drop-overlay'), onFiles });
    }
  };
}

export default function playerPlugin({
  spawn = [0, 0, 0],
  heading = 0,
  radius = 0.26,
  ceiling = Infinity,
  keys = {},
  interaction = {},
  session,
  photo = {}
} = {}) {
  return {
    id: 'player',
    setup(context) {
      context.defineRegistry('seats');
      const other = (id) => context.plugin(id, { optional: true });
      const avatarBar = createAvatarBar();
      const inspectTarget = new THREE.Vector3();
      const seats = () =>
        context
          .registry('seats')
          .entries()
          .flatMap(([, list]) => list());
      player = createPlayer(context.app, {
        spawn,
        radius,
        ceiling,
        keys,
        // 座るキーでは、その場の床に座る（座っていれば立つ）。近くの椅子には操作の案内から座る
        commands: { sit: () => (player.sitState.active ? player.sitting.standUp() : player.sitting.sitOnFloor()) },
        // 歩ける範囲・当たり判定・カメラの範囲は、各部屋（rooms/）のエリアで決める
        seats,
        interaction,
        avatar: {
          debugLog,
          debug: DEBUG,
          session,
          defaultModels: NO_AVATAR ? [] : AVATARS,
          onChange: avatarBar.show
        },
        sitting: { walkSpeed: () => player.movement.WALK_SPEED * 0.7 },
        photo: {
          ...photo,
          keyHint: (binding, key) => `<span class="key-hint">（<span data-binding="${binding}">${key}</span>）</span>`
        },
        pose: {
          context: () => ({
            carry: other('furniture-carry')?.getCarry() ?? null,
            debugGrip: other('avatar-debug')?.gripping() ?? false
          }),
          // carry（家具を持っている状態。参加者の分も届く）から、持つ姿勢を求めて渡す
          apply: (phase, walk, run, sprint, sit, dt, pose) =>
            applyBodyPose(phase, walk, run, sprint, sit, dt, {
              ...pose,
              carryPose:
                other('furniture-carry')?.sampleCarry(pose.carry, pose.actor.position, pose.actor.rotation.y) ?? null
            }),
          // 調べている物があればそれを見る（顔の向き連動の設定によらない）
          lookAt: () => {
            const it = other('inspect')?.current();
            return it ? inspectTarget.set(it.x, INSPECT_LOOK_Y, it.wz) : null;
          }
        },
        showArms: false
      });
      player.group.rotation.y = (heading * Math.PI) / 180;
      avatarBar.bind(player.avatar);
      return player;
    }
  };
}
