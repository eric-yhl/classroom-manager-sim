// 純函式：算出能放進 viewW×viewH 的最大整數放大倍數（至少 1），讓像素保持銳利。
export function computeScale(viewW, viewH, logicalW, logicalH) {
  if (!(logicalW > 0) || !(logicalH > 0)) return 1;
  const k = Math.floor(Math.min(viewW / logicalW, viewH / logicalH));
  return Number.isFinite(k) && k >= 1 ? k : 1;
}
