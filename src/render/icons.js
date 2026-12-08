// Phase G：HTML 介面上的像素小圖（獎牌、星星）。用 canvas 畫，CSS 放大（image-rendering: pixelated），整數倍才不會糊。
import { MEDAL, GLYPHS, TIER_PALETTES, STAR, STAR_PALETTE, STAR_EMPTY_PALETTE } from '../data/achievements.js';
import { rowsCanvas } from './spriteCache.js';

// 獎牌（16×16）：MEDAL 的牌面中間蓋上 8×8 的圖示
const medalCache = new Map();
export function medalRows(glyph) {
  if (medalCache.has(glyph)) return medalCache.get(glyph);
  const g = GLYPHS[glyph] ?? GLYPHS.lock;
  const rows = MEDAL.map((r, y) => {
    if (y < 6 || y > 13) return r;
    const line = g[y - 6];
    return r.split('').map((ch, x) => (x >= 4 && x < 12 && line[x - 4] !== '.' ? line[x - 4] : ch)).join('');
  });
  medalCache.set(glyph, rows);
  return rows;
}

// 一個 <canvas>：rows × scale 的大小（CSS 也是整數倍）
export function pixelIcon(rows, palette, scale = 2, cls = 'px-icon') {
  const src = rowsCanvas(rows, palette);
  const c = document.createElement('canvas');
  c.width = src.width;
  c.height = src.height;
  c.className = cls;
  c.getContext('2d').drawImage(src, 0, 0);
  c.style.width = `${src.width * scale}px`;
  c.style.height = `${src.height * scale}px`;
  return c;
}

export function badgeIcon(badge, { locked = false, scale = 2 } = {}) {
  const rows = medalRows(locked ? 'lock' : badge.glyph);
  return pixelIcon(rows, TIER_PALETTES[locked ? 'locked' : badge.tier], scale, 'px-icon badge-icon');
}

export function starIcon(filled, scale = 3) {
  return pixelIcon(STAR, filled ? STAR_PALETTE : STAR_EMPTY_PALETTE, scale, `px-icon star-icon${filled ? ' on' : ''}`);
}

// 頭銜的徽章：見習（灰）→ 正式（銅）→ 資深（銀）→ 金牌（金）
const TITLE_TIERS = ['locked', 'bronze', 'silver', 'gold'];
export function titleIcon(index, scale = 2) {
  return pixelIcon(medalRows(index === 0 ? 'book' : index === 3 ? 'crown' : 'star'), TIER_PALETTES[TITLE_TIERS[index] ?? 'gold'], scale, 'px-icon title-icon');
}
