// 整個遊戲狀態：可以直接 JSON 序列化的純資料（沒有函式、DOM、performance.now 期限）。
// 動畫（玩家走路補間、跳字、提示）不在這裡，由 main.js 自己管理。
import { CONFIG } from '../data/config.js';
import { START } from '../data/maps.js';
import { createRng } from './rng.js';
import { createClock, advanceClock, nextDay, isLastDay, weekOf, weekdayIndexOf } from './clock.js';
import { stepNpc } from './npc.js';
import { createStudents, buildSchedule, planDay, updateStudents, closeDay } from './students.js';
import { createTeachers, buildRoster, planStaff, spawnTeachers, updateTeachers } from './teachers.js';

export const SAVE_VERSION = 1;

function emptyStats() {
  return { attended: 0, changes: [], withdrawals: [], meetings: [] };
}

export function createGame({ managerId, seed = 1 }) {
  const rng = createRng(seed);
  const students = createStudents(rng);
  const teachers = createTeachers();
  const roster = buildRoster(rng, teachers);
  const schedule = buildSchedule(rng, students, teachers, roster);
  const state = {
    version: SAVE_VERSION,
    managerId,
    seed,
    rng,
    clock: createClock(),
    player: { ...START, facing: 'down' },
    students,
    teachers,
    roster,
    schedule,
    week: { number: 1, sessionsAttended: 0 },
    tasks: [],
    npcs: [],
    today: null,
    finished: false,
  };
  startDay(state);
  return state;
}

// 每天 14:00：（週一換新班表、本週回數歸零）排今天的課、老師到休息區、教室長回到櫃台
export function startDay(state) {
  const day = state.clock.day;
  if (weekdayIndexOf(day) === 0 && day > 1) {
    state.week = { number: weekOf(day), sessionsAttended: 0 };
    state.roster = buildRoster(state.rng, state.teachers);
  }
  const sessions = planDay(state);
  state.today = { day, sessions, staff: {}, stats: emptyStats(), ended: false };
  state.today.staff = planStaff(state, sessions);
  state.npcs = spawnTeachers(state);
  state.player = { ...START, facing: 'down' };
}

function npcSpeed(npc) {
  return npc.kind === 'teacher' ? CONFIG.teachers.tilesPerGameMinute : CONFIG.students.tilesPerGameMinute;
}

// 推進遊戲：時鐘 → NPC 走路 → 學生／老師依時間表行動。回傳事件給畫面（跳字、結算畫面）。
export function stepGame(state, dtMs, opts = {}) {
  if (state.finished || state.clock.ended) return [];
  const prev = state.clock.minute;
  const events = advanceClock(state.clock, dtMs, opts);
  const dm = state.clock.minute - prev;
  for (const n of state.npcs) stepNpc(n, dm, npcSpeed(n));
  events.push(...updateStudents(state, state.clock.minute));
  updateTeachers(state, state.clock.minute, dm);
  if (state.clock.ended) {
    closeDay(state);
    state.npcs = [];
    state.today.ended = true;
  }
  return events;
}

// 結算畫面按「繼續」：進入下一天；第 20 天之後遊戲結束
export function advanceDay(state) {
  if (!state.clock.ended) return state;
  if (isLastDay(state.clock)) {
    state.finished = true;
    return state;
  }
  nextDay(state.clock);
  startDay(state);
  return state;
}

export function serialize(state) {
  return JSON.stringify(state);
}

export function deserialize(text) {
  const s = JSON.parse(text);
  if (!s || s.version !== SAVE_VERSION) throw new Error('unsupported save version');
  return s;
}
