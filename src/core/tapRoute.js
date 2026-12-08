// 純函式：觸控（點地圖）的座標換算與路線規劃。不碰 DOM，可以在 Node 測試。
// - tapToTile：畫面座標 → 邏輯像素與格子
// - classifyTap：點到的是什麼（「！」、人、物件、地板）→ 目標（goal）
// - resolveGoal／planRoute：目標 → 要站的格子、最短路線、最後要面對的方向
// 路線每走一步都重新規劃（NPC 會走動、教室長可能換層），所以 main.js 只要每一步問 planRoute 下一步往哪走。
import { tileAt, tileInfo, MAP_W, MAP_H, ARRIVAL, edgeBlocked } from '../data/maps.js';
import { isWalkable } from './movement.js';
import { findPath } from './pathfind.js';
import { stepLocation, waitingForVisitor } from './eventEngine.js';
import { npcDrawPos } from './npc.js';

const STEPS = [[0, -1, 'up'], [0, 1, 'down'], [-1, 0, 'left'], [1, 0, 'right']];

// 畫面座標（CSS px，跟 getBoundingClientRect 同一套）→ 邏輯像素 lx, ly（地圖左上角是 0,0）與格子 x, y。
// view：{ left, top, cssScale, tilePx, offsetY, mapW, mapH }；left／top 是畫布左上角在畫面上的位置；
// offsetY 是畫布上方的留白（邏輯像素）。點在地圖外回傳 null。
export function tapToTile(clientX, clientY, view) {
  const { left, top, cssScale, tilePx, offsetY = 0, mapW = MAP_W, mapH = MAP_H } = view;
  if (!(cssScale > 0)) return null;
  const lx = (clientX - left) / cssScale;
  const ly = (clientY - top) / cssScale - offsetY;
  const x = Math.floor(lx / tilePx);
  const y = Math.floor(ly / tilePx);
  if (x < 0 || y < 0 || x >= mapW || y >= mapH) return null;
  return { x, y, lx, ly };
}

// 從 a 到相鄰的 b 的方向（不相鄰回傳 null）
export function dirToward(a, b) {
  const s = STEPS.find(([dx, dy]) => a.x + dx === b.x && a.y + dy === b.y);
  return s ? s[2] : null;
}

// 物件（有 id、不能走的格子）：跟點到的格子相連、同一種字元的所有格子（面談桌、影印機一整塊；座位一個一個分開）
export function objectTiles(floor, x, y) {
  const ch = tileAt(floor, x, y);
  const info = tileInfo(ch);
  if (!info.id || info.walk) return [];
  const seen = new Set([`${x},${y}`]);
  const out = [{ floor, x, y }];
  for (let i = 0; i < out.length; i++) {
    for (const [dx, dy] of STEPS) {
      const nx = out[i].x + dx;
      const ny = out[i].y + dy;
      const k = `${nx},${ny}`;
      if (seen.has(k) || tileAt(floor, nx, ny) !== ch) continue;
      seen.add(k);
      out.push({ floor, x: nx, y: ny });
    }
  }
  return out;
}

// 互動要站的格子：目標格的上下左右（可以走、中間沒有牆），面向目標；standOn 的話目標格本身也可以（例如門口）
export function standSpots(floor, targets, { standOn = false } = {}) {
  const spots = [];
  const seen = new Set();
  const add = (x, y, face) => {
    const k = `${x},${y}`;
    if (seen.has(k)) return;
    seen.add(k);
    spots.push({ floor, x, y, face });
  };
  for (const t of targets) {
    if (t.floor !== floor) continue;
    if (standOn && isWalkable(floor, t.x, t.y)) add(t.x, t.y, null);
    for (const [dx, dy] of STEPS) {
      const x = t.x - dx; // 站在目標的反方向，往 (dx, dy) 面對目標
      const y = t.y - dy;
      if (x < 0 || y < 0 || x >= MAP_W || y >= MAP_H) continue;
      if (!isWalkable(floor, x, y) || edgeBlocked(floor, x, y, t.x, t.y)) continue;
      add(x, y, STEPS.find(s => s[0] === dx && s[1] === dy)[2]);
    }
  }
  return spots;
}

// 目標（goal）→ 這一刻的實際位置：
//   { kind: 'walk', floor, x, y }                → { floor, walk: {x,y} }
//   { kind: 'object', floor, x, y }              → { floor, targets }（物件那一整塊）
//   { kind: 'event', instId }                    → 事件目前這一步的地點（只看這一層）
//   { kind: 'npc', npcId }                       → 那個人現在的位置（會動）
// 回傳 { floor, walk?, targets?, standOn? }；目標已經不在了回傳 null
export function resolveGoal(state, goal) {
  if (!goal) return null;
  if (goal.kind === 'walk') return { floor: goal.floor, walk: { x: goal.x, y: goal.y } };
  if (goal.kind === 'object') return { floor: goal.floor, targets: objectTiles(goal.floor, goal.x, goal.y) };
  if (goal.kind === 'npc') {
    const npc = state.npcs.find(n => n.id === goal.npcId);
    if (!npc || npc.hidden || npc.floor !== goal.floor) return null;
    return { floor: npc.floor, targets: [{ floor: npc.floor, x: npc.x, y: npc.y }], standOn: true };
  }
  if (goal.kind === 'event') {
    const inst = state.events.active.find(i => i.id === goal.instId);
    if (!inst) return null;
    const loc = stepLocation(state, inst);
    if (loc.kind === 'npc') {
      if (!loc.npc || loc.floor !== goal.floor) return null;
      // 家長還在走過來：先到他要去的地方（面談桌旁）等
      const t = waitingForVisitor(state, inst) && loc.npc.target?.floor === goal.floor ? loc.npc.target : loc.npc;
      return { floor: goal.floor, targets: [{ floor: goal.floor, x: Math.round(t.x), y: Math.round(t.y) }], standOn: true };
    }
    if (loc.kind === 'seat' || loc.kind === 'tile') {
      const targets = (loc.tiles ?? []).map(t => ({ floor: t.floor ?? 2, x: t.x, y: t.y })).filter(t => t.floor === goal.floor);
      if (!targets.length) return null;
      return { floor: goal.floor, targets, standOn: targets.some(t => isWalkable(t.floor, t.x, t.y)) };
    }
    return null;
  }
  return null;
}

const samePos = (a, b) => a.floor === b.floor && a.x === b.x && a.y === b.y;

// 規劃路線：回傳 { path, face, arrived }；走不到回傳 null。
// path：findPath 的格子（下一步是 path[0]）；face：到了之後要面對的方向（null = 不用轉）。
// 已經在要站的格子上：arrived = true、path = []。
export function planRoute(player, spec) {
  if (!spec) return null;
  if (spec.walk) {
    const goal = { floor: spec.floor, x: spec.walk.x, y: spec.walk.y };
    // 走上樓梯就換層了：人到了另一層也算到了
    if (samePos(player, goal) || (tileAt(spec.floor, goal.x, goal.y) === 'U' && player.floor !== spec.floor)) {
      return { path: [], face: null, arrived: true };
    }
    // 樓梯：走上最近的一格樓梯就好（樓梯中間的格子走不到，踩上任何一格都會換層）→ 找到另一層抵達點的路
    const to = tileAt(spec.floor, goal.x, goal.y) === 'U' ? { floor: spec.floor === 1 ? 2 : 1, ...ARRIVAL[spec.floor === 1 ? 2 : 1] } : goal;
    const path = findPath(player, to);
    return path ? { path, face: null, arrived: path.length === 0 } : null;
  }
  const spots = standSpots(spec.floor, spec.targets ?? [], { standOn: spec.standOn });
  // 已經站在任何一個可以互動的位置：面向目標就好（站在目標上的，例如門口、跟 NPC 同一格，不用轉）
  const here = spots.find(s => samePos(s, player));
  if (here) return { path: [], face: here.face, arrived: true };
  let best = null;
  for (const s of spots) {
    const path = findPath(player, s);
    if (path && (!best || path.length < best.path.length)) best = { path, face: s.face, arrived: false };
  }
  return best;
}

// 這一步要按的方向（path[0] 一定跟教室長相鄰、在同一層：換層發生在踩上樓梯的那一步）
export function nextDir(player, route) {
  const n = route?.path?.[0];
  if (!n || n.floor !== player.floor) return null;
  return dirToward(player, n);
}

// 點到地圖上的什麼東西 → goal。tap：{ x, y, lx, ly }（tapToTile 的結果）。
// 優先順序：自己 → 事件的「！」或地點 → 走動中的人 → 物件 → 可以走的地板。點到牆回傳 null。
// markerAnchor：render/eventMarkers.js 的同名函式（「！」泡泡的位置），不傳就只看地點本身。
export function classifyTap(state, floor, tap, { markerAnchor = null, tilePx = 16 } = {}) {
  if (!tap) return null;
  const p = state.player;
  if (p.floor === floor && p.x === tap.x && p.y === tap.y) return { kind: 'self' };
  // 1. 事件：「！」泡泡（地點上方）或地點本身
  const active = state.events.active.filter(i => !i.ephemeral).sort((a, b) => a.deadlineAbs - b.deadlineAbs);
  for (const inst of active) {
    const loc = stepLocation(state, inst);
    if (loc.floor !== floor || !['seat', 'tile', 'npc'].includes(loc.kind)) continue;
    if (markerAnchor) {
      const a = markerAnchor(loc);
      if (Math.abs(tap.lx - a.cx) <= 9 && tap.ly >= a.bottom - 19 && tap.ly <= a.bottom + 3) return { kind: 'event', instId: inst.id, floor };
    }
    const onSite = loc.kind === 'npc'
      ? loc.npc && Math.round(loc.npc.x) === tap.x && Math.round(loc.npc.y) === tap.y
      : (loc.tiles ?? []).some(t => (t.floor ?? 2) === floor && t.x === tap.x && t.y === tap.y);
    if (onSite) return { kind: 'event', instId: inst.id, floor };
  }
  // 2. 走動中（不是坐著）的人：身體大約佔腳下那一格往上 24px
  for (const npc of state.npcs) {
    if (npc.floor !== floor || npc.hidden || npc.mode === 'seated') continue;
    const d = npcDrawPos(npc);
    const x0 = d.x * tilePx;
    const feet = (d.y + 1) * tilePx;
    if (tap.lx >= x0 && tap.lx < x0 + tilePx && tap.ly >= feet - 24 && tap.ly < feet) return { kind: 'npc', npcId: npc.id, floor };
  }
  // 3. 物件、4. 地板
  const info = tileInfo(tileAt(floor, tap.x, tap.y));
  if (info.id && !info.walk) return { kind: 'object', floor, x: tap.x, y: tap.y };
  if (isWalkable(floor, tap.x, tap.y)) return { kind: 'walk', floor, x: tap.x, y: tap.y };
  return null;
}

// 目標標記要畫在哪一格（邏輯格子）：走路 → 目的地；互動 → 點到的物件／人／事件地點中最近的一格
export function markerTile(state, goal) {
  const spec = resolveGoal(state, goal);
  if (!spec) return null;
  if (spec.walk) return { floor: spec.floor, x: spec.walk.x, y: spec.walk.y };
  if (goal.kind === 'object') return { floor: goal.floor, x: goal.x, y: goal.y };
  const t = spec.targets?.[0];
  return t ? { floor: spec.floor, x: t.x, y: t.y } : null;
}
