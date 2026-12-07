// 每週目標、評分、評等、Game Over（設計文件 §8、§9、§12 goals）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advanceDay, stepGame, advanceGame } from '../src/core/state.js';
import {
  makeWeekGoals, goalProgress, evaluateWeek, weeklyPoints, computeScore, gradeOf, failStreak,
  finishGame, setTrashStatus, autoCompleteTrash, trashCount, TOTAL_WEEKS,
} from '../src/core/goals.js';
import { withdraw, enrolledCount } from '../src/core/students.js';
import { runUntil } from './helpers.js';

// 把遊戲直接跳到某天的 22:00（不跑模擬；只處理週次與目標）
function endDay(g) {
  runUntil(g, 23 * 60, { speed: 50 });
}

test('week 1 goals exist from 14:00 on day 1, with a 區管 inbox message', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  const goals = g.week.goals;
  assert.ok(goals);
  assert.ok([4, 5].includes(goals.interviews));
  assert.ok(['sessions', 'enrolled'].includes(goals.rotating));
  assert.equal(goals.sessions, 42);
  assert.equal(goals.enrolledGain, 1);
  assert.equal(goals.enrolledAtStart, 20);
  assert.equal(goals.trashTarget, 2);
  // 週目標是第一則（之後是第 1 天的加分任務，§9.1 的順序）
  assert.equal(g.inbox.filter(m => m.title.includes('週目標')).length, 1);
  assert.match(g.inbox[1].title, /加分任務/);
  assert.equal(g.inbox[0].from, '區管');
  assert.match(g.inbox[0].text, /面談家長/);
  assert.equal(g.inbox[0].day, 1);
  assert.equal(g.inbox[0].minute, 840);
});

test('weekly goals are deterministic per (seed, week) and both rotating goals and interview counts occur', () => {
  const a = createGame({ managerId: 'female', seed: 3 });
  const b = createGame({ managerId: 'male', seed: 3 });
  assert.deepEqual(a.week.goals, b.week.goals);
  const seen = { rot: new Set(), iv: new Set() };
  for (let seed = 1; seed <= 40; seed++) {
    const g = createGame({ managerId: 'female', seed });
    for (let w = 1; w <= 4; w++) {
      const x = makeWeekGoals(g, w);
      seen.rot.add(x.rotating);
      seen.iv.add(x.interviews);
    }
  }
  assert.deepEqual([...seen.rot].sort(), ['enrolled', 'sessions']);
  assert.deepEqual([...seen.iv].sort(), [4, 5]);
});

test('difficulty table: hard = 5 / 44 / +2, easy = 4 / 41 / +1', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  for (let w = 1; w <= 8; w++) {
    const h = makeWeekGoals(g, w, 'hard');
    assert.deepEqual([h.interviews, h.sessions, h.enrolledGain, h.difficulty], [5, 44, 2, 'hard']);
    const e = makeWeekGoals(g, w, 'easy');
    assert.deepEqual([e.interviews, e.sessions, e.enrolledGain, e.difficulty], [4, 41, 1, 'easy']);
  }
});

test('nextWeekDifficulty applies on the next Monday and resets to normal', () => {
  const g = createGame({ managerId: 'female', seed: 5 });
  g.nextWeekDifficulty = 'hard';
  for (let d = 1; d <= 5; d++) { endDay(g); advanceDay(g); }
  assert.equal(g.week.number, 2);
  assert.equal(g.week.goals.difficulty, 'hard');
  assert.equal(g.week.goals.interviews, 5);
  assert.equal(g.nextWeekDifficulty, 'normal');
  const weekly = g.inbox.filter(m => m.title.includes('週目標'));
  assert.equal(weekly.length, 2);
  assert.match(weekly[1].text, /加重/);
});

test('goalProgress tracks interviews, trash runs and the rotating goal live', () => {
  const g = createGame({ managerId: 'female', seed: 6 });
  g.week.goals.rotating = 'enrolled';
  let p = goalProgress(g);
  assert.deepEqual(p.map(x => x.id), ['interviews', 'trash', 'enrolled']);
  assert.ok(p.every(x => !x.met));
  g.week.interviewsDone = g.week.goals.interviews;
  setTrashStatus(g, 2, 'done', 1150);
  setTrashStatus(g, 4, 'auto');
  assert.equal(trashCount(g.week.goals), 2);
  withdraw(g, g.students[0]);
  p = goalProgress(g);
  assert.equal(p[0].met, true);
  assert.equal(p[1].met, true);
  assert.equal(p[2].value, -1);
  assert.equal(p[2].met, false);
  g.week.goals.rotating = 'sessions';
  g.week.sessionsAttended = 42;
  assert.equal(goalProgress(g)[2].met, true);
  setTrashStatus(g, 4, 'failed');
  assert.equal(goalProgress(g)[1].met, false);
});

test('weekly points: 3 → 10, 2 → 6, 1 → 3, 0 → 0', () => {
  assert.deepEqual([0, 1, 2, 3].map(weeklyPoints), [0, 3, 6, 10]);
});

test('Friday 22:00 evaluates the week once and stores history', () => {
  const g = createGame({ managerId: 'female', seed: 7 });
  // 隨機事件關掉：颱風（A7）停掉週五的話，週次會在停課快轉時就先結算（跟事件頻率有關，不是這裡要測的）
  for (let d = 1; d <= 4; d++) { g.events.noTriggers = true; endDay(g); advanceDay(g); }
  assert.equal(g.goalHistory.length, 0);
  g.events.noTriggers = true;
  g.week.interviewsDone = 9; // 面談達成；倒垃圾沒有人倒 → 失敗
  const ev = runUntil(g, 23 * 60, { speed: 50 });
  const w = ev.find(e => e.type === 'weekEvaluated');
  assert.ok(w);
  assert.equal(g.goalHistory.length, 1);
  const h = g.goalHistory[0];
  assert.equal(h.week, 1);
  assert.equal(h.goals[0].met, true);
  assert.equal(h.goals[1].met, false);
  assert.equal(h.points, weeklyPoints(h.count));
  assert.equal(evaluateWeek(g), h, 'evaluating again returns the same record');
  assert.equal(g.goalHistory.length, 1);
});

function rec(week, count) {
  return { week, count, failed: count <= 1, points: weeklyPoints(count) };
}

test('failStreak ignores week 1', () => {
  assert.equal(failStreak([rec(1, 0)]), 0);
  assert.equal(failStreak([rec(1, 0), rec(2, 1)]), 1);
  assert.equal(failStreak([rec(1, 3), rec(2, 0), rec(3, 1)]), 2);
  assert.equal(failStreak([rec(1, 0), rec(2, 0), rec(3, 2)]), 0);
});

// 用假的週評價：讓 evaluateWeek 看到指定的達成數
function forceWeek(g, week, count) {
  g.week.number = week;
  g.week.goals.rotating = 'sessions';
  g.week.interviewsDone = count >= 1 ? 99 : 0;
  g.week.goals.trash = {};
  if (count >= 2) { setTrashStatus(g, 2, 'done'); setTrashStatus(g, 4, 'done'); }
  g.week.sessionsAttended = count >= 3 ? 99 : 0;
  return evaluateWeek(g);
}

test('two consecutive failed weeks (2 and 3) → pending game over; advanceDay ends with grade D', () => {
  const g = createGame({ managerId: 'female', seed: 8 });
  assert.equal(forceWeek(g, 1, 0).gameOver, false);
  const w2 = forceWeek(g, 2, 1);
  assert.equal(w2.gameOver, false);
  assert.equal(w2.warning, true, 'warn: one more failed week ends the game');
  const w3 = forceWeek(g, 3, 0);
  assert.equal(w3.gameOver, true);
  assert.deepEqual(g.pendingGameOver, { reason: 'streak', week: 3 });
  endDay(g);
  advanceDay(g);
  assert.equal(g.finished, true);
  assert.equal(g.ending.kind, 'gameover');
  assert.equal(g.ending.reason, 'streak');
  assert.equal(g.ending.grade, 'D');
  assert.equal(g.pendingGameOver, null);
});

test('week 1 does not count: failing weeks 1 and 2 is not a game over', () => {
  const g = createGame({ managerId: 'female', seed: 8 });
  forceWeek(g, 1, 0);
  assert.equal(forceWeek(g, 2, 0).gameOver, false);
  assert.equal(g.pendingGameOver, null);
});

test('two goals met is not a failure', () => {
  const g = createGame({ managerId: 'female', seed: 8 });
  forceWeek(g, 1, 0);
  forceWeek(g, 2, 2);
  assert.equal(forceWeek(g, 3, 0).gameOver, false);
});

test('streak completing exactly at the end of week 4 → the normal graded ending', () => {
  const g = createGame({ managerId: 'female', seed: 8 });
  assert.equal(TOTAL_WEEKS, 4);
  forceWeek(g, 1, 3);
  forceWeek(g, 2, 3);
  const w3 = forceWeek(g, 3, 1);
  assert.equal(w3.warning, false, 'no warning: week 4 is the last week anyway');
  const w4 = forceWeek(g, 4, 0);
  assert.equal(w4.gameOver, false);
  assert.equal(g.pendingGameOver, null);
  g.clock.day = 20;
  endDay(g);
  advanceDay(g);
  assert.equal(g.ending.kind, 'graded');
  assert.notEqual(g.ending.reason, 'streak');
});

test('enrolled below 10 ends the game immediately, mid-day', () => {
  const g = createGame({ managerId: 'female', seed: 9 });
  runUntil(g, 15 * 60);
  for (const st of g.students.slice(0, 10)) withdraw(g, st);
  assert.equal(enrolledCount(g), 10);
  stepGame(g, 250, { speed: 4 });
  assert.equal(g.finished, false, '10 is still fine');
  withdraw(g, g.students[10]);
  const ev = stepGame(g, 250, { speed: 4 });
  assert.ok(ev.some(e => e.type === 'gameOver' && e.reason === 'enrolled'));
  assert.equal(g.finished, true);
  assert.equal(g.ending.kind, 'gameover');
  assert.equal(g.ending.grade, 'D');
  assert.equal(g.clock.ended, false);
  assert.deepEqual(stepGame(g, 250), [], 'nothing moves after the game is over');
});

test('score: weekly (max 40) + enrolments (6 each, max 30) + avg satisfaction × 0.3 + bonus fields', () => {
  const g = createGame({ managerId: 'female', seed: 10 });
  for (const s of g.students) s.satisfaction = 80;
  g.goalHistory = [rec(1, 3), rec(2, 2), rec(3, 1), rec(4, 0)];
  g.enrolledTotal = 2;
  let s = computeScore(g);
  assert.deepEqual([s.weekly, s.enrol, s.satisfaction, s.missions, s.comment, s.total], [19, 12, 24, 0, 0, 55]);
  g.goalHistory = [rec(1, 3), rec(2, 3), rec(3, 3), rec(4, 3), rec(5, 3)];
  g.enrolledTotal = 9;
  g.manager.status = 'left'; // 經理評語只有查完店才算（§9.2）
  g.bonus = { missions: 14, comment: -7 };
  s = computeScore(g);
  assert.equal(s.weekly, 40);
  assert.equal(s.enrol, 30);
  assert.equal(s.missions, 10);
  assert.equal(s.comment, -3);
  for (const st of g.students) st.satisfaction = 100;
  g.bonus = { missions: 10, comment: 3 };
  assert.equal(computeScore(g).total, 113, 'max is 113');
});

test('grade boundaries: 90/75/60/40', () => {
  const cases = [[113, 'S'], [90, 'S'], [89, 'A'], [75, 'A'], [74, 'B'], [60, 'B'], [59, 'C'], [40, 'C'], [39, 'D'], [0, 'D'], [-3, 'D']];
  for (const [t, gr] of cases) assert.equal(gradeOf(t), gr, `${t}`);
});

test('finishGame graded uses the score grade; game over is always D', () => {
  const g = createGame({ managerId: 'female', seed: 11 });
  for (const s of g.students) s.satisfaction = 100;
  g.goalHistory = [rec(1, 3), rec(2, 3), rec(3, 3), rec(4, 3)];
  g.enrolledTotal = 5;
  assert.equal(finishGame(g, 'graded').grade, 'S');
  assert.equal(g.ending.score.total, 100);
  assert.equal(finishGame(g, 'gameover', 'enrolled').grade, 'D');
});

test('autoCompleteTrash counts a typhoon trash day and removes the running task', () => {
  const g = createGame({ managerId: 'female', seed: 12 });
  assert.equal(autoCompleteTrash(g, 1), false, 'Monday is not a trash day');
  g.events.active.push({ id: 'x', defId: 'trashRun', bind: { day: 2 }, kind: 'task', deadlineAbs: 1e9, step: 'collect', flags: {} });
  assert.equal(autoCompleteTrash(g, 2), true);
  assert.equal(g.events.active.length, 0);
  assert.equal(g.week.goals.trash[2].status, 'auto');
  assert.equal(trashCount(g.week.goals), 1);
  setTrashStatus(g, 4, 'done');
  assert.equal(autoCompleteTrash(g, 4), false, 'already done stays done');
});

test('Friday 22:00 with enrolled < 10: the week is evaluated before the game over', () => {
  const g = createGame({ managerId: 'female', seed: 13 });
  for (let d = 1; d <= 4; d++) { endDay(g); advanceDay(g); }
  advanceGame(g, 21 * 60 + 55 - g.clock.minute);
  assert.equal(g.clock.minute, 21 * 60 + 55);
  // 最後 5 分鐘：在籍掉到 9 人（例如對話框的選項讓學生休會），下一步就是 22:00
  for (const st of g.students.filter(s => s.status === 'enrolled').slice(0, enrolledCount(g) - 9)) withdraw(g, st);
  const ev = advanceGame(g, 5);
  assert.equal(g.clock.ended, true);
  assert.equal(g.finished, true);
  assert.equal(g.ending.reason, 'enrolled');
  assert.ok(ev.some(e => e.type === 'gameOver'));
  assert.equal(g.goalHistory.length, 1, 'week 1 evaluated and in the stats');
  assert.equal(g.ending.score.weekly, g.goalHistory[0].points);
});
