import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLOORS, MAP_W, MAP_H } from '../src/data/maps.js';
import { SPRITES, ART, BLOCKS } from '../src/data/tileArt.js';
import { components, componentAt, tileLayers, tallObjects, decorPieces } from '../src/core/tileLayout.js';

test('components group connected tiles of the same character', () => {
  const m = componentAt(1, 13, 2);
  assert.equal(m.ch, 'M');
  assert.deepEqual([m.x0, m.y0, m.w, m.h], [12, 0, 3, 4]);
  const k = componentAt(1, 4, 3);
  assert.deepEqual([k.ch, k.x0, k.y0, k.w, k.h], ['K', 4, 3, 7, 1]);
  // 兩個不相連的座位是不同的區塊
  assert.notEqual(componentAt(2, 0, 2), componentAt(2, 2, 2));
  assert.equal(componentAt(1, -1, 0), null);
});

test('every tile on both floors resolves to existing sprites', () => {
  for (const f of [1, 2]) {
    for (let y = 0; y < MAP_H; y++) {
      for (let x = 0; x < MAP_W; x++) {
        const layers = tileLayers(f, x, y);
        assert.ok(layers.length > 0, `${f}:${x},${y}`);
        for (const s of layers) assert.ok(SPRITES[s], `${f}:${x},${y} -> ${s}`);
      }
    }
  }
});

test('block components match the size of their art', () => {
  for (const f of [1, 2]) {
    for (const c of components(f)) {
      const b = BLOCKS[c.ch];
      if (!b) continue;
      assert.deepEqual(ART[b.art], { w: c.w, h: c.h + b.pad }, `${f}: ${c.ch}`);
    }
  }
});

test('walls show a face when the tile below is not a wall', () => {
  assert.deepEqual(tileLayers(1, 10, 0), ['wallTop']);
  assert.deepEqual(tileLayers(1, 10, 2), ['wallFace']);
  assert.deepEqual(tileLayers(1, 15, 6), ['wallTop']); // 下面是門
});

test('seat desks face their partition', () => {
  assert.deepEqual(tileLayers(2, 0, 2), ['floor', 'seatUp']);
  assert.deepEqual(tileLayers(2, 0, 4), ['floor', 'seatDown']);
});

test('non-tall blocks draw their piece; tall blocks only draw floor', () => {
  assert.deepEqual(tileLayers(1, 13, 1), ['floor', 'meetingTable.1.1']);
  assert.deepEqual(tileLayers(1, 4, 3), ['floor']);
});

test('stairs get lighter towards the top of the flight', () => {
  const shade = (f, x, y) => Number(tileLayers(f, x, y)[0].match(/stairs(\d)/)[1]);
  // 1F 往右上樓：右邊比較亮（數字比較小）
  assert.ok(shade(1, 10, 10) < shade(1, 6, 10));
  // 2F 往右下樓：左邊比較亮
  assert.ok(shade(2, 8, 10) < shade(2, 12, 10));
  assert.match(tileLayers(1, 7, 10)[0], /T$/); // 上面是牆：上扶手
});

test('tall objects are listed with their base row', () => {
  const t1 = tallObjects(1).map(o => o.art).sort();
  assert.deepEqual(t1, ['copier', 'counter', 'posterBoard']);
  const counter = tallObjects(1).find(o => o.art === 'counter');
  assert.deepEqual(counter, { art: 'counter', x: 4, y: 2, w: 7, h: 2, baseY: 4 });
  assert.deepEqual(tallObjects(2).map(o => o.art).sort(), ['bookshelf', 'storage']);
});

test('decor pieces expand multi-tile art', () => {
  const pieces = decorPieces(1);
  assert.ok(pieces.some(p => p.x === 16 && p.y === 0 && p.sprite === 'sofa.0.0'));
  assert.ok(pieces.some(p => p.x === 17 && p.y === 0 && p.sprite === 'sofa.0.1'));
  assert.ok(pieces.some(p => p.sprite === 'plant'));
  for (const f of [1, 2]) for (const p of decorPieces(f)) assert.ok(SPRITES[p.sprite], p.sprite);
});

test('2F partitions next to seats are drawn as study-carrel boards, not walls', () => {
  assert.deepEqual(tileLayers(2, 0, 1), ['floor', 'carrelHutch']);
  assert.deepEqual(tileLayers(2, 0, 5), ['floor', 'carrelPanel']);
  // 牆的下面是隔板時，牆要畫牆面
  assert.deepEqual(tileLayers(2, 0, 0), ['wallFace']);
  assert.deepEqual(tileLayers(2, 0, 6), ['wallFace']);
});
