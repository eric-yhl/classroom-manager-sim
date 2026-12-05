import { test } from 'node:test';
import assert from 'node:assert/strict';
import { computeScale } from '../src/core/viewport.js';

test('picks the largest integer scale that fits both axes', () => {
  assert.equal(computeScale(1280, 740, 288, 216), 3);
  assert.equal(computeScale(1920, 1020, 288, 216), 4);
  assert.equal(computeScale(864, 648, 288, 216), 3);
  assert.equal(computeScale(863, 648, 288, 216), 2);
});

test('width can be the limiting axis', () => {
  assert.equal(computeScale(600, 5000, 288, 216), 2);
});

test('never returns less than 1', () => {
  assert.equal(computeScale(100, 100, 288, 216), 1);
  assert.equal(computeScale(0, 0, 288, 216), 1);
  assert.equal(computeScale(-5, NaN, 288, 216), 1);
});

test('logical size of zero does not explode', () => {
  assert.equal(computeScale(1000, 1000, 0, 0), 1);
});
