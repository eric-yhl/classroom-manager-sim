// 點地圖走路的目的地標記（canvas，邏輯像素）：四個角的像素括號，一跳一跳的。
// 互動目標（物件、人、「！」）用金色，單純走路用白色。
export function drawTapMarker(g, tile, now, { interact = false, tilePx = 16 } = {}) {
  if (!tile) return;
  const pulse = Math.floor(now / 220) % 2; // 0／1：括號往內縮一格
  const x0 = tile.x * tilePx + pulse;
  const y0 = tile.y * tilePx + pulse;
  const x1 = (tile.x + 1) * tilePx - 1 - pulse;
  const y1 = (tile.y + 1) * tilePx - 1 - pulse;
  const L = 4;
  const corner = (x, y, sx, sy, color) => {
    g.fillStyle = color;
    g.fillRect(sx > 0 ? x : x - L + 1, y, L, 1);
    g.fillRect(x, sy > 0 ? y : y - L + 1, 1, L);
  };
  const draw = (off, color) => {
    corner(x0 + off, y0 + off, 1, 1, color);
    corner(x1 + off, y0 + off, -1, 1, color);
    corner(x0 + off, y1 + off, 1, -1, color);
    corner(x1 + off, y1 + off, -1, -1, color);
  };
  draw(1, 'rgba(40, 24, 30, 0.75)'); // 陰影
  draw(0, interact ? '#ffd54a' : '#fff8ec');
}
