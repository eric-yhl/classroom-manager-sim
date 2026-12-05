import { FLOORS, MAP_W, MAP_H } from '../data/maps.js';

export const TILE_PX = 16;

const COLORS = {
  '.': '#e9d3a8', '#': '#3a2f28', ' ': '#6b8f5a',
  E: '#e0b0f0', D: '#e0b0f0', R: '#8ec9ff', T: '#f7c6c6', U: '#8c5cff',
  X: '#6e5a47', K: '#c98b4a', M: '#ffd84d', P: '#ff69b4', A: '#5fe0e6',
  C: '#ff5a5a', G: '#f2c94c', g: '#f2c94c', S: '#4caf87', B: '#6e5a47', W: '#ffd84d',
};

export function drawFloor(ctx, floor) {
  const rows = FLOORS[floor];
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const ch = rows[y][x];
      const px = x * TILE_PX;
      const py = y * TILE_PX;
      ctx.fillStyle = COLORS[ch] ?? '#000';
      ctx.fillRect(px, py, TILE_PX, TILE_PX);
      if (ch === '.' && (x + y) % 2) {
        ctx.fillStyle = 'rgba(0,0,0,0.05)';
        ctx.fillRect(px, py, TILE_PX, TILE_PX);
      }
      if (ch !== '.' && ch !== ' ' && ch !== '#') {
        // 家具底部陰影，讓物件有立體感
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fillRect(px, py + TILE_PX - 2, TILE_PX, 2);
      }
    }
  }
}
