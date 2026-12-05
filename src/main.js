import { MANAGERS } from './data/characters.js';
import { MAP_W, MAP_H } from './data/maps.js';
import { CONFIG } from './data/config.js';
import { tryMove, interactTarget, pickMoveDir } from './core/movement.js';
import { computeLayout } from './core/viewport.js';
import { visibleLabels } from './core/labels.js';
import { createGame, stepGame, advanceDay, blockingScreen } from './core/state.js';
import { createInput } from './input.js';
import { drawSprite } from './render/sprites.js';
import { rowsCanvas } from './render/spriteCache.js';
import { drawFloor, floorProps, TILE_PX } from './render/mapRenderer.js';
import { drawEntities } from './render/scene.js';
import { createLabelLayer } from './render/labels.js';
import { npcEntities, drawHearts } from './render/npcs.js';
import { createFloaterLayer } from './render/floaters.js';
import { createHud } from './render/hud.js';

// 頂端留白，讓站在第 0 列的角色頭部不會被切掉
const TOP_MARGIN = 8;
const LOGICAL_W = MAP_W * TILE_PX;
const LOGICAL_H = MAP_H * TILE_PX + TOP_MARGIN;

// 除錯用網址參數：?speed=20 讓遊戲時間快 20 倍（只影響遊戲時鐘與 NPC，不影響教室長走路）；?seed=123 固定亂數種子
const params = new URLSearchParams(location.search);
const SPEED = Math.min(200, Math.max(0.1, Number(params.get('speed')) || 1));
const SEED = Number.parseInt(params.get('seed'), 10) || (Date.now() >>> 0);

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const stageEl = document.querySelector('.stage');
const screenEl = document.querySelector('.screen');
const labelsBtn = document.getElementById('labels-btn');
const labelLayer = createLabelLayer(document.getElementById('labels'), { tilePx: TILE_PX, offsetY: TOP_MARGIN });
const floaters = createFloaterLayer(document.getElementById('floaters'), { tilePx: TILE_PX, offsetY: TOP_MARGIN });
const hud = createHud();
const toastEl = document.getElementById('toast');
if (SPEED !== 1) {
  const badge = document.getElementById('hud-speed');
  badge.textContent = `×${SPEED}`;
  badge.hidden = false;
}

let state = null;   // 遊戲狀態（可序列化，core/state.js）
let manager = null; // 角色資料（含像素圖），不存進狀態
// 只跟畫面有關、不存檔的東西：玩家走路補間、提示、對話框
const ui = { anim: null, toast: null, stairLock: null, modal: null, lastNow: null };
// 會讓遊戲時間暫停的「擋住整個畫面」的頁面。
// 注意：事件的對話框（之後的階段）不可以放進來——設計文件 §3：對話框開啟時時鐘不暫停。
const PAUSING_SCREENS = new Set(['summary', 'final', 'title']);
const DEBUG = params.has('debug');
let showAllLabels = false;
let pixelScale = 1; // 每個邏輯像素是幾個裝置像素（整數）
let cssScale = 1;   // 每個邏輯像素是幾個 CSS px
let screenSize = { w: 0, h: 0 }; // 畫面的 CSS 大小
let lastToastText = null;
const input = createInput(window, { isActive: () => state !== null });

// 以裝置像素計算最大整數倍；畫布本身就用這個解析度，位置也對齊裝置像素，像素永遠銳利
function layout() {
  if (!state) return;
  const box = stageEl.getBoundingClientRect();
  const r = computeLayout({
    boxW: box.width, boxH: box.height, boxLeft: box.left, boxTop: box.top,
    dpr: window.devicePixelRatio || 1, logicalW: LOGICAL_W, logicalH: LOGICAL_H,
  });
  pixelScale = r.pixelScale;
  cssScale = r.cssScale;
  if (screenSize.w !== r.cssW || screenSize.h !== r.cssH) screenSize = { w: r.cssW, h: r.cssH };
  if (canvas.width !== r.canvasW) canvas.width = r.canvasW;
  if (canvas.height !== r.canvasH) canvas.height = r.canvasH;
  canvas.style.width = `${r.cssW}px`;
  canvas.style.height = `${r.cssH}px`;
  screenEl.style.width = `${r.cssW}px`;
  screenEl.style.height = `${r.cssH}px`;
  screenEl.style.left = `${r.left}px`;
  screenEl.style.top = `${r.top}px`;
}
new ResizeObserver(layout).observe(stageEl);
window.addEventListener('resize', layout);
// 縮放瀏覽器或把視窗拖到另一個螢幕時 devicePixelRatio 會變
function watchDpr() {
  const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  mq.addEventListener('change', () => { layout(); watchDpr(); }, { once: true });
}
watchDpr();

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
  manager = MANAGERS[id];
  state = createGame({ managerId: id, seed: SEED });
  document.getElementById('select').hidden = true;
  document.getElementById('play').hidden = false;
  layout();
  openBlockingScreen();
}

// 依狀態打開該顯示的頁面（之後載入存檔時也走這裡：一天結束後存的檔要重新顯示結算）
function openBlockingScreen() {
  const screen = blockingScreen(state);
  ui.modal = screen;
  if (screen === 'summary') hud.showSummary(state);
  else if (screen === 'final') hud.showFinal(state);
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

// 今日結算 → 下一天（第 20 天之後顯示結束畫面）
function continueDay() {
  if (ui.modal !== 'summary') return;
  hud.hideSummary();
  advanceDay(state);
  openBlockingScreen();
  if (ui.modal) return;
  ui.anim = null;
  ui.stairLock = null;
  ui.toast = null;
  floaters.clear();
}
document.getElementById('summary-next').addEventListener('click', e => {
  e.preventDefault();
  continueDay();
});

input.onInteract(() => {
  if (!state) return;
  if (ui.modal === 'summary') {
    continueDay();
    return;
  }
  if (ui.modal) return;
  const t = interactTarget(state.player);
  ui.toast = {
    text: t ? `${t.name}（${t.floor}F）` : '這裡沒有東西',
    until: performance.now() + 1500,
  };
});

function handleEvents(events) {
  for (const e of events) {
    if (e.type === 'satisfaction' && e.floor === state.player.floor) {
      const sign = e.delta >= 0 ? '+' : '';
      floaters.spawn(`${sign}${e.delta}%`, e.x, e.y - 0.6, cssScale, e.delta >= 0 ? 'up' : 'down');
    } else if (e.type === 'dayEnded') {
      ui.anim = null;
      openBlockingScreen();
    } else if (e.type === 'npcStuck' && DEBUG) {
      console.info('[debug] NPC 找不到路，原地等待重試', e.id, e.target);
    }
  }
}

function updatePlayer(now) {
  if (ui.anim && now >= ui.anim.end) ui.anim = null;
  if (ui.anim || ui.modal) return;
  const pressed = input.consumePressed();
  const pick = pickMoveDir({ held: input.currentDir(), pressed, stairLock: ui.stairLock });
  ui.stairLock = pick.stairLock;
  const dir = pick.dir;
  if (!dir) return;
  const before = state.player;
  const after = tryMove(before, dir);
  state.player = after;
  const sameFloorMove = after.floor === before.floor && (after.x !== before.x || after.y !== before.y);
  const floorChanged = after.floor !== before.floor;
  if (floorChanged) {
    ui.stairLock = dir;
    floaters.clear();
  }
  if (sameFloorMove || floorChanged) {
    const dur = 1000 / (CONFIG.walkTilesPerSecond * manager.traits.speedMult);
    // 換層時不做補間，只等同樣的時間，避免按住方向鍵時連續換層
    ui.anim = {
      fromX: sameFloorMove ? before.x : after.x,
      fromY: sameFloorMove ? before.y : after.y,
      start: now,
      end: now + dur,
    };
  }
}

function update(now) {
  if (!state) return;
  const dt = ui.lastNow === null ? 0 : now - ui.lastNow;
  ui.lastNow = now;
  // 只有擋住畫面的頁面（結算、結束、標題）或分頁在背景時，遊戲時間才暫停（單一畫面的時間另有上限）
  if (!PAUSING_SCREENS.has(ui.modal) && !document.hidden) handleEvents(stepGame(state, dt, { speed: SPEED }));
  updatePlayer(now);
}

function playerEntity(now) {
  const p = state.player;
  let x = p.x;
  let y = p.y;
  if (ui.anim) {
    const k = Math.min(1, (now - ui.anim.start) / (ui.anim.end - ui.anim.start));
    x = ui.anim.fromX + (p.x - ui.anim.fromX) * k;
    y = ui.anim.fromY + (p.y - ui.anim.fromY) * k;
  }
  const bob = ui.anim ? Math.floor(now / 100) % 2 : 0;
  const px = Math.round(x * TILE_PX);
  const feet = Math.round(y * TILE_PX) + TILE_PX;
  const img = rowsCanvas(manager.sprite, manager.palette);
  return { kind: 'player', y: feet, z: 2, draw: g => g.drawImage(img, px, feet - img.height - bob) };
}

// 每一格重複使用的陣列，避免一直配置新的
const entities = [];
const seated = [];

function render(now) {
  if (!state) return;
  const p = state.player;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#2a2833';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, TOP_MARGIN * pixelScale);
  ctx.imageSmoothingEnabled = false;
  drawFloor(ctx, p.floor);
  entities.length = 0;
  seated.length = 0;
  for (const e of floorProps(p.floor)) entities.push(e);
  npcEntities(state, p.floor, now, entities, seated);
  entities.push(playerEntity(now));
  drawEntities(ctx, entities);
  drawHearts(ctx, state, seated);

  labelLayer.update(visibleLabels(p, showAllLabels), cssScale, screenSize);
  hud.update(state, p.floor);

  const toastText = ui.toast && now < ui.toast.until ? ui.toast.text : null;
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

// 從背景回來時不要把隱藏期間的時間算進去
document.addEventListener('visibilitychange', () => { ui.lastNow = null; });

// 除錯：?debug=1 時可以從主控台讀遊戲狀態（window.__game.state）
if (DEBUG) window.__game = { get state() { return state; } };

setupSelect();
requestAnimationFrame(frame);
