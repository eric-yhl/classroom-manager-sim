import { test } from 'node:test';
import assert from 'node:assert/strict';
import { START, TILES, BLOCKED_DECOR, seats, tileAt } from '../src/data/maps.js';
import { DECOR, ART } from '../src/data/tileArt.js';
import { isWalkable, tryMove } from '../src/core/movement.js';
import { reachable, findPath, neighbors } from '../src/core/pathfind.js';
import { components } from '../src/core/tileLayout.js';

const key = (f, x, y) => `${f}:${x},${y}`;
const fromStart = reachable({ floor: START.floor, x: START.x, y: START.y });
const ok = (f, x, y) => fromStart.has(key(f, x, y));
const adj = (x, y) => [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]];

test('furniture decor tiles are not walkable', () => {
  for (const [x, y] of [[16, 0], [17, 0], [16, 1], [17, 1], [17, 2], [17, 6], [17, 7]]) {
    assert.equal(isWalkable(1, x, y), false, `1F ${x},${y}`);
  }
  for (const [x, y] of [[4, 12], [6, 12]]) assert.equal(isWalkable(2, x, y), false, `2F ${x},${y}`);
});

test('every blocked decor tile is covered by a non-arrow decor sprite', () => {
  for (const f of [1, 2]) {
    for (const [x, y] of BLOCKED_DECOR[f]) {
      const hit = DECOR[f].some(d => {
        const s = ART[d.art] ?? { w: 1, h: 1 };
        return !d.art.startsWith('arrow') && x >= d.x && y >= d.y && x < d.x + s.w && y < d.y + s.h;
      });
      assert.ok(hit, `${f}F ${x},${y}`);
    }
  }
});

test('the player cannot step onto the sofa', () => {
  assert.deepEqual(tryMove({ floor: 1, x: 16, y: 2, facing: 'up' }, 'up'), { floor: 1, x: 16, y: 2, facing: 'up' });
});

test('rest area interior is reachable through the door D', () => {
  assert.ok(ok(1, 16, 7));
  assert.ok(ok(1, 16, 3));
  assert.ok(ok(1, 17, 5));
});

test('toilet room is reachable and the trash can g has a walkable neighbour inside', () => {
  assert.ok(ok(2, 5, 11));
  assert.ok(ok(2, 4, 10));
});

test('every seat has a reachable aisle tile next to it', () => {
  for (const s of seats()) {
    assert.ok(adj(s.x, s.y).some(([x, y]) => ok(2, x, y)), `seat ${s.num}`);
  }
});

test('every interactable tile has a reachable neighbour', () => {
  // 多格物件（同字元相連的區塊）只要有一邊可以站就好
  for (const f of [1, 2]) {
    for (const c of components(f)) {
      const info = TILES[c.ch];
      if (!info.id || info.walk) continue;
      const near = c.cells.some(({ x, y }) => adj(x, y).some(([ax, ay]) => ok(f, ax, ay)));
      assert.ok(near, `${f}F ${info.id} at ${c.x0},${c.y0}`);
    }
  }
  assert.ok(adj(17, 4).some(([x, y]) => ok(1, x, y)), 'backdoor');
});

test('stairs lead to the arrival tile of the other floor', () => {
  const n = neighbors({ floor: 1, x: 6, y: 11 });
  assert.deepEqual(n, [{ floor: 2, x: 7, y: 11 }]);
});

test('findPath crosses floors and never steps on blocked tiles', () => {
  const path = findPath({ floor: 1, x: 0, y: 6 }, { floor: 2, x: 0, y: 3 });
  assert.ok(path && path.length > 10);
  const last = path[path.length - 1];
  assert.deepEqual(last, { floor: 2, x: 0, y: 3 });
  for (const p of path) assert.ok(isWalkable(p.floor, p.x, p.y), `${p.floor}F ${p.x},${p.y} ${tileAt(p.floor, p.x, p.y)}`);
  assert.ok(path.some(p => p.floor === 2));
});

test('only teachers may use the back door', () => {
  assert.equal(isWalkable(1, 17, 4), false);
  assert.equal(isWalkable(1, 17, 4, { backdoor: true }), true);
  assert.equal(findPath({ floor: 1, x: 16, y: 4 }, { floor: 1, x: 17, y: 4 }), null);
  assert.ok(findPath({ floor: 1, x: 16, y: 4 }, { floor: 1, x: 17, y: 4 }, { backdoor: true }));
});

test('path to the current tile is empty', () => {
  assert.deepEqual(findPath({ floor: 1, x: 6, y: 1 }, { floor: 1, x: 6, y: 1 }), []);
});
