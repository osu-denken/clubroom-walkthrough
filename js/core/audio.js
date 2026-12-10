import { loadPref, savePref } from 'metaroom/prefs.js';
const effectLevels = {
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
const footsteps = ['footstep-1', 'footstep-2', 'footstep-3'];
const recordings = new Map(
  [...Object.keys(effectLevels), ...footsteps].map((name) => [
    name,
    fetch(new URL(`../../audio/${name}.mp3`, import.meta.url))
      .then((response) => (response.ok ? response.arrayBuffer() : null))
      .catch(() => null)
  ])
);
const buffers = new Map();
let audioCtx;
// 設定画面の「サウンド」で変える全体の音量（0〜1）
export let masterVolume = loadPref('volume', 1, (v) => v >= 0 && v <= 1);
export function setMasterVolume(value) {
  masterVolume = value;
  savePref('volume', value);
}
let lastFootstep = -1;

function getAudio() {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    for (const [name, recording] of recordings) {
      buffers.set(
        name,
        recording.then((data) => (data ? audioCtx.decodeAudioData(data) : null)).catch(() => null)
      );
    }
  }
  return audioCtx;
}

// ブラウザは最初のユーザー操作まで音声を再生できない。
for (const event of ['pointerdown', 'keydown', 'touchstart']) {
  window.addEventListener(
    event,
    () => {
      const ctx = getAudio();
      if (ctx.state === 'suspended') void ctx.resume().catch(() => {});
    },
    { capture: true, once: true }
  );
}

function playRecording(name, { gain, delay = 0, pan = 0, rate = 1 }) {
  if (!audioCtx || masterVolume <= 0) return;
  const when = audioCtx.currentTime + delay;
  void buffers.get(name)?.then((buffer) => {
    if (!buffer || audioCtx.state !== 'running') return;
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.playbackRate.value = rate;
    const level = audioCtx.createGain();
    level.gain.value = gain * masterVolume;
    source.connect(level);
    if (pan && audioCtx.createStereoPanner) {
      const panner = audioCtx.createStereoPanner();
      panner.pan.value = pan;
      level.connect(panner).connect(audioCtx.destination);
    } else {
      level.connect(audioCtx.destination);
    }
    source.start(Math.max(when, audioCtx.currentTime));
  });
}

export function playSfx(name, delay = 0) {
  const gain = effectLevels[name];
  if (gain !== undefined) playRecording(name, { gain, delay });
}

export function playFootstep(runAmt, side, { gain = 1, pan = 0 } = {}) {
  if (gain <= 0) return;
  if (lastFootstep < 0) lastFootstep = Math.floor(Math.random() * footsteps.length);
  else lastFootstep = (lastFootstep + 1 + Math.floor(Math.random() * (footsteps.length - 1))) % footsteps.length;
  playRecording(footsteps[lastFootstep], {
    gain: gain * (0.28 + 0.23 * runAmt) * (0.88 + Math.random() * 0.24),
    pan: Math.max(-1, Math.min(1, pan + side * 0.15)),
    rate: 0.94 + 0.13 * runAmt + Math.random() * 0.09
  });
}
