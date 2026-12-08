// Phase G：難度、區管記點、客訴的連鎖、流失（每晚、對面補習班、兄弟姊妹）、星星與頭銜、成就、存檔
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advanceGame, advanceDay, serialize, deserialize, SAVE_VERSION } from '../src/core/state.js';
import {
  spawnEvent, choose, availableChoices, nowAbs, DEFS, chancePerCheck, createInstance,
} from '../src/core/eventEngine.js';
import { activeSession, enrolledCount, studentById, withdraw, checkThresholds } from '../src/core/students.js';
import { computeScore, evaluateWeek, finishGame } from '../src/core/goals.js';
import {
  modeOf, eventTimeout, oddsText, addStrike, strikeState, rateWeek, titleIndexFor, TITLES, nightly, competitorDay,
  competitorActive, wordOfMouth, dueFollowUps, gameStats, plainTitle, updateFarewells,
} from '../src/core/challenge.js';
import {
  evaluateBadges, BADGE_CHECKS, BADGE_IDS, loadAchievements, recordBadges, savePreferredMode, ACH_KEY,
} from '../src/core/achievements.js';
import { BADGES, MEDAL, GLYPHS, STAR, TIER_PALETTES } from '../src/data/achievements.js';
import { EVENTS } from '../src/data/events.js';
import { CONFIG } from '../src/data/config.js';
import { rand } from '../src/core/rng.js';
import { soloRun } from './helpers/humanBot.js';

const hm = (h, m = 0) => h * 60 + m;
const T = CONFIG.time;
const to = (g, minute) => advanceGame(g, minute - g.clock.minute);

function quiet(seed = 3, mode = 'normal', managerId = 'female') {
  const g = createGame({ managerId, seed, mode });
  g.events.noTriggers = true;
  g.events.active.length = 0;
  return g;
}
function toDay(g, day) {
  while (g.clock.day < day) {
    advanceGame(g, T.dayEnd - T.dayStart + 1);
    g.pendingGameOver = null;
    advanceDay(g);
    g.events.noTriggers = true;
  }
}
// 擲骰固定成功／失敗
function rigged(win, p) {
  for (let s = 1; ; s++) {
    const x = rand({ s });
    if (win ? x < p : x >= p) return { s };
  }
}
// 暫時改 CONFIG 的數字（測完還原）
function withConfig(path, value, fn) {
  const keys = path.split('.');
  let o = CONFIG;
  for (const k of keys.slice(0, -1)) o = o[k];
  const old = o[keys.at(-1)];
  o[keys.at(-1)] = value;
  try { return fn(); } finally { o[keys.at(-1)] = old; }
}
const memStorage = () => {
  const m = new Map();
  return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => { m.set(k, String(v)); }, removeItem: k => { m.delete(k); }, m };
};
const throwing = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('QuotaExceededError'); } };

// ───────── 難度 ─────────

test('createGame stores the difficulty; unknown modes fall back to normal; old states read as normal', () => {
  assert.equal(createGame({ managerId: 'female', seed: 1 }).mode, 'normal');
  assert.equal(createGame({ managerId: 'female', seed: 1, mode: 'hard' }).mode, 'hard');
  assert.equal(createGame({ managerId: 'female', seed: 1, mode: 'nightmare' }).mode, 'normal');
  assert.equal(modeOf({}), CONFIG.modes.normal);
  assert.equal(modeOf({ mode: 'hard' }), CONFIG.modes.hard);
});

test('hard: event timeouts × timeoutScale rounded to checkpoints (≥ 10), per-event overrides, tasks untouched', () => {
  const hard = { mode: 'hard' };
  const S1 = DEFS.get('S1');
  assert.equal(eventTimeout(S1, { mode: 'normal' }), S1.timeoutMinutes);
  const want = Math.max(10, Math.round((S1.timeoutMinutes * CONFIG.modes.hard.timeoutScale) / 5) * 5);
  assert.equal(eventTimeout(S1, hard), want);
  assert.ok(want < S1.timeoutMinutes, 'S1 is shorter in hard');
  for (const def of DEFS.values()) {
    const t = eventTimeout(def, hard);
    if (def.kind !== 'event') { assert.equal(t, def.timeoutMinutes, `${def.id} task unchanged`); continue; }
    assert.ok(t <= def.timeoutMinutes && t >= 10 && t % CONFIG.events.checkEveryMinutes === 0, `${def.id}: ${t}`);
    if (def.hardTimeoutMinutes != null) assert.equal(t, def.hardTimeoutMinutes);
  }
  // 實際建立的實例
  const g = quiet(5, 'hard');
  to(g, hm(17));
  const inst = spawnEvent(g, 'S1');
  assert.equal(inst.deadlineAbs - nowAbs(g), want);
});

test('hard: trouble events are more frequent (× perDayMult), lucky ones are not', () => {
  const n = createGame({ managerId: 'female', seed: 2 });
  const h = createGame({ managerId: 'female', seed: 2, mode: 'hard' });
  const P1 = DEFS.get('P1');
  const G1 = DEFS.get('G1');
  assert.ok(Math.abs(chancePerCheck(P1, h) - chancePerCheck(P1, n) * CONFIG.modes.hard.perDayMult) < 1e-12);
  assert.equal(chancePerCheck(G1, h), chancePerCheck(G1, n));
});

test('negative effects of choices are scaled by negativeScale; positives are not; timeouts use timeoutNegScale', () => {
  for (const mode of ['normal', 'hard']) {
    const g = quiet(7, mode);
    to(g, hm(15));
    const inst = spawnEvent(g, 'P1');
    const st = studentById(g, inst.bind.studentId);
    st.satisfaction = 80;
    const i = availableChoices(g, inst).find(c => /送分題/.test(c.text)).index; // −6
    choose(g, inst.id, i);
    assert.equal(st.satisfaction, 80 - Math.round(6 * CONFIG.modes[mode].negativeScale), mode);
    // 逾時 −7 × timeoutNegScale
    g.player.busyUntil = null;
    to(g, hm(16));
    const t = spawnEvent(g, 'P1');
    const st2 = studentById(g, t.bind.studentId);
    st2.satisfaction = 80;
    g.followUps = [];
    to(g, hm(16, 30));
    if (!activeSession(g, st2.id)) assert.equal(st2.satisfaction, 80 - Math.round(7 * CONFIG.modes[mode].timeoutNegScale), `${mode} timeout`);
  }
});

test('hard shows fuzzy odds instead of percentages', () => {
  assert.equal(oddsText(0.9), '很有把握');
  assert.equal(oddsText(0.6), '應該可以');
  assert.equal(oddsText(0.4), '有點冒險');
  assert.equal(oddsText(0.2), '賭一把');
  assert.equal(CONFIG.modes.normal.fuzzyOdds, false);
  assert.equal(CONFIG.modes.hard.fuzzyOdds, true);
  assert.equal(CONFIG.modes.hard.tutorial, false);
});

// 困難模式的期限：從「最近的出發點」出發的平均玩家一定做得完（壞位置可能來不及：這就是困難）
test('hard: every event is finishable by an average player starting from a good spot', () => {
  const STARTS = [{ floor: 1, x: 6, y: 1 }, { floor: 2, x: 9, y: 7 }, { floor: 1, x: 14, y: 6 }];
  const fails = [];
  for (const def of EVENTS) {
    const tr = def.trigger;
    const minute = tr.slots ? hm(18, 50) : tr.windows ? tr.windows[0][0] : Math.max(tr.window[0], hm(15, 5));
    for (const managerId of ['female', 'male']) {
      const ok = STARTS.some(start => ['first', 'ev'].every(policy => {
        const r = soloRun(def.id, { seed: 977, managerId, profile: 'average', policy, minute, start, rainy: def.id === 'P10', mode: 'hard' });
        return !r || r.ok;
      }));
      if (!ok) fails.push(`${def.id}/${managerId}`);
    }
  }
  assert.deepEqual(fails, []);
});

// ───────── 區管記點、約談 ─────────

test('strikes: complaint timeouts and failures add a point; ordinary timeouts do not', () => {
  const g = quiet(11);
  to(g, hm(17, 10));
  const s1 = spawnEvent(g, 'S1'); // 學生睡著：一般事件
  assert.ok(s1);
  to(g, hm(17, 40));
  assert.equal(strikeState(g).total, 0, 'S1 timed out without a strike');
  const p1 = spawnEvent(g, 'P1');
  to(g, hm(18, 0));
  assert.ok(!g.events.active.includes(p1));
  assert.equal(strikeState(g).total, 1, 'complaint timeout');
  g.player.busyUntil = null;
  const p1b = spawnEvent(g, 'P1');
  const i = availableChoices(g, p1b).find(c => /耐心說明/.test(c.text)).index;
  choose(g, p1b.id, i, { rng: rigged(false, 0.95) });
  assert.equal(strikeState(g).total, 2, 'failed complaint');
  assert.equal(g.tally.fails.at(-1).defId, 'P1');
});

test('three strikes in a week: district talk (score penalty, inbox), the next working day at 14:00 at the table', () => {
  const g = quiet(12);
  to(g, hm(15));
  const out = [];
  for (let k = 0; k < CONFIG.modes.normal.talkAt; k++) addStrike(g, 'test', out);
  const s = strikeState(g);
  assert.equal(s.points, 0, 'points reset after the talk');
  assert.equal(s.talks.length, 1);
  assert.equal(g.bonus.talks, -CONFIG.modes.normal.talkPenalty);
  assert.ok(out.some(e => e.type === 'talkScheduled'));
  assert.match(g.inbox.at(-1).title, /約談通知/);
  assert.equal(s.talkPending, true);
  to(g, hm(22) + 1);
  advanceDay(g);
  const talk = g.events.active.find(i => i.defId === 'districtTalk');
  assert.ok(talk, 'the talk is waiting at the table');
  assert.equal(g.clock.minute, CONFIG.challenge.talkMinute);
  assert.equal(s.talkPending, false);
  // 解釋成功：退回 1 分
  to(g, hm(14, 20));
  g.player.busyUntil = null;
  const i = availableChoices(g, talk).find(c => /解釋/.test(c.text)).index;
  choose(g, talk.id, i, { rng: rigged(true, 0.3) });
  assert.equal(g.bonus.talks, -CONFIG.modes.normal.talkPenalty + 1);
  assert.equal(computeScore(g).talks, g.bonus.talks);
});

test('strikes reset on Monday; the talk penalty is capped; the total never goes below 0', () => {
  const g = quiet(13);
  addStrike(g, 'x');
  addStrike(g, 'x');
  toDay(g, 6);
  assert.equal(strikeState(g).points, 0);
  assert.equal(strikeState(g).earned, 0);
  assert.equal(strikeState(g).total, 2);
  g.bonus.talks = -999;
  assert.equal(computeScore(g).talks, -CONFIG.modes.normal.talkPenaltyMax);
  assert.ok(computeScore(g).total >= 0);
});

// ───────── 客訴的連鎖 ─────────

test('word of mouth: a failed complaint costs the other students present in that slot', () => {
  const g = quiet(21);
  to(g, hm(18, 50));
  const seatedNow = g.today.sessions.filter(s => s.slot === 2 && s.status === 'seated');
  assert.ok(seatedNow.length >= 2, `${seatedNow.length} seated`);
  const target = seatedNow[0].studentId;
  const peers = wordOfMouth(g, target);
  assert.deepEqual(peers.map(p => p.studentId).sort((a, b) => a - b), seatedNow.slice(1).map(s => s.studentId).sort((a, b) => a - b));
  const [lo, hi] = CONFIG.modes.normal.wordOfMouth;
  assert.ok(peers.every(p => p.delta <= -lo && p.delta >= -hi));
  // 真的套用：P1 逾時
  const before = new Map(seatedNow.map(s => [s.studentId, activeSession(g, s.studentId).delta]));
  spawnEvent(g, 'P1', { bind: { studentId: target } });
  to(g, hm(19, 10));
  for (const s of seatedNow.slice(1)) assert.ok(activeSession(g, s.studentId).delta < before.get(s.studentId), `${s.studentId} heard about it`);
});

test('follow-up call: a failed complaint may bring a call the next working day (14:00–16:00)', () => {
  withConfig('modes.normal.followUpChance', 1, () => {
    const g = quiet(22);
    to(g, hm(15));
    const p = spawnEvent(g, 'P1');
    to(g, hm(15, 30));
    assert.equal(g.followUps.length, 1);
    const f = g.followUps[0];
    assert.equal(f.day, 2);
    assert.ok(f.minute >= CONFIG.challenge.followUpFrom && f.minute <= CONFIG.challenge.followUpTo);
    assert.equal(f.studentId, p.bind.studentId);
    to(g, hm(22) + 1);
    advanceDay(g);
    g.events.noTriggers = true;
    to(g, f.minute + 5);
    const call = g.events.active.find(i => i.defId === 'followUpCall');
    assert.ok(call, 'the parent calls again');
    assert.equal(call.bind.studentId, f.studentId);
    assert.equal(g.followUps.length, 0);
    // 追擊電話沒接：不會再追擊
    to(g, f.minute + 30);
    assert.equal(g.followUps.length, 0);
  });
});

test('due follow-ups skip closed days and are dropped for students who left', () => {
  const g = quiet(23);
  g.followUps = [{ day: 1, minute: hm(14), studentId: 1, from: 'P1' }, { day: 1, minute: hm(14), studentId: 2, from: 'P1' }];
  withdraw(g, studentById(g, 2));
  g.today.closed = true;
  assert.deepEqual(dueFollowUps(g, hm(15)), []);
  g.today.closed = false;
  assert.deepEqual(dueFollowUps(g, hm(15)).map(f => f.studentId), [1]);
  assert.equal(g.followUps.length, 0);
});

// ───────── 流失 ─────────

test('nightly churn: only students below 60% can leave; the chance grows with how far below', () => {
  withConfig('challenge.churn.perPoint', 1, () => {
    const g = quiet(31);
    g.competitor.status = 'ended';
    const a = g.students[0];
    const b = g.students[1];
    for (const s of g.students) { s.satisfaction = 80; s.siblingId = undefined; }
    a.satisfaction = 55;
    b.satisfaction = 60;
    const ev = nightly(g);
    assert.equal(a.status, 'withdrawn');
    assert.equal(b.status, 'enrolled');
    assert.deepEqual(ev, [{ type: 'withdrawn', name: a.name, reason: 'churn' }]);
    assert.equal(g.withdrawLog.at(-1).reason, 'churn');
  });
  withConfig('challenge.churn.perPoint', 0, () => {
    const g = quiet(31);
    for (const s of g.students) s.satisfaction = 41;
    nightly(g);
    assert.equal(enrolledCount(g), 20, 'no churn at perPoint 0');
  });
});

test('siblings: pairs per difficulty, same hair; leaving takes the sibling along (not for debug removals)', () => {
  for (const mode of ['normal', 'hard']) {
    const g = createGame({ managerId: 'female', seed: 32, mode });
    const sib = g.students.filter(s => s.siblingId != null);
    assert.equal(sib.length, 2 * CONFIG.modes[mode].siblingPairs, mode);
    for (const s of sib) {
      const o = studentById(g, s.siblingId);
      assert.equal(o.siblingId, s.id);
      assert.equal(o.look.hair, s.look.hair);
    }
  }
  const g = quiet(32);
  const s = g.students.find(x => x.siblingId != null);
  const out = withdraw(g, s, 'low');
  assert.deepEqual(out.map(x => x.id), [s.id, s.siblingId]);
  assert.equal(studentById(g, s.siblingId).status, 'withdrawn');
  assert.deepEqual(g.withdrawLog.map(w => w.reason), ['low', 'sibling']);
  const h = quiet(32);
  const t = h.students.find(x => x.siblingId != null);
  withdraw(h, t);
  assert.equal(studentById(h, t.siblingId).status, 'enrolled', 'debug removal leaves the sibling');
  assert.equal(h.withdrawLog.length, 0);
});

test('competitor: opens once in week 2–3, warns in the inbox, raises drift and churn for a week, then ends', () => {
  const g = quiet(33);
  const c = g.competitor;
  assert.ok(c.day >= CONFIG.challenge.competitor.dayMin && c.day <= CONFIG.challenge.competitor.dayMax);
  assert.equal(c.until - c.day + 1, CONFIG.challenge.competitor.days);
  toDay(g, c.day);
  assert.equal(c.status, 'active');
  assert.ok(competitorActive(g));
  assert.ok(g.inbox.some(m => /對面新開補習班/.test(m.title)));
  // 下滑多 extraDrift；低於 below（70%）就可能被挖走
  withConfig('challenge.churn.perPoint', 1, () => {
    for (const s of g.students) { s.satisfaction = 90; s.siblingId = undefined; }
    const x = g.students.find(s => s.status === 'enrolled');
    x.satisfaction = 65;
    g.clock.ended = true;
    const ev = nightly(g);
    g.clock.ended = false;
    assert.equal(x.status, 'withdrawn');
    assert.equal(ev[0].reason, 'competitor');
    const y = g.students.find(s => s.status === 'enrolled');
    assert.equal(y.satisfaction, 90 + CONFIG.challenge.competitor.extraDrift);
  });
  assert.ok(chancePerCheck(DEFS.get('P5'), g) > chancePerCheck(DEFS.get('P5'), quiet(33)), 'P5 more likely');
  toDay(g, c.until + 1);
  assert.equal(c.status, 'ended');
  assert.ok(g.inbox.some(m => /優惠結束/.test(m.title)));
  assert.equal(competitorDay(g), null, 'only once');
});

test('withdrawn students pack their bag: in class they leave now, otherwise they walk in and out', () => {
  const g = quiet(34);
  to(g, hm(17, 10));
  const s = g.today.sessions.find(x => x.status === 'seated');
  const st = studentById(g, s.studentId);
  st.siblingId = undefined;
  withdraw(g, st, 'transfer');
  advanceGame(g, 0.5);
  assert.equal(s.leftEarly, true);
  assert.ok(g.npcs.some(n => n.ref === st.id && n.farewell === 'leave'));
  // 不在店裡的：走進來拿東西再出去
  const other = g.students.find(x => x.status === 'enrolled' && !activeSession(g, x.id) && !g.today.sessions.some(y => y.studentId === x.id));
  other.siblingId = undefined;
  withdraw(g, other, 'churn');
  updateFarewells(g);
  const npc = g.npcs.find(n => n.id === `bye${other.id}`);
  assert.ok(npc);
  assert.equal(npc.farewell, 'visit');
  to(g, hm(17, 40));
  assert.ok(!g.npcs.some(n => n.id === `bye${other.id}`), 'walked out again');
});

test('the lowest satisfaction is remembered (for the rescue badge)', () => {
  const g = quiet(35);
  const st = g.students[0];
  st.satisfaction = 45;
  checkThresholds(g, st);
  st.satisfaction = 75;
  checkThresholds(g, st);
  assert.equal(st.lowest, 45);
  assert.equal(BADGE_CHECKS.rescueLow(g), true);
});

// ───────── 星星、頭銜 ─────────

test('weekly stars: goals met − 1, +1 for a clean week (few strikes, no talk); titles from accumulated stars', () => {
  const g = quiet(41);
  const rec = n => ({ week: 1, count: n });
  assert.equal(rateWeek(g, rec(3)).stars, 3);
  assert.equal(rateWeek(g, rec(2)).stars, 2);
  assert.equal(rateWeek(g, rec(1)).stars, 1);
  assert.equal(rateWeek(g, rec(0)).stars, 0);
  const s = strikeState(g);
  s.earned = CONFIG.modes.normal.cleanStrikes + 1;
  assert.equal(rateWeek(g, rec(3)).stars, 2, 'too many strikes');
  s.earned = 0;
  s.talks.push({ week: 1, day: 2, penalty: 2 });
  assert.equal(rateWeek(g, rec(1)).stars, 0, 'a talk this week');
  assert.equal(rateWeek(g, { week: 1, count: 3, stars: 1 }).stars, 1, 'rated once');
  assert.equal(titleIndexFor(0), 0);
  for (const [i, t] of TITLES.entries()) {
    assert.equal(titleIndexFor(t.stars), i);
    if (t.stars > 0) assert.equal(titleIndexFor(t.stars - 1), i - 1);
  }
  assert.equal(TITLES.at(-1).name, '金牌教室長');
});

test('a promotion is flagged on the week that crosses a title threshold', () => {
  const g = quiet(42);
  g.goalHistory = [{ week: 1, stars: 3, count: 3 }];
  const r = { week: 2, count: 3 };
  g.goalHistory.push(r);
  rateWeek(g, r);
  assert.equal(r.stars, 3);
  assert.equal(r.promoted, '正式教室長');
  assert.match(g.inbox.at(-1).text, /正式教室長/);
});

test('Friday evaluation records stars, strikes and a comment (through the game loop)', () => {
  const g = quiet(43);
  toDay(g, 5);
  to(g, hm(22) + 1);
  const h = g.goalHistory.find(x => x.week === 1);
  assert.ok(h);
  assert.ok(Number.isInteger(h.stars) && h.stars >= 0 && h.stars <= 3);
  assert.equal(typeof h.comment, 'string');
  assert.ok(g.inbox.some(m => /第1週評價/.test(m.title)));
  assert.equal(evaluateWeek(g), h);
});

// ───────── 成就 ─────────

test('badge data: 12+ badges with unique ids, valid medal/glyph pixel art', () => {
  assert.ok(BADGES.length >= 12);
  assert.equal(new Set(BADGE_IDS).size, BADGES.length);
  for (const b of BADGES) {
    assert.ok(BADGE_CHECKS[b.id], b.id);
    assert.ok(GLYPHS[b.glyph], b.glyph);
    assert.ok(TIER_PALETTES[b.tier], b.tier);
  }
  assert.ok(MEDAL.length === 16 && MEDAL.every(r => r.length === 16));
  for (const [k, g] of Object.entries(GLYPHS)) assert.ok(g.length === 8 && g.every(r => r.length === 8), k);
  assert.ok(STAR.every(r => r.length === STAR[0].length));
});

test('badges unlock once per run from the state', () => {
  const g = quiet(51);
  assert.deepEqual(evaluateBadges(g), []);
  g.enrolledTotal = 5;
  assert.deepEqual(evaluateBadges(g), ['enrollFive']);
  assert.deepEqual(evaluateBadges(g), [], 'only once');
  assert.deepEqual(g.badges.map(b => b.id), ['enrollFive']);
  const h = createGame({ managerId: 'male', seed: 51, mode: 'hard' });
  h.withdrawLog = [];
  finishGame(h, 'graded');
  const ids = evaluateBadges(h);
  assert.ok(ids.includes('hardClear') && ids.includes('noWithdrawals') && ids.includes('noTalks'));
  const o = createGame({ managerId: 'male', seed: 51, mode: 'hard' });
  finishGame(o, 'gameover', 'enrolled');
  assert.ok(!evaluateBadges(o).includes('hardClear'), 'game over is not a clear');
});

test('zero-timeout day badge: a full day with ≥ 3 events and no timeouts', () => {
  const g = quiet(52);
  g.events.dayCounts[1] = { S1: 2, P1: 1 };
  g.clock.ended = true;
  assert.equal(BADGE_CHECKS.zeroTimeoutDay(g), true);
  g.tally.timeouts = [{ abs: hm(18), defId: 'S1' }];
  assert.equal(BADGE_CHECKS.zeroTimeoutDay(g), false);
});

test('achievements persist across games in their own key; storage failures are safe', () => {
  const st = memStorage();
  assert.deepEqual(loadAchievements(st), { version: 1, unlocked: {}, mode: 'normal' });
  assert.deepEqual(recordBadges(st, ['enrollFive', 'nope'], 'normal', '2026-12-08'), { ok: true });
  assert.deepEqual(loadAchievements(st).unlocked, { enrollFive: { date: '2026-12-08', mode: 'normal' } });
  recordBadges(st, ['enrollFive'], 'hard', '2026-12-09');
  assert.deepEqual(loadAchievements(st).unlocked.enrollFive, { date: '2026-12-08', mode: 'hard' }, 'hard upgrades the mark, keeps the date');
  savePreferredMode(st, 'hard');
  assert.equal(loadAchievements(st).mode, 'hard');
  assert.ok(st.m.has(ACH_KEY));
  assert.ok(!st.m.has('classroom-manager-sim.save'), 'separate from the save');
  st.setItem(ACH_KEY, '{oops');
  assert.deepEqual(loadAchievements(st).unlocked, {});
  assert.equal(recordBadges(throwing, ['enrollFive']).ok, false);
  assert.deepEqual(loadAchievements(throwing).unlocked, {});
  assert.equal(recordBadges(null, ['enrollFive']).ok, false);
});

// ───────── 存檔、統計 ─────────

test('save round-trip keeps the Phase G state (hard mode, strikes, follow-ups, siblings, badges)', () => {
  const g = createGame({ managerId: 'female', seed: 61, mode: 'hard' });
  advanceGame(g, 200);
  addStrike(g, 'x');
  g.followUps.push({ day: 2, minute: hm(14, 30), studentId: 3, from: 'P1' });
  g.badges.push({ id: 'enrollFive', day: 1 });
  const r = deserialize(serialize(g));
  assert.equal(serialize(r), serialize(g));
  assert.equal(r.version, SAVE_VERSION);
  assert.equal(r.mode, 'hard');
  assert.equal(r.strikes.total, 1);
  assert.ok(r.students.some(s => s.siblingId != null));
  assert.equal(r.competitor.day, g.competitor.day);
});

test('end-of-game stats: timeouts, withdrawals, stars, most-failed event', () => {
  const g = quiet(62);
  g.tally.timeouts = [{ abs: 1, defId: 'P1' }, { abs: 2, defId: 'P1' }, { abs: 3, defId: 'S1' }];
  g.tally.fails = [{ abs: 4, defId: 'S1' }, { abs: 5, defId: 'S1' }];
  g.withdrawLog = [{ studentId: 1, day: 2, reason: 'low' }];
  g.goalHistory = [{ week: 1, stars: 2 }, { week: 2, stars: 3 }];
  const s = gameStats(g);
  assert.equal(s.timeouts, 3);
  assert.equal(s.withdrawals, 1);
  assert.deepEqual(s.stars, [2, 3]);
  assert.equal(s.mostFailed.defId, 'S1');
  assert.equal(s.mostFailed.count, 3);
  assert.ok(!/\{/.test(plainTitle('P1')));
});

test('the new tasks are well-formed: district talk at the table, follow-up call at the phone', () => {
  const talk = DEFS.get('districtTalk');
  const call = DEFS.get('followUpCall');
  assert.equal(talk.kind, 'task');
  assert.equal(talk.steps[0].location.target, 'meetingTable');
  assert.equal(call.steps[0].location.target, 'phone');
  assert.ok(call.complaint && call.scaleNegatives);
  const g = quiet(63);
  const inst = createInstance(g, 'followUpCall', { studentId: 1 });
  assert.ok(availableChoices(g, inst).length >= 2);
});

test('hard and normal from the same seed share the schedule (difficulty does not reshuffle the week)', () => {
  const a = createGame({ managerId: 'female', seed: 64 });
  const b = createGame({ managerId: 'female', seed: 64, mode: 'hard' });
  assert.equal(JSON.stringify(a.schedule), JSON.stringify(b.schedule));
  assert.equal(JSON.stringify(a.today.sessions), JSON.stringify(b.today.sessions));
});
