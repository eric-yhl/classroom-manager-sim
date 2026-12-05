// 1F 的家具：電話、植物、沙發、矮桌、飲水機、櫃台、面談桌、海報板、影印機、資源回收桶、門口
import { canvas, rect, stamp, toRows, mirror, flip, recolor } from '../pixelKit.js';
import { add } from './registry.js';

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

export const PLANT = [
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

// 「歡迎」兩個字（11×11 點陣），直寫在地墊上
const WELCOME = [
  '..#.#..#...',
  '###.####...',
  '..#.#..####',
  '######.#..#',
  '#.##.#..#..',
  '######..#..',
  '.#####..#..',
  '##.#...#.#.',
  '.#####.#.#.',
  '.#.#...#..#',
  '.######...#',
  '...........',
  '...........',
  '.#....#....',
  '..#.##.####',
  '....#..#..#',
  '###.#..#..#',
  '..#.#..#..#',
  '.#..#..#..#',
  '###.#.##..#',
  '..#.##.#.##',
  '..#....#...',
  '.#.#...#...',
  '#...#######',
];

// 門口 E：2×5。左欄是店門：上下兩端是門框（深色門柱），中間是自動玻璃門的軌道，
// 玻璃門滑開停在兩端，最左邊是門檻。右欄是寫著「歡迎」的紅地墊＋兩盆植物。
{
  const g = canvas(32, 80);
  rect(g, 0, 0, 16, 80, 'H');
  for (let y = 0; y < 80; y += 8) rect(g, 0, y, 16, 1, 'G');
  rect(g, 15, 0, 1, 80, 'g');
  for (const y0 of [5, 53]) {
    rect(g, 3, y0, 10, 22, 'h');
    rect(g, 4, y0 + 1, 8, 20, 'U');
    rect(g, 5, y0 + 3, 1, 3, 'w');
    rect(g, 6, y0 + 2, 1, 2, 'w');
    rect(g, 9, y0 + 12, 1, 4, 'w');
    rect(g, 11, y0 + 9, 1, 3, 'h');
  }
  // 門檻（金屬條）
  rect(g, 0, 0, 3, 80, 'g');
  rect(g, 1, 0, 1, 80, 'G');
  // 上下的門框：深色木頭門柱，往外（左）凸出一點
  for (const y0 of [0, 75]) {
    rect(g, 0, y0, 16, 5, 'o');
    rect(g, 1, y0 + 1, 14, 3, 'D');
    rect(g, 1, y0 + 1, 14, 1, 'd');
  }
  // 地墊
  rect(g, 17, 16, 14, 48, 'o');
  rect(g, 18, 17, 12, 46, 'r');
  rect(g, 19, 18, 10, 44, 'R');
  rect(g, 20, 19, 8, 42, 'r');
  rect(g, 18, 21, 12, 28, 'r');
  stamp(g, 18, 23, WELCOME.map(r => r.replace(/#/g, 'W')));
  stamp(g, 21, 52, ['.W.W.', 'WWWWW', 'WWWWW', '.WWW.', '..W..']);
  stamp(g, 16, 0, PLANT);
  stamp(g, 16, 64, PLANT);
  add('entrance', toRows(g));
}

