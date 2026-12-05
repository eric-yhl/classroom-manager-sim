import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOORS, MAP_W, MAP_H, TILES, SEAT_NUMBERS, ARRIVAL, START,
  tileAt, tileInfo, seats, seatAt,
} from '../src/data/maps.js';

test('each floor is 18x13', () => {
  for (const f of [1, 2]) {
    assert.equal(FLOORS[f].length, MAP_H);
    for (const row of FLOORS[f]) assert.equal(row.length, MAP_W);
  }
});

test('every map character has a legend entry', () => {
  for (const f of [1, 2]) {
    for (const row of FLOORS[f]) {
      for (const ch of row) assert.ok(TILES[ch], `missing legend for "${ch}"`);
    }
  }
});

test('2F has 15 seats numbered 1..15 once each', () => {
  const list = seats();
  assert.equal(list.length, 15);
  assert.deepEqual([...list.map(s => s.num)].sort((a, b) => a - b),
    Array.from({ length: 15 }, (_, i) => i + 1));
  assert.equal(SEAT_NUMBERS.length, 15);
});

test('seat 1 is top-left, seat 9 is bottom-right', () => {
  assert.deepEqual(seatAt(0, 2), { num: 1, x: 0, y: 2 });
  assert.deepEqual(seatAt(17, 4), { num: 9, x: 17, y: 4 });
  assert.equal(seatAt(1, 2), null);
});

test('arrival tiles are walkable floor next to stairs', () => {
  for (const f of [1, 2]) {
    const { x, y } = ARRIVAL[f];
    assert.equal(tileAt(f, x, y), '.');
    const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => tileAt(f, x + dx, y + dy));
    assert.ok(neighbours.includes('U'), `floor ${f} arrival not next to stairs`);
  }
});

test('start tile is walkable floor on 1F', () => {
  assert.equal(START.floor, 1);
  assert.equal(tileAt(1, START.x, START.y), '.');
});

test('tileAt returns outside for out-of-range', () => {
  assert.equal(tileAt(1, -1, 0), ' ');
  assert.equal(tileAt(1, 18, 0), ' ');
  assert.equal(tileAt(1, 0, 13), ' ');
  assert.equal(tileAt(3, 0, 0), ' ');
});

test('tileInfo marks furniture as not walkable with an id', () => {
  assert.equal(tileInfo('P').walk, false);
  assert.equal(tileInfo('P').id, 'phone');
  assert.equal(tileInfo('.').walk, true);
  assert.equal(tileInfo('?').walk, false);
});
