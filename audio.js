// 部室の効果音と足音。再生は metaroom の audio プラグインが行う（自分と参加者の足音はプラグインが鳴らす）
import audio from 'metaroom/plugins/audio';
import { host } from './app.js';

const url = (name) => new URL(`./audio/${name}.mp3`, import.meta.url).href;
const levels = {
  'rack-open': 1,
  'rack-close': 1,
  'entrance-open': 0.65,
  'entrance-close': 0.72,
  click: 0.42,
  screw: 0.36,
  thunk: 0.52,
  beep: 0.35,
  power: 0.43,
  achievement: 0.48
};
host.use(
  audio({
    effects: Object.fromEntries(Object.entries(levels).map(([name, gain]) => [name, { url: url(name), gain }])),
    footsteps: ['footstep-1', 'footstep-2', 'footstep-3'].map(url),
    // 設定画面で音量を変えたときに鳴らす音
    testSound: 'click'
  })
);
const api = host.plugins.get('audio');

// 設定画面の「サウンド」で変える全体の音量（0〜1）
export let masterVolume = api.volume();
export function setMasterVolume(value) {
  api.setVolume(value);
  masterVolume = value;
}
// 自分の画面だけで鳴らす効果音
export const playSfx = (name, delay = 0) => api.playSfx(name, { delay });
// 部屋の中で鳴る効果音。at（{ x, y, z }）の位置の音として、参加者の画面でも鳴らす
export const playSfxAt = (name, at, options = {}) => api.playSfx(name, { ...options, at });
