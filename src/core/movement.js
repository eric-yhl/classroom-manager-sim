import { tileAt, tileInfo, ARRIVAL, seatAt, isDecorBlocked, edgeBlocked } from '../data/maps.js';

export const DIRS = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

// backdoor：NPC 老師可以穿過暗門 X
export function isWalkable(floor, x, y, { backdoor = false } = {}) {
  if (isDecorBlocked(floor, x, y)) return false;
  const ch = tileAt(floor, x, y);
  if (backdoor && ch === 'X') return true;
  return tileInfo(ch).walk;
}

// player = { floor, x, y, facing }；回傳新的 player 物件（不修改原本的）
export function tryMove(player, dir) {
  const d = DIRS[dir];
  if (!d) return player;
  const nx = player.x + d.dx;
  const ny = player.y + d.dy;
  if (!isWalkable(player.floor, nx, ny) || edgeBlocked(player.floor, player.x, player.y, nx, ny)) return { ...player, facing: dir };
  if (tileAt(player.floor, nx, ny) === 'U') {
    const other = player.floor === 1 ? 2 : 1;
    return { floor: other, x: ARRIVAL[other].x, y: ARRIVAL[other].y, facing: dir };
  }
  return { ...player, x: nx, y: ny, facing: dir };
}

export function facingTile(player) {
  const d = DIRS[player.facing];
  return { x: player.x + d.dx, y: player.y + d.dy };
}

export function interactTarget(player) {
  const { x, y } = facingTile(player);
  const info = tileInfo(tileAt(player.floor, x, y));
  if (!info.id) return null;
  const target = { id: info.id, name: info.name, floor: player.floor, x, y };
  if (info.id === 'seat') {
    const s = seatAt(x, y);
    target.seat = s.num;
    target.name = `座位 ${s.num}`;
  }
  return target;
}

// 決定這一格要往哪走。held：目前按住的方向；pressed：上次輪詢後按過的方向；
// stairLock：剛換樓層時的方向，放開前不再往那個方向走（避免在樓梯上來回彈跳）
export function pickMoveDir({ held, pressed, stairLock }) {
  if (stairLock && held === stairLock) return { dir: null, stairLock };
  return { dir: held ?? pressed ?? null, stairLock: null };
}
