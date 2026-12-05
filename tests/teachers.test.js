import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng } from '../src/core/rng.js';
import { createTeachers, buildRoster, rosterCapacity, wantsUpstairs, REST_TILES, AISLE_TILES } from '../src/core/teachers.js';
import { createGame } from '../src/core/state.js';
import { isWalkable } from '../src/core/movement.js';
import { tileAt } from '../src/data/maps.js';
import { runUntil } from './helpers.js';

test('7 teachers with distinct names and colour variants', () => {
  const t = createTeachers();
  assert.equal(t.length, 7);
  assert.equal(new Set(t.map(x => x.name)).size, 7);
  assert.equal(new Set(t.map(x => x.look)).size, 7);
  assert.ok(t.every(x => x.capacity === 4));
});

test('roster: 3-4 distinct teachers per day, work days spread evenly', () => {
  for (let seed = 1; seed < 30; seed++) {
    const teachers = createTeachers();
    const roster = buildRoster(createRng(seed), teachers);
    assert.equal(roster.length, 5);
    const count = new Map();
    for (const day of roster) {
      assert.ok(day.length >= 3 && day.length <= 4);
      assert.equal(new Set(day).size, day.length);
      for (const id of day) count.set(id, (count.get(id) ?? 0) + 1);
    }
    const days = teachers.map(t => count.get(t.id) ?? 0);
    assert.ok(Math.max(...days) - Math.min(...days) <= 1, `seed ${seed}: ${days}`);
  }
});

test('slot capacity is min(15 seats, teachers on duty x 4)', () => {
  const teachers = createTeachers();
  assert.equal(rosterCapacity(teachers, [1, 2, 3]), 12);
  assert.equal(rosterCapacity(teachers, [1, 2, 3, 4]), 15);
  teachers[0].capacity = 5;
  assert.equal(rosterCapacity(teachers, [1, 2]), 9);
});

test('rest tiles are inside the rest area and aisle tiles are on 2F', () => {
  assert.ok(REST_TILES.length >= 5);
  for (const t of REST_TILES) assert.ok(tileAt(1, t.x, t.y) === 'R' && isWalkable(1, t.x, t.y));
  for (const t of AISLE_TILES) assert.ok(t.floor === 2 && t.y >= 1 && t.y <= 5 && isWalkable(2, t.x, t.y));
});

test('wantsUpstairs covers the slot from 10 minutes before and bridges consecutive slots', () => {
  const staff = { 1: [1, 2], 2: [2, 3] };
  assert.equal(wantsUpstairs(staff, 1, 16 * 60 + 19), false);
  assert.equal(wantsUpstairs(staff, 1, 16 * 60 + 20), true);
  assert.equal(wantsUpstairs(staff, 1, 18 * 60), false);
  assert.equal(wantsUpstairs(staff, 2, 18 * 60 + 2), true); // 1、2 都有，中間不下樓
  assert.equal(wantsUpstairs(staff, 4, 17 * 60), false);
});

test('every slot with students has 2-3 on-duty teachers assigned to 2F', () => {
  for (let seed = 1; seed <= 10; seed++) {
    const g = createGame({ managerId: 'female', seed });
    const onDuty = g.roster[0];
    for (const slot of [1, 2, 3]) {
      const n = g.today.sessions.filter(s => s.slot === slot).length;
      if (!n) continue;
      const staff = g.today.staff[slot];
      assert.ok(staff.length >= 2 && staff.length <= 3, `seed ${seed} slot ${slot}`);
      for (const id of staff) assert.ok(onDuty.includes(id));
    }
  }
});

test('teachers start in the rest area, go up for their slot and stay in the seat area', () => {
  const g = createGame({ managerId: 'female', seed: 3 });
  const teachers = () => g.npcs.filter(n => n.kind === 'teacher');
  assert.equal(teachers().length, g.roster[0].length);
  for (const n of teachers()) assert.equal(tileAt(n.floor, n.x, n.y), 'R');
  const slot = [1, 2, 3].find(s => g.today.staff[s]);
  const start = [990, 1095, 1200][slot - 1];
  runUntil(g, start + 20);
  const up = teachers().filter(n => g.today.staff[slot].includes(n.ref));
  for (const n of up) assert.equal(n.floor, 2, `teacher ${n.ref} on 2F during slot`);
  for (const n of up) assert.ok(n.y >= 1 && n.y <= 5, `teacher ${n.ref} in the seat area`);
  // 沒被派到任何時段的老師一直待在休息區
  const idle = teachers().filter(n => !Object.values(g.today.staff).flat().includes(n.ref));
  for (const n of idle) assert.equal(tileAt(n.floor, n.x, n.y), 'R');
});

test('teachers go back to the rest area after their last slot', () => {
  const g = createGame({ managerId: 'female', seed: 3 });
  runUntil(g, 21 * 60 + 55);
  for (const n of g.npcs.filter(x => x.kind === 'teacher')) {
    assert.equal(tileAt(n.floor, n.x, n.y), 'R', `teacher ${n.ref} at ${n.floor}F ${n.x},${n.y}`);
  }
});

test('teachers on 2F keep at least one tile apart when standing still', () => {
  for (let seed = 1; seed <= 8; seed++) {
    const g = createGame({ managerId: 'female', seed });
    for (const m of [17 * 60, 17 * 60 + 30, 19 * 60, 20 * 60 + 40]) {
      runUntil(g, m);
      const still = g.npcs.filter(n => n.kind === 'teacher' && n.floor === 2 && !n.path.length);
      for (let i = 0; i < still.length; i++) {
        for (let j = i + 1; j < still.length; j++) {
          const d = Math.abs(still[i].x - still[j].x) + Math.abs(still[i].y - still[j].y);
          assert.ok(d >= 2, `seed ${seed} at ${m}: teachers ${still[i].ref} and ${still[j].ref} too close`);
        }
      }
    }
  }
});

test('teachers on duty start in the rest area without standing next to each other', () => {
  for (let seed = 1; seed <= 20; seed++) {
    const g = createGame({ managerId: 'female', seed });
    const t = g.npcs.filter(n => n.kind === 'teacher');
    for (let i = 0; i < t.length; i++) {
      for (let j = i + 1; j < t.length; j++) {
        assert.ok(Math.abs(t[i].x - t[j].x) + Math.abs(t[i].y - t[j].y) >= 2, `seed ${seed}`);
      }
    }
  }
});

import { planStaff, slotCapacity as capOf } from '../src/core/teachers.js';
import { rebalanceSchedule } from '../src/core/students.js';

test('slotCapacity(state, day, slot) uses that day\'s roster', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  g.roster = [[1, 2, 3], [1, 2, 3, 4], [1], [1, 2], [1, 2, 3]];
  assert.equal(capOf(g, 1, 1), 12);
  assert.equal(capOf(g, 2, 3), 15);
  assert.equal(capOf(g, 3, 2), 4);
  assert.equal(capOf(g, 9, 1), 8); // 第 9 天是星期四
});

test('planStaff sends max(2, ceil(students/4)) teachers, bounded by who is on duty', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  const sess = n => Array.from({ length: n }, () => ({ slot: 1 }));
  g.roster[0] = [1, 2, 3, 4];
  assert.equal(planStaff(g, sess(1))[1].length, 2);
  assert.equal(planStaff(g, sess(9))[1].length, 3);
  assert.equal(planStaff(g, sess(13))[1].length, 4);
  g.roster[0] = [1, 2, 3];
  assert.equal(planStaff(g, sess(13))[1].length, 3);
  assert.equal(planStaff(g, [])[1], undefined);
});

test('rebalanceSchedule moves sessions out of over-capacity slots', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  for (const t of g.teachers) t.capacity = 1;
  g.roster = [[1, 2], [3, 4], [5, 6], [7, 1], [2, 3]]; // 每天容量 2
  rebalanceSchedule(g);
  // 40 堂、容量 15×2 = 30：放得下的都放好，放不下的最少
  for (let wd = 0; wd < 5; wd++) {
    for (const slot of [1, 2, 3]) {
      const here = g.schedule.filter(e => e.weekday === wd && e.slot === slot);
      assert.ok(here.length <= 2, `wd ${wd} slot ${slot}: ${here.length}`);
      assert.equal(new Set(here.map(e => e.seat)).size, here.length);
    }
  }
  assert.equal(g.schedule.length, 30);
  for (const st of g.students) {
    const days = g.schedule.filter(e => e.studentId === st.id).map(e => e.weekday);
    assert.equal(new Set(days).size, days.length, 'two sessions on the same day');
  }
});

test('rebalanceSchedule leaves a schedule that fits untouched', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  const before = JSON.stringify(g.schedule);
  rebalanceSchedule(g);
  assert.equal(JSON.stringify(g.schedule), before);
});
