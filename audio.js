// 部室の効果音。音は各プラグインの assets/ に置き、再生は metaroom の audio プラグインが行う（足音・クリック音は
// audio プラグインの既定の音）。ここでは音ごとの音量を決める
import audio from 'metaroom/plugins/audio';
import { host } from './app.js';

const levels = {
  'doors/rack-open': 1,
  'doors/rack-close': 1,
  'doors/entrance-open': 0.65,
  'doors/entrance-close': 0.72,
  'pc-build/click': 0.42,
  'pc-build/screw': 0.36,
  'pc-build/thunk': 0.52,
  'pc-build/beep': 0.35,
  'pc-build/power': 0.43,
  'achievements/achievement': 0.48
};
host.use(audio({ effects: Object.fromEntries(Object.entries(levels).map(([name, gain]) => [name, { gain }])) }));
const api = host.plugins.get('audio');

// 自分の画面だけで鳴らす効果音。spatial（{ gain, pan }）で音量と左右を変える
export const playSfx = (name, delay = 0, spatial) => api.playSfx(name, { delay, spatial, share: false });
// 部屋の中で鳴る効果音。at（{ x, y, z }）の位置の音として、参加者の画面でも鳴らす
export const playSfxAt = (name, at, options = {}) => api.playSfx(name, { ...options, at });
