import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FLOORS, MAP_W, MAP_H } from '../src/data/maps.js';
import { SPRITES, ART, BLOCKS, CHAR_ART, DECOR } from '../src/data/tileArt.js';

test('every map character has art', () => {
  for (const f of [1, 2]) {
    for (const row of FLOORS[f]) {
      for (const ch of row) assert.ok(CHAR_ART[ch], `no art for "${ch}"`);
    }
  }
});

test('every sprite is 16 rows of 16 pixels', () => {
  for (const [name, s] of Object.entries(SPRITES)) {
    assert.equal(s.rows.length, 16, name);
    for (const r of s.rows) assert.equal(r.length, 16, `${name}: "${r}"`);
  }
});

test('every sprite palette covers every non-transparent pixel', () => {
  for (const [name, s] of Object.entries(SPRITES)) {
    for (const r of s.rows) {
      for (const ch of r) {
        if (ch !== '.') assert.match(s.palette[ch] ?? '', /^#[0-9a-f]{6}$/i, `${name}: no colour for "${ch}"`);
      }
    }
  }
});

test('tile sprites referenced by CHAR_ART exist', () => {
  for (const [ch, a] of Object.entries(CHAR_ART)) {
    for (const s of a.sprites ?? []) assert.ok(SPRITES[s], `${ch} -> ${s}`);
  }
});

test('every block art is sliced into pieces', () => {
  for (const [ch, b] of Object.entries(BLOCKS)) {
    const size = ART[b.art];
    assert.ok(size, `${ch}: no art ${b.art}`);
    for (let r = 0; r < size.h; r++) {
      for (let c = 0; c < size.w; c++) assert.ok(SPRITES[`${b.art}.${r}.${c}`], `${b.art}.${r}.${c}`);
    }
  }
});

test('decor is inside the map and refers to existing art', () => {
  for (const f of [1, 2]) {
    for (const d of DECOR[f]) {
      const size = ART[d.art] ?? (SPRITES[d.art] ? { w: 1, h: 1 } : null);
      assert.ok(size, `decor art ${d.art}`);
      assert.ok(d.x >= 0 && d.y >= 0 && d.x + size.w <= MAP_W && d.y + size.h <= MAP_H, `${d.art} out of map`);
    }
  }
});
