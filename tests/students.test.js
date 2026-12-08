import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/core/rng.js';
import { createStudents, buildSchedule, seatSpot, applySessionResult, enrolledCount, ENTRY_ROWS } from '../src/core/students.js';
import { createTeachers, buildRoster, rosterCapacity } from '../src/core/teachers.js';
import { createGame } from '../src/core/state.js';
import { isWalkable } from '../src/core/movement.js';
import { seats } from '../src/data/maps.js';
import { runUntil } from './helpers.js';
import { CONFIG } from '../src/data/config.js';
import { setPath } from '../src/core/npc.js';

test('20 students with unique names, looks and 70-90 satisfaction', () => {
  const list = createStudents(createRng(5));
  assert.equal(list.length, 20);
  assert.equal(new Set(list.map(s => s.name)).size, 20);
  for (const s of list) {
    assert.ok(s.satisfaction >= 70 && s.satisfaction <= 90);
    assert.equal(s.weeklySessions, 2);
    assert.equal(s.status, 'enrolled');
    assert.ok(['girl', 'boy'].includes(s.look.gender));
  }
});

test('schedule: 2 sessions per student on different weekdays, unique seats, within capacity', () => {
  for (let seed = 1; seed <= 25; seed++) {
    const rng = createRng(seed);
    const students = createStudents(rng);
    const teachers = createTeachers();
    const roster = buildRoster(rng, teachers);
    const sch = buildSchedule(rng, students, teachers, roster);
    assert.equal(sch.length, 40);
    for (const st of students) {
      const mine = sch.filter(e => e.studentId === st.id);
      assert.equal(mine.length, 2);
      assert.notEqual(mine[0].weekday, mine[1].weekday);
    }
    const loads = [];
    for (let wd = 0; wd < 5; wd++) {
      for (const slot of [1, 2, 3]) {
        const here = sch.filter(e => e.weekday === wd && e.slot === slot);
        assert.equal(new Set(here.map(e => e.seat)).size, here.length, 'seat used twice');
        assert.ok(here.length <= rosterCapacity(teachers, roster[wd]));
        loads.push(here.length);
      }
    }
    // 平均 40/15 ≈ 2.7，分散得很平均
    assert.ok(Math.max(...loads) - Math.min(...loads) <= 1, `seed ${seed}: ${loads}`);
  }
});

test('schedule respects a tight capacity', () => {
  const rng = createRng(1);
  const students = createStudents(rng);
  const teachers = createTeachers().map(t => ({ ...t, capacity: 1 }));
  const roster = [[1], [2], [3], [4], [5]];
  const sch = buildSchedule(rng, students, teachers, roster);
  assert.equal(sch.length, 15); // 每個（星期, 時段）只能 1 人
});

test('seat spots: aisle is walkable and next to the seat, facing toward the desk', () => {
  for (const s of seats()) {
    const p = seatSpot(s.num);
    assert.ok(isWalkable(2, p.aisle.x, p.aisle.y));
    assert.equal(Math.abs(p.aisle.y - p.seat.y) + Math.abs(p.aisle.x - p.seat.x), 1);
  }
  assert.equal(seatSpot(1).facing, 'up'); // (0,2) 上方是隔板
  assert.equal(seatSpot(2).facing, 'down'); // (0,4)
});

test('entry rows are the entrance rows', () => {
  assert.deepEqual(ENTRY_ROWS, [4, 5, 6, 7, 8]);
});

function lowGame(sat) {
  const g = createGame({ managerId: 'female', seed: 2 });
  const s = g.today.sessions[0];
  const st = g.students.find(x => x.id === s.studentId);
  st.satisfaction = sat;
  return { g, s, st };
}

test('a calm session gives +sessionGain and counts as attended this week', () => {
  const { g, s, st } = lowGame(80);
  const k = CONFIG.students.sessionGain;
  assert.equal(applySessionResult(g, s), k);
  assert.equal(st.satisfaction, 80 + k);
  assert.equal(g.week.sessionsAttended, 1);
  assert.equal(g.today.stats.attended, 1);
  assert.deepEqual(g.today.stats.changes[0], { studentId: st.id, name: st.name, before: 80, after: 80 + k, delta: k });
});

test('daily drift at 22:00: content students lose a little, unhappy ones (below driftFloor) do not; not on closed days', () => {
  const g = createGame({ managerId: 'female', seed: 9 });
  g.events.noTriggers = true;
  g.events.active.length = 0;
  const C = CONFIG.students;
  const enrolled = g.students.filter(x => x.status === 'enrolled');
  const hi = enrolled[0];
  const lo = enrolled[1];
  // 今天沒課的兩位（課堂結算不會混進來）
  const noClass = enrolled.filter(x => !g.today.sessions.some(s => s.studentId === x.id));
  const [a, b] = noClass;
  a.satisfaction = 80;
  b.satisfaction = C.driftFloor - 1;
  while (!g.clock.ended) runUntil(g, 22 * 60);
  assert.equal(a.satisfaction, 80 + C.dailyDrift);
  assert.equal(b.satisfaction, C.driftFloor - 1);
  assert.equal(g.today.stats.drift, C.dailyDrift);
  assert.ok(hi && lo);
});

test('satisfaction is capped at 100', () => {
  const { g, s, st } = lowGame(99);
  assert.equal(applySessionResult(g, s), 1);
  assert.equal(st.satisfaction, 100);
});

test('below 60 creates exactly one parent-meeting task', () => {
  const { g, s, st } = lowGame(60);
  s.delta = -5;
  s.incidents = 1;
  applySessionResult(g, s);
  assert.equal(st.satisfaction, 55);
  assert.equal(g.tasks.length, 1);
  assert.equal(g.tasks[0].type, 'parentMeeting');
  assert.equal(g.tasks[0].studentId, st.id);
  assert.equal(st.meetingPending, true);
  applySessionResult(g, s);
  assert.equal(g.tasks.length, 1, 'only one task per student');
  assert.equal(st.status, 'enrolled');
});

test('below 40 withdraws: enrolled -1, removed from the schedule', () => {
  const { g, s, st } = lowGame(42);
  s.delta = -5;
  s.incidents = 1;
  assert.equal(enrolledCount(g), 20);
  applySessionResult(g, s);
  assert.equal(st.status, 'withdrawn');
  const sib = st.siblingId != null ? 1 : 0; // Phase G：兄弟姊妹一起走
  assert.equal(enrolledCount(g), 19 - sib);
  assert.equal(g.schedule.filter(e => e.studentId === st.id).length, 0);
  assert.deepEqual(g.today.stats.withdrawals.slice(0, 1), [{ studentId: st.id, name: st.name, reason: 'low' }]);
});

test('lifecycle: students walk in, sit at their seat during the slot, leave with +2 and despawn', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.events.noTriggers = true; // 只看到班流程（不要有隨機事件改滿意度）
  const first = g.today.sessions.filter(s => s.slot === 1);
  assert.ok(first.length > 0);
  const before = new Map(first.map(s => [s.studentId, g.students.find(x => x.id === s.studentId).satisfaction]));
  // 時段開始前有人已經在路上
  runUntil(g, 16 * 60 + 20);
  const walking = g.npcs.filter(n => n.kind === 'student');
  assert.ok(walking.length > 0);
  for (const n of walking) assert.ok(isWalkable(n.floor, n.x, n.y) || n.x === 0, `${n.id} at ${n.floor}F ${n.x},${n.y}`);
  // 上課中：大家都坐在自己的座位
  runUntil(g, 16 * 60 + 55);
  for (const s of first) {
    assert.equal(s.status, 'seated', `student ${s.studentId}`);
    const npc = g.npcs.find(n => n.kind === 'student' && n.ref === s.studentId);
    const spot = seatSpot(s.seat);
    assert.deepEqual([npc.floor, npc.x, npc.y, npc.mode], [2, spot.seat.x, spot.seat.y, 'seated']);
  }
  // 下課：每人 +2，跳出事件
  const ev = runUntil(g, 18 * 60 + 1);
  const sat = ev.filter(e => e.type === 'satisfaction');
  assert.equal(sat.length, first.length);
  for (const s of first) {
    assert.equal(g.students.find(x => x.id === s.studentId).satisfaction, Math.min(100, before.get(s.studentId) + CONFIG.students.sessionGain));
  }
  assert.equal(g.week.sessionsAttended, first.length);
  // 走出店門後消失
  runUntil(g, 18 * 60 + 40);
  for (const s of first) {
    assert.equal(s.status, 'done');
    assert.equal(g.npcs.find(n => n.id === `s${s.studentId}-1`), undefined);
  }
});

test('a student whose path is blocked does not teleport onto the seat', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  let npc;
  for (let m = 15 * 60 + 50; !npc && m < 16 * 60 + 40; m += 1) {
    runUntil(g, m);
    npc = g.npcs.find(n => n.kind === 'student' && n.floor === 1 && n.x > 0);
  }
  assert.ok(npc, 'a student is walking on 1F');
  const s = g.today.sessions.find(x => `s${x.studentId}-${x.slot}` === npc.id);
  setPath(npc, { floor: 1, x: 17, y: 4 }); // 學生走不到暗門
  const at = [npc.floor, npc.x, npc.y];
  runUntil(g, g.clock.minute + 10);
  // 走完正在走的那一步之後就停下，不會出現在座位上
  assert.ok(Math.abs(npc.x - at[1]) + Math.abs(npc.y - at[2]) <= 1 && npc.floor === at[0]);
  assert.ok(!npc.path.length);
  assert.equal(s.status, 'coming');
});
