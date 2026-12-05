// 區管加分任務（設計文件 §9.1）：發放、抽題、進度、完成判定、加分上限。M11（經理查店）的紀錄也放這裡，判定在 managerVisit。
// 純邏輯，不碰 DOM，也不 import eventEngine（eventEngine 反過來呼叫 completeMissionByInst；任務實例由 state.js 建立）。
//
// 決定性：抽題與 M3 指定的學生用 createRng(deriveSeed(seed, 'mission', 天))，只看種子和天數，不消耗當天的 rng.plan。
// 計數型任務看 state.tally（core/tally.js）在期限內的筆數，在每個檢查點判定。
import { CONFIG } from '../data/config.js';
import { MISSIONS, MANAGER_MISSION, missionById } from '../data/missions.js';
import { createRng, deriveSeed, pick } from './rng.js';
import { pushInbox, isTrashDay, trashRecord } from './goals.js';
import { studentById, projectedSatisfaction } from './students.js';
import { tallyAbs, tallyIn } from './tally.js';
import { formatTime, nextDayWord, weekdayIndexOf } from './clock.js';

const C = CONFIG.missions;
const T = CONFIG.time;

export function createMissionState() {
  return { drawn: [], history: [] };
}

// 第 1、3、5、…、19 天
export const isMissionDay = day => day >= 1 && day < T.totalDays && (day - 1) % C.issueEvery === 0;

// 期限涵蓋的天（當天、隔天）
export const windowDays = day => [day, day + 1].filter(d => d <= T.totalDays);
// 颱風停課日（A7）不算：那天沒有學生、不用倒垃圾
const isClosed = (state, d) => (state.closedDays ?? []).includes(d);
export const openWindowDays = (state, day) => windowDays(day).filter(d => !isClosed(state, d));

const enrolled = state => state.students.filter(s => s.status === 'enrolled');
export const happyStudents = state => enrolled(state).filter(s => projectedSatisfaction(state, s) >= C.happyAt);
// 期限內（當天、隔天）有排課的學生（M1 要到座位邀請，人要來上課才行）
export function hasClassIn(state, studentId, day) {
  const wds = openWindowDays(state, day).map(weekdayIndexOf);
  return [...(state.schedule ?? []), ...(state.week?.extra ?? [])].some(e => e.studentId === studentId && wds.includes(e.weekday));
}
export const unhappyStudents = state => enrolled(state).filter(s => projectedSatisfaction(state, s) < C.rescueBelow);

// 抽題條件（沒有寫 eligible 的任務永遠符合）
export const ELIGIBLE = {
  happyStudent: (state, day) => happyStudents(state).some(s => hasClassIn(state, s.id, day)),
  unhappyStudent: state => unhappyStudents(state).length > 0,
  trashDayInWindow: (state, day) => openWindowDays(state, day).some(isTrashDay),
};

// 這個任務在期限內還做得到嗎（颱風停課之後、補發新任務前檢查）。
// 硬條件：跟「哪天有課、哪天倒垃圾」有關的任務（M10、M1）。
// 時間：剩下的工作時間（14:00–22:00、不含停課日）夠不夠——計數型任務（M3、M7、M8、M9）照還差多少按比例要
// `countWorkMinutes`（一整個工作天），有動作的任務（M1、M4、M5、M6）要 `actionWorkMinutes`；M2 隨時做得到。
// opts.ignoreClosed：假裝沒有停課（用來分辨「停課才做不到」跟「本來就已經失敗了」）；opts.time === false：只看硬條件。
const LAST_CLASS_END = Math.max(...T.slots.map(s => s.end));
const COUNT_CHECKS = new Set(['interviews', 'soothes', 'enrolls', 'rescue']);
export function missionPossible(state, rec, opts = {}) {
  const m = missionById(rec.id);
  const closed = d => !opts.ignoreClosed && isClosed(state, d);
  const today = state.clock.day;
  const minute = state.clock.minute;
  const deadlineDay = Math.floor(rec.deadlineAbs / 1440) + 1;
  const days = [];
  for (let d = today; d <= deadlineDay; d++) if (!closed(d)) days.push(d);
  if (m?.check === 'trashOnTime') {
    if (!days.some(d => isTrashDay(d) && (d > today || (minute < C.trashBefore && trashRecord(state, d)?.status !== 'failed')))) return false;
  }
  if (m?.eligible === 'happyStudent') {
    const later = days.filter(d => d > today || minute < LAST_CLASS_END);
    const wds = later.map(weekdayIndexOf);
    const ids = new Set(happyStudents(state).map(s => s.id));
    if (![...(state.schedule ?? []), ...(state.week?.extra ?? [])].some(e => ids.has(e.studentId) && wds.includes(e.weekday))) return false;
  }
  if (opts.time === false) return true;
  const left = workingMinutes(state, nowAbs(state), rec.deadlineAbs, { ignoreClosed: opts.ignoreClosed });
  if (COUNT_CHECKS.has(m?.check)) {
    const c = rec.issuedAbs != null ? missionCount(state, rec) : null;
    const share = m.check === 'rescue' ? (c && c.value >= c.target ? 0 : 1)
      : c ? Math.max(0, c.target - c.value) / c.target : 1;
    return left >= C.countWorkMinutes * share;
  }
  if (m?.instance) return left >= C.actionWorkMinutes;
  return true;
}

// 兩個絕對分鐘之間的工作時間：只算每天 14:00–22:00，跳過停課日（過夜的時間不算）
export function workingMinutes(state, fromAbs, toAbs, { ignoreClosed = false } = {}) {
  let sum = 0;
  for (let d = Math.floor(fromAbs / 1440) + 1; d <= Math.floor(toAbs / 1440) + 1; d++) {
    if (!ignoreClosed && isClosed(state, d)) continue;
    const a = Math.max(fromAbs, tallyAbs(d, T.dayStart));
    const b = Math.min(toAbs, tallyAbs(d, T.dayEnd));
    if (b > a) sum += b - a;
  }
  return sum;
}

// 停課讓進行中的任務做不到了 → 取消（不算失敗），訊息匣說明；期限內還有工作時間（≥ 2 小時）就補發一個做得到的新任務。
// 停課之前就已經做不到的不會變成取消＋補發：M10（19:10 前沒倒垃圾，19:12 才宣布停課）→ 直接失敗；
// 其他（M1 沒有開心的學生、計數型任務時間本來就不太夠）→ 不動，期限到了照常判定。
// 回傳補發的紀錄（有 instance 的由呼叫端 eventEngine 建立實例）。
export function cancelImpossibleMissions(state, out = []) {
  const replaced = [];
  for (const rec of activeMissions(state)) {
    if (rec.id === MANAGER_MISSION.id || missionPossible(state, rec)) continue;
    if (!missionPossible(state, rec, { ignoreClosed: true, time: false })) {
      // 倒垃圾已經錯過＝確定失敗，現在就判；M1（滿意度還會變）留到期限照常判定
      if (missionById(rec.id)?.check === 'trashOnTime') failMission(state, rec, '19:10 前沒有倒垃圾', out);
      continue;
    }
    if (!missionPossible(state, rec, { ignoreClosed: true })) continue;
    rec.status = 'cancelled';
    rec.endedAbs = nowAbs(state);
    rec.note = '颱風停課';
    if (rec.instId) state.events.active = state.events.active.filter(i => i.id !== rec.instId);
    out.push({ type: 'missionCancelled', id: rec.id, title: rec.title });
    const workLeft = workingMinutes(state, nowAbs(state), rec.deadlineAbs);
    const repl = workLeft >= C.replaceMinWork ? drawReplacement(state, rec) : null;
    pushInbox(state, {
      from: '區管',
      title: `加分任務取消：${rec.title}`,
      text: `颱風停課，「${rec.title}」做不到了，這題取消（不算失敗）。${repl ? `
補發新任務：${repl.title}（${briefText(state, missionById(repl.id), repl.bind)}）
期限不變：${deadlineLabelAbs(state, repl.deadlineAbs)}・完成 +${repl.points} 分` : ''}`,
    });
    if (repl) replaced.push(repl);
  }
  return replaced;
}

function drawReplacement(state, old) {
  const rng = createRng(deriveSeed(state.seed, 'mission-replace', state.clock.day, old.n));
  const drawn = new Set(state.missions.drawn);
  // 補發的題目要在剩下的時間（同一個期限）做得到：不到一個工作天就不會抽到面談／招生／安撫這種計數型任務
  const ok = MISSIONS.filter(m => m.id !== old.id && isEligible(state, m, state.clock.day) && m.check !== 'rescue'
    && missionPossible(state, { id: m.id, deadlineAbs: old.deadlineAbs, bind: {} }));
  const fresh = ok.filter(m => !drawn.has(m.id));
  const m = pick(rng, fresh.length ? fresh : ok);
  if (!m) return null;
  const rec = newRecord(state, m, { deadlineAbs: old.deadlineAbs });
  rec.day = old.day; // 同一個發放日的名額（不會多一個發放日）
  rec.replaces = old.n;
  state.missions.drawn.push(m.id);
  return rec;
}

function deadlineLabelAbs(state, abs) {
  const day = Math.floor(abs / 1440) + 1;
  const when = day === state.clock.day ? '今天' : day === state.clock.day + 1 ? nextDayWord(state.clock.day) : `第${day}天`;
  return `${when} ${formatTime(abs % 1440)} 前`;
}

export function isEligible(state, m, day = state.clock.day) {
  return !m.eligible || !!ELIGIBLE[m.eligible](state, day);
}

// 先從「本局還沒抽過、而且現在符合條件」的抽；一個都沒有就從「符合條件」的抽（允許重複）
export function drawMission(state, day, rng) {
  const drawn = new Set(state.missions?.drawn ?? []);
  const ok = MISSIONS.filter(m => isEligible(state, m, day));
  const fresh = ok.filter(m => !drawn.has(m.id));
  return pick(rng, fresh.length ? fresh : ok);
}

const nowAbs = state => tallyAbs(state.clock.day, state.clock.minute);

function newRecord(state, m, { deadlineAbs, bind = {} }) {
  state.missions ??= createMissionState();
  const rec = {
    n: state.missions.history.length + 1,
    id: m.id,
    title: m.title,
    short: m.short,
    points: m.points,
    day: state.clock.day,
    issuedAbs: nowAbs(state),
    deadlineAbs,
    status: 'active', // 'active' | 'done' | 'failed'
    bind,
    instId: null,
    endedAbs: null,
    awarded: 0,
    note: null,
  };
  state.missions.history.push(rec);
  return rec;
}

function briefText(state, m, bind) {
  return m.brief
    .replace('{next}', nextDayWord(state.clock.day))
    .replace('{student}', studentById(state, bind.studentId)?.name ?? '')
    .replace('{sat}', String(bind.startSat ?? ''));
}

// 單數天 14:00（startDay，週目標之後）：抽一個任務。回傳紀錄（有 instance 的任務由呼叫端建立實例，記在 rec.instId）
// forcedId：測試／除錯用，直接發這一題（不看發放日；條件不符的 M3 會失敗回傳 null）
export function issueMission(state, forcedId = null) {
  const day = state.clock.day;
  state.missions ??= createMissionState();
  if (!forcedId && (!isMissionDay(day) || state.missions.history.some(h => h.day === day && h.id !== MANAGER_MISSION.id))) return null;
  const rng = createRng(deriveSeed(state.seed, 'mission', day));
  const m = forcedId ? MISSIONS.find(x => x.id === forcedId) : drawMission(state, day, rng);
  if (!m) return null;
  const bind = {};
  if (m.check === 'rescue') {
    const s = pick(rng, unhappyStudents(state));
    if (!s) return null;
    bind.studentId = s.id;
    bind.startSat = projectedSatisfaction(state, s);
  }
  const rec = newRecord(state, m, { deadlineAbs: tallyAbs(day + 1, C.deadlineMinute), bind });
  state.missions.drawn.push(m.id);
  pushInbox(state, {
    from: '區管',
    title: `加分任務：${m.title}`,
    text: `${briefText(state, m, bind)}\n期限：${nextDayWord(day)} 22:00 前・完成 +${m.points} 分（加分任務最多 +${CONFIG.score.missionsMax}）`,
  });
  return rec;
}

// M11：經理來訪當天 14:00（managerVisit 呼叫），期限 = 經理離開的時間
export function issueManagerMission(state) {
  state.missions ??= createMissionState();
  const day = state.clock.day;
  if (state.missions.history.some(h => h.id === MANAGER_MISSION.id && h.day === day)) return null;
  const rec = newRecord(state, MANAGER_MISSION, { deadlineAbs: tallyAbs(day, CONFIG.manager.leave) });
  pushInbox(state, {
    from: '區管',
    title: `今天經理要來・加分任務：${MANAGER_MISSION.title}`,
    text: `${MANAGER_MISSION.brief}\n完成 +${MANAGER_MISSION.points} 分（算在加分任務的 +${CONFIG.score.missionsMax} 上限裡）`,
  });
  return rec;
}

// 某一天的 M11 紀錄（經理順延時，舊的那天的紀錄收掉，不會兩天都算）
export const managerMissionFor = (state, day) => (state.missions?.history ?? []).find(h => h.id === MANAGER_MISSION.id && h.day === day) ?? null;

// 經理當天才改期（已經發了 M11）：把還在進行的那筆收掉
export function dropManagerMission(state, day) {
  const rec = managerMissionFor(state, day);
  if (!rec || rec.status !== 'active') return false;
  state.missions.history.splice(state.missions.history.indexOf(rec), 1);
  pushInbox(state, { from: '區管', title: '經理今天不來了', text: '經理改期了，今天的「經理在場全部搞定」取消。' });
  return true;
}

export const activeMissions = state => (state.missions?.history ?? []).filter(h => h.status === 'active');
export const missionRecord = (state, id) => (state.missions?.history ?? []).find(h => h.id === id && h.status === 'active') ?? null;

// 所有完成的任務分數加總，最多 +10
export function missionBonus(state) {
  const sum = (state.missions?.history ?? []).filter(h => h.status === 'done').reduce((a, h) => a + h.points, 0);
  return Math.min(CONFIG.score.missionsMax, sum);
}

export function completeMission(state, rec, out = [], atAbs = nowAbs(state)) {
  if (!rec || rec.status !== 'active') return false;
  const before = state.bonus.missions ?? 0;
  rec.status = 'done';
  rec.endedAbs = atAbs;
  state.bonus.missions = missionBonus(state);
  rec.awarded = state.bonus.missions - before;
  out.push({ type: 'missionDone', id: rec.id, title: rec.title, points: rec.points, awarded: rec.awarded });
  return true;
}

export function failMission(state, rec, note, out = []) {
  if (!rec || rec.status !== 'active') return false;
  rec.status = 'failed';
  rec.endedAbs = nowAbs(state);
  rec.note = note ?? null;
  out.push({ type: 'missionFailed', id: rec.id, title: rec.title, note: rec.note });
  return true;
}

// 任務實例（M1、M4、M5、M6）的完成選項（效果 missionDone）。花的時間做完已經過了期限就不算。
export function completeMissionByInst(state, instId, doneAbs, out = []) {
  const rec = (state.missions?.history ?? []).find(h => h.instId === instId && h.status === 'active');
  if (!rec) return false;
  if (doneAbs > rec.deadlineAbs + 1e-9) {
    out.push({ type: 'notice', text: '來不及在期限前完成了……' });
    return false;
  }
  return completeMission(state, rec, out, doneAbs);
}

// 計數型任務的進度：{ value, target }
export function missionCount(state, rec) {
  const m = missionById(rec.id);
  const to = Math.min(nowAbs(state), rec.deadlineAbs);
  const from = rec.issuedAbs;
  switch (m?.check) {
    case 'interviews': return { value: tallyIn(state, 'interviews', from, to).length, target: C.interviews };
    case 'soothes': return { value: new Set(tallyIn(state, 'soothes', from, to).map(e => e.studentId)).size, target: C.soothes };
    case 'enrolls': return { value: tallyIn(state, 'enrolls', from, to).length, target: C.enrolls };
    case 'trashOnTime': return { value: tallyIn(state, 'trash', from, to).filter(e => e.minute < C.trashBefore).length, target: 1 };
    case 'noTimeouts': return { value: tallyIn(state, 'timeouts', from, to).length, target: 0 };
    case 'managerNoTimeouts': { // 經理進門之後才算
      const start = state.manager?.presentFromAbs;
      return { value: start == null ? 0 : tallyIn(state, 'timeouts', start + 0.5, to).length, target: 0 };
    }
    case 'rescue': {
      const st = studentById(state, rec.bind.studentId);
      return { value: st ? projectedSatisfaction(state, st) : 0, target: C.rescueTarget };
    }
    default: return null;
  }
}

// 每個檢查點（22:00 收尾之後）：計數型任務的判定、到期失敗。M11 由 managerVisit 判定。
export function missionsTick(state, out = []) {
  const now = nowAbs(state);
  for (const rec of activeMissions(state)) {
    if (rec.id === MANAGER_MISSION.id) {
      // 保險：過了期限經理還沒在店裡（不該發生）→ 收掉，不會一直掛著
      if (now >= rec.deadlineAbs - 1e-9 && state.manager?.status !== 'visiting') failMission(state, rec, '經理沒有來', out);
      continue;
    }
    const m = missionById(rec.id);
    const due = now >= rec.deadlineAbs - 1e-9;
    if (m?.check === 'noTimeouts') {
      if (missionCount(state, rec).value > 0) failMission(state, rec, '有事情逾時了', out);
      else if (due) completeMission(state, rec, out, rec.deadlineAbs);
    } else if (m?.check === 'rescue') {
      const st = studentById(state, rec.bind.studentId);
      if (st?.status !== 'enrolled') failMission(state, rec, `${st?.name ?? '學生'}休會了`, out);
      else if (missionCount(state, rec).value >= C.rescueTarget) completeMission(state, rec, out);
    } else if (m?.check) {
      const c = missionCount(state, rec);
      if (c && c.value >= c.target) completeMission(state, rec, out);
    }
    if (rec.status === 'active' && due) failMission(state, rec, '期限到了', out);
  }
  return out;
}

// ───────── 畫面用 ─────────

export function deadlineLabel(state, rec) {
  const day = Math.floor(rec.deadlineAbs / 1440) + 1;
  const when = day === state.clock.day ? '今天' : day === state.clock.day + 1 ? nextDayWord(state.clock.day) : `第${day}天`;
  return `${when} ${formatTime(rec.deadlineAbs % 1440)} 前`;
}

// 目標欄的進度小字
export function progressText(state, rec) {
  const m = missionById(rec.id);
  if (m?.instance) {
    const inst = state.events?.active?.find(i => i.id === rec.instId);
    const steps = m.instance.steps;
    if (m.id === 'M1') return '找 ≥90% 的學生';
    if (steps.length > 1 && inst) return `${steps.findIndex(s => s.id === inst.step)}/${steps.length}`;
    return '';
  }
  const c = missionCount(state, rec);
  if (!c) return '';
  if (m.check === 'noTimeouts' || m.check === 'managerNoTimeouts') return c.value ? `逾時 ${c.value}` : '目前零逾時';
  if (m.check === 'rescue') return `${studentById(state, rec.bind.studentId)?.name ?? ''} ${c.value}%→${c.target}%`;
  if (m.check === 'trashOnTime') return '19:10 前';
  return `${c.value}/${c.target}`;
}

// HUD：進行中的任務列（一般任務＋經理來訪日的 M11）
export function missionStatus(state) {
  return activeMissions(state).map(rec => ({
    id: rec.id, title: rec.title, short: rec.short, points: rec.points,
    progress: progressText(state, rec), deadline: deadlineLabel(state, rec),
  }));
}

// 下一個任務在第幾天（沒有了回傳 null）
export function nextMissionDay(day) {
  for (let d = day + 1; d < T.totalDays; d++) if (isMissionDay(d)) return d;
  return null;
}
