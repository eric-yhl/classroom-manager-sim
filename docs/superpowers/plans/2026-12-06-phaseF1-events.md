# Phase F1：其餘 29 個事件（含 7.2 特殊機制） Implementation Plan

**Goal:** 依設計文件 §7.1、§7.2、§8（A5／G8 難度）、§9.1／§9.2（停課日的掛鉤）加入剩下的 29 個事件：
T2、T7、T8、T9、S2、S3、S6、S7、S8、S10、P3–P10、A4、A5、A6、A7、A9、G2–G6、G8。完成後 `events.js` 共 41 個事件。

**原則**（沿用 Phase C–E）
- 事件內容全部是 `src/data/events.js` 的資料；引擎只多出具名的條件／效果，以及用 `special` id 註冊的處理函式（`SPECIALS`）。
- 決定性：觸發、逾時、持續扣分、特殊機制的計時都在檢查點（每 5 遊戲分鐘）。觸發亂數 `deriveSeed(seed, 'ev', 天, 分鐘)`；雨天 `deriveSeed(seed, 'rain', 天)`；颱風停課日的快轉在 `advanceDay` 裡用 `advanceGame` 跑完整天的檢查點。玩家選項的擲骰仍用 `rng.plan`。
- 地圖永遠不被 HTML 面板蓋住；停電的暗色遮罩、蟑螂、雨是畫在 canvas 上的「遊戲畫面」，不是面板。
- 對話框不暫停時鐘。
- `SAVE_VERSION` 5 → 6（新增 `closedDays`、`timers`、`today.closed／rainy`、老師 `leaveBonus`）。

## F1-1. 引擎擴充（`src/core/eventEngine.js`）

**觸發**
- `trigger.windows: [[start, end], ...]`（多個時段，例如每堂課開始前、下課那一刻）。
- `trigger.bonus: 'teacherLeave'`：每個檢查點的機率再加上「在班老師的 `leaveBonus` 合計 ÷ 檢查點數」（T8 答應後請假機率 +10%）。
- 同一個檢查點依「用檢查點亂數洗牌」的順序檢查定義（事件變多之後，排在前面的事件不會一直佔便宜）。
- 停課日（`today.closed`）不觸發事件、不產生打電話約面談的任務。

**新條件（`REQUIRES`）**：`seatedNeighbor`（綁定旁邊 2 格內另一位坐著的學生 `otherId`）、`teacherDueSoon`（下一堂要上 2F、還在休息區的老師）、`teacherCanExtend`（容量還是 4）、`studentLeaving`（剛下課要離開的學生）、`happyEnrolled`（滿意度 ≥ 90%）、`lowSatEnrolled`（< 75%）、`copierIdle`、`toiletOk`、`notClosedTomorrow`、`noManagerToday`、`rainyDay`、`noNotesYet`、`teachersGrumpy`（今天還沒收到點心）。`boundSet('studentId')` 也把 `otherId` 算進去。

**新選項條件（`CONDITIONS`）**：`globalFlag:<名稱>`（G4 的筆記）、`callsLeft`。（原本列的 `notGlobalFlag`、`studentWaiting` 沒有事件用到，Phase F2 從計畫移除。）

**新效果**：`otherSatisfaction`、`areaSatisfaction`（座位本身＋2 格內）、`teacherCapacity`、`teacherLeaveBonus`、`teacherLate`／`teacherArrive`（T2：老師還沒到，畫面上先藏起來，到了從店門口進來）、`teacherHold`（T9：老師在 2F 停住）、`leaveEarly`（S7：這堂直接結算，算 1 堂回數，從門口離開）、`pickupLate`／`pickedUp`（P4：下課後留在門口等）、`nextWeek: 'hard'|'easy'`（A5／G8；hard 優先）、`globalFlag`、`visitorLook`（P10 借傘後換成撐傘的家長）、`extendDeadline`、`special`（呼叫定義的 special 處理函式）。

**步驟欄位**：`carry`（教室長手上拿的道具：手電筒、殺蟲劑、馬桶吸盤、點心盒、急救箱）、`waitMinutes`（G2 試聽：要等一段時間才能處理下一步）。
**定義欄位**：`special`、`resolveOnTimeout`（A5：時間到就是區管到了，不算逾時、不算 M2／M11 的逾時）。（`outlivesClass` 沒有實作：P4 用 `studentLeaving` 綁定剛下課的學生，不需要；Phase F2 改用步驟的 `afterClass` 與定義的 `onClassEnd`。）
**選項欄位**：`notes: true`（G4 解鎖的隱藏選項，`when: 'globalFlag:oldNotes'`；單步驟事件「一般選項」仍是 2–3 個，另外最多 1 個隱藏選項）。
**計時器** `state.timers`：`{ at, kind, ... }`，檢查點處理（P6 家長聊完才離開、A5 區管看完才離開）。

## F1-2. 特殊機制（`SPECIALS`，§7.2）

| id | 事件 | 機制 |
|---|---|---|
| `parentChat` | P6 | 被抓住：教室長鎖定 30 遊戲分鐘（`busyUntil`，不受能力加成），學生滿意度大增；家長在旁邊聊到鎖定結束（計時器）才走 |
| `districtVisit` | A5 | 「區管 N 分鐘後到」：全館倒數；時間到（或玩家請他早點來）時數「看得到的未處理事件」，每件在座學生 −2%（最多 −6%），有任何一件 → `nextWeekDifficulty = 'hard'`；陪同巡店可以抵一件 |
| `blackout` | A6 | `isDark(state)`：A6 還在第一步（找手電筒）就是暗的（直接從實例推導 → 存讀檔一致）；畫面套暗色遮罩，教室長周圍半徑 2 格有光；拿到手電筒後恢復，接著到 1F 電箱（櫃台）推上總開關；停電期間在座學生每 5 分鐘 −1% |
| `typhoon` | A7 | 第 20 天不觸發。下一個工作天加入 `state.closedDays`；建立系統任務 `typhoonCalls`（停課那天有課的每位學生家長，一通一通打或用 LINE 群組一次通知（擲骰），22:00 前沒打到的學生 −3%）；那天的面談預約取消（任務回到待聯絡）；`postponeForClosure`（經理）；訪查順延（遇到經理再往後）。停課日：`startDay` 標記 `today.closed`，沒有學生、沒有老師、不算回數；倒垃圾日 `autoCompleteTrash`；`advanceDay` 直接 `advanceGame` 跑到 22:00（所有檢查點照跑：22:00 的經理預告、加分任務判定、週五評價都會發生），然後顯示結算（「颱風停課」） |
| `roaches` | A9 | A9 還沒噴殺蟲劑前，2F 坐著的學生改成「站在椅子上」的圖；在座學生每分鐘 −0.4%（每個檢查點 −2%）；在倉庫拿殺蟲劑（手上拿著）→ 回 2F 噴 |
| `oldNotes` | G4 | `state.flags.oldNotes = true`：S2、P1、A3、P5 多出一個隱藏的好選項（📜） |

## F1-3. 事件資料（29 個）

數值、時段、文字都放在事件資料；引擎層級的數值放 `CONFIG.specials`。
- tag：`soothe` 放在 S2、S6、S7（事件層級）與 S3、S10 的安撫選項；`facility` 放在 A4、A6、A9、T7；`interview` 擲骰放在 P3、P5、G2、G3、G6。
- 雨天：每天用 `deriveSeed(seed, 'rain', 天)` 決定（約 20%），雨天才會有 P10，畫面上店門口外面下雨。

## F1-4. 畫面

- 新的臨時 NPC 外型：淋濕的家長（`wetParent`）、撐傘的家長（`umbrellaParent`）、提點心盒的家長（`snackParent`）、區管（`district`）。
- 站在椅子上的學生（A9）、蟑螂（在 2F 地板上亂跑，純外觀）、暗色遮罩（A6）、手上的道具圖示、雨。
- 全館事件（A5）：上方資訊列顯示「！全館：…（按 E）」。
- 結算：停課日的說明；颱風預告（明天停課）。
- 對話框：隱藏選項前面加 📜。

## 測試

- `tests/eventsData.test.js`：41 個事件、每類數量（7/10/10/7/7）、隱藏選項規則、tag 規則、新效果／條件都認得。
- `tests/specials.test.js`：P6 鎖定、A6 暗的生命週期（含存讀檔）、A7 停課（closedDays、打電話任務、經理順延、訪查順延、倒垃圾自動完成、快轉、22:00 預告、第 20 天不觸發、停課日沒有學生／事件）、A9 扣分與清除、G4 解鎖、A5／G8 下週一套用難度。
- `tests/eventsF1.test.js`：每個新事件都可以產生、選第一個選項不會壞、S7 算回數、P4 留在門口、T8 容量、T2 老師晚到、S8／S3 綁兩位學生。
- 擴充 `tests/sim.events.test.js`：41 個事件都出現過（多個種子合計）、決定性（60／30 fps）、颱風日。
- 壓力測試 `scratchpad/phaseF/stress6.mjs`：240 個種子、隨機畫面長度、存讀檔、停課日、停電、蟑螂；決定性。

## 瀏覽器驗證（Playwright＋Edge）

`?debug=1&debugEvent=…`：P6、A6（暗）、A7（停課日結算）、A9（蟑螂＋站著的學生）、G4 隱藏選項，以及幾個一般事件；寬度掃描；主控台沒有錯誤。截圖存 scratchpad/phaseF。

## 實作紀錄

- **事件一定在當天結束**：事件（不是系統任務）的期限一律不超過當天 22:00（`createInstance`）。自然觸發的窗口本來就不會超過；這是給除錯／強制產生用的保險（壓力測試抓到：21:55 強制產生的 A6 會讓隔天一早還是暗的）。
- **洗牌的觸發順序**：41 個事件之後，固定順序會讓排在前面的事件（S1、P1）一直佔便宜，所以每個檢查點用同一條檢查點亂數洗牌（仍然只看種子＋天＋分鐘，跟畫面更新頻率無關）。
- **測試開關** `state.events.noTriggers`：只測到班、倒垃圾、回數的舊測試關掉隨機事件（例如颱風會讓那天停課），新事件由測試自己產生。
- **性別一致**：台詞說「媽媽」「爸爸」的事件用 `mom`／`dad` 外型（P3 爸爸、P5／P6 媽媽），P9 點心盒都是媽媽、P10 淋雨的是爸爸。
- **等對方走到**：S6（跌在樓梯口）、S7（到門口等家長）、P8（躲進廁所）的 NPC 步驟加上 `waitFor: 'visitor'`，人還在路上時不能處理。
- **A5 與經理同一天不會出現**（`noManagerToday`），最後一週不出現 A5、G8（下週難度沒有意義）。難度：A5 的 `hard` 優先，G8 的 `easy` 不會蓋掉。
- **A7 的打電話任務**是一個實例（`bind.callees`／`called`），一通一通打或 LINE 群組（60%，失敗時大約一半的家長沒看到 −3%）；22:00 沒通知到的每位 −3%，整個任務算一次逾時。
- **停課日**：`advanceDay` 在 `startDay` 之後直接 `advanceGame` 跑完整天，所以 22:00 的經理預告、加分任務判定、週五評價都照常；結算標題加「颱風停課」。前一天的結算顯示「明天颱風停課」。
- 平衡（`scratchpad/phaseF/stress6.mjs`，240 個種子）：每天約 5.3 個事件；機器人「勤快」（95% 處理、瞬間移動）中位數 91 分（S 42／A 17／B 4／D 6），「隨便」40 分、「隨機」53 分、完全不玩的 54/60 在籍跌破 10 人提早結束。
