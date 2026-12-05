# Plan 1：地圖、移動、上下樓、角色選擇 Implementation Plan

> **For agentic workers:** REQUIRED: Use superpowers:subagent-driven-development (if subagents available) or superpowers:executing-plans to implement this plan. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 做出可以在瀏覽器玩的第一個版本：選擇男／女教室長，在使用者設計的兩層樓地圖上用方向鍵走動、撞牆、踩樓梯換層，按空白鍵顯示面前物件的名稱。

**Architecture:** 原生 ES modules，沒有建置步驟。`src/data/` 放純資料，`src/core/` 放不碰 DOM 的規則（用 `node --test` 測），`src/render/` 和 `src/main.js` 負責畫面。`server.js` 是只用 Node 內建模組的靜態伺服器，綁定 `0.0.0.0:8766`。

**Tech Stack:** HTML5 Canvas、JavaScript ES2022 modules、Node 22（`node --test`、`node:http`）。沒有 npm 相依套件。

**Spec:** `docs/superpowers/specs/2026-12-05-classroom-manager-sim-design.md`（§3 操作、§4 地圖、§5 角色、§11 架構、附錄 A）

**整體計畫拆分**（本文件只做 Plan 1）：
1. **Plan 1**：地圖、移動、上下樓、角色選擇、靜態伺服器 ← 本文件
2. Plan 2：時鐘、天／週、學生排課與到班、滿意度愛心、老師班表、HUD
3. Plan 3：事件引擎（steps、roll、timeout、special）＋前 12 個事件、系統任務
4. Plan 4：每週目標、倒垃圾、評分、結局、Game Over、存檔
5. Plan 5：區管加分任務、經理查店
6. Plan 6：其餘 29 個事件與特殊機制、平衡、實機測試

---

## File Structure

| 檔案 | 責任 |
|---|---|
| `package.json` | 宣告 `"type": "module"`、`npm test` = `node --test` |
| `.gitignore` | 加入 `server.log`、`server.err.log` |
| `src/data/maps.js` | 兩層樓地圖字串、圖例（可走／物件 id）、座位編號、抵達格、起點、`tileAt`、`seats`、`seatAt` |
| `src/data/characters.js` | 兩位教室長的像素圖、配色、能力倍率 |
| `src/data/config.js` | 可調整的數值（本計畫只有走路速度） |
| `src/core/movement.js` | `isWalkable`、`tryMove`（含換樓層）、`facingTile`、`interactTarget` |
| `src/input.js` | 按鍵對應方向、互動鍵、目前按住的方向 |
| `src/render/sprites.js` | 把像素字串畫到 canvas |
| `src/render/mapRenderer.js` | 畫一層樓的格子 |
| `src/main.js` | 角色選擇、遊戲迴圈、移動補間、互動提示 |
| `index.html`、`style.css` | 頁面骨架與樣式 |
| `server.js` | 靜態伺服器（擋掉路徑穿越和 `.` 開頭的路徑） |
| `serve.ps1` | 在背景啟動 `server.js` |
| `tests/*.test.js` | 對應每個 data／core 模組的測試 |

座標一律是 `(x, y)`＝（欄, 列），從 0 開始。

---

### Task 1: 專案骨架與測試執行器

**Files:**
- Create: `package.json`
- Modify: `.gitignore`
- Test: `tests/smoke.test.js`

- [ ] **Step 1: 建立 `package.json`**

```json
{
  "name": "classroom-manager-sim",
  "private": true,
  "type": "module",
  "scripts": {
    "test": "node --test",
    "serve": "node server.js"
  }
}
```

- [ ] **Step 2: 寫一個冒煙測試**

`tests/smoke.test.js`
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';

test('test runner works', () => {
  assert.equal(1 + 1, 2);
});
```

- [ ] **Step 3: 執行測試**

Run: `npm test`
Expected: `# pass 1`、`# fail 0`

- [ ] **Step 4: 更新 `.gitignore`**

完整內容：
```
.superpowers/
node_modules/
server.log
server.err.log
```

- [ ] **Step 5: Commit**

```bash
git add package.json .gitignore tests/smoke.test.js
git commit -m "chore: add package.json and node test runner"
```

---

### Task 2: 地圖資料

**Files:**
- Create: `src/data/maps.js`
- Test: `tests/maps.test.js`

- [ ] **Step 1: 寫失敗的測試**

`tests/maps.test.js`
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  FLOORS, MAP_W, MAP_H, TILES, SEAT_NUMBERS, ARRIVAL, START,
  tileAt, tileInfo, seats, seatAt,
} from '../src/data/maps.js';

test('each floor is 18x13', () => {
  for (const f of [1, 2]) {
    assert.equal(FLOORS[f].length, MAP_H);
    for (const row of FLOORS[f]) assert.equal(row.length, MAP_W);
  }
});

test('every map character has a legend entry', () => {
  for (const f of [1, 2]) {
    for (const row of FLOORS[f]) {
      for (const ch of row) assert.ok(TILES[ch], `missing legend for "${ch}"`);
    }
  }
});

test('2F has 15 seats numbered 1..15 once each', () => {
  const list = seats();
  assert.equal(list.length, 15);
  assert.deepEqual([...list.map(s => s.num)].sort((a, b) => a - b),
    Array.from({ length: 15 }, (_, i) => i + 1));
  assert.equal(SEAT_NUMBERS.length, 15);
});

test('seat 1 is top-left, seat 9 is bottom-right', () => {
  assert.deepEqual(seatAt(0, 2), { num: 1, x: 0, y: 2 });
  assert.deepEqual(seatAt(17, 4), { num: 9, x: 17, y: 4 });
  assert.equal(seatAt(1, 2), null);
});

test('arrival tiles are walkable floor next to stairs', () => {
  for (const f of [1, 2]) {
    const { x, y } = ARRIVAL[f];
    assert.equal(tileAt(f, x, y), '.');
    const neighbours = [[1, 0], [-1, 0], [0, 1], [0, -1]].map(([dx, dy]) => tileAt(f, x + dx, y + dy));
    assert.ok(neighbours.includes('U'), `floor ${f} arrival not next to stairs`);
  }
});

test('start tile is walkable floor on 1F', () => {
  assert.equal(START.floor, 1);
  assert.equal(tileAt(1, START.x, START.y), '.');
});

test('tileAt returns outside for out-of-range', () => {
  assert.equal(tileAt(1, -1, 0), ' ');
  assert.equal(tileAt(1, 18, 0), ' ');
  assert.equal(tileAt(1, 0, 13), ' ');
  assert.equal(tileAt(3, 0, 0), ' ');
});

test('tileInfo marks furniture as not walkable with an id', () => {
  assert.equal(tileInfo('P').walk, false);
  assert.equal(tileInfo('P').id, 'phone');
  assert.equal(tileInfo('.').walk, true);
  assert.equal(tileInfo('?').walk, false);
});
```

- [ ] **Step 2: 執行測試確認失敗**

Run: `node --test tests/maps.test.js`
Expected: FAIL，`Cannot find module '.../src/data/maps.js'`

- [ ] **Step 3: 實作 `src/data/maps.js`**

```js
// 兩層樓地圖（使用者設計）。座標 (x, y) = (欄, 列)，從 0 開始。
export const MAP_W = 18;
export const MAP_H = 13;

export const FLOORS = {
  1: [
    '..........#.MMM#RR',
    '..........#.MMM#RR',
    '.........P#.MMM#RR',
    '....KKKKKKK.MMM#RR',
    ' EE............#RX',
    ' EE............#RR',
    ' EE............#RR',
    ' EE............DRR',
    ' EE............###',
    '......######......',
    '.AA...UUUUU#..CCC.',
    '.AA...UUUUU#GGCCC.',
    '.AA...###UU#GGCCC.',
  ],
  2: [
    '########..########',
    '#.#.#.#....#.#.#.#',
    'S.S.S.S....S.S.S.S',
    '..................',
    'S.S.S......S.S.S.S',
    '#.#.#......#.#.#.#',
    '######....########',
    '..................',
    '..................',
    '........######....',
    '....TTT.UUUUU#.WWW',
    '.BBBTTT.UUUUU#.WWW',
    '.BBBTgT.###UU#.WWW',
  ],
};

export const TILES = {
  '.': { name: '地板', walk: true },
  '#': { name: '牆', walk: false },
  ' ': { name: '外面', walk: false },
  E: { name: '門口', walk: true },
  D: { name: '休息區的門', walk: true },
  R: { name: '講師休息區', walk: true },
  T: { name: '廁所', walk: true },
  U: { name: '樓梯', walk: true },
  X: { name: '暗門', walk: false, id: 'backdoor' },
  K: { name: '櫃台', walk: false, id: 'counter' },
  M: { name: '面談桌', walk: false, id: 'meetingTable' },
  P: { name: '電話', walk: false, id: 'phone' },
  A: { name: '海報區', walk: false, id: 'poster' },
  C: { name: '影印機', walk: false, id: 'copier' },
  G: { name: '垃圾桶', walk: false, id: 'trash1F' },
  g: { name: '廁所垃圾桶', walk: false, id: 'trashWC' },
  S: { name: '座位', walk: false, id: 'seat' },
  B: { name: '書櫃', walk: false, id: 'bookshelf' },
  W: { name: '倉庫', walk: false, id: 'storage' },
};

// 2F 的 S 依閱讀順序（由上到下、由左到右）對應的座位編號
export const SEAT_NUMBERS = [1, 3, 5, 7, 15, 12, 10, 8, 2, 4, 6, 14, 13, 11, 9];

// 換層後出現的位置（不是樓梯格，避免立刻又換層）
export const ARRIVAL = { 1: { x: 5, y: 11 }, 2: { x: 7, y: 11 } };

export const START = { floor: 1, x: 6, y: 1 };

export function tileAt(floor, x, y) {
  const rows = FLOORS[floor];
  if (!rows || y < 0 || y >= MAP_H || x < 0 || x >= MAP_W) return ' ';
  return rows[y][x];
}

export function tileInfo(ch) {
  return TILES[ch] ?? TILES[' '];
}

const SEAT_LIST = (() => {
  const out = [];
  let i = 0;
  FLOORS[2].forEach((row, y) => {
    [...row].forEach((ch, x) => {
      if (ch === 'S') out.push({ num: SEAT_NUMBERS[i++], x, y });
    });
  });
  return out;
})();

export function seats() {
  return SEAT_LIST.map(s => ({ ...s }));
}

export function seatAt(x, y) {
  const s = SEAT_LIST.find(s => s.x === x && s.y === y);
  return s ? { ...s } : null;
}
```

- [ ] **Step 4: 執行測試確認通過**

Run: `node --test tests/maps.test.js`
Expected: `# pass 8`、`# fail 0`

- [ ] **Step 5: Commit**

```bash
git add src/data/maps.js tests/maps.test.js
git commit -m "feat: add two-floor map data with seats and stair arrival tiles"
```

---

### Task 3: 移動規則

**Files:**
- Create: `src/core/movement.js`
- Test: `tests/movement.test.js`

- [ ] **Step 1: 寫失敗的測試**

`tests/movement.test.js`
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isWalkable, tryMove, facingTile, interactTarget } from '../src/core/movement.js';

const at = (floor, x, y, facing = 'down') => ({ floor, x, y, facing });

test('walks onto floor tiles', () => {
  assert.deepEqual(tryMove(at(1, 6, 1), 'up'), at(1, 6, 0, 'up'));
  assert.deepEqual(tryMove(at(1, 6, 1), 'left'), at(1, 5, 1, 'left'));
});

test('blocked by wall keeps position but turns to face it', () => {
  // 1F (10,1) 是牆
  assert.deepEqual(tryMove(at(1, 9, 1), 'right'), at(1, 9, 1, 'right'));
});

test('blocked by furniture', () => {
  // 1F (9,2) 是電話
  assert.deepEqual(tryMove(at(1, 8, 2), 'right'), at(1, 8, 2, 'right'));
});

test('blocked by map edge and outside tiles', () => {
  assert.deepEqual(tryMove(at(1, 0, 0), 'up'), at(1, 0, 0, 'up'));
  // 1F (0,4) 是地圖外的空白
  assert.deepEqual(tryMove(at(1, 1, 4), 'left'), at(1, 1, 4, 'left'));
});

test('stepping on stairs switches floor to the arrival tile', () => {
  // 1F (5,11) 往右是樓梯 (6,11)
  assert.deepEqual(tryMove(at(1, 5, 11), 'right'), at(2, 7, 11, 'right'));
  // 2F (7,11) 往右是樓梯 (8,11)
  assert.deepEqual(tryMove(at(2, 7, 11), 'right'), at(1, 5, 11, 'right'));
});

test('arriving does not bounce back', () => {
  const p = tryMove(at(1, 5, 11), 'right');
  assert.equal(p.floor, 2);
  assert.equal(isWalkable(p.floor, p.x, p.y), true);
});

test('unknown direction returns the same player', () => {
  const p = at(1, 6, 1);
  assert.equal(tryMove(p, 'jump'), p);
});

test('facingTile', () => {
  assert.deepEqual(facingTile(at(1, 6, 1, 'left')), { x: 5, y: 1 });
  assert.deepEqual(facingTile(at(1, 6, 1, 'down')), { x: 6, y: 2 });
});

test('interactTarget finds furniture in front', () => {
  assert.deepEqual(interactTarget(at(1, 8, 2, 'right')),
    { id: 'phone', name: '電話', floor: 1, x: 9, y: 2 });
  assert.equal(interactTarget(at(1, 5, 2, 'down')).id, 'counter');
});

test('interactTarget names seats by number', () => {
  const t = interactTarget(at(2, 1, 2, 'left'));
  assert.equal(t.id, 'seat');
  assert.equal(t.seat, 1);
  assert.equal(t.name, '座位 1');
});

test('interactTarget returns null for floor and walls', () => {
  assert.equal(interactTarget(at(1, 6, 1, 'up')), null);
  assert.equal(interactTarget(at(1, 9, 1, 'right')), null);
});
```

- [ ] **Step 2: 執行測試確認失敗**

Run: `node --test tests/movement.test.js`
Expected: FAIL，`Cannot find module '.../src/core/movement.js'`

- [ ] **Step 3: 實作 `src/core/movement.js`**

```js
import { tileAt, tileInfo, ARRIVAL, seatAt } from '../data/maps.js';

export const DIRS = {
  up: { dx: 0, dy: -1 },
  down: { dx: 0, dy: 1 },
  left: { dx: -1, dy: 0 },
  right: { dx: 1, dy: 0 },
};

export function isWalkable(floor, x, y) {
  return tileInfo(tileAt(floor, x, y)).walk;
}

// player = { floor, x, y, facing }；回傳新的 player 物件（不修改原本的）
export function tryMove(player, dir) {
  const d = DIRS[dir];
  if (!d) return player;
  const nx = player.x + d.dx;
  const ny = player.y + d.dy;
  if (!isWalkable(player.floor, nx, ny)) return { ...player, facing: dir };
  if (tileAt(player.floor, nx, ny) === 'U') {
    const other = player.floor === 1 ? 2 : 1;
    return { floor: other, x: ARRIVAL[other].x, y: ARRIVAL[other].y, facing: dir };
  }
  return { ...player, x: nx, y: ny, facing: dir };
}

export function facingTile(player) {
  const d = DIRS[player.facing];
  return { x: player.x + d.dx, y: player.y + d.dy };
}

export function interactTarget(player) {
  const { x, y } = facingTile(player);
  const info = tileInfo(tileAt(player.floor, x, y));
  if (!info.id) return null;
  const target = { id: info.id, name: info.name, floor: player.floor, x, y };
  if (info.id === 'seat') {
    const s = seatAt(x, y);
    target.seat = s.num;
    target.name = `座位 ${s.num}`;
  }
  return target;
}
```

- [ ] **Step 4: 執行測試確認通過**

Run: `node --test tests/movement.test.js`
Expected: `# pass 11`、`# fail 0`

- [ ] **Step 5: Commit**

```bash
git add src/core/movement.js tests/movement.test.js
git commit -m "feat: add grid movement, stairs floor switching and interact targets"
```

---

### Task 4: 角色資料與設定值

**Files:**
- Create: `src/data/characters.js`
- Create: `src/data/config.js`
- Test: `tests/characters.test.js`

- [ ] **Step 1: 寫失敗的測試**

`tests/characters.test.js`
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MANAGERS } from '../src/data/characters.js';
import { CONFIG } from '../src/data/config.js';

test('two managers: female and male', () => {
  assert.deepEqual(Object.keys(MANAGERS).sort(), ['female', 'male']);
});

for (const [id, m] of Object.entries(MANAGERS)) {
  test(`${id} sprite is 16x23`, () => {
    assert.equal(m.sprite.length, 23);
    for (const row of m.sprite) assert.equal(row.length, 16);
  });

  test(`${id} palette covers every sprite pixel`, () => {
    for (const row of m.sprite) {
      for (const ch of row) {
        if (ch !== '.') assert.ok(m.palette[ch], `${id}: no colour for "${ch}"`);
      }
    }
  });

  test(`${id} has all trait multipliers`, () => {
    for (const k of ['speedMult', 'sootheMult', 'interviewBonus', 'facilityTimeMult']) {
      assert.equal(typeof m.traits[k], 'number', `${id}.${k}`);
    }
  });
}

test('traits match the spec', () => {
  assert.deepEqual(MANAGERS.female.traits,
    { speedMult: 1, sootheMult: 1.2, interviewBonus: 0.15, facilityTimeMult: 1.2 });
  assert.deepEqual(MANAGERS.male.traits,
    { speedMult: 1.15, sootheMult: 0.85, interviewBonus: 0, facilityTimeMult: 0.8 });
});

test('config walk speed', () => {
  assert.equal(CONFIG.walkTilesPerSecond, 6);
});
```

- [ ] **Step 2: 執行測試確認失敗**

Run: `node --test tests/characters.test.js`
Expected: FAIL，`Cannot find module`

- [ ] **Step 3: 實作 `src/data/config.js`**

```js
// 所有可調整的數值集中在這裡。之後的計畫會繼續加。
export const CONFIG = {
  walkTilesPerSecond: 6,
};
```

- [ ] **Step 4: 實作 `src/data/characters.js`**

```js
// 像素圖：每列 16 字元，共 23 列。'.' 是透明。
export const MANAGERS = {
  female: {
    id: 'female',
    name: '女教室長',
    type: '溫柔型',
    perks: ['安撫學生 愛心回復 +20%', '家長面談 成功率 +15%'],
    flaw: '設備／行政事件 處理時間 +20%',
    traits: { speedMult: 1, sootheMult: 1.2, interviewBonus: 0.15, facilityTimeMult: 1.2 },
    sprite: [
      '......oo........',
      '.....ohho.......',
      '....oohhoooo....',
      '...ohhhhhhhhoo..',
      '..ohhhhhhhhhhho.',
      '..ohhhhhhhhhPPo.',
      '.ohhhhhhhhhhPPho',
      '.ohhGhGGhGGhGhho',
      '.ohGssGssGssGsho',
      '.ohsEEsssssEEsho',
      '.ohseessssseesho',
      '.ohsbbsssssbbsho',
      '.ohhssssmsssshho',
      '.ohhoJJwwJJohho.',
      '.ohoJJJwRJJJoho.',
      '.ohoJjJwRJjJoho.',
      '..ooJJJJRJJJJoo.',
      '..osJJJJJJJJJso.',
      '...oJJJJJJJJJo..',
      '....oNNNoNNNo...',
      '....oNNNoNNNo...',
      '....oKKKooKKKo..',
      '....ooooooooo...',
    ],
    palette: {
      o: '#6b5a7a', h: '#f8f6fa', G: '#d6d0e2', P: '#ff8fb1', s: '#ffe3d6',
      E: '#96143c', e: '#f05a82', b: '#ffb3b8', m: '#e88c96', w: '#ffffff',
      R: '#d6334f', J: '#2f3a5a', j: '#43517a', N: '#262d45', K: '#1a1a22',
    },
  },
  male: {
    id: 'male',
    name: '男教室長',
    type: '效率型',
    perks: ['走路速度 +15%', '設備／行政事件 處理時間 -20%'],
    flaw: '安撫學生 愛心回復 -15%',
    traits: { speedMult: 1.15, sootheMult: 0.85, interviewBonus: 0, facilityTimeMult: 0.8 },
    sprite: [
      '....o..oo.o.....',
      '...ohoohhoho....',
      '..ohhhhhhhhhho..',
      '..ohhHhhhhHhhho.',
      '.ohhHhhhhHhhhho.',
      '.ohhhhhhhhhhhhho',
      '.ohhhhhhhhhhhho.',
      '..ohhhhhhhhhhho.',
      '..ohhhsshhsssho.',
      '..ohhsEEsssEEso.',
      '..ohhsVVsssVVso.',
      '..ohsssssssssXo.',
      '...ossssmssssso.',
      '...oJJwwwwJJo...',
      '..oJpJwTTwJpJo..',
      '..oJJpJTTJpJJo..',
      '..oJJJJTJJJJJo..',
      '.osJJJJTJJJJJso.',
      '..oJJJJJJJJJJo..',
      '...oNNNooNNNo...',
      '...oNNNooNNNo...',
      '...oKKKooKKKo...',
      '...oooooooooo...',
    ],
    palette: {
      o: '#1b1030', h: '#2e1f5e', H: '#5a3fa0', s: '#f3d2b8', E: '#3a1a5c',
      V: '#9b6bdf', m: '#c98a80', w: '#ffffff', J: '#1e1b24', p: '#7b4fd0',
      T: '#8a5cd6', N: '#17151c', K: '#0d0d10', X: '#000000',
    },
  },
};
```

- [ ] **Step 5: 執行測試確認通過**

Run: `node --test tests/characters.test.js`
Expected: `# pass 9`、`# fail 0`

- [ ] **Step 6: Commit**

```bash
git add src/data/characters.js src/data/config.js tests/characters.test.js
git commit -m "feat: add manager characters with sprites and traits"
```

---

### Task 5: 輸入對應

**Files:**
- Create: `src/input.js`
- Test: `tests/input.test.js`

- [ ] **Step 1: 寫失敗的測試**

`tests/input.test.js`
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { keyToDir, isInteractKey, createInput } from '../src/input.js';

test('arrow keys and WASD map to directions', () => {
  assert.equal(keyToDir('ArrowUp'), 'up');
  assert.equal(keyToDir('KeyW'), 'up');
  assert.equal(keyToDir('ArrowDown'), 'down');
  assert.equal(keyToDir('KeyS'), 'down');
  assert.equal(keyToDir('ArrowLeft'), 'left');
  assert.equal(keyToDir('KeyA'), 'left');
  assert.equal(keyToDir('ArrowRight'), 'right');
  assert.equal(keyToDir('KeyD'), 'right');
  assert.equal(keyToDir('KeyQ'), null);
});

test('space, E and Enter are interact keys', () => {
  assert.equal(isInteractKey('Space'), true);
  assert.equal(isInteractKey('KeyE'), true);
  assert.equal(isInteractKey('Enter'), true);
  assert.equal(isInteractKey('KeyW'), false);
});

// 用 EventTarget 模擬 window
function fakeKey(target, type, code, repeat = false) {
  const e = new Event(type);
  e.code = code;
  e.repeat = repeat;
  target.dispatchEvent(e);
}

test('currentDir is the most recently pressed held direction', () => {
  const t = new EventTarget();
  const input = createInput(t);
  assert.equal(input.currentDir(), null);
  fakeKey(t, 'keydown', 'KeyW');
  fakeKey(t, 'keydown', 'KeyD');
  assert.equal(input.currentDir(), 'right');
  fakeKey(t, 'keyup', 'KeyD');
  assert.equal(input.currentDir(), 'up');
  fakeKey(t, 'keyup', 'KeyW');
  assert.equal(input.currentDir(), null);
});

test('interact fires once per press, not on key repeat', () => {
  const t = new EventTarget();
  const input = createInput(t);
  let n = 0;
  input.onInteract(() => n++);
  fakeKey(t, 'keydown', 'Space');
  fakeKey(t, 'keydown', 'Space', true);
  assert.equal(n, 1);
});

test('blur clears held keys', () => {
  const t = new EventTarget();
  const input = createInput(t);
  fakeKey(t, 'keydown', 'KeyA');
  t.dispatchEvent(new Event('blur'));
  assert.equal(input.currentDir(), null);
});
```

- [ ] **Step 2: 執行測試確認失敗**

Run: `node --test tests/input.test.js`
Expected: FAIL，`Cannot find module`

- [ ] **Step 3: 實作 `src/input.js`**

```js
const KEYMAP = {
  ArrowUp: 'up', KeyW: 'up',
  ArrowDown: 'down', KeyS: 'down',
  ArrowLeft: 'left', KeyA: 'left',
  ArrowRight: 'right', KeyD: 'right',
};

export function keyToDir(code) {
  return KEYMAP[code] ?? null;
}

export function isInteractKey(code) {
  return code === 'Space' || code === 'KeyE' || code === 'Enter';
}

// target 預設是 window；測試時傳入 EventTarget
export function createInput(target = globalThis.window) {
  const held = [];
  const listeners = new Set();

  target.addEventListener('keydown', e => {
    const dir = keyToDir(e.code);
    if (dir) {
      e.preventDefault?.();
      if (!held.includes(dir)) held.push(dir);
    } else if (isInteractKey(e.code) && !e.repeat) {
      e.preventDefault?.();
      for (const fn of listeners) fn();
    }
  });
  target.addEventListener('keyup', e => {
    const dir = keyToDir(e.code);
    if (!dir) return;
    const i = held.indexOf(dir);
    if (i >= 0) held.splice(i, 1);
  });
  target.addEventListener('blur', () => { held.length = 0; });

  return {
    currentDir: () => held[held.length - 1] ?? null,
    onInteract: fn => listeners.add(fn),
  };
}
```

- [ ] **Step 4: 執行測試確認通過**

Run: `node --test tests/input.test.js`
Expected: `# pass 5`、`# fail 0`

- [ ] **Step 5: Commit**

```bash
git add src/input.js tests/input.test.js
git commit -m "feat: add keyboard input mapping"
```

---

### Task 6: 靜態伺服器

> **實作後更新（commit 1c2bb7b）**：審查發現 Windows 上可用 8.3 短檔名（`GIT~1`）、`%00`、`::$DATA` 繞過或讓伺服器當掉。最終版改為**白名單**：只提供 `index.html`、`style.css`、`src/**`、`assets/**`，每段路徑須符合 `^[A-Za-z0-9_-]([A-Za-z0-9_.-]*[A-Za-z0-9_-])?$`；只接受 GET/HEAD；用 `fs.promises.readFile`。以 repo 裡的 `server.js`、`tests/server.test.js` 為準，下方程式碼是原始版本。

**Files:**
- Create: `server.js`
- Create: `serve.ps1`
- Create: `index.html`（先放最小內容，Task 7 會換掉）
- Test: `tests/server.test.js`

- [ ] **Step 1: 建立最小 `index.html`**

```html
<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><title>教室長生存模擬器</title></head>
<body>教室長生存模擬器</body></html>
```

- [ ] **Step 2: 寫失敗的測試**

`tests/server.test.js`
```js
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolvePath, createServer } from '../server.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('"/" resolves to index.html', () => {
  assert.equal(resolvePath(ROOT, '/'), path.join(ROOT, 'index.html'));
});

test('normal paths resolve inside root, query string ignored', () => {
  assert.equal(resolvePath(ROOT, '/src/main.js?v=2'), path.join(ROOT, 'src', 'main.js'));
});

test('path traversal is rejected', () => {
  assert.equal(resolvePath(ROOT, '/../secret.txt'), null);
  assert.equal(resolvePath(ROOT, '/%2e%2e/secret.txt'), null);
});

test('dot-paths (.git, .superpowers) are rejected', () => {
  assert.equal(resolvePath(ROOT, '/.git/config'), null);
  assert.equal(resolvePath(ROOT, '/.superpowers/x.html'), null);
});

test('malformed encoding is rejected', () => {
  assert.equal(resolvePath(ROOT, '/%E0%A4%A'), null);
});

test('server serves index.html and 404s missing files', async () => {
  const server = createServer(ROOT);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  try {
    const ok = await fetch(`http://127.0.0.1:${port}/`);
    assert.equal(ok.status, 200);
    assert.match(ok.headers.get('content-type'), /text\/html/);
    assert.match(await ok.text(), /教室長/);

    const missing = await fetch(`http://127.0.0.1:${port}/nope.js`);
    assert.equal(missing.status, 404);

    const hidden = await fetch(`http://127.0.0.1:${port}/.git/config`);
    assert.equal(hidden.status, 403);
  } finally {
    await new Promise(r => server.close(r));
  }
});
```

- [ ] **Step 3: 執行測試確認失敗**

Run: `node --test tests/server.test.js`
Expected: FAIL，`Cannot find module '.../server.js'`

- [ ] **Step 4: 實作 `server.js`**

```js
// 靜態檔案伺服器：只用 Node 內建模組。
// 用法：node server.js   （環境變數 PORT 預設 8766，HOST 預設 0.0.0.0）
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
};

// 回傳檔案的絕對路徑；不安全的路徑回傳 null
export function resolvePath(root, urlPath) {
  let clean;
  try {
    clean = decodeURIComponent(urlPath.split('?')[0]);
  } catch {
    return null;
  }
  const rel = clean === '/' ? 'index.html' : clean.replace(/^\/+/, '');
  if (rel.split(/[\\/]/).some(seg => seg.startsWith('.'))) return null;
  const full = path.resolve(root, rel);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  return full;
}

export function createServer(root = ROOT) {
  return http.createServer((req, res) => {
    const full = resolvePath(root, req.url);
    if (!full) {
      res.writeHead(403);
      res.end('Forbidden');
      return;
    }
    fs.readFile(full, (err, data) => {
      if (err) {
        res.writeHead(404);
        res.end('Not found');
        return;
      }
      res.writeHead(200, {
        'Content-Type': MIME[path.extname(full).toLowerCase()] ?? 'application/octet-stream',
        'Cache-Control': 'no-store',
      });
      res.end(data);
    });
  });
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const port = Number(process.env.PORT ?? 8766);
  const host = process.env.HOST ?? '0.0.0.0';
  createServer().listen(port, host, () => {
    console.log(`serving ${ROOT} on http://${host}:${port}`);
  });
}
```

- [ ] **Step 5: 執行測試確認通過**

Run: `node --test tests/server.test.js`
Expected: `# pass 6`、`# fail 0`

- [ ] **Step 6: 建立 `serve.ps1`**

```powershell
# 在背景啟動遊戲伺服器。重複執行會先關掉舊的。
param([int]$Port = 8766)
$root = $PSScriptRoot
$env:PORT = "$Port"
$old = Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue
if ($old) { Stop-Process -Id $old.OwningProcess -Force -Confirm:$false }
Start-Process node -ArgumentList "`"$root\server.js`"" -WorkingDirectory $root -WindowStyle Hidden `
  -RedirectStandardOutput "$root\server.log" -RedirectStandardError "$root\server.err.log"
Start-Sleep -Seconds 1
Get-Content "$root\server.log"
if ((Test-Path "$root\server.err.log") -and (Get-Item "$root\server.err.log").Length -gt 0) {
  Write-Warning "server.err.log:"
  Get-Content "$root\server.err.log"
}
```

- [ ] **Step 7: 手動確認伺服器可以從外部連線**

Run（PowerShell）: `pwsh -NoProfile -File serve.ps1`
Expected: 印出 `serving ... on http://0.0.0.0:8766`

Run（Bash）: `curl -s -o /dev/null -w "%{http_code}\n" http://100.114.135.121:8766/`
Expected: `200`

注意：同一台電腦連自己的 IP 不會經過 Windows 防火牆。若其他電腦連不上，執行（系統管理員 PowerShell）：
`New-NetFirewallRule -DisplayName "classroom-sim 8766" -Direction Inbound -Protocol TCP -LocalPort 8766 -Action Allow`

- [ ] **Step 8: Commit**

```bash
git add server.js serve.ps1 index.html tests/server.test.js
git commit -m "feat: add static file server on 0.0.0.0:8766"
```

---

### Task 7: 畫面、角色選擇、遊戲迴圈

這個 Task 是 DOM 與 canvas，不寫自動測試；規則都已經在 Task 2–5 測過。最後一步用瀏覽器驗證。

**Files:**
- Create: `src/render/sprites.js`
- Create: `src/render/mapRenderer.js`
- Create: `src/main.js`
- Create: `style.css`
- Modify: `index.html`（整個換掉）

- [ ] **Step 1: 實作 `src/render/sprites.js`**

```js
// rows：像素字串陣列；palette：字元 → 顏色；'.' 或沒有對應的字元不畫
export function drawSprite(ctx, rows, palette, x0, y0) {
  for (let y = 0; y < rows.length; y++) {
    const row = rows[y];
    for (let x = 0; x < row.length; x++) {
      const color = palette[row[x]];
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x0 + x, y0 + y, 1, 1);
    }
  }
}
```

- [ ] **Step 2: 實作 `src/render/mapRenderer.js`**

```js
import { FLOORS, MAP_W, MAP_H } from '../data/maps.js';

export const TILE_PX = 16;

const COLORS = {
  '.': '#e9d3a8', '#': '#3a2f28', ' ': '#6b8f5a',
  E: '#e0b0f0', D: '#e0b0f0', R: '#8ec9ff', T: '#f7c6c6', U: '#8c5cff',
  X: '#6e5a47', K: '#c98b4a', M: '#ffd84d', P: '#ff69b4', A: '#5fe0e6',
  C: '#ff5a5a', G: '#f2c94c', g: '#f2c94c', S: '#4caf87', B: '#6e5a47', W: '#ffd84d',
};

export function drawFloor(ctx, floor) {
  const rows = FLOORS[floor];
  for (let y = 0; y < MAP_H; y++) {
    for (let x = 0; x < MAP_W; x++) {
      const ch = rows[y][x];
      const px = x * TILE_PX;
      const py = y * TILE_PX;
      ctx.fillStyle = COLORS[ch] ?? '#000';
      ctx.fillRect(px, py, TILE_PX, TILE_PX);
      if (ch === '.' && (x + y) % 2) {
        ctx.fillStyle = 'rgba(0,0,0,0.05)';
        ctx.fillRect(px, py, TILE_PX, TILE_PX);
      }
      if (ch !== '.' && ch !== ' ' && ch !== '#') {
        // 家具底部陰影，讓物件有立體感
        ctx.fillStyle = 'rgba(0,0,0,0.2)';
        ctx.fillRect(px, py + TILE_PX - 2, TILE_PX, 2);
      }
    }
  }
}
```

- [ ] **Step 3: 把 `index.html` 整個換成**

```html
<!DOCTYPE html>
<html lang="zh-Hant">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>教室長生存模擬器</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <section id="select">
      <h1>教室長生存模擬器</h1>
      <p>選擇你的教室長</p>
      <div class="picks">
        <button id="pick-female" class="pick" type="button">
          <canvas width="16" height="23"></canvas>
          <strong></strong>
          <ul></ul>
        </button>
        <button id="pick-male" class="pick" type="button">
          <canvas width="16" height="23"></canvas>
          <strong></strong>
          <ul></ul>
        </button>
      </div>
    </section>

    <section id="play" hidden>
      <div class="bar">
        <span id="floor-label">1F</span>
        <span class="hint">方向鍵／WASD 移動・空白鍵／E 互動</span>
      </div>
      <div class="stage">
        <canvas id="game"></canvas>
        <div id="toast" hidden></div>
      </div>
    </section>
  </main>
  <script type="module" src="src/main.js"></script>
</body>
</html>
```

- [ ] **Step 4: 建立 `style.css`**

```css
:root { --bg: #2a2833; --ink: #f4efe6; --panel: #3a3645; --accent: #ff8fb1; }
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink);
  font: 16px/1.5 "Noto Sans TC", "Microsoft JhengHei", sans-serif; }
main { max-width: 900px; margin: 0 auto; padding: 24px 16px; }
h1 { margin: 0 0 4px; font-size: 32px; }
canvas { image-rendering: pixelated; }

.picks { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 16px; margin-top: 16px; }
.pick { display: flex; flex-direction: column; align-items: center; gap: 8px; padding: 20px;
  background: var(--panel); color: var(--ink); border: 3px solid transparent; border-radius: 8px;
  font: inherit; cursor: pointer; }
.pick:hover, .pick:focus-visible { border-color: var(--accent); outline: none; }
.pick canvas { width: 96px; height: 138px; }
.pick ul { margin: 0; padding-left: 18px; text-align: left; font-size: 14px; }
.pick li.flaw { color: #ff9a9a; }

.bar { display: flex; justify-content: space-between; margin-bottom: 8px; }
#floor-label { font-weight: bold; font-size: 20px; }
.hint { opacity: .7; font-size: 14px; }
.stage { position: relative; }
#game { width: 100%; height: auto; display: block; border-radius: 6px; }
#toast { position: absolute; left: 50%; bottom: 12px; transform: translateX(-50%);
  background: rgba(0,0,0,.75); padding: 6px 14px; border-radius: 6px; }
```

- [ ] **Step 5: 實作 `src/main.js`**

```js
import { MANAGERS } from './data/characters.js';
import { START, MAP_W, MAP_H } from './data/maps.js';
import { CONFIG } from './data/config.js';
import { tryMove, interactTarget } from './core/movement.js';
import { createInput } from './input.js';
import { drawSprite } from './render/sprites.js';
import { drawFloor, TILE_PX } from './render/mapRenderer.js';

// 頂端留白，讓站在第 0 列的角色頭部不會被切掉
const TOP_MARGIN = 8;

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
canvas.width = MAP_W * TILE_PX;
canvas.height = MAP_H * TILE_PX + TOP_MARGIN;

const input = createInput(window);
let game = null;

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
  const dir = input.currentDir();
  if (!dir) return;
  const before = game.player;
  const after = tryMove(before, dir);
  game.player = after;
  const sameFloorMove = after.floor === before.floor && (after.x !== before.x || after.y !== before.y);
  const floorChanged = after.floor !== before.floor;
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

  document.getElementById('floor-label').textContent = `${p.floor}F`;
  const toastEl = document.getElementById('toast');
  if (game.toast && now < game.toast.until) {
    toastEl.textContent = game.toast.text;
    toastEl.hidden = false;
  } else {
    toastEl.hidden = true;
  }
}

function frame(now) {
  update(now);
  render(now);
  requestAnimationFrame(frame);
}

setupSelect();
requestAnimationFrame(frame);
```

- [ ] **Step 6: 跑全部測試，確認沒有被影響**

Run: `npm test`
Expected: 全部通過，`# fail 0`（server 測試的 `/` 仍然包含「教室長」）

- [ ] **Step 7: 瀏覽器驗證**

1. Run: `pwsh -NoProfile -File serve.ps1`
2. 打開 `http://100.114.135.121:8766/`
3. 確認：
   - 選擇畫面顯示兩位教室長的像素圖、名稱、2 個長處（白字）和 1 個短處（紅字）
   - 點女教室長 → 進入 1F，角色站在櫃台區
   - 按住方向鍵連續移動；撞到牆或家具會停下
   - 走到 1F 樓梯左邊再往右 → 換到 2F，左上顯示「2F」，角色在樓梯左邊
   - 在 2F 座位 1 右邊面向左按空白鍵 → 顯示「座位 1（2F）」
   - 在 1F 電話左邊面向右按 E → 顯示「電話（1F）」
   - 重新整理後選男教室長，走路明顯比較快
   - 瀏覽器 Console 沒有錯誤

- [ ] **Step 8: Commit**

```bash
git add index.html style.css src/main.js src/render/sprites.js src/render/mapRenderer.js
git commit -m "feat: playable map with character select, walking and stairs"
```

---

### Task 8: 移除冒煙測試

- [ ] **Step 1: 刪除 `tests/smoke.test.js`**（其他測試已經證明執行器正常）

Run: `git rm tests/smoke.test.js`

- [ ] **Step 2: 跑全部測試**

Run: `npm test`
Expected: `# fail 0`

- [ ] **Step 3: Commit**

```bash
git commit -m "chore: remove smoke test"
```
