// 臨時 NPC（家長、路人、應徵者、訪查員）：從店門口外走進來，站在指定地點，之後走出去消失。
// 老師請假回家（T1）也用同一套「走出店門」。
import { createNpc, setPath, atTarget } from './npc.js';
import { ENTRY_ROWS } from './students.js';
import { TEACHER_PATH } from './teachers.js';
import { rand } from './rng.js';
import { CONFIG } from '../data/config.js';

// 每種 NPC 的走路速度（格／遊戲分鐘）
export function npcSpeed(npc) {
  if (npc.kind === 'teacher') return CONFIG.teachers.tilesPerGameMinute;
  if (npc.kind === 'visitor') return CONFIG.visitors.tilesPerGameMinute;
  return CONFIG.students.tilesPerGameMinute;
}

// 走完目前路徑的時間（遊戲分鐘）。用來算「邏輯上」什麼時候到，不看畫面上的位置（決定性）。
export function travelMinutes(npc) {
  return Math.max(0, npc.path.length - npc.progress) / npcSpeed(npc);
}

// 事件用的具名地點
export const SPOTS = {
  door: { floor: 1, x: 3, y: 6 }, // 一進門
  meetingSeat: { floor: 1, x: 11, y: 2 }, // 面談桌左邊（家長、應徵者坐這裡）
  poster: { floor: 1, x: 3, y: 11 }, // 海報區前面
  inspector: { floor: 1, x: 5, y: 6 },
  floor2Front: { floor: 2, x: 9, y: 3 }, // 2F 座位區前面（試教）
  toilet: { floor: 2, x: 4, y: 11 }, // 2F 廁所裡（S5）
  hideout: { floor: 2, x: 1, y: 10 }, // 2F 書櫃後面（廁所壞了的時候，S5／P8 躲這裡）
  backdoor: { floor: 1, x: 17, y: 4 }, // 暗門 X（只有老師能走）
  stairs: { floor: 1, x: 5, y: 10 }, // 1F 樓梯口（S6 跌倒）
  pickup: { floor: 1, x: 4, y: 5 }, // 門口內側（P4 等家長、S7 等接）
  street: { floor: 1, x: 0, y: 4 }, // 店門外的人行道（T2 老師還在路上，畫面上不顯示）
};

// 新的臨時 NPC：look 是外型鍵（parent / passerby / applicant / inspector），rng 決定從哪一列進門
export function spawnVisitor(state, { id, look, spot, rng, variant = 0 }) {
  const now = state.clock.minute;
  const entryY = ENTRY_ROWS[Math.floor((rng ? rand(rng) : 0) * ENTRY_ROWS.length)];
  const npc = createNpc({ id, kind: 'visitor', ref: look, floor: 1, x: 0, y: entryY, facing: 'right' });
  npc.variant = variant;
  npc.entryY = entryY;
  npc.mode = 'walk';
  if (spot) setPath(npc, SPOTS[spot]);
  npc.arriveAt = now + travelMinutes(npc);
  state.npcs.push(npc);
  return npc;
}

export function npcById(state, id) {
  return state.npcs.find(n => n.id === id) ?? null;
}

// 走到具名地點（老師可以走暗門）
// now：現在的遊戲分鐘，記下邏輯上的抵達時間 npc.arriveAt
export function sendTo(npc, spot, now = null) {
  setPath(npc, SPOTS[spot] ?? spot, npc.kind === 'teacher' ? TEACHER_PATH : {});
  if (now != null) npc.arriveAt = now + travelMinutes(npc);
}

// 邏輯上已經走到目的地了嗎
export function hasArrived(npc, now) {
  return npc.arriveAt != null && now >= npc.arriveAt - 1e-9;
}

// 走出店門：先到門口 E 的左欄，再走到人行道（地圖外）後消失
export function sendOut(npc) {
  const y = npc.entryY ?? ENTRY_ROWS[0];
  npc.entryY = y;
  npc.hold = true;
  npc.leaving = 'door';
  npc.mode = 'walk';
  setPath(npc, { floor: 1, x: 1, y }, npc.kind === 'teacher' ? TEACHER_PATH : {});
}

// 每個小步：正在離開的 NPC 往外走，走出去就移除
export function updateVisitors(state) {
  for (const npc of [...state.npcs]) {
    if (npc.seatOnArrive && atTarget(npc)) {
      // 走回座位（S5）：坐下
      const sp = npc.seatOnArrive;
      Object.assign(npc, { mode: 'seated', floor: sp.floor, x: sp.x, y: sp.y, facing: sp.facing, seatOnArrive: null, hold: false });
      continue;
    }
    if (!npc.leaving || !atTarget(npc)) continue;
    if (npc.leaving === 'door') {
      npc.path = [{ floor: 1, x: 0, y: npc.entryY }];
      npc.target = { floor: 1, x: 0, y: npc.entryY };
      npc.leaving = 'out';
    } else if (npc.leaving === 'out') {
      state.npcs.splice(state.npcs.indexOf(npc), 1);
    }
  }
}
