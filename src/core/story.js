// 這局遇到的事：結局畫面的回顧、分享文字的「我這局遇到：…」。純邏輯（不碰 DOM），同一個狀態永遠挑出一樣的結果。
// 每一局的學生、老師、事件都不一樣，玩完可以跟旁邊的人比：「你遇到什麼？我老師失戀請假欸」。
// 資料：
// - state.story：eventEngine 每處理完一件事件（和家長又打來客訴、颱風通知家長）記一筆 { day, defId, title, outcome }
//   outcome：'good' | 'rough'（處理完但不太好）| 'fail' | 'timeout'
// - 其他已經記著的：休會（withdrawLog）、區管約談（strikes.talks）、颱風停課（closedDays）、對面補習班（competitor）、
//   經理查店（manager）、教育局訪查（inspections）
import { EVENTS } from '../data/events.js';
import { TASKS } from '../data/tasks.js';
import { plainTitle } from './challenge.js';

const DEFS = new Map([...EVENTS, ...TASKS].map(d => [d.id, d]));

// 特別有戲、特別好聊的事（另外加分；其他的看出現機率：越少見越前面）
const DRAMA = { T1: 4, T4: 2, P5: 2, P7: 2, S6: 2, S10: 2, A4: 1, A5: 2, A6: 2, A9: 2, G4: 2, G8: 1, followUpCall: 2 };
// 這些另外變成「颱風停課」那一行，不單獨列
const FOLDED = new Set(['A7', 'typhoonCalls']);

// 出現機率 → 稀有度（一天期望 0.05 次的停電 5 分；一天 0.6 次的學生哭了 1 分多一點）
// 小數部分：同一級裡也是越少見越前面
function rarity(defId) {
  const p = DEFS.get(defId)?.trigger?.perDay;
  if (p == null) return 2;
  const tier = p <= 0.06 ? 5 : p <= 0.1 ? 4 : p <= 0.15 ? 3 : p <= 0.25 ? 2 : 1;
  return tier + 0.4 * (1 - Math.min(p, 1));
}

const BAD = new Set(['fail', 'timeout']);
const OUTCOME_RANK = { good: 0, rough: 1, timeout: 2, fail: 3 };

// 小事：常見、沒什麼好聊的（不放進分享那一行；沒處理也不特別加分）
const MINOR = new Set(['G1', 'G6', 'S2', 'S4']);
// 好事（幸運事件）：沒接到／沒成功 = 錯過機會，不是闖禍
const isLucky = defId => DEFS.get(defId)?.category === 'lucky';

// 同一種事件合成一行：只有一次 → 原本的標題（有名字）；好幾次而且標題一樣 → 「影印機卡紙 ×2」；
// 名字不一樣 → 不寫名字（「學生突然哭了 ×3」）。有搞砸也有順利的寫「（搞砸 1 次）」。
// text：結局的清單（旁邊有記號）；short：分享那一行（沒有記號，所以結果要寫出來：「（搞砸）」「（沒處理）」「（錯過了）」）。
function eventLines(story) {
  const groups = new Map();
  story.forEach((s, i) => {
    if (!s || FOLDED.has(s.defId)) return;
    let g = groups.get(s.defId);
    if (!g) groups.set(s.defId, g = { defId: s.defId, items: [], first: i, day: s.day });
    g.items.push(s);
  });
  return [...groups.values()].map(g => {
    const n = g.items.length;
    const bad = g.items.filter(s => BAD.has(s.outcome)).length;
    const worst = g.items.reduce((w, s) => ((OUTCOME_RANK[s.outcome] ?? 0) > (OUTCOME_RANK[w] ?? 0) ? s.outcome : w), 'good');
    const same = g.items.every(s => s.title === g.items[0].title);
    const name = n === 1 || same ? g.items[0].title : plainTitle(g.defId);
    const lucky = isLucky(g.defId);
    const minor = MINOR.has(g.defId);
    const base = n > 1 ? `${name} ×${n}` : name;
    let text = base;
    let short = base;
    if (bad && lucky) { // 好事錯過了：沒接到電話、試聽沒成…
      const allTimeout = g.items.every(s => s.outcome !== 'fail');
      text = short = bad < n ? `${base}（錯過 ${bad} 次）` : `${base}（${allTimeout ? '錯過了' : '沒成功'}）`;
    } else if (bad && bad < n) {
      text = short = `${base}（搞砸 ${bad} 次）`;
    } else if (bad) {
      short = `${base}（${g.items.every(s => s.outcome === 'timeout') ? '沒處理' : '搞砸'}）`;
    }
    const mark = bad ? (lucky ? 'meh' : 'bad') : worst === 'rough' ? 'meh' : 'good';
    // 出包加 3 分（比較好聊）；好事錯過、小事沒處理只加一點點
    const badBonus = bad ? (lucky || minor ? 0.5 : 3) : mark === 'meh' ? 1 : 0;
    const score = rarity(g.defId) + (DRAMA[g.defId] ?? 0) + badBonus + 0.5 * (Math.min(n, 4) - 1);
    return { kind: 'event', defId: g.defId, text, short, mark, count: n, day: g.day, order: g.first, score, minor };
  });
}

// 不是事件、但很好聊的大事
function momentLines(state) {
  const out = [];
  // short：分享那一行用的短說法（那一行用「、」分隔，裡面不能再有「、」）
  const add = (key, day, text, mark, score, short = text) => out.push({ kind: 'moment', defId: key, text, short, mark, count: 1, day, order: -1, score });
  const lastDay = state.ending?.day ?? state.clock?.day ?? 0;
  const story = state.story ?? [];

  const wd = state.withdrawLog ?? [];
  if (wd.length) {
    const names = wd.map(w => w.name).filter(Boolean);
    const text = wd.length <= 2 && names.length === wd.length
      ? `${names.join('、')}休會了`
      : `${names.slice(0, 2).join('、')}等 ${wd.length} 位學生休會`;
    add('withdraw', wd[0].day ?? 0, text, 'bad', 6 + Math.min(wd.length, 4), wd.length === 1 ? text : `${wd.length} 位學生休會`);
  }

  const talks = state.strikes?.talks ?? [];
  if (talks.length) add('talk', talks[0].day ?? 0, talks.length > 1 ? `被區管約談 ×${talks.length}` : '被區管約談', 'bad', 8);

  const closed = (state.closedDays ?? []).filter(d => d <= lastDay);
  if (closed.length) {
    const calls = story.filter(s => s.defId === 'typhoonCalls');
    const missed = calls.some(s => BAD.has(s.outcome));
    const text = missed ? '颱風停課，有家長沒通知到' : calls.length ? '颱風停課，家長全部通知到' : '颱風停課';
    add('typhoon', closed[0], text, missed ? 'bad' : calls.length ? 'good' : 'note', 7);
  }

  const c = state.competitor;
  if (c && (c.status === 'active' || c.status === 'ended')) {
    const lost = wd.filter(w => w.day >= c.day && w.day <= (c.until ?? c.day)).length;
    add('competitor', c.day, lost ? `對面新開補習班，被挖走 ${lost} 人` : '對面新開補習班，一個都沒被挖走', lost ? 'bad' : 'good', 6);
  }

  const m = state.manager;
  if (m?.status === 'left' && Number.isFinite(m.comment)) {
    const sign = m.comment > 0 ? `+${m.comment}` : String(m.comment);
    add('manager', m.day, `經理來查店（評語 ${sign}）`, m.comment > 0 ? 'good' : m.comment < 0 ? 'bad' : 'note', 5 + Math.abs(m.comment) * 0.5);
  }

  for (const ins of state.inspections ?? []) {
    add('inspection', ins.day, ins.passed ? '教育局訪查過關' : '教育局訪查沒過', ins.passed ? 'good' : 'bad', 5);
  }
  return out;
}

// 全部的事，最有戲的在前面（同分：先發生的在前面）
function ranked(state) {
  return [...momentLines(state), ...eventLines(state.story ?? [])]
    .sort((a, b) => b.score - a.score || a.day - b.day || a.order - b.order || a.text.localeCompare(b.text));
}

// 挑出最有戲的幾件（預設最多 8 件），照發生的順序排。
// 回傳 [{ kind: 'event'|'moment', defId, text, short?, mark: 'good'|'meh'|'bad'|'note', count, day, score }]
export function storyHighlights(state, { limit = 8 } = {}) {
  const picked = ranked(state).slice(0, Math.max(0, limit));
  return picked.sort((a, b) => a.day - b.day || a.order - b.order || a.text.localeCompare(b.text));
}

// 分享用的一行：「我這局遇到：林老師分手請假、影印機卡紙 ×2、被區管約談…你呢？」
// 挑分數最高的幾件（最多 max 件、整行不超過 maxLen 個字；小事不放）；壞結果寫出來（「（搞砸）」「（錯過了）」），
// 不會把錯過的好事講得像在炫耀。什麼都沒遇到回傳 ''。
export function storyShareLine(state, { max = 4, maxLen = 64 } = {}) {
  const top = ranked(state).filter(h => !h.minor);
  const head = '我這局遇到：';
  const tail = '…你呢？';
  const room = maxLen - [...head].length - [...tail].length; // 項目（含「、」）可以用的字數
  const items = [];
  for (const h of top) {
    if (items.length >= max) break;
    let t = h.short ?? h.text;
    if (!items.length && [...t].length > room) t = `${[...t].slice(0, room - 1).join('')}…`; // 第一件就太長：截斷
    if (items.length && [...items.join('、'), '、', ...t].length > room) continue; // 太長：試試下一件
    items.push(t);
  }
  return items.length ? `${head}${items.join('、')}${tail}` : '';
}
