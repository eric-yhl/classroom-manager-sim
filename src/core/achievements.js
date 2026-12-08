// Phase G：成就（徽章）。
// - evaluateBadges(state)：這一局新達成的成就（記在 state.badges，存檔裡也有）。只看狀態，任何時候呼叫都一樣。
// - 跨局保存：localStorage 的另一個鍵（跟存檔分開；storage 由呼叫端傳進來，讀寫失敗不會讓遊戲壞掉）。
import { CONFIG } from '../data/config.js';
import { BADGES } from '../data/achievements.js';
import { EVENTS } from '../data/events.js';
import { titleIndexFor, totalStars, TITLES, strikeState } from './challenge.js';

export const ACH_KEY = 'classroom-manager-sim.achievements';
export const BADGE_IDS = BADGES.map(b => b.id);
const EVENT_IDS = new Set(EVENTS.map(e => e.id));
const CH = CONFIG.challenge;

const graded = state => state.finished && state.ending?.kind === 'graded';

// 每個成就的條件
export const BADGE_CHECKS = {
  // 一整天（至少出現 3 件事件）沒有任何逾時：22:00 結算時看今天
  zeroTimeoutDay(state) {
    if (!state.clock.ended || state.today?.closed) return false;
    const d = state.clock.day;
    const spawned = Object.entries(state.events.dayCounts[d] ?? {}).filter(([id]) => EVENT_IDS.has(id)).reduce((a, [, n]) => a + n, 0);
    const from = (d - 1) * 1440;
    const timeouts = (state.tally?.timeouts ?? []).filter(t => t.abs >= from && t.abs < from + 1440).length;
    return spawned >= 3 && timeouts === 0;
  },
  enrollFive: state => (state.enrolledTotal ?? 0) >= 5,
  rescueLow: state => state.students.some(s => s.status === 'enrolled' && (s.lowest ?? 100) < CH.rescueFrom && s.satisfaction >= CH.rescueTo),
  threeStarWeek: state => (state.goalHistory ?? []).some(h => h.stars === 3),
  typhoonAllCalled: state => !!state.flags?.typhoonAllCalled,
  managerHappy: state => state.manager?.status === 'left' && (state.manager.comment ?? 0) >= 2,
  inspectionPass: state => (state.inspections ?? []).some(i => i.passed && !i.escort),
  survivedCompetitor(state) {
    const c = state.competitor;
    if (!c || c.status !== 'ended') return false;
    return !(state.withdrawLog ?? []).some(w => w.day >= c.day && w.day <= c.until);
  },
  noTalks: state => graded(state) && strikeState(state).talks.length === 0,
  noWithdrawals: state => graded(state) && !(state.withdrawLog ?? []).length,
  goldTitle: state => titleIndexFor(totalStars(state)) >= TITLES.length - 1,
  sRank: state => graded(state) && state.ending.grade === 'S',
  hardClear: state => graded(state) && state.mode === 'hard',
};

// 這一局新達成的成就 id（同時記進 state.badges）
export function evaluateBadges(state) {
  state.badges ??= [];
  const have = new Set(state.badges.map(b => b.id));
  const fresh = [];
  for (const id of BADGE_IDS) {
    if (have.has(id) || !BADGE_CHECKS[id](state)) continue;
    state.badges.push({ id, day: state.clock.day });
    fresh.push(id);
  }
  return fresh;
}

export const badgeById = id => BADGES.find(b => b.id === id) ?? null;

// 這一天解鎖的成就（結算畫面：22:00 才解鎖的，結算開著時沒有提示，列在結算裡）
export const badgesOfDay = (state, day) => (state.badges ?? []).filter(b => b.day === day).map(b => b.id);

// ───────── 跨局保存 ─────────
// { version: 1, unlocked: { [id]: { date, mode } }, mode: 上次選的難度 }

function empty() {
  return { version: 1, unlocked: {}, mode: 'normal' };
}

export function loadAchievements(storage) {
  if (!storage) return empty();
  try {
    const raw = storage.getItem(ACH_KEY);
    if (!raw) return empty();
    const d = JSON.parse(raw);
    if (!d || typeof d !== 'object' || typeof d.unlocked !== 'object' || d.unlocked === null) return empty();
    const unlocked = {};
    for (const [id, v] of Object.entries(d.unlocked)) if (BADGE_IDS.includes(id)) unlocked[id] = { date: String(v?.date ?? ''), mode: v?.mode === 'hard' ? 'hard' : 'normal' };
    return { version: 1, unlocked, mode: CONFIG.modes[d.mode] ? d.mode : 'normal' };
  } catch {
    return empty();
  }
}

function write(storage, data) {
  if (!storage) return { ok: false, error: 'unavailable' };
  try {
    storage.setItem(ACH_KEY, JSON.stringify(data));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'write', message: String(e?.message ?? e) };
  }
}

// 新解鎖的成就存起來（已經有的保留第一次的日期；在困難模式拿到會蓋掉普通的標記）
export function recordBadges(storage, ids, mode, date = new Date().toISOString().slice(0, 10)) {
  const d = loadAchievements(storage);
  let changed = false;
  for (const id of ids) {
    if (!BADGE_IDS.includes(id)) continue;
    const cur = d.unlocked[id];
    if (!cur) d.unlocked[id] = { date, mode: mode === 'hard' ? 'hard' : 'normal' };
    else if (mode === 'hard' && cur.mode !== 'hard') d.unlocked[id] = { ...cur, mode: 'hard' };
    else continue;
    changed = true;
  }
  return changed ? write(storage, d) : { ok: true };
}

export function savePreferredMode(storage, mode) {
  const d = loadAchievements(storage);
  if (!CONFIG.modes[mode] || d.mode === mode) return { ok: true };
  d.mode = mode;
  return write(storage, d);
}
