import { test } from 'node:test';
import assert from 'node:assert/strict';

// 如果任何一張圖不是 16 的倍數（例如 16×17），tileArt.js 載入時就會丟錯，整個遊戲會打不開。
test('tile art module loads: every art image is a multiple of 16 pixels', async () => {
  await assert.doesNotReject(import('../src/data/tileArt.js'));
});

test('all browser-independent game modules load', async () => {
  for (const m of ['../src/core/tileLayout.js', '../src/core/labels.js', '../src/core/viewport.js',
    '../src/core/movement.js', '../src/core/pathfind.js', '../src/render/scene.js', '../src/input.js',
    '../src/data/art/registry.js', '../src/data/art/tiles.js', '../src/data/art/furniture1F.js',
    '../src/data/art/furniture2F.js', '../src/data/npcArt.js', '../src/core/state.js', '../src/core/clock.js',
    '../src/core/students.js', '../src/core/teachers.js', '../src/core/npc.js', '../src/core/rng.js']) {
    await assert.doesNotReject(import(m), m);
  }
});
