# Phase A：畫面放大＋像素圖物件＋標籤 Implementation Plan

**使用者回饋**
1. 「畫面大小有點太小」
2. 「應該要一看就知道哪些東西是什麼，不然畫面只有一堆色塊好奇怪」

**Goal:** 畫面用整數倍放大到視窗能容納的最大尺寸；每一種地圖物件都換成手繪 16×16 像素圖（多格物件看起來是一個整體）；面對可互動物件時在它上方顯示名稱，`L` 鍵／HUD 按鈕可切換「顯示所有標籤」。

**Architecture:**
- 邏輯解析度維持 288×216（18×13 格 + 頂端 8px）。`src/core/viewport.js` 的 `computeScale` 以「裝置像素」計算最大整數倍，CSS 尺寸 = 邏輯尺寸 × 倍數 ÷ devicePixelRatio，確保每個像素都對齊。
- 像素圖資料：`src/data/pixelKit.js`（建立字元格、畫矩形、蓋章、鏡像、切成 16×16）與 `src/data/tileArt.js`（共用調色盤、所有 sprite、多格物件 `BLOCKS`、裝飾 `DECOR`）。大物件先畫成一張大圖再切成 16×16 片，所以所有 sprite 都是 16×16。
- `src/core/tileLayout.js`（純函式）：找出同字元的連通區塊、決定每一格要疊哪些 sprite（牆頂／牆面、樓梯明暗與扶手、座位朝向、多格物件的第幾片）、列出「高物件」。
- `src/core/labels.js`（純函式）：每層的標籤區域（名稱＋錨點）、依面對的格子找區域。
- `src/render/spriteCache.js`：每個 sprite／調色盤只畫一次到離屏 canvas，之後都用 `drawImage`。
- `src/render/mapRenderer.js`：每層靜態地圖預先畫成一張離屏 canvas；高物件（櫃台、海報板、影印機、書櫃、倉庫架）各自預先畫好，當成實體參與 y 排序，能遮住站在後面的人。
- `src/render/scene.js`：`drawEntities(ctx, entities)` 依底部 y 排序後繪製（之後的學生／老師也走這裡）。
- `src/render/labels.js`：HTML 疊層標籤（文字清楚、不受像素縮放影響）。

## Tasks
1. `computeScale` + 測試（TDD）。
2. `pixelKit` + 測試；`tileArt` 資料 + 測試（每個地圖字元都有圖、每個 sprite 16×16、調色盤涵蓋所有非 `.` 字元、多格物件尺寸和地圖區塊一致）。
3. `tileLayout`（區塊、每格圖層、高物件）+ 測試。
4. `labels`（區域、名稱、面對目標）+ 測試；`input` 加 `L` 鍵 + 測試。
5. `scene.drawEntities` + 測試。
6. 渲染：spriteCache、mapRenderer 預先繪製、main.js 改用實體排序、版面全螢幕整數縮放、HUD 標籤按鈕、HTML 標籤疊層。
7. Playwright（Edge）在 1280×800 與 1920×1080 截圖兩層樓、開啟全部標籤，反覆修改像素圖直到不看標籤也認得出每個物件；確認 console 沒有錯誤。
8. `npm test` 全綠。

## Files
| 檔案 | 動作 |
|---|---|
| `src/core/viewport.js` | 新增 |
| `src/core/tileLayout.js` | 新增 |
| `src/core/labels.js` | 新增 |
| `src/data/pixelKit.js` | 新增 |
| `src/data/tileArt.js` | 新增 |
| `src/render/spriteCache.js` | 新增 |
| `src/render/scene.js` | 新增 |
| `src/render/labels.js` | 新增 |
| `src/render/mapRenderer.js` | 改寫 |
| `src/render/sprites.js` | 改用快取 |
| `src/input.js` | 加 `isToggleLabelsKey` |
| `src/main.js`、`index.html`、`style.css` | 版面、縮放、標籤 |
| `tests/viewport.test.js`、`tests/tileArt.test.js`、`tests/tileLayout.test.js`、`tests/labels.test.js`、`tests/scene.test.js` | 新增 |
