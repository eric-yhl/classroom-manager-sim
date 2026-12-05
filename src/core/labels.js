// 純函式：物件區域的名稱標籤（位置以「格」為單位）。
import { TILES, seatAt } from '../data/maps.js';
import { BLOCKS } from '../data/tileArt.js';
import { components, componentAt } from './tileLayout.js';
import { interactTarget } from './movement.js';

const NO_LABEL = new Set(['.', '#', ' ']);

function textFor(floor, c) {
  if (c.ch === 'S') return `座位${seatAt(c.x0, c.y0).num}`;
  if (c.ch === 'U') return floor === 1 ? '樓梯 ▲2F' : '樓梯 ▼1F';
  return TILES[c.ch].name;
}

function toLabel(floor, c) {
  const raised = BLOCKS[c.ch]?.pad ? 0.5 : 0;
  return {
    key: `${floor}:${c.x0},${c.y0}`,
    text: textFor(floor, c),
    x: c.x0 + c.w / 2,
    y: c.y0 - raised,
  };
}

const labelCache = new Map();

// 每層的標籤只算一次；回傳凍結的陣列，呼叫端不能改
export function floorLabels(floor) {
  let list = labelCache.get(floor);
  if (!list) {
    list = Object.freeze(components(floor)
      .filter(c => !NO_LABEL.has(c.ch) && TILES[c.ch])
      .map(c => Object.freeze(toLabel(floor, c))));
    labelCache.set(floor, list);
  }
  return list;
}

export function labelAt(floor, x, y) {
  const c = componentAt(floor, x, y);
  if (!c || NO_LABEL.has(c.ch) || !TILES[c.ch]) return null;
  return toLabel(floor, c);
}

// 教室長頭頂的位置（格）：人物圖 23px 高、腳在格子底部
const HEAD_ABOVE = 0.5;
// 標籤大約的高度（格），用來判斷會不會蓋到教室長
const LABEL_H = 0.4;

// 面對的物件的標籤。會蓋住教室長的時候（例如站在櫃台上方往下看），移到教室長頭上。
export function focusLabel(player) {
  const t = interactTarget(player);
  if (!t) return null;
  const l = labelAt(player.floor, t.x, t.y);
  if (!l) return null;
  const out = { ...l, text: t.name, focus: true };
  const headY = player.y - HEAD_ABOVE;
  const cx = player.x + 0.5;
  const overlaps = Math.abs(cx - l.x) < 1.5 && l.y > headY && l.y - LABEL_H < player.y + 1;
  if (overlaps) {
    out.x = cx;
    out.y = headY;
  }
  out.y = Math.max(0, out.y);
  return out;
}

let memoKey = '';
let memoList = [];

// 目前要顯示的標籤；輸入沒變時回傳同一個陣列（畫面每一格不用重新配置）
export function visibleLabels(player, showAll) {
  const key = `${player.floor}|${player.x}|${player.y}|${player.facing}|${showAll ? 1 : 0}`;
  if (key === memoKey) return memoList;
  const focused = focusLabel(player);
  const base = showAll ? floorLabels(player.floor) : [];
  const list = focused ? base.filter(l => l.key !== focused.key) : [...base];
  if (focused) list.push(focused);
  memoKey = key;
  memoList = list;
  return list;
}
