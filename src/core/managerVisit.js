// 經理查店（設計文件 §9.2）：排日期、停課順延、跟訪查撞期、走動、碎碎念、看到「！」與逾時、心情、評語、M11。
// 純邏輯，不碰 DOM。
//
// 決定性：
// - 來訪日在開局時用 deriveSeed(seed, 'managerVisit') 決定（不消耗任何其他亂數）。
// - 經理的所有決定（進門、換地點、碎碎念、看到事件、離開）只在檢查點（每 5 遊戲分鐘）做，亂數用 deriveSeed(seed, 'mgr…', 天, …)。
// - 「經理在哪裡」用邏輯位置：出發的檢查點＋路徑＋速度算出來的格子，不看畫面上的補間位置，所以跟畫面更新頻率無關。
import { CONFIG } from '../data/config.js';
import { ARRIVAL } from '../data/maps.js';
import { RANT_LINES, WANDER_POINTS, commentText } from '../data/manager.js';
import { createRng, deriveSeed, randInt, pick } from './rng.js';
import { tallyAbs, tallyIn } from './tally.js';
import { spawnVisitor, sendOut, npcById } from './visitors.js';
import { setPath } from './npc.js';
import { findPath } from './pathfind.js';
import { pushInbox } from './goals.js';
import { seatSpot } from './students.js';
import { wantsUpstairs } from './teachers.js';
import { issueManagerMission, managerMissionFor, dropManagerMission, completeMission, failMission } from './missions.js';
import { nextDayWord } from './clock.js';
import { isBusy, stepOf, stepLocation, rescheduleInspection, managerBlocks, nowAbs } from './eventEngine.js';

const M = CONFIG.manager;
const T = CONFIG.time;
const NPC_ID = 'manager';
const ceil5 = v => Math.ceil(v / CONFIG.events.checkEveryMinutes - 1e-9) * CONFIG.events.checkEveryMinutes;
const cheb = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

// ───────── 排日期（§9.2）─────────

export function planManagerVisit(seed) {
  const rng = createRng(deriveSeed(seed, 'managerVisit'));
  const day = randInt(rng, M.dayMin, M.dayMax);
  return {
    day, plannedDay: day, postponed: 0,
    status: 'scheduled', // 'scheduled' | 'visiting' | 'left' | 'cancelled'
    mood: 0, log: [], comment: null, commentText: null,
    presentFromAbs: null, leftAbs: null, previewDay: null,
    nextRant: null, rants: 0, rant: null, usedLines: [],
    seen: [], seenTimeouts: [], leg: null, pauseUntil: null,
  };
}

// 如果經理來訪日跟訪查同一天，訪查改到下一個工作天
export function resolveInspectionClash(state, out = []) {
  const ins = state.inspection;
  if (ins?.status === 'scheduled' && managerBlocks(state, ins.day)) return rescheduleInspection(state, ins.day + 1, out);
  return false;
}

// 第 day 天變成停課日（A7 颱風假，Phase F 呼叫）：來訪日剛好是這天 → 順延到下一個不停課的工作天；
// 超過第 19 天就取消（沒有評語、沒有 M11）。state.closedDays（如果有）裡的天也算停課。
export function postponeForClosure(state, day, out = []) {
  const m = state.manager;
  if (!m || m.status !== 'scheduled' || m.day !== day) return false;
  if (day === state.clock.day) dropManagerMission(state, day); // 今天 14:00 已經發了 M11
  const closed = new Set([...(state.closedDays ?? []), day]);
  let d = day + 1;
  while (closed.has(d)) d += 1;
  if (d > M.lastDay) {
    m.status = 'cancelled';
    m.day = null;
    m.log.push({ day, minute: Math.floor(state.clock.minute), delta: 0, why: '停課順延超過期限，經理這次不來了' });
    out.push({ type: 'notice', text: '經理說：「颱風天就算了，這次不過去了。」' });
    return true;
  }
  m.day = d;
  m.postponed += 1;
  out.push({ type: 'notice', text: `經理查店順延到第${d}天。` });
  resolveInspectionClash(state, out);
  return true;
}

export const managerTomorrow = state => {
  const m = state.manager;
  return !!m && m.status === 'scheduled' && m.day === state.clock.day + 1;
};

export const managerToday = state => {
  const m = state.manager;
  return !!m && m.day === state.clock.day && (m.status === 'scheduled' || m.status === 'visiting');
};

export const managerPresent = state => state.manager?.status === 'visiting';

// 每天 14:00（startDay，在加分任務之後）：來訪日 → M11 進訊息匣
export function startManagerDay(state) {
  const m = state.manager;
  if (!m || m.status !== 'scheduled' || m.day !== state.clock.day) return null;
  return issueManagerMission(state);
}

// ───────── 邏輯位置 ─────────

function legPos(m, minute) {
  const leg = m.leg;
  if (!leg) return null;
  const idx = Math.floor((minute - leg.start) * M_SPEED + 1e-6);
  if (idx <= 0 || !leg.path.length) return leg.from;
  return leg.path[Math.min(idx, leg.path.length) - 1];
}
const M_SPEED = CONFIG.visitors.tilesPerGameMinute;

export function managerPos(state, minute = state.clock.minute) {
  const m = state.manager;
  return m?.status === 'visiting' ? legPos(m, minute) : null;
}

const legDone = (m, minute) => !m.leg || Math.floor((minute - m.leg.start) * M_SPEED + 1e-6) >= m.leg.path.length;

// 從現在的邏輯位置出發走一段路；畫面上的 NPC 先對齊邏輯位置再走同一條路
function startLeg(state, m, path, minute) {
  const from = legPos(m, minute);
  m.leg = { from: { floor: from.floor, x: from.x, y: from.y }, path: path.map(n => ({ floor: n.floor, x: n.x, y: n.y })), start: minute };
  const npc = npcById(state, NPC_ID);
  if (npc && !npc.leaving) {
    Object.assign(npc, { floor: from.floor, x: from.x, y: from.y, path: [], progress: 0 });
    const end = path.at(-1);
    if (end) setPath(npc, end);
    else npc.target = { ...from };
  }
}

function walkTo(state, m, target, minute, { stopShort = false } = {}) {
  const from = legPos(m, minute);
  let path = findPath(from, target) ?? [];
  if (stopShort && path.length) path = path.slice(0, -1);
  startLeg(state, m, path, minute);
}

function stopHere(state, m, minute) {
  startLeg(state, m, [], minute);
}

// ───────── 心情 ─────────

function changeMood(state, m, delta, why, out) {
  m.mood += delta;
  m.log.push({ day: state.clock.day, minute: Math.floor(state.clock.minute), delta, why });
  out.push({ type: 'managerMood', delta, why, mood: m.mood });
}

// 在場期間（進門那個檢查點已經處理過的逾時不算：那時候他還沒進門）
export const presenceStart = m => m.presentFromAbs + 0.5;

export const clampComment = mood => Math.max(CONFIG.score.commentMin, Math.min(CONFIG.score.commentMax, mood));

// 經理「看得到」一個事件的地點（決定性：座位、物件、樓層抵達格；人物用他的目的地，老師用他該在的樓層）
function sightTiles(state, inst, minute) {
  const loc = stepOf(inst).location ?? { kind: 'global' };
  switch (loc.kind) {
    case 'seat': {
      if (loc.pick || inst.bind.seat == null) return [];
      return [{ floor: 2, ...seatSpot(inst.bind.seat).seat }];
    }
    case 'tile': return stepLocation(state, inst).tiles ?? [];
    case 'floor': return [{ floor: loc.target, ...ARRIVAL[loc.target] }];
    case 'npc': {
      const npc = npcById(state, inst.bind.npcId);
      if (!npc) return [];
      if (npc.kind === 'teacher') {
        const floor = wantsUpstairs(state.today.staff, npc.ref, minute) ? 2 : 1;
        return [{ floor, ...M.teacherSight[floor] }];
      }
      return [npc.target ?? { floor: npc.floor, x: npc.x, y: npc.y }];
    }
    default: return [];
  }
}

function perceive(state, minute, out) {
  const m = state.manager;
  const now = tallyAbs(state.clock.day, minute);
  // 在場期間的逾時：每個 −2，M11 失敗
  for (const t of tallyIn(state, 'timeouts', presenceStart(m), now)) {
    if (m.seenTimeouts.includes(t.id)) continue;
    m.seenTimeouts.push(t.id);
    changeMood(state, m, M.timeoutPenalty, '看到事情逾時', out);
    failMission(state, managerMissionFor(state, m.day), '經理在場時有事情逾時', out);
  }
  // 4 格內正在冒「！」的事件、系統任務：每個 −1（同一個只算一次）
  const pos = legPos(m, minute);
  const graceAbs = nowAbs(state) - M.seenGrace + 1e-9;
  for (const inst of state.events.active) {
    if (inst.ephemeral || inst.kind === 'mission' || m.seen.includes(inst.id)) continue;
    if (inst.startedAbs > graceAbs || inst.touched) continue; // 剛冒出來來不及處理、或玩家已經在處理了
    if (sightTiles(state, inst, minute).some(t => t.floor === pos.floor && cheb(t, pos) <= M.sightRadius)) {
      m.seen.push(inst.id);
      changeMood(state, m, M.seenPenalty, '看到沒處理的「！」', out);
    }
  }
}

// ───────── 碎碎念 ─────────

function scheduleNextRant(state, m, minute) {
  const rng = createRng(deriveSeed(state.seed, 'mgrRant', state.clock.day, m.rants));
  const step = CONFIG.events.checkEveryMinutes;
  m.nextRant = ceil5(minute) + randInt(rng, M.rantMin / step, M.rantMax / step) * step;
}

function startRant(state, m, minute) {
  const rng = createRng(deriveSeed(state.seed, 'mgrLine', state.clock.day, m.rants));
  let free = RANT_LINES.map((_, i) => i).filter(i => !m.usedLines.includes(i));
  if (!free.length) free = RANT_LINES.map((_, i) => i);
  const line = pick(rng, free);
  m.usedLines.push(line);
  m.rants += 1;
  m.rant = { phase: 'approach', started: minute, since: minute, line, target: null, waitStart: null, shownAt: null };
}

const playerNear = (state, m, minute) => {
  const pos = legPos(m, minute);
  const p = state.player;
  return pos.floor === p.floor && cheb(pos, p) <= M.nearRadius;
};

function endRant(state, m, minute, extraPause = 0) {
  m.rant = null;
  scheduleNextRant(state, m, minute);
  m.pauseUntil = ceil5(minute + extraPause);
}

function rantTick(state, m, minute, out) {
  if (!m.rant) {
    if (m.nextRant == null || minute < m.nextRant) return;
    startRant(state, m, minute);
  }
  const r = m.rant;
  const p = state.player;
  if (r.phase === 'approach') {
    if (playerNear(state, m, minute)) {
      stopHere(state, m, minute);
      r.phase = isBusy(state) ? 'wait' : 'talk';
      r.since = minute;
      r.waitStart ??= minute;
      return;
    }
    if (minute - r.started >= M.approachGiveUp) {
      endRant(state, m, minute);
      out.push({ type: 'notice', text: '經理在店裡繞了一圈，找不到你，嘀咕了幾句。' });
      return;
    }
    const moved = !r.target || r.target.floor !== p.floor || r.target.x !== p.x || r.target.y !== p.y;
    if (moved || legDone(m, minute)) {
      r.target = { floor: p.floor, x: p.x, y: p.y };
      walkTo(state, m, r.target, minute, { stopShort: true });
    }
    return;
  }
  // 在旁邊等（教室長在忙，或畫面還沒機會顯示對話框）太久 → 算了，不扣分
  if (r.shownAt == null && minute - r.waitStart >= M.waitGiveUp) {
    endRant(state, m, minute);
    out.push({ type: 'notice', text: '經理等了半天，嘀咕一句「這麼忙啊」，先去別的地方看看。' });
    return;
  }
  if (r.phase === 'wait') {
    if (!playerNear(state, m, minute)) {
      r.phase = 'approach';
      r.target = null;
    } else if (!isBusy(state)) {
      r.phase = 'talk';
      r.since = minute;
    }
  } else if (r.phase === 'talk') {
    if (isBusy(state)) { // 對話框還沒顯示時玩家去忙別的了 → 回去等
      r.phase = 'wait';
      r.shownAt = null;
    } else if (r.shownAt != null && minute - r.shownAt >= M.talkTimeout) {
      changeMood(state, m, M.ignoredMood, '碎碎念沒人理', out);
      endRant(state, m, minute);
      out.push({ type: 'notice', text: '經理：「……你有在聽嗎？」搖搖頭走開了。' });
    }
  }
}

// 現在要顯示的碎碎念（對話框）：{ line, text } 或 null
export function rantPrompt(state) {
  const m = state.manager;
  if (m?.status !== 'visiting' || m.rant?.phase !== 'talk') return null;
  return { id: `${state.clock.day}:${m.rants}`, text: RANT_LINES[m.rant.line] };
}

// 畫面真的把碎碎念的對話框打開了：從這時候開始算「沒回應」的時間
export function presentRant(state) {
  const r = state.manager?.rant;
  if (state.manager?.status !== 'visiting' || r?.phase !== 'talk') return false;
  r.shownAt ??= state.clock.minute;
  return true;
}

// 玩家回應碎碎念：'listen'（原地 5 分鐘，心情 +1）或 'excuse'（不花時間，心情 −1）
export function answerRant(state, choice) {
  const m = state.manager;
  const out = [];
  if (m?.status !== 'visiting' || m.rant?.phase !== 'talk') return { ok: false, reason: 'none', out };
  const minute = state.clock.minute;
  if (choice === 'listen') {
    if (isBusy(state)) return { ok: false, reason: 'busy', out };
    Object.assign(state.player, { busyFrom: minute, busyUntil: minute + M.listenMinutes, busyLabel: '聽經理碎碎念' });
    changeMood(state, m, M.listenMood, '乖乖聽完碎碎念', out);
    endRant(state, m, minute, M.listenMinutes);
  } else {
    changeMood(state, m, M.excuseMood, '找藉口溜走', out);
    endRant(state, m, minute);
  }
  return { ok: true, out };
}

// ───────── 走動 ─────────

function wanderTick(state, m, minute) {
  if (!legDone(m, minute)) return;
  if (m.pauseUntil == null) {
    const rng = createRng(deriveSeed(state.seed, 'mgrPause', state.clock.day, minute));
    const step = CONFIG.events.checkEveryMinutes;
    m.pauseUntil = minute + randInt(rng, M.pauseMin / step, M.pauseMax / step) * step;
    return;
  }
  if (minute < m.pauseUntil) return;
  const here = legPos(m, minute);
  const rng = createRng(deriveSeed(state.seed, 'mgrWalk', state.clock.day, minute));
  const options = WANDER_POINTS.filter(p => !(p.floor === here.floor && p.x === here.x && p.y === here.y));
  walkTo(state, m, pick(rng, options), minute);
  m.pauseUntil = null;
}

// ───────── 進門、離開 ─────────

function arrive(state, m, minute, out) {
  const rng = createRng(deriveSeed(state.seed, 'mgrArrive', state.clock.day));
  state.npcs = state.npcs.filter(n => n.id !== NPC_ID);
  const npc = spawnVisitor(state, { id: NPC_ID, look: 'manager', spot: null, rng });
  m.status = 'visiting';
  m.presentFromAbs = tallyAbs(state.clock.day, minute);
  m.leg = { from: { floor: npc.floor, x: npc.x, y: npc.y }, path: [], start: minute };
  m.rant = null;
  m.seen = [];
  m.seenTimeouts = [];
  walkTo(state, m, WANDER_POINTS[0], minute); // 先走到大廳
  m.pauseUntil = null;
  scheduleNextRant(state, m, minute);
  out.push({ type: 'managerArrived' });
  out.push({ type: 'notice', text: '經理來了！他推了推眼鏡，打開資料夾。' });
}

function leave(state, m, minute, out) {
  m.status = 'left';
  m.leftAbs = tallyAbs(state.clock.day, minute);
  m.rant = null;
  const npc = npcById(state, NPC_ID);
  if (npc && !npc.leaving) sendOut(npc);
  const comment = clampComment(m.mood);
  m.comment = comment;
  m.commentText = commentText(comment);
  state.bonus.comment = comment;
  // M11：在場期間沒有任何逾時
  const rec = managerMissionFor(state, m.day);
  if (rec?.status === 'active') {
    if (tallyIn(state, 'timeouts', presenceStart(m), m.leftAbs).length) failMission(state, rec, '經理在場時有事情逾時', out);
    else completeMission(state, rec, out, m.leftAbs);
  }
  const signed = comment > 0 ? `+${comment}` : String(comment);
  pushInbox(state, { from: '經理', title: '查店結束', text: `${m.commentText}\n（經理評語 ${signed} 分）` });
  out.push({ type: 'managerLeft', comment });
}

// 每個檢查點（在事件之後）
export function managerTick(state, minute, out = []) {
  const m = state.manager;
  if (!m) return out;
  const day = state.clock.day;
  // 前一天 22:00：預告（以順延後的日期為準）
  if (minute >= T.dayEnd && managerTomorrow(state) && m.previewDay !== day) {
    m.previewDay = day;
    const word = nextDayWord(day);
    pushInbox(state, { from: '區管', title: `${word}經理要來`, text: `${word}（第${m.day}天）15:00–21:00 經理會來店裡巡視。\n事情不要放著逾時，經理都看在眼裡。` });
  }
  if (m.status === 'scheduled' && m.day === day && minute >= M.arrive && minute < M.leave && !state.clock.ended) arrive(state, m, minute, out);
  if (m.status !== 'visiting') return out;
  perceive(state, minute, out);
  if (minute >= M.leave || state.clock.ended) {
    leave(state, m, minute, out);
    return out;
  }
  rantTick(state, m, minute, out);
  if (!m.rant) wanderTick(state, m, minute);
  return out;
}

export { NPC_ID as MANAGER_NPC_ID };
