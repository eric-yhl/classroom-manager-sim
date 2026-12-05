import { MANAGERS } from './data/characters.js';
import { START, MAP_W, MAP_H } from './data/maps.js';
import { CONFIG } from './data/config.js';
import { tryMove, interactTarget, pickMoveDir } from './core/movement.js';
import { createInput } from './input.js';
import { drawSprite } from './render/sprites.js';
import { drawFloor, TILE_PX } from './render/mapRenderer.js';

// 頂端留白，讓站在第 0 列的角色頭部不會被切掉
const TOP_MARGIN = 8;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = MAP_W * TILE_PX;
canvas.height = MAP_H * TILE_PX + TOP_MARGIN;

let game = null;
const input = createInput(window, { isActive: () => game !== null });
const floorLabelEl = document.getElementById('floor-label');
const toastEl = document.getElementById('toast');
let lastFloorText = '';
let lastToastText = null;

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
}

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

function render(now) {
  if (!game) return;
  const p = game.player;
  const m = game.manager;
  ctx.fillStyle = '#2a2833';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.save();
  ctx.translate(0, TOP_MARGIN);
  drawFloor(ctx, p.floor);

  let x = p.x;
  let y = p.y;
  if (game.anim) {
    const k = Math.min(1, (now - game.anim.start) / (game.anim.end - game.anim.start));
    x = game.anim.fromX + (p.x - game.anim.fromX) * k;
    y = game.anim.fromY + (p.y - game.anim.fromY) * k;
  }
  const bob = game.anim ? Math.floor(now / 100) % 2 : 0;
  const spriteH = m.sprite.length;
  drawSprite(ctx, m.sprite, m.palette,
    Math.round(x * TILE_PX), Math.round(y * TILE_PX) - (spriteH - TILE_PX) - bob);
  ctx.restore();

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
