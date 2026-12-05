// 純函式：決定地圖每一格要疊哪些 sprite，以及哪些物件比一格高（要參與 y 排序）。
import { FLOORS, MAP_W, MAP_H, tileAt } from '../data/maps.js';
import { ART, BLOCKS, CHAR_ART, DECOR, SPRITES } from '../data/tileArt.js';

const cache = new Map();

function analyse(floor) {
  if (cache.has(floor)) return cache.get(floor);
  const rows = FLOORS[floor];
  const grid = Array.from({ length: MAP_H }, () => Array(MAP_W).fill(null));
  const list = [];
  if (rows) {
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        if (grid[y][x]) continue;
        const ch = rows[y][x];
        const comp = { ch, cells: [] };
        const stack = [[x, y]];
        grid[y][x] = comp;
        while (stack.length) {
          const [cx, cy] = stack.pop();
          comp.cells.push({ x: cx, y: cy });
          for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const nx = cx + dx;
            const ny = cy + dy;
            if (nx < 0 || ny < 0 || nx >= MAP_W || ny >= MAP_H) continue;
            if (grid[ny][nx] || rows[ny][nx] !== ch) continue;
            grid[ny][nx] = comp;
            stack.push([nx, ny]);
          }
        }
        const xs = comp.cells.map(c => c.x);
        const ys = comp.cells.map(c => c.y);
        comp.x0 = Math.min(...xs);
        comp.y0 = Math.min(...ys);
        comp.w = Math.max(...xs) - comp.x0 + 1;
        comp.h = Math.max(...ys) - comp.y0 + 1;
        list.push(comp);
      }
    }
  }
  const out = { grid, list };
  cache.set(floor, out);
  return out;
}

// 同一個字元、上下左右相連的格子＝一個區塊
export function components(floor) {
  return analyse(floor).list;
}

export function componentAt(floor, x, y) {
  if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) return null;
  return analyse(floor).grid[y]?.[x] ?? null;
}

// 2F 座位上下的 '#' 是自習座位的隔板，不是房間的牆
export function isCarrel(floor, x, y) {
  return tileAt(floor, x, y) === '#' && (tileAt(floor, x, y + 1) === 'S' || tileAt(floor, x, y - 1) === 'S');
}

// 房間的牆（含門），畫牆頂／牆面和外框線時用
export function isRoomWall(floor, x, y) {
  const ch = tileAt(floor, x, y);
  return (ch === '#' || ch === 'D') && !isCarrel(floor, x, y);
}

function stairsSprite(floor, x, y) {
  const c = componentAt(floor, x, y);
  const t = c.w > 1 ? (x - c.x0) / (c.w - 1) : 0;
  // 越高的踏板越亮：1F 往右上樓，2F 往右下樓
  const shade = floor === 1 ? 5 - Math.round(t * 4) : 1 + Math.round(t * 4);
  const top = tileAt(floor, x, y - 1) !== 'U' ? 'T' : '';
  const bottom = tileAt(floor, x, y + 1) !== 'U' ? 'B' : '';
  return `stairs${shade}${top}${bottom}`;
}

// 這一格在預先繪製的地圖上要依序畫哪些 sprite
export function tileLayers(floor, x, y) {
  const ch = tileAt(floor, x, y);
  const art = CHAR_ART[ch] ?? CHAR_ART[' '];
  switch (art.kind) {
    case 'wall':
      if (tileAt(floor, x, y + 1) === 'S') return ['floor', 'carrelHutch'];
      if (tileAt(floor, x, y - 1) === 'S') return ['floor', 'carrelPanel'];
      return [isRoomWall(floor, x, y + 1) ? 'wallTop' : 'wallFace'];
    case 'stairs':
      return [stairsSprite(floor, x, y)];
    case 'seat':
      return ['floor', tileAt(floor, x, y - 1) === '#' ? 'seatUp' : 'seatDown'];
    case 'block': {
      const b = BLOCKS[ch];
      if (b.pad) return ['floor'];
      const c = componentAt(floor, x, y);
      return ['floor', `${b.art}.${y - c.y0}.${x - c.x0}`];
    }
    default:
      return [...art.sprites];
  }
}

// 比一格高的物件（往上突出），要和人物一起依底部 y 排序。單位都是格。
export function tallObjects(floor) {
  return components(floor)
    .filter(c => BLOCKS[c.ch]?.pad)
    .map(c => {
      const b = BLOCKS[c.ch];
      return { art: b.art, x: c.x0, y: c.y0 - b.pad, w: c.w, h: c.h + b.pad, baseY: c.y0 + c.h };
    });
}

// 裝飾展開成單格的 sprite
export function decorPieces(floor) {
  const out = [];
  for (const d of DECOR[floor] ?? []) {
    if (SPRITES[d.art]) {
      out.push({ x: d.x, y: d.y, sprite: d.art });
      continue;
    }
    const size = ART[d.art];
    for (let r = 0; r < size.h; r++) {
      for (let c = 0; c < size.w; c++) out.push({ x: d.x + c, y: d.y + r, sprite: `${d.art}.${r}.${c}` });
    }
  }
  return out;
}
