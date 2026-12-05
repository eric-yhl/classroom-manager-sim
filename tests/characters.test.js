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

test('traits match the spec', () => {
  assert.deepEqual(MANAGERS.female.traits,
    { speedMult: 1, sootheMult: 1.2, interviewBonus: 0.15, facilityTimeMult: 1.2 });
  assert.deepEqual(MANAGERS.male.traits,
    { speedMult: 1.15, sootheMult: 0.85, interviewBonus: 0, facilityTimeMult: 0.8 });
});

test('config walk speed', () => {
  assert.equal(CONFIG.walkTilesPerSecond, 6);
});
