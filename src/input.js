const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};

export function keyToDir(code) {
  return KEYMAP[code] ?? null;
}

export function isToggleLabelsKey(code) {
  return code === 'KeyL';
}

export function isInteractKey(code) {
  return code === 'Space' || code === 'KeyE' || code === 'Enter';
}

// 按鍵發生在頁面上的表單元件（按鈕、輸入框）：交給瀏覽器（例如空白鍵按下「再玩一次」），遊戲不處理
const CONTROL_TAGS = new Set(['BUTTON', 'INPUT', 'TEXTAREA', 'SELECT', 'A']);
export function isControlTarget(e) {
  const t = e?.target;
  return !!t && (CONTROL_TAGS.has(t.tagName) || t.isContentEditable === true);
}

// target 預設是 window；測試時傳入 EventTarget
export function createInput(target = globalThis.window, { isActive = () => true } = {}) {
  const held = [];
  const listeners = new Set();
  const labelListeners = new Set();
  let pressed = null;
  let virtual = null; // 畫面上的方向鍵（觸控）：按住的方向，跟按住鍵盤方向鍵一樣
  let capture = null; // 對話框開著時：先交給它（方向鍵改成選選項），回傳 true 表示吃掉這個鍵

  target.addEventListener('keydown', e => {
    if (!isActive() || e.ctrlKey || e.metaKey || e.altKey) return;
    // 焦點在按鈕上：空白鍵／Enter／E、L 都留給瀏覽器（方向鍵照樣走路）
    if (!keyToDir(e.code) && isControlTarget(e)) return;
    if (capture && capture(e)) {
      e.preventDefault?.();
      held.length = 0; // 對話框打開前按住的方向鍵不要繼續走
      pressed = null;
      return;
    }
    const dir = keyToDir(e.code);
    if (dir) {
      e.preventDefault?.();
      if (!held.includes(dir)) held.push(dir);
      if (!e.repeat) pressed = dir;
    } else if (isInteractKey(e.code) && !e.repeat) {
      e.preventDefault?.();
      for (const fn of listeners) fn();
    } else if (isToggleLabelsKey(e.code) && !e.repeat) {
      e.preventDefault?.();
      for (const fn of labelListeners) fn();
    }
  });
  target.addEventListener('keyup', e => {
    const dir = keyToDir(e.code);
    if (!dir) return;
    const i = held.indexOf(dir);
    if (i >= 0) held.splice(i, 1);
  });
  target.addEventListener('blur', () => { held.length = 0; pressed = null; virtual = null; });

  return {
    currentDir: () => held[held.length - 1] ?? virtual,
    // 觸控方向鍵：dir = 'up' 等（按下、滑到別的方向）或 null（放開）。新的方向也算「按了一下」（點一下走一格）
    setVirtualDir: dir => {
      const d = dir ?? null;
      if (d === virtual) return;
      virtual = d;
      if (d && isActive()) pressed = d;
    },
    onInteract: fn => listeners.add(fn),
    onToggleLabels: fn => labelListeners.add(fn),
    consumePressed: () => { const d = pressed; pressed = null; return d; },
    setCapture: fn => { capture = fn; },
  };
}
