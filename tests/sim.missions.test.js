// 加分任務＋經理查店的壓力模擬（scratchpad/phaseE/stress4.mjs 的縮小版）：機器人隨機處理事件、回應碎碎念、走來走去，
// 隨機的畫面長度、存讀檔、颱風順延（postponeForClosure），檢查不變量；同一個種子不同畫面長度結果完全一樣。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../src/core/state.js';
import * as EE from '../src/core/eventEngine.js';
import * as MI from '../src/core/missions.js';
import * as MV from '../src/core/managerVisit.js';
import * as GO from '../src/core/goals.js';
import * as SV from '../src/core/save.js';
import { createRng, deriveSeed, rand, chance, pick } from '../src/core/rng.js';
import { CONFIG } from '../src/data/config.js';

const problems = new Map();
function report(kind, msg) {
  if (!problems.has(kind)) problems.set(kind, { n: 0, ex: [] });
  const p = problems.get(kind); p.n++; if (p.ex.length < 3) p.ex.push(msg);
}
const mem = () => { const m = new Map(); return { getItem: k => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: k => m.delete(k) }; };
const stats = { missionsDone: 0, missionsFailed: 0, byId: {}, visits: 0, cancelled: 0, postponed: 0, m11Done: 0, comments: {}, rants: 0, clashMoves: 0 };
const profiles = [
  { handleP: 0, missionP: 0, rantP: 0, listenP: 0, moveP: 0 },
  { handleP: 0.4, missionP: 0.3, rantP: 0.7, listenP: 0.5, moveP: 0.05 },
  { handleP: 0.95, missionP: 0.9, rantP: 1, listenP: 1, moveP: 0.02 },
  { handleP: 0.6, missionP: 0.5, rantP: 0.4, listenP: 0.2, moveP: 0.2 },
];

function inv(g, where) {
  const now = EE.nowAbs(g);
  if (g.bonus.missions !== MI.missionBonus(g)) report('bonus-mismatch', `${where} ${g.bonus.missions} vs ${MI.missionBonus(g)}`);
  if (g.bonus.missions < 0 || g.bonus.missions > 10) report('bonus-range', where);
  if (g.bonus.comment < -3 || g.bonus.comment > 3) report('comment-range', where);
  const hist = g.missions.history;
  const regular = hist.filter(h => h.id !== 'M11');
  const days = regular.filter(h => h.replaces == null).map(h => h.day); // 停課補發的任務用同一個發放日的名額
  const expect = [1, 3, 5, 7, 9, 11, 13, 15, 17, 19].filter(d => d <= g.clock.day);
  if (JSON.stringify(days) !== JSON.stringify(expect)) report('issue-days', `${where} ${days}`);
  if (MI.activeMissions(g).filter(h => h.id !== 'M11').length > 1) report('two-active', where);
  for (const h of hist) {
    if (h.status === 'active' && h.deadlineAbs < now - 1e-6 && !g.finished) report('active-past-deadline', `${where} ${h.id}`);
    if (h.status !== 'active' && h.instId && g.events.active.some(i => i.id === h.instId)) report('instance-left-open', `${where} ${h.id}`);
    if (h.status === 'active' && h.instId && !g.events.active.some(i => i.id === h.instId) && !g.finished) report('instance-missing', `${where} ${h.id}`);
    if (h.id === 'M3' && h.bind.startSat >= CONFIG.missions.rescueBelow) report('m3-bad-target', where);
  }
  // 優先不重複：還有沒抽過的永遠符合任務時不應該重複（M2、M4–M9）
  const ALWAYS = ['M2', 'M4', 'M5', 'M6', 'M7', 'M8', 'M9'];
  regular.forEach((h, k) => {
    const before = regular.slice(0, k).map(x => x.id);
    if (before.includes(h.id) && !ALWAYS.every(id => before.includes(id))) report('early-repeat', `${where} ${regular.map(x => x.id)}`);
  });
  const m = g.manager;
  if (!['scheduled', 'visiting', 'left', 'cancelled'].includes(m.status)) report('mgr-status', where);
  if (m.status !== 'cancelled' && (m.day < 6 || m.day > 19)) report('mgr-day-range', `${where} ${m.day}`);
  if (m.status === 'scheduled' && m.day < g.clock.day) report('mgr-missed', where);
  if (m.status === 'visiting') {
    if (m.day !== g.clock.day || g.clock.minute < 900 || g.clock.minute >= 1260) report('mgr-visiting-outside', `${where}`);
    if (!g.npcs.some(n => n.id === 'manager')) report('mgr-npc-missing', where);
    const pos = MV.managerPos(g);
    if (!pos || pos.x < 0 || pos.x > 17 || pos.y < 0 || pos.y > 12) report('mgr-pos', where);
  }
  const m11 = hist.filter(h => h.id === 'M11');
  if (m11.length > 1) report('m11-twice', where);
  if (m.status === 'cancelled' && m11.length) report('m11-after-cancel', where);
  if ((m.status === 'left' || m.status === 'visiting') && m11.length !== 1) report('m11-missing', where);
  if (m.status === 'left' && m11[0]?.status === 'active') report('m11-still-active', where);
  if (m.status === 'left' && g.bonus.comment !== MV.clampComment(m.mood)) report('comment-not-clamped-mood', where);
  if (g.inspection?.status === 'scheduled' && m.status === 'scheduled' && g.inspection.day === m.day) report('inspection-clash', where);
  if (g.inspection && g.inspection.prepDay !== g.inspection.day - 1) report('prepday', where);
  for (const inst of g.events.active) {
    try { EE.stepLocation(g, inst); EE.stepText(g, inst); EE.locationLabel(g, inst); EE.titleOf(g, inst); } catch (e) { report('render-throw', `${where} ${inst.defId} ${e.message}`); }
  }
  try { MI.missionStatus(g); } catch (e) { report('status-throw', `${where} ${e.message}`); }
  const sc = GO.computeScore(g);
  if (sc.total > 113 || sc.missions !== g.bonus.missions || sc.comment !== g.bonus.comment) report('score', `${where} ${JSON.stringify(sc)}`);
}

function bot(g, brng, o) {
  if (MV.rantPrompt(g) && chance(brng, o.rantP)) MV.answerRant(g, chance(brng, o.listenP) ? 'listen' : 'excuse');
  for (const inst of [...g.events.active].sort((a, b) => a.deadlineAbs - b.deadlineAbs)) {
    if (EE.isBusy(g) || !g.events.active.includes(inst)) continue;
    if (EE.waitingForVisitor?.(g, inst)) continue;
    if (!chance(brng, inst.kind === 'mission' ? o.missionP : o.handleP)) continue;
    const cs = EE.availableChoices(g, inst);
    if (!cs.length) continue;
    const r = EE.choose(g, inst.id, pick(brng, cs).index);
    if (!r.ok) report('choose-failed', `${inst.defId} ${r.reason}`);
  }
  // 偶爾玩家自己走到別的地方（經理要追過去）
  if (chance(brng, o.moveP)) {
    const spots = [{ floor: 1, x: 6, y: 1 }, { floor: 1, x: 5, y: 8 }, { floor: 2, x: 9, y: 7 }, { floor: 2, x: 3, y: 3 }];
    Object.assign(g.player, pick(brng, spots));
  }
}

function play(seed, o) {
  const store = mem();
  let g = S.createGame({ managerId: seed % 2 ? 'male' : 'female', seed });
  const brng = createRng(deriveSeed(o.botSeed ?? seed, 'bot'));
  const srng = createRng(deriveSeed(seed, 'saver'));
  const trng = createRng(deriveSeed(seed, 'typhoon'));
  const trace = [];
  let steps = 0;
  const reload = where => {
    SV.saveGame(store, g);
    const txt = S.serialize(g);
    const r = SV.loadGame(store);
    if (g.finished) return;
    if (r.error) { report('load-error', `${where} ${r.error}`); return; }
    if (S.serialize(r.state) !== txt) report('roundtrip-diff', where);
    g = r.state;
  };
  const startDay = g.manager.day;
  while (!g.finished) {
    while (!g.clock.ended && !g.finished) {
      const where = () => `seed${seed} d${g.clock.day} ${Math.floor(g.clock.minute)}`;
      const opts = {
        speed: o.speed,
        onCheckpoint: (s, minute) => {
          bot(s, brng, o);
          // 颱風（Phase F 的 A7）：20:00 有時候宣布「明天停課」→ 經理順延
          if (minute === 1200 && o.typhoonP && chance(trng, o.typhoonP) && s.clock.day < 20) {
            const before = s.manager.day;
            const insBefore = s.inspection?.day;
            if (MV.postponeForClosure(s, s.clock.day + 1)) {
              stats.postponed++;
              if (s.inspection && insBefore !== s.inspection.day) stats.clashMoves++;
              if (s.manager.status === 'scheduled' && s.manager.day <= before) report('postpone-not-later', where());
            }
            (s.closedDays ??= []).push(s.clock.day + 1);
          }
          inv(s, where());
        },
      };
      S.stepGame(g, o.det ? o.frameMs : o.frameMs * (0.3 + rand(srng)), opts);
      if (!o.det && o.saveP && chance(srng, o.saveP)) reload(where() + ' mid');
      if (++steps > 3e6) throw new Error('stuck');
    }
    inv(g, `seed${seed} d${g.clock.day} END`);
    trace.push(JSON.stringify([g.clock.day, g.missions, g.manager, g.bonus, g.students.map(s => s.satisfaction)]));
    if (g.finished) break;
    S.advanceDay(g);
    if (o.reloadEnd) reload(`seed${seed} d${g.clock.day} start`);
  }
  trace.push(JSON.stringify(g.ending));
  for (const h of g.missions.history) {
    if (h.status === 'done') stats.missionsDone++; else if (h.status === 'failed') stats.missionsFailed++;
    const k = stats.byId[h.id] ??= { done: 0, failed: 0, active: 0 };
    k[h.status]++;
  }
  if (g.manager.status === 'left') { stats.visits++; stats.comments[g.manager.comment] = (stats.comments[g.manager.comment] ?? 0) + 1; stats.rants += g.manager.rants; }
  if (g.manager.status === 'cancelled') stats.cancelled++;
  if (g.missions.history.find(h => h.id === 'M11')?.status === 'done') stats.m11Done++;
  if (g.ending.kind === 'graded' && g.manager.status === 'scheduled') report('never-visited', `seed${seed} planned ${startDay} now ${g.manager.day}`);
  return { g, trace };
}


test('missions + manager stress: random frames, save/load, postponements keep every invariant', t => {
  problems.clear();
  for (let i = 0; i < 8; i++) {
    const seed = 5000 + i * 7919;
    play(seed, { ...profiles[i % profiles.length], frameMs: 250, speed: 40, saveP: 0.003, reloadEnd: true, typhoonP: 0.08 });
  }
  t.diagnostic(JSON.stringify(stats));
  assert.deepEqual([...problems.entries()].map(([k, v]) => `${k} x${v.n}: ${v.ex.join(' | ')}`), []);
});

test('missions + manager: identical results at 60, 30 and 4 fps (same bot)', () => {
  problems.clear();
  for (let i = 0; i < 2; i++) {
    const seed = 9100 + i * 31;
    const prof = { ...profiles[i + 2], speed: 30, det: true, typhoonP: 0.1 };
    const a = play(seed, { ...prof, frameMs: 1000 / 60 }).trace;
    assert.deepEqual(play(seed, { ...prof, frameMs: 1000 / 30 }).trace, a);
    assert.deepEqual(play(seed, { ...prof, frameMs: 250 }).trace, a);
  }
  assert.deepEqual([...problems.keys()], []);
});
