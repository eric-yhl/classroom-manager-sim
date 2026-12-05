# Phase B：遊戲時間＋學生＋老師 Implementation Plan

**Goal:** 先修正 Phase A 審查提出的問題（B0），接著加入遊戲時間（B1）、學生到班與滿意度（B2）、老師班表與走動（B3）、HUD 與每日結算（B4）。對應設計文件 §2、§5、§6、§10、§11。

**原則**
- `src/core/` 純邏輯，不碰 DOM，用 `node --test` 以 TDD 開發。
- 遊戲狀態是一個可序列化的純資料物件（`createGame`），不含函式、DOM、`performance.now()` 期限。
- NPC 的位置與移動進度用「遊戲分鐘」推進，所以屬於狀態；跳字（「+2%」）、玩家走路補間等純動畫留在 `main.js`。
- 所有數值都放在 `src/data/config.js`。
- 每次修改後工作目錄都要能載入（使用者可能正在玩）。

## B0. Phase A 審查修正

| # | 內容 | 檔案 |
|---|---|---|
| 1 | 裝飾家具不可走：`BLOCKED_DECOR`（1F 沙發、矮桌、植物、飲水機；2F 馬桶、洗手台），`isWalkable` 會查它。新增 `src/core/pathfind.js`（BFS，可跨樓梯）。測試：從 START 能走到休息區內部、`g` 旁的廁所格、每個座位旁的走道、每個可互動物件旁的格子；裝飾格不可走 | `src/data/maps.js`、`src/core/movement.js`、`src/core/pathfind.js`、`tests/reachability.test.js` |
| 2 | `computeLayout(...)`（純函式）：依 `.stage` 實際大小、DPR、舞台在頁面上的位置算出整數倍、畫布尺寸、對齊裝置像素的位置。`.stage` 改成 flex 子元素佔滿剩餘空間；`ResizeObserver` + `matchMedia` 監看 DPR 變化 | `src/core/viewport.js`、`src/main.js`、`style.css`、`index.html` |
| 3 | `tileArt.js` 拆成 `src/data/art/{registry,tiles,furniture1F,furniture2F}.js`，`tileArt.js` 只負責組合與匯出 | `src/data/art/*` |
| 4 | `floorLabels(floor)` 每層快取；目前標籤只在內容改變時重算；面對物件的標籤若會蓋住教室長就移到教室長頭上，並限制在畫布內 | `src/core/labels.js`、`src/render/labels.js`、`src/main.js` |
| 5 | 門口：加上門框、寫著「歡迎」的地墊 | `src/data/art/furniture1F.js` |

## B1. 遊戲時間

- `config.js`：14:00–22:00、一天 300 秒（遊戲 1 分鐘 = 0.625 秒）、三個時段、每週 5 天、共 20 天、`maxFrameMs: 250`。
- `src/core/rng.js`：mulberry32，狀態是一個整數（`{ s }`），可序列化；`rand`、`randInt`、`pick`、`shuffle`、`chance`。
- `src/core/clock.js`：`createClock()`、`advanceClock(clock, dtMs, { speed })`（dt 先限制在 250 ms 再乘以 speed）、`clockInfo(clock)`（minuteOfDay、day、week、weekday、slot）、`formatTime`、`nextDay`。回傳事件：`slotStart`、`slotEnd`、`dayEnded`。`ended` 之後時鐘不再前進。
- 暫停：結算對話框開著、或分頁隱藏（`document.hidden`）時，`main.js` 不呼叫 `advanceClock`。
- `src/core/state.js`：`createGame({ managerId, seed })`、`serialize`、`deserialize`、`startDay`、`stepGame(state, dtMs, opts)`（推進時鐘＋學生＋老師，回傳事件給畫面）。
- 除錯：網址參數 `?speed=20` 讓遊戲時間快 20 倍（只影響遊戲時間，正式遊玩不加參數就是 1）。

## B2. 學生

- `src/data/names.js`：學生、老師名字。
- `src/core/students.js`：
  - `createStudents(rng)`：20 人，名字不重複，外型（性別、髮色、衣服顏色、膚色）隨機，滿意度 70–90，`weeklySessions: 2`。
  - `buildSchedule(students, roster, rng)`：每人每週 2 堂、不同天；每次挑目前負載最低的（星期, 時段）；座位從該時段空位隨機分配；時段上限 = min(15, 當天上班老師 × 4)。
  - `planDay(state)`：當天的課，決定出發時間（提早 5–15 分鐘；15% 機率遲到 1–10 分鐘）。
  - `updateStudents(state, prevMinute, minute)`：出發 → 從店門口外的人行道走進來、上樓、走到座位旁的走道 → 坐下；時段結束 → 起身結算（沒事 +2%）、本週回數 +1 → 走出去 → 消失。
  - `applySessionResult`：低於 60% 產生一筆 `parentMeeting` 任務（同一位學生只會有一筆）；低於 40% 休會，移出排課。
- `src/core/npc.js`：NPC 用遊戲分鐘推進路徑（`npcTilesPerGameMinute`），走樓梯格會換層到抵達格；NPC 不擋人，也不會被人擋，但不會穿牆或家具。
- 畫面：`src/data/npcArt.js` 產生學生（小孩，站／坐正面／坐背面，依外型換色）與老師（大人，7 種配色）像素圖。坐著的學生頭上畫 5 顆愛心：每顆 20%，**四捨五入到半顆**（10% 為單位）。下課時頭上跳出「+2%」。

## B3. 老師

- `src/core/teachers.js`：7 位老師；`buildRoster(rng)` 每天 3–4 位上班、每人每週上班天數平均；`slotStaff(state)` 有學生的時段派至少 2 位（最多 3 位）上 2F；其他人待在講師休息區。老師可以走暗門 X（`pathfind` 的 `allowBackdoor`），目前沒有事件使用。
- 上班的老師 14:00 在休息區；時段開始前 10 分鐘上樓，在座位區的走道慢慢走動；時段結束後回休息區。

## B4. HUD 與每日流程

- HTML 資訊列：第 N 天（第 W 週・星期X）、HH:MM、在籍 N 人、本週回數 N、目前時段；保留標籤按鈕；另一層樓事件提示的空位（`#offfloor`，目前隱藏）。
- 22:00 顯示「今日結算」（今日到課堂數、滿意度變化、休會名單）；按鈕或空白鍵 → 隔天 14:00，教室長回到櫃台起點。第 20 天後顯示「20 天結束」佔位畫面。

## 驗證

- `npm test` 全綠。
- Playwright（Edge）+ `?speed=20`：截圖 1F 學生進門、2F 上課中（坐著＋愛心＋老師）、今日結算對話框；console 無錯誤。截圖放 `scratchpad/phaseB/`。

## 除錯用網址參數

| 參數 | 作用 |
|---|---|
| `?speed=20` | 遊戲時間（時鐘＋NPC）快 20 倍（0.1–200）。教室長走路速度不變。資訊列會顯示紅色的「×20」。不加就是正常速度。 |
| `?seed=123` | 固定亂數種子（學生名單、排課、班表、到班時間都會一樣）。不加時用目前時間。 |
| `?debug=1` | 在主控台可以讀 `window.__game.state`（驗證腳本用）。 |

## 實作備註（與設計文件的差異）

- 愛心：每顆 20%，四捨五入到半顆（`heartStates`，10% 為單位）。坐著的學生頭上有深色底板，5 顆 5×4 的愛心。
- 學生在**起身離開座位**（時段結束）時結算滿意度並跳出「+2%」，然後才走下樓、走出店門。
- 老師上 2F 的人數：`min(上班人數, max(2, ceil(學生數 / 4)))`。時段容量 = `min(15, 當天上班老師 × 4)`，用**那一天**的班表（`slotCapacity(state, day, slot)`）。
- 排課把 40 堂平均分到 15 個（星期, 時段），每個時段 2–3 位學生。
- 班表每週一重新產生，接著 `rebalanceSchedule` 檢查容量：超過的課先移到同一天的其他時段，再移到別天有空位的時段。
- NPC 的移動用遊戲分鐘計算（學生每分鐘 2 格、老師 1.5 格），所以跟著 `?speed` 一起變快，也是存檔狀態的一部分。
- 玩家位置存在 `state.player`；走路補間、提示、跳字留在 `main.js`。
- 今日結算之後的自動存檔（§2）留到存檔／標題畫面那一階段。

## Phase B 審查後的修正

- 亂數分兩條：`state.rng.plan`（每天開始時用 `deriveSeed(seed, 'day', 第幾天)` 重設；排課、班表、到班時間、之後的事件）與 `state.rng.ambient`（老師站位、走動等外觀）。同一個種子在 30／60 fps 下 10 天的計畫與結果完全相同（有測試）。
- `stepGame` 把時間切成最多 5 遊戲分鐘的小步，一次 80 分鐘＝16 次 5 分鐘（有測試）。
- NPC 找不到路時留在原地、記住目的地、每一小步重試；`?debug=1` 時主控台記一次。換路線時保留正在走的那一步。
- 只有擋住畫面的頁面（結算、結束、之後的標題畫面）會暫停時鐘；事件對話框不暫停（§3）。`blockingScreen(state)` 決定讀檔後要不要重新顯示結算。
- 存檔版本改成 2（rng 格式改變）。
