// 學生：建立名單、排課、每天的到班流程、一堂課的滿意度結算、60%／40% 門檻。
import { CONFIG } from '../data/config.js';
import { GIRL_NAMES, BOY_NAMES, HAIR_COLORS, SHIRT_COLORS, SKIN_COLORS } from '../data/names.js';
import { seats, tileAt, FLOORS } from '../data/maps.js';
import { rand, randInt, pick, shuffle, chance } from './rng.js';
import { createNpc, setPath, atTarget } from './npc.js';
import { weekdayIndexOf } from './clock.js';
import { rosterCapacity } from './teachers.js';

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
  const wd = weekdayIndexOf(state.clock.day);
  return state.schedule
    .filter(e => e.weekday === wd && studentById(state, e.studentId)?.status === 'enrolled')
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

const npcId = s => `s${s.studentId}-${s.slot}`;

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
  if (st.satisfaction < C.withdrawBelow) {
    withdraw(state, st);
  } else if (st.satisfaction < C.meetingBelow && !st.meetingPending) {
    st.meetingPending = true;
    state.tasks.push({
      id: `meeting-${st.id}-${state.clock.day}`, type: 'parentMeeting', studentId: st.id,
      createdDay: state.clock.day, createdMinute: Math.floor(state.clock.minute), status: 'pending',
    });
    state.today.stats.meetings.push({ studentId: st.id, name: st.name });
  }
}

// 休會：在籍 −1，空出排課（座位、時段）
export function withdraw(state, st) {
  st.status = 'withdrawn';
  state.schedule = state.schedule.filter(e => e.studentId !== st.id);
  for (const s of state.today.sessions) {
    if (s.studentId === st.id && s.status === 'pending') s.status = 'cancelled';
  }
  for (const t of state.tasks) {
    if (t.studentId === st.id && t.status === 'pending') t.status = 'cancelled';
  }
  state.today.stats.withdrawals.push({ studentId: st.id, name: st.name });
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

// 22:00：還在場的學生直接結算、全部離開
export function closeDay(state) {
  for (const s of state.today.sessions) {
    if (s.status === 'coming' || s.status === 'seated') applySessionResult(state, s);
    if (s.status !== 'cancelled') s.status = 'done';
  }
  state.npcs = state.npcs.filter(n => n.kind !== 'student');
}
