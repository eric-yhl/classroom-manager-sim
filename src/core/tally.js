// 計數器（加分任務、經理查店用）：每筆記下發生的絕對分鐘（(天 − 1) × 1440 + 分鐘）。
// 沒有 import，任何 core 模組都可以呼叫，不會造成循環。
// - timeouts：事件與系統任務逾時（玩家自己開的預約、加分任務本身不算）
// - soothes：成功安撫學生 { studentId }
// - interviews：完成一次面談
// - enrolls：新生入會
// - trash：親自把垃圾拿到門口 { day, minute }（颱風停課自動完成不算）
export const tallyAbs = (day, minute) => (day - 1) * 1440 + minute;

// at：發生的絕對分鐘（預設現在；花時間的動作傳「做完的時間」）
export function tally(state, key, extra = {}, at = null) {
  const t = (state.tally ??= {});
  (t[key] ??= []).push({ abs: at ?? tallyAbs(state.clock.day, state.clock.minute), ...extra });
}

// [from, to] 之間（含兩端）的紀錄
export function tallyIn(state, key, from, to) {
  return (state.tally?.[key] ?? []).filter(e => e.abs >= from - 1e-9 && e.abs <= to + 1e-9);
}
