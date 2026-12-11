// 這局遇到的事（core/story.js）：eventEngine 的紀錄、挑選、合併、分享的一行
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGame, advanceGame, serialize, deserialize } from '../src/core/state.js';
import { spawnEvent, choose } from '../src/core/eventEngine.js';
import { storyHighlights, storyShareLine } from '../src/core/story.js';
import { runUntil } from './helpers.js';
import { createRng } from '../src/core/rng.js';

const hm = (h, m = 0) => h * 60 + m;

function inClass(seed = 3) {
  const g = createGame({ managerId: 'female', seed });
  runUntil(g, hm(17), { speed: 4 });
  g.events.active.length = 0;
  g.events.lastSpawnAbs = -1e9;
  g.story = [];
  return g;
}

// 只有 story 的假狀態（挑選的規則）
const fake = (story, extra = {}) => ({ clock: { day: 20 }, story, withdrawLog: [], closedDays: [], inspections: [], ...extra });
const e = (day, defId, title, outcome = 'good') => ({ day, defId, title, outcome });

test('new games start with an empty story; it is saved and loaded', () => {
  const g = createGame({ managerId: 'male', seed: 9 });
  assert.deepEqual(g.story, []);
  g.story.push(e(1, 'A3', '影印機卡紙'));
  assert.deepEqual(deserialize(serialize(g)).story, g.story);
});

test('the engine records events with names filled in: good, rough (mentor tip), timeout', () => {
  const g = inClass();
  const a = spawnEvent(g, 'A3');
  assert.ok(choose(g, a.id, 0).ok); // 打開側蓋慢慢抽：順利
  advanceGame(g, 12);
  g.player.busyUntil = null;
  const b = spawnEvent(g, 'A3');
  const r = choose(g, b.id, 2); // 打給廠商：做完了，但前輩有話要說
  assert.ok(r.ok && r.tip);
  g.player.busyUntil = null;
  const s = spawnEvent(g, 'S1');
  assert.ok(s);
  advanceGame(g, 120); // 放著不管 → 逾時
  const byDef = id => g.story.filter(x => x.defId === id);
  assert.deepEqual(byDef('A3').map(x => x.outcome), ['good', 'rough']);
  const s1 = byDef('S1');
  assert.equal(s1.length, 1);
  assert.equal(s1[0].outcome, 'timeout');
  assert.ok(!s1[0].title.includes('{'), s1[0].title);
  assert.match(s1[0].title, /突然哭了$/);
  assert.ok(g.story.every(x => x.day === 1));
});

test('a whole simulated day fills the story deterministically (no placeholders, valid outcomes)', () => {
  const run = () => {
    const g = createGame({ managerId: 'male', seed: 21 });
    runUntil(g, hm(22), { speed: 20 });
    return g.story;
  };
  const a = run();
  assert.ok(a.length > 0);
  assert.deepEqual(a, run());
  for (const s of a) {
    assert.ok(['good', 'rough', 'fail', 'timeout'].includes(s.outcome), s.outcome);
    assert.ok(!/[{}]/.test(s.title), s.title);
  }
});

test('repeats are merged as ×n; different names drop the name; mixed results say how many went wrong', () => {
  const h = storyHighlights(fake([
    e(1, 'A3', '影印機卡紙'), e(3, 'A3', '影印機卡紙', 'timeout'),
    e(2, 'S1', '小美突然哭了'), e(4, 'S1', '阿傑突然哭了'), e(5, 'S1', '小美突然哭了'),
    e(6, 'T1', '林老師分手請假'),
  ]));
  const text = h.map(x => x.text);
  assert.ok(text.includes('影印機卡紙 ×2（搞砸 1 次）'), text.join('|'));
  assert.ok(text.includes('學生突然哭了 ×3'), text.join('|'));
  assert.ok(text.includes('林老師分手請假'), text.join('|'));
  assert.equal(h.find(x => x.defId === 'A3').mark, 'bad');
  assert.equal(h.find(x => x.defId === 'S1').mark, 'good');
  // 照發生的順序
  assert.deepEqual(h.map(x => x.day), [...h.map(x => x.day)].sort((p, q) => p - q));
});

test('marks: good / meh (rough) / bad (fail or timeout)', () => {
  const h = storyHighlights(fake([e(1, 'A6', '突然停電', 'rough'), e(2, 'A9', '二樓出現蟑螂', 'fail'), e(3, 'G4', '倉庫找到前任教室長的筆記')]));
  const mark = id => h.find(x => x.defId === id).mark;
  assert.equal(mark('A6'), 'meh');
  assert.equal(mark('A9'), 'bad');
  assert.equal(mark('G4'), 'good');
});

test('picks at most 8, preferring rare / dramatic events and failures over common smooth ones', () => {
  const story = [];
  const common = ['S1', 'S2', 'S3', 'S4', 'P1', 'P10', 'A3', 'S5', 'P2', 'T4'];
  common.forEach((id, i) => story.push(e(1 + i, id, `平常的事${id}`)));
  story.push(e(12, 'A6', '突然停電'));
  story.push(e(13, 'P8', '家長來電：「小美今天有來嗎？」', 'fail'));
  story.push(e(14, 'T1', '林老師分手請假'));
  const h = storyHighlights(fake(story));
  assert.equal(h.length, 8);
  const ids = h.map(x => x.defId);
  for (const id of ['A6', 'P8', 'T1']) assert.ok(ids.includes(id), ids.join(','));
  assert.ok(!ids.includes('S1') || !ids.includes('S4'), 'the most common smooth ones are dropped');
  assert.equal(storyHighlights(fake(story), { limit: 3 }).length, 3);
});

test('moments: withdrawals, district talks, typhoon, competitor, manager visit, inspection', () => {
  const st = fake([e(5, 'typhoonCalls', '颱風停課：通知家長（還有 3 位）', 'timeout'), e(4, 'A7', '颱風假通知')], {
    withdrawLog: [{ name: '小美', day: 8 }, { name: '阿傑', day: 9 }, { name: '小安', day: 9 }],
    strikes: { talks: [{ day: 6 }, { day: 12 }] },
    closedDays: [5],
    competitor: { day: 8, until: 12, status: 'ended' },
    manager: { status: 'left', day: 10, comment: 2 },
    inspections: [{ day: 3, passed: false }],
  });
  const h = storyHighlights(st);
  const t = h.map(x => `${x.mark}:${x.text}`);
  assert.ok(t.includes('bad:小美、阿傑等 3 位學生休會'), t.join('|'));
  assert.ok(t.includes('bad:被區管約談 ×2'), t.join('|'));
  assert.ok(t.includes('bad:颱風停課，有家長沒通知到'), t.join('|'));
  assert.ok(t.includes('bad:對面新開補習班，被挖走 3 人'), t.join('|'));
  assert.ok(t.includes('good:經理來查店（評語 +2）'), t.join('|'));
  assert.ok(t.includes('bad:教育局訪查沒過'), t.join('|'));
  assert.ok(!h.some(x => x.defId === 'A7' || x.defId === 'typhoonCalls'), 'typhoon events are folded into one line');
  // 一兩個人休會：寫名字
  assert.ok(storyHighlights(fake([], { withdrawLog: [{ name: '小美', day: 2 }] })).some(x => x.text === '小美休會了'));
  // 對面還沒開幕：不算
  assert.ok(!storyHighlights(fake([], { competitor: { day: 8, until: 12, status: 'planned' } })).length);
});

test('old states without story / fields still work; a quiet run has nothing to tell', () => {
  assert.deepEqual(storyHighlights({ clock: { day: 3 } }), []);
  assert.equal(storyShareLine({ clock: { day: 3 } }), '');
});

test('share line: top highlights, short enough for a LINE message, ends with 你呢？', () => {
  const st = fake([
    e(1, 'T1', '林老師分手請假'), e(2, 'A3', '影印機卡紙', 'fail'), e(5, 'A3', '影印機卡紙', 'fail'),
    e(3, 'S1', '小美突然哭了'), e(4, 'A6', '突然停電'), e(6, 'P5', '阿傑的家長說要轉去別家', 'timeout'),
  ], { strikes: { talks: [{ day: 7 }] } });
  const line = storyShareLine(st);
  assert.match(line, /^我這局遇到：.+…你呢？$/);
  assert.ok(line.includes('林老師分手請假'), line);
  assert.ok(line.includes('被區管約談'), line);
  const items = line.slice('我這局遇到：'.length, -'…你呢？'.length).split('、');
  assert.ok(items.length >= 2 && items.length <= 4, line);
  assert.ok([...line].length <= 64, line);
  assert.equal(storyShareLine(st, { max: 2 }).split('、').length, 2);
});

test('A5 區管巡店: recorded as a failure only when the penalty actually landed (escort covers one)', () => {
  const run = others => {
    const g = inClass();
    for (const id of others) assert.ok(spawnEvent(g, id), id);
    const a5 = spawnEvent(g, 'A5');
    assert.ok(choose(g, a5.id, 1).ok); // 「我在門口等您！」陪同巡店
    assert.equal(a5.flags.escort, true);
    return g.story.find(x => x.defId === 'A5').outcome;
  };
  assert.equal(run([]), 'good');
  assert.equal(run(['A3']), 'good'); // 一件沒處理，陪同說明抵掉
  assert.equal(run(['A3', 'S1']), 'fail'); // 還剩一件：扣分了
});

test('a bad choice on an earlier step makes a multi-step event rough even if it ends well', () => {
  let seen = false;
  for (let seed = 1; seed <= 20 && !seen; seed++) {
    const g = inClass();
    const a3 = spawnEvent(g, 'A3');
    const r = choose(g, a3.id, 1, { rng: createRng(seed) }); // 拍兩下
    if (r.success !== false) continue;
    g.player.busyUntil = null;
    assert.ok(choose(g, a3.id, 0).ok); // 再好好抽出來
    assert.equal(g.story.find(x => x.defId === 'A3').outcome, 'rough');
    seen = true;
  }
  assert.ok(seen, 'found a failing roll');
});

test('share line: bad results are spelled out, missed lucky events are not bragged about, minor ones are left out', () => {
  const st = fake([
    e(2, 'G8', '區管打來稱讚', 'timeout'),
    e(3, 'P5', '阿傑的家長說要轉去別家', 'timeout'),
    e(4, 'A6', '突然停電', 'fail'),
    e(5, 'G6', '路人進來問路', 'timeout'),
    e(6, 'G1', '路人在看海報', 'timeout'),
  ]);
  const line = storyShareLine(st);
  assert.ok(line.includes('區管打來稱讚（錯過了）'), line);
  assert.ok(line.includes('阿傑的家長說要轉去別家（沒處理）'), line);
  assert.ok(line.includes('突然停電（搞砸）'), line);
  assert.ok(!line.includes('路人'), line);
  const h = storyHighlights(st);
  const g8 = h.find(x => x.defId === 'G8');
  assert.equal(g8.mark, 'meh');
  assert.equal(g8.text, '區管打來稱讚（錯過了）');
  // 好事錯過不會比真的出包更「有戲」
  assert.ok(g8.score < h.find(x => x.defId === 'A6').score);
  // 只有小事：分享那一行是空的（用原本的「你能做得比我好嗎？」）
  assert.equal(storyShareLine(fake([e(1, 'G6', '路人進來問路', 'timeout'), e(2, 'S4', '小美忘記帶課本')])), '');
});

test('share line: even the first item is cut to fit the limit', () => {
  const long = '一二三四五六七八九十'.repeat(8);
  const line = storyShareLine(fake([e(1, 'T1', long)]));
  assert.ok([...line].length <= 64, `${[...line].length}: ${line}`);
  assert.match(line, /^我這局遇到：一二三.*…\…你呢？$/);
  assert.ok([...storyShareLine(fake([e(1, 'T1', long)]), { maxLen: 30 })].length <= 30);
});
