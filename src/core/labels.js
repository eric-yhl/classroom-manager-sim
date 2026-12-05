// 純函式：物件區域的名稱標籤（位置以「格」為單位）。
import { TILES, seatAt } from '../data/maps.js';
import { BLOCKS } from '../data/tileArt.js';
import { components, componentAt } from './tileLayout.js';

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

export function floorLabels(floor) {
  return components(floor).filter(c => !NO_LABEL.has(c.ch) && TILES[c.ch]).map(c => toLabel(floor, c));
}

export function labelAt(floor, x, y) {
  const c = componentAt(floor, x, y);
  if (!c || NO_LABEL.has(c.ch) || !TILES[c.ch]) return null;
  return toLabel(floor, c);
}
