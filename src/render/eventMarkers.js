// 事件標記（canvas）：地點上方的「！」泡泡＋縮小中的倒數圓環，會上下脈動；快逾時會閃。
// 以及教室長頭上的忙碌進度條（costMinutes）。
import { stepLocation, nowAbs, defOf, tileTargets } from '../core/eventEngine.js';

const T = 16;
const COLORS = {
  event: { ring: '#ff5a5a', fill: '#fff3d6', mark: '#d6334f', edge: '#4a3428' },
  task: { ring: '#4fb0ff', fill: '#eaf6ff', mark: '#2a6fb0', edge: '#243a52' },
  mission: { ring: '#ffd54a', fill: '#fff8d0', mark: '#d8a018', edge: '#5a4210' }, // 加分任務：金色星星
};

// 泡泡底部最高到這裡：畫布上方只留 8px，第 0 列的物件（面談桌）標記要往下移到物件上，才不會被切掉
export const MIN_BOTTOM = 26; // 泡泡在 11–26px：避開物件標籤（在畫布最上面約 0–10px）

// 標記要畫在哪裡（邏輯像素，泡泡底部中央）
export function markerAnchor(loc) {
  const cx = Math.round((loc.x + 0.5) * T);
  let bottom;
  switch (loc.kind) {
    case 'seat': bottom = loc.y * T - 15; break; // 愛心上方
    case 'npc': bottom = Math.round((loc.y + 1) * T) - 26; break;
    case 'tile': bottom = loc.y * T - 3; break;
    default: bottom = loc.y * T - 10;
  }
  return { cx, bottom: Math.max(MIN_BOTTOM, bottom) };
}

// 5×5 的星星、9×6 的相機（加分任務）
const STAR = ['..s..', '.sss.', 'sssss', '.sss.', 's...s'];
const CAMERA = ['..ooo....', 'ooooooooo', 'oGGoLLoRo', 'oGoLwLoGo', 'oGGoLLoGo', 'ooooooooo'];
const CAM_PAL = { o: '#2d2a33', G: '#9a9ab0', L: '#5ab0ff', w: '#ffffff', R: '#ff5a5a' };

function pixels(g, rows, pal, x, y) {
  for (let r = 0; r < rows.length; r++) {
    for (let c = 0; c < rows[r].length; c++) {
      const col = pal[rows[r][c]];
      if (!col) continue;
      g.fillStyle = col;
      g.fillRect(x + c, y + r, 1, 1);
    }
  }
}

function bubble(g, cx, bottom, c, flash, glyph = 'bang') {
  const w = 11;
  const h = 12;
  const x = cx - Math.floor(w / 2);
  const y = bottom - h - 3;
  g.fillStyle = c.edge;
  g.fillRect(x + 1, y, w - 2, h);
  g.fillRect(x, y + 1, w, h - 2);
  g.fillStyle = flash ? '#ffe066' : c.fill;
  g.fillRect(x + 1, y + 1, w - 2, h - 2);
  // 尾巴
  g.fillStyle = c.edge;
  g.fillRect(cx - 1, y + h, 3, 1);
  g.fillRect(cx, y + h + 1, 1, 2);
  if (glyph === 'star') {
    pixels(g, STAR, { s: c.mark }, cx - 2, y + 3);
    return { x, y, w, h };
  }
  // 「！」
  g.fillStyle = c.mark;
  g.fillRect(cx - 1, y + 2, 3, 5);
  g.fillRect(cx - 1, y + 8, 3, 2);
  return { x, y, w, h };
}

// 小相機（M5 拍照地點）：目前這一張會跳動、比較亮；之後的比較淡
function cameraMarker(g, cx, bottom, current, now) {
  const bob = current ? Math.round(Math.sin(now / 200) * 1.5) : 0;
  const x = cx - 6;
  const y = bottom - 10 + bob;
  g.globalAlpha = current ? 1 : 0.6;
  g.fillStyle = '#5a4210';
  g.fillRect(x, y, 13, 10);
  g.fillStyle = current ? '#fff8d0' : '#e8dcb0';
  g.fillRect(x + 1, y + 1, 11, 8);
  pixels(g, CAMERA, CAM_PAL, x + 2, y + 2);
  g.globalAlpha = 1;
}

// 一個步驟的地點（tile）在這層的位置（跟 stepLocation 一樣取中間）
function tileAnchor(target, floor) {
  const here = tileTargets(target).filter(t => t.floor === floor);
  if (!here.length) return null;
  const x0 = Math.min(...here.map(t => t.x));
  const x1 = Math.max(...here.map(t => t.x));
  const y0 = Math.min(...here.map(t => t.y));
  return markerAnchor({ kind: 'tile', x: (x0 + x1) / 2, y: y0 });
}

function drawMissionMarker(g, state, inst, floor, now, frac) {
  const def = defOf(inst);
  const c = COLORS.mission;
  if (def.photo) {
    const at = def.steps.findIndex(s => s.id === inst.step);
    // 之後的先畫，目前這一個最後畫（在最上面）
    for (let k = def.steps.length - 1; k >= at; k--) {
      const a = tileAnchor(def.steps[k].location.target, floor);
      if (!a) continue;
      cameraMarker(g, a.cx, a.bottom, k === at, now);
      if (k === at) ring(g, a.cx + 0.5, a.bottom - 5, 9, frac, c.ring);
    }
    return;
  }
  const loc = stepLocation(state, inst);
  if (loc.floor !== floor) return;
  const pulse = Math.round(Math.sin(now / 260) * 1.5);
  // 好幾個地點（M1：每位符合的學生）每個都畫一顆星星
  const spots = loc.kind === 'seat' && loc.tiles.length > 1 ? loc.tiles.map(t => ({ kind: 'seat', x: t.x, y: t.y })) : [loc];
  for (const spot of spots) {
    const a = markerAnchor(spot);
    const b = bubble(g, a.cx, a.bottom + pulse, c, false, 'star');
    if (spots.length === 1) ring(g, a.cx + 0.5, b.y + b.h / 2, 9, frac, c.ring);
  }
}

// 倒數圓環：剩下的比例（順時針，從 12 點方向開始縮小）
function ring(g, cx, cy, r, frac, color) {
  g.lineWidth = 2;
  g.strokeStyle = 'rgba(30, 20, 30, 0.55)';
  g.beginPath();
  g.arc(cx, cy, r, 0, Math.PI * 2);
  g.stroke();
  if (frac <= 0) return;
  g.strokeStyle = color;
  g.beginPath();
  g.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
  g.stroke();
}

export function drawEventMarkers(g, state, floor, now) {
  const t = nowAbs(state);
  for (const inst of state.events.active) {
    if (inst.ephemeral) continue;
    if (inst.kind === 'mission') {
      const total = Math.max(1, inst.deadlineAbs - inst.startedAbs);
      drawMissionMarker(g, state, inst, floor, now, Math.max(0, Math.min(1, (inst.deadlineAbs - t) / total)));
      continue;
    }
    const loc = stepLocation(state, inst);
    if (loc.floor !== floor || loc.kind === 'global') continue;
    const total = Math.max(1, inst.deadlineAbs - inst.startedAbs);
    const frac = Math.max(0, Math.min(1, (inst.deadlineAbs - t) / total));
    const c = COLORS[inst.kind] ?? COLORS.event;
    const urgent = frac < 0.25;
    const pulse = Math.round(Math.sin(now / (urgent ? 110 : 220)) * 1.5);
    const a = markerAnchor(loc);
    const flash = urgent && Math.floor(now / 250) % 2 === 0;
    const b = bubble(g, a.cx, a.bottom + pulse, c, flash);
    ring(g, a.cx + 0.5, b.y + b.h / 2, 9, frac, urgent ? '#ffde59' : c.ring);
  }
}

// 教室長頭上的忙碌進度條
export function drawBusyBar(g, state, px, top) {
  const p = state.player;
  if (p.busyUntil == null || state.clock.minute >= p.busyUntil) return;
  const total = Math.max(0.01, p.busyUntil - p.busyFrom);
  const k = Math.max(0, Math.min(1, (state.clock.minute - p.busyFrom) / total));
  const w = 18;
  const x = Math.round(px + 8 - w / 2);
  const y = top - 6;
  g.fillStyle = '#2a1e22';
  g.fillRect(x - 1, y - 1, w + 2, 5);
  g.fillStyle = '#5a4a50';
  g.fillRect(x, y, w, 3);
  g.fillStyle = '#7dff9a';
  g.fillRect(x, y, Math.round(w * k), 3);
}

// 提著的垃圾袋（倒垃圾，§8）：1 袋在右手、2 袋左右手各一
const BAG = [
  '..k.k..',
  '...k...',
  '.ggggg.',
  'gggGggg',
  'ggggggg',
  'gGggggg',
  'ggggggg',
  '.ggggg.',
];
const BAG_PAL = { k: '#e8d6a0', g: '#2f2f3a', G: '#6a6a7e' };

// 手上拿的道具（步驟的 carry）：手電筒、殺蟲劑、馬桶吸盤、點心盒
const ITEMS = {
  flashlight: ['...yy', '..oyy', 'oooo.', 'oggo.', 'oggo.', 'oggo.', 'oooo.'],
  spray: ['.rr..', '.oo..', 'owwo.', 'orro.', 'owwo.', 'orro.', 'oooo.'],
  plunger: ['..j..', '..j..', '..j..', '..j..', 'rrrrr', 'rRRRr', '.....'],
  snacks: ['..y..', 'ppypp', 'ppypp', 'yyyyy', 'ppypp', 'ppypp', 'ooooo'],
};
const ITEM_PAL = { y: '#ffe066', o: '#2d2a33', g: '#9a9ab0', r: '#d6334f', w: '#ffffff', j: '#8a5a3a', R: '#8a1f2f', p: '#ff8fb1' };

export function drawCarriedItems(g, items, px, feet, bags = 0) {
  items.forEach((name, i) => {
    const rows = ITEMS[name];
    if (!rows) return;
    // 右手（垃圾袋在右手時改到左手）
    const x = bags > 0 || i > 0 ? px - 3 : px + 12;
    const y = feet - 12;
    for (let r = 0; r < rows.length; r++) {
      for (let c = 0; c < rows[r].length; c++) {
        const col = ITEM_PAL[rows[r][c]];
        if (!col) continue;
        g.fillStyle = col;
        g.fillRect(x + c, y + r, 1, 1);
      }
    }
  });
}
export function drawCarriedBags(g, n, px, feet) {
  for (let i = 0; i < n; i++) {
    const x = i === 0 ? px + 12 : px - 3;
    const y = feet - 12;
    for (let r = 0; r < BAG.length; r++) {
      for (let c = 0; c < BAG[r].length; c++) {
        const col = BAG_PAL[BAG[r][c]];
        if (!col) continue;
        g.fillStyle = col;
        g.fillRect(x + c, y + r, 1, 1);
      }
    }
  }
}
