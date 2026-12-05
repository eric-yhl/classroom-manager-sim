import { test } from 'node:test';
import assert from 'node:assert/strict';
import { CONFIG } from '../src/data/config.js';
import { createClock, advanceClock, clockInfo, formatTime, nextDay, slotAt, MS_PER_GAME_MINUTE } from '../src/core/clock.js';

test('config: a day is 14:00-22:00 in about 300 real seconds', () => {
  assert.equal(CONFIG.time.dayStart, 14 * 60);
  assert.equal(CONFIG.time.dayEnd, 22 * 60);
  assert.equal(MS_PER_GAME_MINUTE, 625);
  assert.deepEqual(CONFIG.time.slots.map(s => [formatTime(s.start), formatTime(s.end)]),
    [['16:30', '18:00'], ['18:15', '19:45'], ['20:00', '21:30']]);
});

test('clock starts on day 1 at 14:00, Monday of week 1', () => {
  const c = createClock();
  const i = clockInfo(c);
  assert.equal(i.day, 1);
  assert.equal(i.week, 1);
  assert.equal(i.weekday, '一');
  assert.equal(i.weekdayIndex, 0);
  assert.equal(formatTime(i.minuteOfDay), '14:00');
  assert.equal(i.slot, null);
});

test('advancing 625 ms moves one game minute', () => {
  const c = createClock();
  advanceClock(c, 125);
  advanceClock(c, 250);
  advanceClock(c, 250);
  assert.equal(clockInfo(c).minuteOfDay, 841);
});

test('frame time is capped so a background tab does not jump', () => {
  const c = createClock();
  advanceClock(c, 60_000);
  assert.equal(c.minute, 840 + CONFIG.time.maxFrameMs / 625);
  advanceClock(c, -50);
  assert.equal(c.minute, 840 + CONFIG.time.maxFrameMs / 625);
});

test('speed multiplies game time after the cap', () => {
  const c = createClock();
  advanceClock(c, 1000, { speed: 20 });
  assert.equal(c.minute, 840 + 250 * 20 / 625);
});

test('slot start and end events fire once when crossed', () => {
  const c = createClock();
  c.minute = 16 * 60 + 29.9;
  const ev = advanceClock(c, 200);
  assert.deepEqual(ev, [{ type: 'slotStart', slot: 1 }]);
  assert.equal(clockInfo(c).slot.id, 1);
  assert.deepEqual(advanceClock(c, 200), []);
  c.minute = 18 * 60 - 0.1;
  assert.deepEqual(advanceClock(c, 200), [{ type: 'slotEnd', slot: 1 }]);
  assert.equal(clockInfo(c).slot, null);
});

test('slotAt finds the slot containing a minute', () => {
  assert.equal(slotAt(16 * 60 + 29), null);
  assert.equal(slotAt(16 * 60 + 30).id, 1);
  assert.equal(slotAt(18 * 60 + 15).id, 2);
  assert.equal(slotAt(21 * 60 + 29).id, 3);
  assert.equal(slotAt(21 * 60 + 30), null);
});

test('the day ends at 22:00 and the clock stops', () => {
  const c = createClock();
  c.minute = 22 * 60 - 0.2;
  const ev = advanceClock(c, 250);
  assert.deepEqual(ev, [{ type: 'dayEnded', day: 1 }]);
  assert.equal(c.minute, 22 * 60);
  assert.equal(c.ended, true);
  assert.deepEqual(advanceClock(c, 250), []);
  assert.equal(c.minute, 22 * 60);
});

test('nextDay goes to 14:00 of the next weekday and rolls weeks', () => {
  const c = createClock();
  c.minute = 22 * 60;
  c.ended = true;
  nextDay(c);
  assert.equal(c.day, 2);
  assert.equal(c.minute, 840);
  assert.equal(c.ended, false);
  c.day = 5;
  assert.equal(clockInfo(c).weekday, '五');
  nextDay(c);
  const i = clockInfo(c);
  assert.equal(i.day, 6);
  assert.equal(i.week, 2);
  assert.equal(i.weekday, '一');
  c.day = 20;
  assert.equal(clockInfo(c).week, 4);
});

test('formatTime pads hours and minutes and floors fractions', () => {
  assert.equal(formatTime(840), '14:00');
  assert.equal(formatTime(16 * 60 + 5.9), '16:05');
});
