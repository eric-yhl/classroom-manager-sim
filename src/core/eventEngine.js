// 事件引擎（設計文件 §7）：觸發、倒數、地點、選項、擲骰、效果、多步驟、系統任務、特殊處理函式。
// 純邏輯，不碰 DOM。事件內容全部來自 data/events.js 與 data/tasks.js；這裡只有具名的條件、效果與 special。
//
// 決定性：stepGame 的小步不會跨過「每 5 遊戲分鐘」的檢查點，tickEvents 只在檢查點上執行。
// 觸發用的亂數是 createRng(deriveSeed(seed, 'ev', 天, 分鐘))，只看（種子, 天, 檢查點），
// 跟畫面更新頻率、玩家之前選了什麼都無關。玩家選項的擲骰用 state.rng.plan。
import { CONFIG } from '../data/config.js';
import { EVENTS } from '../data/events.js';
import { TASKS } from '../data/tasks.js';
import { MISSIONS } from '../data/missions.js';
import { MANAGERS } from '../data/characters.js';
import { APPLICANT_NAMES } from '../data/names.js';
import { VISITOR_NAMES } from '../data/npcArt.js';
import { FLOORS, MAP_W, MAP_H, TILES, ARRIVAL, seats } from '../data/maps.js';
import { createRng, deriveSeed, rand, chance, pick, shuffle } from './rng.js';
import { facingTile } from './movement.js';
import { npcDrawPos } from './npc.js';
import { weekdayIndexOf, weekOf, isLastDay, formatTime, slotAt, nextDayWord } from './clock.js';
import {
  studentById, activeSession, addSatisfaction, enrollStudent, canEnroll, addWeeklySession, canAddSession,
  withdraw, rescheduleOverflow, todayLoad, seatSpot, npcId as studentNpcId, inClass, projectedSatisfaction,
  leaveEarly as endSessionEarly, holdForPickup, releasePickup,
} from './students.js';
import { teacherById, presentTeachers, removeFromStaff, slotCapacity, wantsUpstairs } from './teachers.js';
import { spawnVisitor, sendTo, sendOut, npcById, SPOTS, hasArrived, travelMinutes } from './visitors.js';
import { isTrashDay, trashRecord, setTrashStatus, TOTAL_WEEKS } from './goals.js';
import { completeMissionByInst, cancelImpossibleMissions } from './missions.js';
import { missionById } from '../data/missions.js';
import { postponeForClosure, resolveInspectionClash } from './managerVisit.js'; // 循環 import：只在執行時呼叫
import { tally } from './tally.js';
import { mentorTip } from './mentor.js';
import {
  modeOf, eventTimeout, competitorActive, addStrike, wordOfMouth, scheduleFollowUp, dueFollowUps, adjustTalkScore, withdrawStudent,
} from './challenge.js';

const E = CONFIG.events;
const M = CONFIG.meetings;
const T = CONFIG.time;
const DAY = 1440;

// ───────── 定義 ─────────

// 單步驟事件正規化成 steps: [{ id: 'main', ... }]
function normalize(def, kind) {
  const steps = def.steps ?? [{ id: 'main', location: def.location, text: def.text, choices: def.choices, waitFor: def.waitFor }];
  return { ...def, kind, steps };
}
export const DEFS = new Map([
  ...EVENTS.map(d => [d.id, normalize(d, 'event')]),
  ...TASKS.map(d => [d.id, normalize(d, 'task')]),
  // 加分任務（§9.1）有動作的那幾個：期限由 core/missions.js 決定（建立時傳 deadlineAbs）
  ...MISSIONS.filter(m => m.instance).map(m => [m.id, normalize({
    id: m.id, category: 'mission', timeoutMinutes: 0, tags: [], ...m.instance,
  }, 'mission')]),
]);
export const defOf = inst => DEFS.get(inst.defId);
export const stepOf = inst => defOf(inst).steps.find(s => s.id === inst.step);

export const absMinute = (day, minute) => (day - 1) * DAY + minute;
export const nowAbs = state => absMinute(state.clock.day, state.clock.minute);
const ceilTo = (v, k) => Math.ceil(v / k - 1e-9) * k;

export function createEventState() {
  return { seq: 0, active: [], history: [], dayCounts: {}, gameCounts: {}, lastSpawnAbs: -1e9 };
}

// ───────── 地點 ─────────

// tile 地點：物件 id（TILES 的 id）→ 所有格子；另外有自訂的格子（馬桶）
const TILE_TARGETS = (() => {
  const out = {};
  for (const floor of [1, 2]) {
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const id = TILES[FLOORS[floor][y][x]]?.id;
        if (id) (out[id] ??= []).push({ floor, x, y });
      }
    }
  }
  out.toilet = [{ floor: 2, x: 4, y: 12 }];
  // 1F 店門口 E（倒垃圾：站在門口或面對門口都可以）；講師休息區（R 與門 D，P9 送點心：走進去或面對門都可以）
  out.entrance = [];
  out.restArea = [];
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const ch = FLOORS[1][y][x];
      if (ch === 'E') out.entrance.push({ floor: 1, x, y });
      if (ch === 'R' || ch === 'D') out.restArea.push({ floor: 1, x, y });
    }
  }
  return out;
})();
// target 可以是陣列（例如倒垃圾的兩個垃圾桶）
export const tileTargets = id => (Array.isArray(id) ? id.flatMap(x => TILE_TARGETS[x] ?? []) : TILE_TARGETS[id] ?? []);

// 多個目標、已經處理過的跳過（inst.flags[目標] = true）
function pendingTargets(inst, loc) {
  const list = Array.isArray(loc.target) ? loc.target : [loc.target];
  return loc.skipFlagged ? list.filter(t => !inst.flags[t]) : list;
}

const LOCATION_NAMES = {
  phone: '電話', copier: '影印機', poster: '海報區', bookshelf: '書櫃', meetingTable: '面談桌', backdoor: '暗門',
  trash1F: '垃圾桶', trashWC: '廁所垃圾桶', storage: '倉庫', counter: '櫃台', toilet: '廁所', seat: '座位',
  entrance: '門口', restArea: '講師休息區',
};

// 目前步驟的地點，解析成實際位置：{ kind, floor, tiles?, npc?, x, y }
export function stepLocation(state, inst) {
  const loc = stepOf(inst).location ?? { kind: 'global' };
  const b = inst.bind;
  switch (loc.kind) {
    case 'seat': {
      if (loc.pick) { // M1：任何一位符合條件、正在上課的學生座位
        const tiles = pickSeats(state, inst).map(s => seatSpot(s.seat).seat);
        if (!tiles.length) return { kind: 'seat', floor: null, tiles: [] };
        return { kind: 'seat', floor: 2, x: tiles[0].x, y: tiles[0].y, tiles };
      }
      const sp = seatSpot(b.seat);
      return { kind: 'seat', floor: 2, x: sp.seat.x, y: sp.seat.y, tiles: [sp.seat] };
    }
    case 'tile': {
      const targets = pendingTargets(inst, loc);
      const tiles = tileTargets(targets);
      if (!tiles.length) return { kind: 'tile', floor: null, tiles: [], target: loc.target };
      // 目標分在兩層樓：標記畫在教室長這一層（這層有的話），不然畫在第一個
      const p = state.player;
      const floor = tiles.some(t => t.floor === p?.floor) ? p.floor : tiles[0].floor;
      const here = tiles.filter(t => t.floor === floor);
      const x0 = Math.min(...here.map(t => t.x));
      const x1 = Math.max(...here.map(t => t.x));
      const y0 = Math.min(...here.map(t => t.y));
      return { kind: 'tile', floor, x: (x0 + x1) / 2, y: y0, tiles, target: loc.target };
    }
    case 'npc': {
      const npc = npcById(state, b.npcId);
      if (!npc) return { kind: 'npc', floor: null };
      const p = npcDrawPos(npc);
      return { kind: 'npc', floor: npc.floor, x: p.x, y: p.y, npc };
    }
    case 'floor':
      return { kind: 'floor', floor: loc.target, x: ARRIVAL[loc.target].x, y: ARRIVAL[loc.target].y };
    default:
      return { kind: 'global', floor: null };
  }
}

export function locationLabel(state, inst) {
  const loc = stepOf(inst).location ?? { kind: 'global' };
  if (loc.kind === 'seat') return loc.pick ? `2F 滿意度 ≥${CONFIG.missions.happyAt}% 的學生` : `2F 座位${inst.bind.seat}`;
  if (loc.kind === 'tile') {
    return pendingTargets(inst, loc).map(t => `${tileTargets(t)[0].floor}F ${LOCATION_NAMES[t] ?? t}`).join('／') || '—';
  }
  if (loc.kind === 'npc') {
    const npc = npcById(state, inst.bind.npcId);
    return npc ? `${npc.floor}F ${nameOfNpc(state, npc)}` : '—';
  }
  if (loc.kind === 'floor') return `${loc.target}F`;
  return '全館';
}

function nameOfNpc(state, npc) {
  if (npc.kind === 'student') return studentById(state, npc.ref)?.name ?? '學生';
  if (npc.kind === 'teacher') return `${teacherById(state, npc.ref)?.name ?? ''}老師`;
  return VISITOR_NAMES[npc.ref] ?? '訪客';
}

// 玩家現在能不能處理這個實例（面對地點／站在那層／全館）
// 這一步要等綁定的訪客（家長、應徵者）走到定點才能處理
// 有 waitMinutes 的步驟（G2 試聽）：進到這一步之後要等一段時間才能處理
export function waitingForVisitor(state, inst) {
  const step = stepOf(inst);
  if (step.waitMinutes) return nowAbs(state) < (inst.flags.readyAt ?? 0) - 1e-9;
  if (step.waitFor !== 'visitor') return false;
  const npc = npcById(state, inst.bind.npcId);
  return !!npc && !hasArrived(npc, state.clock.minute);
}

// 等待中的提示文字（畫面用）
export function waitingText(state, inst) {
  const step = stepOf(inst);
  if (step.waitMinutes) {
    const left = Math.max(1, Math.ceil((inst.flags.readyAt ?? 0) - nowAbs(state)));
    return `${fmt(state, inst, step.waitText ?? '還要等一下')}（約 ${left} 分）`;
  }
  return '對方還在走過來，等一下……';
}

export function playerMatches(state, inst, player, { includeWaiting = false } = {}) {
  if (!includeWaiting && waitingForVisitor(state, inst)) return false;
  const loc = stepLocation(state, inst);
  if (loc.kind === 'global') return true;
  if (loc.kind === 'floor') return player.floor === loc.floor;
  if (loc.floor !== player.floor) return false;
  const f = facingTile(player);
  if (loc.kind === 'npc') {
    const n = loc.npc;
    return (n.x === f.x && n.y === f.y) || (n.x === player.x && n.y === player.y);
  }
  // 面對目標；可以走上去的目標（門口）站在上面也算
  return loc.tiles.some(t => t.floor === player.floor && ((t.x === f.x && t.y === f.y) || (t.x === player.x && t.y === player.y)));
}

// 玩家按互動鍵時要打開哪一個：面前的（座位、物件、人物）優先，其次整層、全館；同類依期限先後
// m2：玩家自己開的（ephemeral）不算
export function eventsAt(state, player, opts = {}) {
  const list = state.events.active.filter(i => !i.ephemeral).sort((a, b) => a.deadlineAbs - b.deadlineAbs);
  const rank = inst => ({ seat: 0, tile: 0, npc: 0, floor: 1, global: 2 })[stepLocation(state, inst).kind];
  const hits = list.filter(i => playerMatches(state, i, player, opts));
  return hits.sort((a, b) => rank(a) - rank(b));
}

export function eventAt(state, player) {
  const list = [...state.events.active].filter(i => !i.ephemeral).sort((a, b) => a.deadlineAbs - b.deadlineAbs);
  const rank = inst => ({ seat: 0, tile: 0, npc: 0, floor: 1, global: 2 })[stepLocation(state, inst).kind];
  const hits = list.filter(i => playerMatches(state, i, player));
  hits.sort((a, b) => rank(a) - rank(b));
  return hits[0] ?? null;
}

// 按互動鍵要做什麼：面前的事件 > 面前「對方還在走過來」的事件（只顯示提示）> 整層 > 全館。
// 全館事件（A5）不會搶走面前的事（例如走到面談桌前等家長時按 E）。
export function interactionAt(state, player) {
  const rank = inst => ({ seat: 0, tile: 0, npc: 0, floor: 1, global: 2 })[stepLocation(state, inst).kind];
  const hits = eventsAt(state, player);
  if (hits.length && rank(hits[0]) === 0) return { type: 'event', inst: hits[0] };
  const waiting = eventsAt(state, player, { includeWaiting: true }).filter(i => rank(i) === 0 && waitingForVisitor(state, i));
  if (waiting.length) return { type: 'waiting', inst: waiting[0] };
  if (hits.length) return { type: 'event', inst: hits[0] };
  return null;
}

export const remainingMinutes = (state, inst) => Math.max(0, inst.deadlineAbs - nowAbs(state));

// ───────── 文字 ─────────

export function bookTimes(state) {
  const now = state.clock.minute;
  const today = Math.max(M.bookFrom, ceilTo(now + M.bookLeadMinutes, 10));
  return {
    today: today <= M.bookTo ? today : null,
    tomorrow: isLastDay(state.clock) || isClosedDay(state, state.clock.day + 1) ? null : M.tomorrowMinute, // 明天停課就不能約
  };
}

// 颱風停課日（A7）
export const isClosedDay = (state, day) => (state.closedDays ?? []).includes(day);

// 下一個工作天怎麼稱呼：週五的下一天是下週一
export function tomorrowWord(state) {
  return nextDayWord(state.clock.day);
}

export function fmt(state, inst, text) {
  if (!text) return '';
  const b = inst.bind;
  const bt = bookTimes(state);
  return text.replace(/\{(\w+)\}/g, (all, k) => {
    switch (k) {
      case 'student': return studentById(state, b.studentId)?.name ?? '學生';
      case 'other': return studentById(state, b.otherId)?.name ?? '同學';
      case 'nextCallee': return studentById(state, callsLeft(inst)[0])?.name ?? '';
      case 'callsLeft': return String(callsLeft(inst).length);
      case 'calleeList': {
        const names = callsLeft(inst).map(id => studentById(state, id)?.name ?? '');
        return names.length > 6 ? `${names.slice(0, 6).join('、')}…等 ${names.length} 位` : names.join('、') || '沒有了';
      }
      case 'teacher': return teacherById(state, b.teacherId)?.name ?? '老師';
      case 'hide': return b.hide === 'shelf' ? '書櫃後面' : '廁所';
      case 'seat': return String(b.seat ?? '');
      case 'applicant': return inst.flags.applicant ?? '應徵者';
      case 'bookToday': return bt.today ? formatTime(bt.today) : '';
      case 'bookTomorrow': return bt.tomorrow ? formatTime(bt.tomorrow) : '';
      case 'tomorrowWord': return tomorrowWord(state);
      case 'happy': {
        const s = facedPick(state, inst) ?? pickSeats(state, inst)[0];
        return (s && studentById(state, s.studentId)?.name) ?? '學生';
      }
      case 'trashLeft': {
        const left = pendingTargets(inst, { target: ['trashWC', 'trash1F'], skipFlagged: true });
        return left.map(t => `${tileTargets(t)[0].floor}F ${LOCATION_NAMES[t]}`).join('、') || '沒有了';
      }
      case 'apptTime': {
        const a = state.appointments.find(x => x.id === b.apptId);
        return a ? formatTime(a.minute) : '';
      }
      default: return all;
    }
  });
}

export const stepText = (state, inst) => fmt(state, inst, stepOf(inst).text);
export const titleOf = (state, inst) => fmt(state, inst, defOf(inst).title);

// ───────── 條件 ─────────

// 被其他進行中的實例綁定的對象（同一個人不會同時有兩件事）。學生也包括第二位（S3、S8 的 otherId）。
function boundSet(state, key) {
  const keys = key === 'studentId' ? ['studentId', 'otherId'] : [key];
  return new Set(state.events.active.flatMap(i => keys.map(k => i.bind[k])).filter(v => v != null));
}

// A7 颱風停課：還沒通知到的家長（學生 id）
const callsLeft = inst => (inst.bind.callees ?? []).filter(id => !(inst.bind.called ?? []).includes(id));

// 邏輯上坐在座位上的學生（看時間，不看 NPC 在畫面上的位置 → 跟畫面更新頻率無關）
function seatedSessions(state) {
  return (state.today?.sessions ?? []).filter(s => inClass(state, s));
}

// M1：正在上課、滿意度 ≥ 90%、這次任務還沒問過的學生
function pickSeats(state, inst) {
  return seatedSessions(state).filter(s => {
    const st = studentById(state, s.studentId);
    return st && projectedSatisfaction(state, st) >= CONFIG.missions.happyAt && !inst.flags[`asked${s.studentId}`];
  });
}

// 教室長面前那個座位的學生（要在 pickSeats 裡）
function facedPick(state, inst) {
  const p = state.player;
  if (p?.floor !== 2) return null;
  const f = facingTile(p);
  return pickSeats(state, inst).find(s => {
    const t = seatSpot(s.seat).seat;
    return t.x === f.x && t.y === f.y;
  }) ?? null;
}

function teacherNpc(state, id) {
  return state.npcs.find(n => n.kind === 'teacher' && n.ref === id) ?? null;
}

const UPSTAIRS_SETTLE = 15; // 時段開始後幾分鐘，老師一定已經在 2F

// 廁所不能用：A4 馬桶堵住還沒修好，或今天貼了故障
export const toiletUnusable = (state, except = null) => !!state.today?.flags.toiletBroken
  || state.events.active.some(i => i !== except && i.defId === 'A4');

const tableBusy = state => state.events.active.some(i => defOf(i).tags?.includes('table'));

// 觸發條件：回傳 false（不符合）或要合併進 bind 的物件。需要挑人的用 rng。
export const REQUIRES = {
  studentSeated(state, rng) {
    const busy = boundSet(state, 'studentId');
    const c = seatedSessions(state).filter(s => !busy.has(s.studentId));
    if (!c.length) return false;
    const s = pick(rng, c);
    return { studentId: s.studentId, seat: s.seat };
  },
  anyEnrolled(state, rng) {
    const busy = boundSet(state, 'studentId');
    const c = state.students.filter(s => s.status === 'enrolled' && !busy.has(s.id));
    if (!c.length) return false;
    return { studentId: pick(rng, c).id };
  },
  teacherResting(state, rng) {
    const busy = boundSet(state, 'teacherId');
    const c = presentTeachers(state).filter(id => {
      const n = teacherNpc(state, id);
      // 看派班表（這時候不用上樓），不看畫面上的位置
      return n && !busy.has(id) && !n.hold && !wantsUpstairs(state.today.staff, id, state.clock.minute);
    });
    if (!c.length) return false;
    // 選錯人（T3）的老師、T8 多排課的老師比較容易請假
    const weighted = c.flatMap(id => {
      const t = teacherById(state, id);
      return Array(1 + (t.risky ? 2 : 0) + (t.leaveBonus ? 2 : 0)).fill(id);
    });
    const id = pick(rng, weighted);
    return { teacherId: id, npcId: teacherNpc(state, id).id };
  },
  teacherUpstairs(state, rng) {
    const busy = boundSet(state, 'teacherId');
    const c = presentTeachers(state).filter(id => {
      const n = teacherNpc(state, id);
      // 派班表上這堂在 2F，而且時段已經開始一陣子（老師走上去了）
      const slot = slotAt(state.clock.minute);
      return n && !busy.has(id) && !n.hold && slot && state.clock.minute >= slot.start + UPSTAIRS_SETTLE
        && wantsUpstairs(state.today.staff, id, state.clock.minute);
    });
    if (!c.length) return false;
    const id = pick(rng, c);
    return { teacherId: id, npcId: teacherNpc(state, id).id };
  },
  notLastDay: state => !isLastDay(state.clock),
  noInspection: state => !state.inspection,
  canEnroll: state => canEnroll(state),
  canAddSession: (state, rng, bind) => bind.studentId != null && canAddSession(state, bind.studentId),
  tableFree: state => !tableBusy(state),
  canHire: state => state.teachers.length < CONFIG.teachers.maxCount,

  // ── Phase F1 ──
  // 至少有一位學生坐在座位上（不綁定）
  anySeated: state => seatedSessions(state).length > 0,
  // 一個有學生坐著的座位（T9：老師站在那附近）
  seatedSpot(state, rng) {
    const c = seatedSessions(state);
    if (!c.length) return false;
    return { seat: pick(rng, c).seat };
  },
  // 綁定座位旁邊（2 格內）另一位坐著的學生（S3 聊天、S8 搶座位）
  seatedNeighbor(state, rng, bind) {
    if (bind.seat == null) return false;
    const busy = boundSet(state, 'studentId');
    const near = nearSeats(bind.seat, E.nearbyRadius);
    const c = seatedSessions(state).filter(s => near.has(s.seat) && s.studentId !== bind.studentId && !busy.has(s.studentId));
    if (!c.length) return false;
    return { otherId: pick(rng, c).studentId };
  },
  // T2：下一堂要上 2F、現在還在休息區的老師（時段開始前 30 分鐘到該上樓之前）
  teacherDueSoon(state, rng) {
    const m = state.clock.minute;
    const slot = T.slots.find(s => m >= s.start - CONFIG.specials.lateWindow && m < s.start - CONFIG.teachers.goUpBeforeMin);
    if (!slot) return false;
    const busy = boundSet(state, 'teacherId');
    const c = presentTeachers(state).filter(id => {
      const n = teacherNpc(state, id);
      return n && !n.hold && !busy.has(id) && state.today.staff[slot.id]?.includes(id) && !wantsUpstairs(state.today.staff, id, m);
    });
    if (!c.length) return false;
    const id = pick(rng, c);
    return { teacherId: id, npcId: teacherNpc(state, id).id, slot: slot.id };
  },
  // T8：這位老師每時段還是只帶 4 位
  teacherCanExtend: (state, rng, bind) => (teacherById(state, bind.teacherId)?.capacity ?? 99) < CONFIG.specials.extendedCapacity,
  // P4：這個檢查點剛下課、正要離開的學生（早退的不算）
  studentLeaving(state, rng) {
    const busy = boundSet(state, 'studentId');
    const m = state.clock.minute;
    const c = (state.today?.sessions ?? []).filter(s => s.status === 'leaving' && !s.leftEarly && T.slots.find(x => x.id === s.slot).end === m
      && !busy.has(s.studentId) && npcById(state, studentNpcId(s)));
    if (!c.length) return false;
    const s = pick(rng, c);
    return { studentId: s.studentId, npcId: studentNpcId(s) };
  },
  // G3：有滿意度 ≥ 90% 的學生
  happyEnrolled(state, rng) {
    const busy = boundSet(state, 'studentId');
    const c = state.students.filter(s => s.status === 'enrolled' && !busy.has(s.id) && projectedSatisfaction(state, s) >= CONFIG.specials.happyAt);
    if (!c.length) return false;
    return { studentId: pick(rng, c).id };
  },
  // P5：家長說要轉走的，是滿意度偏低的學生
  lowSatEnrolled(state, rng) {
    const busy = boundSet(state, 'studentId');
    const c = state.students.filter(s => s.status === 'enrolled' && !busy.has(s.id) && projectedSatisfaction(state, s) < CONFIG.specials.unhappyBelow);
    if (!c.length) return false;
    return { studentId: pick(rng, c).id };
  },
  copierIdle: state => !state.today.flags.copierDown && !state.events.active.some(i => stepOf(i).location?.target === 'copier'),
  toiletOk: state => !state.today.flags.toiletBroken,
  notClosedTomorrow: state => !isClosedDay(state, state.clock.day + 1),
  noManagerToday: state => !(state.manager && state.manager.day === state.clock.day && ['scheduled', 'visiting'].includes(state.manager.status)),
  rainyDay: state => !!state.today.rainy,
  noNotesYet: state => !state.flags.oldNotes,
  teachersGrumpy: state => !state.today.flags.teachersHappy, // P9 送點心的那天，老師心情好，不會請假、偷溜
  notLastWeek: state => weekOf(state.clock.day) < TOTAL_WEEKS,
  // P6：倒垃圾日 18:30–19:30 不會被家長抓住聊 30 分鐘（不然倒垃圾一定失敗）
  notNearTrash: state => {
    const G = CONFIG.goals;
    const m = state.clock.minute;
    return !(isTrashDay(state.clock.day) && m >= G.trashMinute - SP.chatLockMinutes && m < G.trashMinute + G.trashTimeout);
  },
};

const hasAppointment = (state, studentId) => state.appointments.some(a => a.studentId === studentId);

// 選項的顯示條件（when）
export const CONDITIONS = {
  bookToday: (state, inst) => bookTimes(state).today != null && !hasAppointment(state, inst.bind.studentId),
  bookTomorrow: (state, inst) => bookTimes(state).tomorrow != null && !hasAppointment(state, inst.bind.studentId),
  copierUp: state => !state.today.flags.copierDown,
  canHire: state => state.teachers.length < CONFIG.teachers.maxCount,
  canAddSession: (state, inst) => canAddSession(state, inst.bind.studentId),
  overflow: state => T.slots.some(s => state.clock.minute < s.start
    && todayLoad(state, s.id) > slotCapacity(state, state.clock.day, s.id)),
  hasFlag: (state, inst, arg) => !!inst.flags[arg],
  happyCandidate: (state, inst) => pickSeats(state, inst).length > 0,
  notFlag: (state, inst, arg) => !inst.flags[arg],
  // G4 前任筆記解鎖的隱藏選項
  globalFlag: (state, inst, arg) => !!state.flags?.[arg],
  callsLeft: (state, inst) => callsLeft(inst).length > 0,
};

function checkWhen(state, inst, when) {
  if (!when) return true;
  const list = Array.isArray(when) ? when : [when];
  return list.every(w => {
    const [name, arg] = w.split(':');
    return CONDITIONS[name]?.(state, inst, arg) ?? false;
  });
}

// ───────── 能力加成 ─────────

const traitsOf = state => MANAGERS[state.managerId]?.traits ?? { sootheMult: 1, interviewBonus: 0, facilityTimeMult: 1 };
const tagsFor = (def, choice) => new Set([...(def.tags ?? []), ...(choice?.tags ?? [])]);

export function choiceCost(state, def, choice) {
  const base = choice.costMinutes ?? 0;
  return tagsFor(def, choice).has('facility') ? base * traitsOf(state).facilityTimeMult : base;
}

// roll.satFactor（G2 試聽）：綁定學生的滿意度每比 75% 高 1%，成功率 + satFactor
export function rollChance(state, roll, inst = null) {
  let p = roll.base;
  if (roll.tag === 'interview') p += traitsOf(state).interviewBonus;
  if (roll.satFactor && inst?.bind.studentId != null) {
    const st = studentById(state, inst.bind.studentId);
    if (st) p += (projectedSatisfaction(state, st) - CONFIG.enroll.satisfaction) * roll.satFactor;
  }
  return Math.max(0, Math.min(E.interviewCap, p));
}

// ───────── 效果 ─────────

// 事件讓學生滿意度上升的幅度統一乘上 E.positiveScale（平衡用；扣分不變）
// 扣分 × negScale（Phase G：事件的選項、逾時 × 難度的 negativeScale；其他來源傳 1）
function satFeedback(state, studentId, delta, out, negScale = 1) {
  const r = addSatisfaction(state, studentId, delta > 0 ? delta * (E.positiveScale ?? 1) : delta * negScale);
  if (!r.delta) return;
  // 跳字畫在學生身上：上課中的，或下課後還在店裡的（P4 在門口等）
  const s = activeSession(state, studentId) ?? state.today?.sessions.find(x => x.studentId === studentId && x.status === 'waiting');
  const npc = s ? npcById(state, studentNpcId(s)) : null;
  out.push({ type: 'satisfaction', source: 'event', studentId, delta: r.delta, floor: npc?.floor ?? null, x: npc?.x ?? 0, y: npc?.y ?? 0 });
}

function scaled(ctx, n) {
  return n > 0 && ctx.soothe ? n * traitsOf(ctx.state).sootheMult : n;
}

function nearSeats(seatNum, radius) {
  const me = seats().find(s => s.num === seatNum);
  if (!me) return new Set();
  return new Set(seats().filter(s => s.num !== seatNum && Math.max(Math.abs(s.x - me.x), Math.abs(s.y - me.y)) <= radius).map(s => s.num));
}

function rngFor(ctx) {
  return ctx.rng ?? ctx.state.rng.plan;
}

// 一個實例的效果。ctx：{ state, inst, soothe, rng, out }
export const EFFECTS = {
  targetSatisfaction(ctx, n) {
    if (ctx.inst.bind.studentId != null) satFeedback(ctx.state, ctx.inst.bind.studentId, scaled(ctx, n), ctx.out, ctx.negScale);
  },
  nearbySatisfaction(ctx, n) {
    const near = nearSeats(ctx.inst.bind.seat, E.nearbyRadius);
    for (const s of seatedSessions(ctx.state)) {
      if (near.has(s.seat) && s.studentId !== ctx.inst.bind.studentId) satFeedback(ctx.state, s.studentId, scaled(ctx, n), ctx.out, ctx.negScale);
    }
  },
  allSeatedSatisfaction(ctx, n) {
    for (const s of seatedSessions(ctx.state)) satFeedback(ctx.state, s.studentId, scaled(ctx, n), ctx.out, ctx.negScale);
  },
  allEnrolledSatisfaction(ctx, n) {
    for (const st of ctx.state.students.filter(s => s.status === 'enrolled')) satFeedback(ctx.state, st.id, scaled(ctx, n), ctx.out, ctx.negScale);
  },
  enroll(ctx, n) {
    for (let i = 0; i < n; i++) {
      const st = enrollStudent(ctx.state, rngFor(ctx));
      ctx.out.push(st ? { type: 'enrolled', name: st.name } : { type: 'notice', text: '可惜目前沒有空的時段可以排課…' });
    }
  },
  withdraw(ctx) {
    const st = studentById(ctx.state, ctx.inst.bind.studentId);
    if (st?.status === 'enrolled') {
      for (const w of withdrawStudent(ctx.state, st, 'transfer')) ctx.out.push({ type: 'withdrawn', name: w.name, reason: w.reason });
    }
  },
  weeklySessions(ctx, n) {
    for (let i = 0; i < n; i++) {
      const r = addWeeklySession(ctx.state, ctx.inst.bind.studentId, rngFor(ctx));
      if (!r) ctx.out.push({ type: 'notice', text: '查了排課表…沒有空位了。' });
      else ctx.out.push({ type: 'notice', text: `已加課：每週星期${T.weekdays[r.weekday]}第${r.slot}堂${r.thisWeek ? '（本週就開始）' : '（下週開始）'}` });
    }
  },
  interviewsDone(ctx, n) {
    for (let i = 0; i < n; i++) tally(ctx.state, 'interviews', {}, doneAt(ctx.state)); // 面談做完的時間
    ctx.state.week.interviewsDone += n;
    ctx.state.interviewsTotal = (ctx.state.interviewsTotal ?? 0) + n;
  },
  meetingResolved(ctx) {
    const st = studentById(ctx.state, ctx.inst.bind.studentId);
    if (!st) return;
    // 原本需要面談（低於 60%）的學生談開了：畫面上慶祝一下
    if (st.meetingPending && st.status === 'enrolled') ctx.out.push({ type: 'rescued', studentId: st.id, name: st.name });
    st.meetingPending = false;
    for (const t of ctx.state.tasks) {
      if (t.studentId === st.id && t.type === 'parentMeeting' && (t.status === 'pending' || t.status === 'booked')) t.status = 'done';
    }
    // 已經談過了：還沒來的預約取消（家長不用再跑一趟），打電話約的任務也不用了
    ctx.state.appointments = ctx.state.appointments.filter(a => a.studentId !== st.id || a.status !== 'booked');
    for (const other of [...ctx.state.events.active]) {
      if (other !== ctx.inst && other.defId === 'meetingCall' && other.bind.studentId === st.id) {
        ctx.state.events.active.splice(ctx.state.events.active.indexOf(other), 1);
      }
    }
  },
  flag(ctx, name) { ctx.inst.flags[name] = true; },
  dayFlag(ctx, name) { ctx.state.today.flags[name] = true; },
  teacherAbsent(ctx) {
    const { state, inst } = ctx;
    const id = inst.bind.teacherId;
    if (id == null || state.today.absent.includes(id)) return;
    state.today.absent.push(id);
    removeFromStaff(state, id, state.clock.minute);
    const npc = teacherNpc(state, id);
    if (npc) sendOut(npc);
  },
  teacherReturn(ctx) {
    const npc = teacherNpc(ctx.state, ctx.inst.bind.teacherId);
    if (npc && !npc.leaving) {
      if (npc.hidden) {
        // T2：遲到的老師終於到了，從店門口跑進來
        Object.assign(npc, { hidden: false, floor: 1, x: 0, y: SPOTS.street.y, path: [], progress: 0, target: null });
      }
      npc.hold = false;
      npc.goal = null; // 讓 updateTeachers 重新決定要去哪
    }
  },
  capacityBonus(ctx, n) { ctx.state.today.capacityBonus += n; },
  // 教室長自己顧：只加現在（或下一堂）這個時段的容量
  coverSlot(ctx, n) {
    const m = ctx.state.clock.minute;
    const slot = slotAt(m) ?? T.slots.find(s => m < s.start);
    if (!slot) return;
    const b = (ctx.state.today.slotBonus ??= {});
    b[slot.id] = (b[slot.id] ?? 0) + n;
  },
  rescheduleOverflow(ctx) {
    const moved = rescheduleOverflow(ctx.state, rngFor(ctx));
    for (const m of moved) satFeedback(ctx.state, m.studentId, E.rescheduleCost, ctx.out);
    ctx.out.push({ type: 'notice', text: moved.length ? `調了 ${moved.length} 位學生的課。` : '今天的人數本來就排得下。' });
  },
  hireTeacher(ctx) {
    const { state, inst } = ctx;
    if (state.teachers.length >= CONFIG.teachers.maxCount) return;
    const id = Math.max(...state.teachers.map(t => t.id)) + 1;
    state.teachers.push({
      id, name: inst.flags.applicant ?? `新老師${id}`, look: 7 + ((state.teachers.length - 7) % 2), // 新老師有自己的配色
      capacity: CONFIG.teachers.studentsPerTeacher, risky: !inst.flags.goodHire, hiredDay: state.clock.day,
    });
    ctx.out.push({ type: 'notice', text: `${inst.flags.applicant}老師下週開始排班！` });
  },
  npcGoto(ctx, spot) {
    const npc = npcById(ctx.state, ctx.inst.bind.npcId);
    if (npc && !npc.leaving) sendTo(npc, spot, ctx.state.clock.minute);
  },
  visitorLeave(ctx) {
    const npc = npcById(ctx.state, ctx.inst.bind.npcId);
    if (npc && npc.kind === 'visitor' && !npc.leaving) sendOut(npc);
  },
  studentReturn(ctx) { returnStudent(ctx.state, ctx.inst); },
  book(ctx, when) { book(ctx.state, ctx.inst, when, ctx.out); },
  apptDone(ctx) { appointmentDone(ctx.state, ctx.inst.bind.apptId, false); },
  apptMissed(ctx) { appointmentDone(ctx.state, ctx.inst.bind.apptId, true); },
  scheduleInspection(ctx) { scheduleInspection(ctx.state, ctx.out); },
  inspectionFlag(ctx, name) {
    const ins = ctx.state.inspection;
    if (!ins) return;
    // 花的時間（costMinutes）做完才算；做完已經過了訪查時間就不算
    const p = ctx.state.player;
    const doneAt = nowAbs(ctx.state) + Math.max(0, (p.busyUntil ?? 0) - ctx.state.clock.minute);
    if (doneAt > absMinute(ins.day, ins.minute) + 1e-9) {
      ctx.out.push({ type: 'notice', text: '來不及在訪查前弄好了……' });
      return;
    }
    ins.flags[name] = true;
  },
  inspectionResult(ctx, opts) { inspectionResult(ctx.state, opts ?? {}, ctx.out); },
  // 倒垃圾：收面前的垃圾桶（'facing'），面前沒有就收第一個還沒收的；或指定垃圾桶
  collectBin(ctx, which) { collectBin(ctx.state, ctx.inst, which, ctx.out); },
  trashDone(ctx) {
    const { state, inst } = ctx;
    const day = inst.bind.day ?? state.clock.day;
    const minute = doneAt(state) - absMinute(day, 0);
    setTrashStatus(state, day, 'done', minute);
    tally(state, 'trash', { day, minute }, doneAt(state)); // M10：親自倒完（停課自動完成不經過這裡）
    ctx.out.push({ type: 'trashDone', day });
  },
  trashFailed(ctx) {
    const { state, inst } = ctx;
    setTrashStatus(state, inst.bind.day ?? state.clock.day, 'failed');
    EFFECTS.allSeatedSatisfaction({ ...ctx, negScale: 1 }, CONFIG.goals.trashFailPenalty);
  },
  // ── 加分任務（§9.1）──
  missionDone(ctx) { completeMissionByInst(ctx.state, ctx.inst.id, doneAt(ctx.state), ctx.out); },
  // M1：邀請面前的學生（機器人沒有面對誰時，挑第一位符合的）
  inviteHappy(ctx) {
    const s = facedPick(ctx.state, ctx.inst) ?? pickSeats(ctx.state, ctx.inst)[0];
    ctx.inst.bind.happyId = s?.studentId ?? null;
  },
  refusedHappy(ctx) {
    if (ctx.inst.bind.happyId != null) ctx.inst.flags[`asked${ctx.inst.bind.happyId}`] = true;
  },
  // ── onStart 用 ──
  visitor(ctx, { look, spot }) {
    const rng = rngFor(ctx);
    const npc = spawnVisitor(ctx.state, { id: `v${ctx.inst.id}`, look, spot, rng, variant: Math.floor(rand(rng) * 4) });
    ctx.inst.bind.npcId = npc.id;
  },
  applicant(ctx) { ctx.inst.flags.applicant = pick(rngFor(ctx), APPLICANT_NAMES); },
  sneakOut(ctx) {
    const npc = teacherNpc(ctx.state, ctx.inst.bind.teacherId);
    if (!npc) return;
    npc.hold = true;
    sendTo(npc, 'backdoor', ctx.state.clock.minute);
  },
  studentAway(ctx, spot) {
    const s = activeSession(ctx.state, ctx.inst.bind.studentId);
    const npc = s && npcById(ctx.state, studentNpcId(s));
    if (!npc) return;
    // 廁所壞了（A4 處理中或今天貼了故障）：躲到書櫃後面
    if (spot === 'toilet' && toiletUnusable(ctx.state, ctx.inst)) {
      spot = 'hideout';
      ctx.inst.bind.hide = 'shelf';
    }
    const sp = seatSpot(s.seat);
    // 從座位站起來到走道，再走過去
    Object.assign(npc, { mode: 'walk', floor: sp.aisle.floor, x: sp.aisle.x, y: sp.aisle.y, hold: true, path: [], progress: 0 });
    sendTo(npc, spot, ctx.state.clock.minute);
    s.status = 'seated'; // 邏輯上還在上課（只是人不在座位）
    s.away = true;
    s.backAt = null;
    ctx.inst.bind.npcId = npc.id;
  },
  incident(ctx) {
    const s = activeSession(ctx.state, ctx.inst.bind.studentId);
    if (s) s.incidents += 1;
  },

  // ───────── Phase F1 ─────────
  // 第二位學生（S3、S8 的 otherId）
  otherSatisfaction(ctx, n) {
    if (ctx.inst.bind.otherId != null) satFeedback(ctx.state, ctx.inst.bind.otherId, scaled(ctx, n), ctx.out, ctx.negScale);
  },
  // 座位本身＋2 格內坐著的學生（T9 感冒的老師站在那附近）
  areaSatisfaction(ctx, n) {
    const seat = ctx.inst.bind.seat;
    if (seat == null) return;
    const near = nearSeats(seat, E.nearbyRadius);
    near.add(seat);
    for (const s of seatedSessions(ctx.state)) if (near.has(s.seat)) satFeedback(ctx.state, s.studentId, scaled(ctx, n), ctx.out, ctx.negScale);
  },
  // T8：這位老師每時段可以帶 n 位（永久）
  teacherCapacity(ctx, n) {
    const t = teacherById(ctx.state, ctx.inst.bind.teacherId);
    if (t) t.capacity = Math.max(t.capacity, n);
  },
  // T8：之後請假的機率 +n（T1 的觸發機率、挑人的權重）
  teacherLeaveBonus(ctx, n) {
    const t = teacherById(ctx.state, ctx.inst.bind.teacherId);
    if (t) t.leaveBonus = Math.round(((t.leaveBonus ?? 0) + n) * 100) / 100;
  },
  // T2：老師還在路上（畫面上先藏起來，事件結束時從店門口進來，見 teacherReturn）
  teacherLate(ctx) {
    const npc = teacherNpc(ctx.state, ctx.inst.bind.teacherId);
    if (!npc) return;
    Object.assign(npc, { hold: true, hidden: true, floor: 1, x: 0, y: SPOTS.street.y, path: [], progress: 0, target: null, mode: 'walk' });
  },
  // T9：老師走到那個座位旁邊的走道，停在那裡
  teacherHold(ctx) {
    const npc = teacherNpc(ctx.state, ctx.inst.bind.teacherId);
    if (!npc || ctx.inst.bind.seat == null) return;
    npc.hold = true;
    sendTo(npc, seatSpot(ctx.inst.bind.seat).aisle, ctx.state.clock.minute);
  },
  // S7：早退（這堂算 1 堂回數），從門口離開
  leaveEarly(ctx) {
    for (const e of endSessionEarly(ctx.state, ctx.inst.bind.studentId)) ctx.out.push(e);
  },
  // P4：剛下課的學生留在門口等家長
  pickupLate(ctx) {
    const npc = holdForPickup(ctx.state, ctx.inst.bind.studentId, SPOTS.pickup);
    if (npc) ctx.inst.bind.npcId = npc.id;
  },
  pickedUp(ctx) { releasePickup(ctx.state, ctx.inst.bind.studentId); },
  // A5／G8：下週目標難度（§8）。'hard' 優先：已經變難就不會被稱讚改回簡單
  nextWeek(ctx, level) {
    const s = ctx.state;
    if (level === 'hard') s.nextWeekDifficulty = 'hard';
    else if (level === 'easy' && s.nextWeekDifficulty !== 'hard') s.nextWeekDifficulty = 'easy';
  },
  globalFlag(ctx, name) { (ctx.state.flags ??= {})[name] = true; },
  // Phase G：區管約談的結果（退回一點或多扣一點總分）
  talkScore(ctx, n) { adjustTalkScore(ctx.state, n); },
  // P10：借了傘，家長換成撐傘的樣子
  visitorLook(ctx, look) {
    const npc = npcById(ctx.state, ctx.inst.bind.npcId);
    if (npc?.kind === 'visitor') npc.ref = look;
  },
  // 期限往後延 n 分鐘（對齊檢查點）
  extendDeadline(ctx, n) { ctx.inst.deadlineAbs = ceilTo(ctx.inst.deadlineAbs + n, E.checkEveryMinutes); },
  // 呼叫事件定義的 special 處理函式（§7「特殊機制」）
  special(ctx, arg) {
    const id = defOf(ctx.inst)?.special;
    const fn = SPECIALS[id]?.effects?.[arg];
    if (!fn) throw new Error(`unknown special ${id}.${arg}`);
    fn(ctx);
  },
};
export const EFFECT_KEYS = new Set(Object.keys(EFFECTS));

export function applyEffects(state, inst, effects, opts = {}) {
  const out = opts.out ?? [];
  if (!effects) return out;
  const ctx = { state, inst, soothe: !!opts.soothe, rng: opts.rng, out, negScale: opts.negScale ?? 1 };
  for (const [k, v] of Object.entries(effects)) {
    const fn = EFFECTS[k];
    if (!fn) throw new Error(`unknown effect ${k}`);
    fn(ctx, v);
  }
  return out;
}

// ───────── 特殊機制（§7.2）：事件定義的 special → 處理函式 ─────────
// effects：選項／onTimeout／drain 用 { special: '<名稱>' } 呼叫。狀態全部放在 state（可序列化），
// 能從實例推導的（停電、蟑螂）就不另外存，存讀檔一定一致。
const SP = CONFIG.specials;

// 檢查點計時器（P6 家長聊完才走、A5 區管看完才走）：{ at, kind, npcId }
function addTimer(state, timer) {
  (state.timers ??= []).push({ ...timer, at: ceilTo(timer.at, E.checkEveryMinutes) });
}

function runTimers(state) {
  const now = nowAbs(state);
  const due = (state.timers ?? []).filter(t => t.at <= now + 1e-9);
  if (!due.length) return;
  state.timers = state.timers.filter(t => !due.includes(t));
  for (const t of due) {
    if (t.kind === 'visitorLeave') {
      const npc = npcById(state, t.npcId);
      if (npc?.kind === 'visitor' && !npc.leaving) sendOut(npc);
    }
  }
}

// 看得到的「！」（A5 區管巡店數這個）：玩家還沒開始處理的「事件」，加上快到期（SP.districtTaskWindow 分鐘內）的系統任務。
// 平常的系統任務（今天 22:00 前打的面談電話）、對方還沒走到的（家長還在路上）不算。
export function unhandledVisible(state, except) {
  const now = nowAbs(state);
  return state.events.active.filter(i => i !== except && !i.ephemeral && !i.touched
    && (i.kind === 'event' || (i.kind === 'task' && i.deadlineAbs <= now + SP.districtTaskWindow + 1e-9))
    && !waitingForVisitor(state, i));
}

// A7：停課那天有課的學生（固定排課＋同一週的本週加課）
function studentsOnDay(state, day) {
  const wd = weekdayIndexOf(day);
  const extra = weekOf(day) === weekOf(state.clock.day) ? (state.week.extra ?? []) : [];
  const ids = [...state.schedule, ...extra].filter(e => e.weekday === wd).map(e => e.studentId);
  return [...new Set(ids)].filter(id => studentById(state, id)?.status === 'enrolled').sort((a, b) => a - b);
}

// A7：停課那天原本排的堂數（固定排課＋同一週的本週加課，在籍的）
function sessionsOnDay(state, day) {
  const wd = weekdayIndexOf(day);
  const extra = weekOf(day) === weekOf(state.clock.day) ? (state.week.extra ?? []) : [];
  return [...state.schedule, ...extra].filter(e => e.weekday === wd && studentById(state, e.studentId)?.status === 'enrolled').length;
}

// A7：明天停課（§7.2）。經理順延、訪查順延、明天的面談預約取消、產生「通知家長」任務
export function closeTomorrow(state, out = []) {
  const day = state.clock.day + 1;
  if (day > T.totalDays || isClosedDay(state, day)) return false;
  (state.closedDays ??= []).push(day);
  // 本週回數目標扣掉停課那天原本排的堂數（§8，goals.closedSessionsInWeek）
  (state.closedSessions ??= {})[day] = sessionsOnDay(state, day);
  // 停課讓加分任務做不到了（M10 的倒垃圾日、M1 有課的學生）→ 取消，期限內還有工作天就補發一個
  for (const rec of cancelImpossibleMissions(state, out)) {
    if (missionById(rec.id)?.instance) rec.instId = createInstance(state, rec.id, {}, { deadlineAbs: rec.deadlineAbs, out }).id;
  }
  for (const a of [...state.appointments]) {
    if (a.day === day && a.status === 'booked') {
      appointmentDone(state, a.id, true); // 任務回到待聯絡
      out.push({ type: 'notice', text: `${studentById(state, a.studentId)?.name}家長${tomorrowWord(state)}的面談取消了，之後再約。` });
    }
  }
  postponeForClosure(state, day, out);
  moveInspectionOffClosed(state, out);
  resolveInspectionClash(state, out);
  const callees = studentsOnDay(state, day);
  if (callees.length) {
    createInstance(state, 'typhoonCalls', { day, callees, called: [] }, { deadlineAbs: absMinute(state.clock.day, T.dayEnd), out });
  }
  out.push({ type: 'closure', day });
  return true;
}

// 訪查剛好遇到停課（或經理來訪）→ 往後順延到可以的那天（§7.2）
function moveInspectionOffClosed(state, out) {
  const ins = state.inspection;
  if (!ins || ins.status !== 'scheduled') return;
  let d = ins.day;
  while (isClosedDay(state, d) || managerBlocks(state, d)) d += 1;
  if (d !== ins.day) rescheduleInspection(state, d, out);
}

// A7：停課那天的課表變了（休會、加課、新生）→ 還沒打的名單重算；已經打過的保留
function refreshCallees(state, out) {
  for (const inst of [...state.events.active]) {
    if (inst.defId !== 'typhoonCalls' || inst.bind.day == null) continue;
    const called = inst.bind.called ?? [];
    const now = studentsOnDay(state, inst.bind.day);
    inst.bind.callees = [...new Set([...called.filter(id => studentById(state, id)?.status === 'enrolled'), ...now])].sort((a, b) => a - b);
    if (!callsLeft(inst).length) finish(state, inst, 'done', '停課那天的家長都通知到了。', out);
  }
}

function markCalled(inst, ids, state = null) {
  inst.bind.called = [...new Set([...(inst.bind.called ?? []), ...ids])];
  if (!callsLeft(inst).length) {
    inst.flags.end = true; // 全部通知到了：任務結束
    // 成就「颱風日全員通知」：每一位都確實通知到（LINE 沒人看的那次不算）
    if (state && !inst.flags.lineFailed) (state.flags ??= {}).typhoonAllCalled = true;
  }
}

export const SPECIALS = {
  // P6：被家長抓住聊天，教室長原地鎖定 30 分鐘（不受能力加成），家長聊到最後才走
  parentChat: {
    effects: {
      chat(ctx) {
        const { state, inst } = ctx;
        const p = state.player;
        const m = state.clock.minute;
        const until = m + SP.chatLockMinutes;
        if (!(p.busyUntil > m) || p.busyUntil < until) {
          p.busyFrom = p.busyUntil > m ? p.busyFrom : m;
          p.busyUntil = until;
        }
        p.busyLabel = '被家長抓住聊天';
        inst.flags.chatting = true;
        inst.flags.keepVisitor = true;
        const npc = npcById(state, inst.bind.npcId);
        if (npc && !npc.leaving) {
          npc.hold = true;
          npc.chatUntil = absMinute(state.clock.day, until); // 畫面：家長頭上的對話泡泡
          addTimer(state, { at: absMinute(state.clock.day, until), kind: 'visitorLeave', npcId: npc.id });
        }
      },
    },
  },
  // A5：區管突然來巡店。看得到的未處理事件每件扣在座學生滿意度，有任何一件 → 下週目標變難
  districtVisit: {
    effects: {
      inspect(ctx) { districtInspect(ctx, false); },
      inspectEscort(ctx) { districtInspect(ctx, true); },
    },
  },
  // A6：停電（暗色遮罩由 isDark 從實例推導）
  blackout: { effects: {} },
  // A7：颱風停課
  typhoon: {
    effects: {
      announce(ctx) { closeTomorrow(ctx.state, ctx.out); },
      callOne(ctx) {
        const id = callsLeft(ctx.inst)[0];
        if (id != null) markCalled(ctx.inst, [id], ctx.state);
      },
      callAll(ctx) { markCalled(ctx.inst, callsLeft(ctx.inst), ctx.state); },
      // LINE 群組公告：大約一半的家長沒看到（之後抱怨）
      lineFail(ctx) {
        const rng = rngFor(ctx);
        const left = callsLeft(ctx.inst);
        const missed = left.filter(() => chance(rng, 0.5));
        if (missed.length) ctx.inst.flags.lineFailed = true;
        for (const id of missed) satFeedback(ctx.state, id, SP.typhoonMissPenalty, ctx.out);
        markCalled(ctx.inst, left);
        if (missed.length) ctx.out.push({ type: 'notice', text: `有 ${missed.length} 位家長沒看到公告，${tomorrowWord(ctx.state)}一早打來抱怨……` });
      },
      missed(ctx) {
        const left = callsLeft(ctx.inst);
        for (const id of left) satFeedback(ctx.state, id, SP.typhoonMissPenalty, ctx.out);
      },
    },
  },
  // A9：二樓出現蟑螂。學生站上椅子（畫面），每分鐘扣滿意度，直到噴殺蟲劑
  roaches: {
    effects: {
      drain(ctx) { EFFECTS.allSeatedSatisfaction(ctx, -SP.roachDrainPerMinute * E.checkEveryMinutes); },
    },
  },
  // G4：前任教室長的筆記：解鎖隱藏選項（when: 'globalFlag:oldNotes'）
  oldNotes: {
    effects: {
      read(ctx) {
        (ctx.state.flags ??= {}).oldNotes = true;
        ctx.out.push({ type: 'notice', text: '📜 學會了前任的秘技！之後處理「學生睡著」「成績退步的電話」「影印機卡紙」「家長說要轉走」時會多一個選項。' });
      },
    },
  },
};

function districtInspect(ctx, escort) {
  const { state, inst } = ctx;
  if (inst.flags.inspected) return;
  inst.flags.inspected = true;
  const open = unhandledVisible(state, inst);
  const count = Math.max(0, open.length - (escort ? 1 : 0)); // 陪同說明可以抵一件
  inst.flags.unhandled = open.length;
  inst.flags.escort = !!escort;
  inst.flags.storyFail = count > 0; // 真的被扣分了：「這局遇到的事」記成出包
  if (count > 0) {
    EFFECTS.allSeatedSatisfaction(ctx, Math.max(SP.districtPenaltyMax, SP.districtPenaltyEach * count));
    EFFECTS.nextWeek(ctx, 'hard');
  }
  const npc = spawnVisitor(state, { id: `d${inst.id}`, look: 'district', spot: 'inspector', rng: rngFor(ctx) });
  addTimer(state, { at: nowAbs(state) + SP.districtStayMinutes, kind: 'visitorLeave', npcId: npc.id });
  ctx.out.push({
    type: 'notice',
    text: count > 0
      ? `區管看到 ${open.length} 件沒處理的事${escort ? '（陪同說明抵掉一件）' : ''}，皺著眉頭記在本子上。下週目標會變難……`
      : '區管繞了一圈：「嗯，很上軌道。」',
  });
}

// 停電中（A6 還沒拿到手電筒）：畫面變暗
export const isDark = state => state.events.active.some(i => defOf(i)?.special === 'blackout' && i.step === stepOrder(i)[0]);
// 二樓有蟑螂（A9 還沒噴完）：2F 的學生站在椅子上
export const roachesActive = state => state.events.active.some(i => defOf(i)?.special === 'roaches');
const stepOrder = inst => defOf(inst).steps.map(s => s.id);

// 教室長手上拿著的道具（步驟的 carry）：畫面用
export function carriedItems(state) {
  const out = [];
  for (const i of state.events.active) {
    const c = !i.ephemeral && stepOf(i)?.carry;
    if (c && !out.includes(c)) out.push(c);
  }
  return out;
}

// 花的時間（costMinutes）做完的絕對分鐘
function doneAt(state) {
  const p = state.player;
  return nowAbs(state) + Math.max(0, (p.busyUntil ?? 0) - state.clock.minute);
}

const BINS = ['trashWC', 'trash1F'];

function collectBin(state, inst, which, out) {
  const left = BINS.filter(b => !inst.flags[b]);
  if (!left.length) return;
  let bin = BINS.includes(which) && left.includes(which) ? which : null;
  if (!bin) {
    const f = facingTile(state.player);
    bin = left.find(b => tileTargets(b).some(t => t.floor === state.player.floor && t.x === f.x && t.y === f.y)) ?? left[0];
  }
  inst.flags[bin] = true;
  state.bins ??= { trashWC: null, trash1F: null };
  state.bins[bin] = doneAt(state);
  refreshInspectionTrash(state);
  out.push({ type: 'binCollected', bin });
}

// A1 的「垃圾」旗標：訪查前一天 19:00 之後、訪查之前，兩個垃圾桶都清空過（§7.2）
export function refreshInspectionTrash(state) {
  const ins = state.inspection;
  if (!ins || ins.flags.trash) return;
  const from = absMinute(prepDayOf(ins), CONFIG.inspection.trashFrom);
  const to = absMinute(ins.day, ins.minute);
  const ok = BINS.every(b => state.bins?.[b] != null && state.bins[b] >= from - 1e-9 && state.bins[b] <= to + 1e-9);
  if (ok) ins.flags.trash = true;
}

// 教室長手上提著幾袋垃圾（畫面用）：只算今天收的（隔天的訪查準備任務還開著，但垃圾袋晚上已經放下了）
export function carriedBags(state) {
  const today = absMinute(state.clock.day, 0);
  let n = 0;
  for (const i of state.events.active) {
    if (i.defId === 'trashRun' || i.defId === 'prepTrash') n += BINS.filter(b => i.flags[b] && (state.bins?.[b] ?? -1) >= today).length;
  }
  return Math.min(2, n);
}

// S5：學生從廁所走回座位
function returnStudent(state, inst) {
  const s = activeSession(state, inst.bind.studentId);
  const npc = s && npcById(state, studentNpcId(s));
  if (!npc || npc.mode === 'seated' || npc.seatOnArrive) return;
  const sp = seatSpot(s.seat);
  sendTo(npc, sp.aisle, state.clock.minute);
  npc.seatOnArrive = { ...sp.seat, facing: sp.facing };
  s.backAt = state.clock.minute + travelMinutes(npc); // 邏輯上回到座位的時間
}

// ───────── 實例 ─────────

function pushHistory(state, entry) {
  state.events.history.unshift({ day: state.clock.day, minute: Math.floor(state.clock.minute), ...entry });
  state.events.history.length = Math.min(state.events.history.length, E.historySize);
}

// 建立實例（不檢查觸發條件）。bind 會被 onStart 補上 npcId 等。
export function createInstance(state, defId, bind = {}, opts = {}) {
  const def = DEFS.get(defId);
  const now = nowAbs(state);
  let deadline = opts.deadlineAbs;
  if (deadline == null) {
    deadline = def.timeoutMinutes === 'dayEnd'
      ? absMinute(state.clock.day, T.dayEnd)
      : ceilTo(now + eventTimeout(def, state), E.checkEveryMinutes); // 困難：事件的期限比較短（Phase G）
    // 事件（不是系統任務）一定在當天結束：就算很晚才產生（除錯、強制產生），也不會帶著停電、蟑螂過夜
    if (def.endsWithDay || def.kind === 'event') deadline = Math.min(deadline, absMinute(state.clock.day, T.dayEnd));
  }
  const inst = {
    id: `e${++state.events.seq}`, defId, kind: def.kind, bind: { ...bind },
    startedAbs: now, deadlineAbs: deadline, step: def.steps[0].id, flags: {}, ephemeral: !!def.ephemeral,
  };
  state.events.active.push(inst);
  const ev = state.events;
  const day = state.clock.day;
  ev.dayCounts[day] ??= {};
  ev.dayCounts[day][defId] = (ev.dayCounts[day][defId] ?? 0) + 1;
  ev.gameCounts[defId] = (ev.gameCounts[defId] ?? 0) + 1;
  if (def.kind === 'event') ev.lastSpawnAbs = now;
  const out = opts.out ?? [];
  if (def.category === 'student' && bind.studentId != null) EFFECTS.incident({ state, inst, out }, true);
  applyEffects(state, inst, def.onStart, { rng: opts.rng, out });
  out.push({ type: 'eventSpawned', id: inst.id, kind: def.kind, title: titleOf(state, inst), at: now });
  return inst;
}

// 清理：放走被事件控制的 NPC
function cleanup(state, inst) {
  const npc = inst.bind.npcId ? npcById(state, inst.bind.npcId) : null;
  // P6 聊天中的家長由計時器送走（inst.flags.keepVisitor）
  if (npc?.kind === 'visitor' && !npc.leaving && !defOf(inst).keepVisitor && !inst.flags.keepVisitor) sendOut(npc);
  if (inst.bind.teacherId != null && !state.today.absent.includes(inst.bind.teacherId)) {
    const t = teacherNpc(state, inst.bind.teacherId);
    if (t?.hold && !t.leaving) EFFECTS.teacherReturn({ state, inst });
  }
  if (npc?.kind === 'student') returnStudent(state, inst);
  // P4：還在門口等的學生（事件被收掉）→ 家長到了，回家
  if (inst.bind.studentId != null && state.today?.sessions.some(s => s.studentId === inst.bind.studentId && s.status === 'waiting')) {
    releasePickup(state, inst.bind.studentId);
  }
}

// 會被家長告到區管那裡的事：客訴事件（complaint）逾時、處理失敗都記點；標了 strike 的事件／任務只有逾時記點
const strikeWorthy = def => !!(def.complaint || def.strike);

// Phase G：處理失敗／逾時的後果。家長（訪客）氣沖沖地走（畫面上的「！！」）；記點；
// 客訴事件（complaint）：同時段的學生聽說了（口耳相傳）、隔天可能再打來。
function failureFallout(state, inst, def, outcome, out) {
  const npc = inst.bind.npcId ? npcById(state, inst.bind.npcId) : null;
  if (npc?.kind === 'visitor' && def.category === 'parent') npc.angryUntil = nowAbs(state) + 15;
  if (outcome === 'fail' && def.complaint) addStrike(state, `沒處理好：${titleOf(state, inst)}`, out, CONFIG.challenge.strikeFail);
  if (!def.complaint) return;
  const sid = inst.bind.studentId;
  if (sid == null || studentById(state, sid)?.status !== 'enrolled') return;
  const wom = wordOfMouth(state, sid);
  for (const w of wom) satFeedback(state, w.studentId, w.delta, out);
  if (wom.length) out.push({ type: 'wordOfMouth', count: wom.length, title: titleOf(state, inst) });
  const f = scheduleFollowUp(state, sid, inst.defId);
  if (f) out.push({ type: 'followUpScheduled', studentId: sid });
  return wom.length > 0;
}

// 這局遇到的事（core/story.js：結局畫面、分享）：事件和少數有戲的系統任務，每處理完一件記一筆 { day, defId, title, outcome }。
// outcome：'good'（順利）| 'rough'（處理完了但結果不太好：選項有前輩短評）| 'fail'（搞砸）| 'timeout'（沒處理）。
// 舊存檔沒有 state.story（= 空的，第一次記的時候才建立）。
// inst.flags.storyFail：事情「做完了」但其實出包（A5 區管巡店真的扣分了）；inst.flags.rough：中間的步驟選了有前輩短評的選項。
const STORY_TASKS = new Set(['followUpCall', 'typhoonCalls']);
function recordStory(state, inst, def, outcome, rough) {
  if (inst.ephemeral || outcome === 'gone' || (def.kind !== 'event' && !STORY_TASKS.has(inst.defId))) return;
  const o = outcome === 'fail' || outcome === 'timeout' ? outcome
    : inst.flags.storyFail ? 'fail' : rough || inst.flags.rough ? 'rough' : 'good';
  (state.story ??= []).push({ day: state.clock.day, defId: inst.defId, title: titleOf(state, inst), outcome: o });
}

// rough：處理完了但結果不太好（只影響「這局遇到的事」的記號）
function finish(state, inst, outcome, text, out, rough = false) {
  const i = state.events.active.indexOf(inst);
  if (i < 0) return;
  state.events.active.splice(i, 1);
  const def = defOf(inst);
  if (outcome === 'fail' && !inst.ephemeral) tally(state, 'fails', { defId: inst.defId, id: inst.id });
  const heard = (outcome === 'fail' || outcome === 'timeout') && failureFallout(state, inst, def, outcome, out ?? []);
  cleanup(state, inst);
  if (!inst.ephemeral) pushHistory(state, { title: titleOf(state, inst), text: text ?? '', outcome, kind: def.kind });
  recordStory(state, inst, def, outcome, rough);
  out?.push({ type: outcome === 'timeout' ? 'eventTimeout' : 'eventResolved', id: inst.id, kind: def.kind, title: titleOf(state, inst), text: text ?? '', at: nowAbs(state) });
  // 口耳相傳讓同學休會了 → 跟他有關的事件、預約馬上收掉（不用等下一個檢查點）
  if (heard) purgeWithdrawn(state, out ?? []);
}

function timeout(state, inst, out) {
  const def = defOf(inst);
  const ot = def.onTimeout ?? {};
  const text = fmt(state, inst, ot.text ?? '時間到了，事情不了了之。');
  // 加分任務 M2、M11 與經理查店看的「逾時」：事件與系統任務（玩家自己開的預約、加分任務本身不算）
  // resolveOnTimeout（A5）：時間到就是事情本身發生了（區管到了），不算逾時
  const counted = !inst.ephemeral && def.kind !== 'mission' && !def.resolveOnTimeout;
  if (counted) tally(state, 'timeouts', { defId: inst.defId, id: inst.id });
  applyEffects(state, inst, ot.effects, { out, negScale: negScaleFor(state, def, true) });
  // 區管記點（Phase G）：家長會去告狀的事（complaint／strike）逾時 +1
  if (counted && strikeWorthy(def)) addStrike(state, `逾時：${titleOf(state, inst)}`, out, CONFIG.challenge.strikeTimeout);
  finish(state, inst, def.resolveOnTimeout ? 'done' : 'timeout', text, out);
}

// 事件（與標了 scaleNegatives 的系統任務）讓滿意度下降的倍數：難度的 negativeScale
// 逾時（沒處理）用 timeoutNegScale：逾時的效果本來就是最差的結果，倍數小一點（不然完全不玩的人幾天就倒了）
const negScaleFor = (state, def, timedOut = false) => {
  if (def.kind !== 'event' && !def.scaleNegatives) return 1;
  const m = modeOf(state);
  return timedOut ? m.timeoutNegScale ?? m.negativeScale : m.negativeScale;
};

export const isBusy = state => state.player.busyUntil != null && state.clock.minute < state.player.busyUntil;

// 目前步驟可以選的選項（index 是在 step.choices 裡的位置）
export function availableChoices(state, inst) {
  const def = defOf(inst);
  return stepOf(inst).choices
    .map((c, index) => ({ c, index }))
    .filter(({ c }) => checkWhen(state, inst, c.when))
    .map(({ c, index }) => ({
      index, text: fmt(state, inst, c.text), cost: choiceCost(state, def, c),
      roll: c.roll ? rollChance(state, c.roll, inst) : null, notes: !!c.notes,
    }));
}

// 玩家選了一個選項。回傳 { ok, text, success, next, out }
export function choose(state, instId, index, opts = {}) {
  const inst = state.events.active.find(i => i.id === instId);
  if (!inst) return { ok: false, reason: 'gone', out: [] };
  if (isBusy(state)) return { ok: false, reason: 'busy', out: [] };
  const def = defOf(inst);
  const c = stepOf(inst).choices[index];
  if (!c || !checkWhen(state, inst, c.when)) return { ok: false, reason: 'invalid', out: [] };
  if (waitingForVisitor(state, inst)) return { ok: false, reason: 'waiting', out: [] };
  if (c.dismiss) return { ok: true, dismissed: true, text: '', success: null, next: null, out: [] }; // 「晚點再說」：什麼都不變
  const out = [];
  const soothe = tagsFor(def, c).has('soothe');
  const rng = opts.rng ?? state.rng.plan;
  let branch = null;
  let success = null;
  if (c.roll) {
    success = chance(rng, rollChance(state, c.roll, inst));
    branch = success ? c.onSuccess : c.onFail;
  }
  const cost = choiceCost(state, def, c);
  if (cost > 0) {
    state.player.busyFrom = state.clock.minute;
    state.player.busyUntil = state.clock.minute + cost;
    state.player.busyLabel = fmt(state, inst, c.busyText ?? def.title);
  }
  const negScale = negScaleFor(state, def);
  applyEffects(state, inst, c.effects, { soothe, rng, out, negScale });
  applyEffects(state, inst, branch?.effects, { soothe, rng, out, negScale });
  // M8：成功安撫一位學生（soothe 的選項、擲骰沒失敗、對學生的滿意度效果是正的）
  const satGain = (c.effects?.targetSatisfaction ?? 0) + (branch?.effects?.targetSatisfaction ?? 0);
  if (soothe && inst.bind.studentId != null && success !== false && satGain > 0) tally(state, 'soothes', { studentId: inst.bind.studentId }, doneAt(state));
  purgeWithdrawn(state, out); // 選項的效果讓學生休會了 → 跟他有關的事件收掉
  const text = fmt(state, inst, branch?.text ?? c.result ?? '');
  // 客訴事件（complaint）最後的結果讓學生滿意度淨下降（沒擲骰的爛回答，例如 P1「送分題」）也算處理失敗（見下面的 finish）
  const complaintFailed = !!def.complaint && satGain < 0;
  // 前輩短評（core/mentor.js）：結果不好時說明為什麼、怎麼做比較好
  const tip = mentorTip(def, c, { success, failed: complaintFailed });
  const next = inst.flags.end ? null : branch?.next ?? c.next ?? null; // flags.end：效果決定這件事結束了（A7 全部通知到）
  if (next && state.events.active.includes(inst)) {
    if (tip) inst.flags.rough = true; // 中間的步驟就選得不好：最後順利也只算「差強人意」（這局遇到的事）
    inst.touched = true; // 玩家已經在處理了（經理不會因為它扣分）
    inst.step = next;
    // 步驟的 advance：條件都成立就直接進到下一步（倒垃圾：兩個垃圾桶都收了 → 門口）
    const adv = stepOf(inst).advance;
    if (adv && checkWhen(state, inst, adv.when)) inst.step = adv.to;
    // 要等一段時間的步驟（G2 試聽）：從現在開始算
    const ws = stepOf(inst).waitMinutes;
    if (ws) inst.flags.readyAt = nowAbs(state) + ws;
    out.push({ type: 'eventStep', id: inst.id, text });
  } else {
    // 客訴事件（complaint）最後的結果讓學生滿意度淨下降（沒擲骰的爛回答，例如 P1「送分題」）也算處理失敗：
    // 記點、口耳相傳、隔天再打來，跟誠實嘗試但擲骰失敗一樣（亂回答不會比認真處理還划算）
    const failed = success === false || complaintFailed;
    finish(state, inst, failed ? 'fail' : 'done', text, out, !!tip);
  }
  return { ok: true, text, success, next, out, tip };
}

// 讀檔時：玩家自己開到一半的預約不保留
export function dropEphemeral(state) {
  state.events.active = state.events.active.filter(i => !i.ephemeral);
}

// 對話框關掉卻沒選（只有 ephemeral，例如玩家自己開的預約）
export function cancelEvent(state, instId) {
  const inst = state.events.active.find(i => i.id === instId);
  if (inst?.ephemeral) state.events.active.splice(state.events.active.indexOf(inst), 1);
}

// ───────── 觸發 ─────────

function windowOf(def) {
  const tr = def.trigger;
  if (tr.windows) return tr.windows;
  if (tr.window) return [tr.window];
  return T.slots.filter(s => (tr.slots ?? []).includes(s.id)).map(s => [s.start, s.end]);
}

// trigger.bonus 'teacherLeave'（T1）：在班老師的 leaveBonus（T8）合計，一樣換算到每個檢查點
export function chancePerCheck(def, state = null) {
  const checks = windowOf(def).reduce((a, [s, e]) => a + (e - s) / E.checkEveryMinutes, 0);
  if (!checks) return 0;
  // 全體事件頻率（平衡用）；困難：麻煩事 × perDayMult（幸運事件 G* 不會變多）
  let perDay = def.trigger.perDay * (E.perDayScale ?? 1) * (state && def.category !== 'lucky' ? modeOf(state).perDayMult : 1);
  if (def.trigger.competitorMult && state && competitorActive(state)) perDay *= def.trigger.competitorMult; // 對面開幕的那一週（P5）
  if (def.trigger.bonus === 'teacherLeave' && state) {
    perDay += presentTeachers(state).reduce((a, id) => a + (teacherById(state, id)?.leaveBonus ?? 0), 0);
  }
  return Math.min(1, perDay / checks);
}

export function triggerEligible(state, def, minute) {
  const tr = def.trigger;
  const day = state.clock.day;
  // endBuffer：多步驟、要學生在座位上的事件，離下課太近就不觸發（來不及處理完就下課了）
  // 要學生坐在座位上的事件預設離下課至少 E.studentEndBuffer 分鐘（下課就視同逾時，太晚觸發來不及）
  const buf = tr.endBuffer ?? (tr.requires?.includes('studentSeated') ? E.studentEndBuffer : 0);
  if (!windowOf(def).some(([s, e]) => minute >= s && minute < e - buf)) return false;
  if (tr.weekdays && !tr.weekdays.includes(weekdayIndexOf(day))) return false;
  if (tr.minDay && day < tr.minDay) return false;
  if (tr.maxPerDay != null && (state.events.dayCounts[day]?.[def.id] ?? 0) >= tr.maxPerDay) return false;
  if (tr.maxPerGame != null && (state.events.gameCounts[def.id] ?? 0) >= tr.maxPerGame) return false;
  return !state.events.active.some(i => i.defId === def.id);
}

// 依序檢查 requires；有綁定的合併起來。不符合回傳 null。
export function resolveRequires(state, def, rng) {
  let bind = {};
  for (const r of def.trigger?.requires ?? []) {
    const fn = REQUIRES[r];
    if (!fn) throw new Error(`unknown requirement ${r}`);
    const res = fn(state, rng, bind);
    if (!res) return null;
    if (typeof res === 'object') bind = { ...bind, ...res };
  }
  return bind;
}

const activeEvents = state => state.events.active.filter(i => i.kind === 'event');
const EVENT_DEFS = [...DEFS.values()].filter(d => d.kind === 'event' && d.trigger);

function checkTriggers(state, minute, out) {
  if (state.events.noTriggers) return; // 測試用：只測其他系統時關掉隨機事件
  // 倒垃圾進行中（19:00–19:30）：同時最多 E.maxActiveDuringTrash 件，不然一定來不及
  const cap = state.events.active.some(i => i.defId === 'trashRun') ? Math.min(E.maxActive, E.maxActiveDuringTrash ?? E.maxActive) : E.maxActive;
  if (activeEvents(state).length >= cap) return;
  if (nowAbs(state) - state.events.lastSpawnAbs < E.minGapMinutes) return;
  const rng = createRng(deriveSeed(state.seed, 'ev', state.clock.day, minute));
  // 依檢查點亂數洗牌的順序檢查：事件很多時，排在前面的不會一直佔便宜
  for (const def of shuffle(rng, [...EVENT_DEFS])) {
    if (!triggerEligible(state, def, minute)) continue;
    if (!chance(rng, chancePerCheck(def, state))) continue;
    const bind = resolveRequires(state, def, rng);
    if (!bind) continue;
    createInstance(state, def.id, bind, { rng, out });
    return;
  }
}

// 除錯／測試：不管機率、時段、上限，直接產生（條件仍要符合，才有對象可以綁定）
export function spawnEvent(state, defId, opts = {}) {
  const def = DEFS.get(defId);
  if (!def) return null;
  const rng = opts.rng ?? createRng(deriveSeed(state.seed, 'force', state.events.seq, Math.floor(state.clock.minute)));
  if (state.events.active.some(i => i.defId === defId) && !opts.allowDuplicate) return null;
  const bind = opts.bind ?? resolveRequires(state, def, rng);
  if (!bind) return null;
  return createInstance(state, defId, bind, { rng, out: opts.out });
}

// ───────── 系統任務 ─────────

// 「聯絡家長面談」：每個待聯絡的任務一個電話實例
function spawnMeetingCalls(state, out) {
  if (state.clock.minute >= T.dayEnd - E.checkEveryMinutes) return;
  for (const t of state.tasks) {
    if (t.type !== 'parentMeeting' || t.status !== 'pending') continue;
    if (studentById(state, t.studentId)?.status !== 'enrolled') continue;
    if (state.events.active.some(i => i.bind.taskId === t.id)) continue;
    const appt = state.appointments.find(a => a.studentId === t.studentId && (a.status === 'booked' || a.status === 'arrived'));
    if (appt) {
      // 已經約好了（玩家自己約的）：任務直接接到這個預約上
      appt.taskId ??= t.id;
      if (appt.taskId === t.id) t.status = 'booked';
      if (appt.status === 'arrived') {
        const iv = state.events.active.find(i => i.bind.apptId === appt.id);
        if (iv) iv.bind.taskId ??= t.id;
      }
      continue;
    }
    createInstance(state, 'meetingCall', { studentId: t.studentId, taskId: t.id }, { out });
  }
}

function book(state, inst, when, out) {
  const bt = bookTimes(state);
  const minute = when === 'today' ? bt.today : bt.tomorrow;
  if (minute == null) return;
  const day = state.clock.day + (when === 'today' ? 0 : 1);
  const studentId = inst.bind.studentId;
  if (state.appointments.some(a => a.studentId === studentId)) {
    out.push({ type: 'notice', text: '這位家長已經約好了。' });
    return;
  }
  const task = state.tasks.find(t => t.type === 'parentMeeting' && t.studentId === studentId && t.status === 'pending');
  if (task) task.status = 'booked';
  state.appointments.push({ id: `a${++state.events.seq}`, studentId, taskId: task?.id ?? null, day, minute, status: 'booked' });
  // 同一位學生的其他「打電話約面談」就不用了
  for (const other of [...state.events.active]) {
    if (other !== inst && other.defId === 'meetingCall' && other.bind.studentId === studentId) {
      state.events.active.splice(state.events.active.indexOf(other), 1);
    }
  }
  const name = studentById(state, studentId)?.name;
  out.push({ type: 'notice', text: `已約好${when === 'today' ? '今天' : tomorrowWord(state)} ${formatTime(minute)} 和${name}的家長面談。` });
}

// 約定時間到：家長從門口走進來，到面談桌
function arriveAppointments(state, minute, out) {
  const day = state.clock.day;
  for (const a of state.appointments) {
    if (a.status !== 'booked' || a.day !== day || minute < a.minute) continue;
    if (tableBusy(state)) {
      // 面談桌有人，下一個檢查點再來；等太久就改天再約
      if (minute >= a.minute + M.maxArrivalDelay) {
        appointmentDone(state, a.id, true);
        out.push({ type: 'notice', text: `${studentById(state, a.studentId)?.name}的家長等不到面談桌，說改天再約。` });
      }
      continue;
    }
    if (studentById(state, a.studentId)?.status !== 'enrolled') { a.status = 'cancelled'; continue; }
    a.status = 'arrived';
    const rng = createRng(deriveSeed(state.seed, 'appt', day, minute));
    createInstance(state, 'meetingInterview', { studentId: a.studentId, apptId: a.id, taskId: a.taskId }, { rng, out });
  }
  state.appointments = state.appointments.filter(a => a.status === 'booked' || a.status === 'arrived');
}

export function appointmentDone(state, apptId, missed) {
  const a = state.appointments.find(x => x.id === apptId);
  if (!a) return;
  state.appointments.splice(state.appointments.indexOf(a), 1);
  if (missed && a.taskId) {
    const t = state.tasks.find(x => x.id === a.taskId);
    if (t && t.status === 'booked') t.status = 'pending'; // 要重新打電話約
  }
}

// 訪查前一天（「垃圾」旗標從這天 19:00 算）。訪查因為經理來訪往後移時，跟著移動。
export const prepDayOf = ins => ins.prepDay ?? ins.announcedDay;

// 經理來訪那天不訪查（§9.2）：往後移到下一個工作天
export function managerBlocks(state, day) {
  const m = state.manager;
  return !!m && m.status === 'scheduled' && m.day === day;
}

function scheduleInspection(state, out) {
  if (state.inspection || isLastDay(state.clock)) return;
  const C = CONFIG.inspection;
  let day = state.clock.day + 1; // 下一個工作天（天數只算工作天，週五的下一天就是下週一）
  while (managerBlocks(state, day) || isClosedDay(state, day)) day += 1; // 經理來訪、颱風停課就再往後
  if (day > T.totalDays) return;
  state.inspection = { day, minute: C.minute, announcedDay: state.clock.day, prepDay: day - 1, flags: { poster: false, trash: false, toilet: false }, status: 'scheduled', trashSpawned: false };
  const deadlineAbs = absMinute(day, C.minute);
  createInstance(state, 'prepPoster', {}, { deadlineAbs, out });
  createInstance(state, 'prepToilet', {}, { deadlineAbs, out });
  refreshInspectionTrash(state); // 今天 19:00 後已經倒過垃圾了
  out.push({
    type: 'notice',
    text: day === state.clock.day + 1
      ? `${tomorrowWord(state)}（第${day}天）${formatTime(C.minute)} 訪查：整理海報區、打掃廁所、19:00 後倒垃圾。`
      : `第${day}天 ${formatTime(C.minute)} 訪查（${tomorrowWord(state)}經理要來，訪查往後延一天）：整理海報區、打掃廁所、前一天 19:00 後倒垃圾。`,
  });
}

// 已經排好的訪查改到另一天（經理來訪撞期）：準備任務的期限、垃圾旗標的時間窗一起移動
export function rescheduleInspection(state, day, out = []) {
  const ins = state.inspection;
  if (!ins || ins.status !== 'scheduled') return false;
  if (day > T.totalDays) {
    state.inspection = null;
    state.events.active = state.events.active.filter(i => !PREP_TASKS.includes(i.defId));
    out.push({ type: 'notice', text: '訪查取消了。' });
    return true;
  }
  ins.day = day;
  ins.prepDay = day - 1;
  ins.flags.trash = false;
  ins.trashSpawned = false;
  const deadlineAbs = absMinute(day, ins.minute);
  for (const i of state.events.active) if (PREP_TASKS.includes(i.defId)) i.deadlineAbs = deadlineAbs;
  // 已經開著的倒垃圾準備任務留著（期限跟著移）；垃圾旗標重新從新的前一天 19:00 算
  state.events.active = state.events.active.filter(i => i.defId !== 'prepTrash' || nowAbs(state) >= absMinute(ins.prepDay, CONFIG.inspection.trashFrom));
  refreshInspectionTrash(state);
  out.push({ type: 'notice', text: `訪查改到第${day}天 ${formatTime(ins.minute)}。` });
  return true;
}
const PREP_TASKS = ['prepPoster', 'prepToilet', 'prepTrash'];

function inspectionTick(state, minute, out) {
  const ins = state.inspection;
  if (!ins) return;
  const C = CONFIG.inspection;
  if (!ins.trashSpawned && nowAbs(state) >= absMinute(prepDayOf(ins), C.trashFrom) && nowAbs(state) < absMinute(ins.day, ins.minute)) {
    // 訪查前一天剛好是倒垃圾日：倒垃圾就同時滿足，不另外產生整理任務（§7.2）；
    // 倒垃圾還在進行就先等，沒趕上（或停課自動完成、沒清垃圾桶）才補一個整理任務，讓垃圾旗標還拿得到
    const rec = isTrashDay(prepDayOf(ins)) ? trashRecord(state, prepDayOf(ins)) : null;
    if (rec?.status !== 'pending') {
      ins.trashSpawned = true;
      if (!ins.flags.trash) createInstance(state, 'prepTrash', {}, { deadlineAbs: absMinute(ins.day, ins.minute), out });
    }
  }
  if (ins.status === 'scheduled' && state.clock.day === ins.day && minute >= ins.minute) {
    ins.status = 'visiting';
    const rng = createRng(deriveSeed(state.seed, 'inspect', state.clock.day));
    createInstance(state, 'inspectionVisit', {}, { rng, out });
  }
}

function inspectionResult(state, { escort = false }, out) {
  const ins = state.inspection;
  if (!ins) return;
  const C = CONFIG.inspection;
  const ok = Object.values(ins.flags).filter(Boolean).length;
  const score = Math.min(3, ok + (escort ? 1 : 0));
  const passed = score >= C.passScore;
  state.inspections.push({ day: state.clock.day, flags: { ...ins.flags }, escort, score, passed });
  state.inspection = null;
  const inst = { bind: {}, flags: {} };
  applyEffects(state, inst, { allEnrolledSatisfaction: passed ? C.passGain : C.failLoss }, { out });
  const miss = Object.entries(ins.flags).filter(([, v]) => !v).map(([k]) => ({ poster: '海報區', trash: '垃圾', toilet: '廁所' })[k]);
  out.push({
    type: 'notice',
    text: passed
      ? `訪查通過！${miss.length ? `（${miss.join('、')}沒做好，但你陪同說明過關了）` : '訪查員點點頭：「很整齊。」'}`
      : `訪查沒過：${miss.join('、')}不合格。家長群組開始流傳照片…`,
  });
}

// 倒垃圾（§8）：週二、週四 19:00 出現，19:30 前要拿到門口
function trashTick(state, minute, out) {
  const G = CONFIG.goals;
  const day = state.clock.day;
  // 18:50 提醒（畫面的 toast）：停課日、已經有紀錄的不提醒
  if (minute === G.trashMinute - G.trashReminder && isTrashDay(day) && !state.today?.closed && !trashRecord(state, day)) {
    out.push({ type: 'trashReminder', day });
  }
  if (minute !== G.trashMinute || !isTrashDay(day) || trashRecord(state, day)) return;
  setTrashStatus(state, day, 'pending');
  createInstance(state, 'trashRun', { day }, { deadlineAbs: absMinute(day, G.trashMinute + G.trashTimeout), out });
}

// 時段開始時老師不夠（T1 請假）：多出來的學生這堂沒人顧
function uncoveredCheck(state, minute, out) {
  const slot = T.slots.find(s => s.start === minute);
  if (!slot || state.today.uncovered[slot.id]) return;
  const cap = slotCapacity(state, state.clock.day, slot.id);
  const list = state.today.sessions.filter(s => s.slot === slot.id && s.status !== 'cancelled');
  const over = list.length - cap;
  if (over <= 0) return;
  state.today.uncovered[slot.id] = over;
  for (const s of list.slice(-over)) {
    s.incidents += 1;
    satFeedback(state, s.studentId, E.uncoveredPenalty, out);
  }
  out.push({ type: 'notice', text: `第${slot.id}堂老師不夠，${over} 位學生沒人顧…` });
}

// 綁定的對象不見了：學生下課離開（視同逾時）、NPC 消失
// 綁定的學生休會了：跟他有關的事件、任務直接收掉（不套用逾時效果）
export function purgeWithdrawn(state, out) {
  for (const inst of [...state.events.active]) {
    const id = inst.bind.studentId;
    if (id == null || studentById(state, id)?.status === 'enrolled') continue;
    if (inst.defId === 'meetingInterview') appointmentDone(state, inst.bind.apptId, false);
    finish(state, inst, 'gone', `${studentById(state, id)?.name ?? '學生'}已經休會了。`, out);
  }
  for (const a of state.appointments) if (studentById(state, a.studentId)?.status !== 'enrolled') a.status = 'cancelled';
  state.appointments = state.appointments.filter(a => a.status === 'booked' || a.status === 'arrived');
  refreshCallees(state, out); // 颱風通知名單：休會的不用打了
}

function validate(state, out) {
  purgeWithdrawn(state, out);
  for (const inst of [...state.events.active]) {
    const b = inst.bind;
    const def = defOf(inst);
    if (def.trigger?.requires?.includes('studentSeated') && b.studentId != null) {
      if (!activeSession(state, b.studentId) && !stepOf(inst).afterClass) {
        // 下課了：已經處理到 onClassEnd.steps 那一步的（S7 打過電話、在門口等家長）圓滿結束；其他視同逾時
        if (def.onClassEnd && inst.touched && (!def.onClassEnd.steps || def.onClassEnd.steps.includes(inst.step))) {
          applyEffects(state, inst, def.onClassEnd.effects, { out });
          finish(state, inst, 'done', fmt(state, inst, def.onClassEnd.text), out);
        } else timeout(state, inst, out);
      }
      continue;
    }
    const loc = stepOf(inst).location;
    if (loc?.kind === 'npc' && !npcById(state, b.npcId)) finish(state, inst, 'gone', '對方已經離開了。', out);
  }
}

function drains(state, out) {
  for (const inst of [...state.events.active]) {
    const def = defOf(inst);
    const d = def.drain;
    if (!d || inst.startedAbs >= nowAbs(state)) continue;
    // T2：老師遲到的那一堂開始之後才扣（前一堂的學生不關他的事）
    if (def.drainFrom === 'slotStart') {
      const slot = T.slots.find(s => s.id === inst.bind.slot);
      if (slot && state.clock.minute < slot.start) continue;
    }
    applyEffects(state, inst, d, { out: [] });
  }
}

// 在每個檢查點（5 的倍數分鐘）呼叫。回傳給畫面的事件。
export function tickEvents(state, minute) {
  const out = [];
  const now = nowAbs(state);
  // 同一個檢查點到期的：A5（resolveOnTimeout，區管到了）最後才結算，先逾時的事件已經不在了，不受陣列順序影響
  const due = state.events.active.filter(i => i.deadlineAbs <= now + 1e-9);
  due.sort((a, b) => !!defOf(a).resolveOnTimeout - !!defOf(b).resolveOnTimeout);
  refreshCallees(state, out);
  for (const inst of due) if (state.events.active.includes(inst)) timeout(state, inst, out);
  validate(state, out);
  drains(state, out);
  runTimers(state);
  if (state.clock.ended) return out;
  const closed = !!state.today?.closed; // 颱風停課日：沒有學生、沒有事件、不用打電話約面談
  uncoveredCheck(state, minute, out);
  if (!closed) spawnMeetingCalls(state, out);
  arriveAppointments(state, minute, out);
  trashTick(state, minute, out);
  inspectionTick(state, minute, out);
  // Phase G：昨天的客訴沒處理好 → 家長再打來
  for (const f of dueFollowUps(state, minute)) {
    if (!state.events.active.some(i => i.defId === 'followUpCall' && i.bind.studentId === f.studentId)) {
      createInstance(state, 'followUpCall', { studentId: f.studentId }, { out });
    }
  }
  if (!closed) checkTriggers(state, minute, out);
  purgeWithdrawn(state, out);
  return out;
}

// 22:00：沒有跨天期限的實例直接收掉（不罰）；教室長不再忙
export function endDayEvents(state) {
  const end = absMinute(state.clock.day, T.dayEnd);
  // 還在等的面談：家長沒等到人（套用逾時：−5%、任務回到待聯絡）
  for (const inst of [...state.events.active]) {
    if (inst.defId === 'meetingInterview') timeout(state, inst, []);
  }
  // 今天（或更早）沒來成的預約：任務回到待聯絡
  for (const a of state.appointments) {
    if (a.status === 'booked' && a.day <= state.clock.day) appointmentDone(state, a.id, true);
  }
  for (const inst of [...state.events.active]) {
    if (inst.deadlineAbs <= end || defOf(inst).steps.some(s => s.location?.kind === 'npc')) {
      state.events.active.splice(state.events.active.indexOf(inst), 1);
    }
  }
  for (const a of state.appointments) if (a.status === 'arrived') a.status = 'cancelled';
  state.appointments = state.appointments.filter(a => a.status === 'booked');
  state.timers = []; // 22:00 所有人都走了
  // 教室長也下班了：做到一半的動作不會跨過 22:00
  if (state.player) Object.assign(state.player, { busyUntil: null, busyFrom: null, busyLabel: null });
  if (state.inspection?.status === 'visiting') state.inspection = null;
}

// 電話選單：可以約面談的學生（滿意度低的在前面，已經約好的不列）
export function bookableStudents(state) {
  const booked = new Set(state.appointments.map(a => a.studentId));
  return state.students
    .filter(s => s.status === 'enrolled' && !booked.has(s.id))
    .sort((a, b) => a.satisfaction - b.satisfaction || a.id - b.id);
}

// 玩家自己開的任務（電話選單 → 約家長面談）
export function startTask(state, defId, bind) {
  const out = [];
  const inst = createInstance(state, defId, bind, { out });
  return inst;
}

export { SPOTS };
