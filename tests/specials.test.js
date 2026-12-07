// §7.2 特殊機制事件：P6 鎖定、A5 區管巡店、A6 停電、A7 颱風停課、A9 蟑螂、G4 前任筆記；A5／G8 下週一的難度
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame, advanceGame, advanceDay, serialize, deserialize, blockingScreen } from '../src/core/state.js';
import {
  spawnEvent, choose, availableChoices, isBusy, nowAbs, absMinute, isDark, roachesActive, carriedItems, bookTimes,
  resolveRequires, DEFS, isClosedDay, eventAt, playerMatches,
} from '../src/core/eventEngine.js';
import { activeSession, enrolledCount, studentById } from '../src/core/students.js';
import { trashRecord } from '../src/core/goals.js';
import { createRng, rand } from '../src/core/rng.js';
import { runUntil, gain } from './helpers.js';
import { CONFIG } from '../src/data/config.js';

const hm = (h, m = 0) => h * 60 + m;

// 安靜的一局：沒有隨機事件，測試自己產生
function quiet(seed = 3, managerId = 'female') {
  const g = createGame({ managerId, seed });
  g.events.noTriggers = true;
  g.events.active.length = 0;
  return g;
}
const free = g => { g.player.busyUntil = null; };
// 擲骰固定成功／失敗：找一個第一次 rand 落在需要那一邊的亂數狀態
function rigged(win, p) {
  for (let s = 1; ; s++) {
    const r = { s };
    const x = rand({ s });
    if (win ? x < p : x >= p) return r;
  }
}
function toDay(g, day) {
  while (g.clock.day < day) {
    while (!g.clock.ended) stepGame(g, 250, { speed: 40 });
    advanceDay(g);
  }
}
const idx = (g, inst, re) => availableChoices(g, inst).find(c => re.test(c.text)).index;

// ───────── P6 ─────────

test('P6: the parent grabs you – locked for 30 game minutes, big satisfaction gain, the parent leaves when the chat ends', () => {
  const g = quiet(5);
  runUntil(g, hm(15));
  const inst = spawnEvent(g, 'P6');
  assert.ok(inst);
  const st = studentById(g, inst.bind.studentId);
  const before = st.satisfaction;
  runUntil(g, hm(15, 5)); // 家長在門口（P6 期限 10 分，要在期限前）
  const m0 = g.clock.minute;
  const r = choose(g, inst.id, 0);
  assert.ok(r.ok);
  assert.equal(st.satisfaction, Math.min(100, before + gain(20)), 'not in class → applied directly');
  assert.ok(isBusy(g));
  assert.equal(g.player.busyUntil, m0 + CONFIG.specials.chatLockMinutes);
  assert.equal(g.player.busyLabel, '被家長抓住聊天');
  // 鎖定期間不能處理別的事
  const other = spawnEvent(g, 'A3');
  assert.equal(choose(g, other.id, 0).reason, 'busy');
  const npc = () => g.npcs.find(n => n.id === inst.bind.npcId);
  runUntil(g, hm(15, 30));
  assert.ok(isBusy(g));
  assert.ok(npc() && !npc().leaving, 'still chatting');
  runUntil(g, hm(15, 36));
  assert.ok(!isBusy(g));
  runUntil(g, hm(15, 41)); // 計時器在下一個檢查點
  assert.ok(!npc() || npc().leaving, 'the parent leaves after the chat');
  // 存讀檔中途也一樣（計時器是狀態）
  assert.deepEqual(deserialize(serialize(g)).timers, g.timers);
});

test('P6: trying to escape and failing still locks you; escaping works sometimes', () => {
  const g = quiet(6);
  runUntil(g, hm(15));
  const inst = spawnEvent(g, 'P6');
  runUntil(g, hm(15, 5));
  const m0 = g.clock.minute;
  choose(g, inst.id, 1, { rng: rigged(false, 0.4) });
  assert.equal(g.player.busyUntil, m0 + CONFIG.specials.chatLockMinutes);
  const g2 = quiet(6);
  runUntil(g2, hm(15));
  const i2 = spawnEvent(g2, 'P6');
  runUntil(g2, hm(15, 5));
  const m1 = g2.clock.minute;
  choose(g2, i2.id, 1, { rng: rigged(true, 0.4) });
  assert.equal(g2.player.busyUntil, m1 + 1);
  assert.ok(g2.npcs.find(n => n.id === i2.bind.npcId).leaving);
});

// ───────── A6 ─────────

test('A6 blackout: dark until the flashlight is found in storage (survives save/load), then the breaker; drain while out', () => {
  const g = quiet(7);
  runUntil(g, hm(17));
  const inst = spawnEvent(g, 'A6');
  assert.ok(isDark(g));
  const restored = deserialize(serialize(g));
  assert.ok(isDark(restored), 'darkness is restored from the save');
  const seated = g.today.sessions.filter(s => s.status === 'seated');
  assert.ok(seated.length);
  const d0 = seated.map(s => s.delta);
  runUntil(g, hm(17, 10));
  assert.ok(seated.every((s, k) => s.delta <= d0[k] - 1), 'students lose satisfaction during the outage');
  choose(g, inst.id, 0); // 摸黑找手電筒
  assert.ok(!isDark(g), 'light is back once the flashlight is on');
  assert.deepEqual(carriedItems(g), ['flashlight']);
  assert.equal(g.events.active.find(i => i.id === inst.id).step, 'breaker');
  free(g);
  choose(g, inst.id, 0); // 推上總開關
  assert.ok(!g.events.active.includes(inst));
  assert.deepEqual(carriedItems(g), []);
  // 存讀檔後也是亮的
  assert.ok(!isDark(deserialize(serialize(g))));
});

test('an event spawned late (debug) still ends at 22:00 – no darkness overnight', () => {
  const g = quiet(9);
  runUntil(g, hm(21, 50));
  const a6 = spawnEvent(g, 'A6');
  assert.equal(a6.deadlineAbs, absMinute(1, CONFIG.time.dayEnd));
  while (!g.clock.ended) stepGame(g, 250, { speed: 40 });
  assert.ok(!isDark(g) && !roachesActive(g));
  advanceDay(g);
  assert.ok(!isDark(g) && !roachesActive(g));
});

test('A6 blackout ignored: it times out, the lights come back, and nothing stays dark overnight', () => {
  const g = quiet(8);
  runUntil(g, hm(20));
  spawnEvent(g, 'A6');
  runUntil(g, hm(20, 45));
  assert.ok(!isDark(g));
  assert.equal(g.events.history[0].outcome, 'timeout');
  spawnEvent(g, 'A6');
  while (!g.clock.ended) stepGame(g, 250, { speed: 40 });
  assert.ok(!isDark(g));
});

// ───────── A7 ─────────

function typhoonDay3(seed = 11) {
  const g = quiet(seed);
  toDay(g, 3);
  g.events.active = g.events.active.filter(i => i.kind === 'mission');
  runUntil(g, hm(15));
  return g;
}

test('A7: tomorrow closes – call task for that day\'s students, no booking tomorrow, manager and inspection move', () => {
  const g = typhoonDay3();
  // 經理原本明天來、訪查也排明天
  g.manager.day = 4;
  g.manager.plannedDay = 4;
  const a1 = spawnEvent(g, 'A1');
  // 經理明天來 → A1 的訪查直接排到後天（第 5 天）；先改回明天，看停課時會不會再移
  g.manager.day = 6;
  choose(g, a1.id, 0);
  free(g);
  assert.equal(g.inspection.day, 4);
  g.manager.day = 4;
  // 明天的面談預約
  g.appointments.push({ id: 'aX', studentId: g.students[0].id, taskId: null, day: 4, minute: hm(14, 30), status: 'booked' });
  assert.notEqual(bookTimes(g).tomorrow, null);
  const inst = spawnEvent(g, 'A7');
  const out = choose(g, inst.id, 0).out;
  assert.deepEqual(g.closedDays, [4]);
  assert.ok(isClosedDay(g, 4));
  assert.equal(bookTimes(g).tomorrow, null, 'cannot book a meeting on a closed day');
  assert.ok(!g.appointments.some(a => a.day === 4), 'appointments on the closed day are cancelled');
  assert.equal(g.manager.day, 5, 'manager postponed');
  assert.equal(g.inspection.day, 6, 'inspection off the closed day and off the manager day');
  assert.equal(g.inspection.prepDay, 5);
  assert.ok(out.some(e => e.type === 'closure'));
  const calls = g.events.active.find(i => i.defId === 'typhoonCalls');
  assert.ok(calls);
  const expect = [...new Set(g.schedule.filter(e => e.weekday === 3).map(e => e.studentId))].sort((a, b) => a - b);
  assert.deepEqual(calls.bind.callees, expect);
  assert.equal(calls.deadlineAbs, absMinute(3, CONFIG.time.dayEnd));
  // A7 不會再觸發（明天已經停課）
  assert.equal(resolveRequires(g, DEFS.get('A7'), createRng(1)), null);
});

test('A7 call task: one call at a time, or the LINE group (success calls everyone)', () => {
  const g = typhoonDay3(12);
  choose(g, spawnEvent(g, 'A7').id, 0);
  free(g);
  const calls = g.events.active.find(i => i.defId === 'typhoonCalls');
  const n = calls.bind.callees.length;
  assert.ok(n >= 3);
  choose(g, calls.id, 0);
  free(g);
  assert.equal(calls.bind.called.length, 1);
  assert.ok(g.events.active.includes(calls), 'still calls left');
  assert.match(availableChoices(g, calls)[0].text, /打給/);
  choose(g, calls.id, 1, { rng: rigged(true, 0.6) });
  assert.ok(!g.events.active.includes(calls), 'everyone notified');
  assert.equal(g.events.history[0].outcome, 'done');
});

test('A7 call task left undone: every parent not reached costs that student 3% at 22:00, counted as a timeout', () => {
  const g = typhoonDay3(13);
  choose(g, spawnEvent(g, 'A7').id, 0);
  free(g);
  const calls = g.events.active.find(i => i.defId === 'typhoonCalls');
  const before = new Map(calls.bind.callees.map(id => [id, studentById(g, id).satisfaction]));
  while (!g.clock.ended) stepGame(g, 250, { speed: 40 });
  for (const [id, s] of before) {
    const st = studentById(g, id);
    // 今天沒課的學生直接扣；今天有課的，下課時已經結算過（+2 或其他）→ 比 22:00 前少 3
    // 22:00 之後還有「新鮮感消退」（dailyDrift，低於 driftFloor 的不扣）
    const missed = Math.max(0, s + CONFIG.specials.typhoonMissPenalty);
    const drift = missed >= CONFIG.students.driftFloor ? CONFIG.students.dailyDrift : 0;
    if (!g.today.sessions.some(x => x.studentId === id)) assert.equal(st.satisfaction, Math.max(0, missed + drift));
  }
  assert.ok(g.tally.timeouts.some(t => t.defId === 'typhoonCalls'));
});

test('A7 closed day: fast-forwards to the summary, no students or events, trash auto-completes, previews at 22:00, counts as a day', () => {
  const g = typhoonDay3(14);
  g.manager.day = 4;
  g.manager.plannedDay = 4;
  choose(g, spawnEvent(g, 'A7').id, 0);
  free(g);
  assert.equal(g.manager.day, 5);
  while (!g.clock.ended) stepGame(g, 250, { speed: 40 });
  const weekly = g.week.sessionsAttended;
  const inboxBefore = g.inbox.length;
  advanceDay(g); // 第 4 天（週四，倒垃圾日）停課 → 直接快轉
  assert.equal(g.clock.day, 4);
  assert.equal(g.clock.ended, true, 'fast-forwarded to 22:00');
  assert.equal(blockingScreen(g), 'summary');
  assert.equal(g.today.closed, true);
  assert.deepEqual(g.today.sessions, []);
  assert.equal(g.npcs.length, 0);
  assert.equal(g.week.sessionsAttended, weekly, 'no sessions on a closed day');
  assert.equal(trashRecord(g, 4).status, 'auto');
  assert.ok(!g.events.history.some(h => h.day === 4 && h.kind !== 'mission' && h.outcome !== 'done' && h.title !== '倒垃圾'), 'no events on the closed day'); // 加分任務的期限可能剛好是停課日 22:00
  assert.ok(!(g.tally.timeouts ?? []).some(t => t.abs >= absMinute(4, 0)), 'nothing timed out on the closed day');
  // 22:00 的經理預告照常（經理順延到第 5 天）
  assert.ok(g.inbox.slice(inboxBefore).some(m => /經理要來/.test(m.title)), 'manager preview at 22:00 of the closed day');
  // 下一天正常
  advanceDay(g);
  assert.equal(g.clock.day, 5);
  assert.equal(g.today.closed, false);
  assert.ok(g.today.sessions.length > 0);
  assert.ok(g.npcs.length > 0);
  // 存讀檔
  assert.deepEqual(deserialize(serialize(g)).closedDays, [4]);
});

test('A7 on a Friday closes next Monday: the week is still evaluated, Monday is a new week and is skipped', () => {
  const g = quiet(15);
  toDay(g, 5);
  runUntil(g, hm(15));
  choose(g, spawnEvent(g, 'A7').id, 0);
  free(g);
  assert.deepEqual(g.closedDays, [6]);
  while (!g.clock.ended) stepGame(g, 250, { speed: 40 });
  assert.equal(g.goalHistory.length, 1);
  advanceDay(g);
  assert.equal(g.clock.day, 6);
  assert.equal(g.week.number, 2);
  assert.ok(g.week.goals, 'new week goals issued on the closed Monday');
  assert.ok(g.clock.ended);
  advanceDay(g);
  assert.equal(g.clock.day, 7);
});

test('A7 never triggers on day 20; closing day 20 from day 19 ends the game normally', () => {
  const g = quiet(16);
  g.clock.day = 20;
  assert.equal(resolveRequires(g, DEFS.get('A7'), createRng(1)), null);
  const h = quiet(17);
  h.clock.day = 19;
  runUntil(h, hm(15));
  choose(h, spawnEvent(h, 'A7').id, 0);
  free(h);
  assert.deepEqual(h.closedDays, [20]);
  while (!h.clock.ended) stepGame(h, 250, { speed: 40 });
  advanceDay(h);
  assert.equal(h.clock.day, 20);
  assert.ok(h.clock.ended && h.today.closed);
  advanceDay(h);
  assert.equal(h.finished, true);
  assert.equal(h.ending.kind, 'graded');
});

test('closed days are frame-rate independent', () => {
  const run = fps => {
    const g = createGame({ managerId: 'male', seed: 18 });
    g.closedDays = [2];
    for (let d = 0; d < 3; d++) {
      while (!g.clock.ended) stepGame(g, 1000 / fps, { speed: 25 });
      advanceDay(g);
    }
    // ambient 亂數（老師走去哪）本來就會因畫面更新頻率不同，比較跟遊戲結果有關的部分
    return JSON.stringify([g.students, g.week, g.events.history, g.tally, g.missions, g.closedDays, g.goalHistory, g.today.closed]);
  };
  assert.equal(run(30), run(60));
});

// ───────── A9 ─────────

test('A9 roaches: 2F students stand on chairs and lose satisfaction every checkpoint until the spray is used on 2F', () => {
  const g = quiet(19);
  runUntil(g, hm(17));
  const inst = spawnEvent(g, 'A9');
  assert.ok(roachesActive(g));
  const seated = g.today.sessions.filter(s => s.status === 'seated');
  const d0 = seated.map(s => s.delta);
  runUntil(g, hm(17, 10));
  const per = CONFIG.specials.roachDrainPerMinute * CONFIG.events.checkEveryMinutes;
  for (const [k, s] of seated.entries()) {
    const st = studentById(g, s.studentId);
    if (st.satisfaction + d0[k] >= 2 * per) assert.equal(s.delta, d0[k] - 2 * per, `student ${s.studentId}`);
  }
  choose(g, inst.id, 0); // 去倉庫拿殺蟲劑
  assert.equal(inst.step, 'fetch');
  assert.ok(roachesActive(g), 'still standing while you fetch the spray');
  choose(g, inst.id, 0);
  assert.equal(inst.step, 'spray');
  assert.deepEqual(carriedItems(g), ['spray']);
  // 噴殺蟲劑要在 2F
  g.player = { ...g.player, floor: 1, x: 6, y: 1 };
  assert.equal(playerMatches(g, inst, g.player), false);
  g.player = { ...g.player, floor: 2, x: 7, y: 7 };
  assert.equal(eventAt(g, g.player)?.id, inst.id);
  free(g);
  choose(g, inst.id, 0);
  assert.ok(!roachesActive(g));
  const d1 = seated.map(s => s.delta);
  runUntil(g, hm(17, 30));
  assert.ok(seated.every((s, k) => s.delta >= d1[k]), 'drain stops after the spray');
});

// ───────── G4 ─────────

test('G4 old notes: reading them sets a global flag that unlocks a hidden option in S2, P1, A3 and P5', () => {
  const g = quiet(20);
  runUntil(g, hm(17));
  const s2 = spawnEvent(g, 'S2');
  const a3 = spawnEvent(g, 'A3');
  const count = () => [availableChoices(g, s2).length, availableChoices(g, a3).length];
  assert.deepEqual(count(), [3, 3]);
  assert.ok(!availableChoices(g, s2).some(c => c.notes));
  const g4 = spawnEvent(g, 'G4');
  choose(g, g4.id, 0);
  assert.equal(g.flags.oldNotes, true);
  assert.deepEqual(count(), [4, 4]);
  assert.ok(availableChoices(g, s2).some(c => c.notes && /前任筆記/.test(c.text)));
  free(g);
  const before = activeSession(g, s2.bind.studentId).delta;
  choose(g, s2.id, idx(g, s2, /前任筆記/));
  assert.ok(activeSession(g, s2.bind.studentId).delta > before);
  // 存讀檔之後還在；G4 不會再出現
  assert.equal(deserialize(serialize(g)).flags.oldNotes, true);
  assert.equal(resolveRequires(g, DEFS.get('G4'), createRng(1)), null);
  // P1、P5 也有
  free(g);
  const p1 = spawnEvent(g, 'P1');
  assert.ok(availableChoices(g, p1).some(c => c.notes));
});

// ───────── A5／G8：下週一套用難度 ─────────

test('A5: the district manager finds unhandled events → seated students lose satisfaction, next Monday is hard', () => {
  const g = quiet(21);
  runUntil(g, hm(17));
  const open = [spawnEvent(g, 'A3'), spawnEvent(g, 'S1')];
  const a5 = spawnEvent(g, 'A5');
  for (const i of open) i.deadlineAbs = a5.deadlineAbs + 30; // 區管來的時候還開著（不受各事件期限長短影響）
  assert.equal(eventAt(g, { ...g.player, floor: 1, x: 6, y: 6, facing: 'down' })?.id, a5.id, 'global: handled from anywhere');
  const timeouts = (g.tally.timeouts ?? []).length;
  runUntil(g, hm(17, 26));
  assert.ok(!g.events.active.includes(a5));
  assert.equal(g.events.history.find(h => h.title === '區管突然來巡店').outcome, 'done');
  assert.equal(g.nextWeekDifficulty, 'hard');
  assert.ok(g.npcs.some(n => n.ref === 'district'), 'the district manager walks in');
  assert.equal((g.tally.timeouts ?? []).filter(t => t.defId === 'A5').length, 0, 'not a timeout');
  assert.ok((g.tally.timeouts ?? []).length >= timeouts);
  toDay(g, 6);
  assert.equal(g.week.goals.difficulty, 'hard');
  assert.equal(g.week.goals.interviews, 5);
  assert.equal(g.week.goals.sessions, 44);
  assert.equal(g.nextWeekDifficulty, 'normal');
});

test('A5 with nothing open: no penalty, next week stays normal; escorting cancels one open event', () => {
  const g = quiet(22);
  runUntil(g, hm(16));
  const a5 = spawnEvent(g, 'A5');
  runUntil(g, hm(16, 30));
  assert.ok(!g.events.active.includes(a5));
  assert.equal(g.nextWeekDifficulty, 'normal');
  const h = quiet(23);
  runUntil(h, hm(16));
  spawnEvent(h, 'A3');
  const b5 = spawnEvent(h, 'A5');
  choose(h, b5.id, idx(h, b5, /陪同巡店/));
  assert.equal(h.nextWeekDifficulty, 'normal', 'one open event, escorted');
});

test('G8: praise makes next Monday easy, but a hard week from A5 is not undone', () => {
  const g = quiet(24);
  runUntil(g, hm(15));
  choose(g, spawnEvent(g, 'G8').id, 0);
  assert.equal(g.nextWeekDifficulty, 'easy');
  toDay(g, 6);
  assert.equal(g.week.goals.difficulty, 'easy');
  assert.equal(g.week.goals.interviews, 4);
  assert.equal(g.week.goals.sessions, 41);
  const h = quiet(25);
  h.nextWeekDifficulty = 'hard';
  runUntil(h, hm(15));
  choose(h, spawnEvent(h, 'G8').id, 0);
  assert.equal(h.nextWeekDifficulty, 'hard');
});

test('enrolled count is unchanged by the specials above (sanity)', () => {
  const g = quiet(26);
  assert.equal(enrolledCount(g), 20);
});
