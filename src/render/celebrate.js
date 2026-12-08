// Phase G：慶祝的閃光（canvas，像素圖）。招生、任務完成、救回學生、解鎖成就時，在教室長（或某一格）周圍炸開一圈星星。
// 純畫面：不存進遊戲狀態，換樓層時只畫這一層的。
import { SPARKLE_BIG, SPARKLE_SMALL, SPARKLE_PALETTE } from '../data/npcArt.js';
import { rowsCanvas } from './spriteCache.js';

const easeOut = k => 1 - (1 - k) * (1 - k);

export function createCelebrations() {
  const list = [];
  return {
    // px, py：邏輯像素（地圖座標）
    burst(floor, px, py, now, { count = 8, radius = 16, ms = 1000 } = {}) {
      list.push({ floor, px, py, start: now, count, radius, ms });
      if (list.length > 12) list.shift();
    },
    clear() { list.length = 0; },
    get size() { return list.length; },
    draw(g, floor, now) {
      for (let i = list.length - 1; i >= 0; i--) {
        const b = list[i];
        const k = (now - b.start) / b.ms;
        if (k >= 1) {
          list.splice(i, 1);
          continue;
        }
        if (b.floor !== floor || k < 0) continue;
        g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
        for (let j = 0; j < b.count; j++) {
          const a = (j / b.count) * Math.PI * 2 + k * 1.4;
          const r = 3 + b.radius * easeOut(k);
          const big = (Math.floor(now / 90) + j) % 2 === 0;
          const img = rowsCanvas(big ? SPARKLE_BIG : SPARKLE_SMALL, SPARKLE_PALETTE);
          const x = Math.round(b.px + Math.cos(a) * r - img.width / 2);
          const y = Math.round(b.py + Math.sin(a) * r * 0.75 - img.height / 2 - k * 6);
          g.drawImage(img, x, y);
        }
        g.globalAlpha = 1;
      }
    },
  };
}
