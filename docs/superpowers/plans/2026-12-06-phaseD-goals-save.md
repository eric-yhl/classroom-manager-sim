# Phase D：每週目標、倒垃圾、評分／結局／Game Over、存檔與標題畫面 Implementation Plan

**Goal:** 依設計文件 §2（每天結算後自動存檔）、§8（每週目標、倒垃圾、難度表）、§9（評分、評等、結局、提早 Game Over）、§9.1（訊息匣）、§11（存檔、標題畫面）、§12（goals 測試）完成 Phase D。

**原則**
- `src/core/goals.js` 純邏輯（不 import eventEngine，避免循環），所有數值在 `CONFIG.goals`／`CONFIG.score`。
- 決定性：週目標的亂數用 `createRng(deriveSeed(seed, 'goals', 週))`（只看種子與週數，屬於 plan 類的「計畫亂數」，但不消耗當天 `rng.plan`，所以既有的排課／到班結果完全不變）。倒垃圾任務在 19:00 檢查點產生，逾時在 19:30 檢查點，跟畫面更新頻率無關。
- 狀態仍是純資料；`SAVE_VERSION` 3 → 4。

## D1. 每週目標（`src/core/goals.js`）

- `state.week.goals`（週一 14:00 `startDay` 產生；第 1 週在 `createGame`）：
  `{ difficulty, interviews, rotating: 'sessions'|'enrolled', sessions, enrolledGain, enrolledAtStart, trashTarget: 2, trash: { [day]: { status: 'pending'|'done'|'failed'|'auto', minute } } }`
- 難度表（§8）：normal 面談 4 或 5（隨機）／回數 ≥ 42／在籍 +1；hard 5／44／+2；easy 4／41／+1。
- `state.nextWeekDifficulty`：事件（A5、G8，Phase F）可以設定；下週一套用後重設為 `'normal'`。
- `goalProgress(state)` → 三項 `{ id, label, value, target, met }`，HUD 與結算共用。
- 週五 22:00（`subStep` 收尾時）`evaluateWeek`：達成數 0–3 → 週分數 10/6/3/0，寫入 `state.goalHistory`。
- 訊息匣 `state.inbox`：`{ id, day, minute, from, title, text }`；週一 14:00 區管訊息（本週目標）。畫面只做右上角的信封＋通知（不擋畫面、不暫停）。

## D2. 倒垃圾（系統任務 `trashRun`）

- 週二、週四 19:00 檢查點產生（同一天只產生一次；`auto` 的那天不產生），期限 30 分鐘（19:30）。
- 步驟 `collect`：地點是「還沒收的垃圾桶」（tile target 可以是陣列，已收的跳過），任意順序；選項「綁好垃圾袋」收面前那個（`collectBin`），兩個都收了自動前進到 `door`（步驟的 `advance`）。
- 步驟 `door`：新的 tile target `entrance`（1F 門口 E 格，站在上面或面對都算）→ `trashDone`。
- 逾時：`allSeatedSatisfaction −10`，這次不算（`failed`）。
- 教室長頭上顯示提著的垃圾袋（1–2 袋）。
- `autoCompleteTrash(state, day)`：颱風停課日（A7，Phase F）直接算完成，收掉進行中的實例。
- A1 訪查的「垃圾」旗標：`state.bins[桶] = 清空的絕對分鐘`；訪查前一天 19:00 之後、訪查前兩個桶都清空過 → `flags.trash = true`。訪查前一天是倒垃圾日 → 不另外產生 `prepTrash`（倒垃圾就同時滿足）。`prepTrash` 也改用 `collectBin`。

## D3. 評分、結局、Game Over

- `computeScore(state)`：每週目標（加總，最多 40）＋招生（6×人，最多 30）＋平均滿意度 × 0.3（四捨五入，最多 30）＋加分任務（`state.bonus.missions`，最多 10，Phase E）＋經理評語（`state.bonus.comment`，−3..+3，Phase E）。
- `gradeOf(total)`：S ≥ 90、A ≥ 75、B ≥ 60、C ≥ 40、D < 40。
- 提早結束：在籍 < 10（每個小步檢查，立即結束）；連續 2 週失敗（0–1 項），第 1 週不算；第 4 週結束剛好成立時走正常結局。連續失敗在週五結算時記下 `state.pendingGameOver`，結算畫面顯示，按繼續才進 Game Over。
- `state.ending = { kind: 'graded'|'gameover', reason, grade, score, stats }`，`state.finished = true`。
- 結局畫面：分數明細表、評等、結局文字＋像素插圖（canvas，用既有角色像素圖＋小道具），按鈕「再玩一次」「回標題」。

## D4. 存檔／標題畫面

- `src/core/save.js`（注入 storage，可以在 Node 測）：`saveGame`、`loadGame`（`{ state }` 或 `{ error: 'none'|'corrupt'|'version' }`）、`savePreview`、`clearSave`；全部 try/catch。
- 每天結算按「繼續」→ `advanceDay` → 自動存檔（新的一天 14:00）；遊戲結束 → 刪掉存檔。
- 標題畫面：像素風標題＋插圖、「新遊戲」→ 選角色、「繼續」（有存檔才出現，顯示第幾天與教室長）、操作說明。有存檔時按新遊戲 → 頁面內確認框。舊版／損毀存檔：忽略並顯示訊息。讀檔用 `blockingScreen(state)`。

## D5. 今日結算

- 本週目標進度、今天的倒垃圾結果、面談、入會／休會、平均滿意度變化（`today.avgStart` → 現在）。
- 週五：本週評價（達成數、得分），連續失敗警告「再一週未達標就會提早結束」，或提早結束的預告。

## 測試

- `tests/goals.test.js`：週目標產生（難度表、決定性）、進度、評價分數、`nextWeekDifficulty`、評分（上限、邊界 90/75/60/40）、Game Over（在籍 < 10、連續兩週、第 1 週不算、第 4 週剛好成立 → 正常結局）。
- `tests/trash.test.js`：週二 19:00 出現、任意順序、門口、19:30 逾時扣分不算、成功計數、`autoCompleteTrash`、訪查垃圾旗標（倒垃圾日不產生 prepTrash）。
- `tests/save.test.js`：存讀、版本不符、損毀 JSON、storage 丟例外、預覽。
- 擴充 `tests/sim.events.test.js`：機器人會倒垃圾，檢查週評價、分數、結局、決定性（60/30 fps 相同）；沒有玩家的局會提早結束。

## 瀏覽器驗證（Playwright＋Edge）

標題 → 新遊戲 → 高速玩一天 → 結算 → 重新整理 → 繼續；倒垃圾全程；強制 Game Over；20 天跑到結局（S 與 D）。截圖存 scratchpad/phaseD。
