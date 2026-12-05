import { test } from 'node:test';
import assert from 'node:assert/strict';
import { canvas, rect, stamp, toRows, mirror, flip, slice16, recolor } from '../src/data/pixelKit.js';

test('canvas + rect + toRows', () => {
  const g = canvas(4, 3);
  rect(g, 1, 1, 2, 2, 'a');
  assert.deepEqual(toRows(g), ['....', '.aa.', '.aa.']);
});

test('rect clips at the edges', () => {
  const g = canvas(3, 2);
  rect(g, -1, 1, 10, 5, 'b');
  assert.deepEqual(toRows(g), ['...', 'bbb']);
});

test('stamp skips transparent pixels and clips', () => {
  const g = canvas(4, 2, 'x');
  stamp(g, 2, 0, ['a.c', 'def']);
  assert.deepEqual(toRows(g), ['xxax', 'xxde']);
});

test('mirror and flip', () => {
  assert.deepEqual(mirror(['ab.', 'cde']), ['.ba', 'edc']);
  assert.deepEqual(flip(['ab', 'cd']), ['cd', 'ab']);
});

test('recolor maps characters', () => {
  assert.deepEqual(recolor(['a1.', '21a'], { 1: 'x', 2: 'y' }), ['ax.', 'yxa']);
});

test('slice16 cuts a 32x16 image into two 16x16 pieces', () => {
  const rows = Array.from({ length: 16 }, () => 'a'.repeat(16) + 'b'.repeat(16));
  const pieces = slice16(rows);
  assert.equal(pieces.length, 1);
  assert.equal(pieces[0].length, 2);
  assert.equal(pieces[0][0][0], 'a'.repeat(16));
  assert.equal(pieces[0][1][15], 'b'.repeat(16));
});

test('slice16 rejects sizes that are not multiples of 16', () => {
  assert.throws(() => slice16(['a'.repeat(15)]));
});
