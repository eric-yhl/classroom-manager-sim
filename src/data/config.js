// 所有可調整的數值集中在這裡。時間單位：遊戲分鐘（一天從 0 點算起，840 = 14:00），除非另外註明。
const hm = (h, m = 0) => h * 60 + m;

export const CONFIG = {
  // 教室長走路速度（現實時間，每秒幾格）
  walkTilesPerSecond: 6,

  time: {
    dayStart: hm(14),
    dayEnd: hm(22),
    realSecondsPerDay: 300, // 一天 8 小時 = 480 遊戲分鐘 → 1 遊戲分鐘 = 0.625 秒
    maxFrameMs: 250, // 單一畫面最多推進的現實時間（分頁在背景時不會一次跳很多）
    slots: [
      { id: 1, start: hm(16, 30), end: hm(18) },
      { id: 2, start: hm(18, 15), end: hm(19, 45) },
      { id: 3, start: hm(20), end: hm(21, 30) },
    ],
    daysPerWeek: 5,
    totalDays: 20,
    weekdays: ['一', '二', '三', '四', '五'],
  },

  seats: 15,

  students: {
    count: 20,
    satisfactionMin: 70,
    satisfactionMax: 90,
    weeklySessions: 2,
    sessionGain: 2, // 一堂課沒發生任何問題：+2%
    meetingBelow: 60, // 低於 60% → 「聯絡家長面談」任務
    withdrawBelow: 40, // 低於 40% → 休會
    arriveEarlyMin: 5, // 提早 5–15 分鐘出發
    arriveEarlyMax: 15,
    lateChance: 0.15, // 15% 機率晚到
    lateMaxMin: 10, // 晚 1–10 分鐘才出發
    tilesPerGameMinute: 2, // 走路速度（≈ 現實每秒 3.2 格）
  },

  teachers: {
    count: 7,
    perDayMin: 3,
    perDayMax: 4,
    studentsPerTeacher: 4, // 一位老師一個時段最多帶 4 位學生
    onFloorMin: 2, // 有學生的時段，至少 2 位在 2F（學生多時 ceil(學生數 / 4) 位）
    goUpBeforeMin: 10, // 時段開始前 10 分鐘上樓
    tilesPerGameMinute: 1.5,
    wanderPauseMin: 3, // 在 2F 走道停留 3–8 分鐘再換位置
    wanderPauseMax: 8,
  },
};
