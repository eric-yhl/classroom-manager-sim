// 兩層樓地圖（使用者設計）。座標 (x, y) = (欄, 列)，從 0 開始。
export const MAP_W = 18;
export const MAP_H = 13;

export const FLOORS = {
  1: [
    '..........#.MMM#RR',
    '..........#.MMM#RR',
    '.........P#.MMM#RR',
    '....KKKKKKK.MMM#RR',
    ' EE............#RX',
    ' EE............#RR',
    ' EE............#RR',
    ' EE............DRR',
    ' EE............###',
    '......######......',
    '.AA...UUUUU#..CCC.',
    '.AA...UUUUU#GGCCC.',
    '.AA...###UU#GGCCC.',
  ],
  2: [
    '########..########',
    '#.#.#.#....#.#.#.#',
    'S.S.S.S....S.S.S.S',
    '..................',
    'S.S.S......S.S.S.S',
    '#.#.#......#.#.#.#',
    '######....########',
    '..................',
    '..................',
    '........######....',
    '....TTT.UUUUU#.WWW',
    '.BBBTTT.UUUUU#.WWW',
    '.BBBTgT.###UU#.WWW',
  ],
};

export const TILES = {
  '.': { name: '地板', walk: true },
  '#': { name: '牆', walk: false },
  ' ': { name: '外面', walk: false },
  E: { name: '門口', walk: true },
  D: { name: '休息區的門', walk: true },
  R: { name: '講師休息區', walk: true },
  T: { name: '廁所', walk: true },
  U: { name: '樓梯', walk: true },
  X: { name: '暗門', walk: false, id: 'backdoor' },
  K: { name: '櫃台', walk: false, id: 'counter' },
  M: { name: '面談桌', walk: false, id: 'meetingTable' },
  P: { name: '電話', walk: false, id: 'phone' },
  A: { name: '海報區', walk: false, id: 'poster' },
  C: { name: '影印機', walk: false, id: 'copier' },
  G: { name: '垃圾桶', walk: false, id: 'trash1F' },
  g: { name: '廁所垃圾桶', walk: false, id: 'trashWC' },
  S: { name: '座位', walk: false, id: 'seat' },
  B: { name: '書櫃', walk: false, id: 'bookshelf' },
  W: { name: '倉庫', walk: false, id: 'storage' },
};

// 2F 的 S 依閱讀順序（由上到下、由左到右）對應的座位編號
export const SEAT_NUMBERS = [1, 3, 5, 7, 15, 12, 10, 8, 2, 4, 6, 14, 13, 11, 9];

// 換層後出現的位置（不是樓梯格，避免立刻又換層）
export const ARRIVAL = { 1: { x: 5, y: 11 }, 2: { x: 7, y: 11 } };

export const START = { floor: 1, x: 6, y: 1 };

export function tileAt(floor, x, y) {
  const rows = FLOORS[floor];
  if (!rows || y < 0 || y >= MAP_H || x < 0 || x >= MAP_W) return ' ';
  return rows[y][x];
}

export function tileInfo(ch) {
  return TILES[ch] ?? TILES[' '];
}

const SEAT_LIST = (() => {
  const out = [];
  let i = 0;
  FLOORS[2].forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === 'S') out.push({ num: SEAT_NUMBERS[i++], x, y });
    });
  });
  return out;
})();

export function seats() {
  return SEAT_LIST.map(s => ({ ...s }));
}

export function seatAt(x, y) {
  const s = SEAT_LIST.find(s => s.x === x && s.y === y);
  return s ? { ...s } : null;
}

// 裝飾家具的碰撞（畫在地板上的家具，地圖字元本身是可走的格子）
export const BLOCKED_DECOR = {
  1: [[16, 0], [17, 0], [16, 1], [17, 1], [17, 2], [17, 6], [17, 7]], // 沙發、矮桌、植物、飲水機
  2: [[4, 12], [6, 12]], // 馬桶、洗手台
};
const BLOCKED_SET = new Set(Object.entries(BLOCKED_DECOR).flatMap(([f, list]) => list.map(([x, y]) => `${f}:${x},${y}`)));

export function isDecorBlocked(floor, x, y) {
  return BLOCKED_SET.has(`${floor}:${x},${y}`);
}

// 有牆圍起來的房間：房間格和外面的格子之間是牆，只能從門（一對格子）進出
export const WALLED_ROOMS = [
  { floor: 2, tiles: 'Tg', door: { inside: [5, 10], outside: [5, 9] } }, // 2F 廁所，門在上方中間
];
const inRoom = (room, floor, x, y) => floor === room.floor && room.tiles.includes(tileAt(floor, x, y));
const same = (a, b) => a[0] === b[0] && a[1] === b[1];

export function isRoomDoor(floor, x1, y1, x2, y2) {
  return WALLED_ROOMS.some(r => r.floor === floor && (
    (same(r.door.inside, [x1, y1]) && same(r.door.outside, [x2, y2])) ||
    (same(r.door.inside, [x2, y2]) && same(r.door.outside, [x1, y1]))));
}

// 從 (x1,y1) 走到相鄰的 (x2,y2) 會不會撞到房間的牆
export function edgeBlocked(floor, x1, y1, x2, y2) {
  for (const r of WALLED_ROOMS) {
    if (inRoom(r, floor, x1, y1) !== inRoom(r, floor, x2, y2) && !isRoomDoor(floor, x1, y1, x2, y2)) return true;
  }
  return false;
}
