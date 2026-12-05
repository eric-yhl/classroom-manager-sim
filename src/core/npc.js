// NPC（學生、老師）的位置與移動。純資料，用「遊戲分鐘」推進，所以加速、暫停都跟著時鐘。
// NPC 不會擋住別人，也不會被擋住，但路徑只走可行走的格子（不穿牆、不穿家具）。
import { findPath } from './pathfind.js';

export function createNpc({ id, kind, ref, floor, x, y, facing = 'down' }) {
  return { id, kind, ref, floor, x, y, facing, path: [], progress: 0, mode: 'stand', goal: null, wait: 0 };
}

export function isMoving(npc) {
  return npc.path.length > 0;
}

// opts 傳給 findPath（例如老師可以走暗門：{ backdoor: true }）
export function setPath(npc, target, opts = {}) {
  const path = findPath({ floor: npc.floor, x: npc.x, y: npc.y }, target, opts);
  if (!path) return false;
  npc.path = path;
  npc.progress = 0;
  return true;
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
