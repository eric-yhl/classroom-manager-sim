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

import { computeLayout } from '../src/core/viewport.js';

const L = (o) => computeLayout({ boxLeft: 0, boxTop: 0, dpr: 1, logicalW: 288, logicalH: 216, ...o });

test('layout fills the measured stage box with the biggest integer device scale', () => {
  const r = L({ boxW: 1256, boxH: 720 });
  assert.equal(r.pixelScale, 3);
  assert.equal(r.canvasW, 864);
  assert.equal(r.canvasH, 648);
  assert.equal(r.cssW, 864);
  assert.equal(r.cssH, 648);
  assert.equal(r.left, (1256 - 864) / 2);
  assert.equal(r.top, 36);
});

test('at DPR 1.5 the scale is computed in device pixels and css size is divided back', () => {
  const r = L({ boxW: 1000, boxH: 700, dpr: 1.5 });
  // 1500x1050 device px → scale 4 (1152x864)
  assert.equal(r.pixelScale, 4);
  assert.equal(r.cssScale, 4 / 1.5);
  assert.equal(r.canvasW, 1152);
  assert.equal(r.cssW, 1152 / 1.5);
});

test('canvas position is snapped to whole device pixels', () => {
  for (const dpr of [1, 1.25, 1.5, 1.75, 2]) {
    for (const boxLeft of [0, 12, 12.4, 7.3]) {
      const r = L({ boxW: 1001.3, boxH: 703.7, dpr, boxLeft, boxTop: 51.15 });
      const ax = (boxLeft + r.left) * dpr;
      const ay = (51.15 + r.top) * dpr;
      assert.ok(Math.abs(ax - Math.round(ax)) < 1e-6, `x dpr ${dpr} left ${boxLeft}: ${ax}`);
      assert.ok(Math.abs(ay - Math.round(ay)) < 1e-6, `y dpr ${dpr}: ${ay}`);
    }
  }
});

test('a box smaller than the map keeps scale 1 and pins the canvas to the top-left', () => {
  const r = L({ boxW: 100, boxH: 100 });
  assert.equal(r.pixelScale, 1);
  assert.equal(r.left, 0);
  assert.equal(r.top, 0);
});

test('computeLayout valign "top": the map sits at the top of the stage (the strip below is for toasts in chip mode)', () => {
  const c = L({ boxW: 800, boxH: 700 });
  const t = L({ boxW: 800, boxH: 700, valign: 'top' });
  assert.equal(t.pixelScale, c.pixelScale);
  assert.equal(t.left, c.left);
  assert.ok(c.top > 0);
  assert.equal(t.top, 0);
});
