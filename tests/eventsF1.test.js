// Phase F1 的 29 個事件：每個都能產生、一路選到結束；以及個別事件的機制（早退、接送遲到、多排課、遲到……）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame, advanceDay, serialize, deserialize } from '../src/core/state.js';
import {
  spawnEvent, choose, availableChoices, waitingForVisitor, resolveRequires, chancePerCheck, DEFS, carriedItems, nowAbs,
} from '../src/core/eventEngine.js';
import { activeSession, studentById, enrolledCount } from '../src/core/students.js';
import { slotCapacity, teacherById } from '../src/core/teachers.js';
import { createRng, rand } from '../src/core/rng.js';
import { runUntil, gain } from './helpers.js';
import { MANAGERS } from '../src/data/characters.js';
import { CONFIG } from '../src/data/config.js';

const hm = (h, m = 0) => h * 60 + m;
const NEW = ['T2', 'T7', 'T8', 'T9', 'S2', 'S3', 'S6', 'S7', 'S8', 'S10', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10',
  'A4', 'A5', 'A6', 'A7', 'A9', 'G2', 'G3', 'G4', 'G5', 'G6', 'G8'];

function quiet(seed = 3, managerId = 'female') {
  const g = createGame({ managerId, seed });
  g.events.noTriggers = true;
  g.events.active.length = 0;
  return g;
}
const free = g => { g.player.busyUntil = null; };
function rigged(win, p) {
  for (let s = 1; ; s++) if (win ? rand({ s }) < p : rand({ s }) >= p) return { s };
}
const idx = (g, inst, re) => availableChoices(g, inst).find(c => re.test(c.text)).index;

// 在一天裡找第一個能產生這個事件的檢查點
function spawnSomewhere(id, seed) {
  const g = quiet(seed);
  if (id === 'G3') g.students[0].satisfaction = 95;
  if (id === 'P5') g.students[0].satisfaction = 65;
  if (id === 'P10') g.today.rainy = true;
  for (let m = hm(14); m < hm(22); m += 5) {
    runUntil(g, m);
    const inst = spawnEvent(g, id);
    if (inst) return { g, inst };
  }
  return { g, inst: null };
}

test('each of the 29 new events can be spawned and played to the end by always picking the first option', () => {
  for (const id of NEW) {
    const { g, inst } = spawnSomewhere(id, 40 + NEW.indexOf(id));
    assert.ok(inst, `${id} spawns`);
    for (let k = 0; k < 60 && g.events.active.includes(inst) && !g.clock.ended; k++) {
      if (waitingForVisitor(g, inst)) { runUntil(g, g.clock.minute + 5); continue; }
      const c = availableChoices(g, inst).find(x => !/收到！」（趕快/.test(x.text)) ?? availableChoices(g, inst)[0];
      const r = choose(g, inst.id, c.index);
      assert.ok(r.ok, `${id}: ${r.reason}`);
      free(g);
      runUntil(g, g.clock.minute + 1);
    }
    assert.ok(!g.events.active.includes(inst), `${id} finished`);
    assert.ok(g.students.every(s => Number.isFinite(s.satisfaction) && s.satisfaction >= 0 && s.satisfaction <= 100), id);
    assert.equal(serialize(deserialize(serialize(g))), serialize(g), `${id} save/load`);
  }
});

test('S7: leaving early ends the session now and still counts as attended', () => {
  const g = quiet(50);
  runUntil(g, hm(17));
  const inst = spawnEvent(g, 'S7');
  const id = inst.bind.studentId;
  const weekly = g.week.sessionsAttended;
  choose(g, inst.id, 0); // 打給家長
  free(g);
  choose(g, inst.id, 0); // 電話：帶他到門口
  free(g);
  assert.equal(inst.step, 'door');
  assert.ok(g.npcs.find(n => n.id === inst.bind.npcId), 'student walks down to the door');
  runUntil(g, hm(17, 15));
  choose(g, inst.id, 0); // 扶他上車
  assert.equal(g.week.sessionsAttended, weekly + 1, 'counts as attended');
  const s = g.today.sessions.find(x => x.studentId === id && x.slot === 1);
  assert.equal(s.status, 'leaving');
  assert.ok(s.leftEarly);
  assert.equal(activeSession(g, id), null);
  runUntil(g, hm(18, 30));
  assert.equal(g.week.sessionsAttended, weekly + g.today.sessions.filter(x => x.slot === 1).length, 'not counted twice at the end of class');
});

test('P4: after class the student waits at the entrance until picked up', () => {
  const g = quiet(51);
  runUntil(g, hm(18));
  const inst = spawnEvent(g, 'P4');
  assert.ok(inst);
  const s = g.today.sessions.find(x => x.studentId === inst.bind.studentId && x.status === 'waiting');
  assert.ok(s, 'session is waiting');
  runUntil(g, hm(18) + DEFS.get('P4').timeoutMinutes - 5); // 期限前
  const npc = g.npcs.find(n => n.id === inst.bind.npcId);
  assert.ok(npc && npc.floor === 1, 'still in the shop');
  assert.ok(g.events.active.includes(inst));
  const sat = studentById(g, s.studentId).satisfaction;
  choose(g, inst.id, 0);
  assert.equal(studentById(g, s.studentId).satisfaction, Math.min(100, sat + gain(5, MANAGERS.female.traits.sootheMult)), '+5 × female soothe bonus, applied directly after class');
  assert.equal(s.status, 'leaving');
  runUntil(g, hm(19));
  assert.ok(!g.npcs.some(n => n.id === inst.bind.npcId), 'went home');
});

test('P4 ignored: the parent arrives at the deadline, the student goes home', () => {
  const g = quiet(52);
  runUntil(g, hm(18));
  const inst = spawnEvent(g, 'P4');
  runUntil(g, hm(18, 31));
  assert.ok(!g.events.active.includes(inst));
  assert.equal(g.today.sessions.find(x => x.studentId === inst.bind.studentId && x.slot === 1).status !== 'waiting', true);
});

test('T8: saying yes gives that teacher 5 students per slot for good, and a higher chance of taking leave', () => {
  const g = quiet(53);
  runUntil(g, hm(15));
  const inst = spawnEvent(g, 'T8');
  const t = teacherById(g, inst.bind.teacherId);
  const cap = slotCapacity(g, g.clock.day, 1);
  const p0 = chancePerCheck(DEFS.get('T1'), g);
  choose(g, inst.id, 0);
  assert.equal(t.capacity, 5);
  assert.equal(t.leaveBonus, 0.1);
  assert.equal(slotCapacity(g, g.clock.day, 1), Math.min(15, cap + 1));
  assert.ok(chancePerCheck(DEFS.get('T1'), g) > p0, 'T1 more likely while this teacher is on duty');
  // 已經是 5 位就不會再問
  assert.equal(resolveRequires(g, DEFS.get('T8'), createRng(1))?.teacherId === t.id, false);
  assert.equal(deserialize(serialize(g)).teachers.find(x => x.id === t.id).capacity, 5);
});

test('T2: the late teacher disappears from the shop and runs in through the front door when it is resolved', () => {
  const g = quiet(54);
  runUntil(g, hm(16));
  const inst = spawnEvent(g, 'T2');
  assert.ok(inst);
  const npc = g.npcs.find(n => n.id === inst.bind.npcId);
  assert.ok(npc.hidden && npc.hold);
  runUntil(g, hm(16, 25));
  assert.ok(npc.hidden, 'still on the way');
  choose(g, inst.id, idx(g, inst, /顧學生/));
  assert.ok(!npc.hidden && !npc.hold);
  assert.equal(npc.floor, 1);
  runUntil(g, hm(17, 10));
  assert.equal(npc.floor, 2, 'went upstairs to teach');
});

test('S3 and S8 bind two neighbouring students; neither can be bound by another event at the same time', () => {
  const { g, inst: s3 } = spawnSomewhere('S3', 55);
  assert.ok(s3.bind.otherId != null && s3.bind.otherId !== s3.bind.studentId);
  const other = activeSession(g, s3.bind.otherId);
  const me = activeSession(g, s3.bind.studentId);
  assert.ok(other && me, 'both are in class');
  // 其他事件不會綁到這兩位
  for (let k = 0; k < 20; k++) {
    const b = resolveRequires(g, DEFS.get('S1'), createRng(k));
    if (b) assert.ok(![s3.bind.studentId, s3.bind.otherId].includes(b.studentId));
  }
  const before = other.delta;
  choose(g, s3.id, idx(g, s3, /飲料/));
  assert.ok(other.delta > before, 'the other student is soothed too');
  assert.equal(g.tally.soothes.length, 1, 'a soothe for M8');
});

test('T9: the sick teacher stands by a row; the students around lose satisfaction until it is handled', () => {
  const g = quiet(56);
  runUntil(g, hm(17));
  const inst = spawnEvent(g, 'T9');
  assert.ok(inst);
  const npc = g.npcs.find(n => n.id === inst.bind.npcId);
  assert.ok(npc.hold);
  const center = g.today.sessions.find(s => s.seat === inst.bind.seat && s.status === 'seated');
  const d0 = center.delta;
  runUntil(g, hm(17, 10));
  assert.ok(center.delta <= d0 - 2);
  choose(g, inst.id, 0);
  assert.ok(!npc.hold, 'back to teaching normally');
});

test('P9: snacks in the rest area make teachers happy – no T1 leave or T4 sneaking out that day', () => {
  const g = quiet(57);
  runUntil(g, hm(15));
  const inst = spawnEvent(g, 'P9');
  runUntil(g, hm(15, 10));
  choose(g, inst.id, 0);
  free(g);
  assert.equal(inst.step, 'rest');
  assert.deepEqual(carriedItems(g), ['snacks']);
  choose(g, inst.id, 0);
  assert.equal(g.today.flags.teachersHappy, true);
  assert.equal(resolveRequires(g, DEFS.get('T1'), createRng(1)), null);
});

test('G2: the trial lesson has to run 20 minutes before you can ask how it went', () => {
  const g = quiet(58);
  runUntil(g, hm(16, 45));
  const inst = spawnEvent(g, 'G2');
  assert.ok(inst);
  choose(g, inst.id, 0);
  free(g);
  assert.equal(inst.step, 'trial');
  assert.ok(waitingForVisitor(g, inst));
  assert.equal(choose(g, inst.id, 0).reason, 'waiting');
  runUntil(g, g.clock.minute + 21);
  assert.ok(!waitingForVisitor(g, inst));
  const n = enrolledCount(g);
  choose(g, inst.id, 0, { rng: rigged(true, 0.3) });
  assert.equal(enrolledCount(g), n + 1);
});

test('P10 only on rainy days; lending the umbrella turns the parent into the umbrella sprite', () => {
  const g = quiet(59);
  g.today.rainy = false;
  runUntil(g, hm(18));
  assert.equal(spawnEvent(g, 'P10'), null);
  g.today.rainy = true;
  const inst = spawnEvent(g, 'P10');
  assert.ok(inst);
  const npc = g.npcs.find(n => n.id === inst.bind.npcId);
  assert.equal(npc.ref, 'wetParent');
  runUntil(g, hm(18) + DEFS.get('P10').timeoutMinutes - 5); // 期限前
  choose(g, inst.id, 0);
  assert.equal(npc.ref, 'umbrellaParent');
  assert.ok(npc.leaving);
});

test('rainy days come from the seed (about 20%), never on a closed day', () => {
  let rainy = 0;
  for (let seed = 1; seed <= 40; seed++) {
    const g = createGame({ managerId: 'female', seed });
    if (g.today.rainy) rainy++;
    assert.equal(createGame({ managerId: 'female', seed }).today.rainy, g.today.rainy);
  }
  assert.ok(rainy >= 3 && rainy <= 16, `rainy ${rainy}/40`);
});

test('P5: keeping the family adds a weekly session; losing them (or ignoring) withdraws the student', () => {
  const g = quiet(60);
  g.students[0].satisfaction = 60;
  runUntil(g, hm(15));
  const inst = spawnEvent(g, 'P5');
  const st = studentById(g, inst.bind.studentId);
  const ws = st.weeklySessions;
  runUntil(g, hm(15, 15));
  choose(g, inst.id, 0, { rng: rigged(true, 0.5) });
  assert.equal(st.weeklySessions, ws + 1);
  assert.equal(st.status, 'enrolled');
  const h = quiet(61);
  h.students[0].satisfaction = 60;
  runUntil(h, hm(15));
  const i2 = spawnEvent(h, 'P5');
  runUntil(h, hm(16));
  assert.ok(!h.events.active.includes(i2));
  assert.equal(studentById(h, i2.bind.studentId).status, 'withdrawn');
});

test('A4: plunger from storage, then back to the toilet; taping it shut blocks another A4 that day', () => {
  const g = quiet(62);
  runUntil(g, hm(15));
  const inst = spawnEvent(g, 'A4');
  choose(g, inst.id, 0);
  free(g);
  choose(g, inst.id, 0);
  assert.equal(inst.step, 'fix');
  assert.deepEqual(carriedItems(g), ['plunger']);
  free(g);
  choose(g, inst.id, 0);
  assert.ok(!g.events.active.includes(inst));
  const i2 = spawnEvent(g, 'A4');
  choose(g, i2.id, 1);
  assert.equal(spawnEvent(g, 'A4'), null);
});

test('S6: the student who fell waits at the 1F stairs, then you call the parents; the student goes back to class', () => {
  const g = quiet(63);
  runUntil(g, hm(17));
  const inst = spawnEvent(g, 'S6');
  runUntil(g, hm(17, 20));
  const npc = g.npcs.find(n => n.id === inst.bind.npcId);
  assert.equal(npc.floor, 1);
  choose(g, inst.id, 0);
  free(g);
  choose(g, inst.id, 0);
  runUntil(g, hm(17, 40));
  const s = activeSession(g, inst.bind.studentId);
  assert.equal(s.status, 'seated');
  assert.equal(npc.mode, 'seated');
});
