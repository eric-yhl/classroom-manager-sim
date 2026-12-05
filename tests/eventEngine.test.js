import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame, advanceGame, advanceDay, serialize, deserialize } from '../src/core/state.js';
import {
  DEFS, spawnEvent, choose, eventAt, availableChoices, tickEvents, rollChance, choiceCost, isBusy, REQUIRES,
  chancePerCheck, stepOf, nowAbs, playerMatches, cancelEvent, startTask, bookableStudents, absMinute,
} from '../src/core/eventEngine.js';
import * as SM from '../src/core/students.js';
const { activeSession, seatSpot, enrolledCount, npcId } = SM;
import { slotCapacity } from '../src/core/teachers.js';
import { isWalkable } from '../src/core/movement.js';
import { createRng } from '../src/core/rng.js';
import { runUntil, gain } from './helpers.js';
import { MANAGERS } from '../src/data/characters.js';
import { CONFIG } from '../src/data/config.js';

const hm = (h, m = 0) => h * 60 + m;
const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };

// 讓教室長站在 (floor, x, y) 旁邊、面對它
function face(g, floor, x, y) {
  for (const [facing, [dx, dy]] of Object.entries(DIRS)) {
    const px = x - dx;
    const py = y - dy;
    if (isWalkable(floor, px, py)) {
      g.player = { ...g.player, floor, x: px, y: py, facing };
      return;
    }
  }
  throw new Error('no spot');
}

function faceInst(g, inst) {
  const s = stepOf(inst);
  const loc = s.location;
  if (loc.kind === 'seat') {
    const sp = seatSpot(inst.bind.seat);
    g.player = { ...g.player, ...sp.aisle, facing: sp.aisle.y > sp.seat.y ? 'up' : 'down' };
  } else if (loc.kind === 'npc') {
    const n = g.npcs.find(x => x.id === inst.bind.npcId);
    face(g, n.floor, n.x, n.y);
  } else if (loc.kind === 'floor') {
    g.player = { ...g.player, floor: loc.target, x: 7, y: 7, facing: 'down' };
  } else {
    const tiles = { phone: [1, 9, 2], copier: [1, 14, 10], bookshelf: [2, 2, 11], meetingTable: [1, 12, 3], backdoor: [1, 17, 4],
      poster: [1, 2, 11], toilet: [2, 4, 12], trashWC: [2, 5, 12], trash1F: [1, 12, 11] }[loc.target];
    face(g, ...tiles);
  }
}

// 開到第一堂課中（17:00），學生都坐好了
function inClass(seed = 3, managerId = 'female') {
  const g = createGame({ managerId, seed });
  g.events.active.length = 0;
  runUntil(g, hm(17), { speed: 4 });
  g.events.active.length = 0; // 把自然觸發的事件清掉，測試自己產生
  g.events.lastSpawnAbs = -1e9;
  return g;
}

const free = g => { g.player.busyUntil = null; };

test('every definition normalizes to steps whose choices exist', () => {
  for (const def of DEFS.values()) {
    assert.ok(def.steps.length >= 1, def.id);
    for (const s of def.steps) assert.ok(s.choices.length >= 1, `${def.id}/${s.id}`);
  }
  assert.equal([...DEFS.values()].filter(d => d.kind === 'event').length, 41);
});

test('perDay converts to a per-check chance over the trigger window', () => {
  // S1：三個時段共 270 分鐘 = 54 個檢查點
  const k = CONFIG.events.perDayScale; // 全體事件頻率的平衡倍數
  assert.ok(Math.abs(chancePerCheck(DEFS.get('S1')) - (DEFS.get('S1').trigger.perDay * k) / 54) < 1e-12);
  assert.ok(Math.abs(chancePerCheck(DEFS.get('A3')) - (DEFS.get('A3').trigger.perDay * k) / 84) < 1e-12);
});

test('trigger determinism: same seed at different frame rates gives the same events', () => {
  const run = (fps) => {
    const g = createGame({ managerId: 'female', seed: 11 });
    const log = [];
    for (let d = 0; d < 4; d++) {
      while (!g.clock.ended) {
        for (const e of stepGame(g, 1000 / fps, { speed: 25 })) {
          if (e.type === 'eventSpawned' || e.type === 'eventTimeout') log.push(`${e.at}:${e.type}:${e.title}`);
        }
      }
      log.push(JSON.stringify(g.students.map(s => s.satisfaction)));
      advanceDay(g);
    }
    return log;
  };
  const a = run(60);
  assert.ok(a.filter(x => x.includes('eventSpawned')).length >= 5, 'some events happened');
  assert.deepEqual(run(24), a);
  assert.deepEqual(run(144), a);
});

test('checkpoints land exactly on multiples of 5 minutes', () => {
  const g = createGame({ managerId: 'female', seed: 2 });
  const seen = [];
  while (g.clock.minute < hm(15)) stepGame(g, 17, { speed: 7, onCheckpoint: (s, m) => { seen.push(m); } });
  assert.deepEqual(seen.slice(0, 4), [845, 850, 855, 860]);
});

test('requires: studentSeated binds a seated student and skips already-bound ones', () => {
  const g = createGame({ managerId: 'female', seed: 3 });
  assert.equal(REQUIRES.studentSeated(g, createRng(1)), false, 'nobody seated at 14:00');
  const h = inClass();
  const rng = createRng(5);
  const b = REQUIRES.studentSeated(h, rng);
  assert.ok(b && activeSession(h, b.studentId).status === 'seated');
  // 全部的人都被綁了 → 沒有對象
  const seated = h.today.sessions.filter(s => s.status === 'seated');
  for (const s of seated) h.events.active.push({ id: `x${s.studentId}`, defId: 'S1', kind: 'event', bind: { studentId: s.studentId, seat: s.seat }, deadlineAbs: 1e9, startedAbs: 0, step: 'main', flags: {} });
  assert.equal(REQUIRES.studentSeated(h, rng), false);
});

test('requires: teacherUpstairs / canEnroll / notLastDay', () => {
  const g = inClass();
  const t = REQUIRES.teacherUpstairs(g, createRng(1));
  assert.ok(t && g.npcs.find(n => n.id === t.npcId).floor === 2);
  assert.equal(REQUIRES.canEnroll(g), true);
  assert.equal(REQUIRES.notLastDay(g), true);
  g.clock.day = 20;
  assert.equal(REQUIRES.notLastDay(g), false);
});

test('no duplicate events per target, and the same event is never active twice', () => {
  const g = inClass();
  const a = spawnEvent(g, 'S1');
  assert.ok(a);
  assert.equal(spawnEvent(g, 'S1'), null, 'same definition already active');
  for (let i = 0; i < 20; i++) {
    const b = spawnEvent(g, 'S4', { allowDuplicate: true });
    if (!b) break;
  }
  const ids = g.events.active.map(i => i.bind.studentId);
  assert.equal(new Set(ids).size, ids.length);
});

test('cap: no new events while maxActive events are active (system tasks do not count)', () => {
  const g = inClass();
  for (const id of ['S1', 'S4', 'A3']) assert.ok(spawnEvent(g, id));
  g.tasks.push({ id: 'm1', type: 'parentMeeting', studentId: 1, status: 'pending' });
  for (const def of DEFS.values()) if (def.trigger) def.trigger._saved = def.trigger.perDay, def.trigger.perDay = 1000;
  try {
    for (let i = 0; i < 6; i++) advanceGame(g, 5);
  } finally {
    for (const def of DEFS.values()) if (def.trigger) def.trigger.perDay = def.trigger._saved, delete def.trigger._saved;
  }
  const events = g.events.active.filter(i => i.kind === 'event');
  assert.ok(events.length <= 3);
  assert.ok(g.events.active.some(i => i.defId === 'meetingCall'), 'task spawned regardless of cap');
});

test('timeout applies onTimeout effects to the session delta and removes the instance', () => {
  const g = inClass();
  const inst = spawnEvent(g, 'S1');
  const s = activeSession(g, inst.bind.studentId);
  const before = s.delta;
  assert.equal(inst.deadlineAbs % 5, 0, 'deadlines sit on checkpoints');
  assert.ok(inst.deadlineAbs >= nowAbs(g) + 15 && inst.deadlineAbs < nowAbs(g) + 20);
  const out = advanceGame(g, inst.deadlineAbs - nowAbs(g));
  assert.ok(!g.events.active.includes(inst));
  assert.ok(s.delta <= before - 1, 'session delta dropped');
  assert.ok(out.some(e => e.type === 'eventTimeout'));
  assert.equal(g.events.history[0].outcome, 'timeout');
  assert.ok(s.incidents >= 1, 'a student event counts as an incident (no +2%)');
});

test('roll chance: interview tag adds the female bonus, capped at 0.95', () => {
  const f = createGame({ managerId: 'female', seed: 1 });
  const m = createGame({ managerId: 'male', seed: 1 });
  assert.equal(rollChance(f, { base: 0.6, tag: 'interview' }), 0.6 + MANAGERS.female.traits.interviewBonus);
  assert.equal(rollChance(m, { base: 0.6, tag: 'interview' }), 0.6);
  assert.equal(rollChance(f, { base: 0.9, tag: 'interview' }), 0.95);
  assert.equal(rollChance(f, { base: 0.6 }), 0.6);
});

test('roll picks the success or failure branch from the rng', () => {
  const g = inClass();
  const results = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    g.events.active.length = 0;
    free(g);
    const inst = spawnEvent(g, 'A3');
    const r = choose(g, inst.id, 1, { rng: createRng(seed) }); // 拍兩下（30%）
    results.add(r.success);
    if (r.success) assert.ok(!g.events.active.includes(inst));
    else assert.equal(inst.step, 'main', 'failure loops back to the same step');
  }
  assert.deepEqual([...results].sort(), [false, true]);
});

test('costMinutes locks the player; facility tag scales by facilityTimeMult', () => {
  const g = inClass(3, 'male');
  const inst = spawnEvent(g, 'A3');
  assert.equal(choiceCost(g, DEFS.get('A3'), DEFS.get('A3').steps[0].choices[0]), 8); // 10 × 0.8
  const start = g.clock.minute;
  const r = choose(g, inst.id, 0);
  assert.ok(r.ok);
  assert.equal(g.player.busyUntil, start + 8);
  assert.equal(isBusy(g), true);
  const other = spawnEvent(g, 'S1');
  assert.equal(choose(g, other.id, 1).reason, 'busy');
  advanceGame(g, 8);
  assert.equal(isBusy(g), false);
  assert.ok(choose(g, other.id, 1).ok);
});

test('soothe tag multiplies satisfaction gains by sootheMult', () => {
  for (const [mgr, want] of [['female', gain(15, MANAGERS.female.traits.sootheMult)], ['male', gain(15, MANAGERS.male.traits.sootheMult)]]) {
    const g = inClass(3, mgr);
    const inst = spawnEvent(g, 'S1');
    const s = activeSession(g, inst.bind.studentId);
    const st = g.students.find(x => x.id === s.studentId);
    st.satisfaction = 50;
    s.delta = 0;
    choose(g, inst.id, 0); // +15
    assert.equal(s.delta, want, mgr);
  }
});

test('steps: S4 ask → bookshelf → back to the seat, eventAt follows the current step', () => {
  const g = inClass();
  const inst = spawnEvent(g, 'S4');
  faceInst(g, inst);
  assert.equal(eventAt(g, g.player), inst);
  assert.ok(choose(g, inst.id, 0).ok);
  assert.equal(inst.step, 'shelf');
  assert.equal(playerMatches(g, inst, g.player), false, 'still at the seat, the step moved to the bookshelf');
  faceInst(g, inst);
  assert.equal(eventAt(g, g.player), inst);
  choose(g, inst.id, 0);
  free(g);
  assert.equal(inst.step, 'returnOld');
  faceInst(g, inst);
  const s = activeSession(g, inst.bind.studentId);
  const before = s.delta;
  choose(g, inst.id, 0);
  assert.ok(!g.events.active.includes(inst));
  assert.equal(s.delta, before + gain(5));
  assert.equal(g.events.history[0].outcome, 'done');
});

test('choice `when`: copier route hidden after the copier breaks', () => {
  const g = inClass();
  const inst = spawnEvent(g, 'S4');
  assert.equal(availableChoices(g, inst).length, 3);
  g.today.flags.copierDown = true;
  assert.deepEqual(availableChoices(g, inst).map(c => c.index), [0, 2]);
  assert.equal(choose(g, inst.id, 1).reason, 'invalid');
});

test('a seat event ends (as a timeout) when the student leaves at the end of the slot', () => {
  const g = inClass();
  const inst = spawnEvent(g, 'S9');
  advanceGame(g, hm(18) - g.clock.minute + 1);
  assert.ok(!g.events.active.includes(inst));
});

test('effects: enroll and weeklySessions', () => {
  const g = inClass();
  const n = enrolledCount(g);
  const st = SM.enrollStudent(g, createRng(4));
  assert.ok(st);
  assert.equal(enrolledCount(g), n + 1);
  assert.ok(g.schedule.filter(e => e.studentId === st.id).length >= 1);
  assert.equal(g.enrolledTotal, 1);
  const sid = g.students[0].id;
  const k = g.schedule.filter(e => e.studentId === sid).length;
  const r = SM.addWeeklySession(g, sid, createRng(2));
  assert.ok(r);
  assert.equal(g.schedule.filter(e => e.studentId === sid).length, k + 1);
  assert.equal(g.students[0].weeklySessions, 3);
  // 新的那堂不跟原本的課同一天
  const days = g.schedule.filter(e => e.studentId === sid).map(e => e.weekday);
  assert.equal(new Set(days).size, days.length);
});

test('T1: teacher absent lowers capacity; rescheduling fits the day back under capacity', () => {
  const g = createGame({ managerId: 'female', seed: 9 });
  g.events.active.length = 0;
  runUntil(g, hm(14, 30), { speed: 4 });
  g.events.active.length = 0;
  const cap0 = slotCapacity(g, g.clock.day, 1);
  const inst = spawnEvent(g, 'T1');
  assert.ok(inst, 'a teacher is resting');
  faceInst(g, inst);
  choose(g, inst.id, 0); // 回家休息
  free(g);
  assert.ok(g.today.absent.includes(inst.bind.teacherId));
  assert.equal(slotCapacity(g, g.clock.day, 1), cap0 - 4);
  assert.ok(g.npcs.find(n => n.ref === inst.bind.teacherId && n.kind === 'teacher').leaving);
  // 把每個時段塞到超過容量，再調課
  const cap = slotCapacity(g, g.clock.day, 1);
  const load = s => g.today.sessions.filter(x => x.slot === s && x.status !== 'cancelled').length;
    g.today.capacityBonus = -Math.max(0, cap - 1); // 容量剩 1
  SM.rescheduleOverflow(g, createRng(3));
  for (const s of [1, 2, 3]) assert.ok(load(s) <= slotCapacity(g, g.clock.day, s), `slot ${s}`);
});

test('T4: the teacher walks to the back door and 2F students drain until resolved', () => {
  const g = inClass();
  const inst = spawnEvent(g, 'T4');
  assert.ok(inst);
  const npc = g.npcs.find(n => n.id === inst.bind.npcId);
  assert.ok(npc.hold);
  const seated = g.today.sessions.filter(s => s.status === 'seated');
  const before = seated.map(s => s.delta);
  advanceGame(g, 15);
  assert.ok(seated.some((s, i) => s.delta < before[i]), 'drain applied');
  faceInst(g, inst);
  choose(g, inst.id, 0);
  assert.equal(npc.hold, false);
  const mid = seated.map(s => s.delta);
  free(g);
  advanceGame(g, 10);
  assert.deepEqual(seated.map(s => s.delta), mid, 'drain stops after resolving');
});

test('S5: the student walks to the toilet and returns to the seat after resolving', () => {
  const g = inClass();
  const inst = spawnEvent(g, 'S5');
  const s = activeSession(g, inst.bind.studentId);
  const npc = g.npcs.find(n => n.id === npcId(s));
  assert.equal(npc.mode, 'walk');
  advanceGame(g, 10);
  assert.equal(npc.floor, 2);
  assert.deepEqual([npc.x, npc.y], [4, 11]);
  faceInst(g, inst);
  assert.equal(eventAt(g, g.player), inst);
  choose(g, inst.id, 0);
  free(g);
  advanceGame(g, 10);
  assert.equal(npc.mode, 'seated');
  const sp = seatSpot(s.seat);
  assert.deepEqual([npc.x, npc.y], [sp.seat.x, sp.seat.y]);
});

test('parent meeting task: call → book today → parent arrives → interview counts', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.events.active.length = 0;
  const st = g.students[0];
  st.satisfaction = 55;
  st.meetingPending = true;
  g.tasks.push({ id: 'meeting-x', type: 'parentMeeting', studentId: st.id, status: 'pending' });
  advanceGame(g, 5);
  const call = g.events.active.find(i => i.defId === 'meetingCall');
  assert.ok(call);
  faceInst(g, call);
  assert.equal(eventAt(g, g.player), call);
  const choices = availableChoices(g, call);
  assert.equal(choices[0].text, '約今天 14:40');
  choose(g, call.id, choices[0].index);
  free(g);
  assert.equal(g.appointments.length, 1);
  assert.equal(g.tasks.at(-1).status, 'booked');
  // 14:40 家長從門口出發，走到面談桌
  advanceGame(g, hm(14, 40) - g.clock.minute);
  const iv = g.events.active.find(i => i.defId === 'meetingInterview');
  assert.ok(iv);
  const parent = g.npcs.find(n => n.id === iv.bind.npcId);
  assert.equal(parent.kind, 'visitor');
  advanceGame(g, 15);
  assert.deepEqual([parent.floor, parent.x, parent.y], [1, 11, 2]);
  faceInst(g, iv);
  const r = choose(g, iv.id, 0);
  assert.ok(r.ok);
  assert.equal(g.week.interviewsDone, 1);
  assert.equal(st.meetingPending, false);
  assert.equal(g.tasks.at(-1).status, 'done');
  assert.equal(g.appointments.length, 0);
  assert.ok(parent.leaving, 'parent walks out');
});

test('missed appointment: parent leaves, −5%, the task goes back to pending', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.events.active.length = 0;
  const st = g.students[1];
  st.satisfaction = 55;
  g.tasks.push({ id: 'meeting-y', type: 'parentMeeting', studentId: st.id, status: 'pending' });
  advanceGame(g, 5);
  const call = g.events.active.find(i => i.defId === 'meetingCall');
  choose(g, call.id, 0);
  free(g);
  advanceGame(g, hm(16, 0) - g.clock.minute);
  assert.equal(st.satisfaction, 50);
  assert.equal(g.tasks.at(-1).status, 'pending');
  assert.ok(!g.events.active.some(i => i.defId === 'meetingInterview'));
});

test('player-initiated booking from the phone: ephemeral, cancel removes it', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.events.active.length = 0;
  const list = bookableStudents(g);
  assert.ok(list[0].satisfaction <= list.at(-1).satisfaction);
  const inst = startTask(g, 'meetingBook', { studentId: list[0].id });
  assert.ok(g.events.active.includes(inst));
  cancelEvent(g, inst.id);
  assert.ok(!g.events.active.includes(inst));
  const again = startTask(g, 'meetingBook', { studentId: list[0].id });
  choose(g, again.id, 1); // 明天
  assert.equal(g.appointments[0].day, 2);
  assert.ok(!bookableStudents(g).some(s => s.id === list[0].id));
});

test('A1: inspection is scheduled for the next working day with prep tasks; result recorded', () => {
  const g = createGame({ managerId: 'female', seed: 6 });
  g.events.active.length = 0;
  advanceGame(g, 30);
  g.events.active = g.events.active.filter(i => i.kind === 'task');
  const a1 = spawnEvent(g, 'A1');
  choose(g, a1.id, 0);
  free(g);
  assert.equal(g.inspection.day, 2);
  const poster = g.events.active.find(i => i.defId === 'prepPoster');
  const toilet = g.events.active.find(i => i.defId === 'prepToilet');
  assert.equal(poster.deadlineAbs, absMinute(2, hm(15)));
  choose(g, poster.id, 0);
  free(g);
  choose(g, toilet.id, 0);
  free(g);
  assert.ok(!g.events.active.some(i => i.defId === 'prepTrash'), 'trash only after 19:00');
  advanceGame(g, hm(19) - g.clock.minute);
  const trash = g.events.active.find(i => i.defId === 'prepTrash');
  assert.ok(trash);
  assert.equal(trash.step, 'wc');
  choose(g, trash.id, 0);
  free(g);
  choose(g, trash.id, 0);
  free(g);
  assert.deepEqual(g.inspection.flags, { poster: true, trash: true, toilet: true });
  while (!g.clock.ended) advanceGame(g, 5);
  assert.ok(g.inspection, 'survives the night');
  advanceDay(g);
  g.events.active = g.events.active.filter(i => DEFS.get(i.defId).kind === 'task');
  advanceGame(g, hm(15) - g.clock.minute);
  const visit = g.events.active.find(i => i.defId === 'inspectionVisit');
  assert.ok(visit);
  const sat = g.students.map(s => s.satisfaction);
  choose(g, visit.id, 1);
  assert.equal(g.inspections.length, 1);
  assert.equal(g.inspections[0].passed, true);
  assert.equal(g.inspection, null);
  assert.ok(g.students.every((s, i) => s.status !== 'enrolled' || s.satisfaction >= sat[i]));
});

test('A1 without preparation fails the inspection', () => {
  const g = createGame({ managerId: 'female', seed: 6 });
  g.events.active.length = 0;
  const a1 = spawnEvent(g, 'A1');
  choose(g, a1.id, 0);
  while (!g.clock.ended) advanceGame(g, 5);
  advanceDay(g);
  advanceGame(g, hm(15, 30) - g.clock.minute); // 訪查員自己看完（逾時）
  assert.equal(g.inspections[0].passed, false);
});

test('serialization mid-event: restore and finish the steps', () => {
  const g = inClass();
  const inst = spawnEvent(g, 'S4');
  choose(g, inst.id, 1); // 去影印
  free(g);
  const h = deserialize(serialize(g));
  const restored = h.events.active.find(i => i.id === inst.id);
  assert.equal(restored.step, 'copy');
  assert.ok(choose(h, restored.id, 0).ok);
  free(h);
  assert.ok(choose(h, restored.id, 0).ok);
  assert.ok(!h.events.active.some(i => i.id === inst.id));
  assert.equal(serialize(deserialize(serialize(h))), serialize(h));
});

test('day end drops same-day instances and visitors, keeps cross-day prep tasks', () => {
  const g = inClass();
  spawnEvent(g, 'S1');
  spawnEvent(g, 'G1');
  const a1 = spawnEvent(g, 'A1');
  choose(g, a1.id, 0);
  while (!g.clock.ended) advanceGame(g, 5);
  const left = g.events.active.map(i => i.defId).sort();
  assert.ok(left.every(id => id.startsWith('prep')), left.join());
  assert.ok(!g.npcs.some(n => n.kind === 'visitor'));
});

test('tickEvents is a no-op for an empty state at a checkpoint without triggers', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  g.events.active.length = 0;
  g.clock.minute = hm(23);
  assert.deepEqual(tickEvents(g, hm(23)).filter(e => e.type === 'eventSpawned'), []);
});
