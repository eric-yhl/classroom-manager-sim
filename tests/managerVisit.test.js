// 經理查店（設計文件 §9.2、§12 managerVisit）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advanceDay, advanceGame, stepGame, serialize, deserialize } from '../src/core/state.js';
import {
  planManagerVisit, postponeForClosure, resolveInspectionClash, managerTomorrow, startManagerDay, answerRant, rantPrompt,
  managerPos, clampComment, managerTick, MANAGER_NPC_ID, presentRant,
} from '../src/core/managerVisit.js';
import { spawnEvent, createInstance, absMinute, isBusy, choose } from '../src/core/eventEngine.js';
import { seatSpot, activeSession } from '../src/core/students.js';
import { computeScore } from '../src/core/goals.js';
import { CONFIG } from '../src/data/config.js';
import { RANT_LINES, WANDER_POINTS, commentText } from '../src/data/manager.js';
import { isWalkable } from '../src/core/movement.js';
import { reachable } from '../src/core/pathfind.js';

const hm = (h, m = 0) => h * 60 + m;
const M = CONFIG.manager;
const QUIET = { onCheckpoint: s => { s.events.lastSpawnAbs = 1e12; } }; // 不產生新事件
const toMinute = (g, minute, opts = {}) => advanceGame(g, minute - g.clock.minute, opts);
function toDay(g, day) {
  while (g.clock.day < day) {
    while (!g.clock.ended) advanceGame(g, 5);
    advanceDay(g);
  }
}
// 經理今天（第 1 天）來
function visitToday(seed = 1) {
  const g = createGame({ managerId: 'female', seed });
  g.events.lastSpawnAbs = 1e12; // 安靜的一天：不產生隨機事件
  g.manager.day = g.clock.day;
  g.manager.plannedDay = g.clock.day;
  startManagerDay(g);
  return g;
}
const mgrNpc = g => g.npcs.find(n => n.id === MANAGER_NPC_ID);

test('the visit day is drawn once at creation in days 6–18, deterministic per seed', () => {
  const days = new Set();
  for (let s = 1; s <= 400; s++) {
    const d = planManagerVisit(s).day;
    assert.ok(d >= 6 && d <= 18, `seed ${s}: ${d}`);
    days.add(d);
  }
  assert.equal(days.size, 13, 'every day 6–18 happens');
  assert.equal(createGame({ managerId: 'female', seed: 9 }).manager.day, createGame({ managerId: 'male', seed: 9 }).manager.day);
  const g = createGame({ managerId: 'female', seed: 9 });
  assert.equal(g.manager.status, 'scheduled');
  assert.equal(g.manager.mood, 0);
});

test('postponeForClosure: closure on the visit day → next working day; again → again; past day 19 → cancelled', () => {
  const g = createGame({ managerId: 'female', seed: 3 });
  g.manager.day = 10;
  assert.equal(postponeForClosure(g, 9), false, 'other days do not matter');
  assert.equal(postponeForClosure(g, 10), true);
  assert.equal(g.manager.day, 11);
  g.closedDays = [12];
  assert.equal(postponeForClosure(g, 11), true);
  assert.equal(g.manager.day, 13, 'skips the closed day 12');
  assert.equal(g.manager.postponed, 2);
  assert.equal(g.manager.plannedDay !== 13, true);
  g.manager.day = 19;
  postponeForClosure(g, 19);
  assert.equal(g.manager.status, 'cancelled');
  assert.equal(g.manager.day, null);
  // 18 → 19 還可以
  const h = createGame({ managerId: 'female', seed: 4 });
  h.manager.day = 18;
  postponeForClosure(h, 18);
  assert.equal(h.manager.day, 19);
  assert.equal(h.manager.status, 'scheduled');
  // 18 停課、19 也停課 → 取消
  const k = createGame({ managerId: 'female', seed: 5 });
  k.manager.day = 18;
  k.closedDays = [19];
  postponeForClosure(k, 18);
  assert.equal(k.manager.status, 'cancelled');
});

test('a cancelled visit gives no comment and no M11', () => {
  const g = createGame({ managerId: 'female', seed: 6 });
  g.manager.day = 19;
  postponeForClosure(g, 19);
  toDay(g, 2);
  assert.equal(g.missions.history.some(h => h.id === 'M11'), false);
  assert.equal(computeScore(g).comment, 0);
});

test('A1 inspection on the visit day moves to the next working day (with the prep deadlines)', () => {
  const g = createGame({ managerId: 'female', seed: 7 });
  g.manager.day = 2; // 經理明天來
  toMinute(g, hm(14, 30));
  const a1 = createInstance(g, 'A1', {});
  choose(g, a1.id, 0); // 接電話：記下訪查
  assert.equal(g.inspection.day, 3, 'not on the manager day');
  assert.equal(g.inspection.prepDay, 2, 'the trash window is the evening before the inspection');
  const poster = g.events.active.find(i => i.defId === 'prepPoster');
  assert.equal(poster.deadlineAbs, absMinute(3, CONFIG.inspection.minute));
  // 沒撞期就照常是隔天
  const h = createGame({ managerId: 'female', seed: 7 });
  h.manager.day = 10;
  choose(h, createInstance(h, 'A1', {}).id, 0);
  assert.equal(h.inspection.day, 2);
});

test('a visit postponed onto the inspection day pushes the inspection one day later', () => {
  const g = createGame({ managerId: 'female', seed: 8 });
  g.manager.day = 2;
  g.inspection = { day: 3, minute: CONFIG.inspection.minute, announcedDay: 2, prepDay: 2, flags: { poster: true, trash: true, toilet: false }, status: 'scheduled', trashSpawned: true };
  createInstance(g, 'prepPoster', {}, { deadlineAbs: absMinute(3, hm(15)) });
  postponeForClosure(g, 2); // 第 2 天停課 → 經理第 3 天 → 撞到訪查
  assert.equal(g.manager.day, 3);
  assert.equal(g.inspection.day, 4);
  assert.equal(g.inspection.prepDay, 3);
  assert.equal(g.inspection.flags.trash, false, 'the trash window moved with the inspection');
  assert.equal(g.inspection.flags.poster, true);
  assert.equal(g.events.active.find(i => i.defId === 'prepPoster').deadlineAbs, absMinute(4, hm(15)));
  assert.equal(resolveInspectionClash(g), false, 'no clash any more');
});

test('preview: the day before at 22:00 the inbox says the manager comes tomorrow', () => {
  const g = createGame({ managerId: 'female', seed: 10 });
  g.manager.day = 2;
  assert.equal(managerTomorrow(g), true);
  toMinute(g, hm(22));
  const msg = g.inbox.find(m => m.title === '明天經理要來');
  assert.ok(msg);
  assert.equal(msg.day, 1);
  advanceDay(g);
  // 當天 14:00：M11 進訊息匣
  assert.ok(g.missions.history.some(h => h.id === 'M11' && h.day === 2));
  assert.ok(g.inbox.at(-1).title.includes('經理'));
});

test('visit day: the manager walks in at 15:00, wanders over both floors, leaves at 21:00', () => {
  const g = visitToday(11);
  toMinute(g, hm(14, 55), QUIET);
  assert.equal(mgrNpc(g), undefined);
  toMinute(g, hm(15), QUIET);
  assert.equal(g.manager.status, 'visiting');
  assert.ok(mgrNpc(g));
  const floors = new Set();
  g.player = { ...g.player, floor: 2, x: 1, y: 8 }; // 教室長躲在 2F 角落
  for (let m = hm(15, 5); m <= hm(20, 55); m += 5) {
    toMinute(g, m, QUIET);
    if (g.manager.rant?.phase === 'talk') answerRant(g, 'excuse');
    const p = managerPos(g);
    floors.add(p.floor);
    assert.ok(p.x >= 0 && p.x < 18 && p.y >= 0 && p.y < 13);
  }
  assert.deepEqual([...floors].sort(), [1, 2]);
  toMinute(g, hm(21), QUIET);
  assert.equal(g.manager.status, 'left');
  assert.ok(mgrNpc(g)?.leaving, 'walks out');
});

test('wander points are walkable and reachable from the door', () => {
  const reach = reachable({ floor: 1, x: 1, y: 6 });
  for (const p of WANDER_POINTS) {
    assert.ok(isWalkable(p.floor, p.x, p.y), JSON.stringify(p));
    assert.ok(reach.has(`${p.floor}:${p.x},${p.y}`), JSON.stringify(p));
  }
  assert.ok(RANT_LINES.length >= 15);
});

test('rants: every 40–60 minutes he comes over; listen = 5 busy minutes and +1, excuse = −1', () => {
  const g = visitToday(12);
  toMinute(g, hm(15), QUIET);
  const first = g.manager.nextRant;
  assert.ok(first - hm(15) >= 40 && first - hm(15) <= 60, `first rant at +${first - hm(15)}`);
  // 等他走過來（教室長站在櫃台後面不動）
  let m = first;
  while (!rantPrompt(g) && m < first + 30) { m += 5; toMinute(g, m, QUIET); }
  assert.ok(rantPrompt(g), 'he reached the player');
  assert.ok(RANT_LINES.includes(rantPrompt(g).text));
  const pos = managerPos(g);
  assert.ok(Math.max(Math.abs(pos.x - g.player.x), Math.abs(pos.y - g.player.y)) <= M.nearRadius);
  const r = answerRant(g, 'listen');
  assert.equal(r.ok, true);
  assert.equal(isBusy(g), true);
  assert.equal(g.player.busyUntil - g.clock.minute, M.listenMinutes);
  assert.equal(g.manager.mood, 1);
  assert.equal(rantPrompt(g), null);
  const gap = g.manager.nextRant - g.clock.minute;
  assert.ok(gap >= 40 && gap <= 60, `gap ${gap}`);
  assert.equal(answerRant(g, 'listen').ok, false, 'no rant open');
  // 下一次：找藉口
  m = g.manager.nextRant;
  toMinute(g, m, QUIET);
  while (!rantPrompt(g) && m < hm(20, 55)) { m += 5; toMinute(g, m, QUIET); }
  assert.ok(rantPrompt(g));
  answerRant(g, 'excuse');
  assert.equal(g.manager.mood, 0);
  assert.equal(isBusy(g), false);
});

test('rants do not pause the clock, wait while the player is busy, and count as −1 when ignored', () => {
  const g = visitToday(13);
  toMinute(g, hm(15), QUIET);
  g.player.busyFrom = g.clock.minute;
  g.player.busyUntil = hm(20); // 很忙
  g.player.busyLabel = 'test';
  let m = g.manager.nextRant;
  toMinute(g, m, QUIET);
  while (g.manager.rant?.phase !== 'wait' && m < hm(17)) { m += 5; toMinute(g, m, QUIET); }
  assert.equal(g.manager.rant.phase, 'wait', 'he waits nearby');
  assert.equal(rantPrompt(g), null);
  const t0 = g.clock.minute;
  toMinute(g, t0 + 20, QUIET);
  assert.equal(g.clock.minute, t0 + 20, 'time kept going');
  assert.equal(g.manager.rant.phase, 'wait');
  // 忙完 → 開始念；不理他 10 分鐘 → −1
  g.player.busyUntil = g.clock.minute;
  toMinute(g, g.clock.minute + 5, QUIET);
  assert.ok(rantPrompt(g));
  const mood = g.manager.mood;
  assert.equal(presentRant(g), true); // 畫面打開了對話框，從現在開始算
  toMinute(g, g.clock.minute + M.talkTimeout, QUIET);
  assert.equal(rantPrompt(g), null);
  assert.equal(g.manager.mood, mood - 1);
});

test('he notices an active "!" within 4 tiles once (−1); a timeout while present is −2 and fails M11', () => {
  const g = visitToday(14);
  toMinute(g, hm(16, 45), QUIET);
  g.manager.nextRant = 1e9; // 這次不念
  g.manager.pauseUntil = 1e9; // 站著不動
  const seated = g.today.sessions.filter(x => activeSession(g, x.studentId));
  const near = seated[0];
  const at = seatSpot(near.seat).aisle; // 經理站在這位學生旁邊的走道
  g.manager.leg = { from: { ...at }, path: [], start: g.clock.minute };
  const dist = x => { const t = seatSpot(x.seat).seat; return Math.max(Math.abs(t.x - at.x), Math.abs(t.y - at.y)); };
  const far = seated.find(x => dist(x) > M.sightRadius);
  assert.ok(near && far, 'need one near and one far seated student');
  const a = spawnEvent(g, 'S1', { bind: { studentId: near.studentId, seat: near.seat } });
  const b = spawnEvent(g, 'S4', { bind: { studentId: far.studentId, seat: far.seat } });
  assert.ok(a && b);
  const m11 = g.missions.history.find(h => h.id === 'M11');
  const mood0 = g.manager.mood; // 之前沒理他的碎碎念已經扣過了
  toMinute(g, hm(16, 50), QUIET);
  assert.equal(g.manager.mood, mood0, `just appeared: ${M.seenGrace} minutes of grace`);
  toMinute(g, hm(16, 55), QUIET);
  assert.equal(g.manager.mood, mood0 - 1, 'only the near one');
  assert.deepEqual(g.manager.seen, [a.id]);
  assert.equal(m11.status, 'active');
  // S1 15 分鐘逾時（17:00）、S4 45 分鐘（17:30）：每個 −2
  toMinute(g, hm(17), QUIET);
  assert.equal(g.manager.mood, mood0 - 3);
  assert.equal(m11.status, 'failed');
  toMinute(g, hm(17, 30), QUIET);
  assert.equal(g.manager.mood, mood0 - 5);
  toMinute(g, hm(21), QUIET);
  assert.equal(g.manager.comment, -3, 'clamped to −3');
  assert.equal(g.bonus.comment, -3);
  assert.equal(g.manager.commentText, commentText(-3));
  assert.equal(computeScore(g).comment, -3);
});

test('M11: no timeouts while he is there → +3 (inside the +10 cap); mood clamps to +3', () => {
  const g = visitToday(15);
  const m11 = g.missions.history.find(h => h.id === 'M11');
  assert.equal(m11.deadlineAbs, absMinute(1, M.leave));
  assert.equal(m11.points, 3);
  g.bonus.missions = 0;
  for (let m = hm(14, 5); m <= hm(21); m += 5) {
    toMinute(g, m, QUIET);
    if (rantPrompt(g)) answerRant(g, 'listen');
  }
  assert.equal(g.manager.status, 'left');
  assert.ok(g.manager.rants >= 3, `${g.manager.rants} rants`);
  assert.equal(m11.status, 'done');
  assert.equal(g.bonus.missions, Math.min(10, 3 + g.missions.history.filter(h => h.id !== 'M11' && h.status === 'done').reduce((a, h) => a + h.points, 0)));
  assert.equal(g.manager.comment, clampComment(g.manager.mood));
  assert.equal(clampComment(7), 3);
  assert.equal(clampComment(-9), -3);
  assert.equal(clampComment(2), 2);
  assert.ok(g.inbox.some(x => x.from === '經理' && x.title === '查店結束'));
});

test('the visit is identical at 60 and 30 fps (mood, log, position, M11)', () => {
  const run = frameMs => {
    const g = visitToday(16);
    while (!g.clock.ended) {
      stepGame(g, frameMs, { speed: 30, onCheckpoint: s => { if (rantPrompt(s)) answerRant(s, s.manager.rants % 2 ? 'listen' : 'excuse'); } });
    }
    return JSON.stringify({ m: g.manager, missions: g.missions, bonus: g.bonus });
  };
  const a = run(1000 / 60);
  assert.equal(run(1000 / 30), a);
  assert.equal(run(250), a);
  const m = JSON.parse(a).m;
  assert.equal(m.status, 'left');
  assert.ok(m.log.length > 0);
});

test('save/load in the middle of a visit keeps the manager going', () => {
  const g = visitToday(17);
  toMinute(g, hm(17), QUIET);
  const h = deserialize(serialize(g));
  toMinute(g, hm(21, 5), QUIET);
  toMinute(h, hm(21, 5), QUIET);
  assert.equal(serialize(h), serialize(g));
  assert.equal(h.manager.status, 'left');
});

test('managerTick does nothing on ordinary days', () => {
  const g = createGame({ managerId: 'female', seed: 18 });
  g.manager.day = 12;
  const before = JSON.stringify(g.manager);
  assert.deepEqual(managerTick(g, hm(15)), []);
  assert.equal(JSON.stringify(g.manager), before);
});

test('a timeout handled in the same checkpoint he walks in (15:00) is before his visit: no −2, M11 still open', () => {
  const g = visitToday(19);
  toMinute(g, hm(14, 45), QUIET);
  createInstance(g, 'prepPoster', {}, { deadlineAbs: absMinute(1, hm(15)) });
  toMinute(g, hm(15), QUIET);
  assert.ok(g.tally.timeouts.some(t => t.abs === absMinute(1, hm(15))));
  assert.equal(g.manager.status, 'visiting');
  assert.equal(g.manager.mood, 0);
  assert.equal(g.missions.history.find(h => h.id === 'M11').status, 'active');
  // 進門之後的逾時就算
  createInstance(g, 'prepToilet', {}, { deadlineAbs: absMinute(1, hm(15, 10)) });
  toMinute(g, hm(15, 10), QUIET);
  assert.equal(g.manager.mood, -2);
  assert.equal(g.missions.history.find(h => h.id === 'M11').status, 'failed');
});

test('scen A: a rant that reached "talk" but was never shown does not cost mood while the player is busy', () => {
  const g = visitToday(42);
  toMinute(g, hm(15), QUIET);
  const m = g.manager;
  m.nextRant = g.clock.minute;
  for (let k = 0; k < 12 && m.rant?.phase !== 'talk'; k++) {
    const p = managerPos(g);
    Object.assign(g.player, { floor: p.floor, x: p.x, y: p.y });
    toMinute(g, g.clock.minute + 5, QUIET);
  }
  assert.equal(m.rant.phase, 'talk');
  // 玩家在別的對話框選了 30 分鐘的事（碎碎念的對話框沒機會顯示）
  Object.assign(g.player, { busyFrom: g.clock.minute, busyUntil: g.clock.minute + 30, busyLabel: '整理倉庫' });
  const before = m.mood;
  toMinute(g, g.clock.minute + 15, QUIET);
  assert.equal(m.mood, before, 'no penalty while busy');
  assert.equal(m.rant.phase, 'wait');
  assert.equal(rantPrompt(g), null);
  // 忙完 → 又可以念；顯示了但沒回應 10 分鐘才 −1
  toMinute(g, g.clock.minute + 20, QUIET);
  assert.ok(rantPrompt(g));
  toMinute(g, g.clock.minute + M.talkTimeout + 5, QUIET);
  assert.equal(m.mood, before, 'not shown yet → still no penalty');
  presentRant(g);
  toMinute(g, g.clock.minute + M.talkTimeout + 5, QUIET);
  assert.equal(m.mood, before + M.ignoredMood);
});

test('a rant that never gets a chance to show is dropped after waitGiveUp without a penalty', () => {
  const g = visitToday(43);
  toMinute(g, hm(15), QUIET);
  const m = g.manager;
  m.nextRant = g.clock.minute;
  for (let k = 0; k < 12 && m.rant?.phase !== 'talk'; k++) {
    const p = managerPos(g);
    Object.assign(g.player, { floor: p.floor, x: p.x, y: p.y });
    toMinute(g, g.clock.minute + 5, QUIET);
  }
  const before = m.mood;
  toMinute(g, g.clock.minute + M.waitGiveUp + 5, QUIET);
  assert.equal(m.rant, null, 'gave up');
  assert.ok(!m.log.some(l => l.why === '碎碎念沒人理'));
  assert.ok(m.mood >= before);
});

test('he ignores events the player is already working on (a later step)', () => {
  const g = visitToday(44);
  toMinute(g, hm(16, 45), QUIET);
  g.manager.nextRant = 1e9;
  g.manager.pauseUntil = 1e9;
  const s = g.today.sessions.find(x => activeSession(g, x.studentId));
  g.manager.leg = { from: { ...seatSpot(s.seat).aisle }, path: [], start: g.clock.minute };
  const inst = spawnEvent(g, 'S4', { bind: { studentId: s.studentId, seat: s.seat } });
  choose(g, inst.id, 0); // 去書櫃找備用 → 下一步
  assert.equal(inst.touched, true);
  const mood0 = g.manager.mood;
  toMinute(g, hm(17, 5), QUIET);
  assert.equal(g.manager.mood, mood0);
  assert.deepEqual(g.manager.seen, []);
});

test('scen C: the visit day closes after 14:00 the same day → that M11 is dropped, only one M11 is ever paid', () => {
  const g = createGame({ managerId: 'male', seed: 43 });
  g.manager.day = 2;
  toDay(g, 2);
  assert.ok(g.missions.history.some(h => h.id === 'M11' && h.day === 2 && h.status === 'active'));
  postponeForClosure(g, 2);
  assert.ok(!g.missions.history.some(h => h.id === 'M11' && h.day === 2), 'dropped');
  assert.equal(g.manager.day, 3);
  toMinute(g, hm(22));
  advanceDay(g);
  toMinute(g, hm(22));
  const m11 = g.missions.history.filter(h => h.id === 'M11');
  assert.equal(m11.length, 1);
  assert.equal(m11[0].day, 3);
  assert.notEqual(m11[0].status, 'active');
});

test('Friday: preview says 下週一 (the visit is on Monday)', () => {
  const g = createGame({ managerId: 'female', seed: 45 });
  toDay(g, 5);
  g.manager.day = 6;
  toMinute(g, hm(22));
  assert.ok(g.inbox.some(x => x.title === '下週一經理要來'));
});

test('game over during the visit: comment counts 0 and the ending row explains why', async () => {
  const { commentRowText } = await import('../src/render/hud.js');
  const g = visitToday(46);
  toMinute(g, hm(15, 30), QUIET);
  g.manager.mood = -2;
  g.bonus.comment = -2; // 就算有人改了，也不算：只有查完店才算
  for (const st of g.students.slice(0, 12)) st.status = 'withdrawn';
  toMinute(g, hm(15, 35), QUIET);
  assert.equal(g.finished, true);
  assert.equal(g.manager.status, 'visiting');
  assert.equal(computeScore(g).comment, 0);
  assert.equal(g.ending.score.comment, 0);
  assert.match(commentRowText(g), /經理正在店裡/);
});
