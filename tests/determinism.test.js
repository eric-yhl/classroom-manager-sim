import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame, advanceDay, serialize, deserialize, blockingScreen } from '../src/core/state.js';
import { enrolledCount } from '../src/core/students.js';
import { deriveSeed } from '../src/core/rng.js';

// 用固定的畫面間隔跑完一天，回傳這天的計畫與結果
function playDay(g, frameMs, speed) {
  const plan = {
    day: g.clock.day,
    roster: JSON.stringify(g.roster),
    sessions: JSON.stringify(g.today.sessions.map(s => [s.studentId, s.slot, s.seat, s.spawnAt, s.entryY])),
    staff: JSON.stringify(g.today.staff),
  };
  let guard = 0;
  while (!g.clock.ended && !g.finished) {
    stepGame(g, frameMs, { speed });
    if (++guard > 1e6) throw new Error('stuck');
  }
  return {
    ...plan,
    attended: g.today.stats.attended,
    weekly: g.week.sessionsAttended,
    enrolled: enrolledCount(g),
    satisfaction: JSON.stringify(g.students.map(s => s.satisfaction)),
  };
}

test('same seed at 60 fps and 30 fps: identical plans and results for 10 days', () => {
  const a = createGame({ managerId: 'female', seed: 77 });
  const b = createGame({ managerId: 'female', seed: 77 });
  assert.equal(JSON.stringify(a.schedule), JSON.stringify(b.schedule));
  for (let d = 1; d <= 10; d++) {
    const ra = playDay(a, 1000 / 60, 20);
    const rb = playDay(b, 1000 / 30, 20);
    assert.deepEqual(rb, ra, `day ${d}`);
    assert.equal(a.finished, b.finished);
    if (a.finished) break; // Phase G：沒人玩的店流失得快，可能不到第 10 天就提早結束
    advanceDay(a);
    advanceDay(b);
  }
  assert.equal(JSON.stringify(a.schedule), JSON.stringify(b.schedule));
});

test('a day plan depends only on (seed, day), not on what happened before', () => {
  const a = createGame({ managerId: 'female', seed: 5 });
  const b = createGame({ managerId: 'female', seed: 5 });
  // b 的環境亂數被大量消耗（例如老師走來走去很多次）
  for (let i = 0; i < 1000; i++) stepGame(b, 250, { speed: 0.01 });
  b.rng.ambient.s = 123456;
  for (const g of [a, b]) {
    while (!g.clock.ended) stepGame(g, 250, { speed: 8 });
    advanceDay(g);
  }
  assert.deepEqual(b.today.sessions.map(s => s.spawnAt), a.today.sessions.map(s => s.spawnAt));
  assert.deepEqual(b.today.staff, a.today.staff);
});

test('rng streams are plain serializable data', () => {
  const g = createGame({ managerId: 'female', seed: 3 });
  assert.deepEqual(Object.keys(g.rng).sort(), ['ambient', 'plan']);
  assert.ok(Number.isInteger(g.rng.plan.s) && Number.isInteger(g.rng.ambient.s));
  assert.deepEqual(deserialize(serialize(g)).rng, g.rng);
});

test('deriveSeed mixes its parts', () => {
  assert.equal(deriveSeed(1, 'day', 2), deriveSeed(1, 'day', 2));
  assert.notEqual(deriveSeed(1, 'day', 2), deriveSeed(1, 'day', 3));
  assert.notEqual(deriveSeed(1, 'day', 2), deriveSeed(2, 'day', 2));
  assert.ok(Number.isInteger(deriveSeed(9, 'x')) && deriveSeed(9, 'x') >= 0);
});

test('one 80-minute step equals sixteen 5-minute steps', () => {
  const a = createGame({ managerId: 'female', seed: 21 });
  const b = createGame({ managerId: 'female', seed: 21 });
  // 先走到上課前，讓學生和老師都在移動
  for (const g of [a, b]) while (g.clock.minute < 16 * 60) stepGame(g, 250, { speed: 10 });
  stepGame(a, 250, { speed: 200 }); // 250 ms × 200 = 80 遊戲分鐘
  for (let i = 0; i < 16; i++) stepGame(b, 250, { speed: 12.5 }); // 每步 5 分鐘
  assert.equal(a.clock.minute, 17 * 60 + 20);
  assert.equal(serialize(a), serialize(b));
});

test('blockingScreen: reopen the summary for a loaded state that ended its day', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  assert.equal(blockingScreen(g), null);
  while (!g.clock.ended) stepGame(g, 250, { speed: 50 });
  const loaded = deserialize(serialize(g));
  assert.equal(blockingScreen(loaded), 'summary');
  loaded.finished = true;
  assert.equal(blockingScreen(loaded), 'final');
});
