// Phase F2 審查後的修正（F3）：S7 下課不能白撿、停課補發的任務要做得到、已經失敗的任務不會被取消、工作時間只算 14:00–22:00。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advanceGame, advanceDay, beginMission } from '../src/core/state.js';
import { spawnEvent, choose, closeTomorrow, titleOf } from '../src/core/eventEngine.js';
import { missionPossible, workingMinutes } from '../src/core/missions.js';
import { tallyAbs } from '../src/core/tally.js';
import { CONFIG } from '../src/data/config.js';

const hm = (h, m = 0) => h * 60 + m;
const T = CONFIG.time;

function quiet(seed = 3, managerId = 'female') {
  const g = createGame({ managerId, seed });
  g.events.noTriggers = true;
  g.events.active.length = 0;
  return g;
}
const to = (g, minute) => advanceGame(g, minute - g.clock.minute);
function toDay(g, day) {
  while (g.clock.day < day) {
    advanceGame(g, T.dayEnd - T.dayStart + 1);
    g.pendingGameOver = null;
    for (const h of g.goalHistory) h.failed = false;
    advanceDay(g);
    g.events.noTriggers = true;
  }
}
const free = g => { g.player.busyUntil = null; };
const closeActive = g => { for (const h of g.missions.history) if (h.status === 'active') h.status = 'done'; };

// ───────── S7：只在座位說了「我打給你家長」就丟著不管 → 下課算逾時 ─────────

test('S7: seat step only (never phoned), class ends → timeout with the penalty, not a free "done"', () => {
  let n = 0;
  for (let seed = 1; seed <= 10; seed++) {
    const g = quiet(seed);
    to(g, hm(17, 30));
    const s7 = spawnEvent(g, 'S7');
    if (!s7) continue;
    n++;
    choose(g, s7.id, 0); // 只做座位那一步
    free(g);
    assert.equal(s7.step, 'phone');
    to(g, hm(18, 5));
    assert.ok(!g.events.active.includes(s7));
    const h = g.events.history.find(x => x.title === titleOf(g, s7));
    assert.equal(h.outcome, 'timeout', `seed ${seed}: ${h.outcome} ${h.text}`);
    assert.ok((g.tally.timeouts ?? []).some(t => t.defId === 'S7'), 'counts as a timeout');
  }
  assert.ok(n >= 5);
});

test('S7: phoned (waiting at the door) when class ends → still resolved cleanly', () => {
  const g = quiet(31);
  to(g, hm(17, 30));
  const s7 = spawnEvent(g, 'S7');
  choose(g, s7.id, 0); free(g);
  choose(g, s7.id, 0); free(g);
  assert.equal(s7.step, 'door');
  to(g, hm(18, 5));
  const h = g.events.history.find(x => x.title === titleOf(g, s7));
  assert.equal(h.outcome, 'done');
});

// ───────── 工作時間：只算 14:00–22:00、跳過停課日 ─────────

test('workingMinutes counts only 14:00–22:00 of open days', () => {
  const g = quiet(5);
  toDay(g, 3);
  const W = T.dayEnd - T.dayStart;
  assert.equal(workingMinutes(g, tallyAbs(3, hm(21)), tallyAbs(4, hm(22))), 60 + W);
  assert.equal(workingMinutes(g, tallyAbs(3, hm(23)), tallyAbs(4, hm(15))), 60);
  assert.equal(workingMinutes(g, tallyAbs(3, hm(10)), tallyAbs(3, hm(16))), 120);
  g.closedDays = [4];
  assert.equal(workingMinutes(g, tallyAbs(3, hm(21)), tallyAbs(4, hm(22))), 60);
});

test('a closure at 21:00 leaving one working hour → the cancelled mission is not replaced (overnight hours do not count)', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const g = quiet(seed);
    toDay(g, 3); // 週三；M10 的期限到週四
    to(g, hm(21));
    closeActive(g);
    const m10 = beginMission(g, 'M10');
    closeTomorrow(g, []); // 週四停課
    assert.equal(m10.status, 'cancelled');
    assert.ok(!g.missions.history.some(h => h.replaces === m10.n), `seed ${seed}: no replacement with 1 h left`);
  }
});

// ───────── 補發的任務要做得到 ─────────

test('replacement with less than a working day left is a doable one (no interviews / enrol / soothe / rescue)', () => {
  const seen = new Set();
  for (let seed = 1; seed <= 40; seed++) {
    const g = quiet(seed);
    toDay(g, 3);
    to(g, hm(17));
    closeActive(g);
    const m10 = beginMission(g, 'M10');
    closeTomorrow(g, []);
    const repl = g.missions.history.find(h => h.replaces === m10.n);
    assert.ok(repl, `seed ${seed}: a replacement (5 h left)`);
    seen.add(repl.id);
    assert.ok(!['M3', 'M7', 'M8', 'M9'].includes(repl.id), `seed ${seed}: ${repl.id} is not doable in 5 h`);
    assert.ok(missionPossible(g, repl), `seed ${seed}: ${repl.id} possible`);
  }
  assert.ok(seen.size >= 2, `some variety: ${[...seen]}`);
});

test('missionPossible: count missions need about a working day; a fresh M9 with 3 h left is not possible', () => {
  const g = quiet(7);
  toDay(g, 3);
  to(g, hm(19));
  const rec = { id: 'M9', deadlineAbs: tallyAbs(3, hm(22)), issuedAbs: tallyAbs(3, hm(19)), bind: {} };
  assert.equal(missionPossible(g, rec), false);
  assert.equal(missionPossible(g, { ...rec, id: 'M2' }), true);
  assert.equal(missionPossible(g, { ...rec, id: 'M4' }), true);
  assert.equal(missionPossible(g, { ...rec, deadlineAbs: tallyAbs(4, hm(22)) }), true);
});

// ───────── 停課前就已經失敗的任務：直接失敗，不會變成取消＋補發 ─────────

test('M10 already missed (19:12, trash not done by 19:10) then a closure → failed, no free replacement', () => {
  let n = 0;
  for (let seed = 1; seed <= 20; seed++) {
    const g = quiet(seed);
    toDay(g, 9); // 週四（倒垃圾日），期限到週五
    closeActive(g);
    const m10 = beginMission(g, 'M10');
    to(g, hm(19, 12));
    closeTomorrow(g, []);
    assert.notEqual(m10.status, 'cancelled', `seed ${seed}`);
    assert.ok(!g.missions.history.some(h => h.replaces === m10.n), `seed ${seed}: no replacement`);
    if (m10.status === 'failed') n++;
  }
  assert.equal(n, 20);
});
