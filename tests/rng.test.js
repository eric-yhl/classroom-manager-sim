import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRng, rand, randInt, pick, shuffle, chance } from '../src/core/rng.js';

test('same seed gives the same sequence', () => {
  const a = createRng(42);
  const b = createRng(42);
  const xs = Array.from({ length: 20 }, () => rand(a));
  const ys = Array.from({ length: 20 }, () => rand(b));
  assert.deepEqual(xs, ys);
  assert.notDeepEqual(xs, Array.from({ length: 20 }, () => rand(createRng(43))));
});

test('rand is in [0, 1) and the state is a plain serializable number', () => {
  const r = createRng(7);
  for (let i = 0; i < 1000; i++) {
    const x = rand(r);
    assert.ok(x >= 0 && x < 1);
  }
  const copy = JSON.parse(JSON.stringify(r));
  assert.equal(rand(copy), rand(r));
});

test('randInt is inclusive on both ends and covers the range', () => {
  const r = createRng(1);
  const seen = new Set();
  for (let i = 0; i < 500; i++) {
    const n = randInt(r, 3, 6);
    assert.ok(n >= 3 && n <= 6 && Number.isInteger(n));
    seen.add(n);
  }
  assert.deepEqual([...seen].sort(), [3, 4, 5, 6]);
});

test('pick, shuffle and chance', () => {
  const r = createRng(9);
  const arr = [1, 2, 3, 4, 5];
  assert.ok(arr.includes(pick(r, arr)));
  const s = shuffle(r, [...arr]);
  assert.deepEqual([...s].sort(), arr);
  assert.equal(chance(r, 0), false);
  assert.equal(chance(r, 1), true);
});
