# Phase E：區管加分任務（M1–M10）、經理查店（M11）、結局分數列 Implementation Plan

**Goal:** 依設計文件 §9.1（加分任務）、§9.2（經理查店）、§12（missions／managerVisit 測試）完成 Phase E。

**原則**
- `src/core/missions.js`、`src/core/managerVisit.js` 純邏輯（沒有 DOM），所有數值在 `CONFIG.missions`／`CONFIG.manager`。
- 決定性：
  - 加分任務的抽題用 `createRng(deriveSeed(seed, 'mission', 天))`（不消耗 `rng.plan`，每天的計畫不變）。
  - 經理來訪日在 `createGame` 用 `deriveSeed(seed, 'managerVisit')` 決定；走動、碎碎念間隔、台詞用 `deriveSeed(seed, 'mgr…', 天, 分鐘)`。
  - 經理的決定都在檢查點（每 5 遊戲分鐘）做；「看到事件」用**邏輯位置**（路徑＋出發時間算出來的格子），不看畫面上的補間位置，跟畫面更新頻率無關。
- 計數器 `state.tally`（`src/core/tally.js`，沒有 import）：`timeouts`、`soothes`、`interviews`、`enrolls`、`trash`，每筆記絕對分鐘。任務判定看「期限內」的筆數。
  - `timeouts`：事件與系統任務逾時（玩家自己開的預約 `ephemeral`、加分任務本身不算）。
  - `soothes`：選了 tag 有 `soothe` 的選項、對象是學生、擲骰沒失敗、而且 `targetSatisfaction` 合計 > 0。
  - `trash`：`trashDone`（親自倒完）時記下分鐘；颱風的 `autoCompleteTrash` 不經過這裡 → M10 不算。
- `SAVE_VERSION` 4 → 5（新增 `missions`、`manager`、`tally`）。

## E1. 加分任務

- 資料 `src/data/missions.js`：`MISSIONS`（M1–M10 題庫＋M11）。有動作的任務（M1、M4、M5、M6）帶 `instance`（事件格式：`steps`／`roll`，`category: 'mission'`），由 eventEngine 以 `kind: 'mission'` 執行；完成效果 `missionDone`。
- `core/missions.js`
  - `missionDay(day)`：第 1、3、…、19 天。
  - `isEligible(state, m, day)`：M1 有滿意度 ≥ 90% 的在籍學生；M3 有 < 70% 的；M10 期限（當天、隔天）內有倒垃圾日。其他永遠符合。
  - `drawMission(state, day, rng)`：先「沒抽過且符合」，沒有就「符合」（允許重複）。
  - `issueMission(state)`（`startDay` 在週目標之後呼叫）：寫紀錄 `{ n, id, title, points, day, issuedAbs, deadlineAbs = 隔天 22:00, status, bind }`、訊息匣、需要時建立任務實例。M3 用同一條亂數指定學生。
  - `missionsTick(state)`（每個檢查點，在 22:00 收尾之後）：M2 期限內有逾時就失敗、到期成功；M3 學生（含本堂累積）≥ 80% 成功、休會就失敗；M7 面談 ≥ 2；M8 安撫 ≥ 3 位不同學生；M9 入會 ≥ 1；M10 19:10 前親自倒完；到期沒完成 → 失敗。
  - `completeMission`：加分＝所有完成任務分數加總，上限 +10 → `state.bonus.missions`。
  - `missionStatus(state)`：HUD 用（目前任務、進度、期限文字）。
- M5：5 個固定地點（1F 櫃台 → 海報區 → 影印機 → 2F 書櫃 → 倉庫），依序拍照；畫面在每個還沒拍的地點畫小相機，目前那一個會跳動。
- M1：地點 `{ kind: 'seat', pick: 'happy' }` = 正在上課、滿意度 ≥ 90%、還沒問過的學生座位；擲骰 50%（tag interview），被拒絕就記下來換人。

## E2. 經理查店

- `state.manager`：`{ day, plannedDay, status: 'scheduled'|'visiting'|'left'|'cancelled', mood, log, … }`。
- `planManagerVisit(seed)`：第 6–18 天。
- `postponeForClosure(state, day)`（A7 在 Phase F 呼叫）：來訪日變成停課日 → 順延到下一個不停課的工作天；超過第 19 天 → 取消（沒有評語、沒有 M11）。順延後若跟訪查同一天 → 訪查往後一天。
- A1 訪查排程（eventEngine `scheduleInspection`）：剛好排在經理來訪日 → 改到下一個工作天。訪查記 `prepDay`（訪查前一天，垃圾旗標從那天 19:00 算）。`rescheduleInspection` 會一起移動準備任務的期限。
- `managerTick(state, minute)`（每個檢查點）：
  - 14:00（`startDay`）：M11 進訊息匣與任務紀錄。
  - 15:00：從門口進來（訪客 NPC `look: 'manager'`）；之後在 1F／2F 的固定點之間走動、停 5–15 分鐘。
  - 每 40–60 分鐘：走向教室長（靠近 2 格內）。教室長在忙 → 在旁邊等；不忙 → 碎碎念（`rant.phase = 'talk'`），畫面打開對話框（時鐘不停）。「乖乖聽完」：忙 5 分鐘、心情 +1；「找藉口溜走」：心情 −1。10 分鐘沒回應視同溜走。追了 30 分鐘追不到就放棄這次。
  - 看到 4 格內（同一層、切比雪夫距離）的「！」（事件、系統任務，各一次）：−1。在場期間有逾時：每個 −2。
  - 21:00：離開；心情限制在 −3..+3 → `state.bonus.comment`，評語文字分負／零／正；M11（在場期間零逾時）判定。
- 前一天 22:00：訊息匣「明天經理要來」，結算畫面也顯示（看順延後的日期）。

## E3. 畫面

- 目標欄下方：目前的加分任務（標題、進度、期限）；經理來訪日另一列（M11）。小標籤模式只顯示短標題。
- 訊息匣上方：加分任務紀錄（✓／✗／進行中、分數、累計 / 10）。
- 事件標記：加分任務用金色星星泡泡；M5 用小相機。
- 經理：西裝、灰髮、禿頂、鬍子、眼鏡、資料夾。碎碎念對話框（15 句）。
- 結局分數表：「區管加分任務」（完成 N 項、上限 10）、「經理評語」（評語文字或「這次沒來」）。

## 測試

- `tests/missions.test.js`：發放日、抽題（優先不重複、條件不符不抽、全部抽過允許重複、決定性）、每個任務的完成判定、M10 不算自動完成、+10 上限、期限失敗、資料格式。
- `tests/managerVisit.test.js`：日期在 6–18、決定性、`postponeForClosure`（順延、連續停課、超過 19 取消）、訪查撞期、心情限制、碎碎念間隔 40–60、聽完／溜走、看到「！」、逾時 −2、M11。
- 擴充 `tests/sim.events.test.js`：機器人回應碎碎念；加分任務／經理不變量；60／30 fps 結果相同。
- 壓力測試（scratchpad/phaseE/stress4.mjs）：多種子、隨機畫面長度、存讀檔。

## 瀏覽器驗證（Playwright＋Edge）

任務通知＋目標欄、M5 相機標記、經理走進來與碎碎念對話框、結局分數列；寬度掃描（地圖不能被蓋住）；主控台沒有錯誤。截圖存 scratchpad/phaseE。
