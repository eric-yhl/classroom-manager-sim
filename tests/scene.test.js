import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawEntities, sortEntities } from '../src/render/scene.js';

test('entities are drawn from top to bottom by their base y', () => {
  const order = [];
  const mk = (name, y, z) => ({ y, z, draw: ctx => order.push([name, ctx]) });
  const ctx = {};
  drawEntities(ctx, [mk('c', 30), mk('a', 10), mk('b', 20)]);
  assert.deepEqual(order.map(o => o[0]), ['a', 'b', 'c']);
  assert.ok(order.every(o => o[1] === ctx));
});

test('ties keep z order, then input order', () => {
  const list = [{ y: 5, z: 1, id: 'p' }, { y: 5, id: 'x' }, { y: 5, id: 'y' }];
  assert.deepEqual(sortEntities(list).map(e => e.id), ['x', 'y', 'p']);
});

test('sorting does not mutate the input', () => {
  const list = [{ y: 2 }, { y: 1 }];
  sortEntities(list);
  assert.equal(list[0].y, 2);
});
