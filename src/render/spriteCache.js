import { SPRITES } from '../data/tileArt.js';

// 每組（像素字串, 調色盤）只畫一次到離屏 canvas，之後用 drawImage。
const cache = new WeakMap();

export function makeCanvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return c;
}

export function rowsCanvas(rows, palette) {
  let byPalette = cache.get(rows);
  if (!byPalette) {
    byPalette = new WeakMap();
    cache.set(rows, byPalette);
  }
  let c = byPalette.get(palette);
  if (c) return c;
  c = makeCanvas(rows[0].length, rows.length);
  const ctx = c.getContext('2d');
  rows.forEach((row, y) => {
    for (let x = 0; x < row.length; x++) {
      const color = palette[row[x]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x, y, 1, 1);
    }
  });
  byPalette.set(palette, c);
  return c;
}

export function spriteCanvas(name) {
  const s = SPRITES[name];
  if (!s) throw new Error(`unknown sprite ${name}`);
  return rowsCanvas(s.rows, s.palette);
}
