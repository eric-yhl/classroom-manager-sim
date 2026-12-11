# 音效、分享、每日挑戰、前輩短評、PWA（2026-12-10）

> **2026-12-11：每日挑戰已經拿掉**，改成結局的「這局遇到的事」和分享的一行，見最後一節。下面第 3 點是當時的設計，留著當紀錄。

分支 `juice-share-daily`（從 master 2ef8889）。五個功能，各自一個 commit，最後一個 docs commit。

## 設計與決定

1. **前輩短評**（`src/core/mentor.js`）
   - 資料：選項的 `tip`（沒擲骰的爛選項，或擲骰選項失敗／成功都適用的那句）、擲骰失敗的 `onFail.tip`。
     71 句，分散在 `events.js`（64）、`tasks.js`（6）、`missions.js`（1），每一句針對那個情況說「為什麼不好、怎麼做比較好」。
   - 規則 `mentorTip(def, choice, { success, failed })`：擲骰失敗 → `onFail.tip` → `tip` → 分類預設；
     結果扣分（滿意度下降、休會、約談多扣、影印機／廁所整天不能用、老師更容易請假、LINE 公告沒人看）或客訴處理失敗 → `tip` → 分類預設；
     沒擲骰、沒扣分但有 `tip`（把路人趕走、丟掉前任筆記這種「錯過機會」）→ 照樣給。
   - `choose()` 回傳 `tip`；`main.js` 接在結果提示下面（`💡 前輩：…`，6.5 秒）。提示本來就在地圖外面（側欄／地圖下方的提示列），沒有新的覆蓋層。
     原本的結果文字就是用提示顯示（不在對話框裡），所以短評也放在提示裡。
   - 測試：每個「可能出事」的選項（`choiceCanGoWrong`，68 個）都要有自己的一句（不能只靠分類預設）；每個分類都有預設；引擎有帶出來。
2. **音效**（`src/render/audio.js`＋`src/core/cues.js`）
   - WebAudio 即時合成（方波／三角波＋一點高通雜訊；雜訊用固定的 LCG，不用 Math.random）。整體音量 0.32、每個音 0.05–0.2。
   - 音效：事件出現、好結果、壞結果（有前輩短評的選項、逾時、記點、口耳相傳）、學生休會、任務完成（star）、成就（badge）、結算、
     結局（S／A／B／C／D 各一段，提早結束另一段）、按鈕的輕「喀」。同一種 120 ms 內不重複，同一批事件最多兩種。
   - 接在 `handleEvents`（`cuesForEvents`）、`pickChoice`（`choiceCue`）、`syncWithdrawals`、`syncBadges`、`openBlockingScreen`（結算／`finalCue`）。
   - AudioContext 在第一次 pointerdown／keydown／touchend 時建立，每次操作都 resume（iOS）。靜音時完全不建立（不會打斷手機正在放的音樂）。
   - **靜音鍵用 V**，因為 M 已經是「區管訊息」（README、說明、教學提示都寫了 M），不想改掉既有的按鍵。
     按鈕：上方列 🔊／🔇（說明「？」旁邊）、標題畫面「成就」旁邊；都在地圖外。記在 `classroom-manager-sim.sound`。
3. **每日挑戰**（`src/core/daily.js`）
   - 本地日期 `YYYY-MM-DD` → `deriveSeed(0x0c1a55, 'daily', 日期)`；難度固定普通；兩位教室長都可以選（學生、班表、對面補習班、每天的計畫種子都一樣）。
   - `state.daily`（可選欄位；舊存檔沒有 = 一般的局，所以存檔版本維持 8）。
   - 上方列「📅 每日挑戰 12/10」、結算標題、結局副標題；結局把分數記進 `classroom-manager-sim.daily`（每天最好的一次，留最近 30 天），
     標題畫面的按鈕顯示今天的最佳分數。
   - 「再玩一次」→ 一般的新遊戲（要再挑戰同一天從標題進去）。每日挑戰算一般的局，成就照拿。
   - **除錯的局**（`?debug`、`?seed`、`?speed≠1`）成就和每日最佳都不記錄。原本只有 `?debug` 不記成就，這次照需求把 `?seed`／`?speed` 也算進來。
4. **分享成績**（`src/core/share.js`）
   - 文字：遊戲名＋每日挑戰日期、難度・教室長｜撐完 20 天（或第幾天提早結束）、評等「結局標題」・總分、頭銜（★）・休會人數、網址。
   - 觸控裝置有 `navigator.share` → 系統分享；否則 `clipboard.writeText`；都失敗 → 已選取的唯讀文字框。
   - 「已複製，可以貼給朋友」顯示在結局面板裡（一般的提示在結局畫面底下會被擋住）。電腦上不用 `navigator.share`（Windows 的分享視窗不好用）。
   - 只做結局畫面（每日結算沒有分享）。
5. **PWA**
   - `manifest.webmanifest`（短名「教室長」、fullscreen、orientation any、主題色 #2a2833、相對的 start_url／scope／id）。
   - 圖示由 `tools/make-icons.mjs` 產生（Node 內建 zlib 自己寫 PNG；32×32 的像素場景：牆、地板、女教室長、「！」泡泡，最近鄰放大）：
     192、512、maskable 512（四周多畫 4 格，內容在安全區）、apple-touch 180。PNG 有 commit。
   - `sw.js`：網路優先（`cache: 'no-cache'` 跟伺服器確認、4 秒逾時），成功就存；離線才用快取，頁面離線時給首頁。
     版本化的快取名稱，activate 刪舊的；`skipWaiting`＋`clients.claim`。頁面載入完把用到的檔案清單 postMessage 給它存，第一次開啟就能離線。
   - 只在 https 且不是 localhost 時註冊；本機（含區網 http）載入時會把舊的註冊移除；`?sw=1` 強制註冊（測試用）。
   - `server.js` 多提供 `manifest.webmanifest`、`sw.js`、`icons/`。

## Code review 之後的修正

- `sw.js`（v2）：頁面逾時用快取首頁時記下 `resultingClientId`，那一頁之後的請求都快取優先（不會舊 index.html 配新 JS）；
  其他檔案沒有逾時，只有網路錯誤才用快取；所有頁面存在同一個鍵（`new URL('./', scope)`）；逾時後才回來的回應照樣存；
  安裝時 `cache: 'reload'`。`tests/sw.test.js` 把真的 sw.js 放進 vm 用假的 caches／fetch／計時器測。
- main.js：新功能用到的元素都先確認存在（舊的 index.html 也不會壞）。
- `openBlockingScreen` 已經開著同一個頁面就不再開（同一批有 dayEnded＋gameOver）；每日挑戰的成績一局只記一次（`ui.dailyResult`）。
  結算按「繼續」時先清掉 `ui.modal`（颱風停課日又是結算）。
- 「已複製」移到按鈕上面；每日挑戰的結局訊息寫日期（12/10 的新紀錄）；按每日挑戰時更新按鈕上的日期；
  存檔是每日挑戰時「繼續」和覆蓋確認會標示（`savePreview().daily`）；音效在 `state !== 'running'`（iOS interrupted）時也 resume。

## 驗證（Playwright＋Edge，`?debug=1`，另開 port 8777 的伺服器）

- `npm test`：444 → 470（新增 mentor 6、cues 4、daily 7、share 3、pwa 6）。
- 桌機 1366×768、iPhone 13 直拿（390×664）、橫拿（750×340）：沒有 console 錯誤／警告；🔊 按鈕看得到、不跟地圖重疊（加不加按鈕，上方列高度和地圖大小都一樣）；
  V／點按鈕切換靜音並記住；A3「打給廠商報修」之後提示出現前輩短評，提示不跟地圖重疊；
  每日挑戰開兩次 → 種子、日期、難度、學生完全一樣；分享：桌機剪貼簿內容正確、手機呼叫 `navigator.share`、沒有系統分享時用剪貼簿、剪貼簿也不行時出現已選取的文字框；
  每日挑戰後「再玩一次」是一般的局；說明（H）有音效、前輩短評、每日挑戰。
- PWA（`?sw=1`）：manifest 讀得到（3 個圖示）、apple-touch-icon 200 image/png、service worker activated 並接管頁面、快取約 68 個檔案、
  離線重新整理還能到標題並開始玩；之後不加 `?sw=1` 開一次，註冊被移除。

## 不確定／之後可以做

- 音效只在 Edge（Chromium）跑過，沒有實機 iOS Safari 聽過；音量是憑感覺調的。
- 每日挑戰的事件會受玩家的選擇和走路時間影響（每天的計畫種子固定，但同一天之內的亂數會因為選擇不同而分岔），所以「大家一樣」指的是起點和每天的計畫。
- `display: fullscreen` 在 Android 會藏掉狀態列；iOS 不支援 fullscreen，會用 `apple-mobile-web-app-capable`（狀態列 `black`）。

## 2026-12-11 改變主意：拿掉每日挑戰，改成「這局遇到的事」（分支 `story-share`）

**為什麼**：大家不會每天玩；比起「同一題比分數」，每個人遇到不一樣的事、玩完跟旁邊的人比故事比較好玩
（「你遇到什麼？我老師失戀請假欸」）。所以每日挑戰整個拿掉，換成結局的回顧和分享的一行。

- **拿掉**：標題畫面的按鈕（「新遊戲」維持最顯眼，下面直接是成就／音效）、上方列／結算／結局的標示、每天的最佳分數、
  `src/core/daily.js` 和 `tests/daily.test.js`、說明（H）和 README 的文字。
  昨天的存檔有 `state.daily`：讀檔時刪掉這個欄位，當一般的局（存檔版本維持 8）。舊的 `classroom-manager-sim.daily` 鍵載入時清掉一次。
- **紀錄**（`eventEngine.finish`）：每處理完一件事件（和「家長又打來客訴」「颱風通知家長」）記一筆
  `state.story = [{ day, defId, title, outcome }]`，title 是填好名字的標題；outcome：good、rough（處理完但選項有前輩短評）、fail、timeout。
  學生已經休會之類的 `gone` 不記。舊存檔沒有 → 讀檔時補空陣列。一局大約 50–80 筆、5 KB 以內。
- **挑選**（`src/core/story.js`，純函式）：
  - 同一種事件合成一行：只有一次或標題都一樣 → 原本的標題（「影印機卡紙 ×2」）；名字不一樣 → 不寫名字（「學生突然哭了 ×3」）；
    有好有壞 → 「（搞砸 1 次）」。記號：有搞砸／逾時 = 💥、rough = 😓、其他 = 👍。
  - 分數 = 稀有度（事件的 `perDay`：≤0.06 → 5 … >0.25 → 1，同級裡越少見越高）＋特別有戲的加分（老師分手請假、停電、蟑螂、雞排…）
    ＋出包 3／差強人意 1＋重複次數。
  - 大事（不是事件）：休會（1–2 人寫名字）、被區管約談 ×n、颱風停課（家長有沒有通知完）、對面補習班（被挖走幾人）、
    經理查店（評語）、教育局訪查。颱風的 A7／通知家長合成「颱風停課」那一行。
  - 結局列分數最高的 8 件，照發生的順序；分享取最高的最多 4 件，整行 64 字以內（太長的跳過），「我這局遇到：…你呢？」。
- **畫面**：結局的評等和結局文字下面「這局遇到的事」（框起來的清單：記號、第幾天、內容；出包紅色粗體、順利綠色）。
  都在結局視窗裡，沒有新的覆蓋層。說明（H）加一句。
- `sw.js` 快取版本 v2 → v3（拿掉了 daily.js，舊快取整個換掉）。

驗證：`npm test` 476 → 479（拿掉 daily 8 個；新增 story 9、share 1、存檔 1）。Playwright＋Edge（port 8777）：
桌機 1366×768 和 iPhone 13 直拿：標題畫面沒有每日挑戰的按鈕、「新遊戲」在難度下面置中；舊的 daily 鍵被清掉；
把存檔改成昨天那一版（加 `daily`、拿掉 `story`）→「繼續」正常、沒有每日挑戰的標示；玩幾天（強制產生 T1、A6、A3、S10…有處理有放著）、
休會、記點約談後結局：回顧 8 件、記號正確；分享：桌機剪貼簿、手機 `navigator.share` 的文字都有「我這局遇到：…你呢？」；沒有 console 錯誤。
