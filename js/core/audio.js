// 部室の効果音と足音。再生は metaroom の createAudio が行う
import { createAudio } from 'metaroom/audio.js';

const url = (name) => new URL(`../../audio/${name}.mp3`, import.meta.url).href;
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
const audio = createAudio({
  effects: Object.fromEntries(Object.entries(levels).map(([name, gain]) => [name, { url: url(name), gain }])),
  footsteps: ['footstep-1', 'footstep-2', 'footstep-3'].map(url)
});

// 設定画面の「サウンド」で変える全体の音量（0〜1）
export let masterVolume = audio.volume();
export function setMasterVolume(value) {
  audio.setVolume(value);
  masterVolume = value;
}
export const playSfx = audio.playSfx;
export const playFootstep = audio.playFootstep;
