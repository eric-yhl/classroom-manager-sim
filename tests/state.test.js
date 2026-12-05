import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame, advanceDay, serialize, deserialize } from '../src/core/state.js';
import { enrolledCount } from '../src/core/students.js';
import { clockInfo } from '../src/core/clock.js';
import { START } from '../src/data/maps.js';
import { runUntil } from './helpers.js';

function isPlainData(v, path = 'state') {
  if (v === null || ['string', 'number', 'boolean'].includes(typeof v)) {
    if (typeof v === 'number') assert.ok(Number.isFinite(v), `${path} is not finite`);
    return;
  }
  assert.ok(typeof v === 'object', `${path} is ${typeof v}`);
  const proto = Object.getPrototypeOf(v);
  assert.ok(proto === Object.prototype || proto === Array.prototype, `${path} is not a plain object/array`);
  for (const [k, x] of Object.entries(v)) isPlainData(x, `${path}.${k}`);
}

test('createGame builds a plain serializable state', () => {
  const g = createGame({ managerId: 'male', seed: 11 });
  isPlainData(g);
  assert.equal(g.managerId, 'male');
  assert.equal(g.students.length, 20);
  assert.equal(g.teachers.length, 7);
  assert.equal(enrolledCount(g), 20);
  assert.deepEqual(g.player, { ...START, facing: 'down', busyUntil: null, busyFrom: null, busyLabel: null });
  assert.equal(clockInfo(g.clock).day, 1);
});

test('same seed gives the same game', () => {
  assert.equal(serialize(createGame({ managerId: 'female', seed: 5 })), serialize(createGame({ managerId: 'female', seed: 5 })));
  assert.notEqual(serialize(createGame({ managerId: 'female', seed: 5 })), serialize(createGame({ managerId: 'female', seed: 6 })));
});

test('serialize / deserialize round-trips mid-day, and the copy keeps running identically', () => {
  const a = createGame({ managerId: 'female', seed: 8 });
  runUntil(a, 17 * 60);
  isPlainData(a);
  const b = deserialize(serialize(a));
  assert.deepEqual(b, a);
  runUntil(a, 19 * 60);
  runUntil(b, 19 * 60);
  assert.equal(serialize(b), serialize(a));
});

test('deserialize rejects unknown versions', () => {
  assert.throws(() => deserialize(JSON.stringify({ version: 999 })));
});

test('a whole day: everyone scheduled today attends, day ends at 22:00 with a summary', () => {
  const g = createGame({ managerId: 'female', seed: 9 });
  const n = g.today.sessions.length;
  const ev = runUntil(g, 23 * 60, { speed: 4 });
  assert.ok(ev.some(e => e.type === 'dayEnded'));
  assert.equal(g.clock.ended, true);
  assert.equal(g.today.ended, true);
  assert.equal(g.today.stats.attended, n);
  assert.equal(g.week.sessionsAttended, n);
  assert.equal(g.npcs.length, 0);
  assert.deepEqual(stepGame(g, 250), [], 'clock is stopped after 22:00');
});

test('advanceDay starts the next day at 14:00 with the player back at the counter', () => {
  const g = createGame({ managerId: 'female', seed: 9 });
  g.player = { floor: 2, x: 3, y: 3, facing: 'up' };
  runUntil(g, 23 * 60, { speed: 4 });
  advanceDay(g);
  const i = clockInfo(g.clock);
  assert.equal(i.day, 2);
  assert.equal(i.minuteOfDay, 840);
  assert.deepEqual(g.player, { ...START, facing: 'down', busyUntil: null, busyFrom: null, busyLabel: null });
  assert.equal(g.today.day, 2);
  assert.ok(g.npcs.every(n => n.kind === 'teacher'));
  assert.equal(g.npcs.length, g.roster[1].length);
});

test('a full week: 40 sessions attended, weekly count resets on Monday, after day 20 the game is finished', () => {
  const g = createGame({ managerId: 'female', seed: 12 });
  g.events.noTriggers = true; // 只看到班與回數（隨機事件會讓學生早退、休會、停課）
  for (let d = 1; d <= 5; d++) {
    runUntil(g, 23 * 60, { speed: 8 });
    if (d < 5) advanceDay(g);
  }
  assert.equal(g.week.sessionsAttended, 40);
  advanceDay(g);
  assert.equal(clockInfo(g.clock).week, 2);
  assert.equal(g.week.sessionsAttended, 0);
  assert.equal(g.week.number, 2);
  g.clock.day = 20;
  runUntil(g, 23 * 60, { speed: 8 });
  advanceDay(g);
  assert.equal(g.finished, true);
  assert.deepEqual(stepGame(g, 250), []);
});
