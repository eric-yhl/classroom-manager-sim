// 每日挑戰：用「今天的日期」（玩家的本地時間）決定種子，大家拿到一樣的學生、班表和事件。
// 難度固定普通。每一天的最佳分數記在 localStorage 的另一個鍵（跟存檔、成就分開）。
// 純邏輯：storage 由呼叫端傳進來（瀏覽器：localStorage；測試：假的物件），讀寫失敗不會讓遊戲壞掉。
import { deriveSeed } from './rng.js';

export const DAILY_KEY = 'classroom-manager-sim.daily';
export const DAILY_MODE = 'normal';
const KEEP_DAYS = 30; // 最多記幾天的最佳分數
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = n => String(n).padStart(2, '0');

// 本地日期 → 'YYYY-MM-DD'（用本地時間：台灣的 12/10 凌晨就是 12/10，不是 UTC 的 12/9）
export function localDateKey(date = new Date()) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export const isDateKey = key => typeof key === 'string' && DATE_RE.test(key);

// 日期 → 種子（固定的雜湊；同一天一定一樣，不同天幾乎一定不同；不會是 0）
export function dailySeed(key) {
  if (!isDateKey(key)) throw new Error(`bad date key ${key}`);
  return deriveSeed(0x0c1a55, 'daily', key) || 1;
}

// 畫面上的短日期：'2026-12-10' → '12/10'
export function dailyLabel(key) {
  const m = DATE_RE.exec(key ?? '');
  return m ? `${Number(m[2])}/${Number(m[3])}` : '';
}

// ───────── 每天的最佳分數 ─────────
// { version: 1, best: { 'YYYY-MM-DD': { score, grade, managerId, kind } } }

export function loadDailyBests(storage) {
  if (!storage) return {};
  try {
    const d = JSON.parse(storage.getItem(DAILY_KEY) ?? 'null');
    if (!d || typeof d.best !== 'object' || d.best === null) return {};
    const out = {};
    for (const [k, v] of Object.entries(d.best)) {
      if (isDateKey(k) && Number.isFinite(v?.score)) out[k] = { score: v.score, grade: String(v.grade ?? ''), managerId: String(v.managerId ?? ''), kind: v.kind === 'gameover' ? 'gameover' : 'graded' };
    }
    return out;
  } catch {
    return {};
  }
}

export const dailyBest = (storage, key) => loadDailyBests(storage)[key] ?? null;

// 這一局的結果（state.ending）比今天記的好就記下來。回傳 { best, improved, ok }
export function recordDailyBest(storage, key, { score, grade, managerId = '', kind = 'graded' }) {
  const all = loadDailyBests(storage);
  const cur = all[key] ?? null;
  if (!isDateKey(key) || !Number.isFinite(score)) return { ok: false, best: cur, improved: false };
  if (cur && cur.score >= score) return { ok: true, best: cur, improved: false };
  all[key] = { score, grade, managerId, kind };
  // 只留最近的 KEEP_DAYS 天
  const keys = Object.keys(all).sort().slice(-KEEP_DAYS);
  const best = Object.fromEntries(keys.map(k => [k, all[k]]));
  if (!storage) return { ok: false, best: all[key], improved: true };
  try {
    storage.setItem(DAILY_KEY, JSON.stringify({ version: 1, best }));
    return { ok: true, best: all[key], improved: true };
  } catch {
    return { ok: false, best: all[key], improved: true };
  }
}
