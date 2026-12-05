// 地板、牆、門、樓梯、箭頭、房間地板
import { recolor, flip } from '../pixelKit.js';
import { add } from './registry.js';

add('floor', [
  'bbbbbbbbbbjbbbbb',
  'bbabbbbbbbjbbbbb',
  'bbbbbbbbbbjbbbab',
  'jjjjjjjjjjjjjjjj',
  'bbbjbbbbbbbbbbbb',
  'bbbjbbbbbabbbbbb',
  'babjbbbbbbbbbbbb',
  'jjjjjjjjjjjjjjjj',
  'bbbbbbbbbbbbbjbb',
  'bbbbbabbbbbbbjbb',
  'bbbbbbbbbbbbbjba',
  'jjjjjjjjjjjjjjjj',
  'bbbbbbjbbbbbbbbb',
  'bbbbbbjbbbbabbbb',
  'babbbbjbbbbbbbbb',
  'jjjjjjjjjjjjjjjj',
]);

add('outside', [
  'qqqqqqqqqqqqqqqq',
  'QQQQQQQqQQQQQQQQ',
  'QQGQQQQqQQQQQQQQ',
  'QQQQQQQqQQQQQGQQ',
  'QQQQQQQqQQQQQQQQ',
  'QQQQQGQqQQQQQQQQ',
  'QQQQQQQqQQQGQQQQ',
  'QQQQQQQqQQQQQQQQ',
  'qqqqqqqqqqqqqqqq',
  'QQQqQQQQQQQqQQQQ',
  'QQQqQQQQGQQqQQQQ',
  'QGQqQQQQQQQqQQQQ',
  'QQQqQQQQQQQqQQGQ',
  'QQQqQQGQQQQqQQQQ',
  'QQQqQQQQQQQqQQQQ',
  'QQQqQQQQQQQqQQQQ',
]);

// 牆頂（下面還是牆）
add('wallTop', [
  'OOOOOOOOOOOOOOOO',
  'OOOXOOOOOOOOOOOO',
  'OOOOOOOOOOXOOOOO',
  'OOOOOOOOOOOOOOOO',
  'OOOOOOXOOOOOOOOO',
  'OOOOOOOOOOOOOOXO',
  'OXOOOOOOOOOOOOOO',
  'OOOOOOOOOXOOOOOO',
  'OOOOOOOOOOOOOOOO',
  'OOOOXOOOOOOOOOOO',
  'OOOOOOOOOOOOXOOO',
  'OOOOOOOOOOOOOOOO',
  'OOXOOOOOOOOOOOOO',
  'OOOOOOOOXOOOOOOO',
  'OOOOOOOOOOOOOOOX',
  'OOOOOOOOOOOOOOOO',
]);

// 牆面（下面是地板）：上緣、壁紙、踢腳板
add('wallFace', [
  'OOOOOOOOOOOOOOOO',
  'XXXXXXXXXXXXXXXX',
  'dddddddddddddddd',
  ...Array(10).fill('llLlllLlllLlllLl'),
  'mmmmmmmmmmmmmmmm',
  'dddddddddddddddd',
  'DDDDDDDDDDDDDDDD',
]);

// 講師休息區的木門
const DOOR_D = [
  'OOOOOOOOOOOOOOOO',
  'XXXXXXXXXXXXXXXX',
  'DDDDDDDDDDDDDDDD',
  'DdCCCCCCCCCCCCdD',
  'DdCddddCCddddCdD',
  'DdCdccdCCdccdCdD',
  'DdCdccdCCdccdCdD',
  'DdCddddCCddddCdD',
  'DdCCCCCCCCCYyCdD',
  'DdCCCCCCCCCCCCdD',
  'DdCddddCCddddCdD',
  'DdCdccdCCdccdCdD',
  'DdCdccdCCdccdCdD',
  'DdCddddCCddddCdD',
  'DdCCCCCCCCCCCCdD',
  'DDDDDDDDDDDDDDDD',
];
add('doorD', DOOR_D);

// 暗門：藍色的門＋綠色出口燈
add('doorX', [
  'kkkkkkkkkkkkkkkk',
  'kkkeeeeeeeeeekkk',
  'kkkewwEwwwwwekkk',
  'kkkeeeeeeeeeekkk',
  ...recolor(DOOR_D.slice(4), { C: 'u', c: 'v', d: 'v', D: 'k', Y: 'Y', y: 'y' }),
]);

// 樓梯：直條踏板（每格兩階），明暗 1–5，上下緣可加扶手（T = 上扶手、B = 下扶手）
for (const shade of [1, 2, 3, 4, 5]) {
  for (const rails of ['', 'T', 'B', 'TB']) {
    const rows = Array(16).fill(`W${String(shade).repeat(4)}c6o`.repeat(2));
    // 扶手：木頭橫桿＋直立欄杆
    const posts = r => [...r].map((ch, x) => (x % 4 === 1 ? 'd' : ch)).join('');
    if (rails.includes('T')) {
      rows.splice(0, 3, 'o'.repeat(16), 'C'.repeat(16), 'D'.repeat(16));
      rows[3] = posts(rows[3]);
      rows[4] = posts(rows[4]);
    }
    if (rails.includes('B')) {
      rows[11] = posts(rows[11]);
      rows[12] = posts(rows[12]);
      rows.splice(13, 3, 'o'.repeat(16), 'C'.repeat(16), 'D'.repeat(16));
    }
    add(`stairs${shade}${rails}`, rows);
  }
}

const ARROW_UP = [
  '................',
  '................',
  '.......oo.......',
  '......oWWo......',
  '.....oWWWWo.....',
  '....oWWWWWWo....',
  '...oWWWWWWWWo...',
  '...ooooWWoooo...',
  '......oWWo......',
  '......oWWo......',
  '......oWWo......',
  '......oooo......',
  '................',
  '................',
  '................',
  '................',
];
add('arrowUp', ARROW_UP);
add('arrowDown', flip(ARROW_UP));

// 廁所磁磚
add('toiletFloor', Array.from({ length: 16 }, (_, y) =>
  (Math.floor(y / 4) % 2 ? 'iiiittttiiiitttt' : 'ttttiiiittttiiii')));

// 講師休息區地毯
add('restFloor', Array.from({ length: 16 }, (_, y) => {
  const r = Array(16).fill('s');
  if (y === 3 || y === 5) r[4] = 'S';
  if (y === 4) { r[3] = 'S'; r[5] = 'S'; }
  if (y === 11 || y === 13) r[12] = 'S';
  if (y === 12) { r[11] = 'S'; r[13] = 'S'; }
  return r.join('');
}));

