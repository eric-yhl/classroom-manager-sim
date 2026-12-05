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
