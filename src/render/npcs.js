// 學生、老師的繪製：走路的人物參與 y 排序；坐著的學生畫在座位上，頭上有 5 顆愛心。
import { studentArt, teacherArt, visitorArt, HEARTS, HEART_PALETTE, HEART_STEP, heartStateAt } from '../data/npcArt.js';
import { projectedSatisfaction } from '../core/students.js';
import { MAP_W } from '../data/maps.js';
import { npcDrawPos, isMoving } from '../core/npc.js';
import { rowsCanvas } from './spriteCache.js';

const T = 16;
const PLAQUE_W = HEART_STEP * 5 + 2;
const PLAQUE_H = 6;

// id → 學生／老師的對照表；名單換了（新遊戲、讀檔、新生入會）才重建
const byId = { students: null, studentsLen: -1, studentMap: new Map(), teachers: null, teachersLen: -1, teacherMap: new Map() };

function refresh(list, key) {
  if (byId[key] === list && byId[`${key}Len`] === list.length) return;
  const map = byId[key === 'students' ? 'studentMap' : 'teacherMap'];
  map.clear();
  for (const x of list) map.set(x.id, x);
  byId[key] = list;
  byId[`${key}Len`] = list.length;
}

function studentOf(state, id) {
  refresh(state.students, 'students');
  return byId.studentMap.get(id);
}

function artFor(state, npc) {
  if (npc.kind === 'teacher') {
    refresh(state.teachers, 'teachers');
    return teacherArt(byId.teacherMap.get(npc.ref)?.look ?? 0);
  }
  if (npc.kind === 'visitor') return visitorArt(npc.ref, npc.variant ?? 0);
  return studentArt(studentOf(state, npc.ref).look);
}

// 坐著：面朝下的座位（書桌在前面）只畫上半身，讓書桌擋住下半身；面朝上的座位畫背面坐在椅子上
function seatedEntity(npc, art) {
  const facingDown = npc.facing === 'down';
  const img = rowsCanvas(facingDown ? art.front : art.back, art.palette);
  // 面朝下：頭＋上半身，書桌（格子下半）在前面；面朝上：背影坐在椅子上，露出頭、上衣和一點褲子
  const showH = facingDown ? 15 : 18;
  const px = npc.x * T;
  const top = facingDown ? npc.y * T - 6 : npc.y * T - 3;
  return {
    kind: 'npc', y: (npc.y + 1) * T, z: 1,
    draw: g => g.drawImage(img, 0, 0, img.width, showH, px, top, img.width, showH),
    headTop: top,
  };
}

function walkingEntity(npc, art, now) {
  const p = npcDrawPos(npc);
  const img = rowsCanvas(npc.facing === 'up' ? art.back : art.front, art.palette);
  const moving = isMoving(npc);
  const bob = moving ? Math.floor(now / 120) % 2 : 0;
  const px = Math.round(p.x * T);
  const feet = Math.round(p.y * T) + T;
  return { kind: 'npc', y: feet, z: 1, draw: g => g.drawImage(img, px, feet - img.height - bob) };
}

// 這一層的 NPC 實體（交給 drawEntities 排序），以及坐著的學生（之後畫愛心用）
export function npcEntities(state, floor, now, out = [], seated = []) {
  for (const npc of state.npcs) {
    if (npc.floor !== floor) continue;
    const art = artFor(state, npc);
    if (npc.mode === 'seated') {
      const e = seatedEntity(npc, art);
      out.push(e);
      seated.push({ npc, headTop: e.headTop });
    } else {
      out.push(walkingEntity(npc, art, now));
    }
  }
  return out;
}

// 坐著的學生頭上：深色底板＋5 顆愛心（每顆 20%，四捨五入到半顆）
export function drawHearts(g, state, seated) {
  for (const { npc, headTop } of seated) {
    const st = studentOf(state, npc.ref);
    if (!st) continue;
    const sat = projectedSatisfaction(state, st); // 包含這堂課累積的變化，事件的效果立刻看得到
    const cx = npc.x * T + T / 2;
    const x0 = Math.max(0, Math.min(MAP_W * T - PLAQUE_W, Math.round(cx - PLAQUE_W / 2)));
    const y0 = headTop - PLAQUE_H - 1;
    g.fillStyle = 'rgba(42, 30, 34, 0.72)';
    g.fillRect(x0, y0, PLAQUE_W, PLAQUE_H);
    for (let i = 0; i < 5; i++) {
      const k = heartStateAt(sat, i);
      g.drawImage(rowsCanvas(HEARTS[k], HEART_PALETTE), x0 + 1 + i * HEART_STEP, y0 + 1);
    }
  }
}
