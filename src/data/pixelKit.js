// 純函式小工具：用字元格畫像素圖。輸出仍然是「字串列＋調色盤」格式。
// '.' 代表透明。

export function canvas(w, h, fill = '.') {
  return Array.from({ length: h }, () => Array(w).fill(fill));
}

export function rect(g, x, y, w, h, ch) {
  for (let yy = Math.max(0, y); yy < Math.min(g.length, y + h); yy++) {
    const row = g[yy];
    for (let xx = Math.max(0, x); xx < Math.min(row.length, x + w); xx++) row[xx] = ch;
  }
  return g;
}

// 把 rows 蓋到 g 的 (x, y)；'.' 不蓋
export function stamp(g, x, y, rows) {
  rows.forEach((r, dy) => {
    const yy = y + dy;
    if (yy < 0 || yy >= g.length) return;
    [...r].forEach((ch, dx) => {
      const xx = x + dx;
      if (ch !== '.' && xx >= 0 && xx < g[yy].length) g[yy][xx] = ch;
    });
  });
  return g;
}

export function toRows(g) {
  return g.map(r => r.join(''));
}

export function mirror(rows) {
  return rows.map(r => [...r].reverse().join(''));
}

export function flip(rows) {
  return [...rows].reverse();
}

export function recolor(rows, map) {
  return rows.map(r => [...r].map(ch => map[ch] ?? ch).join(''));
}

// 把 (16·W)×(16·H) 的圖切成 H 列 × W 欄的 16×16 片
export function slice16(rows) {
  const h = rows.length;
  const w = rows[0]?.length ?? 0;
  if (h % 16 || w % 16 || rows.some(r => r.length !== w)) {
    throw new Error(`image ${w}x${h} is not a multiple of 16`);
  }
  const out = [];
  for (let ty = 0; ty < h / 16; ty++) {
    const line = [];
    for (let tx = 0; tx < w / 16; tx++) {
      line.push(rows.slice(ty * 16, ty * 16 + 16).map(r => r.slice(tx * 16, tx * 16 + 16)));
    }
    out.push(line);
  }
  return out;
}
