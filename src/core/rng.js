// 可設定種子的亂數產生器（mulberry32）。狀態是 { s: 整數 }，可以直接存進遊戲狀態、序列化。
export function createRng(seed = 1) {
  return { s: seed >>> 0 };
}

// 0 ≤ x < 1
export function rand(r) {
  r.s = (r.s + 0x6d2b79f5) >>> 0;
  let t = r.s;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

// lo..hi（兩端都包含）
export function randInt(r, lo, hi) {
  return lo + Math.floor(rand(r) * (hi - lo + 1));
}

export function pick(r, arr) {
  return arr[Math.floor(rand(r) * arr.length)];
}

// 原地洗牌，回傳同一個陣列
export function shuffle(r, arr) {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(rand(r) * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function chance(r, p) {
  return rand(r) < p;
}
