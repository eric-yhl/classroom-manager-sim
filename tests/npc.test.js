import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createNpc, setPath, stepNpc, npcDrawPos, isMoving } from '../src/core/npc.js';
import { isWalkable } from '../src/core/movement.js';

test('a new npc stands still where it was created', () => {
  const n = createNpc({ id: 's1', kind: 'student', ref: 1, floor: 1, x: 0, y: 6 });
  assert.equal(isMoving(n), false);
  assert.deepEqual(npcDrawPos(n), { floor: 1, x: 0, y: 6 });
});

test('setPath from outside the shop walks in through the entrance', () => {
  const n = createNpc({ id: 's1', kind: 'student', ref: 1, floor: 1, x: 0, y: 6 });
  assert.equal(setPath(n, { floor: 1, x: 5, y: 6 }), true);
  assert.equal(n.path.length, 5);
  assert.ok(isMoving(n));
});

test('stepNpc advances tiles by game minutes and reports arrival', () => {
  const n = createNpc({ id: 's1', kind: 'student', ref: 1, floor: 1, x: 0, y: 6 });
  setPath(n, { floor: 1, x: 5, y: 6 });
  assert.equal(stepNpc(n, 1, 2), false); // 2 格
  assert.deepEqual([n.x, n.y], [2, 6]);
  assert.equal(n.facing, 'right');
  stepNpc(n, 0.25, 2); // 半格
  assert.deepEqual(npcDrawPos(n), { floor: 1, x: 2.5, y: 6 });
  assert.equal(stepNpc(n, 10, 2), true);
  assert.deepEqual([n.x, n.y], [5, 6]);
  assert.equal(isMoving(n), false);
  assert.equal(n.progress, 0);
});

test('npc walks up the stairs to the other floor and never enters blocked tiles', () => {
  const n = createNpc({ id: 's1', kind: 'student', ref: 1, floor: 1, x: 0, y: 6 });
  assert.ok(setPath(n, { floor: 2, x: 0, y: 3 }));
  const visited = [];
  while (isMoving(n)) {
    stepNpc(n, 0.5, 2);
    visited.push({ floor: n.floor, x: n.x, y: n.y });
  }
  assert.deepEqual([n.floor, n.x, n.y], [2, 0, 3]);
  for (const v of visited) assert.ok(isWalkable(v.floor, v.x, v.y), JSON.stringify(v));
});

test('while on the stairs tile the npc is drawn there until it pops out upstairs', () => {
  const n = createNpc({ id: 't1', kind: 'teacher', ref: 1, floor: 1, x: 6, y: 11 });
  setPath(n, { floor: 2, x: 7, y: 10 });
  stepNpc(n, 0.25, 2);
  assert.deepEqual(npcDrawPos(n), { floor: 1, x: 6, y: 11 });
  stepNpc(n, 0.25, 2);
  assert.equal(n.floor, 2);
});

test('setPath fails gracefully for unreachable targets', () => {
  const n = createNpc({ id: 's1', kind: 'student', ref: 1, floor: 1, x: 5, y: 6 });
  assert.equal(setPath(n, { floor: 1, x: 17, y: 4 }), false); // 暗門，學生不能走
  assert.equal(isMoving(n), false);
});

test('npc is a plain serializable object', () => {
  const n = createNpc({ id: 's1', kind: 'student', ref: 1, floor: 1, x: 0, y: 6 });
  setPath(n, { floor: 1, x: 3, y: 6 });
  stepNpc(n, 0.3, 2);
  assert.deepEqual(JSON.parse(JSON.stringify(n)), n);
});

import { retryPath } from '../src/core/npc.js';

test('failed path: the npc stays put, remembers its target and retries later', () => {
  const n = createNpc({ id: 's1', kind: 'student', ref: 1, floor: 1, x: 16, y: 4 });
  assert.equal(setPath(n, { floor: 1, x: 17, y: 4 }), false);
  assert.deepEqual([n.floor, n.x, n.y], [1, 16, 4]);
  assert.deepEqual(n.target, { floor: 1, x: 17, y: 4 });
  assert.equal(n.stuck, true);
  assert.equal(retryPath(n), false, 'still blocked');
  n.pathOpts = { backdoor: true }; // 之後變得走得到（例如門打開了）
  assert.equal(retryPath(n), true);
  assert.equal(n.stuck, false);
  assert.ok(isMoving(n));
});

test('re-routing between tiles keeps the step in progress instead of snapping back', () => {
  const n = createNpc({ id: 't1', kind: 'teacher', ref: 1, floor: 1, x: 2, y: 6 });
  setPath(n, { floor: 1, x: 8, y: 6 });
  stepNpc(n, 0.3, 2); // 0.6 格：在 (2,6) 和 (3,6) 之間
  const before = npcDrawPos(n);
  setPath(n, { floor: 1, x: 3, y: 9 });
  assert.deepEqual(npcDrawPos(n), before, 'no visual jump');
  assert.deepEqual(n.path[0], { floor: 1, x: 3, y: 6 });
  while (isMoving(n)) stepNpc(n, 0.25, 2);
  assert.deepEqual([n.x, n.y], [3, 9]);
});
