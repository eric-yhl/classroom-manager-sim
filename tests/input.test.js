import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyToDir, isInteractKey, createInput, isControlTarget } from '../src/input.js';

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

test('keys with ctrl/meta/alt modifiers are ignored', () => {
  for (const mod of ['ctrlKey', 'metaKey', 'altKey']) {
    const t = new EventTarget();
    const input = createInput(t);
    let interacted = 0;
    input.onInteract(() => interacted++);
    const move = new Event('keydown');
    move.code = 'KeyW';
    move[mod] = true;
    t.dispatchEvent(move);
    const act = new Event('keydown');
    act.code = 'Space';
    act[mod] = true;
    t.dispatchEvent(act);
    assert.equal(input.currentDir(), null, mod);
    assert.equal(interacted, 0, mod);
  }
});

test('inactive input ignores keys without preventing default, and works once active', () => {
  const t = new EventTarget();
  let active = false;
  const input = createInput(t, { isActive: () => active });
  let interacted = 0;
  input.onInteract(() => interacted++);

  const w = new Event('keydown', { cancelable: true });
  w.code = 'KeyW';
  t.dispatchEvent(w);
  const sp = new Event('keydown', { cancelable: true });
  sp.code = 'Space';
  t.dispatchEvent(sp);
  assert.equal(input.currentDir(), null);
  assert.equal(interacted, 0);
  assert.equal(w.defaultPrevented, false);
  assert.equal(sp.defaultPrevented, false);

  active = true;
  fakeKey(t, 'keydown', 'KeyW');
  assert.equal(input.currentDir(), 'up');
  fakeKey(t, 'keydown', 'Space');
  assert.equal(interacted, 1);
});

test('consumePressed returns a quick tap once', () => {
  const t = new EventTarget();
  const input = createInput(t);
  fakeKey(t, 'keydown', 'KeyA');
  fakeKey(t, 'keyup', 'KeyA');
  assert.equal(input.currentDir(), null);
  assert.equal(input.consumePressed(), 'left');
  assert.equal(input.consumePressed(), null);
});

test('repeat keydown does not set pressed', () => {
  const t = new EventTarget();
  const input = createInput(t);
  fakeKey(t, 'keydown', 'KeyA', true);
  assert.equal(input.consumePressed(), null);
});

test('inactive input does not set pressed; blur clears it', () => {
  const t = new EventTarget();
  let active = false;
  const input = createInput(t, { isActive: () => active });
  fakeKey(t, 'keydown', 'KeyA');
  assert.equal(input.consumePressed(), null);
  active = true;
  fakeKey(t, 'keydown', 'KeyA');
  t.dispatchEvent(new Event('blur'));
  assert.equal(input.consumePressed(), null);
});

test('L toggles labels once per press', async () => {
  const { isToggleLabelsKey } = await import('../src/input.js');
  assert.equal(isToggleLabelsKey('KeyL'), true);
  assert.equal(isToggleLabelsKey('KeyE'), false);
  const t = new EventTarget();
  const input = createInput(t);
  let n = 0;
  input.onToggleLabels(() => n++);
  fakeKey(t, 'keydown', 'KeyL');
  fakeKey(t, 'keydown', 'KeyL', true);
  assert.equal(n, 1);
});

test('L does nothing while inactive', () => {
  const t = new EventTarget();
  const input = createInput(t, { isActive: () => false });
  let n = 0;
  input.onToggleLabels(() => n++);
  fakeKey(t, 'keydown', 'KeyL');
  assert.equal(n, 0);
});

test('capture takes keys first (dialog open): no movement, no interact, held keys cleared', () => {
  const t = new EventTarget();
  const input = createInput(t);
  let interacts = 0;
  input.onInteract(() => { interacts++; });
  fakeKey(t, 'keydown', 'ArrowLeft');
  assert.equal(input.currentDir(), 'left');
  const seen = [];
  input.setCapture(e => { seen.push(e.code); return true; });
  fakeKey(t, 'keydown', 'ArrowDown');
  fakeKey(t, 'keydown', 'Space');
  assert.deepEqual(seen, ['ArrowDown', 'Space']);
  assert.equal(input.currentDir(), null);
  assert.equal(input.consumePressed(), null);
  assert.equal(interacts, 0);
  input.setCapture(e => e.code === 'Digit1'); // 只吃部分按鍵
  fakeKey(t, 'keydown', 'Space');
  assert.equal(interacts, 1);
  input.setCapture(null);
  fakeKey(t, 'keydown', 'ArrowUp');
  assert.equal(input.currentDir(), 'up');
});

// 事件的 target 是頁面上的按鈕（例如結局畫面的「再玩一次」）：不能吃掉空白鍵／Enter，讓瀏覽器按下按鈕
function keyOn(t, code, tagName) {
  const e = new Event('keydown', { cancelable: true });
  e.code = code;
  Object.defineProperty(e, 'target', { value: { tagName } });
  t.dispatchEvent(e);
  return e;
}

test('interact keys on a focused button/input are left to the browser (not swallowed, no interact)', () => {
  const t = new EventTarget();
  const input = createInput(t);
  let interacted = 0;
  input.onInteract(() => interacted++);
  for (const tag of ['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'A']) {
    for (const code of ['Space', 'Enter', 'KeyE']) {
      const e = keyOn(t, code, tag);
      assert.equal(e.defaultPrevented, false, `${tag} ${code}`);
    }
  }
  assert.equal(interacted, 0);
  const e = keyOn(t, 'Space', 'CANVAS');
  assert.equal(e.defaultPrevented, true);
  assert.equal(interacted, 1);
  // L 在按鈕上也不攔
  let labels = 0;
  input.onToggleLabels(() => labels++);
  keyOn(t, 'KeyL', 'BUTTON');
  assert.equal(labels, 0);
});

test('isControlTarget recognises form controls', () => {
  assert.equal(isControlTarget({ target: { tagName: 'BUTTON' } }), true);
  assert.equal(isControlTarget({ target: { tagName: 'DIV', isContentEditable: true } }), true);
  assert.equal(isControlTarget({ target: { tagName: 'CANVAS' } }), false);
  assert.equal(isControlTarget({ target: null }), false);
});

test('a focused button wins over the dialog capture for Space/Enter', () => {
  const t = new EventTarget();
  const input = createInput(t);
  let captured = 0;
  input.setCapture(() => { captured++; return true; });
  const e = keyOn(t, 'Enter', 'BUTTON');
  assert.equal(captured, 0);
  assert.equal(e.defaultPrevented, false);
  keyOn(t, 'ArrowDown', 'BUTTON');
  assert.equal(captured, 1, 'arrow keys still go to the dialog');
});
