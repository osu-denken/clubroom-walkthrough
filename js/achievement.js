import { createElement } from './util.js';
import { getAudio } from './audio.js';

// ------------------------------------------
// アイテムの全回収と、自作PCの初回起動を知らせる
// ------------------------------------------
let achievementTimer = null;
export function showAchievement(icon, title, detail) {
  document.querySelector('.achievement')?.remove();
  const box = createElement('div', 'achievement');
  box.setAttribute('role', 'status');
  const symbol = createElement('i', `achievement-icon fa-solid fa-${icon}`);
  symbol.setAttribute('aria-hidden', 'true');
  const text = createElement('div');
  text.append(
    createElement('div', 'achievement-title', { textContent: title }),
    createElement('div', 'achievement-detail', { textContent: detail })
  );
  box.append(symbol, text);
  document.body.append(box);
  clearTimeout(achievementTimer);
  achievementTimer = setTimeout(() => {
    box.classList.add('is-leaving');
    setTimeout(() => box.remove(), 400);
  }, 5000);
  playCompletionChime(icon === 'computer');
}

function playCompletionChime(isPc) {
  const ctx = getAudio();
  if (ctx.state !== 'running') return;
  // PCは起動ビープに続く和音、アイテム回収はすぐに鳴るベル風の音。
  const start = ctx.currentTime + (isPc ? 0.63 : 0.025);
  const notes = isPc
    ? [
        [50, 0, 0.44],
        [57, 0.12, 0.52],
        [62, 0.29, 0.85],
        [66, 0.29, 0.75],
        [69, 0.36, 0.65]
      ]
    : [
        [67, 0, 0.32],
        [71, 0.11, 0.35],
        [74, 0.24, 0.68],
        [79, 0.32, 0.58]
      ];
  notes.forEach(([note, offset, length]) => {
    const frequency = 440 * 2 ** ((note - 69) / 12);
    const at = start + offset;
    const partials = isPc
      ? [
          [1, 0.042, length],
          [2, 0.01, length * 0.45]
        ]
      : [
          [1, 0.046, length],
          [2.76, 0.012, 0.15]
        ];
    partials.forEach(([ratio, volume, decay]) => {
      const oscillator = ctx.createOscillator();
      const envelope = ctx.createGain();
      oscillator.frequency.value = frequency * ratio;
      envelope.gain.setValueAtTime(0, at);
      envelope.gain.linearRampToValueAtTime(volume, at + (isPc ? 0.035 : 0.008));
      envelope.gain.exponentialRampToValueAtTime(0.0001, at + decay);
      oscillator.connect(envelope).connect(ctx.destination);
      oscillator.start(at);
      oscillator.stop(at + decay + 0.02);
    });
  });
}
