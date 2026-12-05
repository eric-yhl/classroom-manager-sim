// 地圖物件的像素圖（純資料）。所有 sprite 都是 16×16 的「字串列＋調色盤」，'.' 是透明。
// 多格物件先用 pixelKit 畫成一張大圖，再切成 16×16 片，命名為 `${art}.${列}.${欄}`。
import { canvas, rect, stamp, toRows, mirror, flip, recolor, slice16 } from './pixelKit.js';

// 溫暖可愛的共用調色盤
export const PAL = {
  o: '#4a3428', // 輪廓
  w: '#ffffff', W: '#fbf3e4', T: '#eadcc3',
  // 地板木頭
  a: '#f0c896', b: '#e3b07a', j: '#c9925f',
  // 家具木頭
  C: '#d9965a', c: '#b8733f', d: '#8a5230', D: '#64391f',
  // 牆
  O: '#6d4b3d', X: '#8a6450', l: '#f6e6c8', L: '#ecd3aa', m: '#c08a64',
  // 灰階
  k: '#2d2a33', h: '#5f6670', g: '#8f98a3', G: '#c3cad1', H: '#e6eaee',
  // 彩色
  r: '#e0604f', R: '#f6998a', y: '#f2c14e', Y: '#ffe6a0',
  e: '#5aa55a', E: '#9bd483', f: '#3d7a46',
  u: '#4c86c6', U: '#a6d6f5', v: '#2f5d91',
  p: '#f59ac1', P: '#c9679a', V: '#8a6fc0',
  // 軟木塞、人行道、磁磚、休息區地毯、沙發
  n: '#d6a56c', N: '#b07f4a',
  Q: '#d3ccc0', q: '#aca293',
  t: '#f7fbfb', i: '#cfe6ec',
  s: '#bcd8a0', S: '#a1c386',
  z: '#e27d4f', Z: '#f6aa78',
  // 樓梯踏板（1 最亮 → 5 最暗）
  1: '#f7e6c8', 2: '#eed6ae', 3: '#e3c495', 4: '#d6b07e', 5: '#c79c68', 6: '#7d5a3c',
};

export const SPRITES = {};
// 多格圖的大小（格數）
export const ART = {};

function add(name, rows, palette = PAL) {
  const pieces = slice16(rows);
  if (pieces.length === 1 && pieces[0].length === 1) {
    SPRITES[name] = { rows: pieces[0][0], palette };
    return;
  }
  ART[name] = { w: pieces[0].length, h: pieces.length };
  pieces.forEach((line, ty) => line.forEach((p, tx) => {
    SPRITES[`${name}.${ty}.${tx}`] = { rows: p, palette };
  }));
}

// ───────── 單格 ─────────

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

// 電話：小桌子上的紅色桌上電話
add('phone', [
  '....oooooooo....',
  '...orrrrrrrro...',
  '..orroooooorro..',
  '..oRoWWWWWWoRo..',
  '.oooWkWkWkWWooo.',
  '.oCoWkWkWkWWoCo.',
  '.oCoWWWWWWWWoCo.',
  '.oCCooooooooCCo.',
  '.oCCCCCCCCCCCCo.',
  '.occcccccccccco.',
  '.oddddddddddddo.',
  '.oDDDDDDDDDDDDo.',
  '.oD..........Do.',
  '.oD..........Do.',
  '.oD..........Do.',
  '.oo..........oo.',
]);

// 學生座位：書桌（檯燈＋筆記本）＋左右隔板＋椅子
const DESK = [
  'EeCCCCCCCCCCCCeE',
  'EeCCyyyCCCCCCCeE',
  'EeCyYYYyCWWWCCeE',
  'EeCCCkCCCWuWCCeE',
  'EeCCkkkCCWWWCCeE',
  'EecccccccccccceE',
  'EeddddddddddddeE',
];
add('seatUp', [
  ...DESK,
  'Ee............eE',
  'Ee...oooooo...eE',
  'Ee...oRRRRo...eE',
  '.....orrrro.....',
  '....oDDDDDDo....',
  '....oddddddo....',
  '....oooooooo....',
  '.....o....o.....',
  '................',
]);
add('seatDown', [
  '................',
  '....oooooooo....',
  '....oDDDDDDo....',
  '....oddddddo....',
  '.....orrrro.....',
  'Ee...oRRRRo...eE',
  'Ee...oooooo...eE',
  'Ee............eE',
  'EeddddddddddddeE',
  ...DESK.slice(0, 5),
  'EecccccccccccceE',
  'EeddddddddddddeE',
]);

// 廁所磁磚
add('toiletFloor', Array.from({ length: 16 }, (_, y) =>
  (Math.floor(y / 4) % 2 ? 'iiiittttiiiitttt' : 'ttttiiiittttiiii')));

// 廁所垃圾桶（粉紅色踏板桶）
add('smallBin', [
  '................',
  '................',
  '................',
  '................',
  '.....oooooo.....',
  '....oGGGGGGo....',
  '....oHHHHHHo....',
  '....oooooooo....',
  '....owppppPo....',
  '....owppppPo....',
  '....oppppppo....',
  '....oppppppo....',
  '....oPPPPPPo....',
  '....oooooooo....',
  '......oggo......',
  '................',
]);

add('toilet', [
  '................',
  '...oooooooooo...',
  '...oGGGGGgGGo...',
  '...owwwwwwwwo...',
  '...oHHHHHHHHo...',
  '...oooooooooo...',
  '....owwwwwwo....',
  '...owwwwwwwwo...',
  '...owwUUUUwwo...',
  '...owUUuuUUwo...',
  '...owUUuuUUwo...',
  '...owwUUUUwwo...',
  '....owwwwwwo....',
  '.....oooooo.....',
  '................',
  '................',
]);

add('sink', [
  '................',
  '..oooooooooooo..',
  '..oHHHHggHHHHo..',
  '..oHHHHhhHHHHo..',
  '..oHwwwwwwwwHo..',
  '..oHwUUUUUUwHo..',
  '..oHwUUuuUUwHo..',
  '..oHwUUUUUUwHo..',
  '..oHwwwwwwwwHo..',
  '..oHHHHHHHHHHo..',
  '..oooooooooooo..',
  '..oCCCCCCCCCCo..',
  '..oCdCCCCCCdCo..',
  '..oCCCCCCCCCCo..',
  '..oooooooooooo..',
  '................',
]);

// 講師休息區地毯
add('restFloor', Array.from({ length: 16 }, (_, y) => {
  const r = Array(16).fill('s');
  if (y === 3 || y === 5) r[4] = 'S';
  if (y === 4) { r[3] = 'S'; r[5] = 'S'; }
  if (y === 11 || y === 13) r[12] = 'S';
  if (y === 12) { r[11] = 'S'; r[13] = 'S'; }
  return r.join('');
}));

const PLANT = [
  '.......ee.......',
  '....e.eEEe.e....',
  '...eEeeEEeeEe...',
  '..eEEeEEEEeEEe..',
  '..eEEEEeEEEEEe..',
  '...eEEeEEEeEEe..',
  '...feEEEeeEEf...',
  '....ffeeeeff....',
  '.....oooooo.....',
  '....oCCCCCCo....',
  '....oCccccco....',
  '.....occcco.....',
  '.....occcco.....',
  '.....oooooo.....',
  '................',
  '................',
];
add('plant', PLANT);

// 沙發（兩格寬，朝下）
{
  const g = canvas(32, 16);
  // 椅背
  rect(g, 3, 0, 26, 9, 'o');
  rect(g, 4, 1, 24, 7, 'z');
  rect(g, 4, 1, 24, 1, 'Z');
  rect(g, 15, 2, 2, 6, 'o');
  // 兩塊坐墊
  rect(g, 4, 8, 24, 6, 'o');
  rect(g, 5, 8, 10, 5, 'Z');
  rect(g, 17, 8, 10, 5, 'Z');
  rect(g, 5, 12, 10, 1, 'z');
  rect(g, 17, 12, 10, 1, 'z');
  // 圓圓的扶手
  for (const x of [0, 26]) {
    rect(g, x, 4, 6, 11, 'o');
    rect(g, x + 1, 5, 4, 9, 'z');
    rect(g, x + 1, 5, 4, 1, 'Z');
    rect(g, x, 4, 1, 1, '.');
    rect(g, x + 5, 4, 1, 1, '.');
  }
  rect(g, 3, 15, 2, 1, 'D');
  rect(g, 27, 15, 2, 1, 'D');
  stamp(g, 7, 3, ['opppo', 'opPpo', 'ooooo']);
  add('sofa', toRows(g));
}

// 矮桌＋兩杯咖啡（兩格寬）
{
  const g = canvas(32, 16);
  rect(g, 3, 3, 26, 10, 'o');
  rect(g, 4, 4, 24, 7, 'C');
  rect(g, 4, 4, 24, 1, 'a');
  rect(g, 4, 11, 24, 1, 'c');
  rect(g, 5, 13, 2, 3, 'D');
  rect(g, 25, 13, 2, 3, 'D');
  const cup = ['.ooo..', 'oWWWo.', 'oWdWoo', 'oWWWo.', '.ooo..'];
  stamp(g, 8, 5, cup);
  stamp(g, 18, 5, cup);
  add('lowTable', toRows(g));
}

// 飲水機（上面是藍色水桶，有紅色熱水、藍色冷水龍頭）
add('waterCooler', [
  '.....oooooo.....',
  '....oUUUUUUo....',
  '....oUwUUUUo....',
  '....oUwUUuUo....',
  '.....oUUUUo.....',
  '....oooooooo....',
  '...oHHHHHHHHo...',
  '...oHrHHHHuHo...',
  '...oHrHHHHuHo...',
  '...oHHHHHHHHo...',
  '...oHkkkkkkHo...',
  '...oHHHHHHHHo...',
  '...oGGGGGGGGo...',
  '...oGGGGGGGGo...',
  '...oooooooooo...',
  '................',
]);

// 2F 自習座位的隔板：座位上方是放書的書架＋軟木板，座位下方是隔板背面
{
  const g = canvas(16, 16);
  rect(g, 0, 0, 16, 16, 'o');
  rect(g, 1, 1, 14, 14, 'D');
  rect(g, 2, 2, 12, 6, 'd');
  const cols = 'ruyeVpuryeEp';
  const hs = [5, 4, 5, 3, 5, 4, 5, 4, 3, 5, 4, 5];
  [...cols].forEach((c, i) => rect(g, 2 + i, 8 - hs[i], 1, hs[i], c));
  rect(g, 3, 8 - hs[1], 1, 1, 'W');
  rect(g, 1, 8, 14, 1, 'C');
  rect(g, 2, 9, 12, 5, 'n');
  rect(g, 4, 10, 3, 3, 'Y');
  rect(g, 9, 11, 3, 2, 'p');
  rect(g, 1, 14, 14, 1, 'C');
  add('carrelHutch', toRows(g));
}
{
  const g = canvas(16, 16);
  rect(g, 0, 0, 16, 13, 'o');
  rect(g, 1, 1, 14, 11, 'E');
  rect(g, 1, 1, 14, 1, 'C');
  for (let y = 3; y < 12; y += 2) rect(g, 2, y, 12, 1, 'e');
  rect(g, 1, 12, 14, 1, 'd');
  rect(g, 2, 13, 2, 3, 'D');
  rect(g, 12, 13, 2, 3, 'D');
  add('carrelPanel', toRows(g));
}

// ───────── 多格物件 ─────────

// 櫃台 K：7 格寬，多一列往上突出（電腦螢幕、桌面）
{
  const W = 112;
  const g = canvas(W, 32);
  rect(g, 0, 11, W, 21, 'o');
  rect(g, 1, 12, W - 2, 8, 'W');
  rect(g, 1, 19, W - 2, 1, 'T');
  rect(g, 1, 20, W - 2, 1, 'o');
  rect(g, 1, 21, W - 2, 1, 'C');
  rect(g, 1, 22, W - 2, 8, 'c');
  rect(g, 1, 24, W - 2, 1, 'R');
  rect(g, 1, 25, W - 2, 1, 'r');
  rect(g, 1, 30, W - 2, 1, 'd');
  for (let x = 16; x < W; x += 16) {
    rect(g, x, 22, 1, 2, 'd');
    rect(g, x, 26, 1, 4, 'd');
  }
  // 文件盤
  stamp(g, 5, 13, [
    'oooooooooooo',
    'owwwwwwwwwwo',
    'owggggggggwo',
    'owwwwwwwwwwo',
    'owgggggwwwwo',
    'oooooooooooo',
  ]);
  // 電腦螢幕
  stamp(g, 22, 2, [
    'oooooooooooooo',
    'ohhhhhhhhhhhho',
    'ohUUUUUUUUUUho',
    'ohUwwUUUUUUUho',
    'ohUwUUUUUUUUho',
    'ohUUUUUUUUUUho',
    'ohUUUUUUUUuUho',
    'ohUUUUUUUUUUho',
    'ohhhhhhhhhhhho',
    'oooooooooooooo',
    '.....ohho.....',
    '.....ohho.....',
    '....oggggo....',
    '....oooooo....',
  ]);
  // 服務鈴
  stamp(g, 52, 12, ['..oo..', '.oyyo.', 'oyYyyo', 'oddddo', 'oooooo']);
  // 傳單
  stamp(g, 66, 12, [
    'oooooo.oooooo.',
    'opppPo.oUUUuo.',
    'opwwpo.oUwwUo.',
    'oppppo.oUUUUo.',
    'opwwpo.oUwwUo.',
    'oooooo.oooooo.',
  ]);
  // 筆筒
  stamp(g, 92, 6, [
    '.y.r..',
    '.y.r.e',
    '.y.r.e',
    'oooooo',
    'ouuuuo',
    'oUuuuo',
    'ouuuuo',
    'oooooo',
  ]);
  add('counter', toRows(g));
}

// 面談桌 M：3×4，桌子四周有椅子
{
  const g = canvas(48, 64);
  const chairTop = ['.oooooo.', 'oDDDDDDo', 'oddddddo', 'oooooooo',
    'orRRRRro', 'orrrrrro', 'orrrrrro', 'oooooooo'];
  const chairLeft = ['.ooooooo', 'oDdorrro', 'oDdoRrro', 'oDdoRrro',
    'oDdoRrro', 'oDdoRrro', 'oDdorrro', '.ooooooo'];
  stamp(g, 12, 1, chairTop);
  stamp(g, 28, 1, chairTop);
  stamp(g, 12, 55, flip(chairTop));
  stamp(g, 28, 55, flip(chairTop));
  for (const y of [14, 38]) {
    stamp(g, 0, y, chairLeft);
    stamp(g, 40, y, mirror(chairLeft));
  }
  rect(g, 7, 8, 34, 48, 'o');
  rect(g, 8, 9, 32, 46, 'c');
  rect(g, 8, 9, 32, 1, 'C');
  rect(g, 8, 9, 1, 46, 'C');
  rect(g, 8, 52, 32, 2, 'd');
  rect(g, 8, 54, 32, 1, 'D');
  const paper = ['wwwwwww', 'wgggggw', 'wwwwwww', 'wggggww', 'wwwwwww', 'wgggwww', 'wwwwwww'];
  stamp(g, 11, 13, paper);
  stamp(g, 28, 40, paper);
  stamp(g, 29, 13, ['.ooo..', 'oWWWo.', 'oWdWoo', 'oWWWo.', '.ooo..']);
  stamp(g, 20, 26, [
    '...e.e...',
    '.eEeEeEe.',
    'eEEeEEeEe',
    '.eEEeEEe.',
    '..efefe..',
    '...ooo...',
    '..oUUUo..',
    '..oUUUo..',
    '...ooo...',
  ]);
  stamp(g, 12, 39, ['oooooooo', 'ouuuuuuo', 'ouUUUUuo', 'ouuuuuuo',
    'ouuuuuuo', 'ouuuuuuo', 'oooooooo']);
  stamp(g, 23, 43, ['k', 'k', 'k', 'r']);
  add('meetingTable', toRows(g));
}

// 海報板 A：2×3 的軟木板，上面釘著海報，下面有腳
{
  const g = canvas(32, 64);
  rect(g, 1, 6, 30, 48, 'D');
  rect(g, 2, 7, 28, 46, 'd');
  rect(g, 3, 8, 26, 44, 'n');
  for (const [x, y] of [[4, 26], [9, 45], [15, 9], [27, 20], [14, 27], [26, 47], [5, 50], [20, 44]]) {
    rect(g, x, y, 1, 1, 'N');
  }
  const poster = (w, h, fill, head, body) => {
    const p = canvas(w, h, fill);
    rect(p, 0, 0, w, h, 'o');
    rect(p, 1, 1, w - 2, h - 2, fill);
    rect(p, 1, 1, w - 2, 3, head);
    body(p);
    return toRows(p);
  };
  stamp(g, 5, 10, poster(10, 15, 'p', 'P', p => {
    rect(p, 2, 6, 6, 1, 'w'); rect(p, 2, 8, 6, 1, 'w'); rect(p, 2, 10, 4, 1, 'w');
    rect(p, 6, 11, 2, 2, 'y');
  }));
  stamp(g, 17, 11, poster(11, 14, 'U', 'u', p => {
    rect(p, 6, 5, 2, 2, 'y');
    rect(p, 2, 10, 7, 2, 'e'); rect(p, 3, 9, 2, 1, 'e'); rect(p, 6, 8, 2, 2, 'e');
    rect(p, 1, 12, 9, 1, 'f');
  }));
  stamp(g, 5, 29, poster(10, 13, 'Y', 'r', p => {
    rect(p, 2, 5, 6, 1, 'd'); rect(p, 2, 7, 6, 1, 'd'); rect(p, 2, 9, 5, 1, 'd');
  }));
  stamp(g, 17, 30, poster(11, 13, 'E', 'f', p => {
    rect(p, 3, 5, 5, 5, 'w');
    rect(p, 4, 6, 1, 1, 'k'); rect(p, 6, 6, 1, 1, 'k'); rect(p, 4, 8, 3, 1, 'r');
  }));
  for (const [x, y] of [[9, 9], [22, 10], [9, 28], [22, 29]]) rect(g, x, y, 2, 2, 'r');
  rect(g, 6, 54, 3, 7, 'D');
  rect(g, 23, 54, 3, 7, 'D');
  rect(g, 3, 60, 9, 2, 'D');
  rect(g, 20, 60, 9, 2, 'D');
  add('posterBoard', toRows(g));
}

// 影印機 C：3×3 的大型影印機
{
  const g = canvas(48, 64);
  // 上蓋＋送紙器
  rect(g, 3, 6, 42, 14, 'o');
  rect(g, 4, 7, 40, 12, 'G');
  rect(g, 4, 7, 40, 1, 'H');
  rect(g, 7, 9, 22, 5, 'o');
  rect(g, 8, 10, 20, 3, 'H');
  rect(g, 10, 11, 14, 1, 'w');
  // 機身
  rect(g, 2, 19, 44, 42, 'o');
  rect(g, 3, 20, 42, 40, 'H');
  rect(g, 3, 20, 42, 1, 'w');
  // 操作面板
  rect(g, 27, 21, 16, 9, 'o');
  rect(g, 28, 22, 14, 7, 'h');
  rect(g, 29, 23, 7, 4, 'U');
  rect(g, 30, 24, 3, 1, 'w');
  rect(g, 38, 23, 2, 2, 'e');
  rect(g, 38, 26, 2, 1, 'r');
  rect(g, 40, 26, 1, 1, 'y');
  // 出紙處（左側的紙）
  rect(g, 0, 23, 13, 6, 'o');
  rect(g, 1, 24, 11, 4, 'w');
  rect(g, 2, 25, 8, 1, 'G');
  // 藍色飾條
  rect(g, 3, 32, 42, 2, 'u');
  // 兩層紙匣
  for (const y of [36, 46]) {
    rect(g, 5, y, 38, 9, 'o');
    rect(g, 6, y + 1, 36, 7, 'G');
    rect(g, 6, y + 1, 36, 1, 'H');
    rect(g, 18, y + 3, 12, 2, 'h');
  }
  rect(g, 3, 56, 42, 4, 'g');
  rect(g, 5, 61, 5, 3, 'k');
  rect(g, 38, 61, 5, 3, 'k');
  add('copier', toRows(g));
}

// 垃圾桶 G：2×2 的資源回收桶（藍、綠、黃、灰）
{
  const BIN = [
    '................',
    '...oooooooooo...',
    '..o1111111111o..',
    '..o1111111111o..',
    '..oooooooooooo..',
    '...o32222222o...',
    '...o32222222o...',
    '...o3222ww22o...',
    '...o322w22w2o...',
    '...o32wwwwwwo...',
    '...o32222222o...',
    '...o32222222o...',
    '...o32222222o...',
    '...o22222222o...',
    '....oooooooo....',
    '................',
  ];
  const g = canvas(32, 32);
  stamp(g, 0, 0, recolor(BIN, { 1: 'v', 2: 'u', 3: 'U' }));
  stamp(g, 16, 0, recolor(BIN, { 1: 'f', 2: 'e', 3: 'E' }));
  stamp(g, 0, 16, recolor(BIN, { 1: 'N', 2: 'y', 3: 'Y' }));
  stamp(g, 16, 16, recolor(BIN, { 1: 'h', 2: 'g', 3: 'G' }));
  add('recycleBins', toRows(g));
}

// 書櫃 B：3×2，三層彩色的書
{
  const g = canvas(48, 48);
  rect(g, 0, 4, 48, 44, 'D');
  rect(g, 2, 6, 44, 39, 'd');
  const shelves = [
    { bottom: 17, books: [['r', 3, 10], ['u', 3, 11], ['y', 2, 9], ['e', 3, 10], ['p', 3, 11], ['V', 2, 8],
      ['W', 4, 3], ['u', 3, 10], ['r', 2, 9], ['e', 3, 11], ['y', 3, 10], ['P', 2, 9]] },
    { bottom: 30, books: [['e', 3, 10], ['V', 3, 9], ['r', 2, 10], ['y', 3, 8], ['u', 3, 10], ['p', 2, 9],
      ['e', 3, 10], ['r', 3, 9], ['W', 5, 4], ['u', 2, 10], ['y', 3, 9]] },
    { bottom: 43, books: [['u', 3, 10], ['y', 3, 9], ['p', 3, 10], ['e', 2, 8], ['r', 3, 10], ['V', 3, 9],
      ['u', 2, 10], ['y', 3, 9], ['e', 3, 10], ['r', 2, 8], ['p', 3, 9]] },
  ];
  for (const s of shelves) {
    let x = 3;
    for (const [col, w, h] of s.books) {
      if (x + w > 45) break;
      rect(g, x, s.bottom - h + 1, w, h, col);
      if (col !== 'W' && w >= 2) rect(g, x, s.bottom - h + 3, w, 1, 'W');
      if (col === 'W') rect(g, x, s.bottom - h + 1, w, 1, 'T');
      x += w + 1;
    }
    rect(g, 2, s.bottom + 1, 44, 2, 'c');
    rect(g, 2, s.bottom + 1, 44, 1, 'C');
  }
  add('bookshelf', toRows(g));
}

// 倉庫 W：3×3 的鐵架，放紙箱、殺蟲劑、海報筒、水桶
{
  const g = canvas(48, 64);
  rect(g, 4, 8, 40, 53, 'H');
  rect(g, 1, 6, 3, 58, 'h');
  rect(g, 44, 6, 3, 58, 'h');
  rect(g, 2, 6, 1, 58, 'g');
  rect(g, 45, 6, 1, 58, 'g');
  const box = (x, bottom, w, h) => {
    rect(g, x, bottom - h + 1, w, h, 'N');
    rect(g, x + 1, bottom - h + 2, w - 2, h - 2, 'n');
    rect(g, x + Math.floor(w / 2), bottom - h + 2, 1, 3, 'Y');
    rect(g, x + 2, bottom - 3, Math.min(5, w - 4), 2, 'W');
  };
  const shelfYs = [6, 24, 42, 58];
  for (const y of shelfYs) {
    rect(g, 1, y, 46, 3, 'g');
    rect(g, 1, y, 46, 1, 'G');
    rect(g, 1, y + 2, 46, 1, 'h');
  }
  // 第一層
  box(5, 23, 14, 11);
  box(20, 23, 9, 7);
  rect(g, 31, 13, 4, 11, 'r'); rect(g, 31, 11, 4, 2, 'G'); rect(g, 32, 15, 1, 6, 'R'); // 殺蟲劑
  rect(g, 37, 18, 6, 6, 'p'); rect(g, 37, 18, 6, 1, 'w'); rect(g, 39, 18, 1, 6, 'P'); // 海報筒
  // 第二層
  box(5, 41, 12, 12);
  box(18, 41, 12, 9);
  box(31, 41, 12, 13);
  // 第三層
  box(5, 57, 17, 10);
  rect(g, 25, 49, 9, 9, 'o'); rect(g, 26, 50, 7, 7, 'u'); rect(g, 26, 50, 7, 1, 'U'); // 水桶
  rect(g, 36, 50, 6, 8, 'k'); rect(g, 37, 51, 4, 3, 'y'); // 手電筒
  rect(g, 1, 61, 3, 3, 'h');
  rect(g, 44, 61, 3, 3, 'h');
  add('storage', toRows(g));
}

// 門口 E：2×5。左欄是自動玻璃門的軌道（玻璃門滑開停在上下兩端），右欄是長地墊＋兩盆植物
{
  const g = canvas(32, 80);
  rect(g, 0, 0, 16, 80, 'H');
  for (let y = 0; y < 80; y += 8) rect(g, 0, y, 16, 1, 'G');
  rect(g, 0, 0, 1, 80, 'g');
  rect(g, 15, 0, 1, 80, 'g');
  for (const y0 of [0, 58]) {
    rect(g, 3, y0, 10, 22, 'h');
    rect(g, 4, y0 + 1, 8, 20, 'U');
    rect(g, 5, y0 + 3, 1, 3, 'w');
    rect(g, 6, y0 + 2, 1, 2, 'w');
    rect(g, 9, y0 + 12, 1, 4, 'w');
    rect(g, 11, y0 + 9, 1, 3, 'h');
  }
  rect(g, 17, 17, 14, 46, 'o');
  rect(g, 18, 18, 12, 44, 'r');
  for (let y = 21; y < 60; y += 4) rect(g, 20, y, 8, 1, 'R');
  rect(g, 18, 18, 12, 1, 'R');
  stamp(g, 16, 0, PLANT);
  stamp(g, 16, 64, PLANT);
  add('entrance', toRows(g));
}

// 地圖字元 → 多格物件（pad = 往上多突出的列數，突出的物件會參與 y 排序）
export const BLOCKS = {
  K: { art: 'counter', pad: 1 },
  M: { art: 'meetingTable', pad: 0 },
  A: { art: 'posterBoard', pad: 1 },
  C: { art: 'copier', pad: 1 },
  G: { art: 'recycleBins', pad: 0 },
  B: { art: 'bookshelf', pad: 1 },
  W: { art: 'storage', pad: 1 },
  E: { art: 'entrance', pad: 0 },
};

// 每個地圖字元怎麼畫（給 tileLayout 用，也讓測試確認每個字元都有圖）
export const CHAR_ART = {
  '.': { kind: 'tile', sprites: ['floor'] },
  ' ': { kind: 'tile', sprites: ['outside'] },
  '#': { kind: 'wall' },
  D: { kind: 'tile', sprites: ['doorD'] },
  X: { kind: 'tile', sprites: ['restFloor', 'doorX'] },
  R: { kind: 'tile', sprites: ['restFloor'] },
  T: { kind: 'tile', sprites: ['toiletFloor'] },
  g: { kind: 'tile', sprites: ['toiletFloor', 'smallBin'] },
  P: { kind: 'tile', sprites: ['floor', 'phone'] },
  U: { kind: 'stairs' },
  S: { kind: 'seat' },
  ...Object.fromEntries(Object.keys(BLOCKS).map(ch => [ch, { kind: 'block' }])),
};

// 地圖上的裝飾（畫在地板之上）。art 是多格圖時，(x, y) 是左上角。
export const DECOR = {
  1: [
    { x: 16, y: 0, art: 'sofa' },
    { x: 16, y: 1, art: 'lowTable' },
    { x: 17, y: 6, art: 'waterCooler' },
    { x: 17, y: 7, art: 'plant' },
    { x: 17, y: 2, art: 'plant' },
    { x: 8, y: 10, art: 'arrowUp' },
    { x: 8, y: 11, art: 'arrowUp' },
  ],
  2: [
    { x: 4, y: 12, art: 'toilet' },
    { x: 6, y: 12, art: 'sink' },
    { x: 10, y: 10, art: 'arrowDown' },
    { x: 10, y: 11, art: 'arrowDown' },
  ],
};
