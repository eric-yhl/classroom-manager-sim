// 頭上跳出的文字（例如「+2%」）：HTML 元素，CSS 動畫往上飄、淡出後自動移除。純動畫，不存進遊戲狀態。
export function createFloaterLayer(el, { tilePx = 16, offsetY = 0 } = {}) {
  return {
    // x, y：格（文字中心在這一格上方）；scale：每個邏輯像素是幾個 CSS px
    spawn(text, x, y, scale, kind = 'up') {
      const n = document.createElement('div');
      n.className = `floater ${kind}`;
      n.textContent = text;
      n.style.left = `${Math.round((x + 0.5) * tilePx * scale)}px`;
      n.style.top = `${Math.round((y * tilePx + offsetY) * scale)}px`;
      n.addEventListener('animationend', () => n.remove());
      el.appendChild(n);
    },
    clear() {
      el.replaceChildren();
    },
  };
}
