// 測試用：把遊戲推進到某個時間（每步 250 ms × speed）
import { stepGame } from '../src/core/state.js';

export function runUntil(state, minute, { speed = 2 } = {}) {
  const events = [];
  let guard = 0;
  while (state.clock.minute < minute && !state.clock.ended) {
    events.push(...stepGame(state, 250, { speed }));
    if (++guard > 100000) throw new Error('runUntil stuck');
  }
  return events;
}
