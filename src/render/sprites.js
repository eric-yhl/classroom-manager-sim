import { rowsCanvas } from './spriteCache.js';

// rows：像素字串陣列；palette：字元 → 顏色；'.' 或沒有對應的字元不畫
export function drawSprite(ctx, rows, palette, x0, y0) {
  ctx.drawImage(rowsCanvas(rows, palette), x0, y0);
}
