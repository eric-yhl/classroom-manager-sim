import { MANAGERS } from './data/characters.js';
import { START, MAP_W, MAP_H } from './data/maps.js';
import { CONFIG } from './data/config.js';
import { tryMove, interactTarget, pickMoveDir } from './core/movement.js';
import { computeScale } from './core/viewport.js';
import { floorLabels, labelAt } from './core/labels.js';
import { createInput } from './input.js';
import { drawSprite } from './render/sprites.js';
import { rowsCanvas } from './render/spriteCache.js';
import { drawFloor, floorProps, TILE_PX } from './render/mapRenderer.js';
import { drawEntities } from './render/scene.js';
import { createLabelLayer } from './render/labels.js';

// 頂端留白，讓站在第 0 列的角色頭部不會被切掉
const TOP_MARGIN = 8;
const LOGICAL_W = MAP_W * TILE_PX;
const LOGICAL_H = MAP_H * TILE_PX + TOP_MARGIN;
const PAGE_PAD = 12;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const stageEl = document.querySelector('.stage');
const barEl = document.querySelector('#play .bar');
const labelsBtn = document.getElementById('labels-btn');
const labelLayer = createLabelLayer(document.getElementById('labels'), { tilePx: TILE_PX, offsetY: TOP_MARGIN });

let game = null;
let showAllLabels = false;
let pixelScale = 1; // 每個邏輯像素是幾個裝置像素（整數）
let cssScale = 1;   // 每個邏輯像素是幾個 CSS px
const input = createInput(window, { isActive: () => game !== null });
const floorLabelEl = document.getElementById('floor-label');
const toastEl = document.getElementById('toast');
let lastFloorText = '';
let lastToastText = null;

// 以裝置像素計算最大整數倍；畫布本身就用這個解析度，像素永遠對齊、銳利
function layout() {
  const dpr = window.devicePixelRatio || 1;
  const availW = window.innerWidth - PAGE_PAD * 2;
  const availH = window.innerHeight - PAGE_PAD * 2 - barEl.offsetHeight - 8;
  pixelScale = computeScale(Math.floor(availW * dpr), Math.floor(availH * dpr), LOGICAL_W, LOGICAL_H);
  cssScale = pixelScale / dpr;
  canvas.width = LOGICAL_W * pixelScale;
  canvas.height = LOGICAL_H * pixelScale;
  const w = `${LOGICAL_W * cssScale}px`;
  canvas.style.width = w;
  canvas.style.height = `${LOGICAL_H * cssScale}px`;
  stageEl.style.width = w;
  barEl.style.width = w;
}
window.addEventListener('resize', () => { if (game) layout(); });

function setupSelect() {
  for (const [id, m] of Object.entries(MANAGERS)) {
    const btn = document.getElementById(`pick-${id}`);
    drawSprite(btn.querySelector('canvas').getContext('2d'), m.sprite, m.palette, 0, 0);
    btn.querySelector('strong').textContent = `${m.name}｜${m.type}`;
    const ul = btn.querySelector('ul');
    for (const perk of m.perks) {
      const li = document.createElement('li');
      li.textContent = perk;
      ul.appendChild(li);
    }
    const flaw = document.createElement('li');
    flaw.className = 'flaw';
    flaw.textContent = m.flaw;
    ul.appendChild(flaw);
    btn.addEventListener('click', () => start(id));
  }
}

function start(id) {
  game = {
    manager: MANAGERS[id],
    player: { ...START, facing: 'down' },
    anim: null,
    toast: null,
    stairLock: null,
  };
  document.getElementById('select').hidden = true;
  document.getElementById('play').hidden = false;
  layout();
}

function toggleLabels() {
  showAllLabels = !showAllLabels;
  labelsBtn.setAttribute('aria-pressed', String(showAllLabels));
}
input.onToggleLabels(toggleLabels);
labelsBtn.addEventListener('click', () => {
  toggleLabels();
  labelsBtn.blur(); // 不然之後按空白鍵會再按到這個按鈕
});

input.onInteract(() => {
  if (!game) return;
  const t = interactTarget(game.player);
  game.toast = {
    text: t ? `${t.name}（${t.floor}F）` : '這裡沒有東西',
    until: performance.now() + 1500,
  };
});

function update(now) {
  if (!game) return;
  if (game.anim && now >= game.anim.end) game.anim = null;
  if (game.anim) return;
  const pressed = input.consumePressed();
  const pick = pickMoveDir({ held: input.currentDir(), pressed, stairLock: game.stairLock });
  game.stairLock = pick.stairLock;
  const dir = pick.dir;
  if (!dir) return;
  const before = game.player;
  const after = tryMove(before, dir);
  game.player = after;
  const sameFloorMove = after.floor === before.floor && (after.x !== before.x || after.y !== before.y);
  const floorChanged = after.floor !== before.floor;
  if (floorChanged) game.stairLock = dir;
  if (sameFloorMove || floorChanged) {
    const dur = 1000 / (CONFIG.walkTilesPerSecond * game.manager.traits.speedMult);
    // 換層時不做補間，只等同樣的時間，避免按住方向鍵時連續換層
    game.anim = {
      fromX: sameFloorMove ? before.x : after.x,
      fromY: sameFloorMove ? before.y : after.y,
      start: now,
      end: now + dur,
    };
  }
}

function playerEntity(now) {
  const p = game.player;
  const m = game.manager;
  let x = p.x;
  let y = p.y;
  if (game.anim) {
    const k = Math.min(1, (now - game.anim.start) / (game.anim.end - game.anim.start));
    x = game.anim.fromX + (p.x - game.anim.fromX) * k;
    y = game.anim.fromY + (p.y - game.anim.fromY) * k;
  }
  const bob = game.anim ? Math.floor(now / 100) % 2 : 0;
  const px = Math.round(x * TILE_PX);
  const feet = Math.round(y * TILE_PX) + TILE_PX;
  const img = rowsCanvas(m.sprite, m.palette);
  return { kind: 'player', y: feet, z: 1, draw: g => g.drawImage(img, px, feet - img.height - bob) };
}

function currentLabels() {
  const p = game.player;
  const items = showAllLabels ? floorLabels(p.floor) : [];
  const t = interactTarget(p);
  if (t) {
    const l = labelAt(p.floor, t.x, t.y);
    if (l) {
      const focused = { ...l, text: t.name, focus: true };
      const i = items.findIndex(it => it.key === l.key);
      if (i >= 0) items[i] = focused;
      else items.push(focused);
    }
  }
  return items;
}

function render(now) {
  if (!game) return;
  const p = game.player;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#2a2833';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, TOP_MARGIN * pixelScale);
  ctx.imageSmoothingEnabled = false;
  drawFloor(ctx, p.floor);
  drawEntities(ctx, [...floorProps(p.floor), playerEntity(now)]);

  labelLayer.update(currentLabels(), cssScale);

  const floorText = `${p.floor}F`;
  if (floorText !== lastFloorText) {
    floorLabelEl.textContent = floorText;
    lastFloorText = floorText;
  }
  const toastText = game.toast && now < game.toast.until ? game.toast.text : null;
  if (toastText !== lastToastText) {
    if (toastText === null) {
      toastEl.hidden = true;
    } else {
      toastEl.textContent = toastText;
      toastEl.hidden = false;
    }
    lastToastText = toastText;
  }
}

function frame(now) {
  update(now);
  render(now);
  requestAnimationFrame(frame);
}

setupSelect();
requestAnimationFrame(frame);
