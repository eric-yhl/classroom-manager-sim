// 純函式：格子上的最短路徑（BFS），可以跨樓梯。
// 節點 { floor, x, y }。踩上樓梯格 U 之後，下一步一定是另一層的抵達格（跟玩家一樣）。
import { tileAt, ARRIVAL, MAP_W, MAP_H, edgeBlocked } from '../data/maps.js';
import { isWalkable } from './movement.js';

const STEPS = [[0, -1], [1, 0], [0, 1], [-1, 0]];
const key = n => `${n.floor}:${n.x},${n.y}`;

export function neighbors(n, opts = {}) {
  if (tileAt(n.floor, n.x, n.y) === 'U') {
    const other = n.floor === 1 ? 2 : 1;
    return [{ floor: other, x: ARRIVAL[other].x, y: ARRIVAL[other].y }];
  }
  const out = [];
  for (const [dx, dy] of STEPS) {
    const x = n.x + dx;
    const y = n.y + dy;
    if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
    if (isWalkable(n.floor, x, y, opts) && !edgeBlocked(n.floor, n.x, n.y, x, y)) out.push({ floor: n.floor, x, y });
  }
  return out;
}

// 從 start 能走到的所有格子（key 的集合）
export function reachable(start, opts = {}) {
  const seen = new Set([key(start)]);
  const queue = [start];
  for (let i = 0; i < queue.length; i++) {
    for (const m of neighbors(queue[i], opts)) {
      const k = key(m);
      if (seen.has(k)) continue;
      seen.add(k);
      queue.push(m);
    }
  }
  return seen;
}

// 回傳從 from（不含）到 to（含）的每一步；走不到回傳 null。起點本身可以是不可走的格子（例如店外）。
export function findPath(from, to, opts = {}) {
  const goal = key(to);
  if (key(from) === goal) return [];
  const prev = new Map([[key(from), null]]);
  const queue = [from];
  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    for (const m of neighbors(cur, opts)) {
      const k = key(m);
      if (prev.has(k)) continue;
      prev.set(k, cur);
      if (k === goal) {
        const path = [m];
        let p = cur;
        while (prev.get(key(p)) !== null) {
          path.push(p);
          p = prev.get(key(p));
        }
        return path.reverse();
      }
      queue.push(m);
    }
  }
  return null;
}
