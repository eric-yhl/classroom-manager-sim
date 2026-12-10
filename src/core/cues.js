// 音效提示：把遊戲的事件（stepGame、choose 回傳的 out）對應到音效的名字。純邏輯，不碰 WebAudio。
// 畫面那邊（render/audio.js）負責真的發出聲音；這裡決定「什麼時候響哪一種」。

// 同一批事件裡同時有好幾種時，先響重要的（最多兩種，避免吵）
const PRIORITY = ['star', 'good', 'bad', 'event'];

// 單一事件 → 音效名字（不需要音效回傳 null）
export function cueForEvent(e) {
  switch (e?.type) {
    case 'eventSpawned': return e.kind === 'event' ? 'event' : null;
    case 'closure': return 'event';
    case 'eventTimeout': return e.kind === 'mission' ? null : 'bad';
    case 'strike':
    case 'talkScheduled':
    case 'missionFailed':
    case 'wordOfMouth': return 'bad';
    case 'enrolled':
    case 'rescued':
    case 'trashDone': return 'good';
    case 'missionDone': return 'star';
    default: return null; // 休會、成就另外處理（main.js 的 syncWithdrawals、syncBadges）
  }
}

// 一批事件 → 要響的音效（依重要性，最多 max 種，不重複）
export function cuesForEvents(events, max = 2) {
  const set = new Set();
  for (const e of events ?? []) {
    const c = cueForEvent(e);
    if (c) set.add(c);
  }
  return PRIORITY.filter(c => set.has(c)).slice(0, max);
}

// 對話框選了一個選項（choose 的結果）：結果不好（有前輩短評）→ bad；擲骰成功或有人滿意度上升 → good；其他 → click
export function choiceCue(r) {
  if (!r?.ok || r.dismissed) return null;
  if (r.tip) return 'bad';
  if (r.success === true || (r.out ?? []).some(e => e.type === 'satisfaction' && e.delta > 0)) return 'good';
  return 'click';
}

// 結局畫面：每個評等一段不同的小音樂；提早結束另一段
export function finalCue(ending) {
  if (!ending) return null;
  if (ending.kind === 'gameover') return 'final-over';
  return `final-${ending.grade ?? 'D'}`;
}
