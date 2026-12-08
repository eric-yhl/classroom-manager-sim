// 平衡測試用的「真人速度」機器人（Phase F2；從 F1 審查的 human.mjs 改寫）。
// - 走真的 BFS 距離（每秒 6 格 = 每遊戲分鐘 3.75 格，男教室長 +15%），走到之後才能互動。
// - 換新目標時有反應時間、每個對話框有閱讀時間（profile.react／profile.read，單位：現實秒）。
// - 合理的玩家：倒垃圾日 19:00 先去倒垃圾；每週面談數落後時，空檔到電話主動約家長面談；
//   選項用期望值挑（擲骰、多步驟的後續、剩下的時間夠不夠走完），不是每次都賭。
// - 'idle'：完全不玩（不按任何鍵）。
// 只用 core/（不碰 DOM），可以在 node 裡跑很多種子。
import { CONFIG } from '../../src/data/config.js';
import * as S from '../../src/core/state.js';
import * as EE from '../../src/core/eventEngine.js';
import * as MV from '../../src/core/managerVisit.js';
import { neighbors } from '../../src/core/pathfind.js';
import { isWalkable, facingTile } from '../../src/core/movement.js';
import { ARRIVAL, MAP_W, MAP_H } from '../../src/data/maps.js';
import { MANAGERS } from '../../src/data/characters.js';
import { weekdayIndexOf } from '../../src/core/clock.js';
import { inClass, studentById } from '../../src/core/students.js';
import { trashRecord, isTrashDay } from '../../src/core/goals.js';
import { titleIndexFor, TITLES as CH_TITLES } from '../../src/core/challenge.js';

export const PROFILES = {
  average: { react: 1.0, read: 2.0 },
  skilled: { react: 0.5, read: 1.0 },
  idle: null,
};

const T = CONFIG.time;
const SEC_PER_MIN = T.realSecondsPerDay / (T.dayEnd - T.dayStart);
const DT = 0.25; // 遊戲分鐘
const FACINGS = ['up', 'down', 'left', 'right'];
const DIR = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
const key = n => `${n.floor}:${n.x},${n.y}`;

function distField(start) {
  const d = new Map([[key(start), 0]]);
  const q = [start];
  for (let i = 0; i < q.length; i++) {
    for (const m of neighbors(q[i])) {
      const k = key(m);
      if (d.has(k)) continue;
      d.set(k, d.get(key(q[i])) + 1);
      q.push(m);
    }
  }
  return n => d.get(key(n));
}

// 能處理這個實例的站位（面對目標，或站在可以走上去的目標上）
function candidateSpots(g, inst) {
  const loc = EE.stepLocation(g, inst);
  const p = g.player;
  if (loc.kind === 'global') return [{ ...p }];
  if (loc.kind === 'floor') return p.floor === loc.floor ? [{ ...p }] : [{ floor: loc.floor, ...ARRIVAL[loc.floor], facing: 'down' }];
  if (loc.floor == null) return [];
  // 對方還在走過來：走到他要去的地方等（看得出來他要去哪）
  const dest = loc.kind === 'npc' && EE.waitingForVisitor(g, inst) && loc.npc.target ? loc.npc.target : null;
  const targets = loc.kind === 'npc' ? [dest ?? { floor: loc.floor, x: loc.npc.x, y: loc.npc.y }] : loc.tiles;
  const out = [];
  for (const t of targets) {
    for (const f of FACINGS) {
      const [dx, dy] = DIR[f];
      const s = { floor: t.floor, x: t.x - dx, y: t.y - dy, facing: f };
      if (isWalkable(s.floor, s.x, s.y)) out.push(s);
    }
    if (isWalkable(t.floor, t.x, t.y)) out.push({ floor: t.floor, x: t.x, y: t.y, facing: 'down' });
  }
  if (dest) return out.filter(s => { const f = facingTile(s); return (f.x === dest.x && f.y === dest.y && s.floor === dest.floor) || (s.x === dest.x && s.y === dest.y && s.floor === dest.floor); });
  return out.filter(s => EE.playerMatches(g, inst, s, { includeWaiting: true }));
}

function bestSpot(g, inst, df) {
  let best = null;
  for (const c of candidateSpots(g, inst)) {
    const d = df(c);
    if (d == null) continue;
    if (!best || d < best.d) best = { ...c, d };
  }
  return best;
}

// ───────── 選項的期望值 ─────────

function seatedCount(g) {
  return (g.today?.sessions ?? []).filter(s => inClass(g, s)).length;
}
const enrolledN = g => g.students.filter(s => s.status === 'enrolled').length;

export function interviewNeed(g) {
  const goal = g.week.goals?.interviews ?? 0;
  const lastDay = g.clock.day + (T.daysPerWeek - 1 - weekdayIndexOf(g.clock.day));
  const upcoming = g.appointments.filter(a => a.day <= lastDay).length
    + g.events.active.filter(i => i.defId === 'meetingCall').length;
  return goal - g.week.interviewsDone - upcoming;
}

function effectValue(g, inst, eff, soothe) {
  if (!eff) return 0;
  const mult = soothe ? MANAGERS[g.managerId].traits.sootheMult : 1;
  const sat = n => (n > 0 ? n * mult : n);
  let v = 0;
  for (const [k, n] of Object.entries(eff)) {
    switch (k) {
      case 'targetSatisfaction': v += sat(n); break;
      case 'otherSatisfaction': v += sat(n); break;
      case 'nearbySatisfaction': v += sat(n) * 3; break;
      case 'areaSatisfaction': v += sat(n) * 4; break;
      case 'allSeatedSatisfaction': v += sat(n) * Math.max(4, seatedCount(g)); break;
      case 'allEnrolledSatisfaction': v += sat(n) * enrolledN(g); break;
      case 'enroll': v += 45 * n; break;
      case 'withdraw': v -= 70; break;
      case 'weeklySessions': v += 8; break;
      case 'interviewsDone': v += interviewNeed(g) > -1 ? 18 : 4; break;
      case 'meetingResolved': v += 3; break;
      case 'nextWeek': v += n === 'hard' ? -25 : 12; break;
      case 'capacityBonus': case 'coverSlot': case 'rescheduleOverflow': v += 6; break;
      case 'teacherReturn': v += 4; break;
      case 'hireTeacher': v += 8; break;
      case 'teacherCapacity': v += 6; break;
      case 'teacherLeaveBonus': v -= 4; break;
      case 'dayFlag': v += n === 'toiletBroken' ? -10 : n === 'teachersHappy' ? 8 : 0; break;
      case 'missionDone': v += 20; break;
      case 'studentReturn': v += 2; break;
      case 'talkScore': v += n * 15; break; // 區管約談：總分 ±1（Phase G）
      case 'special':
        if (n === 'chat') v -= trashSoon(g) ? 200 : 6;
        if (n === 'inspectEscort') v += 4;
        if (n === 'read') v += 10;
        if (n === 'callAll') v += 30;
        if (n === 'lineFail') v -= 10;
        if (n === 'callOne') v += 3;
        break;
      default: break;
    }
  }
  return v;
}

// 倒垃圾快開始了（P6 會被鎖 30 分鐘）
function trashSoon(g) {
  const m = g.clock.minute;
  return isTrashDay(g.clock.day) && !trashRecord(g, g.clock.day) && m >= CONFIG.goals.trashMinute - 35 && m < CONFIG.goals.trashMinute + CONFIG.goals.trashTimeout;
}

// 估計：從這一步之後還要走幾段、花多少時間
function stepChainValue(g, inst, def, stepId, ctx, depth) {
  const step = def.steps.find(s => s.id === stepId);
  if (!step || depth > 4) return 0;
  let best = -Infinity;
  for (const c of step.choices) {
    if (c.dismiss || c.when) continue; // 後面步驟的條件選項（when）先不管
    best = Math.max(best, choiceValue(g, inst, def, step, c, ctx, depth + 1).v);
  }
  return best === -Infinity ? 0 : best;
}

function choiceValue(g, inst, def, step, c, ctx, depth = 0) {
  const tags = new Set([...(def.tags ?? []), ...(c.tags ?? [])]);
  const soothe = tags.has('soothe');
  const timeoutV = effectValue(g, inst, def.onTimeout?.effects, false);
  const cost = EE.choiceCost(g, def, c);
  let v = effectValue(g, inst, c.effects, soothe) - cost * ctx.timeWeight;
  const branchV = (br, nextId) => {
    let x = effectValue(g, inst, br?.effects, soothe);
    if (nextId === step.id) x += timeoutV * 0.35; // 重來一次（拖時間）
    else if (nextId) x += futureValue(g, inst, def, nextId, cost, ctx, depth, timeoutV);
    return x;
  };
  if (c.roll) {
    const p = EE.rollChance(g, c.roll, inst);
    v += p * branchV(c.onSuccess, c.onSuccess?.next ?? c.next) + (1 - p) * branchV(c.onFail, c.onFail?.next ?? c.next);
  } else if (c.next) {
    v += futureValue(g, inst, def, c.next, cost, ctx, depth, timeoutV);
  }
  return { v, cost };
}

function futureValue(g, inst, def, nextId, cost, ctx, depth, timeoutV) {
  // 剩下幾段路（不同地點的步驟數），每段估 ctx.legMinutes
  const legs = countLegs(def, nextId);
  const need = cost + legs * ctx.legMinutes;
  const left = EE.remainingMinutes(g, inst) - (ctx.busyAhead ?? 0);
  if (need > left) return timeoutV - 2;
  return stepChainValue(g, inst, def, nextId, ctx, depth);
}

function countLegs(def, fromId, seen = new Set()) {
  const step = def.steps.find(s => s.id === fromId);
  if (!step || seen.has(fromId)) return 0;
  seen.add(fromId);
  const nexts = step.choices.map(c => c.next ?? c.onSuccess?.next).filter(n => n && n !== fromId);
  const more = nexts.length ? Math.min(...nexts.map(n => countLegs(def, n, new Set(seen)))) : 0;
  return 1 + more;
}

export function pickChoice(g, inst, ctx) {
  const def = EE.defOf(inst);
  const step = EE.stepOf(inst);
  const avail = EE.availableChoices(g, inst);
  let best = null;
  for (const a of avail) {
    const c = step.choices[a.index];
    if (c.dismiss) continue;
    const { v } = choiceValue(g, inst, def, step, c, ctx);
    if (!best || v > best.v) best = { index: a.index, v };
  }
  return best?.index ?? null;
}

// ───────── 一局 ─────────

export function playGame({ seed, managerId, profile = 'average', maxDays = T.totalDays, onDay = null, mode = 'normal' }) {
  const prof = typeof profile === 'string' ? PROFILES[profile] : profile;
  const g = S.createGame({ managerId, seed, mode });
  const stats = { seed, managerId, days: 0, timeouts: 0, byDef: {}, spawned: {}, trashDays: 0, trashFailed: 0, handled: 0, booked: 0 };
  if (!prof) {
    while (!g.finished && stats.days < maxDays) {
      S.advanceGame(g, T.dayEnd - T.dayStart + 1);
      collectDay(g, stats);
      S.advanceDay(g);
    }
    return finishStats(g, stats);
  }
  const agent = createAgent(g, prof, { stats });
  while (!g.finished && stats.days < maxDays) {
    while (!g.clock.ended && !g.finished) {
      S.advanceGame(g, DT);
      if (g.clock.ended || g.finished) break;
      agent.tick();
    }
    collectDay(g, stats);
    onDay?.(g, stats);
    if (g.finished) break;
    S.advanceDay(g);
    agent.reset();
  }
  return finishStats(g, stats);
}

// 一位玩家：每 DT 遊戲分鐘呼叫一次 tick()（advanceGame 之後）。
// opts.book：面談數落後時主動約；opts.policy：'ev'（期望值）或 'first'（第一個不賭的選項＝最完整的處理）；
// opts.only：只處理這個實例（solo）
export function createAgent(g, prof, { stats = { handled: 0, booked: 0 }, book = true, policy = 'ev', only = null } = {}) {
  const REACT = prof.react / SEC_PER_MIN;
  // 對話框暫停時鐘時，閱讀不花遊戲時間（只剩反應時間）
  const READ = CONFIG.dialogPausesClock ? 0 : prof.read / SEC_PER_MIN;
  const speed = CONFIG.walkTilesPerSecond * SEC_PER_MIN * (MANAGERS[g.managerId].traits.speedMult ?? 1);
  const legMinutes = REACT + READ + 22 / speed; // 一段路：反應＋閱讀＋平均 22 格
  let plan = null;
  let last = null;
  return {
    reset() { plan = null; last = null; },
    tick() {
      const now = EE.nowAbs(g);
      if (MV.rantPrompt(g) && !EE.isBusy(g)) MV.answerRant(g, 'listen');
      if (EE.isBusy(g)) return;
      if (plan?.type === 'event') {
        const inst = g.events.active.find(i => i.id === plan.instId);
        if (!inst || inst.step !== plan.step) plan = null;
      }
      if (!plan) {
        plan = makePlan(g, { REACT, READ, speed, last, legMinutes, book, only });
        return;
      }
      if (now + 1e-9 < plan.readyAt) return;
      Object.assign(g.player, { floor: plan.spot.floor, x: plan.spot.x, y: plan.spot.y, facing: plan.spot.facing });
      if (plan.type === 'book') {
        const st = studentById(g, plan.studentId);
        if (st?.status === 'enrolled' && !g.appointments.some(a => a.studentId === st.id)) {
          const inst = EE.startTask(g, 'meetingBook', { studentId: st.id });
          const cs = EE.availableChoices(g, inst);
          if (cs.length) {
            const today = cs.find(c => /今天/.test(c.text));
            const r = EE.choose(g, inst.id, (today ?? cs[0]).index);
            if (r.ok) stats.booked++;
          }
          EE.cancelEvent(g, inst.id);
        }
        plan = null;
        last = null;
        return;
      }
      const inst = g.events.active.find(i => i.id === plan.instId);
      if (!inst || !EE.playerMatches(g, inst, g.player)) {
        // 對方還在走過來：原地等（不用再反應、讀一次）
        if (inst && EE.waitingForVisitor(g, inst)) {
          // 等的時候冒出別的事 → 先去處理
          const other = g.events.active.some(i => i !== inst && !i.ephemeral && i.kind !== 'mission' && (!only || i.id === only)
            && !EE.waitingForVisitor(g, i) && EE.defOf(i).special !== 'districtVisit' && EE.availableChoices(g, i).length);
          if (!other) {
            plan.readyAt = now + DT;
            return;
          }
        }
        plan = null;
        return;
      }
      const ctx = { timeWeight: 0.35 + 0.25 * othersOpen(g, inst), legMinutes };
      const idx = policy === 'first' ? firstChoice(g, inst) : pickChoice(g, inst, ctx);
      plan = null;
      if (idx == null) return;
      const r = EE.choose(g, inst.id, idx);
      if (r.ok) {
        stats.handled++;
        last = inst.id;
      }
    },
  };
}

// 「最完整的處理」：第一個不是「晚點再說」、不賭的選項（沒有就第一個）
export function firstChoice(g, inst) {
  const step = EE.stepOf(inst);
  const cs = EE.availableChoices(g, inst).filter(c => !step.choices[c.index].dismiss);
  return (cs.find(c => c.roll == null) ?? cs[0])?.index ?? null;
}

// 單獨一個事件（審查的 solo.mjs）：安靜的一局、第 day 天 minute 時產生，玩家從 start 出發。回傳 { ok, outcome, minutes, timeout }
export function soloRun(defId, { seed = 1, managerId = 'female', profile = 'average', minute, start, policy = 'ev', day = 1, rainy = false, mode = 'normal' } = {}) {
  const prof = typeof profile === 'string' ? PROFILES[profile] : profile;
  const g = S.createGame({ managerId, seed, mode });
  g.events.noTriggers = true;
  while (g.clock.day < day) {
    S.advanceGame(g, T.dayEnd - T.dayStart + 1);
    S.advanceDay(g);
    g.events.noTriggers = true;
  }
  g.events.active = [];
  S.advanceGame(g, minute - g.clock.minute);
  if (rainy) g.today.rainy = true;
  Object.assign(g.player, start, { facing: 'down', busyUntil: null });
  const inst = EE.spawnEvent(g, defId);
  if (!inst) return null;
  const t0 = EE.nowAbs(g);
  const agent = createAgent(g, prof, { book: false, policy, only: inst.id });
  while (g.events.active.includes(inst) && !g.clock.ended) {
    S.advanceGame(g, DT);
    if (!g.events.active.includes(inst)) break;
    agent.tick();
  }
  const h = g.events.history.find(x => x.title === EE.titleOf(g, inst)) ?? g.events.history[0];
  return { ok: h?.outcome !== 'timeout', outcome: h?.outcome, minutes: EE.nowAbs(g) - t0, timeout: EE.defOf(inst).timeoutMinutes };
}

function othersOpen(g, inst) {
  return g.events.active.filter(i => i !== inst && !i.ephemeral && i.kind !== 'mission' && i.deadlineAbs - EE.nowAbs(g) < 40).length;
}

// 下一件要做的事
function makePlan(g, { REACT, READ, speed, last, legMinutes, book, only }) {
  const now = EE.nowAbs(g);
  const df = distField(g.player);
  const usable = g.events.active.filter(i => !i.ephemeral && (!only || i.id === only)
    && EE.availableChoices(g, i).some(c => !EE.stepOf(i).choices[c.index].dismiss));
  const isA5 = i => EE.defOf(i).special === 'districtVisit';
  const klass = i => {
    if (i.defId === 'trashRun') return 0;
    if (i.id === last && EE.remainingMinutes(g, i) < 30) return 1; // 做到一半的事先做完
    if (i.kind === 'mission' || isA5(i)) return 3;
    return 2;
  };
  const ready = usable.filter(i => !EE.waitingForVisitor(g, i));
  const order = list => [...list].sort((a, b) => klass(a) - klass(b) || a.deadlineAbs - b.deadlineAbs);
  for (const inst of order(ready)) {
    if (isA5(inst) && !only) {
      // 區管巡店：其他事都處理完了，而且還有看得到的「！」（例如家長還在走過來）才陪同；沒事就讓它過
      const open = g.events.active.filter(i => i !== inst && !i.ephemeral && i.kind !== 'mission' && !i.touched).length;
      if (!open) continue;
    }
    const spot = bestSpot(g, inst, df);
    if (!spot) continue;
    const fresh = last !== inst.id;
    const phone = EE.stepLocation(g, inst).target === 'phone' ? READ * 0.5 : 0; // 電話選單多看一眼
    return { type: 'event', instId: inst.id, step: inst.step, spot, readyAt: now + (fresh ? REACT : 0) + spot.d / speed + READ + phone };
  }
  // 空檔：面談數落後 → 去電話約家長面談（今天 16:00 前、或明天不是下週）
  const bt = EE.bookTimes(g);
  const canTomorrow = bt.tomorrow != null && weekdayIndexOf(g.clock.day) < T.daysPerWeek - 1;
  if (book && !g.today.closed && interviewNeed(g) > 0 && (bt.today != null || canTomorrow)) {
    const st = EE.bookableStudents(g).find(s => !s.meetingPending);
    const phone = EE.tileTargets('phone')[0];
    if (st) {
      const spot = bestPhoneSpot(df, phone);
      return { type: 'book', studentId: st.id, spot, readyAt: now + REACT + spot.d / speed + READ * 2.5 };
    }
  }
  // 等家長走過來的：先走過去等
  for (const inst of order(usable.filter(i => EE.waitingForVisitor(g, i)))) {
    const spot = bestSpot(g, inst, df);
    if (!spot) continue;
    return { type: 'event', instId: inst.id, step: inst.step, spot, readyAt: now + REACT + spot.d / speed + READ };
  }
  return null;
}

function bestPhoneSpot(df, t) {
  let best = null;
  for (const f of FACINGS) {
    const [dx, dy] = DIR[f];
    const s = { floor: t.floor, x: t.x - dx, y: t.y - dy, facing: f };
    if (!isWalkable(s.floor, s.x, s.y)) continue;
    const ft = facingTile(s);
    if (ft.x !== t.x || ft.y !== t.y) continue;
    const d = df(s);
    if (d != null && (!best || d < best.d)) best = { ...s, d };
  }
  return best;
}

function collectDay(g, stats) {
  const d = g.clock.day;
  stats.days++;
  for (const t of (g.tally.timeouts ?? []).filter(t => t.abs >= (d - 1) * 1440 && t.abs < d * 1440)) {
    stats.timeouts++;
    stats.byDef[t.defId] = (stats.byDef[t.defId] ?? 0) + 1;
  }
  for (const [id, n] of Object.entries(g.events.dayCounts[d] ?? {})) stats.spawned[id] = (stats.spawned[id] ?? 0) + n;
  for (const w of g.today?.stats?.withdrawals ?? []) {
    stats.withdrawals = (stats.withdrawals ?? 0) + 1;
    if (w.reason === 'churn') stats.churn = (stats.churn ?? 0) + 1;
    if (w.reason === 'sibling') stats.sibling = (stats.sibling ?? 0) + 1;
  }
  const rec = trashRecord(g, d);
  if (rec && rec.status !== 'auto') {
    stats.trashDays++;
    if (rec.status === 'failed') stats.trashFailed++;
  }
}

function finishStats(g, stats) {
  const e = g.ending;
  return {
    ...stats,
    score: e.score.total,
    scoreParts: e.score,
    grade: e.grade,
    ending: e.kind + (e.reason ? `:${e.reason}` : ''),
    endDay: e.day,
    enrolled: e.enrolled,
    weeks: (g.goalHistory ?? []).map(h => h.count),
    // Phase G
    strikes: g.strikes?.total ?? 0,
    talks: g.strikes?.talks?.length ?? 0,
    stars: (g.goalHistory ?? []).map(h => h.stars ?? 0),
    title: CH_TITLES[titleIndexFor((g.goalHistory ?? []).reduce((a, h) => a + (h.stars ?? 0), 0))].name,
    badges: (g.badges ?? []).map(b => b.id),
  };
}
