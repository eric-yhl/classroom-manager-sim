// 分享成績（core/share.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/core/state.js';
import { finishGame } from '../src/core/goals.js';
import { shareText, GAME_URL, GAME_NAME } from '../src/core/share.js';
import { dailySeed } from '../src/core/daily.js';

function ended({ kind = 'graded', daily = null, mode = 'normal', managerId = 'female' } = {}) {
  const g = createGame({ managerId, seed: daily ? dailySeed(daily) : 7, mode, daily });
  g.goalHistory = [{ week: 1, stars: 3, count: 3, points: 10 }, { week: 2, stars: 2, count: 2, points: 6 }, { week: 3, stars: 2, count: 2, points: 6 }];
  g.withdrawLog = [{ name: 'A' }, { name: 'B' }];
  finishGame(g, kind, kind === 'gameover' ? 'enrolled' : null);
  return g;
}

test('share text: name, difficulty, manager, grade, score, title, stars, withdrawals, URL', () => {
  const g = ended({ mode: 'hard', managerId: 'male' });
  const t = shareText(g);
  const e = g.ending;
  assert.match(t, new RegExp(`^【${GAME_NAME}】`));
  assert.ok(t.includes('困難・男教室長｜撐完 20 個工作天'), t);
  assert.ok(t.includes(`評等 ${e.grade}「`), t);
  assert.ok(t.includes(`總分 ${e.score.total} 分`), t);
  assert.ok(t.includes('頭銜：資深教室長（★7）'), t);
  assert.ok(t.includes('休會 2 人'), t);
  assert.ok(t.endsWith(GAME_URL), t);
  assert.ok(!t.includes('每日挑戰'));
  assert.ok(!/undefined|null|NaN/.test(t), t);
});

test('share text: daily challenge tag and game-over wording', () => {
  const d = shareText(ended({ daily: '2026-12-10' }));
  assert.ok(d.startsWith(`【${GAME_NAME}】📅 每日挑戰 12/10`), d);
  assert.ok(d.includes('今天的題目大家都一樣'), d);
  const o = shareText(ended({ kind: 'gameover' }));
  assert.ok(o.includes('撐到第 1 天就提早結束了'), o);
  assert.ok(o.includes('評等 D「調去顧倉庫」'), o);
});

test('share text without an ending still has the URL; custom URL', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  assert.ok(shareText(g).includes(GAME_URL));
  assert.ok(shareText(ended(), { url: 'https://x.test/' }).endsWith('https://x.test/'));
});
