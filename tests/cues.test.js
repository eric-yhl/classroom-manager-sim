// 音效提示（core/cues.js）：遊戲事件 → 音效名字
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cueForEvent, cuesForEvents, choiceCue, finalCue } from '../src/core/cues.js';

test('cueForEvent maps the game event stream to sounds', () => {
  assert.equal(cueForEvent({ type: 'eventSpawned', kind: 'event' }), 'event');
  assert.equal(cueForEvent({ type: 'eventSpawned', kind: 'task' }), null, 'system tasks are quiet');
  assert.equal(cueForEvent({ type: 'eventTimeout', kind: 'event' }), 'bad');
  assert.equal(cueForEvent({ type: 'eventTimeout', kind: 'mission' }), null);
  assert.equal(cueForEvent({ type: 'strike' }), 'bad');
  assert.equal(cueForEvent({ type: 'enrolled' }), 'good');
  assert.equal(cueForEvent({ type: 'missionDone' }), 'star');
  assert.equal(cueForEvent({ type: 'satisfaction', delta: -3 }), null, 'per-student ticks stay quiet');
  assert.equal(cueForEvent({ type: 'withdrawn' }), null, 'withdrawals are cued from syncWithdrawals');
  assert.equal(cueForEvent(null), null);
});

test('cuesForEvents: unique, by priority, at most two', () => {
  const evs = [{ type: 'eventSpawned', kind: 'event' }, { type: 'strike' }, { type: 'enrolled' }, { type: 'missionDone' }, { type: 'strike' }];
  assert.deepEqual(cuesForEvents(evs), ['star', 'good']);
  assert.deepEqual(cuesForEvents(evs, 4), ['star', 'good', 'bad', 'event']);
  assert.deepEqual(cuesForEvents([]), []);
  assert.deepEqual(cuesForEvents(undefined), []);
});

test('choiceCue: tip → bad, success or happier student → good, otherwise click', () => {
  assert.equal(choiceCue({ ok: true, tip: '前輩：…', success: false, out: [] }), 'bad');
  assert.equal(choiceCue({ ok: true, success: true, out: [] }), 'good');
  assert.equal(choiceCue({ ok: true, success: null, out: [{ type: 'satisfaction', delta: 4 }] }), 'good');
  assert.equal(choiceCue({ ok: true, success: null, out: [] }), 'click');
  assert.equal(choiceCue({ ok: true, dismissed: true }), null);
  assert.equal(choiceCue({ ok: false }), null);
});

test('finalCue: a jingle per grade band, game over has its own', () => {
  for (const g of ['S', 'A', 'B', 'C', 'D']) assert.equal(finalCue({ kind: 'graded', grade: g }), `final-${g}`);
  assert.equal(finalCue({ kind: 'gameover', grade: 'D' }), 'final-over');
  assert.equal(finalCue(null), null);
});
