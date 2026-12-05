// rows：像素字串陣列；palette：字元 → 顏色；'.' 或沒有對應的字元不畫
export function drawSprite(ctx, rows, palette, x0, y0) {
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const color = palette[row[x]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x0 + x, y0 + y, 1, 1);
    }
  }
}
