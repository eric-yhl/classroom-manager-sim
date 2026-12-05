// 無頭模擬：機器人玩 20 天。每個檢查點把所有事件「瞬間走過去」選第一個可選的選項，檢查不變量。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame, advanceDay, serialize, deserialize } from '../src/core/state.js';
import { availableChoices, choose, isBusy, nowAbs, DEFS } from '../src/core/eventEngine.js';
import { enrolledCount } from '../src/core/students.js';

function bot(state) {
  for (const inst of [...state.events.active].sort((a, b) => a.deadlineAbs - b.deadlineAbs)) {
    if (isBusy(state)) return;
    if (!state.events.active.includes(inst)) continue;
    const c = availableChoices(state, inst)[0];
    if (c) choose(state, inst.id, c.index);
  }
}

function checkInvariants(g, where) {
  for (const s of g.students) {
    assert.ok(Number.isFinite(s.satisfaction), `${where}: NaN satisfaction ${s.name}`);
    assert.ok(s.satisfaction >= 0 && s.satisfaction <= 100, `${where}: satisfaction out of range ${s.satisfaction}`);
  }
  for (const s of g.today.sessions) {
    assert.ok(Number.isFinite(s.delta), `${where}: NaN delta`);
    const st = g.students.find(x => x.id === s.studentId);
    const proj = st.satisfaction + s.delta;
    if (s.status === 'seated' || s.status === 'coming') assert.ok(proj >= 0 && proj <= 100, `${where}: projected ${proj}`);
  }
  const ids = new Set(g.students.filter(s => s.status === 'enrolled').map(s => s.id));
  assert.equal(enrolledCount(g), ids.size);
  for (const e of g.schedule) assert.ok(ids.has(e.studentId), `${where}: schedule references a non-enrolled student`);
  const now = nowAbs(g);
  for (const inst of g.events.active) {
    assert.ok(inst.deadlineAbs > now - 1e-9, `${where}: ${inst.defId} past its deadline`);
    assert.ok(DEFS.get(inst.defId).steps.some(s => s.id === inst.step), `${where}: bad step`);
  }
  const events = g.events.active.filter(i => i.kind === 'event');
  const defs = events.map(i => i.defId);
  assert.equal(new Set(defs).size, defs.length, `${where}: duplicate active event`);
  const students = events.map(i => i.bind.studentId).filter(x => x != null);
  assert.equal(new Set(students).size, students.length, `${where}: two events on one student`);
  const teachers = events.map(i => i.bind.teacherId).filter(x => x != null);
  assert.equal(new Set(teachers).size, teachers.length, `${where}: two events on one teacher`);
  for (const slot of [1, 2, 3]) {
    const n = g.today.sessions.filter(s => s.slot === slot && s.status !== 'cancelled').length;
    assert.ok(n <= 15, `${where}: slot ${slot} over 15 seats`);
  }
}

function play(frameMs, { withBot = true, seed = 2026 } = {}) {
  const g = createGame({ managerId: 'female', seed });
  const days = [];
  let interviews = 0;
  let spawned = 0;
  while (!g.finished) {
    const where = () => `day ${g.clock.day} ${g.clock.minute}`;
    let guard = 0;
    while (!g.clock.ended) {
      const out = stepGame(g, frameMs, {
        speed: 30,
        onCheckpoint: s => {
          if (withBot) bot(s);
          checkInvariants(s, where());
        },
      });
      spawned += out.filter(e => e.type === 'eventSpawned' && e.kind === 'event').length;
      if (++guard > 1e5) throw new Error('day never ended');
    }
    assert.equal(g.npcs.length, 0, 'everybody left at 22:00');
    assert.ok(g.events.active.every(i => i.deadlineAbs > nowAbs(g)), 'only cross-day tasks survive the night');
    const wd = (g.clock.day - 1) % 5;
    if (wd === 4) interviews += g.week.interviewsDone;
    days.push(JSON.stringify({
      day: g.clock.day,
      sat: g.students.map(s => s.satisfaction),
      enrolled: enrolledCount(g),
      hist: g.events.history.map(h => `${h.minute}:${h.title}:${h.outcome}`),
      wk: g.week,
    }));
    // 存檔／讀檔不會壞
    const restored = deserialize(serialize(g));
    assert.equal(serialize(restored), serialize(g));
    advanceDay(g);
  }
  return { g, days, interviews, spawned };
}

test('20-day bot simulation keeps every invariant and is frame-rate independent', () => {
  const a = play(1000 / 60);
  assert.equal(a.g.clock.day, 20);
  assert.ok(a.spawned >= 40, `events happened (${a.spawned})`);
  assert.ok(a.interviews >= 1, 'interviews were counted');
  assert.equal(a.g.interviewsTotal, a.interviews);
  const types = new Set(a.g.events.history.map(h => h.title));
  assert.ok(types.size >= 3);
  const b = play(1000 / 30);
  assert.deepEqual(b.days, a.days);
});

test('20 days with no player: every event times out cleanly', () => {
  const { g, spawned } = play(250, { withBot: false, seed: 99 });
  assert.ok(spawned >= 40);
  assert.equal(g.week.interviewsDone, 0);
  assert.ok(g.students.every(s => Number.isFinite(s.satisfaction)));
});
