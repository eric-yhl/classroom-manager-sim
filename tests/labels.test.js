import { test } from 'node:test';
import assert from 'node:assert/strict';
import { floorLabels, labelAt } from '../src/core/labels.js';

const texts = f => floorLabels(f).map(l => l.text);

test('1F labels every object area once', () => {
  const t = texts(1);
  for (const name of ['櫃台', '面談桌', '電話', '講師休息區', '休息區的門', '暗門', '門口',
    '海報區', '影印機', '垃圾桶', '樓梯 ▲2F']) {
    assert.equal(t.filter(x => x === name).length, 1, name);
  }
  assert.ok(!t.includes('地板') && !t.includes('牆') && !t.includes('外面'));
});

test('2F labels seats by number plus the other areas', () => {
  const t = texts(2);
  for (let n = 1; n <= 15; n++) assert.ok(t.includes(`座位${n}`), `座位${n}`);
  for (const name of ['廁所', '廁所垃圾桶', '書櫃', '倉庫', '樓梯 ▼1F']) assert.ok(t.includes(name), name);
});

test('labels are anchored at the top centre of their area', () => {
  const m = floorLabels(1).find(l => l.text === '面談桌');
  assert.deepEqual([m.x, m.y], [13.5, 0]);
  // 往上突出的物件，標籤再往上一點
  const k = floorLabels(1).find(l => l.text === '櫃台');
  assert.equal(k.x, 7.5);
  assert.ok(k.y < 3);
});

test('labelAt finds the area containing a tile', () => {
  const l = labelAt(1, 6, 3);
  assert.equal(l.text, '櫃台');
  assert.equal(labelAt(2, 0, 2).text, '座位1');
  assert.equal(labelAt(1, 0, 0), null); // 地板沒有標籤
});

test('label keys are unique per floor', () => {
  for (const f of [1, 2]) {
    const keys = floorLabels(f).map(l => l.key);
    assert.equal(new Set(keys).size, keys.length);
  }
});

import { focusLabel, visibleLabels } from '../src/core/labels.js';

test('floorLabels is cached per floor and cannot be mutated by callers', () => {
  assert.equal(floorLabels(1), floorLabels(1));
  assert.notEqual(floorLabels(1), floorLabels(2));
  assert.ok(Object.isFrozen(floorLabels(1)));
});

test('focused label stays above the target when the player is below it', () => {
  // 站在櫃台下方 (6,4) 面朝上
  const l = focusLabel({ floor: 1, x: 6, y: 4, facing: 'up' });
  assert.equal(l.text, '櫃台');
  assert.ok(l.focus);
  assert.equal(l.y, labelAt(1, 6, 3).y);
});

test('focused label moves above the player when the player stands on top of the target', () => {
  // 站在櫃台上方 (6,2) 面朝下：標籤原本在櫃台頂端，會蓋住教室長的頭
  const l = focusLabel({ floor: 1, x: 6, y: 2, facing: 'down' });
  assert.equal(l.text, '櫃台');
  assert.ok(l.y <= 2 - 0.5, `y=${l.y}`);
  assert.equal(l.x, 6.5); // 水平置中在教室長上方
});

test('focused label never goes above the top of the map', () => {
  // 2F 座位 1 (0,2) 在 (0,3) 面朝上：標籤在座位上方 y=2，不受影響
  const l = focusLabel({ floor: 2, x: 0, y: 3, facing: 'up' });
  assert.equal(l.text, '座位 1');
  assert.ok(l.y >= 0);
  // 1F 面談桌頂端是第 0 列，站在 (11,0) 面朝右：標籤不會小於 0
  const m = focusLabel({ floor: 1, x: 11, y: 0, facing: 'right' });
  assert.ok(m.y >= 0);
});

test('focusLabel is null when facing nothing', () => {
  assert.equal(focusLabel({ floor: 1, x: 6, y: 1, facing: 'up' }), null);
});

test('visibleLabels returns the same array object while nothing changes', () => {
  const p = { floor: 1, x: 6, y: 4, facing: 'up' };
  const a = visibleLabels(p, true);
  const b = visibleLabels({ ...p }, true);
  assert.equal(a, b);
  assert.equal(a.filter(l => l.focus).length, 1);
  assert.equal(a.filter(l => l.text === '櫃台').length, 1);
  assert.notEqual(visibleLabels(p, false), a);
  assert.deepEqual(visibleLabels({ floor: 1, x: 6, y: 1, facing: 'up' }, false), []);
});
