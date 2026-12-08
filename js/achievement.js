import { createElement } from './util.js';
import { playSfx } from './audio.js';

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
  playSfx('achievement', icon === 'computer' ? 0.63 : 0.025);
}
