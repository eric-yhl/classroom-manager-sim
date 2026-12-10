// 每日挑戰（core/daily.js）：日期 → 種子、每天的最佳分數
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { localDateKey, isDateKey, dailySeed, dailyLabel, loadDailyBests, dailyBest, recordDailyBest, DAILY_KEY, DAILY_MODE } from '../src/core/daily.js';
import { createGame, serialize, deserialize } from '../src/core/state.js';
import { saveGame, savePreview } from '../src/core/save.js';

function fakeStorage(init = {}) {
  const m = new Map(Object.entries(init));
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k), m };
}

test('localDateKey uses the local calendar date, zero-padded', () => {
  assert.equal(localDateKey(new Date(2026, 11, 10, 0, 5)), '2026-12-10');
  assert.equal(localDateKey(new Date(2027, 0, 3, 23, 59)), '2027-01-03');
  assert.ok(isDateKey(localDateKey()));
  assert.ok(!isDateKey('2026-1-3'));
});

test('dailySeed is deterministic per date, differs across dates, never 0', () => {
  assert.equal(dailySeed('2026-12-10'), dailySeed('2026-12-10'));
  const seeds = new Set();
  for (let d = 1; d <= 31; d++) seeds.add(dailySeed(`2026-12-${String(d).padStart(2, '0')}`));
  assert.equal(seeds.size, 31);
  for (const s of seeds) assert.ok(Number.isInteger(s) && s > 0 && s <= 0xffffffff);
  assert.throws(() => dailySeed('today'));
});

test('dailyLabel: short month/day', () => {
  assert.equal(dailyLabel('2026-12-10'), '12/10');
  assert.equal(dailyLabel('2027-01-03'), '1/3');
  assert.equal(dailyLabel(null), '');
});

test('same daily → identical students and schedule for everyone (either manager)', () => {
  const key = '2026-12-10';
  const a = createGame({ managerId: 'female', seed: dailySeed(key), mode: DAILY_MODE, daily: key });
  const b = createGame({ managerId: 'male', seed: dailySeed(key), mode: DAILY_MODE, daily: key });
  assert.equal(a.daily, key);
  assert.equal(a.mode, 'normal');
  assert.deepEqual(a.students, b.students);
  assert.deepEqual(a.schedule, b.schedule);
  assert.deepEqual(a.competitor, b.competitor);
  const other = createGame({ managerId: 'female', seed: dailySeed('2026-12-11'), daily: '2026-12-11' });
  assert.notDeepEqual(other.students.map(s => s.name), a.students.map(s => s.name));
});

test('daily survives save/load; normal games have daily = null', () => {
  const key = '2026-12-10';
  const g = createGame({ managerId: 'female', seed: dailySeed(key), daily: key });
  assert.equal(deserialize(serialize(g)).daily, key);
  assert.equal(createGame({ managerId: 'female', seed: 1 }).daily, null);
});

test('best score per date: keeps the higher one, ignores junk, survives broken storage', () => {
  const st = fakeStorage();
  assert.equal(dailyBest(st, '2026-12-10'), null);
  let r = recordDailyBest(st, '2026-12-10', { score: 70, grade: 'B', managerId: 'female' });
  assert.deepEqual([r.ok, r.improved, r.best.score], [true, true, 70]);
  r = recordDailyBest(st, '2026-12-10', { score: 60, grade: 'B' });
  assert.deepEqual([r.improved, r.best.score], [false, 70]);
  r = recordDailyBest(st, '2026-12-10', { score: 82, grade: 'A' });
  assert.deepEqual([r.improved, dailyBest(st, '2026-12-10').grade], [true, 'A']);
  assert.equal(dailyBest(st, '2026-12-11'), null);
  st.setItem(DAILY_KEY, '{not json');
  assert.deepEqual(loadDailyBests(st), {});
  assert.deepEqual(loadDailyBests(null), {});
  const broken = { getItem: () => { throw new Error('denied'); }, setItem: () => { throw new Error('full'); } };
  assert.equal(recordDailyBest(broken, '2026-12-10', { score: 50, grade: 'C' }).ok, false);
  assert.equal(recordDailyBest(st, 'nope', { score: 50 }).ok, false);
});

test('only the most recent 30 days are kept', () => {
  const st = fakeStorage();
  for (let i = 0; i < 40; i++) {
    const d = new Date(2026, 10, 1 + i);
    recordDailyBest(st, localDateKey(d), { score: i, grade: 'D' });
  }
  const keys = Object.keys(loadDailyBests(st)).sort();
  assert.equal(keys.length, 30);
  assert.equal(keys.at(-1), localDateKey(new Date(2026, 10, 40)));
});

test('save preview tells the title screen that the saved game is a daily', () => {
  const st = fakeStorage();
  const key = '2026-12-10';
  saveGame(st, createGame({ managerId: 'male', seed: dailySeed(key), daily: key }));
  assert.equal(savePreview(st).daily, key);
  saveGame(st, createGame({ managerId: 'male', seed: 4 }));
  assert.equal(savePreview(st).daily, null);
});
