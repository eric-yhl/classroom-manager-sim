// NPC（學生、老師）的位置與移動。純資料，用「遊戲分鐘」推進，所以加速、暫停都跟著時鐘。
// NPC 不會擋住別人，也不會被擋住，但路徑只走可行走的格子（不穿牆、不穿家具）。
import { findPath } from './pathfind.js';

export function createNpc({ id, kind, ref, floor, x, y, facing = 'down' }) {
  return {
    id, kind, ref, floor, x, y, facing,
    path: [], progress: 0, mode: 'stand', goal: null, wait: 0,
    target: null, pathOpts: null, stuck: false, stuckReported: false,
  };
}

export function isMoving(npc) {
  return npc.path.length > 0;
}

// 已經站在目標上（沒有目標時也算到了）
export function atTarget(npc) {
  const t = npc.target;
  return !npc.path.length && (!t || (t.floor === npc.floor && t.x === npc.x && t.y === npc.y));
}

function plan(npc) {
  const t = npc.target;
  const opts = npc.pathOpts ?? {};
  // 正在兩格之間：保留這一步的進度，從下一格開始找路，畫面不會跳回去
  if (npc.path.length && npc.progress > 0) {
    const next = npc.path[0];
    const rest = findPath(next, t, opts);
    if (!rest) return false;
    npc.path = [next, ...rest];
    return true;
  }
  const path = findPath({ floor: npc.floor, x: npc.x, y: npc.y }, t, opts);
  if (!path) return false;
  npc.path = path;
  npc.progress = 0;
  return true;
}

// 設定目的地並找路。找不到路時留在原地（不瞬間移動），記住目的地，之後用 retryPath 再試。
// opts 傳給 findPath（例如老師可以走暗門：{ backdoor: true }）
export function setPath(npc, target, opts = {}) {
  npc.target = { floor: target.floor, x: target.x, y: target.y };
  npc.pathOpts = opts && Object.keys(opts).length ? { ...opts } : null;
  const midStep = npc.path.length && npc.progress > 0;
  const ok = plan(npc);
  if (!ok) {
    // 走不到：走完正在走的這一步就停下來（不會瞬間移動）
    npc.path = midStep ? [npc.path[0]] : [];
    if (!midStep) npc.progress = 0;
  }
  npc.stuck = !ok;
  if (ok) npc.stuckReported = false;
  return ok;
}

// 之前找不到路的 NPC 再試一次
export function retryPath(npc) {
  if (!npc.stuck || !npc.target) return false;
  const ok = plan(npc);
  npc.stuck = !ok;
  if (ok) npc.stuckReported = false;
  return ok;
}

function faceToward(npc, next) {
  if (next.floor !== npc.floor) return;
  const dx = next.x - npc.x;
  const dy = next.y - npc.y;
  if (dx > 0) npc.facing = 'right';
  else if (dx < 0) npc.facing = 'left';
  else if (dy > 0) npc.facing = 'down';
  else if (dy < 0) npc.facing = 'up';
}

// 走 minutes 遊戲分鐘；回傳這次是否剛好走到終點
export function stepNpc(npc, minutes, tilesPerMinute) {
  if (!npc.path.length) return false;
  npc.progress += minutes * tilesPerMinute;
  while (npc.progress >= 1 && npc.path.length) {
    const next = npc.path.shift();
    faceToward(npc, next);
    npc.floor = next.floor;
    npc.x = next.x;
    npc.y = next.y;
    npc.progress -= 1;
  }
  if (!npc.path.length) {
    npc.progress = 0;
    return true;
  }
  faceToward(npc, npc.path[0]);
  return false;
}

// 畫面上的位置（格，可以是小數）。換樓層的那一步不做補間：先停在樓梯上，再出現在另一層。
export function npcDrawPos(npc) {
  const next = npc.path[0];
  if (!next || next.floor !== npc.floor) return { floor: npc.floor, x: npc.x, y: npc.y };
  const k = npc.progress;
  return { floor: npc.floor, x: npc.x + (next.x - npc.x) * k, y: npc.y + (next.y - npc.y) * k };
}
