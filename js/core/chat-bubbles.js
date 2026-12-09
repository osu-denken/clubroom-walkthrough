import * as THREE from 'three';
import { createElement } from './util.js';

// ==========================================
// チャットの吹き出し（発言した人の頭の上に、数秒間表示する）
// 3D の位置を毎フレーム画面の座標へ変換し、HTML の要素を重ねる
// ==========================================
const BASE_MS = 5000;
const PER_CHAR_MS = 60;
const MAX_MS = 12000;
const FADE_MS = 600;
const MAX_DISTANCE = 14; // これより遠い吹き出しは表示しない
const MIN_DISTANCE = 0.6; // カメラに近すぎるとき（1人称の自分など）は表示しない

const layer = createElement('div', 'chat-bubble-layer');
document.body.append(layer);
const bubbles = new Map(); // key → { el, until, getPosition }
const tmp = new THREE.Vector3();

// getPosition(target) は、頭の上の位置を target に入れて返す。表示しないときは null を返す
export function showChatBubble(key, text, getPosition) {
  let bubble = bubbles.get(key);
  if (!bubble) {
    bubble = { el: createElement('div', 'chat-bubble') };
    layer.append(bubble.el);
    bubbles.set(key, bubble);
  }
  bubble.el.textContent = text;
  bubble.el.classList.remove('is-fading');
  bubble.getPosition = getPosition;
  bubble.until = performance.now() + Math.min(MAX_MS, BASE_MS + text.length * PER_CHAR_MS);
}

export function removeChatBubble(key) {
  bubbles.get(key)?.el.remove();
  bubbles.delete(key);
}

export function updateChatBubbles(camera) {
  if (!bubbles.size) return;
  const now = performance.now();
  for (const [key, bubble] of bubbles) {
    if (now > bubble.until) {
      removeChatBubble(key);
      continue;
    }
    const position = bubble.getPosition(tmp);
    const distance = position ? position.distanceTo(camera.position) : 0;
    if (!position || distance < MIN_DISTANCE || distance > MAX_DISTANCE) {
      bubble.el.hidden = true;
      continue;
    }
    position.project(camera);
    if (position.z > 1 || Math.abs(position.x) > 1.2 || Math.abs(position.y) > 1.2) {
      bubble.el.hidden = true;
      continue;
    }
    bubble.el.hidden = false;
    const x = ((position.x + 1) / 2) * window.innerWidth;
    const y = ((1 - position.y) / 2) * window.innerHeight;
    const scale = THREE.MathUtils.clamp(2.5 / distance, 0.6, 1);
    bubble.el.style.transform = `translate(${x}px, ${y}px) translate(-50%, -100%) scale(${scale})`;
    bubble.el.classList.toggle('is-fading', bubble.until - now < FADE_MS);
  }
}
