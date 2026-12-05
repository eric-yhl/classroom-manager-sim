// 倒垃圾（設計文件 §8）與 A1 訪查的垃圾旗標（§7.2）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advanceGame, advanceDay } from '../src/core/state.js';
import {
  spawnEvent, choose, availableChoices, playerMatches, stepLocation, tileTargets, absMinute, carriedBags, locationLabel, isBusy,
} from '../src/core/eventEngine.js';
import { trashCount, autoCompleteTrash } from '../src/core/goals.js';
import { activeSession, inClass } from '../src/core/students.js';
import { isWalkable } from '../src/core/movement.js';

const hm = (h, m = 0) => h * 60 + m;
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

function face(g, floor, x, y) {
  for (const [facing, [dx, dy]] of Object.entries(DIRS)) {
    if (isWalkable(floor, x - dx, y - dy)) {
      g.player = { ...g.player, floor, x: x - dx, y: y - dy, facing };
      return;
    }
  }
  throw new Error('no spot');
}
const faceTarget = (g, target) => { const t = tileTargets(target)[0]; face(g, t.floor, t.x, t.y); };
const free = g => { if (isBusy(g)) advanceGame(g, g.player.busyUntil - g.clock.minute); };

function toDay(g, day) {
  while (g.clock.day < day) {
    while (!g.clock.ended) advanceGame(g, 5);
    advanceDay(g);
  }
}
function toMinute(g, minute) { advanceGame(g, minute - g.clock.minute); }
const run = g => g.events.active.find(i => i.defId === 'trashRun');

test('trash run appears on Tuesday and Thursday at 19:00 with a 19:30 deadline, never on other days', () => {
  const g = createGame({ managerId: 'female', seed: 31 });
  g.events.noTriggers = true; // 隨機事件（例如颱風停課）會改變哪天要倒垃圾
  toMinute(g, hm(19, 30));
  assert.ok(!g.events.history.some(h => h.title === '倒垃圾') && !run(g), 'not on Monday');
  toDay(g, 2);
  toMinute(g, hm(18, 55));
  assert.equal(run(g), undefined);
  toMinute(g, hm(19));
  const r = run(g);
  assert.ok(r);
  assert.equal(r.deadlineAbs, absMinute(2, hm(19, 30)));
  assert.equal(r.bind.day, 2);
  assert.equal(g.week.goals.trash[2].status, 'pending');
  toDay(g, 3);
  toMinute(g, hm(19, 10));
  assert.equal(run(g), undefined, 'not on Wednesday');
  toDay(g, 4);
  toMinute(g, hm(19));
  assert.ok(run(g), 'Thursday');
});

test('collect both bins in any order, then put them out at the entrance → counts toward the goal', () => {
  const g = createGame({ managerId: 'male', seed: 32 });
  toDay(g, 2);
  toMinute(g, hm(19));
  const r = run(g);
  assert.equal(locationLabel(g, r), '2F 廁所垃圾桶／1F 垃圾桶');
  // 先收 1F（不是資料裡的第一個）
  faceTarget(g, 'trash1F');
  assert.ok(playerMatches(g, r, g.player));
  assert.equal(stepLocation(g, r).floor, 1);
  choose(g, r.id, availableChoices(g, r)[0].index);
  assert.equal(r.flags.trash1F, true);
  assert.ok(!r.flags.trashWC);
  assert.equal(r.step, 'collect');
  assert.equal(carriedBags(g), 1);
  free(g);
  assert.ok(!playerMatches(g, r, g.player), 'the emptied bin is no longer a target');
  assert.equal(stepLocation(g, r).floor, 2, 'only the 2F bin is left');
  assert.equal(locationLabel(g, r), '2F 廁所垃圾桶');
  faceTarget(g, 'trashWC');
  choose(g, r.id, 0);
  assert.equal(r.step, 'door', 'both collected → straight to the entrance');
  assert.equal(carriedBags(g), 2);
  free(g);
  // 門口：站在 E 上面也可以
  g.player = { ...g.player, floor: 1, x: 2, y: 6, facing: 'down' };
  assert.ok(playerMatches(g, r, g.player));
  const res = choose(g, r.id, 0);
  assert.ok(res.ok);
  assert.ok(res.out.some(e => e.type === 'trashDone'));
  assert.equal(run(g), undefined);
  assert.equal(carriedBags(g), 0);
  assert.equal(g.week.goals.trash[2].status, 'done');
  assert.ok(g.week.goals.trash[2].minute >= hm(19) && g.week.goals.trash[2].minute <= hm(19, 30));
  assert.equal(trashCount(g.week.goals), 1);
  assert.equal(g.bins.trash1F >= absMinute(2, hm(19)), true);
});

test('the door step cannot be done before both bins are collected', () => {
  const g = createGame({ managerId: 'female', seed: 33 });
  toDay(g, 2);
  toMinute(g, hm(19));
  const r = run(g);
  g.player = { ...g.player, floor: 1, x: 2, y: 6, facing: 'down' };
  assert.ok(!playerMatches(g, r, g.player));
});

test('missing 19:30: seated students −10, the run does not count', () => {
  const g = createGame({ managerId: 'female', seed: 34 });
  toDay(g, 4);
  toMinute(g, hm(19, 25));
  assert.ok(run(g));
  const seated = g.today.sessions.filter(s => inClass(g, s));
  assert.ok(seated.length > 0);
  const before = new Map(seated.map(s => [s.studentId, s.delta]));
  toMinute(g, hm(19, 30));
  assert.equal(run(g), undefined);
  assert.equal(g.week.goals.trash[4].status, 'failed');
  assert.equal(trashCount(g.week.goals), 0);
  assert.equal(g.events.history.find(h => h.title === '倒垃圾').outcome, 'timeout');
  for (const [id, d] of before) {
    const s = activeSession(g, id);
    if (s) assert.ok(s.delta <= d - 10 + 1e-9, `student ${id}: ${d} → ${s.delta}`);
  }
});

test('typhoon hook: auto-completed before 19:00 → no task that day, counts as done', () => {
  const g = createGame({ managerId: 'female', seed: 35 });
  toDay(g, 2);
  assert.equal(autoCompleteTrash(g, 2), true);
  toMinute(g, hm(19, 10));
  assert.equal(run(g), undefined);
  assert.equal(trashCount(g.week.goals), 1);
});

test('A1 announced on a trash day: no separate prepTrash, the trash run sets the inspection flag', () => {
  const g = createGame({ managerId: 'female', seed: 36 });
  toDay(g, 2);
  toMinute(g, hm(15));
  g.events.active = g.events.active.filter(i => i.kind === 'task');
  const a1 = spawnEvent(g, 'A1');
  choose(g, a1.id, 0);
  free(g);
  assert.equal(g.inspection.day, 3);
  toMinute(g, hm(19));
  assert.ok(!g.events.active.some(i => i.defId === 'prepTrash'));
  const r = run(g);
  assert.ok(r);
  choose(g, r.id, 0); free(g);
  assert.equal(g.inspection.flags.trash, false, 'one bin is not enough');
  choose(g, r.id, 0); free(g);
  assert.equal(g.inspection.flags.trash, true, 'both bins emptied after 19:00 the day before');
});

test('A1 announced on a non-trash day still gets prepTrash at 19:00, which sets the flag', () => {
  const g = createGame({ managerId: 'female', seed: 37 });
  toMinute(g, hm(15));
  g.events.active = g.events.active.filter(i => i.kind === 'task');
  const a1 = spawnEvent(g, 'A1');
  choose(g, a1.id, 0);
  free(g);
  toMinute(g, hm(19));
  const p = g.events.active.find(i => i.defId === 'prepTrash');
  assert.ok(p);
  choose(g, p.id, 0); free(g);
  choose(g, p.id, 0); free(g);
  assert.equal(g.inspection.flags.trash, true);
});

test('bins emptied before 19:00 of the announcement day do not count', () => {
  const g = createGame({ managerId: 'female', seed: 38 });
  toDay(g, 2);
  g.bins = { trashWC: absMinute(2, hm(18)), trash1F: absMinute(2, hm(18)) };
  toMinute(g, hm(15));
  g.events.active = g.events.active.filter(i => i.kind === 'task');
  choose(g, spawnEvent(g, 'A1').id, 0);
  assert.equal(g.inspection.flags.trash, false);
});

test('A1 announced on a trash day while the run is pending, then the run fails → prepTrash still spawns', () => {
  const g = createGame({ managerId: 'female', seed: 39 });
  toDay(g, 2);
  toMinute(g, hm(19, 5));
  assert.ok(run(g));
  g.events.active = g.events.active.filter(i => i.kind === 'task');
  choose(g, spawnEvent(g, 'A1').id, 0);
  free(g);
  toMinute(g, hm(19, 20));
  assert.ok(!g.events.active.some(i => i.defId === 'prepTrash'), 'not while the trash run can still do it');
  toMinute(g, hm(19, 35));
  assert.equal(g.week.goals.trash[2].status, 'failed');
  const p = g.events.active.find(i => i.defId === 'prepTrash');
  assert.ok(p, 'the trash flag stays earnable');
  assert.equal(p.deadlineAbs, absMinute(3, g.inspection.minute));
});

test('carried bags do not survive the night (prepTrash half done)', () => {
  const g = createGame({ managerId: 'female', seed: 40 });
  toMinute(g, hm(15));
  g.events.active = g.events.active.filter(i => i.kind === 'task');
  choose(g, spawnEvent(g, 'A1').id, 0);
  free(g);
  toMinute(g, hm(19));
  const p = g.events.active.find(i => i.defId === 'prepTrash');
  choose(g, p.id, 0); free(g);
  assert.equal(carriedBags(g), 1);
  toDay(g, 2);
  assert.ok(g.events.active.includes(p), 'task still open until the inspection');
  assert.equal(carriedBags(g), 0, 'the bag was put down overnight');
});
