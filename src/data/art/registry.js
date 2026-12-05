// 像素圖登錄處：共用調色盤、所有 16×16 sprite、多格圖的大小。
// 各組圖（tiles、furniture1F、furniture2F）import 這裡的 add 來登錄。
import { slice16 } from '../pixelKit.js';

// 溫暖可愛的共用調色盤
export const PAL = {
  o: '#4a3428', // 輪廓
  w: '#ffffff', W: '#fbf3e4', T: '#eadcc3',
  // 地板木頭
  a: '#f0c896', b: '#e3b07a', j: '#c9925f',
  // 家具木頭
  C: '#d9965a', c: '#b8733f', d: '#8a5230', D: '#64391f',
  // 牆
  O: '#6d4b3d', X: '#8a6450', l: '#f6e6c8', L: '#ecd3aa', m: '#c08a64',
  // 灰階
  k: '#2d2a33', h: '#5f6670', g: '#8f98a3', G: '#c3cad1', H: '#e6eaee',
  // 彩色
  r: '#e0604f', R: '#f6998a', y: '#f2c14e', Y: '#ffe6a0',
  e: '#5aa55a', E: '#9bd483', f: '#3d7a46',
  u: '#4c86c6', U: '#a6d6f5', v: '#2f5d91',
  p: '#f59ac1', P: '#c9679a', V: '#8a6fc0',
  // 軟木塞、人行道、磁磚、休息區地毯、沙發
  n: '#d6a56c', N: '#b07f4a',
  Q: '#d3ccc0', q: '#aca293',
  t: '#f7fbfb', i: '#cfe6ec',
  s: '#bcd8a0', S: '#a1c386',
  z: '#e27d4f', Z: '#f6aa78',
  // 樓梯踏板（1 最亮 → 5 最暗）
  1: '#f7e6c8', 2: '#eed6ae', 3: '#e3c495', 4: '#d6b07e', 5: '#c79c68', 6: '#7d5a3c',
};

export const SPRITES = {};
// 多格圖的大小（格數）
export const ART = {};

export function add(name, rows, palette = PAL) {
  const pieces = slice16(rows);
  if (pieces.length === 1 && pieces[0].length === 1) {
    SPRITES[name] = { rows: pieces[0][0], palette };
    return;
  }
  ART[name] = { w: pieces[0].length, h: pieces.length };
  pieces.forEach((line, ty) => line.forEach((p, tx) => {
    SPRITES[`${name}.${ty}.${tx}`] = { rows: p, palette };
  }));
}

