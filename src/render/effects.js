// 畫在地圖上的環境效果（canvas，是遊戲畫面的一部分，不是蓋住地圖的面板）：
// - A6 停電：暗色遮罩，教室長周圍半徑 2 格有光（像素風的階梯狀光圈），2F 學生的手機有一點點光
// - A9 蟑螂：2F 地板上跑來跑去的蟑螂（純外觀，跟遊戲邏輯無關）
// - 雨天：1F 店門外的人行道在下雨（P10 只在雨天出現）
import { CONFIG } from '../data/config.js';
import { MAP_W, MAP_H, FLOORS } from '../data/maps.js';
import { ROACH, ROACH_PALETTE } from '../data/npcArt.js';
import { rowsCanvas } from './spriteCache.js';

const T = 16;
const W = MAP_W * T;
const H = MAP_H * T;
const BLOCK = 2; // 光圈邊緣用 2×2 的像素方塊，看起來比較像像素畫

let dark = null;
function darkCanvas() {
  if (!dark && typeof document !== 'undefined') {
    dark = document.createElement('canvas');
    dark.width = W;
    dark.height = H;
  }
  return dark;
}

// 光圈遮罩（不透明＝有光）：中心全亮，外面一圈半亮，再外面一圈很淡
const holes = new Map();
function hole(radius) {
  let c = holes.get(radius);
  if (c) return c;
  const outer = radius + 10;
  const size = outer * 2;
  c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const g = c.getContext('2d');
  for (let y = 0; y < size; y += BLOCK) {
    for (let x = 0; x < size; x += BLOCK) {
      const d = Math.hypot(x + BLOCK / 2 - outer, y + BLOCK / 2 - outer);
      const a = d < radius ? 1 : d < radius + 5 ? 0.6 : d < outer ? 0.25 : 0;
      if (!a) continue;
      g.fillStyle = `rgba(0,0,0,${a})`;
      g.fillRect(x, y, BLOCK, BLOCK);
    }
  }
  holes.set(radius, c);
  return c;
}

// cx, cy：光的中心（邏輯像素）；phones：2F 學生手機的光點
export function drawDarkness(g, cx, cy, now, phones = []) {
  const c = darkCanvas();
  if (!c) return;
  const d = c.getContext('2d');
  d.globalCompositeOperation = 'source-over';
  d.clearRect(0, 0, W, H);
  d.fillStyle = 'rgba(6, 5, 18, 0.95)';
  d.fillRect(0, 0, W, H);
  d.globalCompositeOperation = 'destination-out';
  const r = CONFIG.specials.lightRadius * T + (Math.floor(now / 140) % 7 === 0 ? -1 : 0); // 偶爾閃一下
  const big = hole(r);
  d.drawImage(big, Math.round(cx - big.width / 2), Math.round(cy - big.height / 2));
  const small = hole(4);
  for (const p of phones) d.drawImage(small, Math.round(p.x - small.width / 2), Math.round(p.y - small.height / 2));
  d.globalCompositeOperation = 'source-over';
  g.drawImage(c, 0, 0);
}

// 2F 走道上的蟑螂：沿著三角波來回跑（用現實時間，純外觀）
const ROACH_RUNS = [
  { y: 7.6, x0: 1, x1: 16, speed: 0.011, phase: 0 },
  { y: 3.5, x0: 2, x1: 15, speed: 0.015, phase: 400 },
];
export function drawRoaches(g, now) {
  const frame = Math.floor(now / 90) % 2;
  for (const run of ROACH_RUNS) {
    const span = run.x1 - run.x0;
    const t = ((now + run.phase) * run.speed) % (2 * span);
    const x = run.x0 + (t < span ? t : 2 * span - t);
    const wiggle = Math.sin(now / 70 + run.phase) * 2;
    const img = rowsCanvas(ROACH[frame], ROACH_PALETTE);
    g.drawImage(img, Math.round(x * T + 4), Math.round(run.y * T + wiggle));
  }
}

// 店門外（1F 第 0 欄、門口那幾列）下雨：斜斜的雨絲＋地上的水花
const OUTSIDE = (() => {
  const rows = [];
  for (let y = 0; y < MAP_H; y++) if (FLOORS[1][y][0] === ' ') rows.push(y);
  return { y0: Math.min(...rows) * T, y1: (Math.max(...rows) + 1) * T };
})();
export function drawRain(g, now) {
  const { y0, y1 } = OUTSIDE;
  g.fillStyle = 'rgba(40, 60, 100, 0.35)';
  g.fillRect(0, y0, T, y1 - y0);
  g.fillStyle = '#9fd4ff';
  for (let i = 0; i < 14; i++) {
    const x = (i * 7) % T;
    const y = y0 + ((now / 4 + i * 37) % (y1 - y0));
    g.fillRect(x, Math.round(y), 1, 3);
    if (x + 1 < T) g.fillRect(x + 1, Math.round(y) + 3, 1, 1);
  }
  // 水花
  const k = Math.floor(now / 160);
  for (let i = 0; i < 3; i++) {
    const x = (k * 5 + i * 6) % (T - 3);
    const y = y0 + 6 + ((k * 13 + i * 29) % (y1 - y0 - 8));
    g.fillStyle = 'rgba(200, 235, 255, 0.8)';
    g.fillRect(x, y, 3, 1);
  }
}
