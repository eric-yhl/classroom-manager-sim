// 事件／任務資料的格式檢查（設計文件 §12 data）：41 個事件（§7.1）＋系統任務＋加分任務
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EVENTS } from '../src/data/events.js';
import { TASKS } from '../src/data/tasks.js';
import { DEFS, EFFECT_KEYS, REQUIRES, CONDITIONS, SPECIALS, tileTargets } from '../src/core/eventEngine.js';
import { SPOTS } from '../src/core/visitors.js';
import { CONFIG } from '../src/data/config.js';

const CATEGORIES = new Set(['teacher', 'student', 'parent', 'admin', 'lucky', 'task', 'mission']);
const KINDS = new Set(['seat', 'tile', 'npc', 'floor', 'global']);
const CARRY = new Set(['flashlight', 'spray', 'plunger', 'snacks']);
const ALL_41 = {
  teacher: ['T1', 'T2', 'T3', 'T4', 'T7', 'T8', 'T9'],
  student: ['S1', 'S2', 'S3', 'S4', 'S5', 'S6', 'S7', 'S8', 'S9', 'S10'],
  parent: ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10'],
  admin: ['A1', 'A3', 'A4', 'A5', 'A6', 'A7', 'A9'],
  lucky: ['G1', 'G2', 'G3', 'G4', 'G5', 'G6', 'G8'],
};

// 一個選項（含擲骰分支）所有的效果
const choiceEffects = c => [c.effects, c.onSuccess?.effects, c.onFail?.effects].filter(Boolean);

function effectsOk(effects, where, def) {
  for (const k of Object.keys(effects ?? {})) assert.ok(EFFECT_KEYS.has(k), `${where}: unknown effect ${k}`);
  for (const spot of [effects?.npcGoto, effects?.visitor?.spot, effects?.studentAway].filter(Boolean)) {
    assert.ok(SPOTS[spot], `${where}: unknown spot ${spot}`);
  }
  if (effects?.special != null) {
    assert.ok(def.special && SPECIALS[def.special], `${where}: special effect without a registered def.special`);
    assert.ok(SPECIALS[def.special].effects[effects.special], `${where}: unknown special ${def.special}.${effects.special}`);
  }
}

test('all 41 events of spec §7.1 are defined (7/10/10/7/7), ids unique', () => {
  assert.equal(EVENTS.length, 41);
  for (const [cat, ids] of Object.entries(ALL_41)) {
    assert.deepEqual(EVENTS.filter(e => e.category === cat).map(e => e.id).sort(), [...ids].sort(), cat);
  }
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
    effectsOk(def.onTimeout.effects, `${w}.onTimeout`, def);
    effectsOk(def.onStart, `${w}.onStart`, def);
    effectsOk(def.drain, `${w}.drain`, def);
    if (def.onClassEnd) {
      effectsOk(def.onClassEnd.effects, `${w}.onClassEnd`, def);
      // 只有真的做到某一步才算圓滿（F2 審查：S7 只在座位說了一句就下課 ≠ 處理完）
      assert.ok(def.onClassEnd.steps?.length, `${w}: onClassEnd.steps`);
      for (const s of def.onClassEnd.steps) assert.ok(def.steps.some(x => x.id === s), `${w}: onClassEnd step ${s}`);
    }
    if (def.special) assert.ok(SPECIALS[def.special], `${w}: special ${def.special} registered`);
    if (def.kind === 'event') {
      const tr = def.trigger;
      assert.ok(tr && Number.isFinite(tr.perDay) && tr.perDay > 0, `${w}: trigger.perDay`);
      assert.ok(tr.window || tr.slots || tr.windows, `${w}: trigger window`);
      for (const [s, e] of tr.windows ?? (tr.window ? [tr.window] : [])) {
        assert.ok(s < e && s >= CONFIG.time.dayStart && e <= CONFIG.time.dayEnd, `${w}: window ${s}-${e}`);
        assert.equal(s % CONFIG.events.checkEveryMinutes, 0, `${w}: windows start on a checkpoint`);
      }
      for (const r of tr.requires ?? []) assert.ok(REQUIRES[r], `${w}: requires ${r}`);
    }
    const stepIds = new Set(def.steps.map(s => s.id));
    const single = !EVENTS.find(e => e.id === def.id)?.steps && !TASKS.find(e => e.id === def.id)?.steps;
    for (const step of def.steps) {
      const ws = `${w}/${step.id}`;
      assert.ok(KINDS.has(step.location?.kind), `${ws}: location kind`);
      if (step.location.kind === 'tile') assert.ok(tileTargets(step.location.target).length, `${ws}: tile ${step.location.target}`);
      if (step.location.kind === 'floor') assert.ok([1, 2].includes(step.location.target), `${ws}: floor`);
      assert.ok(typeof step.text === 'string' && step.text, `${ws}: text`);
      if (step.carry) assert.ok(CARRY.has(step.carry), `${ws}: carry ${step.carry}`);
      // 單步驟事件 2–3 個一般選項；steps 裡的步驟 1–3 個；另外最多 1 個 G4 筆記的隱藏選項
      const visible = step.choices.filter(c => !c.notes);
      const notes = step.choices.filter(c => c.notes);
      const [lo, hi] = single && def.kind === 'event' ? [2, 3] : [1, 3]; // 系統任務可以只有一個動作
      assert.ok(visible.length >= lo && visible.length <= hi, `${ws}: ${visible.length} choices`);
      assert.ok(notes.length <= 1, `${ws}: at most one hidden option`);
      for (const c of step.choices) {
        assert.ok(c.text, `${ws}: choice text`);
        assert.ok(c.costMinutes === undefined || c.costMinutes >= 0, `${ws}: cost`);
        for (const e of choiceEffects(c)) effectsOk(e, ws, def);
        for (const n of [c.next, c.onSuccess?.next, c.onFail?.next].filter(Boolean)) assert.ok(stepIds.has(n), `${ws}: next ${n}`);
        if (c.roll) {
          assert.ok(c.roll.base > 0 && c.roll.base < 1, `${ws}: roll base`);
          assert.ok(c.onSuccess && c.onFail, `${ws}: roll branches`);
        }
        for (const wh of [c.when].flat().filter(Boolean)) assert.ok(CONDITIONS[wh.split(':')[0]], `${ws}: when ${wh}`);
        if (c.notes) assert.ok([c.when].flat().includes('globalFlag:oldNotes'), `${ws}: hidden option needs globalFlag:oldNotes`);
      }
    }
    // npc 地點一定要有 NPC 可以綁：onStart 產生訪客／學生離座／留在門口，requires 綁老師或剛下課的學生，或前一步的選項產生
    if (def.steps.some(s => s.location.kind === 'npc')) {
      const fromChoices = def.steps.flatMap(s => s.choices.flatMap(choiceEffects)).some(e => e.visitor || e.studentAway);
      const binds = def.onStart?.visitor || def.onStart?.studentAway || def.onStart?.pickupLate || fromChoices
        || (def.trigger?.requires ?? []).some(r => r.startsWith('teacher') && r !== 'teachersGrumpy' && r !== 'teacherCanExtend');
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

test('tags: soothe on student events (M8 reachable), facility on equipment events, interview rolls on enrolment talks', () => {
  const tagsOf = id => {
    const d = DEFS.get(id);
    return new Set([...(d.tags ?? []), ...d.steps.flatMap(s => s.choices.flatMap(c => [...(c.tags ?? []), c.roll?.tag].filter(Boolean)))]);
  };
  for (const id of ['S1', 'S2', 'S3', 'S6', 'S7', 'S10']) assert.ok(tagsOf(id).has('soothe'), `${id} soothe`);
  for (const id of ['A3', 'A4', 'A6', 'A9', 'T7']) assert.ok(DEFS.get(id).tags.includes('facility'), `${id} facility`);
  for (const id of ['P3', 'P5', 'G2', 'G3', 'G6']) {
    const rolls = DEFS.get(id).steps.flatMap(s => s.choices).filter(c => c.roll);
    assert.ok(rolls.some(c => c.roll.tag === 'interview'), `${id} interview roll`);
  }
  // 安撫選項至少要有一個是「對學生的滿意度效果是正的」，M8 才數得到
  for (const id of ['S2', 'S3', 'S6', 'S7', 'S10']) {
    const d = DEFS.get(id);
    const ok = d.steps.flatMap(s => s.choices).some(c => (d.tags.includes('soothe') || c.tags?.includes('soothe'))
      && ((c.effects?.targetSatisfaction ?? 0) + (c.onSuccess?.effects?.targetSatisfaction ?? 0)) > 0);
    assert.ok(ok, `${id}: a soothe choice raises the student's satisfaction`);
  }
});

test('specials: §7.2 handlers are attached to the right events, G4 unlocks hidden options in four events', () => {
  const sp = Object.fromEntries(EVENTS.filter(e => e.special).map(e => [e.id, e.special]));
  assert.deepEqual(sp, { P6: 'parentChat', A5: 'districtVisit', A6: 'blackout', A7: 'typhoon', A9: 'roaches', G4: 'oldNotes' });
  const withNotes = EVENTS.filter(e => (e.steps ?? [{ choices: e.choices }]).some(s => s.choices.some(c => c.notes))).map(e => e.id).sort();
  assert.deepEqual(withNotes, ['A3', 'P1', 'P5', 'S2']);
  assert.ok(DEFS.get('A7').trigger.requires.includes('notLastDay'), 'A7 never on day 20');
  assert.ok(DEFS.get('typhoonCalls'), 'typhoon call task');
});
