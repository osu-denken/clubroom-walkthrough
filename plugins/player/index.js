// プレイヤー。metaroom の createPlayer で作る（アバター・移動・座る・視点・視点入力・写真・Webカメラ追跡）。
// 作った player は context.player と、このモジュールの player で使える。
//
// 登録先 seats: 座れる場所の一覧を返す関数（部屋ごとに登録する）
// playerRules: アバターの姿勢（pose）と視点の上書き（viewOverride）を、あとから読み込むモジュールが設定する
// options（config/player.json）: spawn・heading（度）・radius・ceiling・keys・interaction・session・photo
import { createPlayer } from 'metaroom';
import avatarSettings from '../../avatars/avatars.json';
import { initAvatarLoader, onAvatarChange } from '../avatar/loader.js';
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
          defaultModels: NO_AVATAR ? [] : AVATARS,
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
