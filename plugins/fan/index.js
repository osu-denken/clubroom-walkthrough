// 扇風機。電源の入り切りと羽根の回転、近くで行う操作、マルチプレイでの共有を扱う。
// 形（羽根の rotor）は部屋の側で作り、ここには振る舞いだけを置く
import * as THREE from 'three';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

import { Switch } from '../shared/switch.js';

export const lang = { ja_jp, en_us };

// 性質 fan を付けた物（羽根は userData.rotor）を扇風機にする。objects.json で { "fan": { "shared": 共有する物の ID } } と書く。
// 持ち運べる物なら、持ち運んでいる間は操作しない（furniture-carry プラグインがあれば）
export default function fan() {
  return {
    id: 'fan',
    lang,
    optional: ['furniture-carry'],
    setup(context) {
      const { t } = context;
      const fans = new Map();
      const toggle = ({ power }) => context.entities.perform(power, 'set', !power.on);
      context.register('object-trait', 'fan', {
        apply({ id, value, object, objects }) {
          const rotor = object.userData.rotor;
          // 羽根は回すため、行列の再計算を止めない（metaroom の freezeStatic）
          rotor.userData.moving = true;
          const position = object.getWorldPosition(new THREE.Vector3());
          const item = {
            power: new Switch(),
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
              toggle(item);
            },
            available: () => !context.plugin('furniture-carry', { optional: true })?.isCarried(id)
          });
          const actions = [action('fan.turnOn'), action('fan.turnOff')];
          const offAction = context.register('interactable', `fan.${id}`, {
            action: () => ({ ...actions[Number(item.power.on)], target: item.target() })
          });
          const offShared = context.entities.place(value?.shared ?? `fan.${id}`, item.power, { prompts: false });
          return () => {
            fans.delete(id);
            offAction?.();
            offShared();
          };
        }
      });
      context.hooks.on('frame', (dt) => {
        for (const item of fans.values()) {
          item.speed = THREE.MathUtils.damp(item.speed, item.power.on ? 95 : 0, item.power.on ? 2 : 1.4, dt);
          if (!item.power.on && item.speed < 0.01) item.speed = 0;
          item.rotor.rotation.z = (item.rotor.rotation.z + item.speed * dt) % (2 * Math.PI);
        }
      });
      return {
        isOn: (id) => fans.get(id)?.power.on ?? false,
        toggle: (id) => {
          const item = fans.get(id);
          if (item) toggle(item);
        }
      };
    }
  };
}
