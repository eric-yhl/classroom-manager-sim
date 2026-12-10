// 存檔（設計文件 §2、§11）：每天結算按繼續後存到 localStorage。
// storage 由呼叫端傳進來（瀏覽器：window.localStorage；測試：假的物件），所以這裡沒有 window／document。
// localStorage 可能不能用（隱私模式、被停用、容量滿了）：全部包在 try/catch，失敗只回報，不讓遊戲壞掉。
import { serialize, deserialize, SAVE_VERSION } from './state.js';

export const SAVE_KEY = 'classroom-manager-sim.save';

export function saveGame(storage, state) {
  if (!storage) return { ok: false, error: 'unavailable' };
  try {
    storage.setItem(SAVE_KEY, serialize(state));
    return { ok: true };
  } catch (e) {
    return { ok: false, error: 'write', message: String(e?.message ?? e) };
  }
}

function readRaw(storage) {
  if (!storage) return { error: 'unavailable' };
  try {
    const raw = storage.getItem(SAVE_KEY);
    return raw == null ? { error: 'none' } : { raw };
  } catch {
    return { error: 'unavailable' };
  }
}

// 看起來像一個完整的遊戲狀態嗎（擋掉被改壞、截斷的存檔）
function looksValid(s) {
  return !!s && typeof s === 'object' && s.clock && Number.isInteger(s.clock.day) && Number.isFinite(s.clock.minute)
    && Array.isArray(s.students) && Array.isArray(s.teachers) && s.week && s.events && Array.isArray(s.events.active)
    && typeof s.managerId === 'string' && s.rng?.plan && s.rng?.ambient;
}

// 回傳 { state } 或 { error: 'none' | 'unavailable' | 'corrupt' | 'version' | 'finished' }
export function loadGame(storage) {
  const r = readRaw(storage);
  if (r.error) return r;
  let parsed;
  try {
    parsed = JSON.parse(r.raw);
  } catch {
    return { error: 'corrupt' };
  }
  if (!parsed || typeof parsed !== 'object') return { error: 'corrupt' };
  if (parsed.version !== SAVE_VERSION) return { error: 'version', version: parsed.version ?? null };
  if (!looksValid(parsed)) return { error: 'corrupt' };
  if (parsed.finished) return { error: 'finished' };
  try {
    return { state: deserialize(r.raw) };
  } catch {
    return { error: 'corrupt' };
  }
}

// 標題畫面「繼續」按鈕要顯示的資訊；沒有可用的存檔回傳 { error }
export function savePreview(storage) {
  const r = loadGame(storage);
  if (r.error) return { error: r.error };
  const s = r.state;
  return { day: s.clock.day, managerId: s.managerId, ended: !!s.clock.ended, mode: s.mode ?? 'normal', daily: typeof s.daily === 'string' ? s.daily : null };
}

export function clearSave(storage) {
  if (!storage) return false;
  try {
    storage.removeItem(SAVE_KEY);
    return true;
  } catch {
    return false;
  }
}

export const SAVE_ERROR_TEXT = {
  version: '找到舊版本的存檔，這個版本讀不了，已經忽略。',
  corrupt: '存檔好像壞掉了，已經忽略。',
  unavailable: '瀏覽器不能存檔（可能是隱私模式），這一局不會自動存檔。',
};
