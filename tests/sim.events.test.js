// 無頭模擬：機器人玩 20 天。每個檢查點把所有事件「瞬間走過去」選第一個可選的選項，檢查不變量。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, stepGame, advanceDay, serialize, deserialize } from '../src/core/state.js';
import { availableChoices, choose, isBusy, nowAbs, DEFS, startTask, bookableStudents, cancelEvent } from '../src/core/eventEngine.js';
import { enrolledCount } from '../src/core/students.js';
import { computeScore, gradeOf, goalProgress, isTrashDay } from '../src/core/goals.js';
import { rantPrompt, answerRant, clampComment } from '../src/core/managerVisit.js';
import { missionBonus, activeMissions } from '../src/core/missions.js';
import { CONFIG } from '../src/data/config.js';
import { EVENTS } from '../src/data/events.js';

const EVENT_IDS = EVENTS.map(e => e.id);

function bot(state) {
  // 經理來碎碎念：乖乖聽完（不忙的時候）
  if (rantPrompt(state) && !isBusy(state)) answerRant(state, 'listen');
  // 倒垃圾優先；倒垃圾日 18:30–19:30 不接會忙很久的事（垃圾車不等人）
  const trashSoon = isTrashDay(state.clock.day) && state.clock.minute >= 1110 && state.clock.minute < 1170;
  const order = [...state.events.active].sort((a, b) => (b.defId === 'trashRun') - (a.defId === 'trashRun') || a.deadlineAbs - b.deadlineAbs);
  for (const inst of order) {
    if (isBusy(state)) return;
    if (!state.events.active.includes(inst)) continue;
    // 不選會把教室長綁很久的選項（例如被家長抓住聊 30 分鐘），除非只有那個可以選
    const limit = trashSoon && inst.defId !== 'trashRun' ? 5 : 20;
    const cs = availableChoices(state, inst);
    const c = cs.find(x => x.cost <= limit) ?? (trashSoon ? null : cs[0]);
    if (c) choose(state, inst.id, c.index);
  }
}

// 主動的機器人：本週面談還不夠時，每天 14:05 打電話約一位家長今天面談（玩家會這樣做）
function booker(state, minute) {
  if (minute !== 845 || isBusy(state)) return;
  const need = (state.week.goals?.interviews ?? 0) - state.week.interviewsDone - state.appointments.length;
  if (need <= 0) return;
  const st = bookableStudents(state)[0];
  if (!st) return;
  const inst = startTask(state, 'meetingBook', { studentId: st.id });
  const c = availableChoices(state, inst)[0];
  if (c) choose(state, inst.id, c.index);
  else cancelEvent(state, inst.id);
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
  // 加分任務（§9.1）與經理查店（§9.2）
  assert.equal(g.bonus.missions, missionBonus(g), `${where}: mission bonus`);
  assert.ok(g.bonus.missions >= 0 && g.bonus.missions <= CONFIG.score.missionsMax);
  assert.ok(g.bonus.comment >= -3 && g.bonus.comment <= 3, `${where}: comment`);
  const act = activeMissions(g);
  assert.ok(act.filter(h => h.id !== 'M11').length <= 1, `${where}: one regular mission at a time`);
  for (const h of act) assert.ok(h.deadlineAbs > now - 1e-9, `${where}: ${h.id} active past its deadline`);
  for (const h of g.missions.history) {
    if (h.status !== 'active' && h.id !== 'M11') {
      const inst = g.events.active.find(i => i.id === h.instId);
      assert.ok(!inst, `${where}: ${h.id} finished but its instance is still open`);
    }
  }
  const m = g.manager;
  assert.ok(['scheduled', 'visiting', 'left', 'cancelled'].includes(m.status));
  if (m.status === 'visiting') {
    assert.equal(m.day, g.clock.day);
    assert.ok(g.clock.minute >= CONFIG.manager.arrive && g.clock.minute < CONFIG.manager.leave, `${where}: manager present outside 15–21`);
    assert.ok(g.npcs.some(n => n.id === 'manager'), `${where}: manager npc missing`);
  }
  if (m.status === 'scheduled') assert.ok(m.day >= g.clock.day, `${where}: missed the visit day`);
  if (g.inspection && m.status === 'scheduled') assert.notEqual(g.inspection.day, m.day, `${where}: inspection on the manager day`);
}

function play(frameMs, { withBot = true, seed = 2026, book = false } = {}) {
  const g = createGame({ managerId: 'female', seed });
  const days = [];
  let interviews = 0;
  let spawned = 0;
  while (!g.finished) {
    const where = () => `day ${g.clock.day} ${g.clock.minute}`;
    let guard = 0;
    while (!g.clock.ended && !g.finished) {
      const out = stepGame(g, frameMs, {
        speed: 30,
        onCheckpoint: (s, minute) => {
          if (book) booker(s, minute);
          if (withBot) bot(s);
          checkInvariants(s, where());
        },
      });
      spawned += out.filter(e => e.type === 'eventSpawned' && e.kind === 'event').length;
      if (++guard > 1e5) throw new Error('day never ended');
    }
    if (g.finished) break; // 在籍 < 10：當天就結束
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
      goals: goalProgress(g),
      hist2: g.goalHistory,
      missions: g.missions,
      manager: g.manager,
      bonus: g.bonus,
    }));
    // 存檔／讀檔不會壞
    const restored = deserialize(serialize(g));
    assert.equal(serialize(restored), serialize(g));
    advanceDay(g);
  }
  return { g, days, interviews, spawned, ending: JSON.stringify(g.ending) };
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

test('bot run: 4 weekly evaluations, a graded ending with a consistent score, identical at 60 and 30 fps', t => {
  const a = play(1000 / 60, { seed: 7 });
  const g = a.g;
  assert.equal(g.finished, true);
  assert.equal(g.ending.kind, 'graded');
  assert.equal(g.goalHistory.length, 4);
  assert.deepEqual(g.goalHistory.map(h => h.week), [1, 2, 3, 4]);
  // 機器人每次都會倒垃圾（瞬間走過去）
  for (const h of g.goalHistory) assert.equal(h.goals.find(x => x.id === 'trash').met, true, `week ${h.week} trash`);
  const s = computeScore(g);
  assert.deepEqual(g.ending.score, s);
  assert.equal(s.weekly, g.goalHistory.reduce((x, h) => x + h.points, 0));
  assert.equal(s.total, Math.max(0, s.weekly + s.enrol + s.satisfaction + s.missions + s.comment + s.talks)); // Phase G：區管約談
  assert.equal(g.ending.grade, gradeOf(s.total));
  t.diagnostic(`seed 7 bot: ${JSON.stringify(s)} grade ${g.ending.grade}, weeks ${g.goalHistory.map(h => h.count).join('/')}`);
  const b = play(1000 / 30, { seed: 7 });
  assert.equal(b.ending, a.ending);
  assert.deepEqual(b.days, a.days);
});

test('no player at all: the game ends early (game over, grade D) and identically at 60 and 30 fps', () => {
  const a = play(1000 / 60, { withBot: false, seed: 13 });
  assert.equal(a.g.ending.kind, 'gameover');
  assert.equal(a.g.ending.grade, 'D');
  assert.ok(['streak', 'enrolled'].includes(a.g.ending.reason));
  assert.ok(a.g.clock.day < 20);
  const b = play(1000 / 30, { withBot: false, seed: 13 });
  assert.equal(b.ending, a.ending);
});

test('bot run: ten missions issued on odd days, the manager visits, the ending counts missions and comment', t => {
  const { g } = play(250, { seed: 21 });
  const regular = g.missions.history.filter(h => h.id !== 'M11');
  assert.deepEqual(regular.map(h => h.day), [1, 3, 5, 7, 9, 11, 13, 15, 17, 19]);
  assert.ok(regular.every(h => h.status !== 'active'));
  const ids = regular.map(h => h.id);
  t.diagnostic(`missions ${regular.map(h => `${h.id}${h.status === 'done' ? '✓' : '✗'}`).join(' ')}`);
  assert.ok(regular.some(h => h.status === 'done'), 'the bot finished at least one mission');
  // 優先不重複：永遠符合的任務（M2、M4–M9）還有沒抽過的，就不會重複（M1／M3／M10 不一定符合）
  const ALWAYS = ['M2', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9'];
  ids.forEach((id, k) => {
    const before = ids.slice(0, k);
    if (before.includes(id)) assert.ok(ALWAYS.every(x => before.includes(x)), `early repeat: ${ids.join(',')}`);
  });
  const m = g.manager;
  assert.equal(m.status, 'left');
  assert.ok(m.day >= 6 && m.day <= 19);
  assert.ok(m.rants >= 3);
  assert.equal(g.bonus.comment, clampComment(m.mood));
  const m11 = g.missions.history.find(h => h.id === 'M11');
  assert.ok(m11 && m11.day === m.day && m11.status !== 'active');
  assert.equal(g.ending.score.missions, missionBonus(g));
  assert.equal(g.ending.score.comment, g.bonus.comment);
  t.diagnostic(`manager day ${m.day}: mood ${m.mood} → comment ${m.comment}, M11 ${m11.status}, bonus ${g.bonus.missions}`);
});

test('balance probe: bot scores over several seeds', t => {
  const rows = [];
  for (const [seed, book] of [1, 2, 3, 4, 5].flatMap(x => [[x, false], [x, true]])) {
    const { g } = play(250, { seed, book });
    rows.push(`${book ? 'booking' : 'reactive'} seed ${seed}: ${g.ending.kind} ${g.ending.grade} total ${g.ending.score.total} (weekly ${g.ending.score.weekly}, enrol ${g.ending.score.enrol}, sat ${g.ending.score.satisfaction}, missions ${g.ending.score.missions}, comment ${g.ending.score.comment}) weeks ${g.goalHistory.map(h => h.count).join('/')} enrolled ${g.ending.enrolled}`);
    assert.ok(g.finished);
  }
  for (const r of rows) t.diagnostic(r);
});

test('bot runs over a handful of seeds see all 41 events; a run with a typhoon closure is identical at 60 and 30 fps', t => {
  const seen = new Set();
  let typhoonSeed = null;
  let seeds = 0;
  for (let seed = 101; seed <= 130 && (seen.size < EVENT_IDS.length || typhoonSeed == null); seed++) {
    const { g } = play(250, { seed });
    seeds++;
    for (const [id, n] of Object.entries(g.events.gameCounts)) if (n && EVENT_IDS.includes(id)) seen.add(id);
    if (typhoonSeed == null && g.closedDays.length) typhoonSeed = seed;
  }
  const missing = EVENT_IDS.filter(id => !seen.has(id));
  t.diagnostic(`${seeds} seeds cover ${seen.size}/41 events; first typhoon in seed ${typhoonSeed}`);
  assert.deepEqual(missing, []);
  assert.ok(typhoonSeed != null, 'a natural typhoon happened');
  const a = play(1000 / 60, { seed: typhoonSeed });
  const b = play(1000 / 30, { seed: typhoonSeed });
  assert.ok(a.g.closedDays.length);
  assert.equal(b.ending, a.ending);
  assert.deepEqual(b.days, a.days);
  assert.deepEqual(b.g.closedDays, a.g.closedDays);
});
