// 照明のスイッチ。部屋ごとの点灯状態、スイッチの操作、マルチプレイでの共有を扱う。
// 部屋の明るさそのもの（シーンのライト）は、isOn を見て利用する側が決める
import en_us from './lang/en_us.json';
import ja_jp from './lang/ja_jp.json';

export const lang = { ja_jp, en_us };

const ON = { bar: 0xffffff, switch: 0xe2e8f0 };
const OFF = { bar: 0x777b80, switch: 0x94a3b8 };

// switches: [{ key, area, target, barMat, switchMat }]
//   key: 共有状態のキー / area: スイッチで点け消しするエリアの ID / target: スイッチの位置
// currentArea(): 今いるエリアの ID / canUse(): 操作できる姿勢か / reach: スイッチに届く距離 / distanceTo(target)
// isLit(areaId) で、そのエリアが明るいか（スイッチのないエリアは常に明るい）を返す
export default function lights({ switches, currentArea, canUse = () => true, reach = 0.65, distanceTo }) {
  return {
    id: 'lights',
    lang,
    setup(context) {
      const { t } = context;
      const state = new Map(switches.map((s) => [s.key, true]));
      const byKey = new Map(switches.map((s) => [s.key, s]));
      const isOn = (key) => state.get(key) ?? true;
      const toggle = (key) => {
        const s = byKey.get(key);
        if (!s) return;
        state.set(key, !isOn(key));
        const colors = isOn(key) ? ON : OFF;
        s.barMat.color.setHex(colors.bar);
        s.switchMat.color.setHex(colors.switch);
        context.emit('lights:change', key, isOn(key));
      };
      const actions = new Map(
        switches.map((s) => [
          s.key,
          [false, true].map((on) => ({
            target: s.target,
            margin: 0,
            verb: t(on ? 'lights.turnOff' : 'lights.turnOn'),
            name: t('lights.switch'),
            run: () => toggle(s.key)
          }))
        ])
      );
      context.register('interactable', 'lights', {
        // ドアなどより先に判定し、部屋の中ならどこでも（廊下や空き部屋でも）使えるようにする
        stage: 'first',
        action: () => {
          if (!canUse()) return null;
          const s = switches.find(
            (candidate) => candidate.area === currentArea() && distanceTo(candidate.target) < reach
          );
          return s ? actions.get(s.key)[Number(isOn(s.key))] : null;
        }
      });
      for (const s of switches) {
        context.shared.define(s.key, {
          read: () => isOn(s.key),
          apply: (value) => {
            if (value !== isOn(s.key)) toggle(s.key);
          },
          validate: (value) => typeof value === 'boolean'
        });
      }
      const isLit = (areaId) => switches.every((s) => s.area !== areaId || isOn(s.key));
      return { isOn, isLit, toggle };
    }
  };
}
