// 分享成績（core/share.js）
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame } from '../src/core/state.js';
import { finishGame } from '../src/core/goals.js';
import { shareText, GAME_URL, GAME_NAME } from '../src/core/share.js';

function ended({ kind = 'graded', mode = 'normal', managerId = 'female', story = [] } = {}) {
  const g = createGame({ managerId, seed: 7, mode });
  g.goalHistory = [{ week: 1, stars: 3, count: 3, points: 10 }, { week: 2, stars: 2, count: 2, points: 6 }, { week: 3, stars: 2, count: 2, points: 6 }];
  g.withdrawLog = [{ name: 'A', day: 4 }, { name: 'B', day: 6 }];
  g.story = story;
  finishGame(g, kind, kind === 'gameover' ? 'enrolled' : null);
  return g;
}

test('share text: name, difficulty, manager, grade, score, title, stars, withdrawals, URL', () => {
  const g = ended({ mode: 'hard', managerId: 'male' });
  const t = shareText(g);
  const e = g.ending;
  assert.match(t, new RegExp(`^【${GAME_NAME}】\\n`));
  assert.ok(t.includes('困難・男教室長｜撐完 20 個工作天'), t);
  assert.ok(t.includes(`評等 ${e.grade}「`), t);
  assert.ok(t.includes(`總分 ${e.score.total} 分`), t);
  assert.ok(t.includes('頭銜：資深教室長（★7）'), t);
  assert.ok(t.includes('休會 2 人'), t);
  assert.ok(t.endsWith(GAME_URL), t);
  assert.ok(!t.includes('每日挑戰'));
  assert.ok(!/undefined|null|NaN/.test(t), t);
});

test('share text includes what happened this run so friends can compare', () => {
  const t = shareText(ended({ story: [
    { day: 2, defId: 'T1', title: '林老師分手請假', outcome: 'good' },
    { day: 3, defId: 'A3', title: '影印機卡紙', outcome: 'fail' },
    { day: 5, defId: 'A3', title: '影印機卡紙', outcome: 'good' },
  ] }));
  const line = t.split('\n').find(l => l.startsWith('我這局遇到：'));
  assert.ok(line, t);
  assert.ok(line.includes('林老師分手請假'), line);
  assert.ok(line.includes('影印機卡紙 ×2'), line);
  assert.ok(line.endsWith('你呢？'), line);
  assert.ok(t.split('\n').length <= 7, t);
  assert.ok([...t].length <= 220, `${[...t].length}: ${t}`); // 一則 LINE 訊息
});

test('share text: game-over wording; nothing happened → the old challenge line', () => {
  const o = shareText(ended({ kind: 'gameover' }));
  assert.ok(o.includes('撐到第 1 天就提早結束了'), o);
  assert.ok(o.includes('評等 D「調去顧倉庫」'), o);
  const quiet = ended();
  quiet.withdrawLog = [];
  assert.ok(shareText(quiet).includes('你能做得比我好嗎？'), shareText(quiet));
});

test('share text without an ending still has the URL; custom URL', () => {
  const g = createGame({ managerId: 'female', seed: 1 });
  assert.ok(shareText(g).includes(GAME_URL));
  assert.ok(shareText(ended(), { url: 'https://x.test/' }).endsWith('https://x.test/'));
});
