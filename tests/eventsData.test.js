// 事件／任務資料的格式檢查（設計文件 §12 data）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS } from '../src/data/events.js';
import { TASKS } from '../src/data/tasks.js';
import { DEFS, EFFECT_KEYS, REQUIRES, CONDITIONS, tileTargets } from '../src/core/eventEngine.js';
import { SPOTS } from '../src/core/visitors.js';

const CATEGORIES = new Set(['teacher', 'student', 'parent', 'admin', 'lucky', 'task', 'mission']);
const KINDS = new Set(['seat', 'tile', 'npc', 'floor', 'global']);
const PHASE_C = ['T1', 'T3', 'T4', 'S1', 'S4', 'S5', 'S9', 'P1', 'P2', 'A1', 'A3', 'G1'];

function effectsOk(effects, where) {
  for (const k of Object.keys(effects ?? {})) assert.ok(EFFECT_KEYS.has(k), `${where}: unknown effect ${k}`);
  for (const spot of [effects?.npcGoto, effects?.visitor?.spot, effects?.studentAway].filter(Boolean)) {
    assert.ok(SPOTS[spot], `${where}: unknown spot ${spot}`);
  }
}

test('the first 12 events (spec §13 step 3) are defined, ids unique', () => {
  assert.deepEqual(EVENTS.map(e => e.id).sort(), [...PHASE_C].sort());
  const ids = [...EVENTS, ...TASKS].map(d => d.id);
  assert.equal(new Set(ids).size, ids.length);
});

test('every event/task has the required fields and valid references', () => {
  for (const def of DEFS.values()) {
    const w = def.id;
    assert.ok(CATEGORIES.has(def.category), `${w}: category`);
    assert.ok(typeof def.title === 'string' && def.title, `${w}: title`);
    assert.ok(def.timeoutMinutes === 'dayEnd' || Number.isFinite(def.timeoutMinutes), `${w}: timeout`);
    assert.ok(def.onTimeout, `${w}: onTimeout`);
    effectsOk(def.onTimeout.effects, `${w}.onTimeout`);
    effectsOk(def.onStart, `${w}.onStart`);
    effectsOk(def.drain, `${w}.drain`);
    if (def.kind === 'event') {
      assert.ok(def.trigger && Number.isFinite(def.trigger.perDay), `${w}: trigger.perDay`);
      assert.ok(def.trigger.window || def.trigger.slots, `${w}: trigger window`);
      for (const r of def.trigger.requires ?? []) assert.ok(REQUIRES[r], `${w}: requires ${r}`);
    }
    const stepIds = new Set(def.steps.map(s => s.id));
    const single = !EVENTS.find(e => e.id === def.id)?.steps && !TASKS.find(e => e.id === def.id)?.steps;
    for (const step of def.steps) {
      const ws = `${w}/${step.id}`;
      assert.ok(KINDS.has(step.location?.kind), `${ws}: location kind`);
      if (step.location.kind === 'tile') assert.ok(tileTargets(step.location.target).length, `${ws}: tile ${step.location.target}`);
      if (step.location.kind === 'floor') assert.ok([1, 2].includes(step.location.target), `${ws}: floor`);
      assert.ok(typeof step.text === 'string' && step.text, `${ws}: text`);
      // 單步驟事件 2–3 個選項；steps 裡的步驟 1–3 個
      const [lo, hi] = single && def.kind === 'event' ? [2, 3] : [1, 3]; // 系統任務可以只有一個動作
      assert.ok(step.choices.length >= lo && step.choices.length <= hi, `${ws}: ${step.choices.length} choices`);
      for (const c of step.choices) {
        assert.ok(c.text, `${ws}: choice text`);
        assert.ok(c.costMinutes === undefined || c.costMinutes >= 0, `${ws}: cost`);
        effectsOk(c.effects, ws);
        for (const n of [c.next, c.onSuccess?.next, c.onFail?.next].filter(Boolean)) assert.ok(stepIds.has(n), `${ws}: next ${n}`);
        if (c.roll) {
          assert.ok(c.roll.base > 0 && c.roll.base < 1, `${ws}: roll base`);
          assert.ok(c.onSuccess && c.onFail, `${ws}: roll branches`);
          effectsOk(c.onSuccess.effects, ws);
          effectsOk(c.onFail.effects, ws);
        }
        for (const wh of [c.when].flat().filter(Boolean)) assert.ok(CONDITIONS[wh.split(':')[0]], `${ws}: when ${wh}`);
      }
    }
    // npc 地點一定要有 NPC 可以綁：onStart 產生訪客／學生離座，或 requires 綁老師
    if (def.steps.some(s => s.location.kind === 'npc')) {
      const binds = def.onStart?.visitor || def.onStart?.studentAway || (def.trigger?.requires ?? []).some(r => r.startsWith('teacher'));
      assert.ok(binds, `${w}: npc location without an npc`);
    }
  }
});

test('seat-located events require a seated student', () => {
  for (const def of DEFS.values()) {
    // 加分任務 M1 的座位是「任何一位符合條件的學生」（location.pick），不綁定學生
    if (def.steps.some(s => s.location.kind === 'seat' && !s.location.pick)) assert.ok(def.trigger?.requires?.includes('studentSeated'), def.id);
  }
});
