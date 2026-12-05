import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWalkable, tryMove, facingTile, interactTarget, pickMoveDir } from '../src/core/movement.js';

const at = (floor, x, y, facing = 'down') => ({ floor, x, y, facing });

test('walks onto floor tiles', () => {
  assert.deepEqual(tryMove(at(1, 6, 1), 'up'), at(1, 6, 0, 'up'));
  assert.deepEqual(tryMove(at(1, 6, 1), 'left'), at(1, 5, 1, 'left'));
});

test('blocked by wall keeps position but turns to face it', () => {
  // 1F (10,1) 是牆
  assert.deepEqual(tryMove(at(1, 9, 1), 'right'), at(1, 9, 1, 'right'));
});

test('blocked by furniture', () => {
  // 1F (9,2) 是電話
  assert.deepEqual(tryMove(at(1, 8, 2), 'right'), at(1, 8, 2, 'right'));
});

test('blocked by map edge and outside tiles', () => {
  assert.deepEqual(tryMove(at(1, 0, 0), 'up'), at(1, 0, 0, 'up'));
  // 1F (0,4) 是地圖外的空白
  assert.deepEqual(tryMove(at(1, 1, 4), 'left'), at(1, 1, 4, 'left'));
});

test('stepping on stairs switches floor to the arrival tile', () => {
  // 1F (5,11) 往右是樓梯 (6,11)
  assert.deepEqual(tryMove(at(1, 5, 11), 'right'), at(2, 7, 11, 'right'));
  // 2F (7,11) 往右是樓梯 (8,11)
  assert.deepEqual(tryMove(at(2, 7, 11), 'right'), at(1, 5, 11, 'right'));
});

test('arriving does not bounce back', () => {
  const p = tryMove(at(1, 5, 11), 'right');
  assert.equal(p.floor, 2);
  assert.equal(isWalkable(p.floor, p.x, p.y), true);
});

test('unknown direction returns the same player', () => {
  const p = at(1, 6, 1);
  assert.equal(tryMove(p, 'jump'), p);
});

test('facingTile', () => {
  assert.deepEqual(facingTile(at(1, 6, 1, 'left')), { x: 5, y: 1 });
  assert.deepEqual(facingTile(at(1, 6, 1, 'down')), { x: 6, y: 2 });
});

test('interactTarget finds furniture in front', () => {
  assert.deepEqual(interactTarget(at(1, 8, 2, 'right')),
    { id: 'phone', name: '電話', floor: 1, x: 9, y: 2 });
  assert.equal(interactTarget(at(1, 5, 2, 'down')).id, 'counter');
});

test('interactTarget names seats by number', () => {
  const t = interactTarget(at(2, 1, 2, 'left'));
  assert.equal(t.id, 'seat');
  assert.equal(t.seat, 1);
  assert.equal(t.name, '座位 1');
});

test('interactTarget returns null for floor and walls', () => {
  assert.equal(interactTarget(at(1, 6, 1, 'up')), null);
  assert.equal(interactTarget(at(1, 9, 1, 'right')), null);
});

test('pickMoveDir: held wins over pressed', () => {
  assert.deepEqual(pickMoveDir({ held: 'up', pressed: 'left', stairLock: null }), { dir: 'up', stairLock: null });
});

test('pickMoveDir: pressed used when nothing held', () => {
  assert.deepEqual(pickMoveDir({ held: null, pressed: 'left', stairLock: null }), { dir: 'left', stairLock: null });
});

test('pickMoveDir: null when neither', () => {
  assert.deepEqual(pickMoveDir({ held: null, pressed: null, stairLock: null }), { dir: null, stairLock: null });
});

test('pickMoveDir: stairLock equal to held blocks and is kept', () => {
  assert.deepEqual(pickMoveDir({ held: 'right', pressed: null, stairLock: 'right' }), { dir: null, stairLock: 'right' });
});

test('pickMoveDir: held differing from lock moves and clears lock', () => {
  assert.deepEqual(pickMoveDir({ held: 'down', pressed: null, stairLock: 'right' }), { dir: 'down', stairLock: null });
});

test('pickMoveDir: nothing held clears lock and uses pressed', () => {
  assert.deepEqual(pickMoveDir({ held: null, pressed: 'up', stairLock: 'right' }), { dir: 'up', stairLock: null });
});

test('holding right after taking stairs does not bounce back', () => {
  const after = tryMove(at(1, 5, 11), 'right');
  assert.equal(after.floor, 2);
  assert.equal(after.x, 7);
  assert.equal(pickMoveDir({ held: 'right', pressed: null, stairLock: 'right' }).dir, null);
});
