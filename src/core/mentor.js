// 前輩短評：選項的結果不好（擲骰失敗、客訴處理失敗、讓滿意度下降…）時，給一句「為什麼／怎麼做比較好」。
// 資料在 src/data/events.js、tasks.js 的 tip 欄位（選項本身，或擲骰失敗的 onFail）；沒寫的用這裡的分類預設。
// 純邏輯：只看事件定義和這次選擇的結果，不碰 DOM。

// 分類的預設短評（資料沒有寫 tip、但結果不好的時候）
export const CATEGORY_TIPS = {
  teacher: '前輩：老師顧好了，學生才顧得好。先處理老師的狀況，再想辦法把課堂的空缺補上。',
  student: '前輩：對學生先關心、再講規矩；顧一個人的時候，別忘了旁邊的同學都在看。',
  parent: '前輩：家長在意的是有沒有被重視。先道歉、先聽完，再談具體的做法。',
  admin: '前輩：行政的事越拖越大條，能自己動手處理的就馬上處理。',
  lucky: '前輩：好機會不常有，多花一點時間好好把握。',
  task: '前輩：例行的事最怕敷衍，好好做一次，比事後補救省力。',
  mission: '前輩：區管交代的任務，照步驟確實做完最保險。',
};
export const DEFAULT_TIP = '前輩：下次換個做法試試看，先想想對方最在意的是什麼。';

// 會讓事情變糟的效果：滿意度下降、學生休會、約談多扣分、讓設備整天不能用、老師更容易請假、LINE 公告沒人看
const BAD_DAY_FLAGS = new Set(['copierDown', 'toiletBroken']);
const BAD_SPECIALS = new Set(['lineFail', 'missed']);
export function effectsNegative(effects) {
  if (!effects) return false;
  for (const [k, v] of Object.entries(effects)) {
    if (/Satisfaction$/.test(k) && typeof v === 'number' && v < 0) return true;
    if (k === 'withdraw' && v) return true;
    if (k === 'talkScore' && v < 0) return true;
    if (k === 'teacherLeaveBonus' && v > 0) return true;
    if (k === 'dayFlag' && BAD_DAY_FLAGS.has(v)) return true;
    if (k === 'special' && BAD_SPECIALS.has(v)) return true;
  }
  return false;
}

// 這個選項有可能得到不好的結果嗎（擲骰可能失敗，或效果本身就是扣分）
export function choiceCanGoWrong(c) {
  return !!c.roll || effectsNegative(c.effects) || effectsNegative(c.onSuccess?.effects) || effectsNegative(c.onFail?.effects);
}

// 這次選擇要不要給前輩短評；要的話回傳文字，不要回傳 null。
// - 擲骰失敗：onFail.tip → 選項的 tip → 分類預設
// - 結果不好（客訴處理失敗、效果扣分）：（成功分支的 tip）→ 選項的 tip → 分類預設
// - 沒有擲骰、結果也沒有扣分，但選項有 tip：那是「錯過機會」的選法（例如把路人趕走）→ 照樣給
// failed：引擎判定的處理失敗（客訴最後讓滿意度淨下降）
export function mentorTip(def, c, { success = null, failed = false } = {}) {
  if (!c) return null;
  const fallback = CATEGORY_TIPS[def?.category] ?? DEFAULT_TIP;
  if (success === false) return c.onFail?.tip ?? c.tip ?? fallback;
  const branch = success === true ? c.onSuccess : null;
  if (failed || effectsNegative(c.effects) || effectsNegative(branch?.effects)) return branch?.tip ?? c.tip ?? fallback;
  if (!c.roll && c.tip) return c.tip;
  return null;
}
