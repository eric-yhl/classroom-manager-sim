// 上方資訊列（HTML）、右上的本週目標＋訊息匣、今日結算、結局畫面。只有文字改變時才動 DOM。
import { CONFIG } from '../data/config.js';
import { MANAGERS } from '../data/characters.js';
import { ENDINGS, GAME_OVER_ENDINGS, GRADE_COLORS } from '../data/endings.js';
import { clockInfo, formatTime, isLastDay, weekdayIndexOf } from '../core/clock.js';
import { enrolledCount } from '../core/students.js';
import { stepLocation, titleOf, isClosedDay } from '../core/eventEngine.js';
import {
  goalProgress, isTrashDay, trashRecord, avgSatisfaction, GAME_OVER_TEXT, DIFFICULTY_LABELS, TOTAL_WEEKS,
} from '../core/goals.js';
import { drawEndingScene } from './scenes.js';
import { missionStatus, nextMissionDay } from '../core/missions.js';
import { managerTomorrow, managerPresent } from '../core/managerVisit.js';
import { deadlineLabel } from '../core/missions.js';
import { nextDayWord } from '../core/clock.js';
import { modeOf, modeLabel, strikeState, titleIndexFor, totalStars, competitorActive, gameStats, TITLES } from '../core/challenge.js';
import { BADGES } from '../data/achievements.js';
import { badgesOfDay } from '../core/achievements.js';
import { badgeIcon, starIcon, titleIcon } from './icons.js';
import { storyHighlights } from '../core/story.js';

// 結局的「經理評語」列（分數由 computeScore 的 commentScore 決定：只有查完店離開才算）
export function commentRowText(state) {
  const mg = state.manager;
  if (!mg) return '';
  if (mg.status === 'left') return mg.commentText ?? '';
  if (mg.status === 'visiting') return '經理正在店裡，看到你的補習班撐不下去……評語來不及寫。';
  if (mg.status === 'cancelled') return '颱風順延，經理這次沒來。';
  return '經理還沒來查店。';
}

const MISSION_MAX = CONFIG.score.missionsMax;
const STATUS_MARK = { done: '✓', failed: '✗', active: '…', cancelled: '–' };

// 加分任務紀錄（訊息匣上方、結局）
function missionHistoryList(state) {
  const ul = el('ul', 'mission-hist');
  for (const h of [...(state.missions?.history ?? [])].reverse()) {
    const li = el('li', `mh-${h.status}`);
    const pts = h.status === 'done' ? (h.awarded < h.points ? `+${h.awarded}（上限）` : `+${h.points}`) : `+${h.points}`;
    li.append(el('span', 'mh-mark', STATUS_MARK[h.status] ?? '·'), el('span', 'mh-day', `第${h.day}天`),
      el('span', 'mh-title', h.title), el('span', 'mh-pts', h.status === 'failed' ? (h.note ?? '') : h.status === 'cancelled' ? '取消' : pts));
    if (h.status === 'cancelled') li.title = `${h.note ?? ''}，任務取消（不算失敗）`;
    ul.append(li);
  }
  return ul;
}

const SLOTS = CONFIG.time.slots;
const G = CONFIG.goals;

// Phase G：休會的原因（結算、提示）
export const WITHDRAW_REASONS = {
  low: '滿意度太低', churn: '家長決定不續報', competitor: '被對面的補習班挖走', transfer: '轉去別家', sibling: '跟著兄弟姊妹一起走',
};

// 結局畫面「這局遇到的事」（core/story.js）：每一局都不一樣，可以跟旁邊的人比
const STORY_MARKS = { good: ['👍', '順利'], meh: ['😓', '差強人意'], bad: ['💥', '出包'], note: ['📌', ''] };
function storySection(state) {
  const box = el('section', 'story');
  box.append(el('h3', null, '這局遇到的事'));
  const list = storyHighlights(state);
  if (!list.length) {
    box.append(el('p', 'muted', '這一局風平浪靜，什麼大事都沒發生。'));
    return box;
  }
  const ul = el('ul', 'story-list');
  for (const h of list) {
    const li = el('li', `story-${h.mark}`);
    const [icon, label] = STORY_MARKS[h.mark] ?? STORY_MARKS.note;
    const mark = el('span', 'story-mark', icon);
    if (label) mark.title = label;
    mark.setAttribute('aria-label', label || '大事');
    li.append(mark, el('span', 'story-day', h.day > 0 ? `第${h.day}天` : ''), el('span', 'story-text', h.text));
    ul.append(li);
  }
  box.append(ul, el('p', 'story-hint', '每一局遇到的事都不一樣，「分享成績」問問朋友遇到什麼。'));
  return box;
}

// 成就的格子。unlocked：{ [id]: { date, mode } }；fresh：這一局剛拿到的（加框）；only：只列這些
export function badgeGrid(unlocked, { fresh = [], only = null, scale = 2 } = {}) {
  const ul = el('ul', 'badge-grid');
  for (const b of BADGES) {
    if (only && !only.includes(b.id)) continue;
    const got = unlocked?.[b.id];
    const li = el('li', `badge${got ? ' got' : ' locked'}${fresh.includes(b.id) ? ' fresh' : ''}`);
    li.append(badgeIcon(b, { locked: !got, scale }));
    const t = el('div', 'badge-text');
    t.append(el('strong', null, b.name), el('span', null, b.desc));
    if (got && (got.mode === 'hard' || got.date)) t.append(el('small', null, `${got.mode === 'hard' ? '困難模式' : '普通模式'}${got.date ? `・${got.date}` : ''}`));
    li.append(t);
    ul.append(li);
  }
  return ul;
}

const starsText = n => { const k = Math.max(0, Math.min(3, n | 0)); return '★'.repeat(k) + '☆'.repeat(3 - k); };

// 週評價的星星（結算畫面、結局）
function starRow(n, scale = 3) {
  const row = el('span', 'star-row');
  row.setAttribute('aria-label', `${n} 顆星`);
  for (let i = 0; i < 3; i++) {
    const s = starIcon(i < n, scale);
    s.style.animationDelay = `${0.15 + i * 0.22}s`;
    row.append(s);
  }
  return row;
}

function slotText(minute) {
  const s = SLOTS.find(x => minute >= x.start && minute < x.end);
  if (s) return { text: `第${s.id}堂 ${formatTime(s.start)}–${formatTime(s.end)}`, live: true };
  if (minute < SLOTS[0].start) return { text: `準備中・${formatTime(SLOTS[0].start)} 上課`, live: false };
  const next = SLOTS.find(x => minute < x.start);
  if (next) return { text: `下課・${formatTime(next.start)} 第${next.id}堂`, live: false };
  return { text: '今天的課結束了', live: false };
}

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}

const signed = n => (n > 0 ? `+${n}` : `${n}`);
export function goalValueText(p) {
  if (p.signed) return `${signed(p.value)}／${signed(p.target)}`;
  return p.closed ? `${p.value}／${p.target}（停課 −${p.closed}）` : `${p.value}／${p.target}`;
}

// 今天倒垃圾的狀況（目標欄的小字、結算）
function trashNote(state) {
  const day = state.clock.day;
  if (!isTrashDay(day)) return null;
  const rec = trashRecord(state, day);
  if (!rec) return `今天 ${formatTime(G.trashMinute)}`;
  if (rec.status === 'pending') return '進行中！';
  return null;
}

export function trashResultText(rec) {
  if (!rec) return null;
  if (rec.status === 'done') return `準時完成（${formatTime(rec.minute)} 拿到門口）`;
  if (rec.status === 'auto') return "停課日，自動算完成";
  if (rec.status === 'failed') return `沒趕上垃圾車：在座的學生 ${G.trashFailPenalty}%，這次不算`;
  return null;
}

export function createHud(doc = document) {
  const $ = id => doc.getElementById(id);
  const fields = {
    floor: $('floor-label'), day: $('hud-day'), clock: $('hud-clock'), slot: $('hud-slot'),
    enrolled: $('hud-enrolled'), weekly: $('hud-weekly'), interviews: $('hud-interviews'), offfloor: $('offfloor'),
    title: $('hud-title'),
  };
  let last = {};
  let touch = false; // 觸控模式：上方列的字短一點、「按 E」改成「點這裡」
  const set = (k, v) => {
    if (last[k] === v) return;
    last[k] = v;
    fields[k].textContent = v;
  };
  const summary = $('summary');
  const summaryBody = $('summary-body');
  const summaryTitle = $('summary-title');
  const final = $('final');
  const finalBody = $('final-body');
  const finalTitle = $('final-title');
  const goalsTitle = doc.querySelector('.goals-title');
  const goalsList = doc.querySelector('.goals-list');
  const inboxBtn = $('inbox-btn');
  const inboxCount = doc.querySelector('.inbox-count');
  const inboxEl = $('inbox');
  const inboxList = doc.querySelector('.inbox-list');

  function updateGoals(state) {
    const prog = goalProgress(state);
    const note = trashNote(state);
    const g = state.week.goals;
    const diff = g && g.difficulty !== 'normal' ? `（${DIFFICULTY_LABELS[g.difficulty]}）` : '';
    const title = `第${state.week.number}週目標${diff}`;
    const missions = missionStatus(state);
    const present = managerPresent(state);
    const mood = present ? state.manager.mood : null;
    const msig = missions.map(m => `${m.id}${m.progress}${m.deadline}`).join(',');
    const strikes = strikeState(state);
    const talkAt = modeOf(state).talkAt;
    const comp = competitorActive(state);
    const sig = `${title}|${prog.map(p => `${p.id}${p.value}${p.target}`).join(',')}|${note}|${msig}|${state.bonus.missions}|${present}${mood}|${strikes.points}${strikes.talkPending}|${comp}`;
    if (last.goals !== sig) {
      last.goals = sig;
      goalsTitle.textContent = title;
      const rows = prog.map(p => {
        const li = el('li', p.met ? 'met' : null);
        li.append(el('span', 'g-label', p.label));
        if (p.id === 'trash' && note) li.append(el('span', 'g-note', note));
        li.append(el('span', 'g-val', goalValueText(p)));
        return li;
      });
      // Phase G：區管記點（記滿 talkAt 點 → 約談）
      const sk = el('li', `strikes${strikes.points ? ' has' : ''}${strikes.points >= talkAt - 1 ? ' danger' : ''}`);
      sk.title = `家長告到區管那裡的事（客訴沒處理好、讓家長等不到人）會記點；一週記滿 ${talkAt} 點要被約談（扣總分）。每週一歸零。`;
      const dots = el('span', 's-dots');
      for (let i = 0; i < talkAt; i++) dots.append(el('span', i < strikes.points ? 'dot on' : 'dot', i < strikes.points ? '●' : '○'));
      sk.append(el('span', 's-label', '區管記點'), dots, el('span', 's-chip', `記點 ${strikes.points}/${talkAt}`));
      if (strikes.talkPending) sk.append(el('span', 's-note', '約談待辦'));
      rows.push(sk);
      if (comp) {
        const li = el('li', 'competitor');
        li.append(el('span', 'm-head', `⚠ 對面補習班開幕中（到第${state.competitor.until}天）`), el('span', 'm-sub', '滿意度 70% 以下的學生可能被挖走'));
        rows.push(li);
      }
      // 加分任務（§9.1）：目前的任務、進度、期限；沒有任務時顯示累計
      for (const m of missions) {
        const li = el('li', `mission${m.id === 'M11' ? ' m11' : ''}`);
        li.title = `加分任務：${m.title}（+${m.points}）`;
        const head = el('span', 'm-head');
        head.append(el('span', 'm-star', '★'), el('span', 'm-title', m.title), el('span', 'm-short', m.short), el('span', 'm-pts', `+${m.points}`));
        const sub = el('span', 'm-sub');
        if (m.progress) sub.append(el('span', 'm-prog', m.progress));
        sub.append(el('span', 'm-dl', m.deadline));
        li.append(head, sub);
        rows.push(li);
      }
      if (present) {
        const li = el('li', 'manager');
        li.append(el('span', 'm-head', '經理巡店中（到 21:00）'), el('span', 'm-sub', `經理心情 ${signed(mood)}`));
        rows.push(li);
      }
      if (!missions.some(m => m.id !== 'M11')) {
        const next = nextMissionDay(state.clock.day);
        const li = el('li', 'mission idle');
        li.append(el('span', 'm-head', `★ 加分 +${state.bonus.missions}／${MISSION_MAX}`),
          el('span', 'm-sub', next ? `下一個任務：第${next}天` : '沒有新任務了'));
        rows.push(li);
      }
      goalsList.replaceChildren(...rows);
    }
    const unread = Math.max(0, (state.inbox?.length ?? 0) - (state.inboxRead ?? 0));
    if (last.unread !== unread) {
      last.unread = unread;
      inboxCount.textContent = unread ? String(unread) : '';
      inboxBtn.classList.toggle('unread', unread > 0);
    }
  }

  return {
    // 新遊戲／讀檔：清掉快取的文字
    reset() { last = {}; },
    get touch() { return touch; },
    set touch(v) { touch = !!v; },

    update(state, floor) {
      const i = clockInfo(state.clock);
      set('floor', `${floor}F`);
      set('day', touch ? `第${i.day}天・週${i.weekday}` : `第${i.day}天（第${i.week}週・星期${i.weekday}）`);
      set('clock', formatTime(state.clock.minute));
      const s = slotText(state.clock.minute);
      set('slot', s.text);
      if (last.live !== s.live) {
        last.live = s.live;
        fields.slot.classList.toggle('live', s.live);
      }
      set('enrolled', `在籍 ${enrolledCount(state)} 人`);
      set('weekly', `本週回數 ${state.week.sessionsAttended}`);
      set('interviews', `面談 ${state.week.interviewsDone}`);
      // Phase G：頭銜（每週星星累積）＋困難模式的標記
      const stars = totalStars(state);
      const ti = titleIndexFor(stars);
      const tsig = `${ti}|${stars}|${state.mode}`;
      if (last.title !== tsig) {
        const promoted = last.title != null && Number(last.title.split('|')[0]) < ti;
        last.title = tsig;
        const next = TITLES[ti + 1];
        fields.title.replaceChildren(titleIcon(ti, 1), el('span', 't-name', TITLES[ti].name), el('span', 't-stars', `★${stars}`));
        if (state.mode === 'hard') fields.title.append(el('span', 't-mode', modeLabel('hard')));
        fields.title.title = next ? `頭銜：${TITLES[ti].name}（累積 ${stars} 顆星；${next.stars} 顆升「${next.name}」）` : `頭銜：${TITLES[ti].name}（最高）`;
        if (promoted) {
          fields.title.classList.remove('promo');
          void fields.title.offsetWidth; // 重新播放動畫
          fields.title.classList.add('promo');
        }
      }
      // 另一層樓的事件（§10）
      // 全館事件（A5 區管巡店）：地圖上沒有地點，在這裡顯示「！」，走到哪裡按互動鍵都可以處理
      let other = 0;
      let global = null;
      for (const inst of state.events.active) {
        if (inst.ephemeral || inst.kind === 'mission') continue;
        const loc = stepLocation(state, inst);
        if (loc.kind === 'global') global ??= inst;
        else if (loc.floor && loc.floor !== floor) other += 1;
      }
      const parts = [];
      if (global) parts.push(`！全館：${titleOf(state, global)}（${touch ? '點這裡' : '按 E'}）`);
      if (other) parts.push(floor === 1 ? `⬆ 2F 有事件 (${other})` : `⬇ 1F 有事件 (${other})`);
      const off = parts.join('　');
      set('offfloor', off);
      if (last.offShown !== !!off) {
        last.offShown = !!off;
        fields.offfloor.hidden = !off;
      }
      // 只有全館事件的提示可以點（點了開對話框）；「⬆ 2F 有事件」只是提示，不顯示手指游標
      if (last.offClickable !== !!global) {
        last.offClickable = !!global;
        fields.offfloor.classList.toggle('clickable', !!global);
        fields.offfloor.title = global ? '點這裡處理全館事件' : '';
      }
      updateGoals(state);
    },

    // 訊息匣：打開就算讀過
    get inboxOpen() { return !inboxEl.hidden; },
    toggleInbox(state, open = inboxEl.hidden) {
      inboxEl.hidden = !open;
      if (!open) return;
      state.inboxRead = state.inbox.length;
      const hist = el('li', 'ib-missions');
      hist.append(el('div', 'ib-head', `加分任務紀錄（+${state.bonus.missions}／${MISSION_MAX}）`));
      if (state.missions?.history?.length) hist.append(missionHistoryList(state));
      inboxList.replaceChildren(hist, ...[...state.inbox].reverse().map(m => {
        const li = el('li');
        li.append(el('div', 'ib-head', `第${m.day}天 ${formatTime(m.minute)}・${m.from}：${m.title}`), el('div', null, m.text));
        return li;
      }));
    },

    showSummary(state) {
      const i = clockInfo(state.clock);
      const st = state.today.stats;
      summaryTitle.textContent = `今日結算・第${i.day}天（星期${i.weekday}）${state.today.closed ? '・颱風停課' : ''}`;
      summaryBody.replaceChildren();
      if (state.today.closed) {
        // A7：停課日直接快轉到結算（§7.2）
        const box = el('div', 'closed-day');
        box.append(el('strong', null, '🌀 颱風停課'), el('p', null, '今天全市停班停課，補習班休息一天。沒有學生來上課（不算回數），但這天仍算在 20 天裡。'
          + (isTrashDay(i.day) ? '今天的倒垃圾自動算完成。' : '')));
        // 停課期間照樣有區管的訊息（週目標、加分任務、經理），快轉時沒看到 → 列在這裡
        const msgs = (state.inbox ?? []).filter(m => m.day === i.day);
        if (msgs.length) {
          box.append(el('p', 'muted', '停課期間收到的訊息：'));
          const ul = el('ul', 'closed-msgs');
          for (const m of msgs) ul.append(el('li', null, `${m.from}：${m.title}`));
          box.append(ul);
        }
        summaryBody.append(box);
      }
      const avgNow = avgSatisfaction(state);
      const avgDelta = Math.round((avgNow - (state.today.avgStart ?? avgNow)) * 10) / 10;
      const kpis = el('div', 'kpis');
      for (const [label, value] of [['今日到課', `${st.attended} 堂`], ['本週回數', `${state.week.sessionsAttended}`],
        ['在籍', `${enrolledCount(state)} 人`], ['本週面談', `${state.week.interviewsDone} 次`],
        ['平均滿意度', `${Math.round(avgNow)}%（${avgDelta >= 0 ? '+' : ''}${avgDelta}）`],
        ['入會／休會', `+${(st.enrolled ?? []).length} ／ −${st.withdrawals.length}`]]) {
        const k = el('div', 'kpi');
        k.append(el('span', 'kpi-label', label), el('strong', null, value));
        kpis.append(k);
      }
      summaryBody.append(kpis);
      if (st.drift) summaryBody.append(el('p', 'muted', `日子久了，學生的新鮮感慢慢下降：滿意度 ${CONFIG.students.driftFloor}% 以上的學生 ${signed(st.drift)}%（已算在上面的平均裡）。`));

      // 本週目標（§8）
      const prog = goalProgress(state);
      if (prog.length) {
        summaryBody.append(el('h3', null, `第${state.week.number}週目標`));
        const ul = el('ul', 'goal-rows');
        for (const p of prog) {
          const li = el('li', p.met ? 'met' : null);
          li.append(el('span', 'g-mark', p.met ? '✓' : '・'), el('span', null, p.label), el('span', 'g-val', goalValueText(p)));
          ul.append(li);
        }
        summaryBody.append(ul);
      }
      const trash = trashResultText(trashRecord(state, i.day));
      if (trash) summaryBody.append(el('p', trashRecord(state, i.day).status === 'failed' ? 'bad' : 'muted', `倒垃圾：${trash}`));

      if ((st.enrolled ?? []).length) {
        summaryBody.append(el('h3', null, '新入會'));
        summaryBody.append(el('p', null, st.enrolled.map(e => e.name).join('、')));
      }

      summaryBody.append(el('h3', null, '滿意度變化'));
      if (!st.changes.length) {
        summaryBody.append(el('p', 'muted', '今天沒有學生上課。'));
      } else {
        const ul = el('ul', 'changes');
        for (const c of st.changes) {
          const li = el('li');
          li.append(el('span', 'who', c.name), el('span', 'val', `${c.before}% → ${c.after}%`),
            el('span', c.delta >= 0 ? 'delta up' : 'delta down', `${signed(c.delta)}%`));
          ul.append(li);
        }
        summaryBody.append(ul);
      }

      summaryBody.append(el('h3', null, '休會'));
      summaryBody.append(el('p', st.withdrawals.length ? 'bad' : 'muted',
        st.withdrawals.length ? st.withdrawals.map(w => (w.reason ? `${w.name}（${WITHDRAW_REASONS[w.reason] ?? w.reason}）` : w.name)).join('、') : '沒有學生休會。'));
      if (st.competitorDrift) summaryBody.append(el('p', 'warn', `對面補習班開幕中：學生的新鮮感掉得比較快（再 ${signed(st.competitorDrift)}%），70% 以下的學生可能被挖走。`));
      // 區管記點
      const sks = strikeState(state);
      const talkAt = modeOf(state).talkAt;
      if (sks.talkPending) {
        // 約談前又記滿：還是一場約談，每次記滿都扣分
        const n = Math.max(1, sks.pendingTalks ?? 1);
        const why = n > 1 ? `記滿 ${talkAt} 點 ${n} 次，記點罰分 ${n} 次` : `記滿 ${talkAt} 點`;
        summaryBody.append(el('p', 'bad', `📋 區管約談：${nextDayWord(i.day)} 14:00 到 1F 面談桌（${why}，總分已扣 ${n * modeOf(state).talkPenalty} 分）。`));
      }
      else if (sks.points) summaryBody.append(el('p', 'warn', `📋 本週區管記點 ${sks.points}／${talkAt}。`));
      const todays = state.events.history.filter(h => h.day === i.day && h.text);
      if (todays.length) {
        summaryBody.append(el('h3', null, '今天處理的事'));
        const ul = el('ul', 'eventlist');
        for (const h of todays.slice(0, 8)) {
          const li = el('li', `h-${h.outcome}`);
          li.append(el('span', 'who', h.title), el('span', 'val', h.text));
          ul.append(li);
        }
        summaryBody.append(ul);
      }
      // 加分任務（§9.1）：今天結束的、還在進行的
      const dayStart = (i.day - 1) * 1440;
      const ms = (state.missions?.history ?? []).filter(h => h.status === 'active' || (h.endedAbs != null && h.endedAbs >= dayStart));
      if (ms.length) {
        summaryBody.append(el('h3', null, `加分任務（累計 +${state.bonus.missions}／${MISSION_MAX}）`));
        const ul = el('ul', 'goal-rows');
        for (const h of ms) {
          const li = el('li', h.status === 'done' ? 'met' : null);
          const right = h.status === 'done' ? `+${h.awarded}` : h.status === 'failed' ? `✗ ${h.note ?? ''}` : h.status === 'cancelled' ? `取消（${h.note ?? ''}）` : `進行中（${deadlineLabel(state, h)}）`;
          li.append(el('span', 'g-mark', STATUS_MARK[h.status]), el('span', null, h.title), el('span', 'g-val', right));
          ul.append(li);
        }
        summaryBody.append(ul);
      }
      // 經理查店（§9.2）
      const mg = state.manager;
      if (mg?.status === 'left' && mg.day === i.day) {
        summaryBody.append(el('h3', null, `經理查店：評語 ${signed(mg.comment)}`));
        summaryBody.append(el('p', mg.comment < 0 ? 'bad' : null, mg.commentText));
      }
      if (managerTomorrow(state)) {
        summaryBody.append(el('p', 'warn manager-preview', `${nextDayWord(i.day)}經理要來！（第${mg.day}天 15:00–21:00）事情別放著逾時。`));
      }
      if (state.inspection) {
        summaryBody.append(el('p', 'warn', `第${state.inspection.day}天 ${formatTime(state.inspection.minute)} 教育局訪查！`));
      }
      if (isClosedDay(state, i.day + 1)) {
        summaryBody.append(el('p', 'warn', `🌀 ${nextDayWord(i.day)}（第${i.day + 1}天）颱風停課，補習班休息。`));
      }
      if (st.meetings.length) {
        summaryBody.append(el('h3', null, '需要聯絡家長面談'));
        summaryBody.append(el('p', 'warn', st.meetings.map(m => m.name).join('、')));
      }

      // 週五：本週評價
      const rec = weekdayIndexOf(i.day) === CONFIG.time.daysPerWeek - 1
        ? state.goalHistory.find(h => h.week === state.week.number) : null;
      if (rec) {
        const box = el('div', 'week-eval');
        box.append(el('h3', null, `第${rec.week}週評價`));
        box.append(el('p', 'pts', `達成 ${rec.count}／3 項 → +${rec.points} 分`));
        if (rec.stars != null) {
          const card = el('div', `star-card stars-${rec.stars}`);
          card.append(starRow(rec.stars, 4));
          const why = el('div', 'star-why');
          why.append(el('strong', null, `區管：「${rec.comment ?? ''}」`),
            el('span', null, `目標 ${rec.count}／3${rec.clean ? '・這週很乾淨（記點少、沒被約談）+1 ★' : `・本週記點 ${rec.strikes ?? 0}${rec.talks ? `、記點罰分 ${rec.talks} 次` : ''}（乾淨的一週多 1 顆星）`}`));
          card.append(why);
          box.append(card);
          if (rec.promoted) {
            const promo = el('div', 'promo-banner');
            promo.append(titleIcon(titleIndexFor(totalStars(state)), 3), el('span', null, `升官了！你現在是「${rec.promoted}」`));
            box.append(promo);
          }
        }
        if (rec.gameOver) {
          box.append(el('p', 'bad', `連續 ${rec.streak} 週沒有達標……按繼續後，遊戲會提早結束。`));
        } else if (rec.warning) {
          box.append(el('p', 'bad', '⚠ 這週目標失敗。再一週未達標就會提早結束！'));
        } else if (rec.failed && rec.week === 1) {
          box.append(el('p', 'warn', '第一週先熟悉環境，不算進連續失敗。下週加油！'));
        } else if (rec.failed) {
          box.append(el('p', 'warn', '這週目標失敗了。'));
        }
        summaryBody.append(box);
      }
      // Phase G：今天解鎖的成就（22:00 才解鎖的，結算開著時沒有提示，在這裡看得到）
      const newBadges = badgesOfDay(state, i.day);
      if (newBadges.length) {
        const box = el('div', 'new-badges');
        box.append(el('h3', null, `🏅 新成就（${newBadges.length}）`));
        const unlocked = Object.fromEntries(newBadges.map(id => [id, { date: '', mode: state.mode }]));
        box.append(badgeGrid(unlocked, { only: newBadges, fresh: newBadges }));
        summaryBody.append(box);
      }

      const tomorrow = isLastDay(state.clock)
        ? '這是最後一天。按繼續看結局。'
        : state.pendingGameOver ? '' : `明天：第${i.day + 1}天（星期${CONFIG.time.weekdays[weekdayIndexOf(i.day + 1)]}）${weekdayIndexOf(i.day + 1) === 0 ? '・新的一週' : ''}`;
      if (tomorrow) summaryBody.append(el('p', 'next', tomorrow));
      summary.hidden = false;
      $('summary-next').focus({ preventScroll: true });
    },

    hideSummary() {
      summary.hidden = true;
      $('summary-next').blur();
    },

    hideFinal() { final.hidden = true; },

    // 結局（§9）：插圖、評等、文字、分數明細；提早結束顯示原因與統計
    showFinal(state) {
      const e = state.ending;
      finalBody.replaceChildren();
      if (!e) { // 不應該發生；保險
        finalBody.append(el('p', null, '遊戲結束。'));
        final.hidden = false;
        return;
      }
      const over = e.kind === 'gameover';
      const end = ENDINGS[e.grade];
      finalTitle.textContent = over ? '提早結束' : `${CONFIG.time.totalDays} 天結束`;
      const art = el('canvas', 'ending-art');
      drawEndingScene(art, e.grade, state.managerId);
      finalBody.append(art);
      if (over) finalBody.append(el('div', 'gameover-badge', `GAME OVER：${GAME_OVER_TEXT[e.reason] ?? ''}`));
      const head = el('div', 'ending-head');
      const badge = el('div', 'grade', e.grade);
      badge.style.background = GRADE_COLORS[e.grade];
      const ht = el('div');
      ht.append(el('div', 'ending-title', end.title),
        el('div', 'ending-sub', `${MANAGERS[state.managerId]?.name ?? ''}・${modeLabel(state.mode)}模式・${TITLES[titleIndexFor(totalStars(state))].name}・第${e.day}天${over ? '・評等固定為 D' : ''}`));
      head.append(badge, ht);
      finalBody.append(head);
      finalBody.append(el('p', 'ending-text', over ? `${GAME_OVER_ENDINGS[e.reason] ?? ''}\n\n${end.text}` : end.text));
      finalBody.append(storySection(state));

      const s = e.score;
      const table = el('table', 'score-table');
      const row = (label, detail, value, cls) => {
        const tr = el('tr', cls);
        tr.append(el('td', null, label), el('td', 'detail', detail), el('td', null, value));
        table.append(tr);
      };
      const weeks = state.goalHistory ?? [];
      row('每週目標', `${weeks.length}／${TOTAL_WEEKS} 週已評價`, `${s.weekly}／40`);
      row('招生', `新入會 ${s.newStudents} 人 × ${CONFIG.score.perEnrol}`, `${s.enrol}／30`);
      row('平均滿意度', `在籍 ${e.enrolled} 人平均 ${s.avg}% × 0.3`, `${s.satisfaction}／30`);
      const mh = state.missions?.history ?? [];
      const doneN = mh.filter(h => h.status === 'done').length;
      row('區管加分任務', `完成 ${doneN}／${mh.length} 項（最多 +${MISSION_MAX}）`, `+${s.missions}`, 'bonus-row');
      row('經理評語', commentRowText(state), signed(s.comment), 'bonus-row');
      const talks = strikeState(state).talks.length;
      row('區管約談', talks ? `記點罰分 ${talks} 次（每次 −${modeOf(state).talkPenalty}，最多扣 ${modeOf(state).talkPenaltyMax}）` : '一次都沒被約談', signed(s.talks ?? 0), 'bonus-row');
      row('總分', '', String(s.total), 'total');
      finalBody.append(el('h3', null, over ? '目前的統計' : '分數明細'), table);
      if (mh.length) finalBody.append(el('h3', null, '加分任務'), missionHistoryList(state));
      if (weeks.length) {
        const w = el('div', 'weeks');
        for (const h of weeks) {
          const span = el('span', null, `第${h.week}週 ${h.count}/3 → +${h.points}`);
          if (h.stars != null) span.append(starRow(h.stars, 1));
          w.append(span);
        }
        finalBody.append(w);
      }
      // Phase G：這一局的紀錄
      const gs = gameStats(state);
      finalBody.append(el('h3', null, '這一局的紀錄'));
      const ul = el('ul', 'final-stats');
      const stat = (label, value, cls) => {
        const li = el('li', cls);
        li.append(el('span', null, label), el('strong', null, value));
        ul.append(li);
      };
      stat('逾時', `${gs.timeouts} 次`);
      stat('休會', `${gs.withdrawals} 人`, gs.withdrawals ? 'bad-stat' : null);
      stat('招生', `${gs.enrollments} 人`);
      stat('面談家長', `${e.interviewsTotal} 次`);
      stat('區管記點／罰分', `${gs.strikes} 點／${gs.talks} 次`);
      stat('每週星星', gs.stars.length ? gs.stars.map(starsText).join('　') : '—');
      stat('最常出包', gs.mostFailed ? `${gs.mostFailed.title}（${gs.mostFailed.count} 次）` : '沒有');
      finalBody.append(ul);
      const got = (state.badges ?? []).map(b => b.id);
      finalBody.append(el('h3', null, `這一局解鎖的成就（${got.length}）`));
      if (got.length) {
        const unlocked = Object.fromEntries(got.map(id => [id, { date: '', mode: state.mode }]));
        finalBody.append(badgeGrid(unlocked, { only: got, fresh: got }));
      } else finalBody.append(el('p', 'muted', '這一局沒有解鎖新的成就。標題畫面可以看全部的成就。'));
      final.hidden = false;
      $('btn-again').focus({ preventScroll: true });
    },
  };
}
