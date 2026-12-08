import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MANAGERS } from '../src/data/characters.js';
import { CONFIG } from '../src/data/config.js';

test('two managers: female and male', () => {
  assert.deepEqual(Object.keys(MANAGERS).sort(), ['female', 'male']);
});

for (const [id, m] of Object.entries(MANAGERS)) {
  test(`${id} sprite is 16x23`, () => {
    assert.equal(m.sprite.length, 23);
    for (const row of m.sprite) assert.equal(row.length, 16);
  });

  test(`${id} palette covers every sprite pixel`, () => {
    for (const row of m.sprite) {
      for (const ch of row) {
        if (ch !== '.') assert.ok(m.palette[ch], `${id}: no colour for "${ch}"`);
      }
    }
  });

  test(`${id} has all trait multipliers`, () => {
    for (const k of ['speedMult', 'sootheMult', 'interviewBonus', 'facilityTimeMult']) {
      assert.equal(typeof m.traits[k], 'number', `${id}.${k}`);
    }
  });
}

test('traits (Phase F2 balance: soothe +15%／−10%; Phase G: interview +10%) and the select-screen text agree', () => {
  assert.deepEqual(MANAGERS.female.traits,
    { speedMult: 1, sootheMult: 1.15, interviewBonus: 0.1, facilityTimeMult: 1.2 });
  assert.deepEqual(MANAGERS.male.traits,
    { speedMult: 1.15, sootheMult: 0.9, interviewBonus: 0, facilityTimeMult: 0.8 });
  const pct = x => `${Math.round(x * 100)}%`;
  const f = MANAGERS.female;
  const m = MANAGERS.male;
  assert.ok(f.perks.some(t => t.includes(`+${pct(f.traits.sootheMult - 1)}`)));
  assert.ok(f.perks.some(t => t.includes(`+${pct(f.traits.interviewBonus)}`)));
  assert.ok(f.flaw.includes(`+${pct(f.traits.facilityTimeMult - 1)}`));
  assert.ok(m.perks.some(t => t.includes(`+${pct(m.traits.speedMult - 1)}`)));
  assert.ok(m.perks.some(t => t.includes(`-${pct(1 - m.traits.facilityTimeMult)}`)));
  assert.ok(m.flaw.includes(`-${pct(1 - m.traits.sootheMult)}`));
});

test('config walk speed', () => {
  assert.equal(CONFIG.walkTilesPerSecond, 6);
});
