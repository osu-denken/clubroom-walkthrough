import * as THREE from 'three';

// 足音（音声ファイルを使わず、ノイズを加工して鳴らす）。
// 歩行は「かかと → つま先」の2音、走行は前足部で着く1音にする
let audioCtx = null;
let noiseBuffer = null;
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
  // 金属板の打音。倍音が整数倍からずれるので、ベルのような単音にならない。
  const metalStrike = (when, gain, decay, pitch = 1) => {
    for (const [frequency, level] of [[613, 0.46], [1049, 0.28], [1763, 0.18], [2819, 0.08]]) {
      const oscillator = audioCtx.createOscillator();
      oscillator.frequency.value = frequency * pitch;
      const envelope = audioCtx.createGain();
      const tail = decay * (frequency < 1100 ? 1 : 0.55);
      envelope.gain.setValueAtTime(0.0001, when);
      envelope.gain.exponentialRampToValueAtTime(gain * level, when + 0.002);
      envelope.gain.exponentialRampToValueAtTime(0.0001, when + tail);
      oscillator.connect(envelope).connect(audioCtx.destination);
      oscillator.start(when);
      oscillator.stop(when + tail);
    }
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
    case 'rack-unlatch':
      // ハンドルを引き、留め金が戻る短い二段の音。
      noise(now, 'bandpass', 1400, 2.5, 0.28, 0.036);
      noise(now + 0.035, 'bandpass', 3700, 2.2, 0.32, 0.028);
      metalStrike(now + 0.037, 0.085, 0.09, 1.22);
      break;
    case 'rack-hinge':
      // 蝶番の擦れと、動き出した薄い板の小さな振動。
      noise(now + 0.025, 'bandpass', 630, 2.1, 0.13, 0.13);
      noise(now + 0.106, 'bandpass', 1130, 4.3, 0.105, 0.15);
      noise(now + 0.174, 'bandpass', 1780, 3.8, 0.065, 0.092);
      break;
    case 'rack-open-stop':
      noise(now, 'bandpass', 1040, 1.7, 0.16, 0.047);
      metalStrike(now + 0.007, 0.065, 0.10, 0.74);
      break;
    case 'rack-close':
      // 枠に当たる重い音、留め金の衝突、金属板の小さなびびり。
      noise(now, 'lowpass', 395, 0.9, 0.48, 0.088);
      noise(now, 'bandpass', 1120, 1.35, 0.42, 0.072);
      metalStrike(now + 0.004, 0.21, 0.21, 0.72);
      noise(now + 0.039, 'bandpass', 3050, 2.5, 0.39, 0.043);
      metalStrike(now + 0.042, 0.11, 0.12, 1.18);
      noise(now + 0.077, 'bandpass', 1750, 3.7, 0.16, 0.085);
      noise(now + 0.112, 'bandpass', 2470, 3.5, 0.075, 0.052);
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
