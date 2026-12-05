# Phase C：事件引擎＋系統任務＋前 12 個事件 Implementation Plan

**Goal:** 依設計文件 §3、§5、§6、§7、§10 加入資料驅動的事件引擎（C1）、聯絡家長面談等系統任務（C2）、前 12 個事件（C3）與事件 UI（C4）。

**原則**
- `src/core/eventEngine.js` 純邏輯、不碰 DOM；事件內容全部寫在 `src/data/events.js`、`src/data/tasks.js`，引擎不寫死個別事件（只有 `special` 處理函式與具名的條件／效果）。
- 事件實例存在 `state.events.active`（可序列化：id、defId、綁定對象、開始／期限、目前步驟、旗標）。
- **決定性**：`stepGame` 的小步不會跨過「每 5 遊戲分鐘」的檢查點（`CONFIG.events.checkEveryMinutes`），在檢查點上依序做：逾時 → 綁定對象失效 → 持續扣分（T4）→ 系統任務／預約到場 → 觸發擲骰。觸發的亂數用 `createRng(deriveSeed(seed, 'ev', day, minute))`，只看（種子, 天, 檢查點），跟畫面更新頻率、玩家之前的選擇都無關。期限都是 5 的倍數，所以逾時一定發生在檢查點上。玩家選項的擲骰用 `state.rng.plan`（本來就跟玩家行為有關）。
- 事件對話框不暫停時鐘；只有 summary／final／title 會暫停。
- 所有數值：引擎層級放 `config.js`（`CONFIG.events`、`CONFIG.meetings`、`CONFIG.inspection`、`CONFIG.visitors`），個別事件的數字放在事件資料裡。

## C1. 事件引擎（`src/core/eventEngine.js`）

**資料格式**（§7）：`id, category, title, trigger { window:[start,end] | slots, weekdays, perDay, minDay, maxPerDay, maxPerGame, requires[] }, location, timeoutMinutes, tags, text, choices[] | steps[], onStart, onTimeout, drain, special`。
- 單步驟事件內部正規化成 `steps: [{ id: 'main', location, text, choices }]`。
- `trigger.perDay`：「一天期望觸發幾次」，換算成每個檢查點的機率 `perDay / 檢查點數`（方便平衡）。
- 選項：`text, costMinutes, effects, roll { base, tag }, onSuccess / onFail { effects, text, next }, next, result, when`（`when`：選項顯示條件）。
- 文字樣板：`{student}`、`{teacher}`、`{bookToday}`、`{bookTomorrow}` 等。

**實例**：`{ id, defId, kind: 'event'|'task', bind { studentId, seat, teacherId, npcId, taskId, apptId }, startedAbs, deadlineAbs, step, flags, ephemeral }`。時間用「絕對分鐘」`(day-1)*1440 + minute`，可以跨天（訪查準備任務）。

**觸發**：同時最多 `maxActive`（3）個「事件」（系統任務另計）、兩次觸發至少間隔 `minGapMinutes`、同一個事件不重複、同一個學生／老師／NPC 不會同時被兩個實例綁定。條件（`requires`）是具名函式：`studentSeated`、`teacherResting`、`teacherUpstairs`、`anyEnrolled`、`notLastDay`、`noInspection`、`canEnroll`、`canAddSession`；會綁定對象的條件用檢查點亂數挑人。

**地點**：`seat`（綁定學生的座位）、`tile`（物件 id，或自訂格子：`toilet`）、`npc`（綁定的 NPC）、`floor`（整層，任何地方互動）、`global`（不用走過去）。`eventAt(state, player)`：面前的格子／NPC／所在樓層 → 要開哪一個實例。

**選擇**：`choose(state, instId, index)`：
- 教室長在忙（`player.busyUntil`）就不能選。
- `costMinutes` × 角色 `facilityTimeMult`（tag `facility`）→ `player.busyUntil`，期間不能移動、時鐘照走。
- 擲骰：`roll.base`（tag `interview` 加 `interviewBonus`，上限 0.95）。
- 效果：滿意度增加量（tag `soothe`）× `sootheMult`。
- 有 `next` → 換步驟（倒數共用）；沒有 → 結束，記進歷史。

**效果**（宣告式，`applyEffects`）：`targetSatisfaction`、`nearbySatisfaction`（座位 2 格內）、`allSeatedSatisfaction`、`allEnrolledSatisfaction`、`enroll`、`withdraw`、`weeklySessions`、`interviewsDone`、`meetingResolved`、`setFlag`／`dayFlag`、`spawn`、`teacherAbsent`、`teacherReturn`、`capacityBonus`、`rescheduleOverflow`、`hireTeacher`、`npcGoto`、`visitorLeave`、`studentReturn`、`book`、`scheduleInspection`、`inspectionResult`、`special`。
- 坐在座位上的學生：滿意度變化累積到這堂課的 `delta`（下課時套用，§6），愛心立即顯示「目前＋累積」，頭上跳字。
- 逾時：套用 `onTimeout`，移除，畫面顯示提示。綁定的學生下課離開 → 視同逾時。
- 一天結束：沒有跨天期限的實例直接移除（不罰）。

**測試**（`tests/eventEngine.test.js`）：觸發決定性（同種子、不同 fps → 同一串事件）、requires、逾時、擲骰＋tag 加成、steps/next、costMinutes 鎖定、效果、同一對象不重複、上限、事件進行中存檔還原。`tests/eventsData.test.js`：資料格式檢查（必要欄位、地點存在、單步驟 2–3 個選項、`next` 指向存在的步驟、效果名稱都認得）。

## C2. 系統任務（`src/data/tasks.js`）

- **聯絡家長面談**：Phase B 的 `parentMeeting` 任務 → 檢查點自動產生 `meetingCall` 實例（電話，期限到當天 22:00；逾時 −3%，隔天再出現）。選「約今天 HH:MM」／「約明天 HH:MM」（14:00–16:30）→ `state.appointments`。
- 約定時間到：家長 NPC 從店門口走到面談桌 → `meetingInterview`（面談桌，20 分鐘，roll tag interview）：成功 +15%、清除 `meetingPending`；不論成敗 `week.interviewsDone +1`。逾時：家長離開，−5%，任務回到「待聯絡」。
- **玩家自己約**：電話旁沒有事件時互動 → 選單「約家長面談」→ 學生清單（依滿意度排序）→ 同一套預約流程（`meetingBook`，未選擇就關掉則取消）。
- HUD 顯示「面談 N」（本週）。
- **訪查準備**（A1 產生）：整理海報區、打掃廁所、倒垃圾（19:00 之後，2F 廁所垃圾桶 → 1F 垃圾桶）。隔天 15:00 訪查員到場（`inspectionVisit`）。

## C3. 前 12 個事件

T1 老師分手請假、T3 新老師面試＋試教、T4 老師從暗門偷溜、S1 學生突然哭、S4 忘記帶課本、S5 躲在廁所玩手機、S9 想多上一堂課、P1 家長來電問成績、P2 家長沒預約直接上門、A1 政府機構通知明天訪查（含 7.2 特殊機制）、A3 影印機卡紙、G1 路人在看海報。

- 臨時 NPC（家長、路人、應徵者、訪查員）：大人像素圖的新配色，從店門口走進來、站在地點、事後走出去（`src/core/visitors.js`）。
- T1：老師當天請假 → 當天容量變小（`slotCapacity` 扣掉請假老師、加上代課／自己顧的加成）。選項：找代課（擲骰）、打給家長調課（把超出容量的課移到當天其他時段或本週其他天）、自己上 2F 顧班（花時間）。時段開始時仍超出容量 → 多出來的學生沒人顧，扣滿意度。
- T4：老師從休息區走到暗門 X 站著，期間 2F 坐著的學生每 5 分鐘 −1%。
- A1：記錄訪查日（下一個工作天 15:00），三項旗標（海報、垃圾、廁所），結果影響全體滿意度並記錄在 `state.inspections`（Phase D 計分用）。

## C4. UI

- 事件標記（canvas）：地點上方「！」泡泡＋縮小中的倒數圓環，會脈動；另一層的事件在 HUD 顯示「⬆ 2F 有事件 (n)」。
- 對話框（`src/render/dialog.js`）：舞台下方、像素風框線；標題＋內文＋選項；↑/↓＋空白鍵／Enter、數字鍵 1–3、滑鼠；不暫停時鐘；開著時方向鍵控制選項；Esc 關閉；實例消失或地點不符時自動關閉。
- 事件紀錄面板（可收合，J 鍵）：進行中的事件與剩餘時間、最近的結果。
- 忙碌進度條：教室長頭上。
- 滿意度跳字。

## 實作紀錄（審查後）

- **A1 沒有 `special` 處理函式**：訪查完全用宣告式效果完成——`scheduleInspection`（記錄 `state.inspection`、產生 `prepPoster`／`prepToilet`）、`inspectionFlag`（準備任務完成時設旗標；做完的時間超過訪查時間就不算）、`inspectionResult`（訪查員那一步：算分、套用全體滿意度、寫進 `state.inspections`）。19:00 後的 `prepTrash` 與隔天 15:00 的 `inspectionVisit` 由引擎的系統任務檢查產生。
- 實際使用的效果名稱：`targetSatisfaction`、`nearbySatisfaction`、`allSeatedSatisfaction`、`allEnrolledSatisfaction`、`enroll`、`withdraw`、`weeklySessions`、`interviewsDone`、`meetingResolved`、`flag`、`dayFlag`、`teacherAbsent`、`teacherReturn`、`capacityBonus`（代課，整天）、`coverSlot`（教室長自己顧，只加那一堂）、`rescheduleOverflow`、`hireTeacher`、`npcGoto`、`visitorLeave`、`studentReturn`、`book`、`apptDone`、`apptMissed`、`scheduleInspection`、`inspectionFlag`、`inspectionResult`；`onStart` 專用：`visitor`、`applicant`、`sneakOut`、`studentAway`、`incident`。
- 選項欄位另外有 `dismiss`（「晚點再打」：關掉對話框，什麼都不變）；步驟欄位 `waitFor: 'visitor'`（訪客走到面談桌之前不能處理）；定義欄位 `endsWithDay`（期限不超過當天 22:00）、`ephemeral`、`keepVisitor`。
- **決定性**：學生「邏輯上坐好」看 `seatAt`（出發時間＋路徑長度÷速度；NPC 產生時補走這個小步多過的時間），S5 離座／回座看 `away`／`backAt`；老師的條件看派班表（`wantsUpstairs`），訪客看 `arriveAt`。畫面上的位置只是外觀。
- 面談：同一位學生只會有一個預約；面談桌被佔用超過 `maxArrivalDelay`（60 分）家長改天再約；沒處理的面談在 22:00 逾時，任務回到待聯絡。休會學生的事件、預約、本週加課都會清掉。

## 除錯

- `?debugEvent=S1`（可逗號分隔）：條件符合時強制產生該事件（每個檢查點重試，直到成功）。
- `?debug=1`：`window.__game.state`、`window.__game.spawn(id)`。

## 驗證

- `npm test` 全綠；`tests/sim.events.test.js`：機器人玩 20 天（事件一出現就「瞬間走到」選第一個可選的選項），檢查不變量（沒有 NaN、滿意度 0–100、在籍數一致、沒有卡住的事件、同一對象不重複、面談有計數、不同 fps 結果相同）。
- Playwright（Edge）＋`?speed=`、`?seed=`、`?debugEvent=`：2F 的事件標記、對話框、電話預約選單、家長在面談桌、訪查員。截圖在 scratchpad `phaseC/`，console 無錯誤。
