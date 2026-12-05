// 遊戲時間：天、週、星期、時段。時鐘是純資料 { day, minute, ended }，函式直接修改它。
import { CONFIG } from '../data/config.js';

const T = CONFIG.time;
export const MS_PER_GAME_MINUTE = (T.realSecondsPerDay * 1000) / (T.dayEnd - T.dayStart);

export function createClock() {
  return { day: 1, minute: T.dayStart, ended: false };
}

export function slotAt(minute) {
  return T.slots.find(s => minute >= s.start && minute < s.end) ?? null;
}

// dtMs：現實經過的毫秒（先限制在 maxFrameMs）；speed：除錯用的時間倍率。
// 回傳這段時間內發生的事件：slotStart、slotEnd、dayEnded。
export function advanceClock(clock, dtMs, opts = {}) {
  return advanceMinutes(clock, gameMinutesFor(dtMs, opts));
}

// 現實經過的毫秒 → 遊戲分鐘（先把 dt 限制在 maxFrameMs，再乘上 speed）
export function gameMinutesFor(dtMs, { speed = 1 } = {}) {
  const dt = Math.min(Math.max(0, dtMs || 0), T.maxFrameMs);
  return (dt * speed) / MS_PER_GAME_MINUTE;
}

// 直接推進幾個遊戲分鐘（stepGame 用來切成小步）
export function advanceMinutes(clock, minutes) {
  if (clock.ended) return [];
  const prev = clock.minute;
  const next = Math.min(T.dayEnd, prev + Math.max(0, minutes));
  clock.minute = next;
  const events = [];
  for (const s of T.slots) {
    if (prev < s.start && next >= s.start) events.push({ type: 'slotStart', slot: s.id });
    if (prev < s.end && next >= s.end) events.push({ type: 'slotEnd', slot: s.id });
  }
  if (next >= T.dayEnd) {
    clock.ended = true;
    events.push({ type: 'dayEnded', day: clock.day });
  }
  return events;
}

export function weekOf(day) {
  return Math.ceil(day / T.daysPerWeek);
}

export function weekdayIndexOf(day) {
  return (day - 1) % T.daysPerWeek;
}

export function clockInfo(clock) {
  const minuteOfDay = Math.floor(clock.minute);
  const weekdayIndex = weekdayIndexOf(clock.day);
  return {
    day: clock.day,
    week: weekOf(clock.day),
    weekdayIndex,
    weekday: T.weekdays[weekdayIndex],
    minuteOfDay,
    slot: slotAt(clock.minute),
    ended: clock.ended,
  };
}

// 下一個工作天怎麼稱呼：週五的下一天是下週一
export function nextDayWord(day) {
  return weekdayIndexOf(day) === T.daysPerWeek - 1 ? '下週一' : '明天';
}

export function isLastDay(clock) {
  return clock.day >= T.totalDays;
}

export function nextDay(clock) {
  clock.day += 1;
  clock.minute = T.dayStart;
  clock.ended = false;
  return clock;
}

export function formatTime(minute) {
  const m = Math.floor(minute);
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
}
