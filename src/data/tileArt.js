// 地圖物件的像素圖（純資料）。所有 sprite 都是 16×16 的「字串列＋調色盤」，'.' 是透明。
// 多格物件先用 pixelKit 畫成一張大圖，再切成 16×16 片，命名為 `${art}.${列}.${欄}`。
// 實際的圖分組放在 src/data/art/ 底下；這裡只負責組合、匯出地圖要用的對照表。
import './art/tiles.js';
import './art/furniture1F.js';
import './art/furniture2F.js';

export { PAL, SPRITES, ART } from './art/registry.js';

// 地圖字元 → 多格物件（pad = 往上多突出的列數，突出的物件會參與 y 排序）
export const BLOCKS = {
  K: { art: 'counter', pad: 1 },
  M: { art: 'meetingTable', pad: 0 },
  A: { art: 'posterBoard', pad: 1 },
  C: { art: 'copier', pad: 1 },
  G: { art: 'recycleBins', pad: 0 },
  B: { art: 'bookshelf', pad: 1 },
  W: { art: 'storage', pad: 1 },
  E: { art: 'entrance', pad: 0 },
};

// 每個地圖字元怎麼畫（給 tileLayout 用，也讓測試確認每個字元都有圖）
export const CHAR_ART = {
  '.': { kind: 'tile', sprites: ['floor'] },
  ' ': { kind: 'tile', sprites: ['outside'] },
  '#': { kind: 'wall' },
  D: { kind: 'tile', sprites: ['doorD'] },
  X: { kind: 'tile', sprites: ['restFloor', 'doorX'] },
  R: { kind: 'tile', sprites: ['restFloor'] },
  T: { kind: 'tile', sprites: ['toiletFloor'] },
  g: { kind: 'tile', sprites: ['toiletFloor', 'smallBin'] },
  P: { kind: 'tile', sprites: ['floor', 'phone'] },
  U: { kind: 'stairs' },
  S: { kind: 'seat' },
  ...Object.fromEntries(Object.keys(BLOCKS).map(ch => [ch, { kind: 'block' }])),
};

// 地圖上的裝飾（畫在地板之上）。art 是多格圖時，(x, y) 是左上角。
export const DECOR = {
  1: [
    { x: 16, y: 0, art: 'sofa' },
    { x: 16, y: 1, art: 'lowTable' },
    { x: 17, y: 6, art: 'waterCooler' },
    { x: 17, y: 7, art: 'plant' },
    { x: 17, y: 2, art: 'plant' },
    { x: 8, y: 10, art: 'arrowUp' },
    { x: 8, y: 11, art: 'arrowUp' },
  ],
  2: [
    { x: 4, y: 12, art: 'toilet' },
    { x: 6, y: 12, art: 'sink' },
    { x: 10, y: 10, art: 'arrowDown' },
    { x: 10, y: 11, art: 'arrowDown' },
  ],
};
