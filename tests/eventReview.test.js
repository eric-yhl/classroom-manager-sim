// Phase C 審查發現的問題的回歸測試
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame, advanceGame, advanceDay, serialize, deserialize } from '../src/core/state.js';
import {
  spawnEvent, choose, availableChoices, isBusy, startTask, bookableStudents, eventAt, nowAbs, cancelEvent,
  absMinute, fmt, playerMatches, DEFS,
} from '../src/core/eventEngine.js';
import { createRng, deriveSeed, chance, pick, rand } from '../src/core/rng.js';
import { activeSession, withdraw, enrolledCount } from '../src/core/students.js';
import { slotCapacity } from '../src/core/teachers.js';
import { markerAnchor } from '../src/render/eventMarkers.js';
import { teacherArt } from '../src/data/npcArt.js';
import { runUntil } from './helpers.js';

const hm = (h, m = 0) => h * 60 + m;
const free = g => { g.player.busyUntil = null; };

// ───────── 1. 決定性：不同 fps、不同 speed，事件一樣 ─────────
function randomBot(g, brng) {
  if (isBusy(g)) return;
  for (const inst of [...g.events.active]) {
    if (!g.events.active.includes(inst) || isBusy(g)) continue;
    if (!chance(brng, 0.6)) continue;
    const cs = availableChoices(g, inst);
    if (cs.length) choose(g, inst.id, pick(brng, cs).index);
  }
  if (!isBusy(g) && chance(brng, 0.03)) {
    const list = bookableStudents(g);
    if (list.length) {
      const inst = startTask(g, 'meetingBook', { studentId: pick(brng, list).id });
      const cs = availableChoices(g, inst);
      if (cs.length && chance(brng, 0.7)) choose(g, inst.id, pick(brng, cs).index);
      else cancelEvent(g, inst.id);
    }
  }
}

function trace(seed, frameMs, speed, days, manager = 'female') {
  const g = createGame({ managerId: manager, seed });
  const brng = createRng(deriveSeed(seed, 'bot'));
  const out = [];
  for (let d = 0; d < days; d++) {
    while (!g.clock.ended && !g.finished) { // Phase G：流失變多，隨機機器人可能提早 Game Over
      stepGame(g, frameMs, {
        speed,
        onCheckpoint: s => {
          randomBot(s, brng);
          out.push(`${s.clock.day} ${s.clock.minute} ${s.rng.plan.s} ${s.events.active.map(i => `${i.defId}:${i.step}:${JSON.stringify(i.bind)}`).join('|')} ${s.students.map(x => x.satisfaction).join()}`);
        },
      });
    }
    if (g.finished) break;
    advanceDay(g);
  }
  return out;
}

for (const [seed, speed, days] of [[5393, 10, 13], [5000, 25, 8], [5131, 25, 8], [5524, 25, 20]]) {
  test(`determinism with a checkpoint bot: seed ${seed} speed ${speed} at 144/60/30 fps and 250 ms frames`, () => {
    const a = trace(seed, 1000 / 144, speed, days);
    for (const f of [1000 / 60, 1000 / 30, 250]) {
      const b = trace(seed, f, speed, days);
      const i = b.findIndex((x, k) => x !== a[k]);
      assert.equal(i, -1, `frame ${f.toFixed(2)} ms diverges at ${b[i]?.slice(0, 40)}`);
      assert.equal(b.length, a.length);
    }
  });
}

// ───────── 2. 面談不會過夜、任務不會卡在 booked ─────────
test('interviews never survive the night; unseen appointments send the task back to pending', () => {
  const g = createGame({ managerId: 'female', seed: 7 });
  for (const st of bookableStudents(g).slice(0, 12)) {
    st.satisfaction = 55;
    st.meetingPending = true;
    g.tasks.push({ id: `meeting-${st.id}-1`, type: 'parentMeeting', studentId: st.id, createdDay: 1, createdMinute: 840, status: 'pending' });
    const inst = startTask(g, 'meetingBook', { studentId: st.id });
    choose(g, inst.id, availableChoices(g, inst).find(c => c.text.includes('明天')).index);
    free(g);
  }
  assert.equal(g.appointments.length, 12);
  while (!g.clock.ended) stepGame(g, 250, { speed: 40 });
  advanceDay(g);
  while (!g.clock.ended) stepGame(g, 250, { speed: 40 });
  assert.ok(!g.events.active.some(i => i.defId === 'meetingInterview'), 'no interview left after 22:00');
  assert.equal(g.appointments.length, 0, 'no stale appointments');
  for (const t of g.tasks) assert.notEqual(t.status, 'booked', `${t.id} stuck in booked`);
  for (const i of g.events.active) assert.ok(i.deadlineAbs > nowAbs(g));
});

test('meeting interview deadlines are capped at 22:00', () => {
  const g = createGame({ managerId: 'female', seed: 7 });
  g.clock.minute = hm(21, 40);
  const inst = spawnEvent(g, 'meetingInterview', { bind: { studentId: g.students[0].id } });
  assert.equal(inst.deadlineAbs, absMinute(1, hm(22)));
});

// ───────── 3. 同一位學生不會有兩個預約 ─────────
test('no duplicate appointments: calls skip booked students, book() refuses, P2 success cancels the visit', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.events.active.length = 0;
  const st = g.students[0];
  const b1 = startTask(g, 'meetingBook', { studentId: st.id });
  choose(g, b1.id, 1); // 明天
  free(g);
  assert.equal(g.appointments.length, 1);
  // 之後滿意度掉到 60 以下 → 任務接到已有的預約上，不再出現打電話任務
  st.satisfaction = 55;
  st.meetingPending = true;
  g.tasks.push({ id: 'm-late', type: 'parentMeeting', studentId: st.id, status: 'pending' });
  advanceGame(g, 5);
  assert.ok(!g.events.active.some(i => i.defId === 'meetingCall'));
  assert.equal(g.tasks.at(-1).status, 'booked');
  assert.equal(g.appointments[0].taskId, 'm-late');
  // 硬是再約一次 → 拒絕
  const b2 = startTask(g, 'meetingBook', { studentId: st.id });
  assert.equal(availableChoices(g, b2).length, 0, 'booking choices hidden for an already-booked student');
  assert.equal(choose(g, b2.id, 0).reason, 'invalid');
  assert.equal(g.appointments.length, 1);
  assert.equal(isBusy(g), false);
  cancelEvent(g, b2.id);
  // P2 成功面談 → 原本的預約取消，家長不會再來
  g.events.active.length = 0;
  const p2 = spawnEvent(g, 'P2', { bind: { studentId: st.id } });
  p2.step = 'table';
  const npc = g.npcs.find(n => n.id === p2.bind.npcId);
  npc.arriveAt = 0; // 已經坐好
  // 找一個第一次擲骰就成功的亂數
  let seed = 1;
  while (rand(createRng(seed)) > 0.3) seed++;
  const r2 = choose(g, p2.id, 0, { rng: createRng(seed) });
  assert.equal(r2.success, true);
  assert.equal(g.appointments.length, 0);
  assert.equal(st.meetingPending, false);
});

// ───────── 4. 休會的學生 ─────────
test('withdrawn students: bound instances, extra sessions, booked tasks and appointments are cleaned up', () => {
  const g = createGame({ managerId: 'female', seed: 3 });
  g.events.active.length = 0;
  runUntil(g, hm(17), { speed: 4 });
  g.events.active.length = 0;
  const s = g.today.sessions.find(x => x.status === 'seated');
  const st = g.students.find(x => x.id === s.studentId);
  const inst = spawnEvent(g, 'S1', { bind: { studentId: st.id, seat: s.seat } });
  g.week.extra.push({ studentId: st.id, weekday: 4, slot: 1, seat: 1 });
  g.tasks.push({ id: 'mx', type: 'parentMeeting', studentId: st.id, status: 'booked' });
  g.appointments.push({ id: 'ax', studentId: st.id, taskId: 'mx', day: 2, minute: hm(14, 30), status: 'booked' });
  // 選項的效果讓學生休會（直接扣到 0）
  st.satisfaction = 39;
  const p1 = spawnEvent(g, 'P1', { bind: { studentId: g.students.find(x => x.id !== st.id && x.status === 'enrolled').id } });
  void p1;
  withdraw(g, st);
  advanceGame(g, 5);
  assert.ok(!g.events.active.includes(inst));
  assert.ok(!g.week.extra.some(e => e.studentId === st.id));
  assert.equal(g.tasks.find(t => t.id === 'mx').status, 'cancelled');
  assert.ok(!g.appointments.some(a => a.studentId === st.id));
  assert.ok(g.events.active.every(i => i.bind.studentId == null || g.students.find(x => x.id === i.bind.studentId).status === 'enrolled'));
});

test('a choice that makes its own student withdraw leaves no instance on that student', () => {
  const g = createGame({ managerId: 'female', seed: 3 });
  g.events.active.length = 0;
  const st = g.students[2];
  st.satisfaction = 42;
  const a = spawnEvent(g, 'P1', { bind: { studentId: st.id } });
  g.tasks.push({ id: 'mm', type: 'parentMeeting', studentId: st.id, status: 'pending' });
  const call = spawnEvent(g, 'meetingCall', { bind: { studentId: st.id, taskId: 'mm' } });
  choose(g, a.id, 2); // −6 → 36% → 休會
  assert.equal(st.status, 'withdrawn');
  assert.ok(!g.events.active.includes(call));
});

// ───────── 5. 第 0 列的物件，標記在畫面內 ─────────
test('marker anchors stay inside the canvas for row-0 objects', () => {
  const a = markerAnchor({ kind: 'tile', x: 13, y: 0, tiles: [{ x: 12, y: 0 }, { x: 14, y: 3 }] });
  assert.ok(a.bottom - 18 >= -8, `bubble top ${a.bottom - 18} off-screen`);
  const b = markerAnchor({ kind: 'tile', x: 9, y: 2, tiles: [{ x: 9, y: 2 }] });
  assert.equal(b.bottom, 2 * 16 - 3);
});

// ───────── minors ─────────
test('m1: 「晚點再打」 dismisses without changing anything', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.events.active.length = 0;
  g.tasks.push({ id: 'mz', type: 'parentMeeting', studentId: 1, status: 'pending' });
  advanceGame(g, 5);
  const call = g.events.active.find(i => i.defId === 'meetingCall');
  const later = availableChoices(g, call).find(c => c.text === '晚點再打');
  const r = choose(g, call.id, later.index);
  assert.equal(r.dismissed, true);
  assert.ok(g.events.active.includes(call));
});

test('m2: ephemeral instances are ignored by eventAt and dropped on load', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.events.active.length = 0;
  const inst = startTask(g, 'meetingBook', { studentId: 1 });
  g.player = { ...g.player, floor: 1, x: 8, y: 2, facing: 'right' };
  assert.equal(eventAt(g, g.player), null);
  const h = deserialize(serialize(g));
  assert.ok(!h.events.active.some(i => i.id === inst.id));
});

test('m3: a stale booking choice is rejected as invalid', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.events.active.length = 0;
  const inst = startTask(g, 'meetingBook', { studentId: 1 });
  g.clock.minute = hm(16, 10); // 今天已經約不到了
  assert.equal(choose(g, inst.id, 0).reason, 'invalid');
  assert.equal(availableChoices(g, inst).length, 1);
});

test('m4: inspection prep finishing after the inspection time does not count', () => {
  const g = createGame({ managerId: 'female', seed: 6 });
  g.events.active.length = 0;
  const a1 = spawnEvent(g, 'A1');
  choose(g, a1.id, 0);
  free(g);
  while (!g.clock.ended) advanceGame(g, 5);
  advanceDay(g);
  advanceGame(g, hm(14, 55) - g.clock.minute);
  const poster = g.events.active.find(i => i.defId === 'prepPoster');
  const r = choose(g, poster.id, 0); // 10 分鐘 → 15:05 才弄好
  assert.ok(r.ok);
  assert.equal(g.inspection.flags.poster, false);
});

test('m5: table steps wait until the visitor has arrived', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.events.active.length = 0;
  const t3 = spawnEvent(g, 'T3');
  g.player = { ...g.player, floor: 1, x: 12, y: 4, facing: 'up' };
  assert.equal(playerMatches(g, t3, g.player), false, 'applicant still walking in');
  assert.equal(choose(g, t3.id, 0).reason, 'waiting');
  advanceGame(g, 15);
  assert.equal(playerMatches(g, t3, g.player), true);
  assert.ok(choose(g, t3.id, 1).ok);
});

test('m6: on Friday the booking says 下週一', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.clock.day = 5;
  const inst = startTask(g, 'meetingBook', { studentId: 1 });
  const texts = availableChoices(g, inst).map(c => c.text);
  assert.ok(texts.some(t => t.startsWith('約下週一')), texts.join());
  assert.equal(fmt(g, inst, '{tomorrowWord}'), '下週一');
  g.clock.day = 3;
  assert.equal(fmt(g, inst, '{tomorrowWord}'), '明天');
});

test('m8: T4 drain counts as an incident (no +2%)', () => {
  const g = createGame({ managerId: 'female', seed: 3 });
  g.events.active.length = 0;
  runUntil(g, hm(17), { speed: 4 });
  g.events.active.length = 0;
  for (const s of g.today.sessions) s.incidents = 0;
  spawnEvent(g, 'T4');
  advanceGame(g, 10);
  const seated = g.today.sessions.filter(s => s.status === 'seated');
  assert.ok(seated.length && seated.every(s => s.incidents > 0));
});

test('m8: covering 2F yourself adds capacity only to the covered slot', () => {
  const g = createGame({ managerId: 'female', seed: 9 });
  g.events.active.length = 0;
  runUntil(g, hm(16, 40), { speed: 4 });
  g.events.active.length = 0;
  const inst = spawnEvent(g, 'T1');
  choose(g, inst.id, 0);
  free(g);
  const before = [1, 2, 3].map(s => slotCapacity(g, g.clock.day, s));
  inst.step = 'cover';
  choose(g, inst.id, 0);
  const after = [1, 2, 3].map(s => slotCapacity(g, g.clock.day, s));
  assert.equal(after[0], Math.min(15, before[0] + 4));
  assert.deepEqual(after.slice(1), before.slice(1));
});

test('m8: the reschedule option ignores slots that already started', () => {
  const g = createGame({ managerId: 'female', seed: 9 });
  g.events.active.length = 0;
  runUntil(g, hm(16, 40), { speed: 4 });
  g.events.active.length = 0;
  const inst = spawnEvent(g, 'T1');
  inst.step = 'plan';
  g.today.capacityBonus = -100; // 每堂都爆
  const slots23 = g.today.sessions.filter(s => s.slot !== 1);
  for (const s of slots23) s.status = 'cancelled'; // 只有已開始的第 1 堂超出
  assert.ok(!availableChoices(g, inst).some(c => c.text === '打給家長調課'));
});

test('m8: hired teachers get looks distinct from the original seven', () => {
  const g = createGame({ managerId: 'female', seed: 4 });
  g.events.active.length = 0;
  const inst = spawnEvent(g, 'T3');
  inst.step = 'demo';
  choose(g, inst.id, 0);
  const hired = g.teachers.at(-1);
  assert.ok(hired.look >= 7);
  const base = new Set(g.teachers.slice(0, 7).map(t => JSON.stringify(teacherArt(t.look).palette)));
  assert.ok(!base.has(JSON.stringify(teacherArt(hired.look).palette)));
});

test('sanity: enrolled count unaffected by cleanup', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  assert.equal(enrolledCount(g), 20);
  void activeSession;
});

test('a parent who cannot get the table within maxArrivalDelay reschedules (task back to pending)', () => {
  const g = createGame({ managerId: 'female', seed: 7 });
  g.events.active.length = 0;
  const st = g.students[0];
  g.tasks.push({ id: 'mq', type: 'parentMeeting', studentId: st.id, status: 'booked' });
  g.appointments.push({ id: 'aq', studentId: st.id, taskId: 'mq', day: 1, minute: hm(14, 30), status: 'booked' });
  const blocker = spawnEvent(g, 'T3'); // 佔住面談桌
  blocker.deadlineAbs = absMinute(1, hm(20));
  advanceGame(g, hm(15, 35) - g.clock.minute);
  assert.equal(g.appointments.length, 0);
  assert.equal(g.tasks.find(t => t.id === 'mq').status, 'pending');
});
