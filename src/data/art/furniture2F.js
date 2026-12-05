// 2F 的家具：自習座位、隔板、廁所（垃圾桶、馬桶、洗手台）、書櫃、倉庫
import { canvas, rect, toRows } from '../pixelKit.js';
import { add } from './registry.js';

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

