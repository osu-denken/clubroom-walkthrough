// 照明のスイッチ。部屋ごとの点灯状態、スイッチの操作、マルチプレイでの共有を扱う。
// 部屋の明るさそのもの（シーンのライト）は、isOn を見て利用する側が決める
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

const ON = { bar: 0xffffff, switch: 0xe2e8f0 };
const OFF = { bar: 0x777b80, switch: 0x94a3b8 };

// 照明のスイッチは登録先 light-switch に登録する（部屋の側が、スイッチを作るときに登録する）。
//   host.registries.register('light-switch', 共有状態のキー, { area, target, barMat, switchMat })
//   area: スイッチで点け消しするエリアの ID / target: スイッチの位置（{ x, wz }）/ barMat・switchMat: 点灯で色を変えるマテリアル
// options（config/lights.json）: reach（スイッチに届く距離。既定 0.65 m）
// 座っている・伏せている・床より上にいる間は使わない。
// API: isOn(key)・isLit(areaId)（そのエリアが明るいか。スイッチのないエリアは常に明るい）・toggle(key)
export default function lights({ reach = 0.65 } = {}) {
  return {
    id: 'lights',
    lang,
    setup(context) {
      const { t } = context;
      context.defineRegistry('light-switch');
      const switches = () => context.registry('light-switch').entries();
      const state = new Map();
      const isOn = (key) => state.get(key) ?? true;
      const toggle = (key) => {
        const s = context.registry('light-switch').get(key);
        if (!s) return;
        state.set(key, !isOn(key));
        const colors = isOn(key) ? ON : OFF;
        s.barMat.color.setHex(colors.bar);
        s.switchMat.color.setHex(colors.switch);
        context.emit('lights:change', key, isOn(key));
      };
      const actions = new Map();
      const actionsOf = (key, s) => {
        if (!actions.has(key))
          actions.set(
            key,
            [false, true].map((on) => ({
              target: s.target,
              margin: 0,
              verb: t(on ? 'lights.turnOff' : 'lights.turnOn'),
              name: t('lights.switch'),
              run: () => toggle(key)
            }))
          );
        return actions.get(key);
      };
      const canUse = () => {
        const { player } = context;
        return !player.sitState.active && !player.movement.isProne() && player.group.position.y <= 0;
      };
      const distanceTo = (target) => {
        const p = context.player.group.position;
        return Math.hypot(target.x - p.x, target.wz - p.z);
      };
      context.register('interactable', 'lights', {
        // ドアなどより先に判定し、部屋の中ならどこでも（廊下や空き部屋でも）使えるようにする
        stage: 'first',
        action: () => {
          if (!canUse()) return null;
          const here = context.player.areas.currentId();
          const found = switches().find(([, s]) => s.area === here && distanceTo(s.target) < reach);
          return found ? actionsOf(...found)[Number(isOn(found[0]))] : null;
        }
      });
      // スイッチが登録されたら、その状態を参加者と共有する
      context.on('registry:light-switch', ({ action, id }) => {
        if (action !== 'add') return;
        context.shared.define(id, {
          read: () => isOn(id),
          apply: (value) => {
            if (value !== isOn(id)) toggle(id);
          },
          validate: (value) => typeof value === 'boolean'
        });
      });
      const isLit = (areaId) => switches().every(([key, s]) => s.area !== areaId || isOn(key));
      return { isOn, isLit, toggle };
    }
  };
}
