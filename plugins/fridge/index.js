// 冷蔵庫。上段・下段の扉の開け閉めと、近くで行う操作、マルチプレイでの共有を扱う。
// 形（扉）は部屋の側で作り、ここには振る舞いだけを置く
import * as THREE from 'three';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

// doors: { upper, lower } の扉 / target: 操作の対象の位置
// canUse(): 操作できる状態か / part(): しゃがんでいれば 'lower'、立っていれば 'upper' / playSfx(name)
export default function fridge({
  doors,
  target,
  reach = 0.72,
  canUse,
  part,
  playSfx = () => {},
  sharedKey = 'fridge'
}) {
  return {
    id: 'fridge',
    setup(context) {
      const { t } = context;
      const isOpen = (name) => !!doors[name]?.userData.open;
      const setOpen = (name, open) => {
        if (!Object.hasOwn(doors, name) || typeof open !== 'boolean') return;
        doors[name].userData.open = open;
      };
      const update = (dt) => {
        for (const door of Object.values(doors)) {
          const goal = door.userData.open ? Math.PI / 2 : 0;
          door.rotation.y += THREE.MathUtils.clamp(goal - door.rotation.y, -dt * 3, dt * 3);
        }
      };
      context.on('frame', update);
      // 扉ごとに、開ける・閉める操作を用意しておく
      const actions = Object.fromEntries(
        Object.keys(doors).map((name) => [
          name,
          [false, true].map((open) => ({
            target,
            margin: 0,
            verb: t(open ? 'fridge.close' : 'fridge.open'),
            name: t(`fridge.${name}`),
            reach,
            run: () => {
              setOpen(name, !open);
              playSfx(open ? 'rack-close' : 'rack-open');
            }
          }))
        ])
      );
      context.register('interactable', 'fridge', {
        // 冷蔵庫の前では、近くのほかの物より優先する
        stage: 'override',
        action: () => {
          if (!canUse()) return null;
          const name = part();
          return actions[name][Number(isOpen(name))];
        }
      });
      for (const name of Object.keys(doors)) {
        context.shared.define(`${sharedKey}.${name}`, {
          read: () => isOpen(name),
          apply: (value) => setOpen(name, value),
          validate: (value) => typeof value === 'boolean'
        });
      }
      return { isOpen, setOpen, update };
    }
  };
}
