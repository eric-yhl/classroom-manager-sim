// 音效：WebAudio 即時合成（方波、三角波、一點點雜訊），沒有任何音檔。短、復古、音量小。
// - AudioContext 在第一次使用者操作（點、按鍵）時才建立；iOS 一定要在操作裡 resume，所以每次操作都順便 resume。
// - 靜音（V 鍵、畫面上的喇叭按鈕）記在 localStorage；靜音時完全不建立 AudioContext（不會打斷手機正在放的音樂）。
// - 什麼時候響哪一種由 core/cues.js 決定；這裡只負責發聲。
export const SOUND_KEY = 'classroom-manager-sim.sound';

const NOTE = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, Bb4: 466.16, B4: 493.88,
  C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, B5: 987.77,
  C6: 1046.5, D6: 1174.66, E6: 1318.51, G6: 1567.98, C7: 2093 };
const VOLUME = 0.32; // 整體音量（每個音自己還有 vol）

// 每一種音效：在時間 t 排好要發的音。n(t, 頻率, 長度, 選項)、hiss(t, 長度, 音量)
const CUES = {
  click: (n, t) => n(t, NOTE.A5, 0.03, { type: 'square', vol: 0.05 }),
  event: (n, t) => { n(t, NOTE.A5, 0.06); n(t + 0.08, NOTE.D6, 0.09); },
  good: (n, t) => { n(t, NOTE.C5, 0.07, { type: 'triangle', vol: 0.2 }); n(t + 0.07, NOTE.E5, 0.07, { type: 'triangle', vol: 0.2 }); n(t + 0.14, NOTE.G5, 0.12, { type: 'triangle', vol: 0.2 }); },
  bad: (n, t) => { n(t, NOTE.E4, 0.11, { slideTo: NOTE.D4 }); n(t + 0.13, NOTE.C4, 0.2, { slideTo: 240 }); },
  withdraw: (n, t) => { for (const [i, f] of [NOTE.G4, NOTE.E4, NOTE.C4].entries()) n(t + i * 0.16, f, 0.18, { type: 'triangle', vol: 0.22 }); },
  star: (n, t, hiss) => { for (const [i, f] of [NOTE.C6, NOTE.E6, NOTE.G6, NOTE.C7].entries()) n(t + i * 0.055, f, 0.07, { type: 'square', vol: 0.06 }); hiss(t + 0.2, 0.18, 0.03); },
  badge: (n, t, hiss) => {
    for (const [i, f] of [NOTE.G5, NOTE.C6, NOTE.E6, NOTE.G6].entries()) n(t + i * 0.07, f, 0.08, { type: 'square', vol: 0.06 });
    n(t + 0.3, NOTE.C7, 0.25, { type: 'triangle', vol: 0.15 });
    hiss(t + 0.3, 0.25, 0.03);
  },
  summary: (n, t) => { n(t, NOTE.G5, 0.12, { type: 'triangle', vol: 0.2 }); n(t + 0.14, NOTE.C6, 0.22, { type: 'triangle', vol: 0.2 }); },
  // 結局：每個評等一段
  'final-S': (n, t, hiss) => { melody(n, t, [[NOTE.C5, 1], [NOTE.E5, 1], [NOTE.G5, 1], [NOTE.C6, 2], [NOTE.G5, 1], [NOTE.C6, 4]], 0.1, 'square', 0.08); bass(n, t, [NOTE.C4, NOTE.G4, NOTE.C4], 0.3); hiss(t + 0.9, 0.4, 0.03); },
  'final-A': (n, t) => { melody(n, t, [[NOTE.C5, 1], [NOTE.E5, 1], [NOTE.G5, 1], [NOTE.E5, 1], [NOTE.C6, 3]], 0.11, 'square', 0.08); bass(n, t, [NOTE.C4, NOTE.G4], 0.33); },
  'final-B': (n, t) => { melody(n, t, [[NOTE.E5, 1], [NOTE.G5, 1], [NOTE.C6, 3]], 0.13, 'triangle', 0.2); bass(n, t, [NOTE.C4], 0.4); },
  'final-C': (n, t) => { melody(n, t, [[NOTE.E5, 1], [NOTE.D5, 1], [NOTE.C5, 3]], 0.16, 'triangle', 0.2); bass(n, t, [NOTE.A4 / 2], 0.5); },
  'final-D': (n, t) => { melody(n, t, [[NOTE.C5, 1], [NOTE.B4, 1], [NOTE.Bb4, 1], [NOTE.A4, 4]], 0.18, 'triangle', 0.2); },
  'final-over': (n, t) => { melody(n, t, [[NOTE.G4, 1], [NOTE.F4, 1], [NOTE.E4, 1], [NOTE.C4, 4]], 0.2, 'square', 0.06); },
};

// 一串音符：[頻率, 拍數]；beat 秒一拍
function melody(n, t, notes, beat, type, vol) {
  let at = t;
  for (const [f, k] of notes) {
    n(at, f, beat * k * 0.9, { type, vol });
    at += beat * k;
  }
}
// 低音：每個音一拍（beat 秒），跟著旋律開頭走
function bass(n, t, notes, beat) {
  notes.forEach((f, i) => n(t + i * beat, f / 2, beat * 0.9, { type: 'triangle', vol: 0.16 }));
}

function readMuted(storage) {
  try { return storage?.getItem(SOUND_KEY) === 'off'; } catch { return false; }
}

export function createAudio({ storage = null, target = window } = {}) {
  let muted = readMuted(storage);
  let ctx = null;
  let master = null;
  let noiseBuf = null;
  const lastPlayed = new Map(); // 同一種音效 120 ms 內不重複
  const listeners = new Set();

  function ensure() {
    if (muted) return null;
    if (!ctx) {
      const AC = target.AudioContext ?? target.webkitAudioContext;
      if (!AC) return null;
      try {
        ctx = new AC();
      } catch {
        return null;
      }
      master = ctx.createGain();
      master.gain.value = VOLUME;
      master.connect(ctx.destination);
    }
    // suspended，或 iOS 被電話／其他 App 打斷之後的 'interrupted'：在使用者操作裡 resume
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    return ctx;
  }
  // 使用者操作時建立／喚醒（iOS 只有在操作裡 resume 才有效）
  for (const ev of ['pointerdown', 'keydown', 'touchend']) target.addEventListener(ev, () => ensure(), { capture: true, passive: true });

  function note(t, freq, dur, { type = 'square', vol = 0.07, slideTo = null } = {}) {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slideTo) o.frequency.linearRampToValueAtTime(slideTo, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(vol, t + 0.006);
    g.gain.setValueAtTime(vol, t + Math.max(0.006, dur * 0.6));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(master);
    o.start(t);
    o.stop(t + dur + 0.02);
  }
  function hiss(t, dur, vol) {
    if (!noiseBuf) {
      noiseBuf = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.5), ctx.sampleRate);
      const d = noiseBuf.getChannelData(0);
      let s = 12345; // 固定的雜訊（不用 Math.random）
      for (let i = 0; i < d.length; i++) {
        s = (s * 1103515245 + 12345) >>> 0;
        d[i] = (s / 4294967296) * 2 - 1;
      }
    }
    const src = ctx.createBufferSource();
    src.buffer = noiseBuf;
    const f = ctx.createBiquadFilter();
    f.type = 'highpass';
    f.frequency.value = 5000;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f).connect(g).connect(master);
    src.start(t);
    src.stop(t + dur);
  }

  return {
    get muted() { return muted; },
    // 播一個音效（靜音、還沒有使用者操作過、瀏覽器不支援時什麼都不做）
    play(name, delay = 0) {
      const fn = CUES[name];
      if (!fn || muted || !ctx || ctx.state !== 'running') return false;
      const now = performance.now();
      if (now - (lastPlayed.get(name) ?? -1e9) < 120) return false;
      lastPlayed.set(name, now);
      try {
        fn(note, ctx.currentTime + 0.01 + delay, hiss);
      } catch {
        return false;
      }
      return true;
    },
    // 好幾個音效：錯開一點點
    playAll(names) {
      names.forEach((n, i) => this.play(n, i * 0.12));
    },
    setMuted(v) {
      muted = !!v;
      try { storage?.setItem(SOUND_KEY, muted ? 'off' : 'on'); } catch { /* 存不了就算了 */ }
      if (muted && ctx) ctx.suspend().catch(() => {});
      else ensure();
      for (const fn of listeners) fn(muted);
    },
    toggle() {
      this.setMuted(!muted);
      return muted;
    },
    onChange(fn) { listeners.add(fn); fn(muted); },
  };
}
