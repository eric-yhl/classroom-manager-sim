import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyToDir, isInteractKey, createInput } from '../src/input.js';

test('arrow keys and WASD map to directions', () => {
  assert.equal(keyToDir('ArrowUp'), 'up');
  assert.equal(keyToDir('KeyW'), 'up');
  assert.equal(keyToDir('ArrowDown'), 'down');
  assert.equal(keyToDir('KeyS'), 'down');
  assert.equal(keyToDir('ArrowLeft'), 'left');
  assert.equal(keyToDir('KeyA'), 'left');
  assert.equal(keyToDir('ArrowRight'), 'right');
  assert.equal(keyToDir('KeyD'), 'right');
  assert.equal(keyToDir('KeyQ'), null);
});

test('space, E and Enter are interact keys', () => {
  assert.equal(isInteractKey('Space'), true);
  assert.equal(isInteractKey('KeyE'), true);
  assert.equal(isInteractKey('Enter'), true);
  assert.equal(isInteractKey('KeyW'), false);
});

// 用 EventTarget 模擬 window
function fakeKey(target, type, code, repeat = false) {
  const e = new Event(type);
  e.code = code;
  e.repeat = repeat;
  target.dispatchEvent(e);
}

test('currentDir is the most recently pressed held direction', () => {
  const t = new EventTarget();
  const input = createInput(t);
  assert.equal(input.currentDir(), null);
  fakeKey(t, 'keydown', 'KeyW');
  fakeKey(t, 'keydown', 'KeyD');
  assert.equal(input.currentDir(), 'right');
  fakeKey(t, 'keyup', 'KeyD');
  assert.equal(input.currentDir(), 'up');
  fakeKey(t, 'keyup', 'KeyW');
  assert.equal(input.currentDir(), null);
});

test('interact fires once per press, not on key repeat', () => {
  const t = new EventTarget();
  const input = createInput(t);
  let n = 0;
  input.onInteract(() => n++);
  fakeKey(t, 'keydown', 'Space');
  fakeKey(t, 'keydown', 'Space', true);
  assert.equal(n, 1);
});

test('blur clears held keys', () => {
  const t = new EventTarget();
  const input = createInput(t);
  fakeKey(t, 'keydown', 'KeyA');
  t.dispatchEvent(new Event('blur'));
  assert.equal(input.currentDir(), null);
});
