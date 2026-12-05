import { test } from 'node:test';
import assert from 'node:assert/strict';
import { studentArt, teacherArt, TEACHER_LOOKS, HEARTS, HEART_PALETTE, heartStates } from '../src/data/npcArt.js';
import { HAIR_COLORS, SHIRT_COLORS, SKIN_COLORS } from '../src/data/names.js';

function checkSprite(rows, palette, w, h, name) {
  assert.equal(rows.length, h, `${name} height`);
  for (const r of rows) assert.equal(r.length, w, `${name}: "${r}"`);
  for (const r of rows) {
    for (const ch of r) {
      if (ch !== '.') assert.match(palette[ch] ?? '', /^#[0-9a-f]{6}$/i, `${name}: no colour for "${ch}"`);
    }
  }
}

test('student sprites are 16x20 with full palettes for every look', () => {
  for (const gender of ['girl', 'boy']) {
    for (let hair = 0; hair < HAIR_COLORS.length; hair++) {
      for (let shirt = 0; shirt < SHIRT_COLORS.length; shirt++) {
        for (let skin = 0; skin < SKIN_COLORS.length; skin++) {
          const a = studentArt({ gender, hair, shirt, skin });
          checkSprite(a.front, a.palette, 16, 20, `${gender} front`);
          checkSprite(a.back, a.palette, 16, 20, `${gender} back`);
        }
      }
    }
  }
});

test('student art is memoized so render caches can reuse it', () => {
  const look = { gender: 'girl', hair: 1, shirt: 2, skin: 0 };
  assert.equal(studentArt(look), studentArt({ ...look }));
  assert.notEqual(studentArt(look), studentArt({ ...look, shirt: 3 }));
});

test('front and back views differ (the back has no face)', () => {
  const a = studentArt({ gender: 'boy', hair: 0, shirt: 0, skin: 0 });
  assert.notDeepEqual(a.front, a.back);
  assert.ok(!a.back.join('').includes('e'));
});

test('9 teacher looks (7 + 2 for hires), 16x23, all distinct', () => {
  assert.equal(TEACHER_LOOKS.length, 9);
  const sigs = new Set();
  for (let i = 0; i < TEACHER_LOOKS.length; i++) {
    const a = teacherArt(i);
    checkSprite(a.front, a.palette, 16, 23, `teacher ${i}`);
    checkSprite(a.back, a.palette, 16, 23, `teacher ${i} back`);
    sigs.add(JSON.stringify([a.front, a.palette]));
  }
  assert.equal(sigs.size, TEACHER_LOOKS.length);
});

test('heart sprites are 5x4 with colours', () => {
  for (const [k, rows] of Object.entries(HEARTS)) checkSprite(rows, HEART_PALETTE, 5, 4, `heart ${k}`);
});

test('hearts: 20% each, rounded to the nearest half heart', () => {
  assert.deepEqual(heartStates(100), ['full', 'full', 'full', 'full', 'full']);
  assert.deepEqual(heartStates(80), ['full', 'full', 'full', 'full', 'empty']);
  assert.deepEqual(heartStates(74), ['full', 'full', 'full', 'half', 'empty']);
  assert.deepEqual(heartStates(75), ['full', 'full', 'full', 'full', 'empty']);
  assert.deepEqual(heartStates(50), ['full', 'full', 'half', 'empty', 'empty']);
  assert.deepEqual(heartStates(4), ['empty', 'empty', 'empty', 'empty', 'empty']);
  assert.deepEqual(heartStates(0), ['empty', 'empty', 'empty', 'empty', 'empty']);
});
