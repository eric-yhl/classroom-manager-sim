// 每週目標、倒垃圾紀錄、評分、評等、結局與提早 Game Over（設計文件 §8、§9）。
// 純邏輯，不碰 DOM，也不 import eventEngine（eventEngine 反過來用這裡的倒垃圾紀錄）。
import { CONFIG } from '../data/config.js';
import { createRng, deriveSeed, pick } from './rng.js';
import { weekOf, weekdayIndexOf } from './clock.js';
import { enrolledCount } from './students.js';

const G = CONFIG.goals;
const S = CONFIG.score;
const T = CONFIG.time;
export const TOTAL_WEEKS = Math.ceil(T.totalDays / T.daysPerWeek);
export const DIFFICULTIES = Object.keys(G.difficulty);

export const GOAL_LABELS = { interviews: '面談家長', trash: '倒垃圾', sessions: '本週回數', enrolled: '在籍人數' };
export const DIFFICULTY_LABELS = { normal: '一般', hard: '變難', easy: '變簡單' };

// ───────── 週目標 ─────────

// 這一週的目標（只看種子、週數、難度 → 決定性；不消耗當天的 rng.plan）
export function makeWeekGoals(state, weekNumber, difficulty = 'normal') {
  const d = G.difficulty[difficulty] ?? G.difficulty.normal;
  const rng = createRng(deriveSeed(state.seed, 'goals', weekNumber));
  const interviews = pick(rng, d.interviews);
  const rotating = pick(rng, G.rotating);
  return {
    difficulty: G.difficulty[difficulty] ? difficulty : 'normal',
    interviews,
    rotating,
    sessions: d.sessions,
    enrolledGain: d.enrolledGain,
    enrolledAtStart: enrolledCount(state),
    trashTarget: G.trashTarget,
    trash: {}, // { [day]: { status: 'pending'|'done'|'failed'|'auto', minute } }
  };
}

// 週一 14:00：套用下週難度（事件可以設定 state.nextWeekDifficulty），產生目標，區管的訊息進訊息匣
export function startWeekGoals(state) {
  const week = state.week.number;
  const goals = makeWeekGoals(state, week, state.nextWeekDifficulty ?? 'normal');
  state.week.goals = goals;
  state.nextWeekDifficulty = 'normal';
  const closed = closedSessionsInWeek(state, week);
  const rot = goals.rotating === 'sessions'
    ? `本週回數 ≥ ${goals.sessions - closed}${closed ? `（${goals.sessions} − 颱風停課 ${closed} 堂）` : ''}`
    : `在籍人數比週一多 ${goals.enrolledGain} 人（目前 ${goals.enrolledAtStart} 人）`;
  const note = goals.difficulty === 'hard' ? '\n（上週巡店的表現……這週目標加重。）'
    : goals.difficulty === 'easy' ? '\n（上週表現不錯，這週目標放寬一點。）' : '';
  pushInbox(state, {
    from: '區管', title: `第${week}週目標`,
    text: `教室長辛苦了，本週目標：\n① 面談家長 ${goals.interviews} 位\n② 倒垃圾 ${goals.trashTarget} 次（週二、週四 19:00，19:30 前拿到門口）\n③ ${rot}${note}`,
  });
  return goals;
}

export function pushInbox(state, { from, title, text }) {
  state.inbox ??= [];
  const msg = { id: `m${state.inbox.length + 1}`, day: state.clock.day, minute: Math.floor(state.clock.minute), from, title, text };
  state.inbox.push(msg);
  return msg;
}

// 颱風停課（A7）：這一週停課那幾天原本排的堂數（宣布停課時記在 state.closedSessions）→ 從本週回數目標扣掉
export function closedSessionsInWeek(state, week = state.week.number) {
  const from = (week - 1) * T.daysPerWeek + 1;
  const to = week * T.daysPerWeek;
  return Object.entries(state.closedSessions ?? {})
    .filter(([d]) => Number(d) >= from && Number(d) <= to)
    .reduce((a, [, n]) => a + n, 0);
}

export const isTrashDay = day => G.trashWeekdays.includes(weekdayIndexOf(day));

export function trashCount(goals) {
  return Object.values(goals?.trash ?? {}).filter(r => r.status === 'done' || r.status === 'auto').length;
}

// 三項目標的進度（HUD、結算、評價共用）
export function goalProgress(state) {
  const g = state.week.goals;
  if (!g) return [];
  const list = [
    { id: 'interviews', label: GOAL_LABELS.interviews, value: state.week.interviewsDone, target: g.interviews, unit: '位' },
    { id: 'trash', label: GOAL_LABELS.trash, value: trashCount(g), target: g.trashTarget, unit: '次' },
  ];
  if (g.rotating === 'sessions') {
    const closed = closedSessionsInWeek(state);
    list.push({ id: 'sessions', label: GOAL_LABELS.sessions, value: state.week.sessionsAttended, target: Math.max(0, g.sessions - closed), unit: '', closed });
  } else {
    const gain = enrolledCount(state) - g.enrolledAtStart;
    list.push({ id: 'enrolled', label: GOAL_LABELS.enrolled, value: gain, target: g.enrolledGain, unit: '人', signed: true });
  }
  for (const x of list) x.met = x.value >= x.target;
  return list;
}

export const weeklyPoints = count => G.weeklyPoints[Math.max(0, Math.min(3, count))];
export const isFailedCount = count => count <= G.failedAtMost;

// 連續失敗週數（從最後一週往回數；第 1 週不算）
export function failStreak(history) {
  let n = 0;
  for (let i = history.length - 1; i >= 0; i--) {
    const h = history[i];
    if (h.week < 2 || !h.failed) break;
    n += 1;
  }
  return n;
}

// 週五 22:00：這週的評價。連續失敗達標（而且不是最後一週）→ 記下 pendingGameOver，按繼續後結束
export function evaluateWeek(state) {
  const week = state.week.number;
  state.goalHistory ??= [];
  if (state.goalHistory.some(h => h.week === week)) return state.goalHistory.find(h => h.week === week);
  const progress = goalProgress(state);
  const count = progress.filter(p => p.met).length;
  const rec = {
    week,
    goals: progress.map(p => ({ id: p.id, value: p.value, target: p.target, met: p.met })),
    count,
    points: weeklyPoints(count),
    failed: isFailedCount(count),
    difficulty: state.week.goals?.difficulty ?? 'normal',
  };
  state.goalHistory.push(rec);
  const streak = failStreak(state.goalHistory);
  const last = week >= TOTAL_WEEKS;
  rec.streak = streak;
  rec.gameOver = !last && streak >= CONFIG.gameOver.failStreak;
  // 再失敗一週就提早結束（下一週不是最後一週才會；最後一週剛好成立時走正常結局）
  rec.warning = !rec.gameOver && streak === CONFIG.gameOver.failStreak - 1 && streak > 0 && week + 1 < TOTAL_WEEKS;
  if (rec.gameOver) state.pendingGameOver = { reason: 'streak', week };
  return rec;
}

// ───────── 評分（§9）─────────

export function avgSatisfaction(state) {
  const list = state.students.filter(s => s.status === 'enrolled');
  return list.length ? list.reduce((a, s) => a + s.satisfaction, 0) / list.length : 0;
}

export function computeScore(state) {
  const weekly = Math.min(40, (state.goalHistory ?? []).reduce((a, h) => a + h.points, 0));
  const newStudents = state.enrolledTotal ?? 0;
  const enrol = Math.min(S.enrolMax, newStudents * S.perEnrol);
  const avg = avgSatisfaction(state);
  const satisfaction = Math.min(30, Math.round(avg * S.satisfactionWeight));
  const missions = Math.max(0, Math.min(S.missionsMax, state.bonus?.missions ?? 0));
  const comment = commentScore(state);
  // 區管約談（Phase G）：每次 −modes.talkPenalty，最多扣到 −talkPenaltyMax
  const tm = (CONFIG.modes[state.mode] ?? CONFIG.modes.normal).talkPenaltyMax ?? Infinity;
  const talks = Math.max(-tm, Math.min(0, state.bonus?.talks ?? 0));
  return { weekly, enrol, newStudents, avg: Math.round(avg), satisfaction, missions, comment, talks, total: Math.max(0, weekly + enrol + satisfaction + missions + comment + talks) };
}

// 經理評語：經理查完店離開（status 'left'）才算；沒來、還沒來、來到一半遊戲就結束 → 0
export function commentScore(state) {
  if (state.manager && state.manager.status !== 'left') return 0;
  return Math.max(S.commentMin, Math.min(S.commentMax, state.bonus?.comment ?? 0));
}

export function gradeOf(total) {
  for (const [g, min] of S.grades) if (total >= min) return g;
  return 'D';
}

// ───────── 結束 ─────────

export function gameOverReason(state) {
  if (enrolledCount(state) < CONFIG.gameOver.minEnrolled) return 'enrolled';
  return null;
}

export const GAME_OVER_TEXT = {
  enrolled: `在籍人數掉到 ${CONFIG.gameOver.minEnrolled} 人以下`,
  streak: `連續 ${CONFIG.gameOver.failStreak} 週沒有達成每週目標`,
};

// kind：'graded'（正常結局）| 'gameover'（提早結束，評等固定 D）
export function finishGame(state, kind, reason = null) {
  const score = computeScore(state);
  state.ending = {
    kind,
    reason,
    grade: kind === 'gameover' ? 'D' : gradeOf(score.total),
    score,
    day: state.clock.day,
    week: weekOf(state.clock.day),
    enrolled: enrolledCount(state),
    interviewsTotal: state.interviewsTotal ?? 0,
    mode: state.mode ?? 'normal',
  };
  state.pendingGameOver = null;
  state.finished = true;
  return state.ending;
}

// ───────── 倒垃圾（§8）─────────

export function trashRecord(state, day = state.clock.day) {
  return state.week.goals?.trash?.[day] ?? null;
}

export function setTrashStatus(state, day, status, minute = null) {
  const g = state.week.goals;
  if (!g) return;
  g.trash[day] = { status, minute: minute == null ? null : Math.floor(minute) };
}

// 颱風停課日（A7，Phase F）：那天的倒垃圾直接算完成；進行中的任務收掉
export function autoCompleteTrash(state, day = state.clock.day) {
  if (!isTrashDay(day)) return false;
  const rec = trashRecord(state, day);
  if (rec && (rec.status === 'done' || rec.status === 'failed')) return false;
  setTrashStatus(state, day, 'auto');
  state.events.active = state.events.active.filter(i => !(i.defId === 'trashRun' && i.bind.day === day));
  return true;
}
