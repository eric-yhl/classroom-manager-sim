// 學生：建立名單、排課、每天的到班流程、一堂課的滿意度結算、60%／40% 門檻。
import { CONFIG } from '../data/config.js';
import { GIRL_NAMES, BOY_NAMES, HAIR_COLORS, SHIRT_COLORS, SKIN_COLORS } from '../data/names.js';
import { seats, tileAt, FLOORS } from '../data/maps.js';
import { rand, randInt, pick, shuffle, chance } from './rng.js';
import { createNpc, setPath, atTarget, stepNpc } from './npc.js';
import { weekdayIndexOf } from './clock.js';
import { rosterCapacity, slotCapacity } from './teachers.js';
import { tally } from './tally.js';

const C = CONFIG.students;
const SLOTS = CONFIG.time.slots;
const slotById = id => SLOTS.find(s => s.id === id);

// 1F 店門口：門口 E 左欄的那幾列；學生從更左邊的人行道（x = 0，地圖外）出現、離開
export const ENTRY_ROWS = FLOORS[1].map((row, y) => (row[1] === 'E' ? y : -1)).filter(y => y >= 0);

export function createStudents(rng) {
  const girls = shuffle(rng, [...GIRL_NAMES]);
  const boys = shuffle(rng, [...BOY_NAMES]);
  const out = [];
  for (let i = 0; i < C.count; i++) {
    const gender = chance(rng, 0.5) && girls.length ? 'girl' : (boys.length ? 'boy' : 'girl');
    const name = (gender === 'girl' ? girls : boys).pop();
    out.push({
      id: i + 1,
      name,
      look: {
        gender,
        hair: randInt(rng, 0, HAIR_COLORS.length - 1),
        shirt: randInt(rng, 0, SHIRT_COLORS.length - 1),
        skin: randInt(rng, 0, SKIN_COLORS.length - 1),
      },
      satisfaction: randInt(rng, C.satisfactionMin, C.satisfactionMax),
      weeklySessions: C.weeklySessions,
      status: 'enrolled',
      meetingPending: false,
    });
  }
  return out;
}

export function studentById(state, id) {
  return state.students.find(s => s.id === id);
}

export function enrolledCount(state) {
  return state.students.filter(s => s.status === 'enrolled').length;
}

// 座位 num 的位置：學生坐的格子、旁邊的走道、坐下時面向哪邊
// 座位上方是隔板（'#'）→ 書桌在上面，學生面朝上、從下方走道進來；反之面朝下、從上方進來。
export function seatSpot(num) {
  const s = seats().find(x => x.num === num);
  const up = tileAt(2, s.x, s.y - 1) === '#';
  return {
    seat: { floor: 2, x: s.x, y: s.y },
    aisle: { floor: 2, x: s.x, y: up ? s.y + 1 : s.y - 1 },
    facing: up ? 'up' : 'down',
  };
}

// 每週固定的排課表：[{ studentId, weekday, slot, seat }]
// 每位學生 weeklySessions 堂、不同天；每次挑目前人數最少的（星期, 時段）；座位從該時段的空位隨機挑。
export function buildSchedule(rng, students, teachers, roster) {
  const days = CONFIG.time.daysPerWeek;
  const seatNums = seats().map(s => s.num);
  const used = new Map(); // `${wd}:${slot}` → Set(seat)
  const key = (wd, slot) => `${wd}:${slot}`;
  const schedule = [];
  for (const st of shuffle(rng, students.filter(s => s.status === 'enrolled'))) {
    const myDays = new Set();
    for (let k = 0; k < st.weeklySessions; k++) {
      const cands = [];
      for (let wd = 0; wd < days; wd++) {
        if (myDays.has(wd)) continue;
        const cap = rosterCapacity(teachers, roster[wd]);
        for (const s of SLOTS) {
          const n = used.get(key(wd, s.id))?.size ?? 0;
          if (n < cap) cands.push({ wd, slot: s.id, n });
        }
      }
      if (!cands.length) break;
      const min = Math.min(...cands.map(c => c.n));
      const c = pick(rng, cands.filter(x => x.n === min));
      const taken = used.get(key(c.wd, c.slot)) ?? new Set();
      const seat = pick(rng, seatNums.filter(n => !taken.has(n)));
      taken.add(seat);
      used.set(key(c.wd, c.slot), taken);
      myDays.add(c.wd);
      schedule.push({ studentId: st.id, weekday: c.wd, slot: c.slot, seat });
    }
  }
  return schedule.sort(byWhen);
}

const byWhen = (a, b) => a.weekday - b.weekday || a.slot - b.slot || a.seat - b.seat;

// 班表換了（每週一）之後重新檢查容量：超過的課移到同一天的其他時段，不行就移到別天有空位的時段
// （學生同一天不排兩堂）。真的沒地方放才拿掉這堂。
export function rebalanceSchedule(state) {
  const rng = state.rng.plan;
  const days = CONFIG.time.daysPerWeek;
  const seatNums = seats().map(s => s.num);
  const cap = wd => rosterCapacity(state.teachers, state.roster[wd] ?? []);
  const at = (wd, slot) => state.schedule.filter(e => e.weekday === wd && e.slot === slot);
  let changed = false;
  for (let wd = 0; wd < days; wd++) {
    for (const s of SLOTS) {
      let here = at(wd, s.id);
      while (here.length > cap(wd)) {
        const e = here[here.length - 1];
        const mine = state.schedule.filter(x => x.studentId === e.studentId && x !== e).map(x => x.weekday);
        const cands = [];
        for (let w2 = 0; w2 < days; w2++) {
          if (w2 !== wd && mine.includes(w2)) continue;
          if (w2 === wd && mine.includes(wd)) continue;
          for (const s2 of SLOTS) {
            if (w2 === wd && s2.id === s.id) continue;
            const n = at(w2, s2.id).length;
            if (n < cap(w2)) cands.push({ w2, slot: s2.id, n, same: w2 === wd ? 0 : 1 });
          }
        }
        if (cands.length) {
          // 同一天優先，其次人數最少
          cands.sort((a, b) => a.same - b.same || a.n - b.n);
          const best = cands.filter(c => c.same === cands[0].same && c.n === cands[0].n);
          const c = pick(rng, best);
          const taken = new Set(at(c.w2, c.slot).map(x => x.seat));
          e.weekday = c.w2;
          e.slot = c.slot;
          e.seat = pick(rng, seatNums.filter(n => !taken.has(n)));
        } else {
          state.schedule.splice(state.schedule.indexOf(e), 1);
        }
        changed = true;
        here = at(wd, s.id);
      }
    }
  }
  if (changed) state.schedule.sort(byWhen);
  return changed;
}

// 今天的課：決定每位學生幾點出發（大多提早 5–15 分鐘，有些人遲到）
export function planDay(state) {
  if ((state.closedDays ?? []).includes(state.clock.day)) return []; // 颱風停課（A7）：今天沒有學生
  const wd = weekdayIndexOf(state.clock.day);
  const extra = (state.week.extra ?? []).filter(e => e.weekday === wd); // 本週加課（S9、調課）
  return [...state.schedule.filter(e => e.weekday === wd), ...extra]
    .filter(e => studentById(state, e.studentId)?.status === 'enrolled')
    .map(e => {
      const slot = slotById(e.slot);
      const rng = state.rng.plan;
      const late = chance(rng, C.lateChance);
      const spawnAt = late
        ? slot.start + randInt(rng, 1, C.lateMaxMin)
        : slot.start - randInt(rng, C.arriveEarlyMin, C.arriveEarlyMax) - rand(rng);
      return {
        studentId: e.studentId, slot: e.slot, seat: e.seat, spawnAt,
        entryY: pick(rng, ENTRY_ROWS), status: 'pending', incidents: 0, delta: 0,
      };
    })
    .sort((a, b) => a.spawnAt - b.spawnAt);
}

export const npcId = s => `s${s.studentId}-${s.slot}`;

// 一堂課結束：套用這堂課累積的變化（沒發生任何問題 +2%），本週回數 +1，再檢查門檻
export function applySessionResult(state, session) {
  const st = studentById(state, session.studentId);
  const delta = session.delta + (session.incidents ? 0 : C.sessionGain);
  const before = st.satisfaction;
  st.satisfaction = Math.max(0, Math.min(100, before + delta));
  state.week.sessionsAttended += 1;
  const stats = state.today.stats;
  stats.attended += 1;
  stats.changes.push({ studentId: st.id, name: st.name, before, after: st.satisfaction, delta: st.satisfaction - before });
  checkThresholds(state, st);
  return st.satisfaction - before;
}

export function checkThresholds(state, st) {
  if (st.status !== 'enrolled') return;
  st.lowest = Math.min(st.lowest ?? st.satisfaction, st.satisfaction); // 成就「救回休會邊緣的學生」
  if (st.satisfaction < C.withdrawBelow) {
    withdraw(state, st, 'low');
  } else if (st.satisfaction < C.meetingBelow && !st.meetingPending) {
    st.meetingPending = true;
    state.tasks.push({
      id: `meeting-${st.id}-${state.clock.day}`, type: 'parentMeeting', studentId: st.id,
      createdDay: state.clock.day, createdMinute: Math.floor(state.clock.minute), status: 'pending',
    });
    state.today.stats.meetings.push({ studentId: st.id, name: st.name });
  }
}

// 休會：在籍 −1，空出排課（座位、時段）。回傳這次休會的人（含一起走的兄弟姊妹）。
// reason：遊戲裡的原因（'low' 滿意度太低、'churn' 不續報、'competitor' 被對面挖走、'transfer' 家長說要轉走、'sibling'）——
// 有原因才會帶走兄弟姊妹、記進 withdrawLog、在地圖上「收書包」走出去；沒有原因 = 除錯／測試直接移除。
export function withdraw(state, st, reason = null) {
  if (st.status !== 'enrolled') return [];
  st.status = 'withdrawn';
  state.schedule = state.schedule.filter(e => e.studentId !== st.id);
  for (const s of state.today.sessions) {
    if (s.studentId === st.id && s.status === 'pending') s.status = 'cancelled';
  }
  for (const t of state.tasks) {
    if (t.studentId === st.id && (t.status === 'pending' || t.status === 'booked')) t.status = 'cancelled';
  }
  if (state.week.extra) state.week.extra = state.week.extra.filter(e => e.studentId !== st.id);
  // 還沒來的家長面談也取消（已經到面談桌的，由事件引擎收掉）
  if (state.appointments) state.appointments = state.appointments.filter(a => a.studentId !== st.id || a.status !== 'booked');
  state.today.stats.withdrawals.push({ studentId: st.id, name: st.name, reason });
  if (!reason) return [st];
  (state.withdrawLog ??= []).push({ studentId: st.id, name: st.name, day: state.clock.day, reason });
  (state.farewells ??= []).push(st.id);
  const out = [st];
  const sib = st.siblingId != null ? studentById(state, st.siblingId) : null;
  if (sib?.status === 'enrolled') out.push(...withdraw(state, sib, 'sibling'));
  return out;
}

function leave(state, s, npc, events) {
  const delta = applySessionResult(state, s);
  const spot = seatSpot(s.seat);
  events.push({ type: 'satisfaction', studentId: s.studentId, npcId: npc.id, delta, floor: spot.seat.floor, x: spot.seat.x, y: spot.seat.y });
  if (npc.mode === 'seated') {
    // 從座位站起來，回到旁邊的走道
    npc.floor = spot.aisle.floor;
    npc.x = spot.aisle.x;
    npc.y = spot.aisle.y;
  }
  npc.mode = 'walk';
  npc.seatOnArrive = null; // S5 從廁所走回座位的途中下課了：直接回家
  npc.hold = false;
  setPath(npc, { floor: 1, x: 1, y: s.entryY }); // 走到店門口（門口 E 的左欄）
  s.status = 'leaving';
}

// 依時間推進今天每一堂課的學生：出發 → 走到座位 → 坐下 → 下課結算 → 走出去 → 消失
export function updateStudents(state, minute) {
  const events = [];
  for (const s of state.today.sessions) {
    const slot = slotById(s.slot);
    if (s.status === 'pending' && minute >= s.spawnAt && minute < slot.end) {
      const npc = createNpc({ id: npcId(s), kind: 'student', ref: s.studentId, floor: 1, x: 0, y: s.entryY, facing: 'right' });
      npc.mode = 'walk';
      setPath(npc, seatSpot(s.seat).aisle);
      // 決定性：「應該」在 spawnAt 出發，這個小步多過的時間先補走；坐到座位的時間也由路徑長度算出來
      s.seatAt = s.spawnAt + npc.path.length / C.tilesPerGameMinute;
      stepNpc(npc, minute - s.spawnAt, C.tilesPerGameMinute);
      state.npcs.push(npc);
      s.status = 'coming';
      continue;
    }
    if (s.status === 'pending' && minute >= slot.end) {
      s.status = 'cancelled'; // 太晚了，今天不來（目前不會發生，保險用）
      continue;
    }
    const npc = state.npcs.find(n => n.id === npcId(s));
    if (!npc) continue;
    if ((s.status === 'coming' || s.status === 'seated') && minute >= slot.end) {
      leave(state, s, npc, events);
    } else if (s.status === 'coming' && atTarget(npc)) {
      const spot = seatSpot(s.seat);
      npc.mode = 'seated';
      npc.floor = spot.seat.floor;
      npc.x = spot.seat.x;
      npc.y = spot.seat.y;
      npc.facing = spot.facing;
      s.status = 'seated';
    } else if (s.status === 'leaving' && atTarget(npc)) {
      // 最後一步走出店門，到人行道上（地圖外，所以不用找路）
      npc.path = [{ floor: 1, x: 0, y: s.entryY }];
      npc.target = { floor: 1, x: 0, y: s.entryY };
      s.status = 'exiting';
    } else if (s.status === 'exiting' && atTarget(npc)) {
      state.npcs.splice(state.npcs.indexOf(npc), 1);
      s.status = 'done';
    }
  }
  return events;
}

// S7 肚子痛早退：這堂直接結算（算 1 堂回數，§6），從店門口離開。回傳跳字用的事件。
export function leaveEarly(state, studentId) {
  const s = activeSession(state, studentId);
  const npc = s && state.npcs.find(n => n.id === npcId(s));
  if (!s || !npc) return [];
  const events = [];
  s.away = false;
  s.leftEarly = true;
  leave(state, s, npc, events);
  return events;
}

// P4 家長接送遲到：剛下課的學生不走，留在門口等（status 'waiting'）
export function holdForPickup(state, studentId, spot) {
  const s = state.today.sessions.find(x => x.studentId === studentId && x.status === 'leaving');
  const npc = s && state.npcs.find(n => n.id === npcId(s));
  if (!s || !npc) return null;
  s.status = 'waiting';
  npc.hold = true;
  npc.mode = 'walk';
  setPath(npc, spot);
  return npc;
}

// 家長到了：從門口離開
export function releasePickup(state, studentId) {
  const s = state.today.sessions.find(x => x.studentId === studentId && x.status === 'waiting');
  const npc = s && state.npcs.find(n => n.id === npcId(s));
  if (!s) return false;
  s.status = 'leaving';
  if (npc) {
    npc.hold = false;
    npc.mode = 'walk';
    setPath(npc, { floor: 1, x: 1, y: s.entryY });
  }
  return true;
}

// 22:00：還在場的學生直接結算、全部離開；之後全體在籍學生的滿意度「自然下滑」（新鮮感慢慢消退，停課日不算）
export function closeDay(state) {
  for (const s of state.today.sessions) {
    if (s.status === 'coming' || s.status === 'seated') applySessionResult(state, s);
    if (s.status !== 'cancelled') s.status = 'done';
  }
  state.npcs = state.npcs.filter(n => n.kind !== 'student');
  const drift = C.dailyDrift ?? 0;
  if (drift && !state.today.closed) {
    for (const st of state.students) {
      // 已經不太開心的學生（低於 driftFloor）不會再「新鮮感消退」
      if (st.status !== 'enrolled' || st.satisfaction < (C.driftFloor ?? 0)) continue;
      st.satisfaction = clamp(st.satisfaction + drift);
      checkThresholds(state, st);
    }
    state.today.stats.drift = drift;
  }
}

// ───────── 事件用的工具 ─────────

// 邏輯上「坐在座位上」：已經走到座位的時間（seatAt，出發時由路徑長度算出）而且沒有離座（S5）。
// 只看時間，不看 NPC 在畫面上的位置，所以跟畫面更新頻率無關（事件觸發用）。
export function inClass(state, s) {
  if (s.status !== 'coming' && s.status !== 'seated') return false;
  const m = state.clock.minute;
  if (s.seatAt == null || m < s.seatAt - 1e-9) return false;
  if (s.away && !(s.backAt != null && m >= s.backAt - 1e-9)) return false;
  return true;
}

// 這位學生今天正在上的課（走進來或坐著；S5 躲廁所時仍算 seated）
export function activeSession(state, studentId) {
  return state.today?.sessions.find(s => s.studentId === studentId && (s.status === 'coming' || s.status === 'seated')) ?? null;
}

const clamp = v => Math.max(0, Math.min(100, v));

// 滿意度變化：正在上課 → 累積到這堂課的 delta（下課時套用，§6）；不在 → 直接套用並檢查門檻。
// 回傳實際的變化量（給跳字用）與是否在上課。
export function addSatisfaction(state, studentId, delta) {
  const st = studentById(state, studentId);
  const d = Math.round(delta);
  if (!st || st.status !== 'enrolled' || !d) return { delta: 0, inSession: false };
  const s = activeSession(state, studentId);
  if (s) {
    // 累積值不超出 0–100，愛心顯示才合理
    const now = st.satisfaction + s.delta;
    const real = clamp(now + d) - now;
    s.delta += real;
    if (d < 0) s.incidents += 1; // 這堂課出了問題，就沒有「沒事 +2%」
    return { delta: real, inSession: true };
  }
  const before = st.satisfaction;
  st.satisfaction = clamp(before + d);
  checkThresholds(state, st);
  return { delta: st.satisfaction - before, inSession: false };
}

// 畫面用：目前滿意度＋這堂課累積的變化
export function projectedSatisfaction(state, st) {
  const s = activeSession(state, st.id);
  return clamp(st.satisfaction + (s ? s.delta : 0));
}

const allEntries = state => [...state.schedule, ...(state.week.extra ?? [])];

// （星期, 時段）的人數：固定排課＋本週加課
function loadAt(state, wd, slot) {
  return allEntries(state).filter(e => e.weekday === wd && e.slot === slot).length;
}

function seatsUsed(state, wd, slot) {
  return new Set(allEntries(state).filter(e => e.weekday === wd && e.slot === slot).map(e => e.seat));
}

// 那個星期的容量：今天用 slotCapacity（扣請假、加代課），其他天用班表
function capacityAt(state, wd, slot) {
  if (wd === weekdayIndexOf(state.clock.day)) return slotCapacity(state, state.clock.day, slot);
  return rosterCapacity(state.teachers, state.roster[wd] ?? []);
}

// 可以把這位學生排進（星期, 時段）嗎？有容量、有空位、學生那天沒課
function canPlace(state, wd, slot, studentId) {
  if (loadAt(state, wd, slot) >= capacityAt(state, wd, slot)) return false;
  if (seatsUsed(state, wd, slot).size >= CONFIG.seats) return false;
  return !allEntries(state).some(e => e.studentId === studentId && e.weekday === wd);
}

function freeSeat(state, wd, slot, rng) {
  const used = seatsUsed(state, wd, slot);
  return pick(rng, seats().map(s => s.num).filter(n => !used.has(n)));
}

// 候選的（星期, 時段）：今天的課已經排好了所以跳過；本週之後的天優先，其次人數少的
function placeCandidates(state, studentId) {
  const today = weekdayIndexOf(state.clock.day);
  const out = [];
  for (let wd = 0; wd < CONFIG.time.daysPerWeek; wd++) {
    if (wd === today) continue;
    for (const s of SLOTS) {
      if (canPlace(state, wd, s.id, studentId)) out.push({ wd, slot: s.id, later: wd > today ? 0 : 1, n: loadAt(state, wd, s.id) });
    }
  }
  return out.sort((a, b) => a.later - b.later || a.n - b.n || a.wd - b.wd || a.slot - b.slot);
}

// 新生可以入會嗎（至少排得進 1 堂）
export function canEnroll(state) {
  return placeCandidates(state, -1).length > 0;
}

function newName(state, rng) {
  const used = new Set(state.students.map(s => s.name));
  const girls = GIRL_NAMES.filter(n => !used.has(n));
  const boys = BOY_NAMES.filter(n => !used.has(n));
  let gender = chance(rng, 0.5) ? 'girl' : 'boy';
  if (gender === 'girl' && !girls.length) gender = 'boy';
  if (gender === 'boy' && !boys.length) gender = 'girl';
  const pool = gender === 'girl' ? girls : boys;
  return { gender, name: pool.length ? pick(rng, pool) : `新生${state.students.length + 1}` };
}

// 新生入會（G1）：排進有容量的時段（不同天，本週之後的天優先）。排不進去回傳 null。
export function enrollStudent(state, rng) {
  const id = Math.max(0, ...state.students.map(s => s.id)) + 1;
  const { gender, name } = newName(state, rng);
  const st = {
    id, name,
    look: {
      gender,
      hair: randInt(rng, 0, HAIR_COLORS.length - 1),
      shirt: randInt(rng, 0, SHIRT_COLORS.length - 1),
      skin: randInt(rng, 0, SKIN_COLORS.length - 1),
    },
    satisfaction: CONFIG.enroll.satisfaction,
    weeklySessions: C.weeklySessions,
    status: 'enrolled',
    meetingPending: false,
    joinedDay: state.clock.day,
  };
  let placed = 0;
  for (let k = 0; k < st.weeklySessions; k++) {
    const c = placeCandidates(state, id)[0];
    if (!c) break;
    state.schedule.push({ studentId: id, weekday: c.wd, slot: c.slot, seat: freeSeat(state, c.wd, c.slot, rng) });
    placed += 1;
  }
  if (!placed) return null;
  state.schedule.sort(byWhen);
  state.students.push(st);
  (state.today.stats.enrolled ??= []).push({ studentId: id, name });
  state.enrolledTotal = (state.enrolledTotal ?? 0) + 1;
  tally(state, 'enrolls'); // M9
  return st;
}

// 這位學生還能多排一堂嗎（S9）
export function canAddSession(state, studentId) {
  return placeCandidates(state, studentId).length > 0;
}

// 每週堂數 +1（永久）：排進有容量的（星期, 時段）；本週之後的天優先，所以本週通常也會多上 1 堂。
export function addWeeklySession(state, studentId, rng) {
  const st = studentById(state, studentId);
  if (!st || st.status !== 'enrolled') return null;
  const c = placeCandidates(state, studentId)[0];
  if (!c) return null;
  st.weeklySessions += 1;
  state.schedule.push({ studentId, weekday: c.wd, slot: c.slot, seat: freeSeat(state, c.wd, c.slot, rng) });
  state.schedule.sort(byWhen);
  return { weekday: c.wd, slot: c.slot, thisWeek: c.wd > weekdayIndexOf(state.clock.day) };
}

// 今天第 slot 堂的人數（還沒取消的）
export function todayLoad(state, slot) {
  return state.today.sessions.filter(s => s.slot === slot && s.status !== 'cancelled').length;
}

// T1 打電話給家長調課：今天還沒開始、超出容量的時段，多出來的學生改到今天其他還沒開始的時段，
// 不行就改到本週之後有容量的那天（本週加課），再不行就取消這一堂。回傳被調動的紀錄。
export function rescheduleOverflow(state, rng) {
  const day = state.clock.day;
  const wd = weekdayIndexOf(day);
  const minute = state.clock.minute;
  const moved = [];
  for (const slot of SLOTS) {
    if (minute >= slot.start) continue;
    let over = todayLoad(state, slot.id) - slotCapacity(state, day, slot.id);
    // 還沒出發的（用 spawnAt 判斷，不看 NPC 是否已經產生，結果才跟畫面更新頻率無關）
    const list = state.today.sessions.filter(s => s.slot === slot.id && s.status === 'pending' && s.spawnAt > minute).reverse();
    for (const s of list) {
      if (over <= 0) break;
      const other = SLOTS.find(o => o.id !== slot.id && minute < o.start - C.arriveEarlyMax
        && todayLoad(state, o.id) < slotCapacity(state, day, o.id)
        && !state.today.sessions.some(x => x.studentId === s.studentId && x.slot === o.id && x.status !== 'cancelled'));
      if (other) {
        const used = new Set(state.today.sessions.filter(x => x.slot === other.id && x.status !== 'cancelled').map(x => x.seat));
        s.slot = other.id;
        s.seat = pick(rng, seats().map(x => x.num).filter(n => !used.has(n)));
        s.spawnAt = other.start - randInt(rng, C.arriveEarlyMin, C.arriveEarlyMax);
        moved.push({ studentId: s.studentId, to: 'today', slot: other.id });
      } else {
        s.status = 'cancelled';
        const c = placeCandidates(state, s.studentId).find(x => x.wd > wd);
        if (c) {
          state.week.extra.push({ studentId: s.studentId, weekday: c.wd, slot: c.slot, seat: freeSeat(state, c.wd, c.slot, rng) });
          moved.push({ studentId: s.studentId, to: 'later', weekday: c.wd, slot: c.slot });
        } else {
          moved.push({ studentId: s.studentId, to: 'cancelled' });
        }
      }
      over -= 1;
    }
  }
  state.today.sessions.sort((a, b) => a.spawnAt - b.spawnAt);
  return moved;
}
