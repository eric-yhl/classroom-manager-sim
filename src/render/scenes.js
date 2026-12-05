// 標題與結局的像素插圖：用既有的地圖小圖（16×16）、教室長／學生／老師／訪客像素圖，再加幾個手畫的小道具。
// 畫在 SCENE_W × SCENE_H 的邏輯像素，再整數倍放大（CSS image-rendering: pixelated）。
import { MANAGERS } from '../data/characters.js';
import { studentArt, teacherArt, visitorArt } from '../data/npcArt.js';
import { rowsCanvas, spriteCanvas } from './spriteCache.js';
import { createRng, rand } from '../core/rng.js';

const T = 16;
export const SCENE_W = 12 * T;
export const SCENE_H = 7 * T;

// 小道具（像素字串）
const PROPS = {
  crown: { rows: ['y.y.y', 'yyyyy', 'yryby', 'yyyyy'], pal: { y: '#f2c14e', r: '#d6334f', b: '#4fb0ff' } },
  envelope: { rows: ['rrrrr', 'ryyyr', 'rrrrr', 'rrrrr', 'rrrrr'], pal: { r: '#d6334f', y: '#f2c14e' } },
  coin: { rows: ['.yy.', 'yYyy', 'yyYy', '.yy.'], pal: { y: '#f2c14e', Y: '#fff3a0' } },
  mug: { rows: ['.....', 'wwww.', 'wbbww', 'wbbw.w', 'wwww.'].map(r => r.padEnd(6, '.')), pal: { w: '#f4efe6', b: '#6b3a22' } },
  sweat: { rows: ['.b.', 'bbb', 'bwb', '.b.'], pal: { b: '#4fb0ff', w: '#d6f0ff' } },
  cloud: { rows: ['..ggg...', '.ggggg.g', 'gggggggg', '.gggggg.'], pal: { g: '#5a5468' } },
  box: { rows: ['bbbbbbbbbb', 'bBBBBBBBBb', 'bBBttBBBBb', 'bBBBBBBBBb', 'bBBBBBBBBb', 'bBBBBBBBBb', 'bbbbbbbbbb'], pal: { b: '#6b4a2a', B: '#b07a45', t: '#e8d6a0' } },
  bulb: { rows: ['.k.', '.k.', 'yyy', 'yYy', '.y.'], pal: { k: '#2a2833', y: '#f2c14e', Y: '#fff3a0' } },
  sign: { rows: ['rrrrrrrrrrrr', 'rwwrwwrwwrwr', 'rrrrrrrrrrrr'], pal: { r: '#d6334f', w: '#fff3d6' } },
};
const prop = (g, name, x, y) => g.drawImage(rowsCanvas(PROPS[name].rows, PROPS[name].pal), x, y);

function tiles(g, name, x0, y0, w, h) {
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) g.drawImage(spriteCanvas(name), x0 + x * T, y0 + y * T);
}
// 多格物件（counter.r.c 之類）
function group(g, name, rows, cols, x0, y0) {
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) g.drawImage(spriteCanvas(`${name}.${r}.${c}`), x0 + c * T, y0 + r * T);
}

function room(g) {
  tiles(g, 'wallFace', 0, 0, 12, 2);
  tiles(g, 'floor', 0, 2 * T, 12, 5);
  g.fillStyle = 'rgba(74,52,40,0.35)';
  g.fillRect(0, 2 * T, SCENE_W, 2);
}

const managerImg = id => rowsCanvas((MANAGERS[id] ?? MANAGERS.female).sprite, (MANAGERS[id] ?? MANAGERS.female).palette);
const person = (g, art, x, feet) => {
  const img = rowsCanvas(art.front, art.palette);
  g.drawImage(img, x, feet - img.height);
};
const KIDS = [
  { gender: 'girl', hair: 1, shirt: 2, skin: 0 }, { gender: 'boy', hair: 0, shirt: 4, skin: 1 },
  { gender: 'boy', hair: 2, shirt: 1, skin: 2 }, { gender: 'girl', hair: 3, shirt: 5, skin: 0 },
];

function confetti(g, seed, n, colors, yMax = SCENE_H) {
  const rng = createRng(seed);
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[i % colors.length];
    g.fillRect(Math.floor(rand(rng) * SCENE_W), Math.floor(rand(rng) * yMax), 2, 2);
  }
}

// grade：S/A/B/C/D；managerId：female/male
export function drawEndingScene(canvas, grade, managerId) {
  canvas.width = SCENE_W;
  canvas.height = SCENE_H;
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.clearRect(0, 0, SCENE_W, SCENE_H);
  const me = managerImg(managerId);
  const feet = 6 * T + 4;
  const cx = SCENE_W / 2 - 8;
  switch (grade) {
    case 'S': {
      room(g);
      g.fillStyle = '#b8323f'; // 紅地毯
      g.fillRect(cx - 8, 2 * T + 2, 32, SCENE_H);
      g.fillStyle = '#f2c14e';
      g.fillRect(cx - 9, 2 * T + 2, 1, SCENE_H);
      g.fillRect(cx + 24, 2 * T + 2, 1, SCENE_H);
      prop(g, 'sign', cx - 6 + 8 - 6, 8);
      g.drawImage(spriteCanvas('plant'), 8, 3 * T);
      g.drawImage(spriteCanvas('plant'), SCENE_W - 24, 3 * T);
      person(g, studentArt(KIDS[0]), cx - 44, feet + 2);
      person(g, teacherArt(1), cx - 26, feet - 6);
      person(g, teacherArt(3), cx + 26, feet - 6);
      person(g, studentArt(KIDS[1]), cx + 44, feet + 2);
      g.drawImage(me, cx, feet - me.height);
      prop(g, 'crown', cx + 5, feet - me.height - 5);
      confetti(g, 7, 70, ['#f2c14e', '#ff8fb1', '#4fb0ff', '#7dff9a', '#ffffff']);
      break;
    }
    case 'A': {
      room(g);
      group(g, 'counter', 2, 7, 2.5 * T, 2 * T);
      g.drawImage(me, cx, feet - me.height);
      // 抱著一疊紅包
      for (let i = 0; i < 4; i++) prop(g, 'envelope', cx + 10 + (i % 2), feet - 12 - i * 3);
      for (let i = 0; i < 3; i++) prop(g, 'envelope', cx - 18 + i * 6, feet - 4 - (i % 2) * 2);
      const rng = createRng(11);
      for (let i = 0; i < 14; i++) prop(g, 'coin', Math.floor(rand(rng) * (SCENE_W - 4)), Math.floor(rand(rng) * (feet - 30)));
      break;
    }
    case 'B': {
      room(g);
      g.drawImage(spriteCanvas('plant'), SCENE_W - 28, 3 * T);
      g.drawImage(spriteCanvas('waterCooler'), 12, 3 * T);
      g.drawImage(me, cx, 4 * T + 2 - me.height + 10);
      group(g, 'counter', 2, 7, 2.5 * T, 4 * T);
      prop(g, 'mug', cx + 26, 4 * T + 1);
      g.fillStyle = 'rgba(255,255,255,0.7)'; // 熱氣
      g.fillRect(cx + 27, 4 * T - 5, 1, 2);
      g.fillRect(cx + 29, 4 * T - 8, 1, 3);
      break;
    }
    case 'C': {
      room(g);
      g.fillStyle = 'rgba(30,24,40,0.25)';
      g.fillRect(0, 0, SCENE_W, SCENE_H);
      group(g, 'meetingTable', 4, 3, cx - 16, 2 * T + 8);
      g.drawImage(me, cx - 36, feet - me.height);
      person(g, visitorArt('inspector', 0), cx + 36, feet);
      prop(g, 'sweat', cx - 22, feet - me.height + 4);
      prop(g, 'cloud', cx - 38, feet - me.height - 9);
      prop(g, 'mug', cx + 4, 3 * T + 6);
      break;
    }
    default: { // D：倉庫
      tiles(g, 'wallFace', 0, 0, 12, 2);
      tiles(g, 'floor', 0, 2 * T, 12, 5);
      group(g, 'storage', 4, 3, 0, 0);
      group(g, 'storage', 4, 3, SCENE_W - 3 * T, 0);
      prop(g, 'box', 3 * T + 4, feet - 7);
      prop(g, 'box', 3 * T + 10, feet - 14);
      prop(g, 'box', SCENE_W - 4 * T - 8, feet - 7);
      g.drawImage(me, cx, feet - me.height);
      g.fillStyle = 'rgba(10,8,16,0.62)';
      g.fillRect(0, 0, SCENE_W, SCENE_H);
      // 燈泡的光
      g.fillStyle = 'rgba(255,230,140,0.16)';
      for (let i = 0; i < 4; i++) {
        const w = 18 + i * 14;
        g.fillRect(cx + 8 - w / 2, 14 + i * 20, w, 20);
      }
      g.fillStyle = '#2a2833';
      g.fillRect(cx + 7, 0, 1, 8);
      prop(g, 'bulb', cx + 6, 8);
      // 蜘蛛網
      g.strokeStyle = 'rgba(220,220,230,0.5)';
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(3 * T, 0); g.lineTo(3 * T + 14, 12);
      g.moveTo(3 * T + 14, 0); g.lineTo(3 * T, 12);
      g.moveTo(3 * T + 7, 0); g.lineTo(3 * T + 7, 12);
      g.stroke();
    }
  }
}

// 標題畫面：補習班門口，兩位教室長和學生
export function drawTitleScene(canvas) {
  canvas.width = SCENE_W;
  canvas.height = SCENE_H;
  const g = canvas.getContext('2d');
  g.imageSmoothingEnabled = false;
  g.fillStyle = '#7fb8d8'; // 天空
  g.fillRect(0, 0, SCENE_W, SCENE_H);
  g.fillStyle = '#ffffff';
  for (const [x, y] of [[14, 8], [150, 14], [96, 4]]) { g.fillRect(x, y, 18, 4); g.fillRect(x + 4, y - 3, 10, 3); }
  // 建築
  g.fillStyle = '#e8d6b8';
  g.fillRect(8, 18, SCENE_W - 16, SCENE_H - 18);
  g.fillStyle = '#b8a080';
  for (let y = 22; y < SCENE_H; y += 6) g.fillRect(8, y, SCENE_W - 16, 1);
  // 招牌
  g.fillStyle = '#d6334f';
  g.fillRect(40, 22, SCENE_W - 80, 14);
  g.fillStyle = '#fff3d6';
  g.fillRect(42, 24, SCENE_W - 84, 10);
  g.fillStyle = '#d6334f';
  for (let i = 0; i < 6; i++) g.fillRect(48 + i * 16, 26, 10, 6); // 招牌上的「字」
  // 窗戶
  for (const x of [20, SCENE_W - 44]) {
    g.fillStyle = '#4a3428'; g.fillRect(x, 42, 24, 20);
    g.fillStyle = '#bfe3f2'; g.fillRect(x + 2, 44, 20, 16);
    g.fillStyle = '#4a3428'; g.fillRect(x + 11, 44, 2, 16);
  }
  // 門口
  group(g, 'entrance', 5, 2, SCENE_W / 2 - 16, SCENE_H - 5 * T + 26);
  g.fillStyle = '#8a8a8a';
  g.fillRect(0, SCENE_H - 6, SCENE_W, 6);
  const f = managerImg('female');
  const m = managerImg('male');
  const feet = SCENE_H - 3;
  g.drawImage(f, SCENE_W / 2 - 46, feet - f.height);
  g.drawImage(m, SCENE_W / 2 + 30, feet - m.height);
  person(g, studentArt(KIDS[2]), 18, feet);
  person(g, studentArt(KIDS[3]), SCENE_W - 34, feet);
  confetti(g, 3, 10, ['#ff8fb1', '#f2c14e'], 16);
}
