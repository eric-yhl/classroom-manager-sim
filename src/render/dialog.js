// 事件對話框（舞台下方、像素風框線）。只負責顯示與滑鼠；鍵盤由 main.js 透過 input.setCapture 轉進來。
// model：{ key, title, text, choices: [{ text, meta?, disabled? }], timer?, kind?, closeText? }
// closeText：右上角「關閉／返回」按鈕的字（觸控沒有 Esc）；沒有就不顯示（例如經理碎碎念）。按了呼叫 onClose。
export function createDialog(root, { onPick, onClose } = {}) {
  const title = root.querySelector('.dlg-title');
  const timer = root.querySelector('.dlg-timer');
  const text = root.querySelector('.dlg-text');
  const list = root.querySelector('.dlg-choices');
  const closeBtn = root.querySelector('.dlg-close');
  closeBtn?.addEventListener('mousedown', e => e.preventDefault()); // 不要搶走焦點
  closeBtn?.addEventListener('click', () => { if (model) onClose?.(model); });
  let model = null;
  let selected = 0;
  let lastKey = null;

  function renderChoices() {
    list.replaceChildren();
    model.choices.forEach((c, i) => {
      const li = document.createElement('li');
      li.className = 'dlg-choice';
      if (c.disabled) li.classList.add('disabled');
      const num = document.createElement('span');
      num.className = 'dlg-num';
      num.textContent = i < 9 ? String(i + 1) : '';
      const label = document.createElement('span');
      label.className = 'dlg-label';
      label.textContent = c.text;
      li.append(num, label);
      if (c.meta) {
        const meta = document.createElement('span');
        meta.className = 'dlg-meta';
        meta.textContent = c.meta;
        li.append(meta);
      }
      li.addEventListener('mouseenter', () => select(i));
      li.addEventListener('mousedown', e => e.preventDefault()); // 不要搶走焦點
      li.addEventListener('click', () => pick(i));
      list.append(li);
    });
    select(Math.min(selected, model.choices.length - 1));
  }

  function select(i) {
    if (!model || !model.choices.length) return;
    selected = (i + model.choices.length) % model.choices.length;
    [...list.children].forEach((li, k) => li.classList.toggle('sel', k === selected));
    list.children[selected]?.scrollIntoView({ block: 'nearest' });
  }

  function pick(i) {
    if (!model) return;
    const c = model.choices[i];
    if (!c || c.disabled) return;
    onPick?.(i, model);
  }

  return {
    get open() { return model !== null; },
    get model() { return model; },
    // 同一個 key 只更新文字（保留選擇），換 key 重新建立
    show(m) {
      const same = m.key === lastKey;
      model = m;
      lastKey = m.key;
      if (!same) selected = 0;
      for (const k of ['task', 'mission', 'rant']) root.classList.toggle(k, m.kind === k);
      title.textContent = m.title;
      text.textContent = m.text;
      timer.textContent = m.timer ?? '';
      if (closeBtn) {
        closeBtn.hidden = !m.closeText;
        closeBtn.textContent = m.closeText ? `✕ ${m.closeText}` : '';
      }
      renderChoices();
      root.hidden = false;
    },
    setTimer(t) {
      if (timer.textContent !== t) timer.textContent = t;
    },
    close() {
      model = null;
      lastKey = null;
      root.hidden = true;
    },
    move(d) { select(selected + d); },
    confirm() { pick(selected); },
    pick,
  };
}
