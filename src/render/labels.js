// HTML 疊層標籤：文字用瀏覽器字型畫，清楚好讀。
// item：{ key, text, x, y（格）, focus? }；scale：每個邏輯像素是幾個 CSS px
export function createLabelLayer(el, { tilePx = 16, offsetY = 0 } = {}) {
  const nodes = new Map();
  let lastSig = '';
  return {
    update(items, scale) {
      const sig = scale + '|' + items.map(i => `${i.key}:${i.text}:${i.focus ? 1 : 0}`).join(',');
      if (sig === lastSig) return;
      lastSig = sig;
      const seen = new Set();
      for (const it of items) {
        let n = nodes.get(it.key);
        if (!n) {
          n = document.createElement('div');
          n.className = 'lbl';
          el.appendChild(n);
          nodes.set(it.key, n);
        }
        if (n.textContent !== it.text) n.textContent = it.text;
        n.classList.toggle('focus', !!it.focus);
        const left = Math.round(it.x * tilePx * scale);
        const top = Math.round((it.y * tilePx + offsetY) * scale);
        n.style.transform = `translate(${left}px, ${top}px) translate(-50%, calc(-100% - 2px))`;
        seen.add(it.key);
      }
      for (const [k, n] of nodes) {
        if (!seen.has(k)) {
          n.remove();
          nodes.delete(k);
        }
      }
    },
  };
}
