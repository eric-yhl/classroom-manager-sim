// 由檢查點（每 5 遊戲分鐘）觸發的時間都要對齊檢查點，不然永遠不會發生（或因畫面更新頻率而不同）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/data/config.js';

const K = CONFIG.events.checkEveryMinutes;
const aligned = (name, v) => assert.equal(v % K, 0, `${name} = ${v} is not a multiple of ${K}`);

test('checkpoint-triggered minutes are multiples of the checkpoint interval', () => {
  assert.equal(K, 5);
  const T = CONFIG.time;
  aligned('dayStart', T.dayStart);
  aligned('dayEnd', T.dayEnd);
  for (const s of T.slots) { aligned(`slot${s.id}.start`, s.start); aligned(`slot${s.id}.end`, s.end); }
  const G = CONFIG.goals;
  aligned('goals.trashMinute', G.trashMinute);
  aligned('goals.trashTimeout', G.trashTimeout);
  aligned('trash deadline', G.trashMinute + G.trashTimeout);
  aligned('inspection.minute', CONFIG.inspection.minute);
  aligned('inspection.trashFrom', CONFIG.inspection.trashFrom);
  const M = CONFIG.meetings;
  for (const k of ['bookFrom', 'bookTo', 'bookLeadMinutes', 'tomorrowMinute', 'maxArrivalDelay', 'interviewTimeout']) aligned(`meetings.${k}`, M[k]);
  aligned('events.minGapMinutes', CONFIG.events.minGapMinutes);
});

test('trash run fits inside the school day and slot 2 is running at the deadline (penalty hits seated students)', () => {
  const G = CONFIG.goals;
  const end = G.trashMinute + G.trashTimeout;
  assert.ok(end < CONFIG.time.dayEnd);
  assert.ok(CONFIG.time.slots.some(s => s.start <= end && end < s.end));
});
