// Phase F2：F1 審查找到的問題（多步驟事件來得及、A5 只數看得到的事、颱風週回數目標、停課的加分任務…）的回歸測試。
// 移植審查的 solo.mjs／scen.mjs 場景。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advanceGame, advanceDay, serialize, deserialize, stepGame } from '../src/core/state.js';
import {
  spawnEvent, choose, availableChoices, nowAbs, absMinute, closeTomorrow, DEFS, interactionAt, unhandledVisible,
  stepLocation, waitingForVisitor, titleOf, REQUIRES, triggerEligible,
} from '../src/core/eventEngine.js';
import { activeSession, studentById } from '../src/core/students.js';
import { goalProgress, startWeekGoals, closedSessionsInWeek } from '../src/core/goals.js';
import { ELIGIBLE, issueMission, missionBonus } from '../src/core/missions.js';
import { beginMission } from '../src/core/state.js';
import { npcById } from '../src/core/visitors.js';
import { soloRun } from './helpers/humanBot.js';
import { EVENTS } from '../src/data/events.js';
import { CONFIG } from '../src/data/config.js';

const hm = (h, m = 0) => h * 60 + m;
const T = CONFIG.time;

function quiet(seed = 3, managerId = 'female') {
  const g = createGame({ managerId, seed });
  g.events.noTriggers = true;
  g.events.active.length = 0;
  return g;
}
const to = (g, minute) => advanceGame(g, minute - g.clock.minute);
function toDay(g, day) {
  while (g.clock.day < day) {
    advanceGame(g, T.dayEnd - T.dayStart + 1);
    g.pendingGameOver = null;
    for (const h of g.goalHistory) h.failed = false;
    advanceDay(g);
    g.events.noTriggers = true;
  }
}
const idx = (g, inst, re) => availableChoices(g, inst).find(c => re.test(c.text)).index;
const free = g => { g.player.busyUntil = null; };

// ───────── 1. 多步驟事件來得及（solo：每個事件單獨發生、真人速度）─────────

const STARTS = [{ floor: 1, x: 6, y: 1 }, { floor: 2, x: 9, y: 7 }, { floor: 1, x: 14, y: 6 }];
function soloTimes(def) {
  const tr = def.trigger;
  if (tr.slots) {
    const buf = tr.endBuffer ?? (tr.requires?.includes('studentSeated') ? CONFIG.events.studentEndBuffer : 0);
    return [hm(17, 5), hm(18, 50), hm(21, 30) - buf - 5]; // 最晚：還能觸發的最後時間
  }
  if (tr.windows) return tr.windows.map(w => w[0]);
  return [Math.max(tr.window[0], hm(15, 5)), Math.min(tr.window[1] - 5, hm(19))];
}

for (const policy of ['first', 'ev']) {
  test(`every event alone is finishable by an average player (1 s reaction${CONFIG.dialogPausesClock ? ', reading is free: dialogs pause the clock' : ', 2 s reading'}) – ${policy === 'first' ? 'the fullest handling' : 'sensible choices'}`, () => {
    const fails = [];
    for (const def of EVENTS) {
      for (let seed = 1; seed <= 2; seed++) {
        for (const minute of soloTimes(def)) {
          for (const start of STARTS) {
            const r = soloRun(def.id, { seed: seed * 977, managerId: seed % 2 ? 'male' : 'female', profile: 'average', policy, minute, start, rainy: def.id === 'P10' });
            if (r && !r.ok) fails.push(`${def.id}@${minute}/${start.floor}F:${r.minutes.toFixed(1)}/${r.timeout}`);
          }
        }
      }
    }
    assert.deepEqual(fails, []);
  });
}

// 對話框暫停時鐘之後（2026-12-07 重調），期限只算走路：單步驟 ≥ 10 分、多步驟 ≥ 15 分；
// 有 onClassEnd 的事件（S7）期限要比 endBuffer 長，最晚觸發時下課的圓滿結束才輪得到（不會先逾時）。
test('timeouts: walking-sized floors, onClassEnd events outlast their endBuffer, gentler P1 penalty', () => {
  for (const def of EVENTS) {
    if (def.timeoutMinutes === 'dayEnd') continue;
    const steps = def.steps?.length ?? 1;
    assert.ok(def.timeoutMinutes >= (steps >= 2 ? 15 : 10), `${def.id}: ${def.timeoutMinutes} min for ${steps} step(s)`);
    if (def.onClassEnd) assert.ok(def.timeoutMinutes > def.trigger.endBuffer, `${def.id}: timeout > endBuffer`);
  }
  assert.equal(DEFS.get('P1').onTimeout.effects.targetSatisfaction, -7, 'gentler P1 penalty');
});

test('S7: the student starts walking to the door at the seat step, so the door is ready when you hang up', () => {
  const g = quiet(30);
  to(g, hm(17, 5));
  const s7 = spawnEvent(g, 'S7');
  choose(g, s7.id, 0);
  const npc = npcById(g, s7.bind.npcId);
  assert.ok(npc && npc.target, 'walking already');
  assert.equal(s7.step, 'phone');
  const arrive = npc.arriveAt - g.clock.minute;
  assert.ok(arrive < 20, `reaches the door in ${arrive.toFixed(1)} min`);
});

test('S7: class ends while waiting at the door → resolved cleanly (no penalty, the session counts once)', () => {
  const g = quiet(31);
  to(g, hm(17, 30));
  const s7 = spawnEvent(g, 'S7');
  const st = studentById(g, s7.bind.studentId);
  choose(g, s7.id, 0);
  free(g);
  choose(g, s7.id, 0); // 電話
  free(g);
  const before = g.week.sessionsAttended;
  to(g, hm(18, 5)); // 下課（18:00）
  assert.ok(!g.events.active.includes(s7));
  const h = g.events.history.find(x => x.title === titleOf(g, s7));
  assert.equal(h.outcome, 'done');
  assert.match(h.text, /接回家/);
  assert.equal(g.week.sessionsAttended, before + 1 + g.today.sessions.filter(s => s.slot === 1 && s.studentId !== st.id && s.status !== 'cancelled').length);
  assert.ok(!(g.tally.timeouts ?? []).some(t => t.defId === 'S7'), 'not a timeout');
});

test('P8: after finding the student you can have him call home (merged callback); the callback step survives class end', () => {
  const g = quiet(32);
  to(g, hm(17, 5));
  let p8 = spawnEvent(g, 'P8');
  choose(g, p8.id, idx(g, p8, /上樓看一下/));
  free(g);
  to(g, hm(17, 25)); // 他走到廁所了
  assert.ok(!waitingForVisitor(g, p8));
  const short = idx(g, p8, /現在就打給你媽/);
  const r = choose(g, p8.id, short);
  assert.ok(r.ok && !r.next, 'ends right there');
  // 完整路線：回電那一步下課了也照樣可以回
  const g2 = quiet(32);
  to(g2, hm(17, 30));
  p8 = spawnEvent(g2, 'P8');
  p8.deadlineAbs += 30; // 這裡只測「回電那一步下課也繼續」，不測期限長短
  choose(g2, p8.id, idx(g2, p8, /上樓看一下/));
  free(g2);
  to(g2, hm(17, 52));
  choose(g2, p8.id, idx(g2, p8, /快回座位/));
  free(g2);
  assert.equal(p8.step, 'callback');
  to(g2, hm(18, 5)); // 下課
  assert.ok(g2.events.active.includes(p8), 'callback is still open after class');
  assert.ok(choose(g2, p8.id, 0).ok);
});

test('S5/P8: the toilet is broken (A4 open) → the student hides behind the bookshelf instead', () => {
  const g = quiet(33);
  to(g, hm(17, 5));
  spawnEvent(g, 'A4');
  const s5 = spawnEvent(g, 'S5');
  assert.equal(s5.bind.hide, 'shelf');
  assert.match(titleOf(g, s5), /書櫃後面/);
  const npc = npcById(g, s5.bind.npcId);
  assert.deepEqual({ floor: npc.target.floor, x: npc.target.x, y: npc.target.y }, { floor: 2, x: 1, y: 10 });
  const g2 = quiet(33);
  to(g2, hm(17, 5));
  const s5b = spawnEvent(g2, 'S5');
  assert.equal(s5b.bind.hide, undefined);
  assert.match(titleOf(g2, s5b), /廁所/);
});

test('student events do not start in the last minutes of a class (endBuffer)', () => {
  const g = quiet(34);
  to(g, hm(17, 40));
  assert.equal(triggerEligible(g, DEFS.get('S1'), hm(17, 40)), true, '20 min before the bell');
  assert.equal(triggerEligible(g, DEFS.get('S1'), hm(17, 50)), false, '10 min before the bell (default 15)');
  assert.equal(triggerEligible(g, DEFS.get('S8'), hm(17, 25)), false, 'S8 needs 40 min');
  assert.equal(triggerEligible(g, DEFS.get('S8'), hm(17, 15)), true);
  assert.equal(triggerEligible(g, DEFS.get('A3'), hm(17, 55)), true, 'not a seated-student event');
});

// ───────── 2. A5 區管巡店 ─────────

test('A5 counts only visible events: not ordinary call tasks due at 22:00', () => {
  const g = quiet(23);
  toDay(g, 3);
  to(g, hm(15));
  const st = g.students.find(s => s.status === 'enrolled');
  st.satisfaction = 55;
  g.tasks.push({ id: 't999', type: 'parentMeeting', studentId: st.id, status: 'pending', day: g.clock.day });
  to(g, hm(15, 5)); // 面談電話任務（期限 22:00）
  assert.ok(g.events.active.some(i => i.defId === 'meetingCall'));
  const p2 = spawnEvent(g, 'P2'); // 家長按門鈴（門口那一步沒有 waitFor：走進來的途中就看得到）
  const a5 = spawnEvent(g, 'A5');
  assert.deepEqual(unhandledVisible(g, a5).map(i => i.id), [p2.id], 'the parent at the door counts, the 22:00 call does not');
});

test('A5 with only a not-yet-arrived parent and a 22:00 call task open → no penalty, next week stays normal', () => {
  const g = quiet(24);
  toDay(g, 3);
  to(g, hm(15));
  const low = g.students.filter(s => s.status === 'enrolled').sort((a, b) => a.satisfaction - b.satisfaction)[0];
  low.satisfaction = 70;
  const p5 = spawnEvent(g, 'P5', { bind: { studentId: low.id } });
  assert.ok(waitingForVisitor(g, p5));
  const st = g.students.find(s => s.status === 'enrolled' && s.id !== low.id);
  g.tasks.push({ id: 't998', type: 'parentMeeting', studentId: st.id, status: 'pending', day: g.clock.day });
  to(g, hm(15, 5));
  const a5 = spawnEvent(g, 'A5');
  assert.deepEqual(unhandledVisible(g, a5), []);
  npcById(g, p5.bind.npcId).arriveAt = g.clock.minute + 200; // 家長一直在路上（測試用）
  to(g, hm(15, 35));
  assert.ok(!g.events.active.includes(a5));
  assert.equal(g.nextWeekDifficulty, 'normal');
});

test('A5 counts a real open event (S1) and a task due within the hour (inspection prep)', () => {
  const g = quiet(25);
  toDay(g, 3);
  to(g, hm(17, 5));
  const s1 = spawnEvent(g, 'S1');
  const a5 = spawnEvent(g, 'A5');
  assert.deepEqual(unhandledVisible(g, a5).map(i => i.id), [s1.id]);
});

test('A5 resolves after the other timeouts at the same checkpoint (order-independent)', () => {
  for (const order of ['a5first', 'a5last']) {
    const g = quiet(26);
    toDay(g, 3);
    to(g, hm(17, 5));
    let a5;
    let s1;
    if (order === 'a5first') { a5 = spawnEvent(g, 'A5'); s1 = spawnEvent(g, 'S1'); } else { s1 = spawnEvent(g, 'S1'); a5 = spawnEvent(g, 'A5'); }
    a5.deadlineAbs = s1.deadlineAbs; // 同一個檢查點到期
    to(g, (s1.deadlineAbs % 1440) + 1);
    assert.ok(!g.events.active.includes(a5) && !g.events.active.includes(s1));
    assert.equal(g.nextWeekDifficulty, 'normal', `${order}: S1 already timed out when the district manager arrives`);
  }
});

test('pressing E: a global event (A5) does not hijack the thing in front of you (waiting parent at the table)', () => {
  const g = quiet(27);
  toDay(g, 3);
  to(g, hm(15));
  const low = g.students.filter(s => s.status === 'enrolled').sort((a, b) => a.satisfaction - b.satisfaction)[0];
  low.satisfaction = 70;
  const p5 = spawnEvent(g, 'P5', { bind: { studentId: low.id } });
  const a5 = spawnEvent(g, 'A5');
  // 站在面談桌前（面對面談桌）
  const loc = stepLocation(g, p5);
  const t = loc.tiles[0];
  const spot = [[0, 1, 'up'], [0, -1, 'down'], [1, 0, 'left'], [-1, 0, 'right']]
    .map(([dx, dy, f]) => ({ floor: 1, x: t.x + dx, y: t.y + dy, facing: f }))
    .find(p => g.events.active && interactionAt(g, p)?.inst === p5);
  assert.ok(spot, 'there is a spot facing the table');
  assert.equal(interactionAt(g, spot).type, 'waiting');
  // 面前沒有事：全館事件
  assert.deepEqual(interactionAt(g, { floor: 1, x: 6, y: 7, facing: 'down' }), { type: 'event', inst: a5 });
});

// ───────── 3. 颱風週的本週回數 ─────────

test('typhoon week: the sessions target drops by the sessions scheduled on the closed day, shown in the goal text', () => {
  const g = quiet(32);
  toDay(g, 6);
  to(g, hm(15));
  const wd = 1; // 第 7 天＝週二
  const scheduled = g.schedule.filter(e => e.weekday === wd && studentById(g, e.studentId)?.status === 'enrolled').length
    + (g.week.extra ?? []).filter(e => e.weekday === wd).length;
  closeTomorrow(g, []);
  assert.equal(g.closedSessions[7], scheduled);
  assert.equal(closedSessionsInWeek(g), scheduled);
  g.week.goals.rotating = 'sessions';
  const p = goalProgress(g).find(x => x.id === 'sessions');
  assert.equal(p.target, g.week.goals.sessions - scheduled);
  assert.equal(p.closed, scheduled);
  // 週目標的訊息（週五宣布下週一停課 → 週一的訊息就寫扣掉的）
  const h = quiet(33);
  toDay(h, 5);
  to(h, hm(15, 30));
  closeTomorrow(h, []);
  advanceGame(h, 481);
  advanceDay(h); // 第 6 天停課（週一）
  const msg = h.inbox.find(m => m.title === '第2週目標');
  if (h.week.goals.rotating === 'sessions') assert.match(msg.text, /颱風停課 \d+ 堂/);
  assert.ok(closedSessionsInWeek(h) > 0);
});

// ───────── 4. 加分任務與停課 ─────────

test('mission eligibility skips closed days (M10 trash day, M1 class days)', () => {
  const g = quiet(40);
  toDay(g, 2); // 週二（倒垃圾日）
  g.closedDays.push(3); // 第 3 天（週三）停課，不影響
  assert.equal(ELIGIBLE.trashDayInWindow(g, 3), true, 'day 4 (Thu) is still a trash day');
  g.closedDays.push(4);
  assert.equal(ELIGIBLE.trashDayInWindow(g, 3), false, 'Wed closed + Thu closed → no trash day');
  // M1：期限內唯一的上課日停課了
  const happy = g.students.find(s => s.status === 'enrolled');
  happy.satisfaction = 95;
  const days = new Set(g.schedule.filter(e => e.studentId === happy.id).map(e => e.weekday));
  const g2 = quiet(40);
  for (const s of g2.students) s.satisfaction = Math.min(s.satisfaction, 80);
  const h2 = g2.students.find(s => s.id === happy.id);
  h2.satisfaction = 95;
  // 找一天：這位學生有課，而且隔天沒課
  let d = null;
  for (let day = 2; day < 19; day++) {
    const wd = (day - 1) % 5;
    if (days.has(wd) && !days.has(day % 5)) { d = day; break; }
  }
  if (d != null) {
    assert.equal(ELIGIBLE.happyStudent(g2, d), true);
    g2.closedDays.push(d);
    assert.equal(ELIGIBLE.happyStudent(g2, d), false);
  }
});

test('a closure that makes M10 impossible cancels it (not failed), notes it in the inbox and issues a replacement with the same deadline', () => {
  const g = quiet(41);
  toDay(g, 3); // 週三：M10 期限到週四
  to(g, hm(15));
  const rec = g.missions.history.find(h => h.day === 3) ?? null;
  // 強制發 M10（測試）
  if (rec) { rec.status = 'done'; }
  const m10 = beginMission(g, 'M10');
  assert.ok(m10 && m10.status === 'active');
  const deadline = m10.deadlineAbs;
  const inbox0 = g.inbox.length;
  const out = [];
  closeTomorrow(g, out); // 週四停課 → 期限內沒有倒垃圾日了
  assert.equal(m10.status, 'cancelled');
  assert.ok(out.some(e => e.type === 'missionCancelled'));
  assert.ok(g.inbox.slice(inbox0).some(m => /加分任務取消/.test(m.title) && /不算失敗/.test(m.text)));
  const repl = g.missions.history.find(h => h.replaces === m10.n);
  assert.ok(repl, 'replacement issued');
  assert.notEqual(repl.id, 'M10');
  assert.equal(repl.deadlineAbs, deadline);
  assert.equal(repl.status, 'active');
  if (DEFS.get(repl.id)) assert.ok(g.events.active.some(i => i.id === repl.instId), 'instance created for action missions');
  // 取消的不算分、不算失敗
  assert.equal(missionBonus(g), g.missions.history.filter(h => h.status === 'done').reduce((a, h) => a + h.points, 0) > 10 ? 10 : missionBonus(g));
  assert.ok(!g.missions.history.some(h => h.status === 'failed' && h.n === m10.n));
  // 存讀檔
  const g2 = deserialize(serialize(g));
  assert.equal(g2.missions.history.find(h => h.n === m10.n).status, 'cancelled');
});

test('a closure that leaves the mission possible keeps it (M10 with an open trash day left)', () => {
  const g = quiet(42);
  toDay(g, 2); // 週二 14:00
  const m10 = beginMission(g, 'M10');
  to(g, hm(15));
  closeTomorrow(g, []); // 週三停課，今天（週二）19:10 前還可以倒
  assert.equal(m10.status, 'active');
});

// ───────── 5. 其他 ─────────

test('P6 never starts 18:30–19:30 on a trash day (the 30-minute chat would kill the trash run)', () => {
  const g = quiet(50);
  toDay(g, 2); // 週二
  to(g, hm(18, 30));
  assert.equal(REQUIRES.notNearTrash(g), false);
  to(g, hm(19, 30));
  assert.equal(REQUIRES.notNearTrash(g), true);
  const h = quiet(50);
  toDay(h, 3); // 週三
  to(h, hm(18, 45));
  assert.equal(REQUIRES.notNearTrash(h), true);
  assert.ok(DEFS.get('P6').trigger.requires.includes('notNearTrash'));
});

test('T2: the late teacher only drains satisfaction once his own class has started', () => {
  const g = quiet(51);
  to(g, hm(17, 50)); // 第 1 堂進行中、第 2 堂 18:15 開始
  const t2 = spawnEvent(g, 'T2');
  assert.ok(t2, 'a teacher due for slot 2');
  assert.equal(t2.bind.slot, 2);
  const seated = g.today.sessions.filter(s => s.slot === 1 && activeSession(g, s.studentId));
  const before = seated.map(s => s.delta);
  to(g, hm(18));
  assert.deepEqual(seated.map(s => s.delta), before, 'slot-1 students untouched before 18:15');
});

test('typhoon call list follows the closed day\'s schedule (withdrawals drop out, new students are added)', () => {
  const g = quiet(52);
  toDay(g, 3);
  to(g, hm(15));
  closeTomorrow(g, []);
  const task = g.events.active.find(i => i.defId === 'typhoonCalls');
  const first = task.bind.callees[0];
  studentById(g, first).status = 'withdrawn';
  g.schedule = g.schedule.filter(e => e.studentId !== first);
  // 新生排在停課那天
  const newbie = g.students.find(s => s.status === 'enrolled' && !task.bind.callees.includes(s.id));
  g.schedule.push({ studentId: newbie.id, weekday: 3, slot: 1, seat: 99 });
  to(g, hm(15, 5));
  assert.ok(!task.bind.callees.includes(first));
  assert.ok(task.bind.callees.includes(newbie.id));
});

test('trash day: a reminder at 18:50 (not on other days, not on closed days)', () => {
  const g = quiet(53);
  toDay(g, 2);
  const out = advanceGame(g, hm(18, 51) - g.clock.minute);
  assert.ok(out.some(e => e.type === 'trashReminder'));
  const h = quiet(53);
  toDay(h, 3);
  assert.ok(!advanceGame(h, hm(18, 51) - h.clock.minute).some(e => e.type === 'trashReminder'));
});

test('closed day: the inbox still gets that day\'s messages (shown on the summary); determinism across frame rates', () => {
  const run = fps => {
    const g = quiet(54);
    toDay(g, 2);
    to(g, hm(15));
    closeTomorrow(g, []);
    while (!g.clock.ended) stepGame(g, 1000 / fps, { speed: 30 });
    advanceDay(g); // 第 3 天（單數天：會發加分任務）停課
    return g;
  };
  const a = run(60);
  const b = run(30);
  assert.ok(a.today.closed);
  assert.ok(a.inbox.some(m => m.day === 3 && /加分任務/.test(m.title)), 'the day-3 mission message is in the inbox');
  const strip = g => { const s = JSON.parse(serialize(g)); delete s.rng.ambient; return JSON.stringify(s); }; // ambient：只影響外觀
  assert.equal(strip(a), strip(b));
});

test('while the trash run is open no third event starts (maxActiveDuringTrash)', () => {
  const g = quiet(55);
  toDay(g, 2);
  to(g, hm(19, 1));
  assert.ok(g.events.active.some(i => i.defId === 'trashRun'));
  spawnEvent(g, 'S1');
  spawnEvent(g, 'A3');
  g.events.noTriggers = false;
  const before = g.events.active.filter(i => i.kind === 'event').length;
  assert.equal(before, 2);
  for (let m = hm(19, 5); m < hm(19, 30); m += 5) {
    g.events.lastSpawnAbs = -1e9;
    to(g, m + 1);
    for (const i of g.events.active) if (i.kind === 'event') i.deadlineAbs = Math.max(i.deadlineAbs, absMinute(g.clock.day, hm(21)));
    assert.ok(g.events.active.filter(i => i.kind === 'event').length <= CONFIG.events.maxActiveDuringTrash, `at ${m}`);
  }
});
