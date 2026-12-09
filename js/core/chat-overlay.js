import { createElement } from './util.js';

// ==========================================
// チャット（画面左下に重ねて表示する）
// - 届いた発言は数秒間表示し、徐々に消す
// - チャットのキー（初期値は T）で入力欄を開き、Enter で送信、Esc で閉じる。開いている間は過去の発言も表示する
// 送受信は multiplayer.js が担当し、この画面とはイベントでやり取りする
//   送信: window に 'chat-send'（detail: 文字列）
//   表示: showChatMessage()
// ==========================================
const MAX_LINES = 100;
const VISIBLE_MS = 8000; // 発言を表示しておく時間
const FADE_MS = 1500; // 消えるまでの時間
export const MAX_CHAT_LENGTH = 200;

const root = createElement('div', 'chat-overlay');
root.setAttribute('aria-label', 'チャット');
const log = createElement('ol', 'chat-overlay-log');
log.setAttribute('aria-live', 'polite');
const form = createElement('form', 'chat-overlay-form');
const input = createElement('input', 'chat-overlay-input', {
  type: 'text',
  maxLength: MAX_CHAT_LENGTH,
  autocomplete: 'off',
  placeholder: 'メッセージを入力して Enter（Esc で閉じる）'
});
input.setAttribute('aria-label', 'チャットのメッセージ');
input.setAttribute('enterkeyhint', 'send');
form.append(input);
root.append(log, form);
document.body.append(root);

export let chatOpen = false;

export function openChat() {
  if (chatOpen) return;
  chatOpen = true;
  document.exitPointerLock?.();
  root.classList.add('is-open');
  input.value = '';
  // 開くキーの文字が入力欄に入らないよう、次のフレームで移る
  requestAnimationFrame(() => input.focus());
  log.scrollTop = log.scrollHeight;
}
export function closeChat() {
  if (!chatOpen) return;
  chatOpen = false;
  root.classList.remove('is-open');
  input.blur();
  log.scrollTop = log.scrollHeight;
}

// kind: chat（発言）/ self（自分の発言）/ system（参加・退出などのお知らせ）
export function showChatMessage({ name = '', text, kind = 'chat' }) {
  const line = createElement('li', `chat-overlay-line is-${kind}`);
  if (name) line.append(createElement('span', 'chat-overlay-name', { textContent: name }));
  line.append(document.createTextNode(text));
  log.append(line);
  while (log.children.length > MAX_LINES) log.firstElementChild.remove();
  log.scrollTop = log.scrollHeight;
  // 入力欄を閉じている間は、一定時間で薄くして隠す
  setTimeout(() => line.classList.add('is-fading'), VISIBLE_MS);
  setTimeout(() => line.classList.add('is-old'), VISIBLE_MS + FADE_MS);
}

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (text) window.dispatchEvent(new CustomEvent('chat-send', { detail: text }));
  closeChat();
});
input.addEventListener('keydown', (e) => {
  // 部屋の操作キーやメニューの Esc として扱わない
  e.stopPropagation();
  if (e.key === 'Escape') {
    e.preventDefault();
    closeChat();
  }
});
input.addEventListener('keyup', (e) => e.stopPropagation());
input.addEventListener('blur', () => {
  if (chatOpen && !input.value.trim()) closeChat();
});
for (const type of ['pointerdown', 'wheel', 'touchstart']) root.addEventListener(type, (e) => e.stopPropagation());

// スマートフォンなどキーボードのない環境向けのボタン
const button = createElement('button', 'btn');
button.type = 'button';
button.title = 'チャット';
button.innerHTML = '<i class="icon fa-solid fa-comment" aria-hidden="true"></i><span>チャット</span>';
button.addEventListener('click', () => (chatOpen ? closeChat() : openChat()));
document.querySelector('.toolbar')?.append(button);
