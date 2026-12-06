import { createElement } from './util.js';
import { getAudio } from './audio.js';

// ------------------------------------------
// 達成の表示（アイテムをすべて集めた・PCを完成させた）。紙吹雪と短いファンファーレを添える
// ------------------------------------------
const CONFETTI_COLORS = ['#38bdf8', '#a78bfa', '#f472b6', '#facc15', '#4ade80'];
let achievementTimer = null;
export function showAchievement(icon, title, detail) {
  document.querySelector('.achievement')?.remove();
  const box = createElement('div', 'achievement');
  box.innerHTML = `<i class="achievement-icon fa-solid fa-${icon}"></i><div class="achievement-label">達成</div>`;
  box.append(
    createElement('div', 'achievement-title', { textContent: title }),
    createElement('div', 'achievement-detail', { textContent: detail })
  );
  for (let i = 0; i < 40; i++) {
    const piece = createElement('span', 'confetti');
    piece.style.left = `${Math.random() * 100}%`;
    piece.style.background = CONFETTI_COLORS[i % CONFETTI_COLORS.length];
    piece.style.animationDelay = `${Math.random() * 0.6}s`;
    piece.style.setProperty('--drift', `${(Math.random() - 0.5) * 160}px`);
    piece.style.setProperty('--spin', `${360 + Math.random() * 720}deg`);
    box.append(piece);
  }
  box.addEventListener('click', () => box.remove());
  document.body.append(box);
  clearTimeout(achievementTimer);
  achievementTimer = setTimeout(() => {
    box.classList.add('is-leaving');
    setTimeout(() => box.remove(), 400);
  }, 5000);
  playFanfare();
}
// ド・ミ・ソ・ドの分散和音を三角波で鳴らす
function playFanfare() {
  const ctx = getAudio();
  const t0 = ctx.currentTime + 0.05;
  [523.25, 659.25, 783.99, 1046.5].forEach((f, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = t0 + i * 0.11;
    const len = i === 3 ? 0.7 : 0.18;
    osc.type = 'triangle';
    osc.frequency.value = f;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.12, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + len);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + len + 0.05);
  });
}
