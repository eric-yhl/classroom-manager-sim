// 事件紀錄面板（可收合，J 鍵）：進行中的事件（地點、剩餘時間）與最近的結果。只有內容改變時才動 DOM。
import { titleOf, locationLabel, remainingMinutes } from '../core/eventEngine.js';
import { formatTime } from '../core/clock.js';

// 剩餘時間：短的顯示「N 分」，很長的（跨天的準備任務）顯示期限「明天 15:00 前」
export function deadlineText(state, inst, prefix = '') {
  const left = Math.ceil(remainingMinutes(state, inst));
  if (left <= 180) return `${prefix}${left} 分`;
  const dayIdx = Math.floor(inst.deadlineAbs / 1440) + 1;
  const when = dayIdx === state.clock.day ? '今天' : dayIdx === state.clock.day + 1 ? '明天' : `第${dayIdx}天`;
  return `${when} ${formatTime(inst.deadlineAbs % 1440)} 前`;
}

const OUTCOME = { done: '✓', fail: '✗', timeout: '⌛', gone: '…' };

export function createEventLog(root, { onToggle } = {}) {
  const head = root.querySelector('.log-head');
  const count = root.querySelector('.log-count');
  const activeList = root.querySelector('.log-active');
  const histList = root.querySelector('.log-hist');
  let sig = '';
  let collapsed = false;
  head.addEventListener('mousedown', e => e.preventDefault());
  head.addEventListener('click', () => toggle());

  function setCollapsed(v) {
    collapsed = v;
    root.classList.toggle('collapsed', collapsed);
    onToggle?.(collapsed);
  }
  const toggle = () => setCollapsed(!collapsed);
  let lastAt = -Infinity;

  function li(cls, parts) {
    const n = document.createElement('li');
    if (cls) n.className = cls;
    for (const [c, t] of parts) {
      const s = document.createElement('span');
      s.className = c;
      s.textContent = t;
      n.append(s);
    }
    return n;
  }

  return {
    toggle,
    setCollapsed,
    // 每 250 ms（現實時間）最多檢查一次；內容沒變就不動 DOM
    update(state, now = 0) {
      if (now - lastAt < 250) return;
      lastAt = now;
      const active = state.events.active.filter(i => !i.ephemeral)
        .sort((a, b) => a.deadlineAbs - b.deadlineAbs)
        .map(i => {
          const left = Math.ceil(remainingMinutes(state, i));
          return { k: i.kind, t: titleOf(state, i), loc: locationLabel(state, i), left: deadlineText(state, i), urgent: left <= 5 };
        });
      const hist = state.events.history.slice(0, 5);
      const next = `${active.map(a => `${a.t}|${a.loc}|${a.left}|${a.urgent}`).join('/')}#${hist.map(h => `${h.minute}${h.title}${h.outcome}`).join('/')}`;
      if (next === sig) return;
      sig = next;
      count.textContent = String(active.length);
      root.classList.toggle('has-events', active.length > 0);
      activeList.replaceChildren(...(active.length
        ? active.map(a => li(`${a.k}${a.urgent ? ' urgent' : ''}`, [['log-title', a.t], ['log-loc', a.loc], ['log-left', a.left]]))
        : [li('empty', [['log-title', '目前沒有事件']])]));
      histList.replaceChildren(...hist.map(h => li(`h-${h.outcome}`, [
        ['log-out', OUTCOME[h.outcome] ?? '·'], ['log-title', h.title], ['log-loc', formatTime(h.minute)],
      ])));
    },
  };
}
