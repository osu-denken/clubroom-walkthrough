// 扇風機。電源の入り切りと羽根の回転、近くで行う操作、マルチプレイでの共有を扱う。
// 形（羽根の rotor）は部屋の側で作り、ここには振る舞いだけを置く
import * as THREE from 'three';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

// 性質 fan を付けた物（羽根は userData.rotor）を扇風機にする。objects.json で { "fan": { "shared": 共有状態のキー } } と書く。
// 持ち運べる物なら、持ち運んでいる間は操作しない（furniture-carry プラグインがあれば）
export default function fan() {
  return {
    id: 'fan',
    lang,
    optional: ['furniture-carry'],
    setup(context) {
      const { t } = context;
      const fans = new Map();
      context.register('object-trait', 'fan', {
        apply({ id, value, object, objects }) {
          const rotor = object.userData.rotor;
          // 羽根は回すため、行列の再計算を止めない（metaroom の freezeStatic）
          rotor.userData.moving = true;
          const position = object.getWorldPosition(new THREE.Vector3());
          const item = {
            on: false,
            speed: 0,
            rotor,
            // 持ち運べる物は、置いた位置（movable の target）を操作の対象にする
            target: () => objects.movable.get(id)?.target ?? { x: position.x, z: position.z, wz: position.z }
          };
          fans.set(id, item);
          const action = (verb) => ({
            margin: 0.15,
            verb: t(verb),
            name: t('fan.name'),
            run: () => {
              item.on = !item.on;
            },
            available: () => !context.plugin('furniture-carry', { optional: true })?.isCarried(id)
          });
          const actions = [action('fan.turnOn'), action('fan.turnOff')];
          const offAction = context.register('interactable', `fan.${id}`, {
            action: () => ({ ...actions[Number(item.on)], target: item.target() })
          });
          const offShared =
            value?.shared &&
            context.shared.define(value.shared, {
              read: () => item.on,
              apply: (on) => {
                item.on = on;
              },
              validate: (on) => typeof on === 'boolean'
            });
          return () => {
            fans.delete(id);
            offAction?.();
            if (typeof offShared === 'function') offShared();
          };
        }
      });
      context.on('frame', (dt) => {
        for (const item of fans.values()) {
          item.speed = THREE.MathUtils.damp(item.speed, item.on ? 95 : 0, item.on ? 2 : 1.4, dt);
          if (!item.on && item.speed < 0.01) item.speed = 0;
          item.rotor.rotation.z = (item.rotor.rotation.z + item.speed * dt) % (2 * Math.PI);
        }
      });
      return {
        isOn: (id) => fans.get(id)?.on ?? false,
        toggle: (id) => {
          const item = fans.get(id);
          if (item) item.on = !item.on;
        }
      };
    }
  };
}
