// 前輩短評（core/mentor.js）：結果不好的選項都有一句具體的說明，引擎把它帶給畫面
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/core/state.js';
import { DEFS, spawnEvent, choose } from '../src/core/eventEngine.js';
import { CATEGORY_TIPS, DEFAULT_TIP, effectsNegative, choiceCanGoWrong, mentorTip } from '../src/core/mentor.js';
import { createRng } from '../src/core/rng.js';
import { runUntil } from './helpers.js';

const hm = (h, m = 0) => h * 60 + m;
const allChoices = () => [...DEFS.values()].flatMap(d => d.steps.flatMap(s => (s.choices ?? []).map((c, i) => ({ def: d, step: s, c, i }))));

function inClass(seed = 3) {
  const g = createGame({ managerId: 'female', seed });
  g.events.active.length = 0;
  runUntil(g, hm(17), { speed: 4 });
  g.events.active.length = 0;
  g.events.lastSpawnAbs = -1e9;
  return g;
}

test('every choice that can go wrong has its own specific tip (not just the category fallback)', () => {
  const missing = [];
  let n = 0;
  for (const { def, step, c } of allChoices()) {
    if (!choiceCanGoWrong(c)) continue;
    n++;
    const failTip = c.roll ? (c.onFail?.tip ?? c.tip) : c.tip;
    const okNegative = c.roll && (effectsNegative(c.effects) || effectsNegative(c.onSuccess?.effects));
    if (!failTip || (okNegative && !(c.onSuccess?.tip ?? c.tip))) missing.push(`${def.id}/${step.id}: ${c.text}`);
  }
  assert.ok(n >= 60, `expected many risky choices, got ${n}`);
  assert.deepEqual(missing, []);
});

test('tips read like the mentor: start with 前輩：, no template placeholders, one line', () => {
  const tips = [...Object.values(CATEGORY_TIPS), DEFAULT_TIP];
  for (const { c } of allChoices()) for (const t of [c.tip, c.onFail?.tip, c.onSuccess?.tip]) if (t) tips.push(t);
  for (const t of tips) {
    assert.match(t, /^前輩：/, t);
    assert.ok(!/[{}\n]/.test(t), t);
    assert.ok(t.length <= 70, `too long: ${t}`);
  }
});

test('every category has a fallback tip', () => {
  for (const def of DEFS.values()) assert.ok(CATEGORY_TIPS[def.category], def.category);
});

test('mentorTip: fail roll, negative effects, missed chances, and good outcomes', () => {
  const def = { category: 'parent' };
  const roll = { roll: { base: 0.5 }, onSuccess: { effects: { targetSatisfaction: 5 } }, onFail: { tip: '前輩：A', effects: { targetSatisfaction: -3 } } };
  assert.equal(mentorTip(def, roll, { success: false }), '前輩：A');
  assert.equal(mentorTip(def, roll, { success: true }), null);
  assert.equal(mentorTip(def, { roll: { base: 0.5 }, onFail: {} }, { success: false }), CATEGORY_TIPS.parent, 'fallback');
  assert.equal(mentorTip(def, { effects: { targetSatisfaction: -6 } }, {}), CATEGORY_TIPS.parent);
  assert.equal(mentorTip(def, { effects: { targetSatisfaction: -6 }, tip: '前輩：B' }, {}), '前輩：B');
  assert.equal(mentorTip(def, { tip: '前輩：C' }, {}), '前輩：C', 'deterministic choice with a tip = missed chance');
  assert.equal(mentorTip(def, { effects: { targetSatisfaction: 8 } }, {}), null);
  assert.equal(mentorTip(def, { effects: { targetSatisfaction: 3 } }, { failed: true }), CATEGORY_TIPS.parent, 'complaint failed');
  assert.equal(mentorTip({ category: '???' }, { effects: { withdraw: true } }, {}), DEFAULT_TIP);
});

test('engine passes the tip through: rude choice on S1 → its tip; kind choice → none', () => {
  const g = inClass();
  const inst = spawnEvent(g, 'S1');
  const r = choose(g, inst.id, 2); // 「哭完記得把講義寫完喔。」
  assert.ok(r.ok);
  assert.equal(r.tip, DEFS.get('S1').steps[0].choices[2].tip);
  g.player.busyUntil = null;
  const again = spawnEvent(g, 'S1');
  assert.equal(choose(g, again.id, 0).tip, null); // 蹲下來陪他聊聊
});

test('engine: failed roll gives the onFail tip, success gives none', () => {
  const g = inClass();
  const want = DEFS.get('A3').steps[0].choices[1].onFail.tip; // 拍兩下（30%）
  const seen = new Set();
  for (let seed = 1; seed <= 12; seed++) {
    g.events.active.length = 0;
    g.player.busyUntil = null;
    const inst = spawnEvent(g, 'A3');
    const r = choose(g, inst.id, 1, { rng: createRng(seed) });
    assert.equal(r.tip, r.success ? null : want);
    seen.add(r.success);
  }
  assert.deepEqual([...seen].sort(), [false, true]);
});
