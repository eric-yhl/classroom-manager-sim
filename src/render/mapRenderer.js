import { MAP_W, MAP_H, tileAt, isRoomDoor } from '../data/maps.js';
import { tileLayers, tallObjects, decorPieces, isRoomWall } from '../core/tileLayout.js';
import { spriteCanvas, makeCanvas } from './spriteCache.js';

export const TILE_PX = 16;

const floorCache = new Map();
const propCache = new Map();

// 牆塊、房間（廁所、休息區）外緣畫一條線，讓區域形狀清楚
const EDGES = [
  { wall: true, color: '#3a281f', sides: ['left', 'right', 'top'] },
  { match: ch => ch === 'T' || ch === 'g', other: ch => ch === 'T' || ch === 'g', color: '#3a281f', thick: 3, door: true, sides: ['left', 'right', 'top', 'bottom'] },
  { match: ch => ch === 'R' || ch === 'X', other: ch => ch === 'R' || ch === 'X', color: '#86a86c', sides: ['left', 'right', 'top', 'bottom'] },
];
const SIDE = {
  left: { dx: -1, dy: 0, rect: [0, 0, 1, TILE_PX] },
  right: { dx: 1, dy: 0, rect: [TILE_PX - 1, 0, 1, TILE_PX] },
  top: { dx: 0, dy: -1, rect: [0, 0, TILE_PX, 1] },
  bottom: { dx: 0, dy: 1, rect: [0, TILE_PX - 1, TILE_PX, 1] },
};

function drawEdges(ctx, floor, x, y) {
  const ch = tileAt(floor, x, y);
  for (const e of EDGES) {
    if (e.wall ? !(ch === '#' && isRoomWall(floor, x, y)) : !e.match(ch)) continue;
    ctx.fillStyle = e.color;
    for (const s of e.sides) {
      const d = SIDE[s];
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (e.wall ? isRoomWall(floor, nx, ny) : e.other(tileAt(floor, nx, ny))) continue;
      let [rx, ry, rw, rh] = d.rect;
      if (e.thick) { // 房間的牆：畫粗一點，門的地方畫門框
        const t = e.thick;
        if (s === 'left') rw = t; else if (s === 'right') { rx = TILE_PX - t; rw = t; } else if (s === 'top') rh = t; else { ry = TILE_PX - t; rh = t; }
        if (e.door && floor === 2 && isRoomDoor(floor, x, y, nx, ny)) {
          ctx.fillStyle = '#b07a4a';
          if (rw > rh) { ctx.fillRect(x * TILE_PX, y * TILE_PX + ry, 2, rh); ctx.fillRect(x * TILE_PX + TILE_PX - 2, y * TILE_PX + ry, 2, rh); }
          else { ctx.fillRect(x * TILE_PX + rx, y * TILE_PX, rw, 2); ctx.fillRect(x * TILE_PX + rx, y * TILE_PX + TILE_PX - 2, rw, 2); }
          ctx.fillStyle = e.color;
          continue;
        }
      }
      ctx.fillRect(x * TILE_PX + rx, y * TILE_PX + ry, rw, rh);
    }
  }
}

// 每層的靜態地圖只畫一次
export function floorCanvas(floor) {
  if (floorCache.has(floor)) return floorCache.get(floor);
  const c = makeCanvas(MAP_W * TILE_PX, MAP_H * TILE_PX);
  const ctx = c.getContext('2d');
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      for (const name of tileLayers(floor, x, y)) ctx.drawImage(spriteCanvas(name), x * TILE_PX, y * TILE_PX);
      drawEdges(ctx, floor, x, y);
    }
  }
  // 高物件底下的地板陰影
  ctx.fillStyle = 'rgba(74,52,40,0.25)';
  for (const o of tallObjects(floor)) {
    ctx.fillRect(o.x * TILE_PX + 2, o.baseY * TILE_PX - 2, o.w * TILE_PX - 4, 2);
  }
  for (const d of decorPieces(floor)) ctx.drawImage(spriteCanvas(d.sprite), d.x * TILE_PX, d.y * TILE_PX);
  floorCache.set(floor, c);
  return c;
}

export function drawFloor(ctx, floor) {
  ctx.drawImage(floorCanvas(floor), 0, 0);
}

// 往上突出的物件：每個預先畫成一張圖，當成實體參與 y 排序
export function floorProps(floor) {
  if (propCache.has(floor)) return propCache.get(floor);
  const props = tallObjects(floor).map(o => {
    const c = makeCanvas(o.w * TILE_PX, o.h * TILE_PX);
    const ctx = c.getContext('2d');
    for (let r = 0; r < o.h; r++) {
      for (let col = 0; col < o.w; col++) {
        ctx.drawImage(spriteCanvas(`${o.art}.${r}.${col}`), col * TILE_PX, r * TILE_PX);
      }
    }
    const px = o.x * TILE_PX;
    const py = o.y * TILE_PX;
    return { kind: 'prop', art: o.art, y: o.baseY * TILE_PX, z: 0, draw: g => g.drawImage(c, px, py) };
  });
  propCache.set(floor, props);
  return props;
}
