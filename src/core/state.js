// 整個遊戲狀態：可以直接 JSON 序列化的純資料（沒有函式、DOM、performance.now 期限）。
// 動畫（玩家走路補間、跳字、提示）不在這裡，由 main.js 自己管理。
import { CONFIG } from '../data/config.js';
import { START } from '../data/maps.js';
import { createRng, deriveSeed } from './rng.js';
import { createClock, advanceMinutes, gameMinutesFor, nextDay, isLastDay, weekOf, weekdayIndexOf } from './clock.js';
import { stepNpc, retryPath } from './npc.js';
import { createStudents, buildSchedule, rebalanceSchedule, planDay, updateStudents, closeDay } from './students.js';
import { createTeachers, buildRoster, planStaff, spawnTeachers, updateTeachers } from './teachers.js';

export const SAVE_VERSION = 2;
// 一次最多推進幾個遊戲分鐘；大的 dt（高倍速）會切成好幾個小步，結果跟小步慢慢走一樣
export const MAX_SUBSTEP_MINUTES = 5;

function emptyStats() {
  return { attended: 0, changes: [], withdrawals: [], meetings: [] };
}

// 亂數分成兩條：
// - plan：排課、班表、每天的到班時間、（之後的）事件。每天開始時用 deriveSeed(seed, 'day', 第幾天) 重設，
//   所以某一天的計畫只看種子和天數，跟畫面更新頻率、之前用了多少亂數都無關。
// - ambient：只影響外觀的東西（老師站哪、走去哪、停多久）。會因畫面更新頻率而不同，沒關係。
export function createGame({ managerId, seed = 1 }) {
  const setup = createRng(deriveSeed(seed, 'setup'));
  const students = createStudents(setup);
  const teachers = createTeachers();
  const roster = buildRoster(createRng(deriveSeed(seed, 'roster', 1)), teachers);
  const schedule = buildSchedule(setup, students, teachers, roster);
  const rng = { plan: createRng(deriveSeed(seed, 'day', 1)), ambient: createRng(deriveSeed(seed, 'ambient')) };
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
  state.rng.plan = createRng(deriveSeed(state.seed, 'day', day));
  if (weekdayIndexOf(day) === 0 && day > 1) {
    state.week = { number: weekOf(day), sessionsAttended: 0 };
    state.roster = buildRoster(createRng(deriveSeed(state.seed, 'roster', weekOf(day))), state.teachers);
    rebalanceSchedule(state); // 新班表的容量可能變小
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
// dt 換算成遊戲分鐘後切成最多 MAX_SUBSTEP_MINUTES 的小步。
export function stepGame(state, dtMs, opts = {}) {
  const events = [];
  let remaining = gameMinutesFor(dtMs, opts);
  while (remaining > 1e-9 && !state.finished && !state.clock.ended) {
    const m = Math.min(MAX_SUBSTEP_MINUTES, remaining);
    remaining -= m;
    subStep(state, m, events);
  }
  return events;
}

function subStep(state, minutes, events) {
  const prev = state.clock.minute;
  events.push(...advanceMinutes(state.clock, minutes));
  const dm = state.clock.minute - prev;
  for (const n of state.npcs) {
    if (n.stuck) {
      retryPath(n);
      if (n.stuck && !n.stuckReported) {
        n.stuckReported = true;
        events.push({ type: 'npcStuck', id: n.id, target: n.target });
      }
    }
    stepNpc(n, dm, npcSpeed(n));
  }
  events.push(...updateStudents(state, state.clock.minute));
  updateTeachers(state, state.clock.minute, dm);
  if (state.clock.ended) {
    closeDay(state);
    state.npcs = [];
    state.today.ended = true;
  }
}

// 載入存檔或結算後：要顯示哪個擋住畫面的頁面（null = 繼續玩）
export function blockingScreen(state) {
  if (state.finished) return 'final';
  if (state.clock.ended) return 'summary';
  return null;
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
