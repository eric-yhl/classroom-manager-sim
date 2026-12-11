// 存檔（§11）：localStorage 包裝、版本、損毀、例外
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advanceDay, serialize, blockingScreen, SAVE_VERSION } from '../src/core/state.js';
import { saveGame, loadGame, savePreview, clearSave, SAVE_KEY } from '../src/core/save.js';
import { runUntil } from './helpers.js';

function memStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); },
    m,
  };
}
const throwing = {
  getItem() { throw new Error('SecurityError'); },
  setItem() { throw new Error('QuotaExceededError'); },
  removeItem() { throw new Error('SecurityError'); },
};

test('save version is 8 (phase G: difficulty, strikes, churn, badges)', () => {
  assert.equal(SAVE_VERSION, 8);
  assert.equal(createGame({ managerId: 'female', seed: 1 }).version, 8);
});

test('save after the summary, load restores the next day at 14:00 with no blocking screen', () => {
  const st = memStorage();
  const g = createGame({ managerId: 'male', seed: 41 });
  runUntil(g, 23 * 60, { speed: 40 });
  advanceDay(g);
  assert.deepEqual(saveGame(st, g), { ok: true });
  const r = loadGame(st);
  assert.ok(r.state);
  assert.equal(serialize(r.state), serialize(g));
  assert.equal(blockingScreen(r.state), null);
  assert.deepEqual(savePreview(st), { day: 2, managerId: 'male', ended: false, mode: 'normal' });
});

test('saves from the removed daily challenge and saves without a story load as normal games', () => {
  const st = memStorage();
  const g = createGame({ managerId: 'female', seed: 5 });
  runUntil(g, 23 * 60, { speed: 40 });
  advanceDay(g);
  const old = JSON.parse(serialize(g));
  old.daily = '2026-12-10'; // 2026-12-10 那一版的每日挑戰
  delete old.story; // 更早的存檔沒有「這局遇到的事」
  st.setItem(SAVE_KEY, JSON.stringify(old));
  const r = loadGame(st);
  assert.ok(r.state, JSON.stringify(r));
  assert.equal('daily' in r.state, false);
  assert.deepEqual(r.state.story, []);
  assert.deepEqual(savePreview(st), { day: 2, managerId: 'female', ended: false, mode: 'normal' });
  runUntil(r.state, 18 * 60, { speed: 40 }); // 接著玩也沒問題
  assert.ok(Array.isArray(r.state.story));
});

test('no save / cleared save', () => {
  const st = memStorage();
  assert.deepEqual(loadGame(st), { error: 'none' });
  assert.deepEqual(savePreview(st), { error: 'none' });
  saveGame(st, createGame({ managerId: 'female', seed: 1 }));
  assert.equal(clearSave(st), true);
  assert.deepEqual(loadGame(st), { error: 'none' });
});

test('old versions and corrupt saves are ignored with an error code', () => {
  const st = memStorage();
  const g = createGame({ managerId: 'female', seed: 2 });
  st.setItem(SAVE_KEY, JSON.stringify({ ...JSON.parse(serialize(g)), version: 4 }));
  assert.deepEqual(loadGame(st), { error: 'version', version: 4 });
  st.setItem(SAVE_KEY, '{"version":8,"clock":');
  assert.deepEqual(loadGame(st), { error: 'corrupt' });
  st.setItem(SAVE_KEY, 'null');
  assert.deepEqual(loadGame(st), { error: 'corrupt' });
  st.setItem(SAVE_KEY, JSON.stringify({ version: 8, clock: { day: 3 } }));
  assert.deepEqual(loadGame(st), { error: 'corrupt' });
  assert.equal(savePreview(st).error, 'corrupt');
});

test('a finished game is not offered for continue', () => {
  const st = memStorage();
  const g = createGame({ managerId: 'female', seed: 2 });
  g.finished = true;
  saveGame(st, g);
  assert.deepEqual(loadGame(st), { error: 'finished' });
});

test('storage that throws (or is missing) never throws out of the save module', () => {
  const g = createGame({ managerId: 'female', seed: 3 });
  assert.equal(saveGame(throwing, g).ok, false);
  assert.deepEqual(loadGame(throwing), { error: 'unavailable' });
  assert.equal(clearSave(throwing), false);
  assert.deepEqual(loadGame(null), { error: 'unavailable' });
  assert.equal(saveGame(null, g).ok, false);
});
