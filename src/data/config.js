// 所有可調整的數值集中在這裡（個別事件的數字放在 data/events.js）。時間單位：遊戲分鐘（一天從 0 點算起，840 = 14:00），除非另外註明。
const hm = (h, m = 0) => h * 60 + m;

export const CONFIG = {
  // 教室長走路速度（現實時間，每秒幾格）
  walkTilesPerSecond: 6,
  // 事件對話框開著時遊戲時間暫停（讓玩家看完再選；使用者 2026-12-07 決定）
  dialogPausesClock: true,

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
    sessionGain: 1, // 一堂課沒發生任何問題：+1%（Phase F2 平衡：原本 +2%）
    dailyDrift: -1, // 每天 22:00 全體在籍學生滿意度的自然變化（新鮮感消退；停課日不算）
    driftFloor: 60, //   滿意度低於 60% 的學生不受 dailyDrift 影響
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
    maxCount: 9, // T3 錄取新老師之後最多幾位
  },

  // 事件引擎（§7）
  events: {
    checkEveryMinutes: 5, // 每 5 遊戲分鐘檢查一次觸發／逾時（期限也都對齊這個間隔）
    maxActive: 3, // 同時最多幾個「事件」（系統任務另計）
    maxActiveDuringTrash: 2, // 倒垃圾進行中（週二、週四 19:00–19:30）同時最多幾個事件
    positiveScale: 0.25, // 事件讓學生滿意度上升的幅度 × 這個倍數（平衡用，扣分不受影響；對話框暫停後 0.5 → 0.25）
    perDayScale: 1.5, // 所有事件的 trigger.perDay × 這個倍數（平衡用；對話框暫停後 1.25 → 1.5，同時發生的事件多一點）
    minGapMinutes: 15, // 兩次觸發至少間隔
    studentEndBuffer: 15, // 要學生坐在座位上的事件：離下課不到 15 分鐘就不觸發（各事件可用 trigger.endBuffer 改）
    nearbyRadius: 2, // nearbySatisfaction：座位 2 格內（切比雪夫距離）
    historySize: 12,
    interviewCap: 0.95, // 擲骰成功率上限
    uncoveredPenalty: -8, // 時段開始時超出容量（老師不夠），多出來的學生這堂 −8%
    rescheduleCost: -2, // 被調課的學生 −2%
  },

  // 家長面談（§6）
  meetings: {
    bookFrom: hm(14), // 可以約的時間：14:00–16:30
    bookTo: hm(16, 30),
    bookLeadMinutes: 30, // 約今天：至少 30 分鐘後
    tomorrowMinute: hm(14, 30),
    callTimeoutToDayEnd: true, // 打電話任務的期限：當天 22:00
    callTimeoutPenalty: -1, // 今天沒打電話約面談（tasks.js meetingCall 的 onTimeout）
    maxArrivalDelay: 60, // 面談桌一直有人：家長最多等 60 分鐘，之後改天再約（任務回到待聯絡）
    interviewTimeout: 40, // 家長出發後 40 分鐘內要到面談桌
    missPenalty: -5,
    successGain: 15,
  },

  // A1 訪查（§7.2）
  inspection: {
    minute: hm(15),
    trashFrom: hm(19), // 「垃圾」旗標：訪查前一天 19:00 之後兩個垃圾桶都清空過
    passScore: 3, // 三項都過才算通過（陪同說明可以抵一項）
    passGain: 3, // 通過：全體在籍學生 +3%
    failLoss: -5, // 沒過：全體 −5%
  },

  // 臨時 NPC（家長、路人、應徵者、訪查員）
  visitors: {
    tilesPerGameMinute: 2,
  },

  enroll: {
    satisfaction: 75, // 新生的初始滿意度
  },

  // 每週目標（§8）
  goals: {
    // 難度表：面談數（陣列 = 隨機挑一個）、本週回數目標、在籍目標（比週一多幾人）
    difficulty: {
      normal: { interviews: [4, 5], sessions: 42, enrolledGain: 1 },
      hard: { interviews: [5], sessions: 44, enrolledGain: 2 }, // A5 區管巡店扣分
      easy: { interviews: [4], sessions: 41, enrolledGain: 1 }, // G8 區管稱讚
    },
    rotating: ['sessions', 'enrolled'], // 輪替目標：每週抽一項
    trashTarget: 2,
    trashWeekdays: [1, 3], // 週二、週四
    trashMinute: hm(19),
    trashTimeout: 30, // 19:30 前要倒完
    trashReminder: 10, // 18:50 跳提醒
    trashFailPenalty: -10, // 沒倒完：當時在座位上的學生 −10%
    weeklyPoints: [0, 3, 6, 10], // 達成 0／1／2／3 項
    failedAtMost: 1, // 只達成 0–1 項 = 目標失敗
  },

  // 評分（§9）
  score: {
    perEnrol: 6,
    enrolMax: 30,
    satisfactionWeight: 0.3,
    missionsMax: 10,
    commentMin: -3,
    commentMax: 3,
    grades: [['S', 90], ['A', 75], ['B', 60], ['C', 40]], // 以下都是 D
  },

  // 區管加分任務（§9.1）
  missions: {
    issueEvery: 2, // 第 1、3、5、…、19 天 14:00 發一個
    deadlineMinute: hm(22), // 期限：隔天 22:00
    happyAt: 90, // M1：滿意度 ≥ 90% 的學生
    rescueBelow: 70, // M3：指定一位 < 70% 的學生
    rescueTarget: 80, //     期限內回到 ≥ 80%
    interviews: 2, // M7
    soothes: 3, // M8：3 位學生
    enrolls: 1, // M9
    trashBefore: hm(19, 10), // M10：19:10 前親自倒完
    // 停課後的取消／補發（core/missions.js missionPossible）：工作時間只算 14:00–22:00
    countWorkMinutes: 480, // 計數型任務（M3、M7、M8、M9）從零開始要一整個工作天（還差一半 → 半天）
    actionWorkMinutes: 60, // 有動作的任務（M1、M4、M5、M6）至少要 1 小時
    replaceMinWork: 120, // 剩下的工作時間 ≥ 2 小時才補發新任務
  },

  // 經理查店（§9.2）
  manager: {
    dayMin: 6, // 開局時在第 6–18 天中決定
    dayMax: 18,
    lastDay: 19, // 順延超過第 19 天就不來了
    arrive: hm(15),
    leave: hm(21),
    rantMin: 40, // 每 40–60 分鐘碎碎念一次
    rantMax: 60,
    listenMinutes: 5, // 乖乖聽完：原地 5 分鐘
    talkTimeout: 10, // 對話框 10 分鐘沒回應 = 溜走
    approachGiveUp: 30, // 追了 30 分鐘還追不到就算了
    nearRadius: 2, // 走到教室長 2 格內就開始念
    sightRadius: 4, // 看得到 4 格內的「！」
    pauseMin: 5, // 走到一個點之後停 5–15 分鐘
    pauseMax: 15,
    waitGiveUp: 60, // 等了 60 分鐘還等不到（一直在忙、對話框一直沒顯示）就算了，不扣分
    seenGrace: 10, // 「！」冒出來 10 分鐘以上還沒處理，經理看到才扣分
    seenPenalty: -1,
    timeoutPenalty: -2,
    listenMood: 1, // 乖乖聽完
    excuseMood: -1, // 找藉口溜走
    ignoredMood: -1, // 碎碎念顯示了 10 分鐘沒回應
    // 經理「看」老師身上的事件時，老師該在的位置（老師走動是外觀亂數，不能用畫面上的位置）
    teacherSight: { 1: { x: 16, y: 4 }, 2: { x: 9, y: 3 } },
    m11Points: 3,
  },

  // Phase F1：特殊機制事件（§7.2）與其他事件的引擎層級數值
  specials: {
    chatLockMinutes: 30, // P6：被家長抓住聊天，原地 30 分鐘
    districtPenaltyEach: -2, // A5：每件沒處理的事件，在座學生 −2%
    districtPenaltyMax: -6, //    最多 −6%
    districtTaskWindow: 60, //    系統任務只有 60 分鐘內到期的才算「看得到」（今天 22:00 前要打的電話不算）
    districtStayMinutes: 15, //   區管看完再待 15 分鐘才走（外觀）
    lightRadius: 2, // A6：停電時教室長周圍幾格有光
    roachDrainPerMinute: 0.4, // A9：在座學生每分鐘 −0.4%（每個檢查點 −2%）
    typhoonMissPenalty: -3, // A7：22:00 前沒通知到的家長，那位學生 −3%
    rainChance: 0.2, // 每天下雨的機率（雨天才有 P10）
    lateWindow: 30, // T2：時段開始前 30 分鐘內，還沒上樓的老師可能「遲到」
    leaveBonus: 0.1, // T8 答應之後，這位老師的請假機率 +10%（一天）
    extendedCapacity: 5, // T8：每時段可帶 5 位
    happyAt: 90, // G3：需要滿意度 ≥ 90% 的學生
    unhappyBelow: 75, // P5：滿意度 < 75% 的學生家長才會說要轉走
  },

  gameOver: {
    minEnrolled: 10, // 在籍低於 10 人 → 提早結束
    failStreak: 2, // 連續 2 週目標失敗（第 1 週不算）
  },

  // ───────── Phase G：難度（標題畫面選，存在 state.mode）─────────
  // 只放「兩個難度不一樣」的數字；共用的機制數值在下面的 challenge。
  modes: {
    normal: {
      label: '普通',
      timeoutScale: 1, // 事件期限 × 這個倍數（四捨五入到 5 分鐘，見 core/challenge.js eventTimeout）
      perDayMult: 1, // 事件頻率（再乘上 events.perDayScale）
      negativeScale: 1.6, // 事件的選項讓滿意度下降的幅度 × 這個倍數；「選錯」比以前痛
      timeoutNegScale: 1.1, // 事件逾時（沒處理）的扣分倍數（逾時本來就是最差的結果）
      churnMult: 1, // 每晚休會機率的倍數
      wordOfMouth: [2, 3], // 客訴：同一個時段的其他學生 −2～−3%
      followUpChance: 0.5, // 客訴沒處理好：隔天家長再打來的機率
      siblingPairs: 2, // 開局有幾對兄弟姊妹（一起休會）
      talkAt: 3, // 一週記滿幾點 → 區管約談
      talkPenalty: 2, // 每次約談扣總分
      talkPenaltyMax: 10, // 約談扣分的上限
      cleanStrikes: 2, // 一週記點 ≤ 這個數字（而且沒被約談）才算「乾淨」（星星 +1）
      fuzzyOdds: false, // 選項顯示確切的成功率
      tutorial: true, // 第一天的教學提示
    },
    hard: {
      label: '困難',
      timeoutScale: 0.8,
      perDayMult: 1.3, // 只有麻煩事變多（幸運事件不變）；1.25 → 1.3（polish-mobile-hard 平衡）
      negativeScale: 2.4,
      timeoutNegScale: 1.1,
      churnMult: 2.5, // 1.3 → 2.5：困難 average 休會 4–4.4 → 5.4–6.6／局（目標 5–9）
      wordOfMouth: [3, 4],
      followUpChance: 0.75,
      siblingPairs: 3,
      talkAt: 3,
      talkPenalty: 4,
      talkPenaltyMax: 20,
      cleanStrikes: 1,
      fuzzyOdds: true, // 成功率只顯示「很有把握／應該可以／有點冒險／賭一把」
      tutorial: false,
    },
  },

  // ───────── Phase G：壓力與流失、成就感（core/challenge.js）─────────
  challenge: {
    // 區管記點：逾時（幸運事件 G* 除外）、客訴事件處理失敗各 +1；一週記滿 modes.talkAt → 下一個上班日 14:00 約談
    strikeTimeout: 1,
    strikeFail: 1,
    talkMinute: hm(14),
    // 客訴事件（events.js 的 complaint: true）逾時或失敗：口耳相傳＋隔天的追擊電話
    followUpFrom: hm(14), // 隔天 14:00–16:00 的某個檢查點
    followUpTo: hm(16),
    // 每晚休會：滿意度低於 students.meetingBelow（60%）的學生，每低 1% 機率 + perPoint
    churn: {
      perPoint: 0.003,
      bookedMult: 0.5, // 已經約好面談（家長願意再談）→ 機率減半
    },
    // 對面新開補習班：整局一次，第 2–3 週的某一天開幕，持續 days 個上班日
    competitor: {
      dayMin: 7,
      dayMax: 13,
      days: 5,
      extraDrift: -1, // 每晚自然下滑多 −1%
      churnMult: 2, // 休會機率 × 2
      below: 70, // 這一週滿意度低於 70% 的學生就可能被挖走（平常是 60%）
    },
    // 每週星星（0–3）：達成的目標數 − 1，「乾淨」的一週 +1
    titles: [
      { stars: 0, name: '見習教室長' },
      { stars: 4, name: '正式教室長' },
      { stars: 7, name: '資深教室長' },
      { stars: 10, name: '金牌教室長' },
    ],
    rescueFrom: 50, // 成就「救回休會邊緣的學生」：曾經低於 50%，之後回到 ≥ 70%
    rescueTo: 70,
  },
};
export { hm };
