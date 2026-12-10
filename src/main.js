import { MANAGERS } from './data/characters.js';
import { MAP_W, MAP_H } from './data/maps.js';
import { CONFIG, hm } from './data/config.js';
import { tryMove, interactTarget, pickMoveDir } from './core/movement.js';
import { computeLayout } from './core/viewport.js';
import { visibleLabels } from './core/labels.js';
import { createGame, stepGame, advanceGame, advanceDay, blockingScreen, beginMission } from './core/state.js';
import { createInput, isControlTarget, isInteractKey } from './input.js';
import { drawSprite } from './render/sprites.js';
import { rowsCanvas } from './render/spriteCache.js';
import { drawFloor, floorProps, TILE_PX } from './render/mapRenderer.js';
import { drawEntities } from './render/scene.js';
import { createLabelLayer } from './render/labels.js';
import { npcEntities, drawHearts } from './render/npcs.js';
import { createFloaterLayer } from './render/floaters.js';
import { createHud } from './render/hud.js';
import { createDialog } from './render/dialog.js';
import { createEventLog, deadlineText } from './render/eventLog.js';
import { drawEventMarkers, drawBusyBar, drawCarriedBags, drawCarriedItems } from './render/eventMarkers.js';
import { drawDarkness, drawRoaches, drawRain } from './render/effects.js';
import { drawTitleScene } from './render/scenes.js';
import {
  eventAt, eventsAt, interactionAt, playerMatches, availableChoices, choose, cancelEvent, isBusy, stepText, titleOf,
  bookableStudents, startTask, spawnEvent, DEFS, carriedBags, tileTargets,
  isDark, roachesActive, carriedItems, waitingText, closeTomorrow, stepLocation, waitingForVisitor,
} from './core/eventEngine.js';
import { saveGame, loadGame, savePreview, clearSave, SAVE_ERROR_TEXT } from './core/save.js';
import { finishGame } from './core/goals.js';
import { withdraw } from './core/students.js';
import { findPath } from './core/pathfind.js';
import { rantPrompt, answerRant, presentRant, startManagerDay, planManagerVisit, MANAGER_NPC_ID } from './core/managerVisit.js';
import { npcDrawPos } from './core/npc.js';
import { RANT_CHOICES, EXCUSES } from './data/manager.js';
import { modeOf, modeLabel, oddsText, strikeState, addStrike as addStrikeDbg } from './core/challenge.js';
import { loadAchievements, recordBadges, savePreferredMode, badgeById, BADGE_IDS, evaluateBadges } from './core/achievements.js';
import { badgeGrid, WITHDRAW_REASONS } from './render/hud.js';
import { badgeIcon } from './render/icons.js';
import { createCelebrations } from './render/celebrate.js';
import { BADGES } from './data/achievements.js';
import { tapToTile, classifyTap, resolveGoal, planRoute, nextDir, markerTile } from './core/tapRoute.js';
import { markerAnchor } from './render/eventMarkers.js';
import { createTouchControls } from './render/touchControls.js';
import { drawTapMarker } from './render/tapMarker.js';
import { createAudio } from './render/audio.js';
import { cuesForEvents, choiceCue, finalCue } from './core/cues.js';
import { shareText } from './core/share.js';
import { localDateKey, dailySeed, dailyLabel, dailyBest, recordDailyBest, DAILY_MODE } from './core/daily.js';

// 頂端留白，讓站在第 0 列的角色頭部不會被切掉
const TOP_MARGIN = 8;
const LOGICAL_W = MAP_W * TILE_PX;
const LOGICAL_H = MAP_H * TILE_PX + TOP_MARGIN;

// 除錯用網址參數：?speed=20 讓遊戲時間快 20 倍（只影響遊戲時鐘與 NPC，不影響教室長走路）；?seed=123 固定亂數種子
const params = new URLSearchParams(location.search);
const SPEED = Math.min(200, Math.max(0.1, Number(params.get('speed')) || 1));
const SEED = Number.parseInt(params.get('seed'), 10) || (Date.now() >>> 0);
// ?debugEvent=S1,A1：條件符合時強制產生這些事件（每一格重試，直到成功）
const DEBUG_EVENTS = (params.get('debugEvent') ?? '').split(',').map(x => x.trim()).filter(id => DEFS.has(id));

const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');
const stageEl = document.querySelector('.stage');
const screenEl = document.querySelector('.screen');
const labelsBtn = document.getElementById('labels-btn');
const labelLayer = createLabelLayer(document.getElementById('labels'), { tilePx: TILE_PX, offsetY: TOP_MARGIN });
const floaters = createFloaterLayer(document.getElementById('floaters'), { tilePx: TILE_PX, offsetY: TOP_MARGIN });
const hud = createHud();
const celebrations = createCelebrations(); // Phase G：慶祝的閃光（canvas）
const toastEl = document.getElementById('toast');
const logEl = document.getElementById('eventlog');
const goalsEl = document.getElementById('goals');
const noticeEl = document.getElementById('notice');
const titleEl = document.getElementById('title');
const selectEl = document.getElementById('select');
const playEl = document.getElementById('play');
const confirmEl = document.getElementById('confirm');
const chipsEl = document.getElementById('bar-chips');
const barEl = document.querySelector('#play .bar');

// localStorage 可能不能用（隱私模式、被停用）：讀不到就當作沒有存檔功能。
// 只用讀取來判斷（容量滿了的時候寫入會失敗，但舊的存檔還是讀得到，不能因此藏起來）；寫入失敗由 saveGame 回報。
function safeStorage() {
  try {
    const st = window.localStorage;
    st.getItem('classroom-manager-sim.save');
    return st;
  } catch {
    return null;
  }
}
const storage = safeStorage();
// ───────── 音效（render/audio.js：WebAudio 合成；什麼時候響由 core/cues.js 決定）─────────
const audio = createAudio({ storage });
const sfx = name => { if (name) audio.play(name); };
// 舊版的 index.html 沒有這些元素也不能壞掉（新功能用到的元素一律先確認存在）
const soundBtns = [document.getElementById('sound-btn'), document.getElementById('title-sound-btn')].filter(Boolean);
const setText = (id, text) => { const el = document.getElementById(id); if (el) el.textContent = text; return el; };
audio.onChange(muted => {
  for (const b of soundBtns) {
    b.textContent = b.classList.contains('title-sound') ? (muted ? '🔇 音效關' : '🔊 音效') : (muted ? '🔇' : '🔊');
    b.setAttribute('aria-pressed', String(!muted));
    b.title = muted ? '音效：關（V 打開）' : '音效：開（V 關掉）';
  }
});
function toggleSound() {
  const muted = audio.toggle();
  sfx('click');
  if (state && !ui.modal) toast(muted ? '🔇 音效關掉了（V 或 🔇 再打開）' : '🔊 音效打開了', 1400, { now: true });
}
for (const b of soundBtns) {
  b.addEventListener('mousedown', e => e.preventDefault()); // 不要搶走焦點（之後的空白鍵不會又按到它）
  b.addEventListener('click', toggleSound);
}
// V：音效開關（任何畫面都可以；在文字框裡打字時不算）
window.addEventListener('keydown', e => {
  if (e.code !== 'KeyV' || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  const t = e.target;
  if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
  e.preventDefault();
  toggleSound();
});
// 其他按鈕：輕輕的「喀」
document.addEventListener('click', e => {
  const b = e.target instanceof Element ? e.target.closest('button') : null;
  if (b && !b.classList.contains('sound-btn')) sfx('click');
});
if (SPEED !== 1) {
  const badge = document.getElementById('hud-speed');
  badge.textContent = `×${SPEED}`;
  badge.hidden = false;
}

let state = null;   // 遊戲狀態（可序列化，core/state.js）
let manager = null; // 角色資料（含像素圖），不存進狀態
// 只跟畫面有關、不存檔的東西：玩家走路補間、提示、對話框
const ui = {
  anim: null, toast: null, toasts: [], tips: [], stairLock: null, modal: null, lastNow: null,
  dialog: null, // { type: 'event', instId } | { type: 'phone' } | { type: 'students' }
  route: null, // 點地圖走路：{ goal, interact, marker }（core/tapRoute.js）
  debugQueue: [...DEBUG_EVENTS],
  speed: SPEED, // 除錯時可以用 __game.setSpeed 改
  inboxNotified: 0, // 已經跳過通知的訊息數
  notice: null, // { until }
  noticeQueue: [],
  saveWarned: false,
};
// 會讓遊戲時間暫停的「擋住整個畫面」的頁面。
// 事件對話框另外處理：CONFIG.dialogPausesClock 時，對話框開著也暫停（見 update）。
const PAUSING_SCREENS = new Set(['summary', 'final', 'title', 'help']);
const DEBUG = params.has('debug');
// 除錯的局（?debug=1 主控台可以改狀態、?seed 固定種子、?speed 加速）拿到的成就、每日挑戰的分數不存進跨局紀錄
const DEBUG_RUN = DEBUG || params.has('seed') || SPEED !== 1;
const badgeStore = DEBUG_RUN ? null : storage;
const dailyStore = DEBUG_RUN ? null : storage;
let showAllLabels = false;
let pixelScale = 1; // 每個邏輯像素是幾個裝置像素（整數）
let cssScale = 1;   // 每個邏輯像素是幾個 CSS px
let screenSize = { w: 0, h: 0 }; // 畫面的 CSS 大小
let lastToastText = null;
// 有擋住畫面的頁面（結算、結局）時不收遊戲按鍵：讓焦點所在的按鈕自己處理空白鍵／Enter
const input = createInput(window, { isActive: () => state !== null && !ui.modal });
// 結算畫面：焦點不在按鈕上（例如點了別的地方）時，空白鍵／Enter／E 一樣是「繼續」
window.addEventListener('keydown', e => {
  if (ui.modal !== 'summary' || e.repeat || isControlTarget(e) || !isInteractKey(e.code)) return;
  e.preventDefault();
  continueDay();
});
const dialog = createDialog(document.getElementById('dialog'), { onPick: i => pickChoice(i), onClose: () => dialogBack() });
const eventLog = createEventLog(document.getElementById('eventlog'));
input.setCapture(e => dialogKey(e));
window.addEventListener('keydown', e => {
  if (!state || ui.modal || dialog.open || e.repeat || e.ctrlKey || e.metaKey || e.altKey || isControlTarget(e)) return;
  if (e.code === 'KeyJ') eventLog.toggle();
  else if (e.code === 'KeyM') toggleInbox();
});
function toggleInbox() {
  if (!state) return;
  hud.toggleInbox(state);
  dismissNotice();
  layout();
}
// ───────── 觸控模式（手機、平板）─────────
// pointer: coarse（主要的指標是手指），或第一次碰到螢幕：顯示畫面上的方向鍵和 A、版面改成觸控用的（layout）、提示文字改成「點」
let touchMode = false;
const dpadEl = document.getElementById('dpad');
const aBtnEl = document.getElementById('btn-a');
function setTouchMode(v) {
  if (touchMode === v) return;
  touchMode = v;
  document.body.classList.toggle('touch', v);
  hud.touch = v;
  hud.reset();
  layout();
}
// 按鍵說明的文字：觸控時換成「點」
const keyText = (keys, touch) => (touchMode ? touch : keys);
const touchControls = createTouchControls({
  dpad: dpadEl, a: aBtnEl,
  onDir: d => {
    // 對話框、擋住畫面的頁面開著時不收（跟鍵盤一樣：對話框開著時方向鍵不走路）
    if (d && (!state || ui.modal || dialog.open)) return;
    input.setVirtualDir(d);
  },
  onA: () => {
    if (!state) return;
    if (dialog.open) dialog.confirm();
    else doInteract();
  },
});

// ───────── 點地圖：走過去（物件、人、「！」：走到旁邊自動互動）─────────
canvas.addEventListener('pointerdown', e => {
  if (!state || ui.modal || (e.pointerType === 'mouse' && e.button !== 0)) return;
  e.preventDefault();
  if (dialog.open) return; // 對話框開著：用對話框（關閉後再點）
  const r = canvas.getBoundingClientRect();
  const tap = tapToTile(e.clientX, e.clientY, { left: r.left, top: r.top, cssScale: r.width / LOGICAL_W, tilePx: TILE_PX, offsetY: TOP_MARGIN });
  const goal = classifyTap(state, state.player.floor, tap, { markerAnchor, tilePx: TILE_PX });
  if (!goal) return;
  if (goal.kind === 'self') {
    ui.route = null;
    doInteract();
    return;
  }
  startRoute(goal);
});
canvas.addEventListener('contextmenu', e => { if (touchMode) e.preventDefault(); });
// 幽靈點擊：手指按下（pointerdown）時打開的對話框，會在放開時收到瀏覽器補發的 click，
// 等於替玩家選了手指底下的選項。click 的目標不在剛剛按下的元素裡面 → 吞掉。
let downTarget = null;
let downAt = 0;
window.addEventListener('pointerdown', e => { downTarget = e.target; downAt = performance.now(); }, true);
window.addEventListener('click', e => {
  if (!downTarget || performance.now() - downAt > 1000) return;
  if (downTarget instanceof Node && e.target instanceof Node && !downTarget.contains(e.target)) {
    e.preventDefault();
    e.stopPropagation();
  }
}, true);

function startRoute(goal) {
  if (isBusy(state)) {
    toast(`${state.player.busyLabel ?? '處理中'}……`, 1200, { now: true });
    return;
  }
  if (!planRoute(state.player, resolveGoal(state, goal))) {
    ui.route = null;
    toast('走不到那裡', 1200, { now: true });
    return;
  }
  closeDropdowns();
  ui.route = { goal, interact: goal.kind !== 'walk', marker: markerTile(state, goal) };
}

// 路線的下一步（updatePlayer 在可以走的時候呼叫）：每一步重新規劃（人會走動、事件會換地點）；
// 到了 → 面向目標、自動互動，回傳 null。走不到了 → 停下來。
function routeStep() {
  const r = ui.route;
  const spec = resolveGoal(state, r.goal);
  const plan = spec && planRoute(state.player, spec);
  if (!plan) {
    ui.route = null;
    if (spec) toast('走不到那裡', 1200);
    return null;
  }
  if (r.goal.kind !== 'walk') r.marker = markerTile(state, r.goal) ?? r.marker; // 跟著走動的人
  if (plan.arrived) {
    ui.route = null;
    if (plan.face && plan.face !== state.player.facing) state.player = { ...state.player, facing: plan.face };
    if (r.interact) doInteract();
    return null;
  }
  return nextDir(state.player, plan);
}

// ───────── 操作說明（H 或上方列的「？」）：暫停中的說明視窗 ─────────
const helpEl = document.getElementById('help');
// 對話框開著時不能開（兩個視窗疊在一起按鍵會混亂；對話框本身已經會暫停時間）。忙碌中（頭上的進度條）可以開：整個遊戲一起停，沒有可以偷看的選項。
function openHelp() {
  if (!state || ui.modal) return;
  if (dialog.open) {
    toast(keyText('先關掉對話框（Esc），再按 H 看說明。', '先關掉對話框（右上的「關閉」），再點「？」看說明。'), 1800, { now: true });
    return;
  }
  ui.modal = 'help';
  const data = loadAchievements(storage);
  document.getElementById('help-badges-title').textContent = `成就（${Object.keys(data.unlocked).length}／${BADGE_IDS.length}）`;
  document.getElementById('help-badges').replaceChildren(badgeGrid(data.unlocked, { fresh: (state.badges ?? []).map(b => b.id), scale: 2 }));
  helpEl.hidden = false;
  dismissNotice();
  document.getElementById('help-close').focus();
}
function closeHelp() {
  if (ui.modal !== 'help') return;
  ui.modal = null;
  helpEl.hidden = true;
  document.activeElement?.blur?.();
}
window.addEventListener('keydown', e => {
  if (!state || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
  if (ui.modal === 'help' && (e.code === 'KeyH' || e.code === 'Escape')) {
    e.preventDefault();
    closeHelp();
  } else if (e.code === 'KeyH' && !ui.modal && !isControlTarget(e)) {
    e.preventDefault();
    openHelp();
  }
});
document.getElementById('help-btn').addEventListener('mousedown', e => e.preventDefault());
document.getElementById('help-btn').addEventListener('click', openHelp);
document.getElementById('help-close').addEventListener('click', closeHelp);

// ───────── 第一天的教學提示（toast，不擋畫面、不暫停）─────────
// touch：觸控模式的說法（點地圖、方向鍵、A）
const TUTORIAL = [
  { minute: hm(14, 0), text: '歡迎！方向鍵／WASD 走路，面對東西按空白鍵互動。按 H（或右上的「？」）看完整說明。',
    touch: '歡迎！點地圖就會走過去，點東西或人會走到旁邊自動互動（也可以用方向鍵和 A）。點「？」看完整說明。' },
  { minute: hm(14, 6), text: '右邊是本週目標：面談家長、倒垃圾、回數或在籍。M 打開區管的訊息。',
    touch: '本週目標：面談家長、倒垃圾、回數或在籍。點 ✉ 打開區管的訊息。' },
  { minute: hm(14, 15), text: '走到 1F 電話旁按空白鍵，可以主動約家長面談（約在 14:00–16:30）。每週要面談 4–5 位。',
    touch: '點 1F 的電話，可以主動約家長面談（約在 14:00–16:30）。每週要面談 4–5 位。' },
  { minute: hm(15, 30), text: '週二、週四 19:00 記得倒垃圾：2F 廁所和 1F 的垃圾桶，19:30 前拿到門口。' },
  { minute: hm(16, 20), text: '16:30 學生開始上課。地圖上的「！」是要處理的事，旁邊的圈圈是剩下的時間。' },
  { minute: hm(17, 30), text: '對話框開著時時間會暫停，可以慢慢看完再選；走路和選項花的時間照算。J 可以看事件紀錄。',
    touch: '對話框開著時時間會暫停，可以慢慢看完再選；走路和選項花的時間照算。點「事件」可以看事件紀錄。' },
];
const TUTORIAL_FIRST_EVENT = '「！」出現了：走到旁邊（面對它）按空白鍵處理。在另一層樓的事看上方的提示。';
const TUTORIAL_FIRST_EVENT_TOUCH = '「！」出現了：點它就會走過去處理。在另一層樓的事看上方的提示。';
function tutorialTick() {
  if (!state || state.clock.day !== 1 || ui.modal || state.today?.closed || !modeOf(state).tutorial) return;
  ui.tutorialShown ??= new Set();
  for (const [i, t] of TUTORIAL.entries()) {
    if (state.clock.minute >= t.minute && !ui.tutorialShown.has(i)) {
      ui.tutorialShown.add(i);
      if (state.clock.minute < t.minute + 30) toast(`💡 ${touchMode && t.touch ? t.touch : t.text}`, 5200, { tip: true });
    }
  }
}

document.getElementById('inbox-btn').addEventListener('mousedown', e => e.preventDefault());
document.getElementById('inbox-btn').addEventListener('click', toggleInbox);
noticeEl.addEventListener('click', () => dismissNotice());
// 上方的「！全館：…」提示可以直接點開（A5 區管巡店）
document.getElementById('offfloor').addEventListener('click', () => {
  if (!state || ui.modal || dialog.open || isBusy(state)) return;
  const g = state.events.active.find(i => !i.ephemeral && stepLocation(state, i).kind === 'global');
  if (g) openEventDialog(g);
});

// ───────── 區管訊息的通知（不擋畫面、不暫停；同時到的依序顯示）─────────
function dismissNotice() {
  ui.notice = null;
  noticeEl.hidden = true;
}
function updateNotice(now) {
  if (!state) return;
  while (ui.inboxNotified < state.inbox.length) ui.noticeQueue.push(state.inbox[ui.inboxNotified++]);
  if (hud.inboxOpen) { // 打開訊息匣就不用再跳
    ui.noticeQueue.length = 0;
    if (ui.notice) dismissNotice();
    return;
  }
  if (ui.notice && now < ui.notice.until) return;
  if (ui.notice) dismissNotice();
  const m = ui.noticeQueue.shift();
  if (!m || ui.modal) {
    if (m) ui.noticeQueue.unshift(m);
    return;
  }
  ui.notice = { until: now + 9000 };
  noticeEl.querySelector('.notice-title').textContent = `${m.from}：${m.title}`;
  noticeEl.querySelector('.notice-text').textContent = `${m.text}\n${keyText('（按 M 打開訊息匣）', '（點 ✉ 打開訊息匣）')}`;
  noticeEl.hidden = false;
}

// 側欄（本週目標、通知、事件紀錄）絕對不能蓋住地圖：
// - 地圖右邊有空間 → 放在地圖右邊一欄
// - 沒有空間 → 縮成上方資訊列裡的小標籤（compact）；訊息匣、事件紀錄是點開才出現的下拉，走路就收起來
let compact = null;
const SIDE_MIN = 176;
const TOAST_STRIP = 64; // 小標籤模式：地圖下面留給提示的高度（兩行）
function setCompact(v) {
  if (compact === v) return;
  compact = v;
  if (v) chipsEl.append(goalsEl, noticeEl, logEl);
  else stageEl.append(goalsEl, noticeEl, logEl);
  for (const el of [goalsEl, noticeEl, logEl]) {
    el.classList.toggle('chip', v);
    el.classList.remove('overlay');
    for (const k of ['left', 'top', 'bottom', 'width', 'maxWidth', 'maxHeight']) el.style[k] = '';
  }
  if (v) closeDropdowns();
}
function closeDropdowns() {
  if (!compact) return;
  eventLog.setCollapsed(true);
  if (state && hud.inboxOpen) hud.toggleInbox(state, false);
}

// 地圖（畫布）的解析度、大小、位置（computeLayout 的結果；left／top 相對於舞台）
function applyMapRect(r) {
  pixelScale = r.pixelScale;
  cssScale = r.cssScale;
  if (screenSize.w !== r.cssW || screenSize.h !== r.cssH) screenSize = { w: r.cssW, h: r.cssH };
  if (canvas.width !== r.canvasW) canvas.width = r.canvasW;
  if (canvas.height !== r.canvasH) canvas.height = r.canvasH;
  canvas.style.width = `${r.cssW}px`;
  canvas.style.height = `${r.cssH}px`;
  screenEl.style.width = `${r.cssW}px`;
  screenEl.style.height = `${r.cssH}px`;
  screenEl.style.left = `${r.left}px`;
  screenEl.style.top = `${r.top}px`;
}
const place = (el, x, y) => { el.style.left = `${x}px`; el.style.top = `${y}px`; };

// 觸控的版面：方向鍵、A、目標、通知、事件紀錄、提示都在地圖外面（不蓋住地圖）。
// - 直拿（port）：上方列（小標籤）→ 地圖（靠上、盡量寬）→ 提示 → 最下面一排：左方向鍵、右 A
// - 橫拿（land）：左邊一欄（目標、下面方向鍵）、中間地圖（盡量高）、右邊一欄（事件紀錄／通知、提示、下面 A）
// 整數倍放大太小的話（手機）用 CSS 拉大（computeLayout 的 fractional）。
const TOUCH_TOAST_STRIP = 72;
function layoutTouch(shape) {
  const box = stageEl.getBoundingClientRect();
  const dpr = window.devicePixelRatio || 1;
  const D = dpadEl.offsetWidth || 132;
  const A = aBtnEl.offsetWidth || 76;
  const common = { dpr, logicalW: LOGICAL_W, logicalH: LOGICAL_H, fractional: true };
  if (shape === 'port') {
    setCompact(true);
    const ctrlH = Math.max(D, A) + 4;
    const r = computeLayout({ ...common, boxW: box.width, boxH: Math.max(0, box.height - ctrlH - TOUCH_TOAST_STRIP), boxLeft: box.left, boxTop: box.top, valign: 'top' });
    applyMapRect(r);
    toastEl.classList.add('strip');
    toastEl.classList.remove('side');
    toastEl.style.left = `${r.left + r.cssW / 2}px`;
    toastEl.style.top = `${r.top + r.cssH + 6}px`;
    toastEl.style.bottom = '';
    toastEl.style.maxWidth = `${Math.max(200, box.width - 8)}px`;
    toastEl.style.maxHeight = `${TOUCH_TOAST_STRIP - 8}px`;
    place(dpadEl, 6, box.height - D);
    place(aBtnEl, box.width - A - 12, box.height - A - Math.max(0, (D - A) / 2));
    return;
  }
  setCompact(false);
  const col = D + 12; // 兩邊至少留一個方向鍵的寬度
  const r0 = computeLayout({ ...common, boxW: Math.max(0, box.width - 2 * col), boxH: box.height, boxLeft: box.left + col, boxTop: box.top });
  const r = { ...r0, left: r0.left + col };
  applyMapRect(r);
  const leftW = Math.floor(r.left - 8);
  const rightX = Math.ceil(r.left + r.cssW + 8);
  const rightW = Math.floor(box.width - rightX);
  // 左：目標（太長就在欄裡捲動）＋方向鍵
  goalsEl.style.left = '0px';
  goalsEl.style.top = '0px';
  goalsEl.style.width = `${leftW}px`;
  goalsEl.style.maxHeight = `${Math.max(60, box.height - D - 10)}px`;
  place(dpadEl, Math.max(0, (leftW - D) / 2), box.height - D);
  // 右：通知（暫時蓋住事件紀錄）、事件紀錄、提示（A 的上面）、A
  const aTop = box.height - A - 6;
  place(aBtnEl, rightX + Math.max(0, (rightW - A) / 2), aTop);
  noticeEl.style.left = `${rightX}px`;
  noticeEl.style.top = '0px';
  noticeEl.style.maxWidth = `${rightW}px`;
  noticeEl.style.maxHeight = `${Math.max(60, aTop - 8)}px`;
  logEl.style.left = `${rightX}px`;
  logEl.style.top = '0px';
  logEl.style.width = `${rightW}px`;
  logEl.style.maxHeight = `${Math.max(60, aTop - 8)}px`;
  toastEl.classList.add('side');
  toastEl.classList.remove('strip');
  toastEl.style.left = `${rightX}px`;
  toastEl.style.top = 'auto';
  toastEl.style.bottom = `${box.height - aTop + 8}px`;
  toastEl.style.maxWidth = `${rightW}px`;
  toastEl.style.maxHeight = `${Math.max(40, aTop - 48)}px`;
}

// 橫拿的目標欄放不下時在欄裡捲動：.scrolly（內容比欄高）→ 底下顯示「往下捲還有」，捲到底（.at-end）就藏起來
function updateGoalsScroll() {
  const on = playEl.classList.contains('touch-land');
  const over = on && goalsEl.scrollHeight > goalsEl.clientHeight + 1;
  const end = over && goalsEl.scrollTop + goalsEl.clientHeight >= goalsEl.scrollHeight - 2;
  if (goalsEl.classList.contains('scrolly') !== over) goalsEl.classList.toggle('scrolly', over);
  if (goalsEl.classList.contains('at-end') !== end) goalsEl.classList.toggle('at-end', end);
}

// 觸控的時候：直拿或橫拿（看視窗的長寬）；不是觸控回傳 null
const touchShape = () => (touchMode ? (window.innerWidth > window.innerHeight ? 'land' : 'port') : null);

// 以裝置像素計算最大整數倍；畫布本身就用這個解析度，位置也對齊裝置像素，像素永遠銳利
function layout(depth = 0) {
  if (!state) return;
  const shape = touchShape();
  playEl.classList.toggle('touch-land', shape === 'land');
  playEl.classList.toggle('touch-port', shape === 'port');
  dpadEl.hidden = !shape;
  aBtnEl.hidden = !shape;
  if (shape) {
    layoutTouch(shape);
    return;
  }
  toastEl.style.maxHeight = '';
  const box = stageEl.getBoundingClientRect();
  // 要不要用小標籤：用「沒有小標籤那一列」時的舞台高度來判斷，切換後才不會來回跳
  let extra = 0;
  if (compact) {
    const h1 = barEl.offsetHeight;
    chipsEl.style.display = 'none';
    const h0 = barEl.offsetHeight;
    chipsEl.style.display = '';
    extra = Math.max(0, h1 - h0);
  }
  const probe = computeLayout({
    boxW: box.width, boxH: box.height + extra, dpr: window.devicePixelRatio || 1, logicalW: LOGICAL_W, logicalH: LOGICAL_H,
  });
  const wantCompact = box.width - (probe.left + probe.cssW) - 16 < SIDE_MIN;
  if (wantCompact !== compact) {
    setCompact(wantCompact);
    if (depth < 2) { layout(depth + 1); return; }
  }
  const at = boxH => computeLayout({
    boxW: box.width, boxH, boxLeft: box.left, boxTop: box.top,
    dpr: window.devicePixelRatio || 1, logicalW: LOGICAL_W, logicalH: LOGICAL_H, valign: compact ? 'top' : 'center',
  });
  let r = at(box.height);
  // 小標籤模式：地圖靠上，下面至少留 TOAST_STRIP 給提示（提示不能蓋住地圖）；不夠就把地圖縮一級
  if (compact && box.height - r.cssH < TOAST_STRIP) r = at(Math.max(0, box.height - TOAST_STRIP));
  applyMapRect(r);
  toastEl.classList.toggle('strip', compact);
  toastEl.classList.toggle('side', !compact);
  if (compact) {
    toastEl.style.left = `${r.left + r.cssW / 2}px`;
    toastEl.style.top = `${r.top + r.cssH + 6}px`;
    toastEl.style.bottom = '';
    toastEl.style.maxWidth = `${Math.max(200, Math.min(box.width - 8, r.cssW))}px`;
    return;
  }
  // 地圖右邊一欄：目標 → 通知（暫時蓋住事件紀錄）→ 事件紀錄
  const space = box.width - (r.left + r.cssW) - 16;
  const colW = Math.min(240, space);
  const colLeft = `${r.left + r.cssW + 10}px`;
  goalsEl.style.width = `${colW}px`;
  goalsEl.style.left = colLeft;
  goalsEl.style.top = `${r.top}px`;
  const below = `${r.top + goalsEl.offsetHeight + 8}px`;
  noticeEl.style.left = colLeft;
  noticeEl.style.top = below;
  noticeEl.style.maxWidth = `${colW}px`;
  logEl.style.width = `${colW}px`;
  logEl.style.left = colLeft;
  logEl.style.top = below;
  // 提示：右邊一欄的最下面（跟地圖底部對齊），往上長
  toastEl.style.left = colLeft;
  toastEl.style.top = 'auto';
  toastEl.style.bottom = `${Math.max(0, box.height - (r.top + r.cssH))}px`;
  toastEl.style.maxWidth = `${colW}px`;
}
new ResizeObserver(() => layout()).observe(stageEl);
new ResizeObserver(() => layout()).observe(goalsEl); // 目標欄高度變了（訊息匣打開）→ 事件紀錄跟著往下
window.addEventListener('resize', () => layout());
// 縮放瀏覽器或把視窗拖到另一個螢幕時 devicePixelRatio 會變
function watchDpr() {
  const mq = window.matchMedia(`(resolution: ${window.devicePixelRatio}dppx)`);
  mq.addEventListener('change', () => { layout(); watchDpr(); }, { once: true });
}
watchDpr();

// ───────── 標題畫面（§11）─────────
let preview = null;
function showTitle() {
  titleEl.hidden = false;
  selectEl.hidden = true;
  playEl.hidden = true;
  confirmEl.hidden = true;
  preview = savePreview(storage);
  const btn = document.getElementById('btn-continue');
  const msg = document.getElementById('save-msg');
  if (!preview.error) {
    btn.hidden = false;
    document.getElementById('continue-info').textContent = `${preview.daily ? `📅 每日挑戰 ${dailyLabel(preview.daily)}・` : ''}第${preview.day}天・${MANAGERS[preview.managerId]?.name ?? ''}・${modeLabel(preview.mode)}`;
  } else btn.hidden = true;
  refreshTitleExtras();
  const text = !storage ? SAVE_ERROR_TEXT.unavailable : SAVE_ERROR_TEXT[preview.error];
  msg.hidden = !text;
  msg.textContent = text ?? '';
  (btn.hidden ? document.getElementById('btn-new') : btn).focus({ preventScroll: true });
}

// ───────── Phase G：難度選擇、成就一覽 ─────────
let newMode = loadAchievements(storage).mode;
function setNewMode(mode) {
  newMode = mode;
  savePreferredMode(storage, mode);
  for (const b of document.querySelectorAll('.mode-btn')) b.setAttribute('aria-checked', String(b.dataset.mode === mode));
}
for (const b of document.querySelectorAll('.mode-btn')) b.addEventListener('click', () => setNewMode(b.dataset.mode));
function refreshTitleExtras() {
  setNewMode(newMode);
  // 每日挑戰：今天的日期、今天的最佳分數
  const today = localDateKey();
  const dBest = dailyBest(storage, today);
  setText('daily-name', `📅 每日挑戰 ${dailyLabel(today)}`);
  setText('daily-info', `固定普通難度・今天大家的題目都一樣・${dBest ? `今天最佳 ${dBest.score} 分（${dBest.grade}）` : '今天還沒挑戰'}`);
  const got = Object.keys(loadAchievements(storage).unlocked).length;
  document.getElementById('badges-btn-text').textContent = `成就 ${got}／${BADGE_IDS.length}`;
  const icon = document.getElementById('badges-btn-icon');
  const best = BADGES.filter(b => loadAchievements(storage).unlocked[b.id]).at(-1);
  icon.replaceChildren(badgeIcon(best ?? BADGES[0], { locked: !best, scale: 2 }));
}
const badgesEl = document.getElementById('badges');
function openBadges() {
  const data = loadAchievements(storage);
  const got = Object.keys(data.unlocked).length;
  document.getElementById('badges-sub').textContent = storage
    ? `已解鎖 ${got}／${BADGE_IDS.length}。成就記在這個瀏覽器裡（跟存檔分開，開新遊戲不會清掉）。`
    : '這個瀏覽器不能儲存資料（可能是隱私模式），成就不會被記住。';
  document.getElementById('badges-body').replaceChildren(badgeGrid(data.unlocked, { scale: 3 }));
  badgesEl.hidden = false;
  document.getElementById('badges-close').focus({ preventScroll: true });
}
function closeBadges() {
  badgesEl.hidden = true;
  document.getElementById('btn-badges').focus({ preventScroll: true });
}
document.getElementById('btn-badges').addEventListener('click', openBadges);
document.getElementById('badges-close').addEventListener('click', closeBadges);
badgesEl.addEventListener('keydown', e => { if (e.key === 'Escape') closeBadges(); });

// 這一局新解鎖的成就：存到 localStorage（跟存檔分開）、提示、慶祝
function syncBadges(now = performance.now()) {
  if (!state) return;
  const list = state.badges ?? [];
  if (ui.badgesSeen >= list.length) return;
  const fresh = list.slice(ui.badgesSeen).map(b => b.id);
  ui.badgesSeen = list.length;
  recordBadges(badgeStore, fresh, state.mode);
  if (ui.modal) return; // 結算／結局開著：不提示（結算畫面列出「新成就」）
  sfx('badge');
  for (const id of fresh) {
    toast(`🏅 解鎖成就：「${badgeById(id)?.name ?? id}」`, 3600);
    celebrate(now, '成就解鎖！');
  }
}

// 慶祝：教室長周圍炸開一圈閃光＋跳出金色的字
function celebrate(now, text = null) {
  if (!state) return;
  const c = playerCenter(now);
  celebrations.burst(state.player.floor, c.x, c.y - 4, now, { count: 10, radius: 18 });
  if (text) floaters.spawn(text, state.player.x, state.player.y - 1.6, cssScale, 'celebrate');
}

// 今天新的休會（任何原因：滿意度、不續報、被挖走、兄弟姊妹）→ 提示
function syncWithdrawals() {
  const list = state.today?.stats.withdrawals ?? [];
  if (ui.wdDay !== state.clock.day) {
    ui.wdDay = state.clock.day;
    ui.wdSeen = 0;
  }
  if (ui.wdSeen >= list.length) return;
  const fresh = list.slice(ui.wdSeen);
  ui.wdSeen = list.length;
  if (ui.modal || state.clock.ended) return;
  sfx('withdraw');
  for (const w of fresh) {
    const why = WITHDRAW_REASONS[w.reason];
    toast(`🎒 ${w.name} 休會了${why ? `（${why}）` : ''}……`, 3600);
  }
}

function showSelect() {
  const sd = document.getElementById('select-daily') ?? {};
  sd.hidden = !pendingDaily;
  sd.textContent = pendingDaily ? `📅 每日挑戰 ${dailyLabel(pendingDaily)}（普通）：選哪一位教室長都可以，學生和事件大家都一樣。` : '';
  confirmEl.hidden = true;
  titleEl.hidden = true;
  playEl.hidden = true;
  selectEl.hidden = false;
  document.getElementById('pick-female').focus({ preventScroll: true });
}

function setupTitle() {
  drawTitleScene(document.getElementById('title-art'));
  // 新遊戲／每日挑戰（daily：日期）：有存檔要先確認會被覆蓋
  const askNewGame = daily => {
    pendingDaily = daily;
    if (preview && !preview.error) {
      document.getElementById('confirm-text').textContent =
        `已經有一個存檔（${preview.daily ? `每日挑戰 ${dailyLabel(preview.daily)}・` : ''}第${preview.day}天・${MANAGERS[preview.managerId]?.name ?? ''}）。${daily ? '開始每日挑戰' : '開新遊戲'}之後，舊的存檔會被覆蓋。`;
      confirmEl.hidden = false;
      document.getElementById('confirm-no').focus({ preventScroll: true });
    } else showSelect();
  };
  document.getElementById('btn-new').addEventListener('click', () => askNewGame(null));
  // 每日挑戰：按下去的那一刻的日期（標題畫面開著過了午夜 → 先把按鈕上的日期更新）
  document.getElementById('btn-daily')?.addEventListener('click', () => {
    refreshTitleExtras();
    askNewGame(localDateKey());
  });
  document.getElementById('confirm-yes').addEventListener('click', showSelect);
  document.getElementById('confirm-no').addEventListener('click', () => {
    confirmEl.hidden = true;
    document.getElementById('btn-new').focus({ preventScroll: true });
  });
  confirmEl.addEventListener('keydown', e => { if (e.key === 'Escape') document.getElementById('confirm-no').click(); });
  document.getElementById('btn-continue').addEventListener('click', continueGame);
  document.getElementById('select-back').addEventListener('click', showTitle);
  // 再玩一次：一般的新遊戲（每日挑戰之後也是；要再挑戰今天的題目就從標題畫面進去）
  document.getElementById('btn-again').addEventListener('click', () => { leaveGame(); pendingDaily = null; showSelect(); });
  document.getElementById('btn-title').addEventListener('click', () => { leaveGame(); showTitle(); });
  document.getElementById('btn-share')?.addEventListener('click', () => { shareResult(); });
}

function continueGame() {
  firstGame = false; // 讀檔之後「再玩一次」要用新的種子
  const r = loadGame(storage);
  if (r.error) { // 剛好被別的分頁改掉
    showTitle();
    return;
  }
  beginPlay(r.state);
}

// 結束畫面 → 標題／選角色：清掉這一局的畫面狀態
function leaveGame() {
  state = null;
  manager = null;
  hud.hideFinal();
  hud.hideSummary();
  hud.toggleInbox(null, false);
  if (dialog.open) dialog.close();
  ui.dialog = null;
  ui.modal = null;
  noticeEl.hidden = true;
  ui.notice = null;
  ui.noticeQueue.length = 0;
}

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

let firstGame = true;
let pendingDaily = null; // 選角色之後要開始的每日挑戰（日期）；null = 一般的新遊戲
function start(id) {
  if (pendingDaily) { // 每日挑戰：種子由日期決定、難度固定普通（不用 ?seed，也不影響之後的「再玩一次」）
    const key = pendingDaily;
    pendingDaily = null;
    clearSave(storage);
    beginPlay(createGame({ managerId: id, seed: dailySeed(key), mode: DAILY_MODE, daily: key }));
    return;
  }
  // ?seed= 只用在第一局；再玩一次換新的種子
  const seed = firstGame ? SEED : (Date.now() >>> 0);
  firstGame = false;
  clearSave(storage); // 已經確認要覆蓋舊存檔
  beginPlay(createGame({ managerId: id, seed, mode: newMode }));
}

function beginPlay(s) {
  state = s;
  manager = MANAGERS[state.managerId] ?? MANAGERS.female;
  titleEl.hidden = true;
  selectEl.hidden = true;
  playEl.hidden = false;
  hud.reset();
  const hd = document.getElementById('hud-daily') ?? {};
  hd.hidden = !state.daily;
  hd.textContent = state.daily ? `📅 每日挑戰 ${dailyLabel(state.daily)}` : '';
  Object.assign(ui, { route: null, anim: null, toast: null, stairLock: null, modal: null, dialog: null, lastNow: null, notice: null, saveWarned: false, tutorialShown: new Set(), tutorialFirstEvent: false });
  // Phase G：讀檔前就有的成就、休會不用再提示（成就還是補存一次）
  ui.badgesSeen = state.badges?.length ?? 0;
  ui.dailyResult = null; // 每日挑戰的成績：一局只記一次（結局畫面可能被打開兩次）
  recordBadges(badgeStore, (state.badges ?? []).map(b => b.id), state.mode);
  ui.wdDay = state.clock.day;
  ui.wdSeen = state.today?.stats.withdrawals.length ?? 0;
  celebrations.clear();
  ui.toasts.length = 0;
  ui.tips.length = 0;
  ui.noticeQueue.length = 0;
  noticeEl.hidden = true;
  floaters.clear();
  // 今天（14:00）才到的訊息（週一的週目標）讀檔後也要跳通知
  ui.inboxNotified = state.inbox.filter(m => m.day < state.clock.day).length;
  layout();
  openBlockingScreen();
}

// 依狀態打開該顯示的頁面（之後載入存檔時也走這裡：一天結束後存的檔要重新顯示結算）
// 已經開著同一個頁面就不再開一次（同一批事件裡有 dayEnded 又有 gameOver：結局只顯示、記錄一次）
function openBlockingScreen() {
  const screen = blockingScreen(state);
  if (screen && screen === ui.modal) return;
  ui.modal = screen;
  if (screen) dismissNotice();
  if (screen === 'summary') {
    hud.showSummary(state);
    sfx('summary');
  } else if (screen === 'final') {
    syncBadges(); // 通關才拿得到的成就（advanceDay 的 finishGame 之後）
    clearSave(storage); // 結束的遊戲不能「繼續」
    if (dialog.open) closeDialog();
    hud.showFinal(state);
    resetShare();
    if (state.daily) showDailyResult();
    sfx(finalCue(state.ending));
  }
}

// ───────── 分享成績（結局畫面）：手機用系統的分享；不行就複製到剪貼簿；都不行就給一個可以自己選取的文字框 ─────────
const shareMsgEl = document.getElementById('share-msg') ?? document.createElement('p');
const shareTextEl = document.getElementById('share-text') ?? document.createElement('textarea');
function resetShare() {
  shareMsgEl.hidden = true;
  shareTextEl.hidden = true;
}
function shareNote(text) {
  shareMsgEl.textContent = text;
  shareMsgEl.hidden = false;
  shareMsgEl.scrollIntoView?.({ block: 'nearest' });
}
async function shareResult() {
  if (!state?.ending) return;
  const text = shareText(state);
  resetShare();
  // 系統分享（手機）：電腦上的分享視窗不太好用，電腦直接複製
  if (touchMode && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title: '教室長生存模擬器', text });
      return;
    } catch (e) {
      if (e?.name === 'AbortError') return; // 自己取消了
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    shareNote('📋 已複製，可以貼給朋友');
    return;
  } catch { /* 沒有權限或不是安全連線（http 的區網）：給文字框 */ }
  shareTextEl.value = text;
  shareTextEl.hidden = false;
  shareNote(touchMode ? '複製不了，請長按下面的文字自己複製' : '複製不了，請選取下面的文字（Ctrl+C）自己複製');
  shareTextEl.focus({ preventScroll: true });
  shareTextEl.select();
  shareTextEl.scrollIntoView({ block: 'nearest' });
}

// 結局畫面：每日挑戰的成績（記下今天的最佳分數；除錯的局不記）
function showDailyResult() {
  const e = state.ending;
  ui.dailyResult ??= recordDailyBest(dailyStore, state.daily, { score: e.score.total, grade: e.grade, managerId: state.managerId, kind: e.kind });
  const r = ui.dailyResult;
  const day = dailyLabel(state.daily);
  const p = document.createElement('p');
  p.className = 'daily-result';
  const note = !dailyStore ? '（除錯模式，不記錄）' : r.improved ? `🎉 ${day} 的新紀錄！` : `${day} 最佳 ${r.best.score} 分（${r.best.grade}）`;
  p.textContent = `📅 每日挑戰 ${day}：這一局 ${e.score.total} 分（${e.grade}）・${note}`;
  const head = document.querySelector('#final-body .ending-head');
  if (head) head.after(p);
  else document.getElementById('final-body').prepend(p);
}

function toggleLabels() {
  showAllLabels = !showAllLabels;
  labelsBtn.setAttribute('aria-pressed', String(showAllLabels));
}
input.onToggleLabels(toggleLabels);
labelsBtn.addEventListener('click', () => {
  toggleLabels();
  labelsBtn.blur(); // 不然之後按空白鍵會再按到這個按鈕
});

// 今日結算 → 下一天（第 20 天之後顯示結束畫面）
function continueDay() {
  if (ui.modal !== 'summary') return;
  hud.hideSummary();
  ui.modal = null; // 下一個頁面（颱風停課日又是結算）要能重新打開
  advanceDay(state);
  // §2：每天結算之後自動存檔（新的一天 14:00）
  const saved = state.finished ? { ok: true } : saveGame(storage, state);
  openBlockingScreen();
  if (ui.modal) return;
  ui.anim = null;
  ui.route = null;
  ui.stairLock = null;
  ui.toast = null;
  ui.toasts.length = 0;
  ui.tips.length = 0;
  floaters.clear();
  // 提示要在清掉之後才排進去
  if (!saved.ok && !ui.saveWarned) {
    ui.saveWarned = true;
    toast(storage ? '存檔失敗（瀏覽器的儲存空間滿了或不允許寫入），之後會再試。' : '這個瀏覽器不能存檔，這一局不會自動存檔。', 4500);
  }
}
document.getElementById('summary-next').addEventListener('click', e => {
  e.preventDefault();
  continueDay();
});

input.onInteract(() => doInteract());
// 互動（空白鍵／E／Enter、觸控的 A、點地圖走到目標之後）
function doInteract() {
  if (!state) return;
  if (ui.modal === 'summary') {
    continueDay();
    return;
  }
  if (ui.modal || dialog.open) return;
  if (isBusy(state)) {
    toast(`${state.player.busyLabel ?? '處理中'}……`, 1200);
    return;
  }
  if (rantPrompt(state)) {
    openRantDialog();
    return;
  }
  const t = interactTarget(state.player);
  if (t?.id === 'phone') {
    openPhoneMenu();
    return;
  }
  // 面前的事件優先；事件在這裡但對方還在走過來（例如家長還沒走到面談桌）、或還要等一下（試聽）→ 提示；
  // 全館事件（A5）只在面前沒有事情的時候才打開
  const hit = interactionAt(state, state.player);
  if (hit?.type === 'event') {
    openEventDialog(hit.inst);
    return;
  }
  if (hit?.type === 'waiting') {
    toast(waitingText(state, hit.inst), 1500);
    return;
  }
  toast(t ? `${t.name}（${t.floor}F）` : '這裡沒有東西', 1500);
}

// ───────── 提示（排隊顯示） ─────────
// 一般提示排隊（最多 4 個，滿了丟掉最舊的，不會蓋掉正在顯示的）。
// tip：第一天的教學提示，自己一個佇列、不會被丟掉；一般提示進來時，正在顯示的教學提示先讓位，之後重新顯示。
// now：按鍵的回應（例如「先處理對話框」），馬上顯示，正在顯示的提示排回佇列最前面。
function toast(text, ms = 2200, { tip = false, now: urgent = false } = {}) {
  if (!text) return;
  const now = performance.now();
  const showing = ui.toast && now < ui.toast.until;
  if (tip) {
    if (showing) ui.tips.push({ text, ms });
    else ui.toast = { text, until: now + ms, ms, tip: true };
    return;
  }
  if (showing && ui.toast.tip) {
    ui.tips.unshift({ text: ui.toast.text, ms: ui.toast.ms });
    ui.toast = { text, until: now + ms };
  } else if (showing && urgent) {
    ui.toasts.unshift({ text: ui.toast.text, ms: Math.max(800, ui.toast.until - now), at: now });
    ui.toast = { text, until: now + ms };
  } else if (showing) {
    if (ui.toasts.length >= 4) ui.toasts.shift();
    ui.toasts.push({ text, ms, at: now });
  } else ui.toast = { text, until: now + ms };
}

// ───────── 對話框（開著時暫停時鐘，CONFIG.dialogPausesClock） ─────────
function choiceMeta(c) {
  const parts = [];
  if (c.cost > 0) parts.push(`${Math.round(c.cost)} 分`);
  if (c.roll != null) parts.push(modeOf(state).fuzzyOdds ? oddsText(c.roll) : `成功率 ${Math.round(c.roll * 100)}%`);
  return parts.length ? `〔${parts.join('・')}〕` : '';
}

const timerText = inst => deadlineText(state, inst, '剩 ');

function openEventDialog(inst) {
  ui.dialog = { type: 'event', instId: inst.id };
  showEventDialog(inst);
}

function showEventDialog(inst) {
  dialog.show({
    key: `${inst.id}:${inst.step}`,
    kind: inst.kind,
    title: titleOf(state, inst),
    text: stepText(state, inst),
    timer: timerText(inst),
    choices: availableChoices(state, inst).map(c => ({ text: c.text, meta: choiceMeta(c), index: c.index })),
    closeText: '關閉',
  });
}

// 電話選單：來電／待打的電話（事件、任務）在前面，再來是自己約面談
function openPhoneMenu() {
  // 電話旁邊的事（全館的 A5、整層的事件不是電話）
  const calls = eventsAt(state, state.player).filter(c => stepLocation(state, c).kind === 'tile');
  ui.dialog = { type: 'phone' };
  dialog.show({
    key: `phone:${calls.map(c => c.id).join(',')}`, kind: calls.some(c => c.kind === 'event') ? 'event' : 'task',
    title: '電話',
    text: calls.length ? `有 ${calls.length} 件電話要處理。` : '拿起話筒。要打給誰呢？',
    choices: [
      ...calls.map(c => ({ text: titleOf(state, c), meta: timerText(c), instId: c.id })),
      { text: '約家長面談（學生清單）', action: 'students' },
      { text: '放下話筒', action: 'close' },
    ],
    closeText: '關閉',
  });
}

function openStudentList() {
  ui.dialog = { type: 'students' };
  const list = bookableStudents(state);
  dialog.show({
    key: 'students', kind: 'task', title: '約家長面談',
    text: list.length ? '選一位學生（滿意度低的在前面），約在今天或明天 14:00–16:30。' : '所有學生的家長都已經約好了。',
    choices: [
      ...list.map(st => ({ text: st.name, meta: `滿意度 ${st.satisfaction}%${st.meetingPending ? '・需要面談' : ''}`, studentId: st.id })),
      { text: '返回' },
    ],
    closeText: '返回',
  });
}

// ───────── 經理碎碎念（§9.2）：對話框，時鐘不停 ─────────
function openRantDialog() {
  const r = rantPrompt(state);
  if (!r) return;
  ui.dialog = { type: 'rant', id: r.id };
  presentRant(state); // 從顯示的這一刻開始算「沒回應」
  dialog.show({
    key: `rant:${r.id}`, kind: 'rant', title: '經理碎碎念',
    text: r.text, timer: '',
    choices: [
      { text: RANT_CHOICES.listen, meta: `〔${CONFIG.manager.listenMinutes} 分〕` },
      { text: RANT_CHOICES.excuse, meta: '' },
    ],
  });
}

function pickRant(i) {
  const choice = i === 0 ? 'listen' : 'excuse';
  const r = answerRant(state, choice);
  if (!r.ok) {
    if (r.reason === 'busy') toast('還在忙，等一下……', 1200);
    ui.dialog = null;
    dialog.close();
    return;
  }
  ui.dialog = null;
  dialog.close();
  handleEvents(r.out);
  if (choice === 'excuse') toast(`你：${EXCUSES[state.manager.rants % EXCUSES.length]}`, 2400);
  else toast('你點頭點了五分鐘。經理滿意地拍拍你的肩膀。', 2400);
}

// 經理走到旁邊開始念：沒有其他對話框、沒有在忙就打開（玩家正在處理別的事件就等一下）
function syncRant() {
  if (ui.modal) return;
  const r = rantPrompt(state);
  if (ui.dialog?.type === 'rant') {
    if (!r || r.id !== ui.dialog.id) {
      ui.dialog = null;
      dialog.close();
    }
    return;
  }
  if (r && !dialog.open && !isBusy(state) && !ui.anim) openRantDialog();
}

function closeDialog() {
  if (ui.dialog?.type === 'event') cancelEvent(state, ui.dialog.instId); // 只有玩家自己開的預約會被取消
  ui.dialog = null;
  dialog.close();
}

function pickChoice(i) {
  const d = ui.dialog;
  const m = dialog.model;
  if (!d || !m) return;
  if (d.type === 'rant') {
    pickRant(i);
    return;
  }
  if (d.type === 'phone') {
    const c = m.choices[i];
    const inst = c.instId && state.events.active.find(x => x.id === c.instId);
    if (inst) openEventDialog(inst);
    else if (c.action === 'students') openStudentList();
    else if (c.action === 'close') closeDialog();
    else openPhoneMenu(); // 那通電話已經沒了
    return;
  }
  if (d.type === 'students') {
    const c = m.choices[i];
    if (c.studentId == null) openPhoneMenu();
    else openEventDialog(startTask(state, 'meetingBook', { studentId: c.studentId }));
    return;
  }
  const inst = state.events.active.find(x => x.id === d.instId);
  if (!inst) {
    closeDialog();
    return;
  }
  const r = choose(state, inst.id, m.choices[i].index);
  if (!r.ok) {
    if (r.reason === 'busy') toast('還在忙，等一下……', 1200);
    else if (r.reason === 'waiting') toast(waitingText(state, inst), 1200);
    else if (r.reason === 'invalid') {
      toast('這個選項已經不能選了（時間過了），請重新選擇。', 2200);
      showEventDialog(inst);
    }
    return;
  }
  if (r.dismissed) { // 「晚點再打」
    closeDialog();
    return;
  }
  sfx(choiceCue(r));
  handleEvents(r.out);
  // 結果不好 → 前輩短評（core/mentor.js）接在結果下面，顯示久一點（提示在地圖外面，不擋畫面）
  if (r.tip) toast(`${r.text ? `${r.text}\n` : ''}💡 ${r.tip}`, 6500);
  else if (r.text) toast(r.text, 3200);
  // 還有下一步、還在同一個地方、也不用忙 → 對話框繼續；不然關掉
  const still = state.events.active.find(x => x.id === inst.id);
  if (still && !isBusy(state) && playerMatches(state, still, state.player)) {
    showEventDialog(still);
  } else {
    ui.dialog = null;
    dialog.close();
  }
}

// 對話框開著時的按鍵（回傳 true = 吃掉：不走路、不觸發互動）
function dialogKey(e) {
  if (!dialog.open) return false;
  const c = e.code;
  if (c === 'ArrowUp' || c === 'KeyW') dialog.move(-1);
  else if (c === 'ArrowDown' || c === 'KeyS') dialog.move(1);
  else if (c === 'ArrowLeft' || c === 'ArrowRight' || c === 'KeyA' || c === 'KeyD') { /* 吃掉，不移動 */ }
  else if (c === 'Space' || c === 'Enter' || c === 'KeyE') { if (!e.repeat) dialog.confirm(); }
  else if (/^(Digit|Numpad)[1-9]$/.test(c)) dialog.pick(Number(c.at(-1)) - 1);
  else if (c === 'Escape' || c === 'Backspace') dialogBack();
  else return false;
  return true;
}

// Esc／Backspace、對話框右上的「關閉／返回」
function dialogBack() {
  if (ui.dialog?.type === 'rant') pickRant(1); // 想走 = 找藉口溜走
  else if (ui.dialog?.type === 'students') openPhoneMenu();
  else closeDialog();
}

// 每一格：實例不見了、地點對不上了（例如家長走去面談桌、教室長被移走）→ 關掉；否則更新倒數
function syncDialog() {
  const d = ui.dialog;
  if (!d || d.type !== 'event') return;
  const inst = state.events.active.find(x => x.id === d.instId);
  // ephemeral（自己開的預約）不在 eventAt 裡，但人還在電話旁就繼續
  if (!inst || !playerMatches(state, inst, state.player)) {
    closeDialog();
    return;
  }
  // 選項（例如「約今天 14:40」）會隨時間改變：內容變了就重畫
  const sig = availableChoices(state, inst).map(c => `${c.index}:${c.text}`).join('|');
  if (dialog.model?.key !== `${inst.id}:${inst.step}` || d.sig !== sig) {
    d.sig = sig;
    showEventDialog(inst);
  } else dialog.setTimer(timerText(inst));
}

function handleEvents(events) {
  audio.playAll(cuesForEvents(events)); // 音效（core/cues.js）
  for (const e of events) {
    if (e.type === 'satisfaction' && e.floor === state.player.floor) {
      const sign = e.delta >= 0 ? '+' : '';
      floaters.spawn(`${sign}${e.delta}%`, e.x, e.y - (e.source === 'event' ? 1.1 : 0.6), cssScale, e.delta >= 0 ? 'up' : 'down');
    } else if (e.type === 'eventTimeout' && e.kind !== 'mission') {
      toast(`⌛ ${e.title}：${e.text}`, 3600);
    } else if (e.type === 'missionDone') {
      toast(`★ 加分任務完成：${e.title}（+${e.awarded}${e.awarded < e.points ? '，加分已達上限' : ''}）`, 3600);
      celebrate(performance.now(), `★ +${e.awarded}`);
    } else if (e.type === 'trashReminder') {
      toast('🗑 10 分鐘後（19:00）要倒垃圾：2F 廁所和 1F 的垃圾桶，19:30 前拿到門口！', 4200);
    } else if (e.type === 'missionCancelled') {
      toast(`加分任務取消：${e.title}（颱風停課，看訊息匣）`, 3200);
    } else if (e.type === 'missionFailed') {
      toast(`加分任務失敗：${e.title}${e.note ? `（${e.note}）` : ''}`, 3200);
    } else if (e.type === 'managerMood') {
      const npc = state.npcs.find(n => n.id === MANAGER_NPC_ID);
      if (npc && npc.floor === state.player.floor) {
        const pos = npcDrawPos(npc);
        floaters.spawn(e.delta > 0 ? `經理 +${e.delta}` : `經理 ${e.delta}`, pos.x, pos.y - 1.2, cssScale, e.delta > 0 ? 'up' : 'down');
      }
      if (e.delta < 0 && e.why !== '找藉口溜走') toast(`經理皺起眉頭，在資料夾上寫了什麼……（${e.why}）`, 2600);
    } else if (e.type === 'managerLeft') {
      toast(`經理離開了。評語 ${e.comment > 0 ? '+' : ''}${e.comment}（看訊息匣）`, 3600);
    } else if (e.type === 'eventSpawned' && e.kind === 'event' && state.clock.day === 1 && !ui.tutorialFirstEvent) {
      ui.tutorialFirstEvent = true;
      toast(`！ ${e.title}`, 2000);
      toast(`💡 ${touchMode ? TUTORIAL_FIRST_EVENT_TOUCH : TUTORIAL_FIRST_EVENT}`, 5200, { tip: true });
    } else if (e.type === 'eventSpawned' && e.kind === 'event') {
      toast(`！ ${e.title}`, 2000);
    } else if (e.type === 'enrolled') {
      toast(`🎉 新生入會：${e.name}！`, 3200);
      celebrate(performance.now(), '新生入會！');
    } else if (e.type === 'withdrawn') {
      // 提示在 syncWithdrawals（所有原因的休會都會經過 today.stats.withdrawals）
    } else if (e.type === 'rescued') {
      toast(`💖 ${e.name} 的家長放心了！（滿意度回來了）`, 3200);
      celebrate(performance.now(), '救回來了！');
    } else if (e.type === 'strike') {
      toast(`📋 區管記點 +1：${e.reason}（本週 ${e.points}／${modeOf(state).talkAt}）`, 3400);
    } else if (e.type === 'talkScheduled') {
      toast(e.last ? `📋 記滿 ${modeOf(state).talkAt} 點！區管直接寫進考核（總分 −${e.penalty}）。`
        : e.again ? `📋 又記滿 ${modeOf(state).talkAt} 點！記點罰分再一次（總分 −${e.penalty}），約談時一起算。`
        : `📋 記滿 ${modeOf(state).talkAt} 點！區管要約談（總分 −${e.penalty}，看訊息匣）`, 4200);
    } else if (e.type === 'wordOfMouth') {
      toast(`💬 消息傳開了：同時段的 ${e.count} 位學生也聽說了「${e.title}」……`, 3200);
    } else if (e.type === 'badge') {
      // 提示、存檔在 syncBadges
    } else if (e.type === 'notice') {
      toast(e.text, 3200);
    } else if (e.type === 'binCollected') {
      toast(state.events.active.some(i => i.defId === 'trashRun' && i.step === 'door') ? '兩袋都拿到了！快拿去 1F 門口！' : '收好一袋，還有一個垃圾桶。', 2200);
    } else if (e.type === 'closure') {
      toast(`🌀 第${e.day}天颱風停課！快到電話通知家長。`, 4200);
    } else if (e.type === 'trashDone') {
      toast('垃圾準時拿到門口了！（倒垃圾 +1）', 2600);
      celebrate(performance.now(), '倒垃圾 +1');
    } else if (e.type === 'gameOver') {
      ui.anim = null;
      if (dialog.open) closeDialog();
      openBlockingScreen();
    } else if (e.type === 'dayEnded') {
      ui.anim = null;
      if (dialog.open) closeDialog();
      openBlockingScreen();
    } else if (e.type === 'npcStuck' && DEBUG) {
      console.info('[debug] NPC 找不到路，原地等待重試', e.id, e.target);
    }
  }
}

function updatePlayer(now) {
  if (ui.anim && now >= ui.anim.end) ui.anim = null;
  if (ui.modal) ui.route = null;
  if (ui.anim || ui.modal) return;
  if (dialog.open || isBusy(state)) {
    input.consumePressed(); // 忙的時候按的方向鍵不要留到之後
    ui.route = null; // 點地圖走路：對話框打開、開始忙 → 停下來
    return;
  }
  const pressed = input.consumePressed();
  const held = input.currentDir();
  if (held || pressed) ui.route = null; // 方向鍵（鍵盤、觸控）接手
  const pick = pickMoveDir({ held, pressed, stairLock: ui.stairLock });
  ui.stairLock = pick.stairLock;
  let dir = pick.dir;
  const routed = !dir && !!ui.route;
  if (routed) dir = routeStep();
  if (!dir) return;
  const before = state.player;
  const after = tryMove(before, dir);
  state.player = after;
  const sameFloorMove = after.floor === before.floor && (after.x !== before.x || after.y !== before.y);
  const floorChanged = after.floor !== before.floor;
  if (routed && !sameFloorMove && !floorChanged) ui.route = null; // 撞牆（不應該發生）：別一直原地轉
  if (floorChanged) {
    ui.stairLock = dir;
    floaters.clear();
    celebrations.clear();
  }
  if (sameFloorMove || floorChanged) {
    closeDropdowns(); // 小標籤模式：訊息匣、事件紀錄的下拉在走路時收起來
    const dur = 1000 / (CONFIG.walkTilesPerSecond * manager.traits.speedMult);
    // 換層時不做補間，只等同樣的時間，避免按住方向鍵時連續換層
    ui.anim = {
      fromX: sameFloorMove ? before.x : after.x,
      fromY: sameFloorMove ? before.y : after.y,
      start: now,
      end: now + dur,
    };
  }
}

function update(now) {
  if (!state) return;
  const dt = ui.lastNow === null ? 0 : now - ui.lastNow;
  ui.lastNow = now;
  // 擋住畫面的頁面（結算、結束、標題、說明）、對話框開著、或分頁在背景時，遊戲時間暫停（單一畫面的時間另有上限）
  const dialogPause = CONFIG.dialogPausesClock && dialog.open;
  if (!PAUSING_SCREENS.has(ui.modal) && !dialogPause && !document.hidden) handleEvents(stepGame(state, dt, { speed: ui.speed }));
  if (ui.debugQueue.length && !ui.modal) {
    ui.debugQueue = ui.debugQueue.filter(id => {
      const out = [];
      const inst = spawnEvent(state, id, { out });
      if (inst) handleEvents(out);
      return !inst;
    });
  }
  syncBadges(now);
  syncWithdrawals();
  updatePlayer(now);
  syncDialog();
  syncRant();
  updateNotice(now);
  tutorialTick();
}

function playerEntity(now) {
  const p = state.player;
  let x = p.x;
  let y = p.y;
  if (ui.anim) {
    const k = Math.min(1, (now - ui.anim.start) / (ui.anim.end - ui.anim.start));
    x = ui.anim.fromX + (p.x - ui.anim.fromX) * k;
    y = ui.anim.fromY + (p.y - ui.anim.fromY) * k;
  }
  const bob = ui.anim ? Math.floor(now / 100) % 2 : 0;
  const px = Math.round(x * TILE_PX);
  const feet = Math.round(y * TILE_PX) + TILE_PX;
  const img = rowsCanvas(manager.sprite, manager.palette);
  return {
    kind: 'player', y: feet, z: 2,
    draw: g => {
      g.drawImage(img, px, feet - img.height - bob);
      const bags = carriedBags(state);
      drawCarriedBags(g, bags, px, feet - bob);
      drawCarriedItems(g, carriedItems(state), px, feet - bob, bags);
      drawBusyBar(g, state, px, feet - img.height);
    },
  };
}

// 教室長身體中心（邏輯像素）：停電時的光圈中心
function playerCenter(now) {
  const p = state.player;
  let { x, y } = p;
  if (ui.anim) {
    const k = Math.min(1, (now - ui.anim.start) / (ui.anim.end - ui.anim.start));
    x = ui.anim.fromX + (p.x - ui.anim.fromX) * k;
    y = ui.anim.fromY + (p.y - ui.anim.fromY) * k;
  }
  return { x: x * TILE_PX + 8, y: y * TILE_PX + 2 };
}

// 每一格重複使用的陣列，避免一直配置新的
const entities = [];
const seated = [];
const NO_LABELS = Object.freeze([]);

function render(now) {
  if (!state) return;
  const p = state.player;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.fillStyle = '#2a2833';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.setTransform(pixelScale, 0, 0, pixelScale, 0, TOP_MARGIN * pixelScale);
  ctx.imageSmoothingEnabled = false;
  drawFloor(ctx, p.floor);
  entities.length = 0;
  seated.length = 0;
  for (const e of floorProps(p.floor)) entities.push(e);
  npcEntities(state, p.floor, now, entities, seated);
  entities.push(playerEntity(now));
  if (p.floor === 2 && roachesActive(state)) drawRoaches(ctx, now); // A9：蟑螂在地上跑（畫在人物下面）
  drawEntities(ctx, entities);
  drawHearts(ctx, state, seated);
  if (p.floor === 1 && state.today?.rainy) drawRain(ctx, now);
  // A6 停電：暗色遮罩，只有教室長周圍有光（事件標記畫在遮罩上面，才知道要去哪）
  if (isDark(state)) {
    const c = playerCenter(now);
    drawDarkness(ctx, c.x, c.y, now, seated.map(s => ({ x: s.npc.x * TILE_PX + 8, y: s.npc.y * TILE_PX - 2 })));
  }
  drawEventMarkers(ctx, state, p.floor, now);
  if (ui.route?.marker?.floor === p.floor) drawTapMarker(ctx, ui.route.marker, now, { interact: ui.route.interact, tilePx: TILE_PX });
  celebrations.draw(ctx, p.floor, now);

  // 忙的時候不顯示面對物件的標籤（會蓋住頭上的進度條）
  labelLayer.update(isBusy(state) ? NO_LABELS : visibleLabels(p, showAllLabels), cssScale, screenSize);
  hud.update(state, p.floor);
  updateGoalsScroll();
  eventLog.update(state, now);

  if ((!ui.toast || now >= ui.toast.until) && ui.toasts.length) {
    while (ui.toasts.length > 1 && now - ui.toasts[0].at > 6000) ui.toasts.shift(); // 排太久的舊提示就跳過
    const t = ui.toasts.shift();
    ui.toast = { text: t.text, until: now + t.ms };
  } else if ((!ui.toast || now >= ui.toast.until) && ui.tips.length) {
    const t = ui.tips.shift();
    ui.toast = { text: t.text, until: now + t.ms, ms: t.ms, tip: true };
  }
  const toastText = ui.toast && now < ui.toast.until ? ui.toast.text : null;
  if (toastText !== lastToastText) {
    if (toastText === null) {
      toastEl.hidden = true;
    } else {
      toastEl.textContent = toastText;
      toastEl.hidden = false;
    }
    lastToastText = toastText;
  }
}

function frame(now) {
  update(now);
  render(now);
  requestAnimationFrame(frame);
}

// 從背景回來時不要把隱藏期間的時間算進去
document.addEventListener('visibilitychange', () => {
  ui.lastNow = null;
  touchControls.release(); // 切到背景時手指還按著方向鍵：放開
});

// 除錯：?debug=1 時可以從主控台讀遊戲狀態（window.__game.state）
const waitingForVisitorDbg = inst => waitingForVisitor(state, inst);
if (DEBUG) {
  window.__game = {
    get state() { return state; },
    setSpeed: n => { ui.speed = n; },
    spawn: id => spawnEvent(state, id, { out: [] })?.id ?? null,
    interact: () => { const i = eventAt(state, state.player); if (i) openEventDialog(i); return i?.id ?? null; },
    // Phase D 驗證用
    continueDay: () => continueDay(),
    finish: (kind = 'graded', reason = null) => { finishGame(state, kind, reason); evaluateBadges(state); openBlockingScreen(); return state.ending; },
    withdraw: n => { for (const st of state.students.filter(x => x.status === 'enrolled').slice(0, n)) withdraw(state, st); },
    teleport: (floor, x, y, facing = 'down') => { state.player = { ...state.player, floor, x, y, facing }; ui.anim = null; ui.route = null; },
    // 觸控驗證用：目前的路線、版面（地圖在畫面上的位置與每個邏輯像素的 CSS 大小）
    route: () => (ui.route ? { goal: ui.route.goal, marker: ui.route.marker } : null),
    view: () => { const r = canvas.getBoundingClientRect(); return { left: r.left, top: r.top, width: r.width, height: r.height, cssScale: r.width / LOGICAL_W, tilePx: TILE_PX, offsetY: TOP_MARGIN, touch: touchMode }; },
    // Phase E 驗證用
    mission: id => beginMission(state, id)?.id ?? null,
    managerToday: () => {
      state.manager = { ...planManagerVisit(state.seed), day: state.clock.day, plannedDay: state.clock.day };
      state.bonus.comment = 0;
      return startManagerDay(state)?.id ?? null;
    },
    rantNow: () => { if (state.manager.status === 'visiting') { state.manager.nextRant = state.clock.minute; state.manager.rant = null; } },
    advance: minutes => { handleEvents(advanceGame(state, minutes)); },
    // Phase F1 驗證用
    closeTomorrow: () => { const out = []; closeTomorrow(state, out); handleEvents(out); return state.closedDays; },
    setFlag: (k, v = true) => { state.flags[k] = v; },
    // Phase G 驗證用
    strike: (n = 1) => { const out = []; for (let i = 0; i < n; i++) addStrikeDbg(state, '除錯', out); handleEvents(out); return strikeState(state); },
    celebrate: text => celebrate(performance.now(), text ?? '新生入會！'),
    setRain: (v = true) => { state.today.rainy = v; },
    // Phase F2：走到某個實例目前這一步的地點（座位、物件、人物、樓層）要按的方向鍵；全館事件回傳 []
    keysFor: instId => {
      const inst = state.events.active.find(i => i.id === instId);
      if (!inst) return null;
      const loc = stepLocation(state, inst);
      if (loc.kind === 'global') return [];
      const DIR = { '0,-1': 'ArrowUp', '0,1': 'ArrowDown', '-1,0': 'ArrowLeft', '1,0': 'ArrowRight' };
      const toKeys = (path, face) => {
        const keys = [];
        let cur = { ...state.player };
        for (const n of path) {
          if (n.floor !== cur.floor) { cur = n; continue; }
          const k = DIR[`${n.x - cur.x},${n.y - cur.y}`];
          if (k) keys.push(k);
          cur = n;
        }
        if (face) keys.push(face);
        return keys;
      };
      if (loc.kind === 'floor') {
        if (state.player.floor === loc.floor) return [];
        const path = findPath(state.player, { floor: loc.floor, x: loc.x, y: loc.y });
        return path ? toKeys(path, null) : null;
      }
      const npcTarget = loc.kind === 'npc' ? (waitingForVisitorDbg(inst) && loc.npc.target ? loc.npc.target : { floor: loc.floor, x: Math.round(loc.npc.x), y: Math.round(loc.npc.y) }) : null;
      const targets = npcTarget ? [npcTarget] : loc.tiles;
      let best = null;
      for (const t of targets) {
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          const goal = { floor: t.floor, x: t.x + dx, y: t.y + dy };
          const here = state.player.floor === goal.floor && state.player.x === goal.x && state.player.y === goal.y;
          const path = here ? [] : findPath(state.player, goal);
          if (path && (!best || path.length < best.path.length)) best = { path, face: DIR[`${-dx},${-dy}`] };
        }
      }
      return best ? toKeys(best.path, best.face) : null;
    },
    // 走到某個物件旁邊（面對它）要按的方向鍵
    pathTo: target => {
      const DIR = { '0,-1': 'ArrowUp', '0,1': 'ArrowDown', '-1,0': 'ArrowLeft', '1,0': 'ArrowRight' };
      let best = null;
      for (const t of tileTargets(target)) {
        for (const [dx, dy] of [[0, 1], [0, -1], [1, 0], [-1, 0]]) {
          const goal = { floor: t.floor, x: t.x + dx, y: t.y + dy };
          const path = findPath(state.player, goal);
          if (path && (!best || path.length < best.path.length)) best = { path, face: DIR[`${-dx},${-dy}`] };
        }
      }
      if (!best) return null;
      const keys = [];
      let cur = { ...state.player };
      for (const n of best.path) {
        if (n.floor !== cur.floor) { cur = n; continue; } // 換層：踩上樓梯那一步已經按過了
        const k = DIR[`${n.x - cur.x},${n.y - cur.y}`];
        if (k) keys.push(k);
        cur = n;
      }
      keys.push(best.face);
      return keys;
    },
  };
}

// 觸控裝置：一開始就是觸控模式（標題畫面的操作說明也是觸控的說法）；滑鼠為主的裝置第一次碰螢幕才切換（之後一直是觸控模式）
// pointer: coarse，或有觸控點而且主要的指標不是能懸停的滑鼠／觸控板（有觸控螢幕的筆電仍是鍵盤模式，碰螢幕才切換）
function isTouchDevice() {
  const mq = q => window.matchMedia?.(q).matches ?? false;
  if (mq('(pointer: coarse)')) return true;
  return (navigator.maxTouchPoints ?? 0) > 0 && !mq('(hover: hover) and (pointer: fine)');
}
// ───────── PWA：service worker（離線玩、加到主畫面）─────────
// 只在 https 的正式網址（GitHub Pages）註冊。本機開發（localhost、區網的 http）不註冊，而且把以前註冊過的移除，
// 才不會拿到舊檔案；要在本機測試就加 ?sw=1。註冊好之後把這次載入的檔案清單交給它存起來（第一次開啟也能離線玩）。
function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) return;
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const wanted = params.has('sw') || (location.protocol === 'https:' && !local);
  if (!wanted) {
    navigator.serviceWorker.getRegistrations?.().then(rs => rs.forEach(r => r.unregister())).catch(() => {});
    return;
  }
  navigator.serviceWorker.register('sw.js')
    .then(() => navigator.serviceWorker.ready)
    .then(reg => {
      const urls = performance.getEntriesByType('resource').map(e => e.name).filter(u => u.startsWith(location.origin));
      reg.active?.postMessage({ type: 'precache', urls: [new URL('./', location.href).href, ...new Set(urls)] });
    })
    .catch(() => { /* 不能用就算了：遊戲照玩 */ });
}
if (document.readyState === 'complete') registerServiceWorker();
else window.addEventListener('load', registerServiceWorker, { once: true });

if (isTouchDevice()) setTouchMode(true);
window.addEventListener('touchstart', () => setTouchMode(true), { passive: true, once: true });
setupSelect();
setupTitle();
showTitle();
requestAnimationFrame(frame);
