// NPC 的像素圖（純資料）：學生（大頭小孩）、老師（大人，7 種配色）、愛心。
// 同一組外型只產生一次（記住同一個物件），畫面的 sprite 快取才能重複使用。
import { HAIR_COLORS, SHIRT_COLORS, SKIN_COLORS } from './names.js';

const OUTLINE = '#3a2a2a';

// ───────── 學生：16×20 ─────────
// h 頭髮、H 頭髮亮部、s 皮膚、e 眼睛、b 腮紅、m 嘴、c 衣服、C 衣服暗部、w 領子、p 褲子／裙子、k 鞋、P 髮夾
const KID_BOY = [
  '................',
  '.....oooooo.....',
  '...oohhhhhhoo...',
  '..ohhhhhhhhhho..',
  '.ohhhHHhhhhhhho.',
  '.ohhhhhhhhhhhho.',
  '.ohhsshhhhsshho.',
  '.ohssssssssssho.',
  '.ossessssssesso.',
  '.ossessssssesso.',
  '.osbsssmmsssbso.',
  '..osssssssssso..',
  '...occcwwccco...',
  '..occcccccccco..',
  '.osccccccccccso.',
  '..oCCCCCCCCCCo..',
  '...oppppppppo...',
  '...opppoopppo...',
  '...okkkookkko...',
  '...oooo..oooo...',
];

const KID_GIRL = [
  '................',
  '.....oooooo.....',
  '...oohhhhhhoo...',
  '..ohhhhhhhhPPo..',
  '.ohhhHHhhhhPPho.',
  '.ohhhhhhhhhhhho.',
  '.ohhsshhhhsshho.',
  '.ohssssssssssho.',
  '.ohsessssssesho.',
  '.ohsessssssesho.',
  '.ohbsssmmsssbho.',
  '.ohhsssssssshho.',
  '.ohoccwwwwccoho.',
  '.ohoccccccccoho.',
  '.osccccccccccso.',
  '..oCCCCCCCCCCo..',
  '..oppppppppppo..',
  '...osso..osso...',
  '...okko..okko...',
  '...oooo..oooo...',
];

// 背面：臉換成頭髮
function backOf(rows, hairRows) {
  return rows.map((r, y) => {
    if (y >= 5 && y <= hairRows) return r.replace(/[sebmPw]/g, 'h');
    if (y === 3 || y === 4) return r.replace(/P/g, 'h');
    return r;
  });
}
const KID_BOY_BACK = backOf(KID_BOY, 10);
const KID_GIRL_BACK = backOf(KID_GIRL, 13);

function shade(hex, k) {
  const n = parseInt(hex.slice(1), 16);
  const ch = s => Math.max(0, Math.min(255, Math.round(((n >> s) & 255) * k)));
  return `#${[16, 8, 0].map(s => ch(s).toString(16).padStart(2, '0')).join('')}`;
}

const kidCache = new Map();

// look = { gender, hair, shirt, skin }（索引）。回傳 { front, back, palette }，同一組外型回傳同一個物件。
export function studentArt(look) {
  const key = `${look.gender}|${look.hair}|${look.shirt}|${look.skin}`;
  let art = kidCache.get(key);
  if (art) return art;
  const hair = HAIR_COLORS[look.hair % HAIR_COLORS.length];
  const shirt = SHIRT_COLORS[look.shirt % SHIRT_COLORS.length];
  const skin = SKIN_COLORS[look.skin % SKIN_COLORS.length];
  const girl = look.gender === 'girl';
  art = {
    front: girl ? KID_GIRL : KID_BOY,
    back: girl ? KID_GIRL_BACK : KID_BOY_BACK,
    palette: {
      o: OUTLINE, h: hair, H: shade(hair, 1.8), s: skin, e: '#2d2a33', b: '#f6a5a0', m: '#c9605a',
      c: shirt, C: shade(shirt, 0.8), w: '#ffffff', p: girl ? '#5a6fa8' : '#3f4a66', k: '#5a3a2a', P: '#ff8fb1',
    },
  };
  kidCache.set(key, art);
  return art;
}

// A9 蟑螂：站在椅子上、兩手舉高、嘴巴張開尖叫的學生（只有正面）
const scaredCache = new Map();
export function scaredArt(look) {
  const base = studentArt(look);
  let art = scaredCache.get(base);
  if (art) return art;
  const rows = base.front.map(r => r.replace('mm', 'ee'));
  for (const [y, x, ch] of [[4, 0, 'o'], [5, 0, 's'], [6, 0, 's'], [7, 0, 'c'], [4, 15, 'o'], [5, 15, 's'], [6, 15, 's'], [7, 15, 'c']]) {
    rows[y] = rows[y].slice(0, x) + ch + rows[y].slice(x + 1);
  }
  art = { front: rows, palette: base.palette };
  scaredCache.set(base, art);
  return art;
}

// 椅子（站在上面的學生腳下）：16×5
export const CHAIR = ['..oooooooooooo..', '..oddddddddddo..', '..oooooooooooo..', '...od......do...', '...oo......oo...'];
export const CHAIR_PALETTE = { o: '#3a2a2a', d: '#a8743a' };

// 蟑螂（5×4，兩個影格：腳的位置不同）
export const ROACH = [
  ['k.....k', '.k.k.k.', 'k.bbb.k', '.bbHbb.', 'kbbbbbk', '..bbb..'],
  ['.k...k.', 'k.k.k.k', '.kbbbk.', 'kbbHbbk', '.bbbbb.', 'k.bbb.k'],
];
export const ROACH_PALETTE = { k: '#2a1a12', b: '#6b3a1e', H: '#b06a3a' };

// ───────── 老師：16×23 ─────────
const ADULT = [
  '................',
  '.....oooooo.....',
  '....ohhhhhho....',
  '...ohhhhhhhho...',
  '...ohHhhhhhho...',
  '...ohssssssho...',
  '...osssssssso...',
  '...osesssseso...',
  '...osesssseso...',
  '...osssmmssso...',
  '....osssssso....',
  '.....oswwso.....',
  '...occcwwccco...',
  '..occccTTcccco..',
  '..occccTTcccco..',
  '.osccccTTccccso.',
  '.osCCCCCCCCCCso.',
  '..oppppppppppo..',
  '...opppoopppo...',
  '...opppoopppo...',
  '...opppoopppo...',
  '...okkkookkko...',
  '...oooo..oooo...',
];

function setAt(rows, y, x, ch) {
  const r = rows[y];
  rows[y] = r.slice(0, x) + ch + r.slice(x + 1);
}

function adultRows({ long, glasses, skirt }) {
  const rows = [...ADULT];
  if (long) {
    // 長髮垂到肩膀
    for (let y = 4; y <= 14; y++) {
      setAt(rows, y, 2, 'h');
      setAt(rows, y, 13, 'h');
      setAt(rows, y, 1, 'o');
      setAt(rows, y, 14, 'o');
    }
  }
  if (glasses) {
    for (const x of [4, 6, 9, 11, 7, 8]) setAt(rows, 7, x, 'g');
  }
  if (skirt) {
    for (const y of [18, 19, 20]) rows[y] = rows[y].replace(/p/g, 's');
  }
  return rows;
}

// 7 位老師的配色（對應 names.js 的 look 編號）
export const TEACHER_LOOKS = [
  { hair: '#2b2230', shirt: '#f59ac1', tie: '#ffffff', pants: '#3f4a66', long: true, skirt: true },
  { hair: '#3d2a22', shirt: '#4c86c6', tie: '#f2c14e', pants: '#2d2a33', glasses: true },
  { hair: '#7a4a2a', shirt: '#f6e6c8', tie: '#e0604f', pants: '#6d4b3d', long: true },
  { hair: '#1f2a3d', shirt: '#5aa55a', tie: '#ffffff', pants: '#3f4a66' },
  { hair: '#5a3a26', shirt: '#8a6fc0', tie: '#f6e6c8', pants: '#2d2a33', long: true, glasses: true, skirt: true },
  { hair: '#2b2230', shirt: '#e27d4f', tie: '#3d2a22', pants: '#5a4a3a', glasses: true },
  { hair: '#a8643a', shirt: '#3ab0a8', tie: '#ffffff', pants: '#3f4a66', long: true },
  // T3 錄取的新老師（編號 7、8）
  { hair: '#4a2a1a', shirt: '#c0392b', tie: '#f6e6c8', pants: '#2d2a33', glasses: true },
  { hair: '#1b1b1b', shirt: '#f2c14e', tie: '#3d2a22', pants: '#5a4a3a', long: true, skirt: true },
];

const teacherCache = new Map();

export function teacherArt(lookIndex) {
  let art = teacherCache.get(lookIndex);
  if (art) return art;
  const L = TEACHER_LOOKS[lookIndex % TEACHER_LOOKS.length];
  const front = adultRows(L);
  const back = front.map((r, y) => (y >= 5 && y <= (L.long ? 14 : 10) ? r.replace(/[sembgw]/g, 'h') : r));
  art = {
    front,
    back,
    palette: {
      o: OUTLINE, h: L.hair, H: shade(L.hair, 1.8), s: '#f6d2b8', e: '#2d2a33', m: '#c9605a', b: '#f6a5a0',
      g: '#2d2a33', w: '#ffffff', c: L.shirt, C: shade(L.shirt, 0.8), T: L.tie, p: L.pants, k: '#2d2a33',
    },
  };
  teacherCache.set(lookIndex, art);
  return art;
}

// ───────── 愛心：5×4（滿、半、空） ─────────
const HEART = ['rr.rr', 'rrrrR', '.rrR.', '..R..'];
export const HEART_PALETTE = { r: '#ff5a6e', R: '#c9344a', g: '#6b5a5e', G: '#4a3c40', w: '#ffd0d6' };
export const HEARTS = {
  full: ['rw.rr', 'rrrrR', '.rrR.', '..R..'],
  half: HEART.map(r => [...r].map((ch, x) => (ch === '.' || x < 3 ? ch : 'g')).join('').replace(/R(?=$)/, 'G')),
  empty: HEART.map(r => r.replace(/r/g, 'g').replace(/R/g, 'G')),
};
export const HEART_W = 5;
export const HEART_STEP = 5;

// 滿意度 → 第 i 顆愛心（0–4）：每顆 20%，四捨五入到半顆（10% 為單位）。不配置陣列，畫面每格都可以呼叫。
export function heartStateAt(satisfaction, i) {
  const halves = Math.max(0, Math.min(10, Math.round(satisfaction / 10)));
  const left = halves - i * 2;
  return left >= 2 ? 'full' : left === 1 ? 'half' : 'empty';
}

export function heartStates(satisfaction) {
  return [0, 1, 2, 3, 4].map(i => heartStateAt(satisfaction, i));
}

// ───────── 臨時 NPC（大人，16×23）：家長、路人、應徵者、訪查員 ─────────
// 每種有幾個配色變化（variant），同一組只產生一次
export const VISITOR_LOOKS = {
  parent: [
    { hair: '#3d2a22', shirt: '#c98a5a', tie: '#c98a5a', pants: '#3f4a66', long: true, skirt: true },
    { hair: '#1f2a3d', shirt: '#6a8caf', tie: '#6a8caf', pants: '#2d2a33', glasses: true },
    { hair: '#5a3a26', shirt: '#d96f8a', tie: '#ffffff', pants: '#4a3a5a', long: true },
    { hair: '#2b2230', shirt: '#7a9a5a', tie: '#7a9a5a', pants: '#3a3a3a' },
  ],
  passerby: [
    { hair: '#2b2230', shirt: '#e8c25a', tie: '#e8c25a', pants: '#4a5a7a' },
    { hair: '#7a4a2a', shirt: '#5ab0c8', tie: '#5ab0c8', pants: '#5a4a3a', long: true },
    { hair: '#1f2a3d', shirt: '#b0b0b0', tie: '#b0b0b0', pants: '#2d2a33', glasses: true },
    { hair: '#3d2a22', shirt: '#e07a5a', tie: '#e07a5a', pants: '#3f4a66', long: true, skirt: true },
  ],
  applicant: [
    { hair: '#2b2230', shirt: '#2f3a5a', tie: '#e0604f', pants: '#2f3a5a', glasses: true },
    { hair: '#3d2a22', shirt: '#3a3a44', tie: '#ffffff', pants: '#3a3a44', long: true, skirt: true },
    { hair: '#5a3a26', shirt: '#2f4a3a', tie: '#f2c14e', pants: '#2f4a3a' },
    { hair: '#1f2a3d', shirt: '#4a3a5a', tie: '#ff8fb1', pants: '#4a3a5a', long: true },
  ],
  inspector: [
    { hair: '#4a4a4a', shirt: '#22262e', tie: '#c0392b', pants: '#22262e', glasses: true, clipboard: true },
  ],
  // 經理（§9.2）：年紀比較大、灰髮禿頂、八字鬍、眼鏡、深藍西裝金領帶、拿資料夾
  manager: [
    { hair: '#a8a4a0', shirt: '#26324e', tie: '#e0b040', pants: '#26324e', glasses: true, clipboard: true, older: true },
  ],
  // ── Phase F1 ──
  // P10：淋成落湯雞的家長（頭髮濕成深色、身上有水滴）
  wetParent: [
    { hair: '#1c1a22', shirt: '#7a8aa0', tie: '#7a8aa0', pants: '#2d2a33', wet: true },
    { hair: '#241a1a', shirt: '#8a7a5a', tie: '#8a7a5a', pants: '#3a3448', glasses: true, wet: true },
  ],
  // P10：借到傘、撐著傘離開的家長
  umbrellaParent: [
    { hair: '#1c1a22', shirt: '#7a8aa0', tie: '#7a8aa0', pants: '#2d2a33', umbrella: '#4fb0ff' },
    { hair: '#241a1a', shirt: '#8a7a5a', tie: '#8a7a5a', pants: '#3a3448', glasses: true, umbrella: '#ff8fb1' },
  ],
  // P9：提著一大盒點心（綁緞帶的粉紅盒子）的家長
  snackParent: [
    { hair: '#3d2a22', shirt: '#f2c14e', tie: '#f2c14e', pants: '#4a3a5a', long: true, skirt: true, snacks: true },
    { hair: '#2b2230', shirt: '#5aa58a', tie: '#5aa58a', pants: '#3a3a3a', long: true, glasses: true, snacks: true },
  ],
  // 有台詞說是「媽媽」「爸爸」的事件用（P3 爸爸、P5／P6 媽媽）
  mom: [
    { hair: '#3d2a22', shirt: '#c98a5a', tie: '#c98a5a', pants: '#3f4a66', long: true, skirt: true },
    { hair: '#5a3a26', shirt: '#d96f8a', tie: '#ffffff', pants: '#4a3a5a', long: true },
    { hair: '#2b2230', shirt: '#8a6fc0', tie: '#8a6fc0', pants: '#3a3a3a', long: true, glasses: true, skirt: true },
  ],
  dad: [
    { hair: '#1f2a3d', shirt: '#6a8caf', tie: '#6a8caf', pants: '#2d2a33', glasses: true },
    { hair: '#2b2230', shirt: '#7a9a5a', tie: '#7a9a5a', pants: '#3a3a3a' },
    { hair: '#3d2a22', shirt: '#e6e2d6', tie: '#3f4a66', pants: '#3f4a66' },
  ],
  // A5：區管（灰色套裝、紅色領巾、識別證、拿著小本子）
  district: [
    { hair: '#3a2420', shirt: '#6a6e78', tie: '#d6334f', pants: '#4a4e58', long: true, skirt: true, glasses: true, clipboard: true },
  ],
};

// 名字（事件地點、紀錄用）
export const VISITOR_NAMES = {
  parent: '家長', passerby: '路人', applicant: '應徵者', inspector: '訪查員', manager: '經理',
  wetParent: '家長', umbrellaParent: '家長', snackParent: '家長', mom: '家長', dad: '家長', district: '區管',
};

// 撐開的雨傘（畫在頭上，sprite 往上多 5 列）
const UMBRELLA = [
  '.......oo.......',
  '....oouuuuoo....',
  '..ouuUuuuuUuuo..',
  '.ouuUuuuuuuUuuo.',
  'ouuUuuuuuuuuUuuo',
  'oUuoUuuooUuoUuUo',
  '.o..o..jj..o..o.',
];

const visitorCache = new Map();

export function visitorArt(look, variant = 0) {
  const list = VISITOR_LOOKS[look] ?? VISITOR_LOOKS.passerby;
  const key = `${look}|${variant % list.length}`;
  let art = visitorCache.get(key);
  if (art) return art;
  const L = list[variant % list.length];
  const front = adultRows(L);
  if (L.older) {
    // 頭頂禿了（露出皮膚）、兩側灰髮、八字鬍
    front[2] = '....osssssso....';
    front[3] = '...ohssssssho...';
    front[4] = '...ohssssssho...';
    front[9] = '...osshhhhsso...';
  }
  if (L.clipboard) {
    // 訪查員拿著資料夾（右手邊）
    for (const [y, row] of [[14, 'oddddo'], [15, 'odwwdo'], [16, 'odwwdo'], [17, 'oddddo']]) {
      front[y] = front[y].slice(0, 10) + row;
    }
  }
  if (L.snacks) {
    // 雙手捧著綁緞帶的點心盒（胸前）
    for (const [y, row] of [[13, '..oyyyyyyyyo..'], [14, '..oxxxyyxxxo..'], [15, '..oxxxyyxxxo..'], [16, '..oooooooooo..']]) {
      front[y] = `.${row}.`;
    }
  }
  if (L.wet) {
    // 水滴（頭髮、肩膀上）
    for (const [y, x] of [[3, 3], [6, 12], [12, 2], [15, 13], [18, 1]]) setAt(front, y, x, 'q');
  }
  let rows = front;
  if (L.umbrella) {
    // 撐傘：右手舉著傘柄，傘面在頭上
    rows = [...UMBRELLA, ...front];
    for (let y = UMBRELLA.length; y <= UMBRELLA.length + 12; y++) setAt(rows, y, 7, rows[y][7] === '.' ? 'j' : rows[y][7]);
  }
  const back = rows.map((r, y) => {
    const yy = y - (rows.length - front.length);
    return yy >= 5 && yy <= (L.long ? 14 : 10) ? r.replace(/[sembgw]/g, 'h') : r;
  });
  art = {
    front: rows,
    back,
    palette: {
      o: OUTLINE, h: L.hair, H: shade(L.hair, 1.8), s: '#f6d2b8', e: '#2d2a33', m: '#c9605a', b: '#f6a5a0',
      g: '#2d2a33', w: '#ffffff', c: L.shirt, C: shade(L.shirt, 0.8), T: L.tie, p: L.pants, k: '#2d2a33', d: '#8a5a3a',
      q: '#8fd0ff', u: L.umbrella ?? '#4fb0ff', U: shade(L.umbrella ?? '#4fb0ff', 1.3), j: '#5a3a26',
      x: '#ff8fb1', y: '#fff3d6',
    },
  };
  visitorCache.set(key, art);
  return art;
}

// ───────── Phase G：頭上的泡泡（13×13）───────────
// 休會的學生「收書包」：白色對話泡泡裡一個紅色書包
export const BAG_BUBBLE = [
  '.ooooooooooo.',
  'oWWWWWWWWWWWo',
  'oWWWWkkkWWWWo',
  'oWWWkWWWkWWWo',
  'oWWBBBBBBBWWo',
  'oWWBHBBBBBWWo',
  'oWWBBpppBBWWo',
  'oWWBBpypBBWWo',
  'oWWBBBBBBBWWo',
  'oWWWWWWWWWWWo',
  '.ooooWWWoooo.',
  '.....oWo.....',
  '......o......',
];
export const BAG_BUBBLE_PALETTE = { o: '#4a3428', W: '#fff8ec', k: '#5a3a26', B: '#d6334f', H: '#ff8a9a', p: '#a8243a', y: '#ffe066' };

// 生氣的家長：紅色的「！！」泡泡（畫的時候左右抖）
export const ANGRY_BUBBLE = [
  '.ooooooooooo.',
  'oRRRRRRRRRRRo',
  'oRRwwRRRwwRRo',
  'oRRwwRRRwwRRo',
  'oRRwwRRRwwRRo',
  'oRRwwRRRwwRRo',
  'oRRwwRRRwwRRo',
  'oRRRRRRRRRRRo',
  'oRRwwRRRwwRRo',
  'oRRRRRRRRRRRo',
  '.ooooRRRoooo.',
  '.....oRo.....',
  '......o......',
];
export const ANGRY_BUBBLE_PALETTE = { o: '#4a1a1a', R: '#e0473f', w: '#fff8ec' };

// 慶祝的閃光（5×5、3×3 兩種大小輪流）
export const SPARKLE_BIG = ['..w..', '..y..', 'wyWyw', '..y..', '..w..'];
export const SPARKLE_SMALL = ['.y.', 'yWy', '.y.'];
export const SPARKLE_PALETTE = { w: '#fff8ec', y: '#ffd54a', W: '#ffffff' };
