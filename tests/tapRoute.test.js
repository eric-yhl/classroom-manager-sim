// 觸控：點地圖的座標換算、路線規劃（core/tapRoute.js）、方向鍵（render/touchControls.js 的 dpadDir）、
// 觸控版面的 CSS 拉大（computeLayout 的 fractional）、input 的觸控方向鍵
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/core/state.js';
import { spawnEvent, stepLocation, playerMatches } from '../src/core/eventEngine.js';
import { tryMove, interactTarget } from '../src/core/movement.js';
import {
  tapToTile, dirToward, objectTiles, standSpots, resolveGoal, planRoute, nextDir, classifyTap, markerTile,
} from '../src/core/tapRoute.js';
import { markerAnchor } from '../src/render/eventMarkers.js';
import { dpadDir } from '../src/render/touchControls.js';
import { computeLayout } from '../src/core/viewport.js';
import { createInput } from '../src/input.js';
import { ARRIVAL, tileAt } from '../src/data/maps.js';
import { runUntil } from './helpers.js';
import { hm } from '../src/data/config.js';

const T = 16;
const VIEW = { left: 100, top: 50, cssScale: 2, tilePx: T, offsetY: 8 };
// 邏輯像素 → 畫面座標（跟 tapToTile 相反）
const screenAt = (lx, ly, v = VIEW) => [v.left + lx * v.cssScale, v.top + (ly + v.offsetY) * v.cssScale];

// 一直走到路線結束（跟 main.js 的 updatePlayer／routeStep 一樣：每一步重新規劃）；回傳走了幾步
function walk(state, goal, max = 200) {
  for (let i = 0; i < max; i++) {
    const plan = planRoute(state.player, resolveGoal(state, goal));
    assert.ok(plan, `route exists (step ${i})`);
    if (plan.arrived) {
      if (plan.face) state.player = { ...state.player, facing: plan.face };
      return i;
    }
    const dir = nextDir(state.player, plan);
    assert.ok(dir, 'next step is adjacent');
    const before = state.player;
    state.player = tryMove(before, dir);
    assert.notDeepEqual([state.player.floor, state.player.x, state.player.y], [before.floor, before.x, before.y], 'every step moves');
  }
  throw new Error('route did not finish');
}

test('tapToTile maps screen coordinates to tiles (canvas offset, scale, top margin)', () => {
  assert.deepEqual(tapToTile(...screenAt(3 * T + 5, 4 * T + 2), VIEW), { x: 3, y: 4, lx: 53, ly: 66 });
  assert.deepEqual(tapToTile(...screenAt(17 * T + 15.5, 12 * T + 15.5), VIEW).x, 17);
  // 上方留白（頭部）、地圖外 → null
  assert.equal(tapToTile(...screenAt(10, -3), VIEW), null);
  assert.equal(tapToTile(...screenAt(18 * T + 1, 10), VIEW), null);
  assert.equal(tapToTile(VIEW.left - 1, 300, VIEW), null);
  // 非整數倍的 CSS 縮放（手機）
  const v = { left: 0, top: 0, cssScale: 1.3263, tilePx: T, offsetY: 8 };
  assert.deepEqual(tapToTile(...screenAt(7 * T + 8, 11 * T + 8, v), v).y, 11);
  assert.equal(tapToTile(0, 0, { ...VIEW, cssScale: 0 }), null);
});

test('dirToward and nextDir only report adjacent steps', () => {
  assert.equal(dirToward({ x: 2, y: 2 }, { x: 2, y: 1 }), 'up');
  assert.equal(dirToward({ x: 2, y: 2 }, { x: 3, y: 2 }), 'right');
  assert.equal(dirToward({ x: 2, y: 2 }, { x: 4, y: 2 }), null);
  assert.equal(nextDir({ floor: 1, x: 2, y: 2 }, { path: [{ floor: 2, x: 2, y: 3 }] }), null);
  assert.equal(nextDir({ floor: 1, x: 2, y: 2 }, null), null);
});

test('objectTiles: a whole piece of furniture, but every seat on its own', () => {
  const table = objectTiles(1, 13, 1); // 面談桌 M：12–14 × 0–3
  assert.equal(table.length, 12);
  assert.ok(table.every(t => tileAt(1, t.x, t.y) === 'M'));
  assert.equal(objectTiles(2, 0, 2).length, 1); // 座位
  assert.deepEqual(objectTiles(1, 5, 5), []); // 地板不是物件
});

test('standSpots face the target and never stand behind a wall', () => {
  const spots = standSpots(1, [{ floor: 1, x: 9, y: 2 }]); // 1F 電話
  assert.ok(spots.length >= 1);
  for (const s of spots) assert.equal(dirToward(s, { x: 9, y: 2 }), s.face);
  // 2F 廁所的垃圾桶 g：只能從廁所裡面（上面那格）面對它
  const wc = standSpots(2, [{ floor: 2, x: 5, y: 12 }]);
  assert.deepEqual(wc.map(s => [s.x, s.y, s.face]), [[5, 11, 'down']]);
  // standOn：可以走上去的目標（門口）本身也算
  const door = standSpots(1, [{ floor: 1, x: 1, y: 5 }], { standOn: true });
  assert.ok(door.some(s => s.x === 1 && s.y === 5 && s.face === null));
});

test('tap the phone → walk to an adjacent tile, face it; the interaction target is the phone', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  const goal = classifyTap(g, 1, { x: 9, y: 2, lx: 9 * T + 8, ly: 2 * T + 8 });
  assert.deepEqual(goal, { kind: 'object', floor: 1, x: 9, y: 2 });
  const steps = walk(g, goal);
  assert.ok(steps >= 2 && steps <= 4, `short walk from the start (${steps})`);
  assert.equal(interactTarget(g.player)?.id, 'phone');
  // 已經在旁邊：不用走，arrived
  assert.equal(planRoute(g.player, resolveGoal(g, goal)).arrived, true);
});

test('route to the meeting table picks the nearest side of the whole table', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  g.player = { floor: 1, x: 11, y: 5, facing: 'down' };
  walk(g, { kind: 'object', floor: 1, x: 14, y: 0 });
  assert.equal(interactTarget(g.player)?.id, 'meetingTable');
  assert.ok(Math.abs(g.player.x - 11) + Math.abs(g.player.y - 5) <= 2, 'did not walk around to the far side');
});

test('tap the stairs → walk onto them and arrive upstairs (same tryMove as the keyboard)', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  const goal = classifyTap(g, 1, { x: 8, y: 11, lx: 8 * T + 8, ly: 11 * T + 8 });
  assert.equal(goal.kind, 'walk');
  walk(g, goal);
  assert.deepEqual([g.player.floor, g.player.x, g.player.y], [2, ARRIVAL[2].x, ARRIVAL[2].y]);
});

test('walking to a floor tile ends on it; walls and the outside are not targets', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  const goal = classifyTap(g, 1, { x: 3, y: 6, lx: 3 * T + 8, ly: 6 * T + 8 });
  assert.equal(goal.kind, 'walk');
  walk(g, goal);
  assert.deepEqual([g.player.x, g.player.y], [3, 6]);
  assert.equal(classifyTap(g, 1, { x: 10, y: 0, lx: 168, ly: 8 }), null, 'wall');
  assert.equal(classifyTap(g, 1, { x: 0, y: 4, lx: 8, ly: 72 }), null, 'outside');
  assert.deepEqual(classifyTap(g, 1, { x: 3, y: 6, lx: 56, ly: 104 }), { kind: 'self' });
  assert.deepEqual(markerTile(g, { kind: 'walk', floor: 1, x: 5, y: 5 }), { floor: 1, x: 5, y: 5 });
  assert.equal(planRoute(g.player, null), null);
});

test('tap an event (its 「！」 bubble or its seat) → walk next to it and face it: the event matches', () => {
  const g = createGame({ managerId: 'female', seed: 3 });
  g.events.active.length = 0;
  runUntil(g, hm(17), { speed: 4 });
  g.events.active.length = 0;
  const inst = spawnEvent(g, 'S1');
  assert.ok(inst);
  const loc = stepLocation(g, inst);
  assert.equal(loc.kind, 'seat');
  g.player = { floor: 2, x: ARRIVAL[2].x, y: ARRIVAL[2].y, facing: 'up' };
  // 「！」泡泡：在座位上面（地圖上方的格子）
  const a = markerAnchor(loc);
  const tap = { x: Math.floor(a.cx / T), y: Math.floor((a.bottom - 8) / T), lx: a.cx, ly: a.bottom - 8 };
  const goal = classifyTap(g, 2, tap, { markerAnchor });
  assert.deepEqual(goal, { kind: 'event', instId: inst.id, floor: 2 });
  // 點座位本身也是這個事件
  assert.deepEqual(classifyTap(g, 2, { x: loc.x, y: loc.y, lx: loc.x * T + 8, ly: loc.y * T + 8 }), goal);
  walk(g, goal);
  assert.ok(playerMatches(g, inst, g.player), 'standing next to the seat and facing it');
  assert.deepEqual(markerTile(g, goal), { floor: 2, x: loc.x, y: loc.y });
});

test('tap a walking NPC → stand next to them and face them; a gone NPC ends the route', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  const npc = g.npcs.find(n => n.floor === 1 && n.mode !== 'seated' && !n.hidden);
  assert.ok(npc, 'someone on 1F');
  npc.path = [];
  const tap = { x: npc.x, y: npc.y, lx: npc.x * T + 8, ly: npc.y * T + 10 };
  const goal = classifyTap(g, 1, tap);
  assert.equal(goal.kind, 'npc');
  assert.equal(goal.npcId, npc.id);
  walk(g, goal);
  const f = { x: g.player.x + ({ left: -1, right: 1 }[g.player.facing] ?? 0), y: g.player.y + ({ up: -1, down: 1 }[g.player.facing] ?? 0) };
  assert.ok((f.x === npc.x && f.y === npc.y) || (g.player.x === npc.x && g.player.y === npc.y), 'facing the NPC');
  npc.floor = 2;
  assert.equal(resolveGoal(g, goal), null, 'NPC went upstairs');
});

test('dpadDir: dead zone in the middle, dominant axis wins', () => {
  assert.equal(dpadDir(0, 0), null);
  assert.equal(dpadDir(5, 5, 10), null);
  assert.equal(dpadDir(0, -30), 'up');
  assert.equal(dpadDir(0, 30), 'down');
  assert.equal(dpadDir(-30, 10), 'left');
  assert.equal(dpadDir(30, -29), 'right');
  assert.equal(dpadDir(NaN, 3), null);
});

test('computeLayout fractional: phones stretch the integer canvas to fill, desktops stay integer', () => {
  const base = { boxLeft: 0, boxTop: 0, logicalW: 288, logicalH: 216 };
  // iPhone 寬 382 CSS px、dpr 3：整數倍只有 3（288 px 寬，75%）→ 拉到 382
  const r = computeLayout({ ...base, boxW: 382, boxH: 500, dpr: 3, fractional: true, valign: 'top' });
  assert.equal(r.pixelScale, 3);
  assert.equal(r.canvasW, 864);
  assert.ok(r.cssW > 380 && r.cssW <= 382);
  assert.ok(Math.abs(r.cssW / r.cssH - 288 / 216) < 0.01);
  assert.ok(Math.abs(r.cssScale - r.cssW / 288) < 1e-9);
  assert.equal(Math.round(r.cssW * 3), r.cssW * 3, 'aligned to device pixels');
  // 整數倍已經夠大（≥ 92%）：不拉
  const big = computeLayout({ ...base, boxW: 870, boxH: 660, dpr: 1, fractional: true });
  assert.equal(big.cssW, 864);
  // 沒開 fractional：跟以前一樣
  const plain = computeLayout({ ...base, boxW: 382, boxH: 500, dpr: 3 });
  assert.equal(plain.cssW, 288);
  assert.equal(plain.cssScale, 1);
});

test('input: the touch D-pad acts like holding an arrow key (keyboard still wins while held)', () => {
  const target = new EventTarget();
  const key = (type, code) => { const e = new Event(type); e.code = code; target.dispatchEvent(e); };
  const input = createInput(target);
  input.setVirtualDir('up');
  assert.equal(input.currentDir(), 'up');
  assert.equal(input.consumePressed(), 'up', 'a new D-pad direction counts as a press (tap = one step)');
  assert.equal(input.consumePressed(), null);
  input.setVirtualDir('up');
  assert.equal(input.consumePressed(), null, 'same direction again is not a new press');
  key('keydown', 'ArrowLeft');
  assert.equal(input.currentDir(), 'left');
  key('keyup', 'ArrowLeft');
  assert.equal(input.currentDir(), 'up');
  input.setVirtualDir(null);
  assert.equal(input.currentDir(), null);
  target.dispatchEvent(new Event('blur'));
  assert.equal(input.currentDir(), null);
});
