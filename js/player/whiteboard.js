import { whiteboardTex } from '../../structure/room.js';
import { createElement, showToast } from '../core/util.js';
import { onDialogClose, openDialog } from './dialog.js';

// ==========================================
// ホワイトボード（部屋の板の絵。描いた内容はブラウザーに保存し、マルチプレイでは共有する）
// ==========================================
const whiteboardCanvas = whiteboardTex.image;
const whiteboardCtx = whiteboardCanvas.getContext('2d');
const whiteboardDefault = whiteboardCtx.getImageData(0, 0, whiteboardCanvas.width, whiteboardCanvas.height);
const WHITEBOARD_KEY = 'clubroom-walkthrough:whiteboard';
let whiteboardRevision = 0;
let whiteboardSnapshot = whiteboardCanvas.toDataURL('image/png');
export const readWhiteboard = () => whiteboardSnapshot;
export function applyWhiteboard(value) {
  whiteboardSnapshot = value;
  const revision = ++whiteboardRevision;
  const img = new Image();
  img.onload = () => {
    if (revision !== whiteboardRevision) return;
    if (img.width !== whiteboardCanvas.width || img.height !== whiteboardCanvas.height) return;
    whiteboardCtx.drawImage(img, 0, 0);
    whiteboardTex.needsUpdate = true;
    window.dispatchEvent(new Event('whiteboard-remote-update'));
  };
  img.src = value;
}
try {
  const saved = localStorage.getItem(WHITEBOARD_KEY);
  if (saved) {
    const img = new Image();
    img.onload = () => {
      if (whiteboardRevision !== 0) return;
      whiteboardCtx.drawImage(img, 0, 0, whiteboardCanvas.width, whiteboardCanvas.height);
      whiteboardTex.needsUpdate = true;
      whiteboardSnapshot = whiteboardCanvas.toDataURL('image/png');
    };
    img.src = saved;
  }
} catch {}
function saveWhiteboard() {
  whiteboardTex.needsUpdate = true;
  whiteboardSnapshot = whiteboardCanvas.toDataURL('image/png');
  try {
    localStorage.setItem(WHITEBOARD_KEY, whiteboardSnapshot);
  } catch {
    showToast('ホワイトボードの保存に失敗しました');
  }
}
export function openWhiteboard() {
  const panel = createElement('div', '');
  const toolbar = createElement('div', '');
  Object.assign(toolbar.style, {
    display: 'flex',
    flexWrap: 'wrap',
    gap: '8px',
    alignItems: 'center',
    marginBottom: '8px'
  });
  const canvas = document.createElement('canvas');
  canvas.width = whiteboardCanvas.width;
  canvas.height = whiteboardCanvas.height;
  Object.assign(canvas.style, {
    display: 'block',
    width: 'auto',
    height: 'auto',
    maxWidth: '100%',
    maxHeight: '48dvh',
    margin: 'auto',
    background: '#f8fafc',
    touchAction: 'none',
    cursor: 'crosshair',
    border: '1px solid #94a3b8'
  });
  canvas.setAttribute('aria-label', 'ホワイトボードの描画領域');
  const ctx = canvas.getContext('2d');
  ctx.drawImage(whiteboardCanvas, 0, 0);
  const sync = () => {
    whiteboardRevision++;
    whiteboardCtx.drawImage(canvas, 0, 0);
    whiteboardTex.needsUpdate = true;
  };
  const color = document.createElement('input');
  color.type = 'color';
  color.value = '#1e293b';
  color.setAttribute('aria-label', 'ペンの色');
  const size = document.createElement('select');
  size.setAttribute('aria-label', 'ペンの太さ');
  for (const [value, label] of [
    [2, '細'],
    [4, '中'],
    [8, '太'],
    [16, '極太']
  ]) {
    size.add(new Option(label, value));
  }
  size.value = '4';
  let erasing = false;
  const button = (label, fn) => {
    const b = createElement('button', 'btn', { type: 'button', textContent: label });
    b.addEventListener('click', fn);
    return b;
  };
  const eraser = button('消しゴム', () => {
    erasing = !erasing;
    eraser.textContent = erasing ? 'ペンに戻す' : '消しゴム';
    eraser.setAttribute('aria-pressed', String(erasing));
  });
  color.addEventListener('input', () => {
    erasing = false;
    eraser.textContent = '消しゴム';
    eraser.setAttribute('aria-pressed', 'false');
  });
  const undo = [];
  const remember = () => {
    undo.push(ctx.getImageData(0, 0, canvas.width, canvas.height));
    if (undo.length > 20) undo.shift();
  };
  const commit = () => {
    sync();
    saveWhiteboard();
  };
  toolbar.append(
    color,
    size,
    eraser,
    button('元に戻す', () => {
      if (undo.length) {
        ctx.putImageData(undo.pop(), 0, 0);
        commit();
      }
    }),
    button('全消去', () => {
      remember();
      ctx.fillStyle = '#f8fafc';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      commit();
    }),
    button('初期状態', () => {
      remember();
      ctx.putImageData(whiteboardDefault, 0, 0);
      commit();
    })
  );
  let pointer = null;
  let last = null;
  const point = (e) => {
    const rect = canvas.getBoundingClientRect();
    return [
      ((e.clientX - rect.left) * canvas.width) / rect.width,
      ((e.clientY - rect.top) * canvas.height) / rect.height
    ];
  };
  const draw = (p) => {
    ctx.strokeStyle = erasing ? '#f8fafc' : color.value;
    ctx.lineWidth = erasing ? Math.max(12, Number(size.value)) : Number(size.value);
    ctx.lineCap = ctx.lineJoin = 'round';
    ctx.beginPath();
    ctx.moveTo(last[0], last[1]);
    ctx.lineTo(p[0] + (p[0] === last[0] && p[1] === last[1] ? 0.01 : 0), p[1]);
    ctx.stroke();
    last = p;
    sync();
  };
  canvas.addEventListener('pointerdown', (e) => {
    if (pointer !== null || e.button !== 0) return;
    e.preventDefault();
    remember();
    pointer = e.pointerId;
    canvas.setPointerCapture(pointer);
    last = point(e);
    draw(last);
  });
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId === pointer) draw(point(e));
  });
  const finish = (e) => {
    if (e.pointerId !== pointer) return;
    pointer = null;
    last = null;
    saveWhiteboard();
  };
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) canvas.addEventListener(type, finish);
  const refresh = () => {
    if (pointer === null) {
      ctx.drawImage(whiteboardCanvas, 0, 0);
      undo.length = 0;
    }
  };
  panel.append(toolbar, canvas);
  if (!openDialog('whiteboard', 'ホワイトボード', panel)) return;
  window.addEventListener('whiteboard-remote-update', refresh);
  onDialogClose(() => window.removeEventListener('whiteboard-remote-update', refresh));
}
