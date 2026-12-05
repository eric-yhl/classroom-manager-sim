// 老師：名單、每週班表、每個時段誰上 2F、在休息區／2F 走道之間走動。
import { CONFIG } from '../data/config.js';
import { TEACHERS } from '../data/names.js';
import { FLOORS, MAP_W, MAP_H } from '../data/maps.js';
import { isWalkable } from './movement.js';
import { randInt, pick, shuffle } from './rng.js';
import { createNpc, setPath, isMoving } from './npc.js';
import { weekdayIndexOf } from './clock.js';

const C = CONFIG.teachers;
const SLOTS = CONFIG.time.slots;
export const TEACHER_PATH = { backdoor: true }; // 只有老師可以走暗門

function tilesWhere(floor, fn) {
  const out = [];
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      if (isWalkable(floor, x, y) && fn(FLOORS[floor][y][x], x, y)) out.push({ floor, x, y });
    }
  }
  return out;
}

// 講師休息區裡可以站的格子
export const REST_TILES = tilesWhere(1, ch => ch === 'R');
// 2F 座位區的走道（第 1–5 列）
export const AISLE_TILES = tilesWhere(2, (ch, x, y) => y >= 1 && y <= 5);

export function createTeachers() {
  return TEACHERS.map((t, i) => ({ id: i + 1, name: t.name, look: t.look, capacity: C.studentsPerTeacher }));
}

// 一週的班表：roster[星期] = 老師 id 陣列。每天 3–4 位；上班天數盡量平均。
export function buildRoster(rng, teachers) {
  const days = new Map(teachers.map(t => [t.id, 0]));
  const roster = [];
  for (let wd = 0; wd < CONFIG.time.daysPerWeek; wd++) {
    const n = Math.min(teachers.length, randInt(rng, C.perDayMin, C.perDayMax));
    const order = shuffle(rng, teachers.map(t => t.id)).sort((a, b) => days.get(a) - days.get(b));
    const today = order.slice(0, n).sort((a, b) => a - b);
    for (const id of today) days.set(id, days.get(id) + 1);
    roster.push(today);
  }
  return roster;
}

export function teacherById(state, id) {
  return state.teachers.find(t => t.id === id);
}

// 一天的學生上限 = min(座位數, 當天上班老師的容量合計)。在場老師 = 當天上班的老師。
export function rosterCapacity(teachers, ids) {
  const cap = ids.reduce((sum, id) => sum + (teachers.find(t => t.id === id)?.capacity ?? 0), 0);
  return Math.min(CONFIG.seats, cap);
}

// 第 day 天、第 slot 堂最多幾位學生（用那一天的班表）。給加課、新生入會、調課用。
// 今天：扣掉請假的老師（T1），加上代課／教室長自己顧的加成。
// slot 目前不影響結果（每個時段的在場老師都一樣），保留參數讓之後可以按時段調整。
export function slotCapacity(state, day, slot) {
  let ids = state.roster[weekdayIndexOf(day)] ?? [];
  const t = state.today;
  if (t && t.day === day) {
    ids = ids.filter(id => !(t.absent ?? []).includes(id));
    const bonus = (t.capacityBonus ?? 0) + (t.slotBonus?.[slot] ?? 0); // 代課（整天）＋教室長自己顧（那一堂）
    return Math.max(0, Math.min(CONFIG.seats, rosterCapacity(state.teachers, ids) + bonus));
  }
  return rosterCapacity(state.teachers, ids);
}

// 今天在班（沒請假）的老師 id
export function presentTeachers(state) {
  const ids = state.roster[weekdayIndexOf(state.clock.day)] ?? [];
  return ids.filter(id => !(state.today?.absent ?? []).includes(id));
}

// 老師請假（T1）：從今天還沒開始的時段的派班中拿掉，換成其他在班的老師
export function removeFromStaff(state, teacherId, minute) {
  const present = presentTeachers(state);
  for (const s of SLOTS) {
    const list = state.today.staff[s.id];
    if (!list || !list.includes(teacherId) || minute >= s.end) continue;
    const rest = list.filter(id => id !== teacherId);
    const spare = present.filter(id => !rest.includes(id));
    if (spare.length) rest.push(spare[0]);
    state.today.staff[s.id] = rest.sort((a, b) => a - b);
  }
}

// 今天每個有學生的時段，派幾位老師上 2F：max(2, ceil(學生數 / 4))，最多就是當天上班的人數
export function planStaff(state, sessions) {
  const onDuty = state.roster[weekdayIndexOf(state.clock.day)];
  const staff = {};
  let turn = shuffle(state.rng.plan, [...onDuty]);
  for (const s of SLOTS) {
    const n = sessions.filter(x => x.slot === s.id).length;
    if (!n) continue;
    const want = Math.min(onDuty.length, Math.max(C.onFloorMin, Math.ceil(n / C.studentsPerTeacher)));
    staff[s.id] = turn.slice(0, want).sort((a, b) => a - b);
    turn = [...turn.slice(want), ...turn.slice(0, want)]; // 輪流
  }
  return staff;
}

// 上班的老師 14:00 在休息區（站的位置只是外觀，用 ambient 亂數）
export function spawnTeachers(state) {
  const onDuty = state.roster[weekdayIndexOf(state.clock.day)];
  // 盡量不站在彼此旁邊（隔一格以上），站不下才擠在一起
  let spots = [];
  let pool = [];
  for (let attempt = 0; attempt < 20 && spots.length < onDuty.length; attempt++) {
    pool = shuffle(state.rng.ambient, [...REST_TILES]);
    const picked = [];
    for (const t of pool) {
      if (picked.every(s => Math.abs(s.x - t.x) + Math.abs(s.y - t.y) >= 2)) picked.push(t);
    }
    if (picked.length > spots.length) spots = picked;
  }
  for (const t of pool) if (!spots.includes(t)) spots.push(t);
  return onDuty.map((id, i) => {
    const p = spots[i % spots.length];
    const n = createNpc({ id: `t${id}`, kind: 'teacher', ref: id, floor: p.floor, x: p.x, y: p.y });
    n.goal = 'rest';
    return n;
  });
}

// 這位老師現在應該在 2F 嗎？（被派到的時段開始前 10 分鐘到結束；連續兩個時段中間不下樓）
export function wantsUpstairs(staff, id, minute) {
  for (let i = 0; i < SLOTS.length; i++) {
    const s = SLOTS[i];
    if (!staff[s.id]?.includes(id)) continue;
    if (minute >= s.start - C.goUpBeforeMin && minute < s.end) return true;
    const next = SLOTS[i + 1];
    if (next && staff[next.id]?.includes(id) && minute >= s.end && minute < next.start) return true;
  }
  return false;
}

// 挑一個目的地：避開其他老師的目的地和它旁邊一格，免得兩個人疊在一起
function goTo(state, npc, tiles) {
  const others = state.npcs.filter(n => n !== npc && n.kind === 'teacher').map(n => n.path[n.path.length - 1] ?? n);
  const near = t => others.some(o => o.floor === t.floor && Math.abs(o.x - t.x) + Math.abs(o.y - t.y) <= 1);
  const free = tiles.filter(t => !near(t));
  setPath(npc, pick(state.rng.ambient, free.length ? free : tiles), TEACHER_PATH);
}

export function updateTeachers(state, minute, dm) {
  for (const npc of state.npcs) {
    if (npc.kind !== 'teacher' || npc.hold) continue; // hold：事件正在控制這位老師（T4 偷溜、T1 回家）
    const want = wantsUpstairs(state.today.staff, npc.ref, minute) ? 'floor2' : 'rest';
    if (npc.goal !== want) {
      npc.goal = want;
      npc.wait = 0;
      goTo(state, npc, want === 'floor2' ? AISLE_TILES : REST_TILES);
      continue;
    }
    if (isMoving(npc) || want !== 'floor2') continue;
    // 在 2F 走道停一下，再慢慢走到另一個位置
    npc.wait -= dm;
    if (npc.wait <= 0) {
      goTo(state, npc, AISLE_TILES);
      npc.wait = randInt(state.rng.ambient, C.wanderPauseMin, C.wanderPauseMax);
    }
  }
}
