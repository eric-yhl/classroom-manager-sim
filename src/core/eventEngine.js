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
import { FLOORS, MAP_W, MAP_H, TILES, ARRIVAL, seats } from '../data/maps.js';
import { createRng, deriveSeed, rand, chance, pick } from './rng.js';
import { facingTile } from './movement.js';
import { npcDrawPos } from './npc.js';
import { weekdayIndexOf, isLastDay, formatTime, slotAt, nextDayWord } from './clock.js';
import {
  studentById, activeSession, addSatisfaction, enrollStudent, canEnroll, addWeeklySession, canAddSession,
  withdraw, rescheduleOverflow, todayLoad, seatSpot, npcId as studentNpcId, inClass, projectedSatisfaction,
} from './students.js';
import { teacherById, presentTeachers, removeFromStaff, slotCapacity, wantsUpstairs } from './teachers.js';
import { spawnVisitor, sendTo, sendOut, npcById, SPOTS, hasArrived, travelMinutes } from './visitors.js';
import { isTrashDay, trashRecord, setTrashStatus } from './goals.js';
import { completeMissionByInst } from './missions.js';
import { tally } from './tally.js';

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
  // 1F 店門口 E（倒垃圾：站在門口或面對門口都可以）
  out.entrance = [];
  for (let y = 0; y < MAP_H; y++) for (let x = 0; x < MAP_W; x++) if (FLOORS[1][y][x] === 'E') out.entrance.push({ floor: 1, x, y });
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
  entrance: '門口',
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
  return { parent: '家長', passerby: '路人', applicant: '應徵者', inspector: '訪查員', manager: '經理' }[npc.ref] ?? '訪客';
}

// 玩家現在能不能處理這個實例（面對地點／站在那層／全館）
// 這一步要等綁定的訪客（家長、應徵者）走到定點才能處理
export function waitingForVisitor(state, inst) {
  if (stepOf(inst).waitFor !== 'visitor') return false;
  const npc = npcById(state, inst.bind.npcId);
  return !!npc && !hasArrived(npc, state.clock.minute);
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

export const remainingMinutes = (state, inst) => Math.max(0, inst.deadlineAbs - nowAbs(state));

// ───────── 文字 ─────────

export function bookTimes(state) {
  const now = state.clock.minute;
  const today = Math.max(M.bookFrom, ceilTo(now + M.bookLeadMinutes, 10));
  return {
    today: today <= M.bookTo ? today : null,
    tomorrow: isLastDay(state.clock) ? null : M.tomorrowMinute,
  };
}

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
      case 'teacher': return teacherById(state, b.teacherId)?.name ?? '老師';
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

// 被其他進行中的實例綁定的對象（同一個人不會同時有兩件事）
function boundSet(state, key) {
  return new Set(state.events.active.map(i => i.bind[key]).filter(v => v != null));
}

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
    // 選錯人（T3）的老師比較容易請假
    const weighted = c.flatMap(id => (teacherById(state, id).risky ? [id, id, id] : [id]));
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

export function rollChance(state, roll) {
  let p = roll.base;
  if (roll.tag === 'interview') p += traitsOf(state).interviewBonus;
  return Math.max(0, Math.min(E.interviewCap, p));
}

// ───────── 效果 ─────────

function satFeedback(state, studentId, delta, out) {
  const r = addSatisfaction(state, studentId, delta);
  if (!r.delta) return;
  const s = activeSession(state, studentId);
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
    if (ctx.inst.bind.studentId != null) satFeedback(ctx.state, ctx.inst.bind.studentId, scaled(ctx, n), ctx.out);
  },
  nearbySatisfaction(ctx, n) {
    const near = nearSeats(ctx.inst.bind.seat, E.nearbyRadius);
    for (const s of seatedSessions(ctx.state)) {
      if (near.has(s.seat) && s.studentId !== ctx.inst.bind.studentId) satFeedback(ctx.state, s.studentId, scaled(ctx, n), ctx.out);
    }
  },
  allSeatedSatisfaction(ctx, n) {
    for (const s of seatedSessions(ctx.state)) satFeedback(ctx.state, s.studentId, scaled(ctx, n), ctx.out);
  },
  allEnrolledSatisfaction(ctx, n) {
    for (const st of ctx.state.students.filter(s => s.status === 'enrolled')) satFeedback(ctx.state, st.id, scaled(ctx, n), ctx.out);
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
      withdraw(ctx.state, st);
      ctx.out.push({ type: 'withdrawn', name: st.name });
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
    EFFECTS.allSeatedSatisfaction(ctx, CONFIG.goals.trashFailPenalty);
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
};
export const EFFECT_KEYS = new Set(Object.keys(EFFECTS));

export function applyEffects(state, inst, effects, opts = {}) {
  const out = opts.out ?? [];
  if (!effects) return out;
  const ctx = { state, inst, soothe: !!opts.soothe, rng: opts.rng, out };
  for (const [k, v] of Object.entries(effects)) {
    const fn = EFFECTS[k];
    if (!fn) throw new Error(`unknown effect ${k}`);
    fn(ctx, v);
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
      : ceilTo(now + def.timeoutMinutes, E.checkEveryMinutes);
    if (def.endsWithDay) deadline = Math.min(deadline, absMinute(state.clock.day, T.dayEnd));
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
  if (npc?.kind === 'visitor' && !npc.leaving && !defOf(inst).keepVisitor) sendOut(npc);
  if (inst.bind.teacherId != null && !state.today.absent.includes(inst.bind.teacherId)) {
    const t = teacherNpc(state, inst.bind.teacherId);
    if (t?.hold && !t.leaving) EFFECTS.teacherReturn({ state, inst });
  }
  if (npc?.kind === 'student') returnStudent(state, inst);
}

function finish(state, inst, outcome, text, out) {
  const i = state.events.active.indexOf(inst);
  if (i < 0) return;
  state.events.active.splice(i, 1);
  cleanup(state, inst);
  const def = defOf(inst);
  if (!inst.ephemeral) pushHistory(state, { title: titleOf(state, inst), text: text ?? '', outcome, kind: def.kind });
  out?.push({ type: outcome === 'timeout' ? 'eventTimeout' : 'eventResolved', id: inst.id, kind: def.kind, title: titleOf(state, inst), text: text ?? '', at: nowAbs(state) });
}

function timeout(state, inst, out) {
  const def = defOf(inst);
  const ot = def.onTimeout ?? {};
  const text = fmt(state, inst, ot.text ?? '時間到了，事情不了了之。');
  // 加分任務 M2、M11 與經理查店看的「逾時」：事件與系統任務（玩家自己開的預約、加分任務本身不算）
  if (!inst.ephemeral && def.kind !== 'mission') tally(state, 'timeouts', { defId: inst.defId, id: inst.id });
  applyEffects(state, inst, ot.effects, { out });
  finish(state, inst, 'timeout', text, out);
}

export const isBusy = state => state.player.busyUntil != null && state.clock.minute < state.player.busyUntil;

// 目前步驟可以選的選項（index 是在 step.choices 裡的位置）
export function availableChoices(state, inst) {
  const def = defOf(inst);
  return stepOf(inst).choices
    .map((c, index) => ({ c, index }))
    .filter(({ c }) => checkWhen(state, inst, c.when))
    .map(({ c, index }) => ({
      index, text: fmt(state, inst, c.text), cost: choiceCost(state, def, c),
      roll: c.roll ? rollChance(state, c.roll) : null,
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
    success = chance(rng, rollChance(state, c.roll));
    branch = success ? c.onSuccess : c.onFail;
  }
  const cost = choiceCost(state, def, c);
  if (cost > 0) {
    state.player.busyFrom = state.clock.minute;
    state.player.busyUntil = state.clock.minute + cost;
    state.player.busyLabel = fmt(state, inst, c.busyText ?? def.title);
  }
  applyEffects(state, inst, c.effects, { soothe, rng, out });
  applyEffects(state, inst, branch?.effects, { soothe, rng, out });
  // M8：成功安撫一位學生（soothe 的選項、擲骰沒失敗、對學生的滿意度效果是正的）
  const satGain = (c.effects?.targetSatisfaction ?? 0) + (branch?.effects?.targetSatisfaction ?? 0);
  if (soothe && inst.bind.studentId != null && success !== false && satGain > 0) tally(state, 'soothes', { studentId: inst.bind.studentId }, doneAt(state));
  purgeWithdrawn(state, out); // 選項的效果讓學生休會了 → 跟他有關的事件收掉
  const text = fmt(state, inst, branch?.text ?? c.result ?? '');
  const next = branch?.next ?? c.next ?? null;
  if (next && state.events.active.includes(inst)) {
    inst.touched = true; // 玩家已經在處理了（經理不會因為它扣分）
    inst.step = next;
    // 步驟的 advance：條件都成立就直接進到下一步（倒垃圾：兩個垃圾桶都收了 → 門口）
    const adv = stepOf(inst).advance;
    if (adv && checkWhen(state, inst, adv.when)) inst.step = adv.to;
    out.push({ type: 'eventStep', id: inst.id, text });
  } else {
    finish(state, inst, success === false ? 'fail' : 'done', text, out);
  }
  return { ok: true, text, success, next, out };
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
  if (tr.window) return [tr.window];
  return T.slots.filter(s => (tr.slots ?? []).includes(s.id)).map(s => [s.start, s.end]);
}

export function chancePerCheck(def) {
  const checks = windowOf(def).reduce((a, [s, e]) => a + (e - s) / E.checkEveryMinutes, 0);
  return checks ? Math.min(1, def.trigger.perDay / checks) : 0;
}

function eligible(state, def, minute) {
  const tr = def.trigger;
  const day = state.clock.day;
  if (!windowOf(def).some(([s, e]) => minute >= s && minute < e)) return false;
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

function checkTriggers(state, minute, out) {
  if (activeEvents(state).length >= E.maxActive) return;
  if (nowAbs(state) - state.events.lastSpawnAbs < E.minGapMinutes) return;
  const rng = createRng(deriveSeed(state.seed, 'ev', state.clock.day, minute));
  for (const def of DEFS.values()) {
    if (def.kind !== 'event' || !def.trigger || !eligible(state, def, minute)) continue;
    if (!chance(rng, chancePerCheck(def))) continue;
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
  if (managerBlocks(state, day)) day += 1;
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
}

function validate(state, out) {
  purgeWithdrawn(state, out);
  for (const inst of [...state.events.active]) {
    const b = inst.bind;
    const def = defOf(inst);
    if (def.trigger?.requires?.includes('studentSeated') && b.studentId != null) {
      if (!activeSession(state, b.studentId)) timeout(state, inst, out); // 下課離開了
      continue;
    }
    const loc = stepOf(inst).location;
    if (loc?.kind === 'npc' && !npcById(state, b.npcId)) finish(state, inst, 'gone', '對方已經離開了。', out);
  }
}

function drains(state, out) {
  for (const inst of [...state.events.active]) {
    const d = defOf(inst).drain;
    if (d && inst.startedAbs < nowAbs(state)) applyEffects(state, inst, d, { out: [] });
  }
}

// 在每個檢查點（5 的倍數分鐘）呼叫。回傳給畫面的事件。
export function tickEvents(state, minute) {
  const out = [];
  const now = nowAbs(state);
  for (const inst of [...state.events.active]) {
    if (inst.deadlineAbs <= now + 1e-9) timeout(state, inst, out);
  }
  validate(state, out);
  drains(state, out);
  if (state.clock.ended) return out;
  uncoveredCheck(state, minute, out);
  spawnMeetingCalls(state, out);
  arriveAppointments(state, minute, out);
  trashTick(state, minute, out);
  inspectionTick(state, minute, out);
  checkTriggers(state, minute, out);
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
