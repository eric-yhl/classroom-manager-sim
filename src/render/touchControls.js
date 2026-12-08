// 觸控用的畫面按鈕：左下的方向鍵（按住＝按住方向鍵，手指可以滑到別的方向）、右下的 A（＝空白鍵互動）。
// 只在觸控裝置顯示（main.js 的 touch 模式），位置由 main.js 的 layout 決定，永遠在地圖外面。

// 純函式：手指相對方向鍵中心的位移 → 方向（中間一小圈不算，避免手指一放上去就亂走）
export function dpadDir(dx, dy, dead = 10) {
  if (!Number.isFinite(dx) || !Number.isFinite(dy) || Math.hypot(dx, dy) < dead) return null;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'down' : 'up';
}

export function createTouchControls({ dpad, a, onDir, onA }) {
  let pid = null;
  let cur = null;
  const set = d => {
    if (d === cur) return;
    cur = d;
    dpad.dataset.dir = d ?? '';
    onDir?.(d);
  };
  const aim = e => {
    const r = dpad.getBoundingClientRect();
    set(dpadDir(e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width * 0.1));
  };
  dpad.addEventListener('pointerdown', e => {
    e.preventDefault();
    pid = e.pointerId;
    try { dpad.setPointerCapture(pid); } catch { /* 有些瀏覽器不支援 */ }
    aim(e);
  });
  dpad.addEventListener('pointermove', e => { if (e.pointerId === pid) aim(e); });
  const end = e => {
    if (e.pointerId !== pid) return;
    pid = null;
    set(null);
  };
  for (const t of ['pointerup', 'pointercancel', 'lostpointercapture']) dpad.addEventListener(t, end);

  a.addEventListener('pointerdown', e => {
    e.preventDefault(); // 不搶焦點（之後按空白鍵不會又按到這個按鈕）
    a.classList.add('down');
    onA?.();
  });
  for (const t of ['pointerup', 'pointercancel', 'pointerleave']) a.addEventListener(t, () => a.classList.remove('down'));
  // 長按不要跳出選單
  for (const el of [dpad, a]) el.addEventListener('contextmenu', e => e.preventDefault());

  return {
    // 切到背景、打開擋住畫面的頁面：放開方向鍵
    release() { pid = null; set(null); },
  };
}
