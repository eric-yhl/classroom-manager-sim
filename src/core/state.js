// 整個遊戲狀態：可以直接 JSON 序列化的純資料（沒有函式、DOM、performance.now 期限）。
// 動畫（玩家走路補間、跳字、提示）不在這裡，由 main.js 自己管理。
import { CONFIG } from '../data/config.js';
import { START } from '../data/maps.js';
import { createRng, deriveSeed, chance } from './rng.js';
import { createClock, advanceMinutes, gameMinutesFor, nextDay, isLastDay, weekOf, weekdayIndexOf } from './clock.js';
import { stepNpc, retryPath } from './npc.js';
import { createStudents, buildSchedule, rebalanceSchedule, planDay, updateStudents, closeDay } from './students.js';
import { createTeachers, buildRoster, planStaff, spawnTeachers, updateTeachers } from './teachers.js';
import { createEventState, tickEvents, endDayEvents, dropEphemeral, createInstance } from './eventEngine.js';
import { updateVisitors, npcSpeed } from './visitors.js';
import { startWeekGoals, evaluateWeek, finishGame, gameOverReason, avgSatisfaction, autoCompleteTrash } from './goals.js';
import { createMissionState, issueMission, missionsTick } from './missions.js';
import { planManagerVisit, startManagerDay, managerTick } from './managerVisit.js';
import { missionById } from '../data/missions.js';
import {
  planCompetitor, assignSiblings, competitorDay, resetWeekStrikes, strikeState, nightly, updateFarewells, rateWeek,
} from './challenge.js';
import { evaluateBadges } from './achievements.js';

export const SAVE_VERSION = 8; // 8：Phase G（mode、strikes、competitor、followUps、farewells、withdrawLog、badges、兄弟姊妹）
// 一次最多推進幾個遊戲分鐘；大的 dt（高倍速）會切成好幾個小步，結果跟小步慢慢走一樣
export const MAX_SUBSTEP_MINUTES = 5;

function emptyStats() {
  return { attended: 0, changes: [], withdrawals: [], meetings: [], enrolled: [] };
}

// 亂數分成兩條：
// - plan：排課、班表、每天的到班時間、（之後的）事件。每天開始時用 deriveSeed(seed, 'day', 第幾天) 重設，
//   所以某一天的計畫只看種子和天數，跟畫面更新頻率、之前用了多少亂數都無關。
// - ambient：只影響外觀的東西（老師站哪、走去哪、停多久）。會因畫面更新頻率而不同，沒關係。
// mode：'normal'（普通）| 'hard'（困難），CONFIG.modes
export function createGame({ managerId, seed = 1, mode = 'normal' }) {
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
    mode: CONFIG.modes[mode] ? mode : 'normal',
    rng,
    clock: createClock(),
    player: { ...START, facing: 'down' },
    students,
    teachers,
    roster,
    schedule,
    week: newWeek(1),
    tasks: [],
    events: createEventState(),
    appointments: [], // 約好的家長面談 { id, studentId, taskId, day, minute, status }
    inspection: null, // A1：{ day, minute, flags { poster, trash, toilet }, status }
    inspections: [], // 訪查結果（Phase D 計分用）
    flags: {}, // 整局的旗標（G4 前任筆記 oldNotes）
    closedDays: [], // 颱風停課日（A7，§7.2）
    closedSessions: {}, // 停課日原本排的堂數 { [天]: 堂數 }（本週回數目標扣掉）
    timers: [], // 檢查點計時器（P6 家長聊完才走、A5 區管看完才走）
    enrolledTotal: 0, // 整局新入會人數
    goalHistory: [], // 每週評價 { week, goals, count, points, failed, streak }
    nextWeekDifficulty: 'normal', // A5／G8 事件設定下週難度（Phase F）
    inbox: [], // 區管的訊息（§9.1）
    inboxRead: 0, // 訊息匣已讀到第幾則
    bins: { trashWC: null, trash1F: null }, // 兩個垃圾桶最後清空的絕對分鐘（A1 訪查的垃圾旗標）
    bonus: { missions: 0, comment: 0, talks: 0 }, // 加分任務（最多 +10）、經理評語（−3..+3）、區管約談（≤ 0，Phase G）
    missions: createMissionState(), // 區管加分任務（§9.1）：抽過的、紀錄
    manager: planManagerVisit(seed), // 經理查店（§9.2）
    tally: {}, // 逾時、安撫、面談、入會、倒垃圾的紀錄（core/tally.js）
    pendingGameOver: null, // 週五結算時決定：按繼續後提早結束
    ending: null, // 結局 { kind, reason, grade, score, ... }
    interviewsTotal: 0,
    // ── Phase G ──
    strikes: null, // 區管記點 { week, points, earned, total, talks: [{ day, week, penalty }], talkPending, pendingTalks }（core/challenge.js）
    competitor: planCompetitor(seed), // 對面新開補習班 { day, until, status }
    followUps: [], // 客訴的追擊電話 { day, minute, studentId, from }
    farewells: [], // 剛休會、還沒在地圖上「收書包」走出去的學生 id
    withdrawLog: [], // 休會紀錄 { studentId, name, day, reason }
    badges: [], // 這一局達成的成就 { id, day }
    story: [], // 這局遇到的事 { day, defId, title, outcome }（eventEngine 記、core/story.js 挑）；舊存檔沒有 = 空的
    npcs: [],
    today: null,
    finished: false,
  };
  strikeState(state);
  assignSiblings(state);
  startDay(state);
  return state;
}

// 本週：回數、面談數（§6）、本週加課（S9、T1 調課）
function newWeek(number) {
  return { number, sessionsAttended: 0, interviewsDone: 0, extra: [] };
}

// 每天 14:00：（週一換新班表、本週回數歸零）排今天的課、老師到休息區、教室長回到櫃台
export function startDay(state) {
  const day = state.clock.day;
  state.rng.plan = createRng(deriveSeed(state.seed, 'day', day));
  if (weekdayIndexOf(day) === 0 && day > 1) {
    state.week = newWeek(weekOf(day));
    state.roster = buildRoster(createRng(deriveSeed(state.seed, 'roster', weekOf(day))), state.teachers);
    rebalanceSchedule(state); // 新班表的容量可能變小
  }
  if (weekdayIndexOf(day) === 0) {
    startWeekGoals(state); // 週一 14:00 區管的週目標（§8）
    resetWeekStrikes(state); // 區管記點每週歸零（Phase G）
  }
  // 颱風停課日（A7）：沒有學生、沒有老師、不算回數；倒垃圾日直接算完成（§7.2）。之後由 advanceDay 快轉到 22:00。
  const closed = (state.closedDays ?? []).includes(day);
  const sessions = planDay(state);
  state.today = {
    day, sessions, staff: {}, stats: emptyStats(), ended: false, closed,
    rainy: !closed && chance(createRng(deriveSeed(state.seed, 'rain', day)), CONFIG.specials.rainChance), // 雨天才會有 P10
    absent: [], capacityBonus: 0, flags: {}, uncovered: {}, // T1 請假、代課、A3 影印機壞了…
    avgStart: Math.round(avgSatisfaction(state) * 10) / 10, // 結算畫面的平均滿意度變化
  };
  state.today.staff = closed ? {} : planStaff(state, sessions);
  state.npcs = closed ? [] : spawnTeachers(state);
  state.player = newPlayer();
  state.timers = [];
  if (closed) autoCompleteTrash(state, day);
  // 訊息匣的順序：週目標 → 加分任務 → 經理查店（M11）→ 對面補習班
  beginMission(state);
  startManagerDay(state);
  competitorDay(state);
  // 區管約談（Phase G）：記滿點數之後的第一個上班日 14:00，區管到面談桌
  const strikes = strikeState(state);
  if (strikes.talkPending && !closed) {
    strikes.talkPending = false;
    strikes.pendingTalks = 0;
    createInstance(state, 'districtTalk', {}, { rng: createRng(deriveSeed(state.seed, 'talk', day)) });
  }
}

// 發一個加分任務（單數天 14:00；forcedId：測試／除錯直接指定），有動作的任務建立實例
export function beginMission(state, forcedId = null) {
  const rec = issueMission(state, forcedId);
  if (rec && missionById(rec.id)?.instance) rec.instId = createInstance(state, rec.id, {}, { deadlineAbs: rec.deadlineAbs }).id;
  return rec;
}

// busyUntil：選項的 costMinutes，教室長在原地處理到這個遊戲分鐘（§3），期間不能移動，時鐘照走
function newPlayer() {
  return { ...START, facing: 'down', busyUntil: null, busyFrom: null, busyLabel: null };
}

const CHECK = CONFIG.events.checkEveryMinutes;

// 推進遊戲：時鐘 → NPC 走路 → 學生／老師依時間表行動 → （檢查點上）事件。回傳事件給畫面（跳字、結算畫面）。
// dt 換算成遊戲分鐘後切成最多 MAX_SUBSTEP_MINUTES 的小步，而且小步不會跨過事件檢查點（每 5 遊戲分鐘），
// 所以事件的觸發、逾時永遠發生在同一個遊戲時間，跟畫面更新頻率無關。
// opts.onCheckpoint(state, minute)：測試用，在每個檢查點之後呼叫（機器人在決定性的時間點做選擇）。
export function stepGame(state, dtMs, opts = {}) {
  return advanceGame(state, gameMinutesFor(dtMs, opts), opts);
}

export function advanceGame(state, minutes, opts = {}) {
  const events = [];
  let remaining = minutes;
  while (remaining > 1e-9 && !state.finished && !state.clock.ended) {
    const now = state.clock.minute;
    const nextCheck = Math.floor(now / CHECK + 1e-9) * CHECK + CHECK;
    let m = Math.min(MAX_SUBSTEP_MINUTES, remaining, nextCheck - now);
    // 浮點誤差：剩一點點就直接對齊檢查點
    const atCheck = Math.abs(now + m - nextCheck) < 1e-6;
    if (atCheck) m = nextCheck - now;
    remaining -= m;
    subStep(state, m, events, atCheck ? nextCheck : null);
    if (atCheck && opts.onCheckpoint && !state.clock.ended) events.push(...(opts.onCheckpoint(state, nextCheck) ?? []));
  }
  return events;
}

function subStep(state, minutes, events, checkpoint) {
  const prev = state.clock.minute;
  events.push(...advanceMinutes(state.clock, minutes));
  if (checkpoint !== null) state.clock.minute = checkpoint; // 對齊（避免 1004.9999999）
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
  updateVisitors(state);
  events.push(...updateFarewells(state)); // 休會的學生收書包走出去（Phase G）
  if (checkpoint !== null) events.push(...tickEvents(state, checkpoint));
  if (state.clock.ended) {
    endDayEvents(state);
    closeDay(state);
    state.npcs = [];
    state.today.ended = true;
  }
  // 經理查店、加分任務的判定（檢查點上；22:00 在當天收尾之後，逾時都算進去了）
  if (checkpoint !== null) {
    events.push(...managerTick(state, checkpoint));
    events.push(...missionsTick(state));
  }
  // 週五 22:00：先評價這一週（就算同時提早結束，最後一週也算進統計）
  if (state.clock.ended && weekdayIndexOf(state.clock.day) === CONFIG.time.daysPerWeek - 1) {
    events.push({ type: 'weekEvaluated', record: rateWeek(state, evaluateWeek(state)) });
  }
  // 夜裡（Phase G）：對面補習班的額外下滑、低滿意度學生不續報。在經理、加分任務、週五評價「之後」：
  // 21:59 看到達成的目標，不會被半夜的流失改成失敗（週五晚上走的人算進下一週的起點）。最後一天不跑（nightly 自己擋）
  if (state.clock.ended) events.push(...nightly(state));
  // 在籍低於 10 人：隨時檢查，立刻提早結束（§9）
  const reason = gameOverReason(state);
  if (reason) {
    finishGame(state, 'gameover', reason);
    events.push({ type: 'gameOver', reason });
  }
  // 成就（Phase G）：檢查點、一天結束、遊戲結束時
  if (checkpoint !== null || state.clock.ended || state.finished) {
    for (const id of evaluateBadges(state)) events.push({ type: 'badge', id });
  }
}

// 載入存檔或結算後：要顯示哪個擋住畫面的頁面（null = 繼續玩）
export function blockingScreen(state) {
  if (state.finished) return 'final';
  if (state.clock.ended) return 'summary';
  return null;
}

// 結算畫面按「繼續」：進入下一天；週五結算決定提早結束 → Game Over；第 20 天之後正常結局
export function advanceDay(state) {
  if (!state.clock.ended || state.finished) return state;
  if (state.pendingGameOver) {
    finishGame(state, 'gameover', state.pendingGameOver.reason);
    evaluateBadges(state);
    return state;
  }
  if (isLastDay(state.clock)) {
    finishGame(state, 'graded');
    evaluateBadges(state); // 通關才拿得到的成就（main.js 從 state.badges 同步到 localStorage）
    return state;
  }
  nextDay(state.clock);
  startDay(state);
  // 颱風停課日：整天快轉（所有檢查點照跑：22:00 的經理預告、加分任務判定、週五評價），直接顯示結算
  if (state.today.closed) advanceGame(state, CONFIG.time.dayEnd - CONFIG.time.dayStart + 1);
  return state;
}

export function serialize(state) {
  return JSON.stringify(state);
}

export function deserialize(text) {
  const s = JSON.parse(text);
  if (!s || s.version !== SAVE_VERSION) throw new Error('unsupported save version');
  dropEphemeral(s); // 玩家自己開到一半的預約（對話框）不存
  delete s.daily; // 已經拿掉的每日挑戰（2026-12-10 那一版的存檔）：當一般的局
  if (!Array.isArray(s.story)) s.story = []; // 舊存檔沒有「這局遇到的事」
  return s;
}
