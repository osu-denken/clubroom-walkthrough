// 冷蔵庫。上段・下段の扉の開け閉めと、近くで行う操作、マルチプレイでの共有を扱う。
// 形（扉）は部屋の側で作り、ここには振る舞いだけを置く
import * as THREE from 'three';
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

import { Switch } from '../shared/switch.js';

export const lang = { ja_jp, en_us };

// 性質 fridge を付けた物（扉は userData.doors の { upper, lower }）を冷蔵庫にする。objects.json で次のように書く。
//   "fridge": { "shared": 共有する物の ID（扉ごとに .upper・.lower を付ける）, "area": 操作できる部屋, "target": [x, z]（操作の対象の位置。物からの差・m）, "reach": 0.72 }
// 座っている・跳んでいる・床より上にいる間は使わない。しゃがんでいれば下段、立っていれば上段を開け閉めする。
// 扉の音は audio プラグインがあれば、冷蔵庫の位置で鳴らす
export default function fridge() {
  return {
    id: 'fridge',
    lang,
    optional: ['audio'],
    setup(context) {
      const { t } = context;
      const fridges = new Map(); // 物の id → { isOpen, setOpen }
      const allDoors = [];
      const update = (dt) => {
        for (const door of allDoors) {
          const goal = door.userData.open ? Math.PI / 2 : 0;
          door.rotation.y += THREE.MathUtils.clamp(goal - door.rotation.y, -dt * 3, dt * 3);
        }
      };
      context.hooks.on('frame', update);
      const canUse = () => {
        const { player } = context;
        return !player.sitState.active && !player.movement.jump.active && player.group.position.y <= 0;
      };
      const part = () => (context.player.movement.state.crouchBlend > 0.45 ? 'lower' : 'upper');
      context.register('object-trait', 'fridge', {
        apply({ id, value = {}, object }) {
          const {
            shared = `fridge.${id}`,
            area,
            target: [dx, dz] = [0, 0],
            reach = 0.72
          } = value === true ? {} : value;
          const doors = object.userData.doors;
          // 扉は開け閉めするため、行列の再計算を止めない（metaroom の freezeStatic）
          for (const door of Object.values(doors)) door.userData.moving = true;
          allDoors.push(...Object.values(doors));
          const point = object.localToWorld(new THREE.Vector3(dx, 0, dz));
          const target = { x: point.x, z: point.z, wz: point.z };
          const latches = Object.fromEntries(Object.keys(doors).map((name) => [name, new Switch()]));
          const isOpen = (name) => latches[name]?.on ?? false;
          const setOpen = (name, open) => context.entities.perform(latches[name], 'set', open);
          fridges.set(id, { isOpen, setOpen });
          const playSfx = (name) =>
            context
              .plugin('audio', { optional: true })
              ?.playSfx(`doors/${name}`, { at: { x: target.x, y: 1, z: target.z } });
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
          const offs = [
            context.register('interactable', `fridge.${id}`, {
              // 冷蔵庫の前では、近くのほかの物より優先する
              stage: 'override',
              action: () => {
                if (!canUse() || (area && context.player.rooms.currentId() !== area)) return null;
                const name = part();
                return actions[name][Number(isOpen(name))];
              }
            })
          ];
          for (const [name, latch] of Object.entries(latches))
            offs.push(
              context.entities.place(`${shared}.${name}`, latch, {
                prompts: false,
                onChange: () => {
                  doors[name].userData.open = latch.on;
                }
              })
            );
          return () => {
            fridges.delete(id);
            for (const off of offs) if (typeof off === 'function') off();
            for (const door of Object.values(doors)) allDoors.splice(allDoors.indexOf(door), 1);
          };
        }
      });
      // name は扉（upper・lower）
      return {
        update,
        isOpen: (id, name) => fridges.get(id)?.isOpen(name) ?? false,
        setOpen: (id, name, open) => fridges.get(id)?.setOpen(name, open)
      };
    }
  };
}
