// プレイヤー。metaroom の createPlayer で作る（アバター・移動・座る・視点・視点入力・写真・Webカメラ追跡）。
// 作った player は context.player と、このモジュールの player で使える。
//
// 登録先 seats: 座れる場所の一覧を返す関数（部屋ごとに登録する）
// playerRules: アバターの姿勢（pose）と視点の上書き（viewOverride）を、あとから読み込むモジュールが設定する
// options（config/player.json）: spawn・heading（度）・radius・ceiling・keys・interaction・session・photo
import { createPlayer } from 'metaroom';
import avatarUrlA from '../../avatars/snowdrop/snowdrop.vrm?url';
import avatarUrlB from '../../avatars/snowdrop/snowdrop-b.vrm?url';
import avatarUrlC from '../../avatars/snowdrop/snowdrop-c.vrm?url';
import { initAvatarLoader, onAvatarChange } from '../avatar/loader.js';
import { DEBUG, debugLog } from '../debug/log.js';

// 動作確認用: URL に ?noavatar を付けると、標準アバターのモデルを読み込まない（箱型のアバターのままにする）
const NO_AVATAR = new URLSearchParams(location.search).has('noavatar');

export let player = null;
export const playerRules = { pose: {}, viewOverride: () => false };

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
      const rules = playerRules;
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
          // 部室の標準アバター。身長は耳の先まで（m）
          defaultModels: NO_AVATAR
            ? []
            : [
                { id: 'a', url: avatarUrlA, height: 1.545 },
                { id: 'b', url: avatarUrlB, height: 1.545 },
                { id: 'c', url: avatarUrlC, height: 1.545 }
              ],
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
        photo: {
          ...photo,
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
      player.group.rotation.y = (heading * Math.PI) / 180;
      initAvatarLoader(player.avatar);
      return player;
    }
  };
}
