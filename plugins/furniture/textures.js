// 部室の家具に貼る絵（キャンバスで描くテクスチャ）
import * as THREE from 'three';
import { makeCanvasTexture } from '../../rooms/common/geometry.js';

// 掲示紙画像。白い余白だけ既存の黄色い掲示紙と同じ色に合わせる。
export function loadNoticeTexture(filename) {
  const texture = new THREE.Texture();
  texture.colorSpace = THREE.SRGBColorSpace;
  const image = new Image();
  image.onload = () => {
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0);
    const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height);
    const data = pixels.data;
    for (let i = 0; i < data.length; i += 4) {
      // 白い背景のみを #fef08a に変更。文字・写真・紙の色味は維持する。
      if (data[i] > 238 && data[i + 1] > 238 && data[i + 2] > 238) {
        data[i] = 254;
        data[i + 1] = 240;
        data[i + 2] = 138;
      }
    }
    ctx.putImageData(pixels, 0, 0);
    texture.image = canvas;
    texture.needsUpdate = true;
  };
  image.src = new URL(`../../rooms/room8/assets/${filename}`, import.meta.url).href;
  return texture;
}

// 木目デスク天板
export const woodTex = makeCanvasTexture(256, 256, (ctx, w, h) => {
  ctx.fillStyle = '#c59663';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = 'rgba(115, 72, 34, 0.16)';
  for (let y = 0; y < h; y += 6) {
    ctx.fillRect(0, y, w, 2 + (y % 3));
  }
});

// モニター画面（14:52 風景ロック画面）
export const wallpaperTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
  const sky = ctx.createLinearGradient(0, 0, 0, h * 0.65);
  sky.addColorStop(0, '#2563eb');
  sky.addColorStop(1, '#bae6fd');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, w, h * 0.65);
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.moveTo(0, h * 0.65);
  ctx.lineTo(140, h * 0.34);
  ctx.lineTo(280, h * 0.65);
  ctx.closePath();
  ctx.fill();
  ctx.fillStyle = '#1e3a5f';
  ctx.fillRect(0, h * 0.65, w, h * 0.35);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 34px sans-serif';
  ctx.fillText('14:52', w * 0.56, h * 0.34);
});

// サブモニター画面（ダークUI）
export const codeScreenTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 96, h);
  const colors = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f472b6'];
  for (let i = 0; i < 15; i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(112 + (i % 3) * 16, 22 + i * 16, 85 + ((i * 41) % 190), 7);
  }
});

// 旧版の部名画面とコード画面
export const kodeScreenTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, w, 22);
  ctx.fillStyle = '#3b82f6';
  ctx.fillRect(16, 6, 80, 10);
  ctx.textAlign = 'center';
  ctx.fillStyle = '#475569';
  ctx.font = 'bold 26px "Noto Sans JP", sans-serif';
  ctx.fillText('大阪産業大学', w / 2, h / 2 - 14);
  ctx.fillStyle = '#1d4ed8';
  ctx.font = 'bold 40px "Noto Sans JP", sans-serif';
  ctx.fillText('電子計算研究部', w / 2, h / 2 + 34);
});

// サブPC画面（エディタ・Web）
export const legacyCodeScreenTex = makeCanvasTexture(512, 288, (ctx, w, h) => {
  ctx.fillStyle = '#0f172a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#1e293b';
  ctx.fillRect(0, 0, 95, h);
  const colors = ['#38bdf8', '#a78bfa', '#34d399', '#fbbf24', '#f472b6'];
  for (let i = 0; i < 14; i++) {
    ctx.fillStyle = colors[i % colors.length];
    ctx.fillRect(112 + (i % 3) * 14, 24 + i * 16, 80 + ((i * 37) % 180), 7);
  }
});

// サーバーラック掲示紙（実画像は rooms/room8/assets に配置）
export const rackPosterTextures = [
  loadNoticeTexture('poster1.png'),
  loadNoticeTexture('poster2.png'),
  loadNoticeTexture('poster3.png')
];

/* 旧Canvas掲示紙
export const rackPosterTex = makeCanvasTexture(320, 460, (ctx, w, h) => {
  ctx.fillStyle = '#f1f5f9';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(18, 16, w - 36, 125);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('iDRAC9: R640-1  192.168.1.11', 28, 44);
  ctx.fillText('Proxmox: Pve1  https://192.168.1.11', 28, 66);
  ctx.fillText('iDRAC9: R640-2  192.168.1.12', 28, 96);
  ctx.fillText('Proxmox: Pve2  https://192.168.1.12', 28, 118);

  ctx.fillStyle = '#fef08a';
  ctx.fillRect(18, 156, w - 36, 118);
  ctx.fillStyle = '#334155';
  ctx.font = 'bold 13px sans-serif';
  ctx.fillText('Windowsというものを', 28, 178);
  ctx.fillText('使い始めやうとしている人へ', 28, 196);
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 17px sans-serif';
  ctx.fillText('だから、ウィンドウズに', 100, 220);
  ctx.fillText('するからじゃん', 145, 244);

  ctx.fillStyle = '#fef08a';
  ctx.fillRect(18, 290, w - 36, 148);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 14px sans-serif';
  ctx.fillText('Q&A(Windows編)', 28, 316);
  ctx.font = '12px sans-serif';
  ctx.fillText('Q1 OneDriveとは  Q2 Windows Serverとは', 28, 342);
  ctx.fillText('Q3 Windowsのデメリット  Q4 メリット', 28, 368);
});
*/

// Take Free 緑コンテナラベル
export const takeFreeTex = makeCanvasTexture(256, 160, (ctx, w, h) => {
  ctx.fillStyle = '#16a34a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#fef08a';
  ctx.fillRect(24, 24, w - 48, h - 48);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 22px sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('黙って持っていけ', w / 2, 68);
  ctx.font = 'bold 26px sans-serif';
  ctx.fillText('Take Free', w / 2, 112);
});

// ホワイトボード手書き風テクスチャ
export const whiteboardTex = makeCanvasTexture(256, 340, (ctx, w, h) => {
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = '#334155';
  ctx.lineWidth = 3;
  ctx.strokeRect(24, 40, 120, 75);
  ctx.strokeRect(110, 135, 115, 85);
  ctx.fillStyle = '#1e293b';
  ctx.font = 'bold 20px "Noto Sans JP", sans-serif';
  ctx.fillText('電子計算研究部', 28, 265);
  ctx.fillStyle = '#475569';
  ctx.fillRect(28, 285, 160, 6);
  ctx.fillRect(28, 302, 130, 6);
});
