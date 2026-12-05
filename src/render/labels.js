// HTML 疊層標籤：文字用瀏覽器字型畫，清楚好讀。
// item：{ key, text, x, y（格）, focus? }；錨點是標籤底部中央。
// scale：每個邏輯像素是幾個 CSS px；bounds：畫面的 CSS 大小，標籤不會超出去。
export function createLabelLayer(el, { tilePx = 16, offsetY = 0 } = {}) {
  const nodes = new Map(); // key → { n, text, focus, w, h }
  let lastItems = null;
  let lastSig = '';
  return {
    update(items, scale, bounds) {
      const sig = `${scale}|${bounds.w}|${bounds.h}`;
      if (items === lastItems && sig === lastSig) return;
      lastItems = items;
      lastSig = sig;
      const seen = new Set();
      for (const it of items) {
        let rec = nodes.get(it.key);
        if (!rec) {
          const n = document.createElement('div');
          n.className = 'lbl';
          el.appendChild(n);
          rec = { n, text: null, focus: null, w: 0, h: 0 };
          nodes.set(it.key, rec);
        }
        const focus = !!it.focus;
        if (rec.text !== it.text || rec.focus !== focus) {
          rec.n.textContent = it.text;
          rec.n.classList.toggle('focus', focus);
          rec.text = it.text;
          rec.focus = focus;
          rec.w = rec.n.offsetWidth; // 只有文字改變時才量
          rec.h = rec.n.offsetHeight;
        }
        const cx = it.x * tilePx * scale;
        const bottom = (it.y * tilePx + offsetY) * scale - 2;
        const left = Math.round(Math.min(Math.max(0, cx - rec.w / 2), Math.max(0, bounds.w - rec.w)));
        const top = Math.round(Math.min(Math.max(0, bottom - rec.h), Math.max(0, bounds.h - rec.h)));
        rec.n.style.transform = `translate(${left}px, ${top}px)`;
        seen.add(it.key);
      }
      for (const [k, rec] of nodes) {
        if (!seen.has(k)) {
          rec.n.remove();
          nodes.delete(k);
        }
      }
    },
  };
}
