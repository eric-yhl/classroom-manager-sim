// 測試用：把遊戲推進到某個時間（每步 250 ms × speed）
import { stepGame } from '../src/core/state.js';
import { CONFIG } from '../src/data/config.js';

// 事件讓滿意度上升的實際幅度（Phase F2：× CONFIG.events.positiveScale，再四捨五入；mult：安撫的能力倍數）
export const gain = (n, mult = 1) => Math.round(n * mult * CONFIG.events.positiveScale);

export function runUntil(state, minute, { speed = 2 } = {}) {
  const events = [];
  let guard = 0;
  while (state.clock.minute < minute && !state.clock.ended) {
    events.push(...stepGame(state, 250, { speed }));
    if (++guard > 100000) throw new Error('runUntil stuck');
  }
  return events;
}
