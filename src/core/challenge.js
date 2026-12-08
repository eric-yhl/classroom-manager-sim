// Phase G：難度、壓力與流失、成就感（純邏輯，不碰 DOM）。
// - 難度（state.mode：'normal' | 'hard'）的數字在 CONFIG.modes，這裡只有怎麼套用。
// - 區管記點（state.strikes）：逾時、客訴處理失敗 +1；一週記滿 → 下一個上班日 14:00 約談（系統任務 districtTalk）、扣總分。
// - 流失：每晚滿意度低於 60% 的學生可能不續報（休會）；對面新開補習班的那一週更容易流失；兄弟姊妹一起走。
// - 客訴的連鎖：口耳相傳（同時段的學生 −2～−4%）、隔天家長再打來（系統任務 followUpCall）。
// - 每週星星、頭銜（見習 → 正式 → 資深 → 金牌）。
// 決定性：亂數都用 deriveSeed(種子, 名稱, 天, …)，只看種子與遊戲時間。
import { CONFIG } from '../data/config.js';
import { EVENTS } from '../data/events.js';
import { TASKS } from '../data/tasks.js';
import { createRng, deriveSeed, rand, randInt, chance, shuffle } from './rng.js';
import { weekOf, weekdayIndexOf, isLastDay, slotAt } from './clock.js';
import { pushInbox } from './goals.js';
import { studentById, activeSession, leaveEarly, npcId as studentNpcId, ENTRY_ROWS, checkThresholds, withdraw } from './students.js';
import { createNpc, setPath, atTarget } from './npc.js';
import { sendOut } from './visitors.js';

const CH = CONFIG.challenge;
const ST = CONFIG.students;
export const MODES = Object.keys(CONFIG.modes);

// 這一局的難度數值（舊的狀態沒有 mode → 普通）
export const modeOf = state => CONFIG.modes[state?.mode] ?? CONFIG.modes.normal;
export const modeLabel = mode => (CONFIG.modes[mode] ?? CONFIG.modes.normal).label;

// ───────── 難度：事件期限、頻率、成功率文字 ─────────

// 事件的期限（遊戲分鐘）。困難：× timeoutScale，四捨五入到 5 分鐘（檢查點），最少 15 分（但不會比普通還長）；
// 個別事件可以用 hardTimeoutMinutes 指定（太短會來不及的多步驟事件）。系統任務、加分任務不變。
export function eventTimeout(def, state) {
  const t = def.timeoutMinutes;
  const scale = modeOf(state).timeoutScale ?? 1;
  if (def.kind !== 'event' || t === 'dayEnd' || !Number.isFinite(t) || scale === 1) return t;
  if (state?.mode === 'hard' && def.hardTimeoutMinutes != null) return def.hardTimeoutMinutes;
  const step = CONFIG.events.checkEveryMinutes;
  return Math.min(t, Math.max(15, Math.round((t * scale) / step) * step));
}

// 困難模式的成功率只給感覺，不給數字
export function oddsText(p) {
  if (p >= 0.75) return '很有把握';
  if (p >= 0.55) return '應該可以';
  if (p >= 0.35) return '有點冒險';
  return '賭一把';
}

// ───────── 區管記點與約談 ─────────

export function strikeState(state) {
  state.strikes ??= { week: weekOf(state.clock.day), points: 0, earned: 0, total: 0, talks: [], talkPending: false };
  return state.strikes;
}

// 週一：這週的點數歸零（還沒約談的照樣會約）
export function resetWeekStrikes(state) {
  const s = strikeState(state);
  s.week = weekOf(state.clock.day);
  s.points = 0;
  s.earned = 0;
}

const TALK_TEXTS = [
  '這週已經記到第三點了。{when} 14:00 請到面談桌，我們聊一下。帶筆記本。',
  '家長群組已經有人在討論你們店了。{when} 14:00 面談桌見，不要遲到。',
  '總部問我你們店是不是人手不夠。{when} 14:00 我過去一趟，我們好好談談。',
];

// 記點：逾時、客訴處理失敗。滿 talkAt 點 → 約談（扣總分、下一個上班日 14:00 區管來店裡）
export function addStrike(state, reason, out = [], n = 1) {
  const s = strikeState(state);
  s.points += n;
  s.earned += n;
  s.total += n;
  out.push({ type: 'strike', points: s.points, reason });
  const m = modeOf(state);
  if (s.points < m.talkAt) return;
  s.points = 0;
  const penalty = m.talkPenalty;
  state.bonus.talks = (state.bonus.talks ?? 0) - penalty;
  s.talks.push({ day: state.clock.day, week: weekOf(state.clock.day), penalty });
  const last = isLastDay(state.clock);
  // 還沒約談又記滿一次：還是只有一場約談，但每次記滿都扣分；pendingTalks＝下一場約談要一起算的罰分次數
  const again = s.talkPending;
  s.talkPending = !last;
  s.pendingTalks = last ? 0 : (again ? s.pendingTalks ?? 1 : 0) + 1;
  const when = weekdayIndexOf(state.clock.day) === CONFIG.time.daysPerWeek - 1 ? '下週一' : '明天';
  const text = last
    ? '最後一天還記到第三點……我會直接寫進你的考核。'
    : again
      ? `約談還沒談，你又記滿 ${m.talkAt} 點了。${when} 14:00 的約談一起算（這是第 ${s.pendingTalks} 次罰分）。`
      : TALK_TEXTS[(s.talks.length - 1) % TALK_TEXTS.length].replace('{when}', when);
  pushInbox(state, { from: '區管', title: `約談通知（記滿 ${m.talkAt} 點）`, text: `${text}\n（約談：總分 −${penalty}）` });
  out.push({ type: 'talkScheduled', penalty, last, again: again && !last });
}

// 約談的選項／逾時：多扣或退回一點（不會變成加分）
export function adjustTalkScore(state, n) {
  state.bonus.talks = Math.min(0, (state.bonus.talks ?? 0) + n);
}

// ───────── 客訴的連鎖 ─────────

// 這位學生「那個時段」：今天有課就是那一堂；沒有就是現在（或下一堂）的時段
function complaintSlot(state, studentId) {
  const s = state.today?.sessions.find(x => x.studentId === studentId && x.status !== 'cancelled');
  if (s) return s.slot;
  const m = state.clock.minute;
  return (slotAt(m) ?? CONFIG.time.slots.find(x => m < x.start))?.id ?? null;
}

// 口耳相傳的對象與扣多少：同一個時段（今天）、現在人在補習班的其他在籍學生（還沒來的不算）
const PRESENT = new Set(['coming', 'seated', 'leaving', 'waiting']);
export function wordOfMouth(state, studentId) {
  const slot = complaintSlot(state, studentId);
  if (slot == null) return [];
  const rng = createRng(deriveSeed(state.seed, 'wom', state.clock.day, Math.floor(state.clock.minute), studentId));
  const [lo, hi] = modeOf(state).wordOfMouth;
  const peers = (state.today?.sessions ?? []).filter(s => s.slot === slot && s.studentId !== studentId && PRESENT.has(s.status)
    && studentById(state, s.studentId)?.status === 'enrolled');
  const seen = new Set();
  const out = [];
  for (const p of peers) {
    if (seen.has(p.studentId)) continue;
    seen.add(p.studentId);
    out.push({ studentId: p.studentId, delta: -randInt(rng, lo, hi) });
  }
  return out;
}

// 隔天家長再打來（機率 modes.followUpChance）：14:00–16:00 的某個檢查點。追擊電話本身不會再追擊。
export function scheduleFollowUp(state, studentId, fromDefId) {
  if (fromDefId === 'followUpCall' || isLastDay(state.clock) || studentId == null) return null;
  const rng = createRng(deriveSeed(state.seed, 'followUp', state.clock.day, Math.floor(state.clock.minute), studentId));
  if (!chance(rng, modeOf(state).followUpChance)) return null;
  if ((state.followUps ?? []).some(f => f.studentId === studentId)) return null;
  const step = CONFIG.events.checkEveryMinutes;
  const minute = CH.followUpFrom + randInt(rng, 0, (CH.followUpTo - CH.followUpFrom) / step) * step;
  const f = { day: state.clock.day + 1, minute, studentId, from: fromDefId };
  (state.followUps ??= []).push(f);
  return f;
}

// 到時間的追擊電話（停課日不打；停課而錯過的，下一個上班日照打）
export function dueFollowUps(state, minute) {
  if (!state.followUps?.length || state.today?.closed) return [];
  const day = state.clock.day;
  const due = state.followUps.filter(f => f.day < day || (f.day === day && minute >= f.minute));
  if (!due.length) return [];
  state.followUps = state.followUps.filter(f => !due.includes(f));
  return due.filter(f => studentById(state, f.studentId)?.status === 'enrolled');
}

// ───────── 流失 ─────────

// 開局：對面新開補習班的日子（第 2–3 週）、兄弟姊妹
export function planCompetitor(seed) {
  const c = CH.competitor;
  const rng = createRng(deriveSeed(seed, 'competitor'));
  const day = randInt(rng, c.dayMin, c.dayMax);
  return { day, until: day + c.days - 1, status: 'planned' };
}

export function assignSiblings(state) {
  const rng = createRng(deriveSeed(state.seed, 'siblings'));
  const ids = shuffle(rng, state.students.map(s => s.id));
  const pairs = Math.min(modeOf(state).siblingPairs, Math.floor(ids.length / 2));
  for (let k = 0; k < pairs; k++) {
    const a = studentById(state, ids[2 * k]);
    const b = studentById(state, ids[2 * k + 1]);
    a.siblingId = b.id;
    b.siblingId = a.id;
    // 兄弟姊妹長得像：同樣的髮色、膚色
    b.look = { ...b.look, hair: a.look.hair, skin: a.look.skin };
  }
}

export const competitorActive = state => {
  const c = state.competitor;
  return !!c && c.status === 'active' && state.clock.day <= c.until;
};

const COMPETITOR_NAME = '「頂尖菁英」補習班';

// 每天 14:00：開幕、結束的訊息
export function competitorDay(state) {
  const c = state.competitor;
  if (!c) return null;
  const day = state.clock.day;
  if (c.status === 'planned' && day >= c.day) {
    c.status = 'active';
    c.until = Math.max(c.until, day + CH.competitor.days - 1);
    pushInbox(state, {
      from: '區管', title: '⚠ 對面新開補習班',
      text: `對面新開了一家${COMPETITOR_NAME}，開幕優惠「報名送平板、第一個月免費」。\n這一週（到第${c.until}天）家長會比較心動：滿意度偏低的學生很容易被挖走，大家的新鮮感也掉得比較快。顧好每一位學生！`,
    });
    return 'opened';
  }
  if (c.status === 'active' && day > c.until) {
    c.status = 'ended';
    const lost = (state.withdrawLog ?? []).filter(w => w.day >= c.day && w.day <= c.until).length;
    pushInbox(state, {
      from: '區管', title: '對面的開幕優惠結束了',
      text: lost ? `對面的優惠結束了。這段期間走了 ${lost} 位學生……之後要靠招生補回來。` : '對面的優惠結束了，我們一個學生都沒被挖走。做得好！',
    });
    return 'ended';
  }
  return null;
}

// 22:00（closeDay 之後）：對面開幕期間多下滑一點；滿意度低於 60% 的學生可能不續報。回傳畫面用的事件。
// 最後一天收店之後就結算了：不再流失（不會把通關的一局變成 Game Over）
export function nightly(state) {
  if (state.today?.closed || isLastDay(state.clock)) return [];
  const out = [];
  const comp = competitorActive(state);
  if (comp) {
    for (const st of state.students) {
      if (st.status !== 'enrolled' || st.satisfaction < (ST.driftFloor ?? 0)) continue;
      st.satisfaction = Math.max(0, Math.min(100, st.satisfaction + CH.competitor.extraDrift));
      checkThresholds(state, st);
    }
    state.today.stats.competitorDrift = CH.competitor.extraDrift;
  }
  const rng = createRng(deriveSeed(state.seed, 'churn', state.clock.day));
  const mult = modeOf(state).churnMult * (comp ? CH.competitor.churnMult : 1);
  for (const st of [...state.students]) {
    if (st.status !== 'enrolled') continue;
    const r = rand(rng);
    // 平常：低於 60% 才可能不續報；對面開幕的那一週：低於 competitor.below（70%）就可能被挖走
    const below = (comp ? CH.competitor.below : ST.meetingBelow) - st.satisfaction;
    if (below <= 0) continue;
    const booked = (state.appointments ?? []).some(a => a.studentId === st.id);
    const p = below * CH.churn.perPoint * mult * (booked ? CH.churn.bookedMult : 1);
    if (r < p) {
      for (const w of withdrawStudent(state, st, comp ? 'competitor' : 'churn')) out.push({ type: 'withdrawn', name: w.name, reason: w.reason });
    }
  }
  return out;
}

// students.withdraw 會帶走兄弟姊妹；這裡回傳實際休會的人（含原因），給畫面用
export function withdrawStudent(state, st, reason) {
  return withdraw(state, st, reason).map(s => ({ name: s.name, reason: s === st ? reason : 'sibling' }));
}

// ───────── 休會的人「收書包」走出去（畫面；邏輯上已經休會了）─────────
// state.farewells：剛休會、還沒在地圖上走出去的學生。營業時間：在上課的直接收書包早退；不在店裡的走進來拿東西再走。
const FAREWELL_SPOT = { floor: 1, x: 5, y: 6 };
const FAREWELL_WAIT = 4;

export function updateFarewells(state) {
  const minute = state.clock.minute;
  const evs = [];
  for (const npc of state.npcs) {
    if (npc.farewell !== 'visit' || npc.leaving || !atTarget(npc)) continue;
    if (npc.waitUntil == null) npc.waitUntil = minute + FAREWELL_WAIT;
    else if (minute >= npc.waitUntil) sendOut(npc);
  }
  if (!state.farewells?.length || state.clock.ended || state.today?.closed) return evs;
  const day = state.clock.day;
  for (const id of state.farewells) {
    const s = activeSession(state, id);
    if (s) {
      for (const e of leaveEarly(state, id)) evs.push(e);
      const npc = state.npcs.find(n => n.id === studentNpcId(s));
      if (npc) npc.farewell = 'leave';
      continue;
    }
    const going = state.today?.sessions.find(x => x.studentId === id && (x.status === 'leaving' || x.status === 'exiting' || x.status === 'waiting'));
    const gNpc = going && state.npcs.find(n => n.id === studentNpcId(going));
    if (gNpc) {
      gNpc.farewell = 'leave';
      continue;
    }
    if (state.npcs.some(n => n.id === `bye${id}`)) continue;
    const entryY = ENTRY_ROWS[(id + day) % ENTRY_ROWS.length];
    const npc = createNpc({ id: `bye${id}`, kind: 'student', ref: id, floor: 1, x: 0, y: entryY, facing: 'right' });
    Object.assign(npc, { mode: 'walk', entryY, farewell: 'visit', hold: true });
    setPath(npc, FAREWELL_SPOT);
    state.npcs.push(npc);
  }
  state.farewells = [];
  return evs;
}

// ───────── 每週星星、頭銜 ─────────

export const TITLES = CH.titles;
export const totalStars = state => (state.goalHistory ?? []).reduce((a, h) => a + (h.stars ?? 0), 0);
export function titleIndexFor(stars) {
  let k = 0;
  TITLES.forEach((t, i) => { if (stars >= t.stars) k = i; });
  return k;
}
export const titleOf = state => TITLES[titleIndexFor(totalStars(state))];

const STAR_COMMENTS = {
  0: ['這週……我們下週再努力吧。總部在看，我也在看。', '這週的表現我很難跟上面交代。'],
  1: ['及格邊緣。該做的有做，但細節還要再顧。', '有在動，但家長的電話不要再讓它響那麼久了。'],
  2: ['不錯，目標大致有顧到。再少一點逾時就完美了。', '穩穩的一週，繼續保持。'],
  3: ['漂亮！這週我在總部開會時有提到你。', '三顆星！區域群組裡我直接 tag 你當範例。'],
};

// 週五評價之後：星星（0–3）＝達成的目標數 − 1，「乾淨」的一週（記點少、沒被約談）+1；頭銜有沒有升級
export function rateWeek(state, rec) {
  if (!rec || rec.stars != null) return rec;
  const s = strikeState(state);
  const talks = s.talks.filter(t => t.week === rec.week).length;
  const clean = talks === 0 && s.earned <= modeOf(state).cleanStrikes;
  const before = titleIndexFor(totalStars(state));
  rec.strikes = s.earned;
  rec.talks = talks;
  rec.clean = clean;
  rec.stars = Math.max(0, Math.min(3, rec.count - 1 + (clean ? 1 : 0)));
  const list = STAR_COMMENTS[rec.stars];
  rec.comment = list[(rec.week + (state.seed ?? 0)) % list.length];
  const after = titleIndexFor(totalStars(state));
  rec.title = TITLES[after].name;
  if (after > before) rec.promoted = TITLES[after].name;
  pushInbox(state, {
    from: '區管', title: `第${rec.week}週評價：${'★'.repeat(rec.stars)}${'☆'.repeat(3 - rec.stars)}`,
    text: `${rec.comment}${rec.promoted ? `\n恭喜升任「${rec.promoted}」！` : ''}`,
  });
  return rec;
}

// ───────── 結局的統計 ─────────

const DEF_TITLES = new Map([...EVENTS, ...TASKS].map(d => [d.id, d.title]));
export function plainTitle(defId) {
  const t = DEF_TITLES.get(defId) ?? defId;
  return t.replace(/\{student\}/g, '學生').replace(/\{teacher\}/g, '某').replace(/\{other\}/g, '同學').replace(/\{\w+\}/g, '');
}

export function gameStats(state) {
  const count = {};
  for (const t of [...(state.tally?.timeouts ?? []), ...(state.tally?.fails ?? [])]) count[t.defId] = (count[t.defId] ?? 0) + 1;
  const worst = Object.entries(count).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0] ?? null;
  return {
    timeouts: state.tally?.timeouts?.length ?? 0,
    fails: state.tally?.fails?.length ?? 0,
    withdrawals: (state.withdrawLog ?? []).length,
    enrollments: state.enrolledTotal ?? 0,
    stars: (state.goalHistory ?? []).map(h => h.stars ?? 0),
    talks: strikeState(state).talks.length,
    strikes: strikeState(state).total,
    mostFailed: worst ? { defId: worst[0], title: plainTitle(worst[0]), count: worst[1] } : null,
  };
}

