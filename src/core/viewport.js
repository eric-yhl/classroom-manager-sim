// 純函式：算出能放進 viewW×viewH 的最大整數放大倍數（至少 1），讓像素保持銳利。
export function computeScale(viewW, viewH, logicalW, logicalH) {
  if (!(logicalW > 0) || !(logicalH > 0)) return 1;
  const k = Math.floor(Math.min(viewW / logicalW, viewH / logicalH));
  return Number.isFinite(k) && k >= 1 ? k : 1;
}

// 對齊到裝置像素：回傳最接近、且「頁面座標 × dpr」是整數的位置（相對於 origin）
function snap(origin, offset, dpr) {
  return Math.round((origin + offset) * dpr) / dpr - origin;
}

// 純函式：依舞台（.stage）實際的大小與位置，算出畫布的解析度、CSS 大小與位置。
// box*：舞台在頁面上的 CSS px；dpr：devicePixelRatio；logical*：遊戲的邏輯解析度。
// valign：'center'（預設）或 'top'（小標籤模式：地圖靠上，下面空出來放提示）。
// fractional（觸控模式）：整數倍放大後地圖只佔得到可用空間的不到 FILL_MIN 時（手機），畫布還是用整數倍的解析度畫，
// 但用 CSS 拉大到填滿（image-rendering: pixelated，邊緣一樣銳利，只是有些像素會寬一個裝置像素）。
export const FILL_MIN = 0.92;
export function computeLayout({ boxW, boxH, boxLeft = 0, boxTop = 0, dpr = 1, logicalW, logicalH, valign = 'center', fractional = false }) {
  const d = dpr > 0 && Number.isFinite(dpr) ? dpr : 1;
  const pixelScale = computeScale(Math.floor(boxW * d), Math.floor(boxH * d), logicalW, logicalH);
  const canvasW = logicalW * pixelScale;
  const canvasH = logicalH * pixelScale;
  let cssW = canvasW / d;
  let cssH = canvasH / d;
  const fit = Math.min(boxW / logicalW, boxH / logicalH);
  if (fractional && fit > 0 && Number.isFinite(fit) && cssW < logicalW * fit * FILL_MIN) {
    // 寬高都對齊裝置像素，比例跟原本一樣（以寬為準）
    cssW = Math.floor(logicalW * fit * d) / d;
    cssH = Math.floor((cssW * logicalH / logicalW) * d) / d;
  }
  let left = snap(boxLeft, Math.max(0, (boxW - cssW) / 2), d);
  let top = snap(boxTop, valign === 'top' ? 0 : Math.max(0, (boxH - cssH) / 2), d);
  if (left < 0) left += 1 / d;
  if (top < 0) top += 1 / d;
  return { pixelScale, cssScale: cssW / logicalW, canvasW, canvasH, cssW, cssH, left, top };
}
