import * as THREE from 'three';

// 足音（音声ファイルを使わず、ノイズを加工して鳴らす）。
// 歩行は「かかと → つま先」の2音、走行は前足部で着く1音にする
let audioCtx = null;
let noiseBuffer = null;

// CC0 の実録音を先に取得し、最初の開閉から使えるようにする。
const rackRecordings = new Map(
  ['rack-open', 'rack-close'].map((name) => [
    name,
    fetch(new URL('../audio/' + name + '.mp3', import.meta.url))
      .then((response) => response.ok ? response.arrayBuffer() : null)
      .catch(() => null)
  ])
);
const decodedRackRecordings = new Map();
function playRackRecording(name) {
  if (!decodedRackRecordings.has(name)) {
    const decoded = rackRecordings.get(name)
      .then((data) => data ? audioCtx.decodeAudioData(data) : null)
      .catch(() => null);
    decodedRackRecordings.set(name, decoded);
  }
  void decodedRackRecordings.get(name).then((buffer) => {
    if (!buffer || audioCtx.state !== 'running') return;
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    source.start();
  });
}
export function getAudio() {
  if (!audioCtx) {
    audioCtx = new AudioContext();
    noiseBuffer = audioCtx.createBuffer(1, Math.round(audioCtx.sampleRate * 0.3), audioCtx.sampleRate);
    const data = noiseBuffer.getChannelData(0);
    // 高音が強すぎないよう、白色ノイズを軽くならす
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = last * 0.6 + (Math.random() * 2 - 1) * 0.4;
      data[i] = last;
    }
  }
  return audioCtx;
}
// ブラウザは操作があるまで音を出せないため、最初の操作で音声を有効にする
['pointerdown', 'keydown', 'touchstart'].forEach((ev) =>
  window.addEventListener(
    ev,
    () => {
      const ctx = getAudio();
      if (ctx.state === 'suspended') ctx.resume();
    },
    { once: true }
  )
);
// 1回の接地音（低い「トッ」と、靴底の短い「カッ」を重ねる）
function footImpact(when, gain, pan, bright) {
  const out = audioCtx.createStereoPanner();
  out.pan.value = pan;
  out.connect(audioCtx.destination);
  const layers = [
    { type: 'lowpass', freq: 260 + 80 * bright, q: 0.7, level: gain, decay: 0.07 },
    { type: 'bandpass', freq: 1800 + 1200 * bright, q: 0.9, level: gain * 0.35, decay: 0.025 }
  ];
  layers.forEach(({ type, freq, q, level, decay }) => {
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    src.playbackRate.value = 0.9 + Math.random() * 0.2;
    const filter = audioCtx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq * (0.9 + Math.random() * 0.2);
    filter.Q.value = q;
    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(level, when + 0.004);
    env.gain.exponentialRampToValueAtTime(0.0005, when + decay);
    src.connect(filter).connect(env).connect(out);
    src.start(when, Math.random() * 0.1);
    src.stop(when + decay + 0.02);
  });
}
// 扉と組み立ての効果音（ノイズと発振音を加工して鳴らす）
export function playSfx(name) {
  if (!audioCtx || audioCtx.state !== 'running') return;
  if (rackRecordings.has(name)) return playRackRecording(name);
  const now = audioCtx.currentTime;
  const noise = (when, type, freq, q, level, decay) => {
    const src = audioCtx.createBufferSource();
    src.buffer = noiseBuffer;
    const filter = audioCtx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const env = audioCtx.createGain();
    env.gain.setValueAtTime(0, when);
    env.gain.linearRampToValueAtTime(level, when + 0.003);
    env.gain.exponentialRampToValueAtTime(0.0005, when + decay);
    src.connect(filter).connect(env).connect(audioCtx.destination);
    src.start(when, Math.random() * 0.1);
    src.stop(when + decay + 0.02);
  };
  switch (name) {
    case 'entrance-open':
      noise(now, 'bandpass', 1600, 1.5, 0.38, 0.035);
      noise(now + 0.035, 'bandpass', 430, 2, 0.27, 0.14);
      break;
    case 'entrance-close':
      noise(now, 'lowpass', 420, 0.8, 0.8, 0.12);
      noise(now + 0.012, 'bandpass', 2600, 1.4, 0.32, 0.045);
      break;
    case 'click': // ツメやレバーが「カチッ」とはまる音
      noise(now, 'bandpass', 3200, 2, 0.5, 0.018);
      noise(now + 0.012, 'bandpass', 2200, 2, 0.3, 0.025);
      break;
    case 'screw': // ドライバーでねじを締める「チチチッ」
      for (let i = 0; i < 7; i++) noise(now + i * 0.045, 'bandpass', 4200 + Math.random() * 600, 3, 0.12, 0.012);
      break;
    case 'thunk': // パーツを置いた音
      noise(now, 'lowpass', 500, 0.8, 0.45, 0.06);
      break;
    case 'beep': {
      // 起動時の「ピッ」
      const osc = audioCtx.createOscillator();
      osc.frequency.value = 1050;
      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0.06, now);
      env.gain.setValueAtTime(0.06, now + 0.16);
      env.gain.linearRampToValueAtTime(0, now + 0.18);
      osc.connect(env).connect(audioCtx.destination);
      osc.start(now);
      osc.stop(now + 0.2);
      break;
    }
    case 'power': {
      // ファンが回り始める「フォーン」
      const src = audioCtx.createBufferSource();
      src.buffer = noiseBuffer;
      src.loop = true;
      const filter = audioCtx.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.setValueAtTime(150, now);
      filter.frequency.exponentialRampToValueAtTime(900, now + 1.2);
      const env = audioCtx.createGain();
      env.gain.setValueAtTime(0, now);
      env.gain.linearRampToValueAtTime(0.08, now + 0.8);
      env.gain.linearRampToValueAtTime(0, now + 2.4);
      src.connect(filter).connect(env).connect(audioCtx.destination);
      src.start(now);
      src.stop(now + 2.5);
      break;
    }
  }
}
export function playFootstep(runAmt, side) {
  if (!audioCtx || audioCtx.state !== 'running') return;
  const now = audioCtx.currentTime;
  const volume = THREE.MathUtils.lerp(0.35, 0.6, runAmt) * (0.85 + Math.random() * 0.3);
  const pan = side * 0.15;
  if (runAmt > 0.5) {
    footImpact(now, volume, pan, 1);
    return;
  }
  footImpact(now, volume, pan, 0);
  footImpact(now + 0.05 + Math.random() * 0.02, volume * 0.45, pan, 0.5);
}
