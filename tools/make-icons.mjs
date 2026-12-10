// PWA 圖示產生器：用遊戲裡的像素圖（女教室長＋事件的「！」泡泡）畫出 32×32 的小圖，再用最近鄰放大成 PNG。
// 只用 Node 內建模組（zlib 壓縮，自己寫 PNG 格式）。產生的 PNG 要 commit（GitHub Pages 直接提供）。
// 用法：node tools/make-icons.mjs   → icons/icon-192.png、icon-512.png、icon-maskable-512.png、apple-touch-icon.png
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { MANAGERS } from '../src/data/characters.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'icons');
const G = 32; // 小圖的格數

const hex = h => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];

// ───────── 32×32 的場景：牆、地板、教室長、「！」泡泡 ─────────
// pad：四周再多畫幾格牆和地板（maskable 圖示：內容要在中間 80% 的安全區裡）
function scene(pad = 0) {
  const N = G + pad * 2;
  const px = Array.from({ length: N }, () => Array(N).fill(null));
  const set = (x, y, c) => { x += pad; y += pad; if (x >= 0 && y >= 0 && x < N && y < N) px[y][x] = hex(c); };
  for (let y = -pad; y < G + pad; y++) {
    for (let x = -pad; x < G + pad; x++) {
      if (y >= 25) set(x, y, (x + y) % 4 === 0 ? '#7a4c38' : '#8a5a44'); // 木地板
      else if (y === 24) set(x, y, '#4a3428'); // 踢腳板
      else set(x, y, ((y % 5) + 5) % 5 === 4 ? '#eadbb8' : '#fff3d6'); // 牆板
    }
  }
  // 教室長（16×23），腳踩在地板上
  const m = MANAGERS.female;
  const ox = 7;
  const oy = 28 - m.sprite.length;
  m.sprite.forEach((row, y) => [...row].forEach((ch, x) => { if (ch !== '.' && m.palette[ch]) set(ox + x, oy + y, m.palette[ch]); }));
  // 「！」泡泡（事件標記的顏色）
  const bx = 22;
  const by = 2;
  const bubble = [
    '.yyyyy.',
    'yyykyyy',
    'yyykyyy',
    'yyykyyy',
    'yyyyyyy',
    'yyykyyy',
    '.yyyyy.',
    '..yy...',
    '..y....',
  ];
  const outline = '#4a3428';
  bubble.forEach((row, y) => [...row].forEach((ch, x) => {
    if (ch === '.') return;
    set(bx + x, by + y, ch === 'k' ? outline : '#f2c14e');
  }));
  // 泡泡的外框
  const inB = (x, y) => bubble[y - by]?.[x - bx] && bubble[y - by][x - bx] !== '.';
  for (let y = by - 1; y <= by + bubble.length; y++) {
    for (let x = bx - 1; x <= bx + 7; x++) {
      if (!inB(x, y) && (inB(x - 1, y) || inB(x + 1, y) || inB(x, y - 1) || inB(x, y + 1))) set(x, y, outline);
    }
  }
  return px;
}

// 放大成 size×size（最近鄰；除不盡的邊緣延伸最外圈的顏色）
function render(px, size) {
  const grid = px.length;
  const scale = Math.floor(size / grid);
  const off = Math.floor((size - grid * scale) / 2);
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const gx = Math.min(grid - 1, Math.max(0, Math.floor((x - off) / scale)));
      const gy = Math.min(grid - 1, Math.max(0, Math.floor((y - off) / scale)));
      const c = px[gy][gx] ?? [42, 40, 51, 255];
      c.forEach((v, i) => { buf[(y * size + x) * 4 + i] = v; });
    }
  }
  return buf;
}

// ───────── PNG（RGBA 8 位元）─────────
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b) {
  let c = 0xffffffff;
  for (const v of b) c = CRC[(c ^ v) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td));
  return Buffer.concat([len, td, crc]);
}
export function encodePng(rgba, w, h) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // 位元深度
  ihdr[9] = 6; // RGBA
  const raw = Buffer.alloc((w * 4 + 1) * h);
  for (let y = 0; y < h; y++) rgba.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4); // 每列前面一個 0（不過濾）
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', zlib.deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  fs.mkdirSync(OUT, { recursive: true });
  const files = [
    ['icon-192.png', 192, 0],
    ['icon-512.png', 512, 0],
    ['icon-maskable-512.png', 512, 4], // 內容在中間 80%（Android 會裁成圓形／圓角）
    ['apple-touch-icon.png', 180, 0],
  ];
  for (const [name, size, pad] of files) {
    fs.writeFileSync(path.join(OUT, name), encodePng(render(scene(pad), size), size, size));
    console.log(`icons/${name} ${size}×${size}`);
  }
}
