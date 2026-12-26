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
import avatars from 'virtual:metaroom-avatars';
import { DEBUG, debugLog } from '../debug/log.js';

// 動作確認用: URL に ?noavatar を付けると、標準アバターのモデルを読み込まない（箱型のアバターのままにする）
const NO_AVATAR = new URLSearchParams(location.search).has('noavatar');

const INSPECT_LOOK_Y = 0.9; // 調べる物を見るときの視線の高さ（m）

export let player = null;

export default function playerPlugin({
  app,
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
      const inspectTarget = new THREE.Vector3();
      const seats = () =>
        context
          .registry('seats')
          .entries()
          .flatMap(([, list]) => list());
      player = createPlayer(app, {
        spawn,
        radius,
        ceiling,
        keys,
        // 座るキーでは、その場の床に座る（座っていれば立つ）。近くの椅子には操作の案内から座る
        commands: { sit: () => (player.sitState.active ? player.sitting.standUp() : player.sitting.sitOnFloor()) },
        // 歩ける範囲・当たり判定・カメラの範囲は、各部屋（rooms/）で決める
        seats,
        interaction,
        avatar: {
          debugLog,
          debug: DEBUG,
          session,
          defaultModels: NO_AVATAR ? [] : avatars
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
      return player;
    }
  };
}
