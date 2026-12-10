// 扇風機。電源の入り切りと羽根の回転、近くで行う操作、マルチプレイでの共有を扱う。
// 形（羽根の rotor）は部屋の側で作り、ここには振る舞いだけを置く
import * as THREE from 'three';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

// rotor: 回す羽根 / target: 操作の対象の位置 / isCarried(): 持ち運び中か
export default function fan({ rotor, target, isCarried = () => false, sharedKey = 'fan' }) {
  return {
    id: 'fan',
    setup(context) {
      const { t } = context;
      let on = false;
      let speed = 0;
      const toggle = () => {
        on = !on;
      };
      context.on('frame', (dt) => {
        speed = THREE.MathUtils.damp(speed, on ? 95 : 0, on ? 2 : 1.4, dt);
        if (!on && speed < 0.01) speed = 0;
        rotor.rotation.z = (rotor.rotation.z + speed * dt) % (2 * Math.PI);
      });
      const action = (verb) => ({
        target,
        margin: 0.15,
        verb: t(verb),
        name: t('fan.name'),
        run: toggle,
        available: () => !isCarried()
      });
      const onAction = action('fan.turnOn');
      const offAction = action('fan.turnOff');
      context.register('interactable', 'fan', { action: () => (on ? offAction : onAction) });
      context.shared.define(sharedKey, {
        read: () => on,
        apply: (value) => {
          if (value !== on) toggle();
        },
        validate: (value) => typeof value === 'boolean'
      });
      return { isOn: () => on, toggle };
    }
  };
}
