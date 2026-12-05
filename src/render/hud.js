// 上方資訊列（HTML）＋今日結算／20 天結束的對話框。只有文字改變時才動 DOM。
import { CONFIG } from '../data/config.js';
import { clockInfo, formatTime, isLastDay, weekdayIndexOf } from '../core/clock.js';
import { enrolledCount } from '../core/students.js';
import { stepLocation } from '../core/eventEngine.js';

const SLOTS = CONFIG.time.slots;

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

export function createHud(doc = document) {
  const $ = id => doc.getElementById(id);
  const fields = {
    floor: $('floor-label'), day: $('hud-day'), clock: $('hud-clock'), slot: $('hud-slot'),
    enrolled: $('hud-enrolled'), weekly: $('hud-weekly'), interviews: $('hud-interviews'), offfloor: $('offfloor'),
  };
  const last = {};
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

  return {
    update(state, floor) {
      const i = clockInfo(state.clock);
      set('floor', `${floor}F`);
      set('day', `第${i.day}天（第${i.week}週・星期${i.weekday}）`);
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
      // 另一層樓的事件（§10）
      let other = 0;
      for (const inst of state.events.active) {
        if (inst.ephemeral) continue;
        const f = stepLocation(state, inst).floor;
        if (f && f !== floor) other += 1;
      }
      const off = other ? (floor === 1 ? `⬆ 2F 有事件 (${other})` : `⬇ 1F 有事件 (${other})`) : '';
      set('offfloor', off);
      if (last.offShown !== !!other) {
        last.offShown = !!other;
        fields.offfloor.hidden = !other;
      }
    },

    showSummary(state) {
      const i = clockInfo(state.clock);
      const st = state.today.stats;
      summaryTitle.textContent = `今日結算・第${i.day}天（星期${i.weekday}）`;
      summaryBody.replaceChildren();
      const kpis = el('div', 'kpis');
      for (const [label, value] of [['今日到課', `${st.attended} 堂`], ['本週回數', `${state.week.sessionsAttended}`],
        ['在籍', `${enrolledCount(state)} 人`], ['本週面談', `${state.week.interviewsDone} 次`],
        ['今日事件', `${state.events.history.filter(h => h.day === i.day && h.kind === 'event').length} 件`],
        ['新入會', `${(st.enrolled ?? []).length} 人`]]) {
        const k = el('div', 'kpi');
        k.append(el('span', 'kpi-label', label), el('strong', null, value));
        kpis.append(k);
      }
      summaryBody.append(kpis);

      summaryBody.append(el('h3', null, '滿意度變化'));
      if (!st.changes.length) {
        summaryBody.append(el('p', 'muted', '今天沒有學生上課。'));
      } else {
        const ul = el('ul', 'changes');
        for (const c of st.changes) {
          const li = el('li');
          const sign = c.delta > 0 ? '+' : '';
          li.append(el('span', 'who', c.name), el('span', 'val', `${c.before}% → ${c.after}%`),
            el('span', c.delta >= 0 ? 'delta up' : 'delta down', `${sign}${c.delta}%`));
          ul.append(li);
        }
        summaryBody.append(ul);
      }

      summaryBody.append(el('h3', null, '休會'));
      summaryBody.append(el('p', st.withdrawals.length ? 'bad' : 'muted',
        st.withdrawals.length ? st.withdrawals.map(w => w.name).join('、') : '沒有學生休會。'));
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
      if (state.inspection) {
        summaryBody.append(el('p', 'warn', `第${state.inspection.day}天 ${formatTime(state.inspection.minute)} 教育局訪查！`));
      }
      if (st.meetings.length) {
        summaryBody.append(el('h3', null, '需要聯絡家長面談'));
        summaryBody.append(el('p', 'warn', st.meetings.map(m => m.name).join('、')));
      }
      const tomorrow = isLastDay(state.clock)
        ? '這是最後一天。'
        : `明天：第${i.day + 1}天（星期${CONFIG.time.weekdays[weekdayIndexOf(i.day + 1)]}）`;
      summaryBody.append(el('p', 'next', tomorrow));
      summary.hidden = false;
      $('summary-next').focus({ preventScroll: true });
    },

    hideSummary() {
      summary.hidden = true;
      $('summary-next').blur();
    },

    // 20 天結束（正式結局在之後的階段）
    showFinal(state) {
      const list = state.students.filter(s => s.status === 'enrolled');
      const avg = list.length ? Math.round(list.reduce((a, s) => a + s.satisfaction, 0) / list.length) : 0;
      finalBody.replaceChildren(
        el('p', null, `在籍 ${list.length} 人・平均滿意度 ${avg}%`),
        el('p', 'muted', '結局與評分會在之後的版本加入。'),
      );
      final.hidden = false;
    },
  };
}
