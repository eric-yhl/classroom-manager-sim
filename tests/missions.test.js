// 區管加分任務（設計文件 §9.1、§12 missions）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advanceDay, advanceGame, beginMission, serialize, deserialize } from '../src/core/state.js';
import {
  isMissionDay, drawMission, isEligible, issueMission, missionsTick, missionBonus, completeMission, missionStatus,
  activeMissions, windowDays, happyStudents,
} from '../src/core/missions.js';
import { MISSIONS, missionById } from '../src/data/missions.js';
import { deadlineLabel, hasClassIn } from '../src/core/missions.js';
import { choose, availableChoices, absMinute, nowAbs, eventAt, stepLocation, spawnEvent, DEFS, applyEffects } from '../src/core/eventEngine.js';
import { tally } from '../src/core/tally.js';
import { createRng, rand } from '../src/core/rng.js';
import { enrollStudent, activeSession, seatSpot, withdraw } from '../src/core/students.js';
import { autoCompleteTrash } from '../src/core/goals.js';

const hm = (h, m = 0) => h * 60 + m;
const toMinute = (g, minute) => advanceGame(g, minute - g.clock.minute);
function toDay(g, day) {
  while (g.clock.day < day) {
    while (!g.clock.ended) advanceGame(g, 5);
    advanceDay(g);
  }
}
// 讓第 1 天沒有自動發的任務，方便測試指定的任務
function fresh(seed = 1) {
  const g = createGame({ managerId: 'female', seed });
  g.missions = { drawn: [], history: [] };
  g.events.active = g.events.active.filter(i => i.kind !== 'mission');
  g.bonus.missions = 0;
  return g;
}
const rec = (g, id) => g.missions.history.find(h => h.id === id);
// 第一個亂數小於 p（擲骰成功）或大於 p（失敗）的 rng
function rngWhere(pred) {
  for (let s = 1; s < 10000; s++) if (pred(rand(createRng(s)))) return createRng(s);
  throw new Error('no seed');
}

test('missions are issued on days 1, 3, …, 19 at 14:00, deadline the next day at 22:00', () => {
  assert.deepEqual([...Array(20)].map((_, i) => i + 1).filter(isMissionDay), [1, 3, 5, 7, 9, 11, 13, 15, 17, 19]);
  const g = createGame({ managerId: 'female', seed: 4 });
  const r = g.missions.history[0];
  assert.equal(r.day, 1);
  assert.equal(r.issuedAbs, absMinute(1, hm(14)));
  assert.equal(r.deadlineAbs, absMinute(2, hm(22)));
  assert.equal(r.status, 'active');
  // 訊息匣：週目標 → 加分任務（不會擋畫面的通知）
  assert.match(g.inbox[0].title, /週目標/);
  assert.match(g.inbox[1].title, new RegExp(`加分任務：${r.title}`));
  assert.match(g.inbox[1].text, /明天 22:00/);
  toDay(g, 2);
  assert.equal(g.missions.history.filter(h => h.id !== 'M11').length, 1, 'nothing on day 2');
  toDay(g, 3);
  assert.equal(g.missions.history.filter(h => h.id !== 'M11').length, 2);
  assert.equal(g.missions.history.at(-1).day, 3);
});

test('draws are deterministic per (seed, day) and do not touch the day plan', () => {
  const a = createGame({ managerId: 'female', seed: 77 });
  const b = createGame({ managerId: 'male', seed: 77 });
  assert.equal(a.missions.history[0].id, b.missions.history[0].id);
  assert.deepEqual(a.rng.plan, b.rng.plan);
});

test('draw: prefers missions not drawn yet; when all were drawn it repeats from the eligible ones', () => {
  const g = fresh(5);
  for (const s of g.students) s.satisfaction = 80; // M1、M3 不符合
  const ids = MISSIONS.map(m => m.id);
  const day = 1; // 第 2 天是週二 → M10 符合
  g.missions.drawn = ids.filter(id => id !== 'M7');
  for (let s = 0; s < 30; s++) assert.equal(drawMission(g, day, createRng(s)).id, 'M7');
  g.missions.drawn = [...ids];
  const seen = new Set();
  for (let s = 0; s < 300; s++) seen.add(drawMission(g, day, createRng(s)).id);
  assert.deepEqual([...seen].sort(), ['M10', 'M2', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9'].sort());
});

test('eligibility: M1 needs a ≥90% student, M3 a <70% student, M10 a trash day in the window', () => {
  const g = fresh(6);
  for (const s of g.students) s.satisfaction = 80;
  const m = id => missionById(id);
  assert.equal(isEligible(g, m('M1'), 1), false);
  assert.equal(isEligible(g, m('M3'), 1), false);
  g.students[0].satisfaction = 92;
  g.students[1].satisfaction = 55;
  assert.equal(isEligible(g, m('M1'), 1), true);
  assert.equal(isEligible(g, m('M3'), 1), true);
  // 第 5 天（週五）＋第 6 天（週一）沒有倒垃圾日；第 1 天（週一）＋第 2 天（週二）有
  assert.deepEqual(windowDays(19), [19, 20]);
  assert.equal(isEligible(g, m('M10'), 5), false);
  assert.equal(isEligible(g, m('M10'), 1), true);
  assert.equal(isEligible(g, m('M10'), 3), true);
  for (const id of ['M2', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9']) assert.equal(isEligible(g, m(id), 5), true, id);
  // 不符合的題目永遠抽不到（就算其他都抽過了）
  for (const s of g.students) s.satisfaction = 80;
  g.missions.drawn = MISSIONS.map(x => x.id).filter(id => !['M1', 'M3', 'M10'].includes(id));
  for (let s = 0; s < 200; s++) assert.ok(!['M1', 'M3', 'M10'].includes(drawMission(g, 5, createRng(s)).id));
});

test('M2: no timeouts until the deadline → +2; any timeout in the window → failed at once', () => {
  const g = fresh(7);
  const r = issueMission(g, 'M2');
  missionsTick(g);
  assert.equal(r.status, 'active');
  // 期限到了，期間沒有逾時
  g.clock.day = 2;
  g.clock.minute = hm(22);
  missionsTick(g);
  assert.equal(r.status, 'done');
  assert.equal(g.bonus.missions, 2);

  const h = fresh(8);
  const r2 = issueMission(h, 'M2');
  h.clock.minute = hm(17);
  tally(h, 'timeouts', { id: 'e99' });
  missionsTick(h);
  assert.equal(r2.status, 'failed');
  assert.equal(h.bonus.missions, 0);
});

test('M2 counts real event timeouts (not player-opened bookings, not missions)', () => {
  const g = fresh(9);
  const r = issueMission(g, 'M2');
  toMinute(g, hm(16, 40));
  const inst = spawnEvent(g, 'S1');
  assert.ok(inst);
  toMinute(g, hm(17, 30));
  assert.ok(g.tally.timeouts.some(t => t.id === inst.id));
  assert.equal(r.status, 'failed');
});

test('M3: a specific <70% student back to ≥80% → +2; withdrawing fails it', () => {
  const g = fresh(10);
  for (const s of g.students) s.satisfaction = 85;
  g.students[3].satisfaction = 62;
  const r = issueMission(g, 'M3');
  assert.equal(r.bind.studentId, g.students[3].id);
  assert.equal(r.bind.startSat, 62);
  assert.match(g.inbox.at(-1).text, new RegExp(`${g.students[3].name}.*62%`));
  missionsTick(g);
  assert.equal(r.status, 'active');
  g.students[3].satisfaction = 80;
  missionsTick(g);
  assert.equal(r.status, 'done');
  assert.equal(g.bonus.missions, 2);

  const h = fresh(11);
  for (const s of h.students) s.satisfaction = 85;
  h.students[0].satisfaction = 50;
  const r2 = issueMission(h, 'M3');
  withdraw(h, h.students[0]);
  missionsTick(h);
  assert.equal(r2.status, 'failed');
  assert.equal(issueMission(fresh(12), 'M3'), null, 'nobody under 70% → cannot issue');
});

test('M7 two interviews, M8 three different soothed students, M9 one enrolment', () => {
  const g = fresh(13);
  const m7 = issueMission(g, 'M7');
  const m8 = issueMission(g, 'M8');
  const m9 = issueMission(g, 'M9');
  tally(g, 'interviews');
  missionsTick(g);
  assert.equal(m7.status, 'active');
  tally(g, 'interviews');
  tally(g, 'soothes', { studentId: 1 });
  tally(g, 'soothes', { studentId: 1 });
  tally(g, 'soothes', { studentId: 2 });
  missionsTick(g);
  assert.equal(m7.status, 'done');
  assert.equal(m8.status, 'active', 'the same student twice counts once');
  tally(g, 'soothes', { studentId: 3 });
  enrollStudent(g, createRng(1));
  missionsTick(g);
  assert.equal(m8.status, 'done');
  assert.equal(m9.status, 'done');
  assert.equal(g.bonus.missions, 1 + 1 + 2);
});

test('soothe tally: a kind S1 choice counts, the cold one does not', () => {
  const g = fresh(14);
  g.events.noTriggers = true;
  toMinute(g, hm(16, 40));
  const inst = spawnEvent(g, 'S1');
  choose(g, inst.id, 2); // 「哭完記得把講義寫完喔」
  assert.equal(g.tally.soothes?.length ?? 0, 0);
  toMinute(g, hm(17, 10));
  const inst2 = spawnEvent(g, 'S1');
  choose(g, inst2.id, 0); // 蹲下來陪他聊聊
  assert.equal(g.tally.soothes.length, 1);
  assert.equal(g.tally.soothes[0].studentId, inst2.bind.studentId);
});

test('interviews done through the meeting effect are tallied (and still count for the week)', () => {
  const g = fresh(15);
  const r = issueMission(g, 'M7');
  const before = g.week.interviewsDone;
  applyEffects(g, { id: 'x', bind: {}, flags: {} }, { interviewsDone: 1 });
  applyEffects(g, { id: 'y', bind: {}, flags: {} }, { interviewsDone: 1 });
  assert.equal(g.tally.interviews.length, 2);
  assert.equal(g.week.interviewsDone, before + 2);
  missionsTick(g);
  assert.equal(r.status, 'done');
});

test('M10: personally done before 19:10 counts; 19:10 or later, or a typhoon auto-complete, does not', () => {
  const g = fresh(16);
  const r = issueMission(g, 'M10');
  toDay(g, 2);
  // 颱風停課自動完成（A7）不算
  autoCompleteTrash(g, 2);
  missionsTick(g);
  assert.equal(r.status, 'active');
  assert.equal(g.tally.trash?.length ?? 0, 0);
  // 親自倒完但 19:12
  g.clock.minute = hm(19, 12);
  tally(g, 'trash', { day: 2, minute: hm(19, 12) });
  missionsTick(g);
  assert.equal(r.status, 'active');
  tally(g, 'trash', { day: 2, minute: hm(19, 8) });
  missionsTick(g);
  assert.equal(r.status, 'done');
});

test('M10 end-to-end: the trash run records the finishing minute', () => {
  const g = fresh(17);
  const r = issueMission(g, 'M10');
  toDay(g, 2);
  toMinute(g, hm(19));
  const run = g.events.active.find(i => i.defId === 'trashRun');
  choose(g, run.id, 0); // 收一袋（2 分）
  advanceGame(g, 2);
  choose(g, run.id, 0); // 第二袋
  advanceGame(g, 2);
  assert.equal(run.step, 'door');
  choose(g, run.id, 0); // 19:04 拿到門口（1 分）→ 19:05
  assert.equal(g.tally.trash.length, 1);
  assert.ok(g.tally.trash[0].minute < hm(19, 10));
  toMinute(g, hm(19, 15));
  assert.equal(r.status, 'done');
});

test('M4: storage → poster completes the mission (+1); the instance is a mission, not an event', () => {
  const g = fresh(18);
  const r = beginMission(g, 'M4');
  const inst = g.events.active.find(i => i.id === r.instId);
  assert.equal(inst.kind, 'mission');
  assert.equal(inst.deadlineAbs, r.deadlineAbs);
  assert.equal(stepLocation(g, inst).floor, 2);
  choose(g, inst.id, 0);
  assert.equal(inst.step, 'hang');
  toMinute(g, hm(14, 10));
  choose(g, inst.id, 0);
  assert.equal(r.status, 'done');
  assert.equal(g.bonus.missions, 1);
  assert.ok(!g.events.active.includes(inst));
  assert.equal(missionStatus(g).length, 0);
});

test('M5: five photo spots in order', () => {
  const g = fresh(19);
  const r = beginMission(g, 'M5');
  const inst = g.events.active.find(i => i.id === r.instId);
  const floors = [];
  for (let k = 0; k < 5; k++) {
    floors.push(stepLocation(g, inst).tiles[0].floor);
    assert.equal(missionStatus(g)[0].progress, `${k}/5`);
    assert.equal(choose(g, inst.id, 0).ok, true);
    advanceGame(g, 5);
  }
  assert.deepEqual(floors, [1, 1, 1, 2, 2]);
  assert.equal(r.status, 'done');
});

test('M6: 30 minutes in the storage room; if that would end after the deadline it does not count', () => {
  const g = fresh(20);
  const r = beginMission(g, 'M6');
  const inst = g.events.active.find(i => i.id === r.instId);
  assert.equal(availableChoices(g, inst)[0].cost, 30);
  choose(g, inst.id, 0);
  assert.equal(g.player.busyUntil, hm(14) + 30);
  assert.equal(r.status, 'done');

  const h = fresh(21);
  const r2 = beginMission(h, 'M6');
  toDay(h, 2);
  toMinute(h, hm(21, 40));
  const inst2 = h.events.active.find(i => i.id === r2.instId);
  choose(h, inst2.id, 0);
  assert.equal(r2.status, 'active');
  toMinute(h, hm(22));
  assert.equal(r2.status, 'failed');
});

test('M1: invite a ≥90% seated student; a refusal marks them and you can try someone else', () => {
  const g = fresh(22);
  toMinute(g, hm(16, 45));
  const seated = g.today.sessions.filter(s => activeSession(g, s.studentId));
  assert.ok(seated.length >= 2);
  for (const s of g.students) s.satisfaction = 70;
  const [a, b] = seated;
  g.students.find(s => s.id === a.studentId).satisfaction = 95;
  g.students.find(s => s.id === b.studentId).satisfaction = 92;
  const r = beginMission(g, 'M1');
  const inst = g.events.active.find(i => i.id === r.instId);
  assert.equal(stepLocation(g, inst).tiles.length, 2);
  // 站在 a 的座位旁邊、面對他
  const sp = seatSpot(a.seat);
  g.player = { ...g.player, ...sp.aisle, facing: sp.aisle.y > sp.seat.y ? 'up' : 'down' };
  assert.equal(eventAt(g, g.player)?.id, inst.id);
  const fail = choose(g, inst.id, 0, { rng: rngWhere(x => x > 0.99) });
  assert.equal(fail.success, false);
  assert.equal(inst.flags[`asked${a.studentId}`], true);
  assert.equal(stepLocation(g, inst).tiles.length, 1, 'a is not asked again');
  assert.equal(eventAt(g, g.player), null);
  toMinute(g, hm(16, 55));
  const ok = choose(g, inst.id, 0, { rng: rngWhere(x => x < 0.01) });
  assert.equal(ok.success, true);
  assert.equal(inst.bind.happyId, b.studentId);
  assert.equal(r.status, 'done');
  assert.equal(g.bonus.missions, 2);
  assert.ok(happyStudents(g).length >= 2);
});

test('mission deadline: an instance mission times out (no M2/M11 timeout tally) and is recorded as failed', () => {
  const g = fresh(23);
  const r = beginMission(g, 'M4');
  toDay(g, 2);
  toMinute(g, hm(22));
  assert.equal(r.status, 'failed');
  assert.ok(!g.events.active.some(i => i.id === r.instId));
  assert.ok(!(g.tally.timeouts ?? []).some(t => t.id === r.instId));
  // 跨過夜晚還在（期限是隔天）
  const h = fresh(24);
  const r2 = beginMission(h, 'M5');
  toDay(h, 2);
  assert.ok(h.events.active.some(i => i.id === r2.instId));
});

test('the mission bonus is capped at +10', () => {
  const g = fresh(25);
  for (let k = 0; k < 8; k++) {
    const r = issueMission(g, 'M9');
    completeMission(g, r);
  }
  assert.equal(missionBonus(g), 10);
  assert.equal(g.bonus.missions, 10);
  assert.equal(g.missions.history.at(-1).awarded, 0);
  assert.equal(activeMissions(g).length, 0);
});

test('mission state survives save/load', () => {
  const g = fresh(26);
  const r = beginMission(g, 'M5');
  const inst = g.events.active.find(i => i.id === r.instId);
  choose(g, inst.id, 0);
  const h = deserialize(serialize(g));
  advanceGame(h, 5);
  const i2 = h.events.active.find(i => i.id === r.instId);
  assert.equal(i2.step, 'p2');
  assert.equal(missionStatus(h)[0].progress, '1/5');
});

test('mission instance data: titles, steps and locations are valid', () => {
  for (const m of MISSIONS) {
    assert.ok(m.title && m.short && m.brief && m.points > 0, m.id);
    assert.ok(m.instance || m.check, `${m.id}: either an instance or a counter check`);
    if (m.instance) assert.equal(DEFS.get(m.id).kind, 'mission');
  }
  assert.equal(MISSIONS.length, 10);
  assert.deepEqual(MISSIONS.map(m => m.points), [2, 2, 2, 1, 1, 1, 1, 1, 2, 1]);
  assert.equal(nowAbs(fresh(1)), absMinute(1, hm(14)));
});

test('Friday missions say 下週一 (inbox, deadline label, M2 brief)', () => {
  const g = fresh(27);
  toDay(g, 5);
  g.missions = { drawn: [], history: [] };
  const r = issueMission(g, 'M2');
  assert.equal(deadlineLabel(g, r), '下週一 22:00 前');
  assert.match(g.inbox.at(-1).text, /到下週一 22:00/);
  assert.match(g.inbox.at(-1).text, /期限：下週一 22:00 前/);
  const h = fresh(28);
  const r2 = issueMission(h, 'M2');
  assert.equal(deadlineLabel(h, r2), '明天 22:00 前');
});

test('busy actions count when they finish: a soothe that ends after the deadline does not count', () => {
  const g = fresh(29);
  toMinute(g, hm(16, 40));
  const r = issueMission(g, 'M8');
  const inst = spawnEvent(g, 'S1');
  choose(g, inst.id, 0); // 10 分鐘
  assert.equal(g.tally.soothes[0].abs, absMinute(1, hm(16, 50)), 'recorded at completion');
  // 期限前 5 分鐘開始一個 10 分鐘的安撫 → 做完已經過了期限
  r.deadlineAbs = nowAbs(g) + 5;
  tally(g, 'soothes', { studentId: 991 });
  tally(g, 'soothes', { studentId: 992 }, nowAbs(g) + 10);
  toMinute(g, hm(16, 45));
  assert.equal(r.status, 'failed', 'only 2 of 3 done in time');
});

test('M1 needs a ≥90% student who actually has class in the 2-day window', () => {
  const g = fresh(30);
  for (const s of g.students) s.satisfaction = 80;
  const st = g.students[0];
  st.satisfaction = 95;
  const days = g.schedule.filter(e => e.studentId === st.id).map(e => e.weekday);
  // 找一個期限內（當天、隔天）都沒課的發放日
  const day = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19].find(d => ![d, d + 1].some(x => days.includes((x - 1) % 5)));
  const withClass = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19].find(d => [d, d + 1].some(x => days.includes((x - 1) % 5)));
  assert.ok(day && withClass);
  assert.equal(hasClassIn(g, st.id, day), false);
  assert.equal(isEligible(g, missionById('M1'), day), false);
  assert.equal(isEligible(g, missionById('M1'), withClass), true);
});
