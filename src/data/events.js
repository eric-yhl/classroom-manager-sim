// 事件資料（設計文件 §7、§7.1）。事件引擎只讀這裡，不寫死任何個別事件。
// 時間單位：遊戲分鐘（840 = 14:00）。trigger.perDay：一天「期望」觸發幾次（引擎換算成每個檢查點的機率）。
// 文字樣板：{student} {teacher} {seat} {applicant}。
import { hm } from './config.js';

const BEFORE_CLASS = [hm(14), hm(16)];

export const EVENTS = [
  // ───────── 老師 ─────────
  {
    id: 'T1',
    category: 'teacher',
    title: '{teacher}老師分手請假',
    trigger: { window: BEFORE_CLASS, perDay: 0.18, maxPerDay: 1, requires: ['teacherResting'] },
    timeoutMinutes: 30,
    tags: [],
    steps: [
      {
        id: 'cry',
        location: { kind: 'npc' },
        text: '{teacher}老師眼眶紅紅地走過來：「教室長……我男朋友剛剛傳 LINE 說要分手，我今天真的沒辦法上課……」',
        choices: [
          { text: '「先回家休息吧，我來想辦法。」', costMinutes: 3, effects: { teacherAbsent: true }, next: 'plan',
            result: '{teacher}老師抱著衛生紙盒離開了。' },
          { text: '「失戀而已，上完課再哭！」', costMinutes: 2, roll: { base: 0.4 },
            onSuccess: { text: '她吸了吸鼻子：「……好，我撐得住。」然後去補妝了。' },
            onFail: { effects: { teacherAbsent: true }, next: 'plan', text: '她哭得更大聲，抓起包包就走了。' } },
          { text: '泡一杯熱可可陪她聊十分鐘', costMinutes: 10, tags: ['soothe'], roll: { base: 0.7 },
            onSuccess: { text: '「……謝謝教室長，我去洗把臉就上樓。」' },
            onFail: { effects: { teacherAbsent: true }, next: 'plan', text: '聊著聊著她又哭了：「我還是先回家好了……」' } },
        ],
      },
      {
        id: 'plan',
        location: { kind: 'tile', target: 'phone' },
        text: '今天少一位老師，晚上的課可能顧不過來。拿起電話——',
        choices: [
          { text: '打給代課老師（看運氣）', costMinutes: 10, roll: { base: 0.55 },
            onSuccess: { effects: { capacityBonus: 4 }, text: '代課的王老師：「好啊，我五點到！」得救了。' },
            onFail: { effects: { rescheduleOverflow: true }, text: '代課老師都沒接……只好順便打給家長調課。' } },
          { text: '打給家長調課', costMinutes: 20, when: 'overflow', effects: { rescheduleOverflow: true },
            result: '一通一通道歉，總算把人數喬好了。' },
          { text: '我自己上 2F 顧班', next: 'cover', result: '捲起袖子，今天你也是老師。' },
        ],
      },
      {
        id: 'cover',
        location: { kind: 'floor', target: 2 },
        text: '站在 2F 座位區前面，你清了清喉嚨。學生們抬頭看你，眼神寫著「教室長會教數學嗎？」',
        choices: [
          { text: '坐鎮 2F 顧班', costMinutes: 40, effects: { coverSlot: 4 }, busyText: '顧班中',
            result: '你顧得有模有樣，還順便改了三份考卷。' },
        ],
      },
    ],
    onTimeout: { effects: { teacherAbsent: true }, text: '{teacher}老師默默收拾包包離開了。今天少一位老師。' },
  },
  {
    id: 'T3',
    category: 'teacher',
    title: '新老師面試＋試教',
    trigger: { window: [hm(14), hm(15, 30)], perDay: 0.2, maxPerDay: 1, maxPerGame: 3, requires: ['tableFree', 'canHire'] },
    timeoutMinutes: 45,
    tags: ['table'],
    onStart: { applicant: true, visitor: { look: 'applicant', spot: 'meetingSeat' } },
    steps: [
      {
        id: 'interview',
        location: { kind: 'tile', target: 'meetingTable' },
        waitFor: 'visitor', // 應徵者走到面談桌才能開始
        text: '應徵者{applicant}坐在面談桌，遞上履歷：「我教過三年國中數學，也會用影印機喔！」',
        choices: [
          { text: '仔細面試', costMinutes: 20, tags: ['interview'], roll: { base: 0.6, tag: 'interview' },
            onSuccess: { effects: { flag: 'goodHire', npcGoto: 'floor2Front' }, next: 'demo', text: '對答如流，還問了班上學生的程度。是個好老師！' },
            onFail: { effects: { npcGoto: 'floor2Front' }, next: 'demo', text: '面試到一半，他的手機響了三次……' } },
          { text: '看起來很順眼，直接上樓試教', costMinutes: 3, effects: { npcGoto: 'floor2Front' }, next: 'demo',
            result: '「好，那我們上樓吧！」' },
          { text: '「今天先這樣，有消息再通知你。」', costMinutes: 2, result: '{applicant}禮貌地鞠躬離開。' },
        ],
      },
      {
        id: 'demo',
        location: { kind: 'floor', target: 2 },
        text: '{applicant}站在 2F 白板前試教「一元一次方程式」。',
        choices: [
          { text: '看完整堂試教，當場錄取', costMinutes: 15, effects: { hireTeacher: true }, when: 'canHire',
            result: '「歡迎加入！」{applicant}開心得差點把白板筆折斷。' },
          { text: '「謝謝，我們再討論看看。」', costMinutes: 5, result: '{applicant}有點失望地下樓了。' },
        ],
      },
    ],
    onTimeout: { text: '應徵者等了好久，留下一句「貴班好忙喔」就走了。' },
  },
  {
    id: 'T4',
    category: 'teacher',
    title: '{teacher}老師從暗門偷溜',
    trigger: { slots: [1, 2, 3], perDay: 0.3, maxPerDay: 1, requires: ['teacherUpstairs'] },
    timeoutMinutes: 30,
    tags: [],
    onStart: { sneakOut: true },
    drain: { allSeatedSatisfaction: -1 }, // 沒人顧，2F 的學生每 5 分鐘 −1%
    steps: [
      {
        id: 'catch',
        location: { kind: 'tile', target: 'backdoor' },
        text: '暗門外，{teacher}老師捧著一杯全糖珍奶：「呃……我只是出來透透氣……樓上在寫考卷啦！」',
        choices: [
          { text: '「學生在等你喔。」（笑著盯他回去）', costMinutes: 2, effects: { teacherReturn: true },
            result: '{teacher}老師一路吸著珍奶跑上樓。' },
          { text: '「這杯珍奶我沒收了。」', costMinutes: 1, effects: { teacherReturn: true },
            result: '你喝了一口——全糖去冰，太甜了。' },
          { text: '「下次幫全班也買一杯，就當沒看到。」', costMinutes: 5, effects: { teacherReturn: true, allSeatedSatisfaction: 3 },
            result: '十分鐘後，2F 傳來一陣歡呼。' },
        ],
      },
    ],
    onTimeout: { effects: { allSeatedSatisfaction: -4 }, text: '{teacher}老師喝完珍奶自己晃回來了，2F 已經放飛自我。' },
  },

  // ───────── 學生 ─────────
  {
    id: 'S1',
    category: 'student',
    title: '{student}突然哭了',
    trigger: { slots: [1, 2, 3], perDay: 0.6, maxPerDay: 2, requires: ['studentSeated'] },
    timeoutMinutes: 15,
    tags: ['soothe'],
    location: { kind: 'seat' },
    text: '{student}趴在桌上哭，肩膀一抽一抽的。隔壁同學偷偷瞄過來，假裝在寫題目。',
    choices: [
      { text: '蹲下來陪他聊聊', costMinutes: 10, effects: { targetSatisfaction: 15 }, result: '原來是段考考差了怕被罵。聊完他擦擦眼淚：「我會再加油。」' },
      { text: '遞上一杯水和面紙', costMinutes: 3, effects: { targetSatisfaction: 6 }, result: '他小聲說了謝謝，把面紙用掉半包。' },
      { text: '「哭完記得把講義寫完喔。」', costMinutes: 0, effects: { targetSatisfaction: -5 }, result: '他哭得更大聲了。' },
    ],
    onTimeout: { effects: { targetSatisfaction: -15, nearbySatisfaction: -5 }, text: '{student}哭到整排同學都沒辦法專心。' },
  },
  {
    id: 'S4',
    category: 'student',
    title: '{student}忘記帶課本',
    trigger: { slots: [1, 2, 3], perDay: 0.5, maxPerDay: 2, requires: ['studentSeated'] },
    timeoutMinutes: 25,
    tags: [],
    steps: [
      {
        id: 'ask',
        location: { kind: 'seat' },
        text: '{student}把書包翻到底朝天：「教室長……我課本放在家裡的沙發上了……」',
        choices: [
          { text: '去 2F 書櫃找備用課本', next: 'shelf', result: '書櫃應該有吧……應該。' },
          { text: '去 1F 影印這一課', next: 'copy', when: 'copierUp', result: '影印機，拜託今天不要鬧脾氣。' },
          { text: '「跟隔壁同學一起看吧。」', costMinutes: 1, effects: { targetSatisfaction: -3, nearbySatisfaction: -1 },
            result: '兩個人擠一本書，隔壁同學的表情很微妙。' },
        ],
      },
      {
        id: 'shelf',
        location: { kind: 'tile', target: 'bookshelf' },
        text: '書櫃最下層有一本……封面寫著「2019 學年度」，還有人在上面畫了鬍子。',
        choices: [
          { text: '就它了，拿回去', costMinutes: 2, next: 'returnOld' },
        ],
      },
      {
        id: 'copy',
        location: { kind: 'tile', target: 'copier' },
        text: '影印機發出熟悉的低鳴，等著你的指令。',
        choices: [
          { text: '印 12 頁', costMinutes: 6, tags: ['facility'], next: 'returnCopy', result: '熱騰騰的影印本，還有點燙手。' },
        ],
      },
      {
        id: 'returnOld',
        location: { kind: 'seat' },
        text: '把舊課本交給{student}。',
        choices: [{ text: '「版本有點舊，重點我幫你圈。」', costMinutes: 3, effects: { targetSatisfaction: 5 }, result: '他看著鬍子笑了出來。' }],
      },
      {
        id: 'returnCopy',
        location: { kind: 'seat' },
        text: '把影印好的講義交給{student}。',
        choices: [{ text: '「拿去，下次記得喔！」', costMinutes: 1, effects: { targetSatisfaction: 8 }, result: '「謝謝教室長！」他立刻翻到今天的進度。' }],
      },
    ],
    onTimeout: { effects: { targetSatisfaction: -8 }, text: '{student}整堂課都在發呆。' },
  },
  {
    id: 'S5',
    category: 'student',
    title: '{student}躲在廁所玩手機',
    trigger: { slots: [1, 2, 3], perDay: 0.4, maxPerDay: 1, requires: ['studentSeated'] },
    timeoutMinutes: 20,
    tags: [],
    onStart: { studentAway: 'toilet' },
    location: { kind: 'npc' },
    text: '廁所裡傳來手遊的音效：「Victory！」——{student}的座位已經空了十分鐘。',
    choices: [
      { text: '「手機先放我這，下課還你。」', costMinutes: 3, effects: { targetSatisfaction: 3, studentReturn: true },
        result: '他嘟著嘴交出手機，回座位認真上課了。' },
      { text: '陪他打完這局再說', costMinutes: 8, effects: { targetSatisfaction: 6, studentReturn: true, nearbySatisfaction: -1 },
        result: '你們贏了！他心滿意足地回座位，隔壁同學很羨慕。' },
      { text: '敲門大喊：「老師要點名囉！」', costMinutes: 1, roll: { base: 0.6 },
        onSuccess: { effects: { studentReturn: true }, text: '門「砰」一聲打開，他衝回座位。' },
        onFail: { next: 'main', text: '門裡傳來：「我在大號啦！」……再想想辦法。' } },
    ],
    onTimeout: { effects: { targetSatisfaction: -5, nearbySatisfaction: -2 }, text: '{student}玩到手機沒電才回座位，課都上一半了。' },
  },
  {
    id: 'S9',
    category: 'student',
    title: '{student}想多上一堂課',
    trigger: { slots: [1, 2, 3], perDay: 0.25, maxPerDay: 1, requires: ['studentSeated', 'canAddSession'] },
    timeoutMinutes: 20,
    tags: [],
    location: { kind: 'seat' },
    text: '{student}舉手：「教室長，我下禮拜段考，可以每週多上一堂嗎？」',
    choices: [
      { text: '查排課表，幫他加課', costMinutes: 8, when: 'canAddSession', effects: { weeklySessions: 1, targetSatisfaction: 5 },
        result: '「耶！」他比了一個大大的讚。' },
      { text: '「先把這堂的題目寫完再說。」', costMinutes: 0, effects: { targetSatisfaction: -3 }, result: '他默默放下手。' },
    ],
    onTimeout: { effects: { targetSatisfaction: -4 }, text: '{student}舉手舉到手痠，最後放棄了。' },
  },

  // ───────── 家長 ─────────
  {
    id: 'P1',
    category: 'parent',
    title: '家長來電：{student}成績退步',
    trigger: { window: [hm(14), hm(21, 30)], perDay: 0.6, maxPerDay: 2, requires: ['anyEnrolled'] },
    timeoutMinutes: 10, // 響太久沒接，結果更差
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '電話響了。「喂？我是{student}的媽媽。他這次數學只考 42 分，你們到底有沒有在教？」',
    choices: [
      { text: '耐心說明學習狀況和接下來的計畫', costMinutes: 12, tags: ['interview'], roll: { base: 0.65, tag: 'interview' },
        onSuccess: { effects: { targetSatisfaction: 8 }, text: '「……好，那就麻煩你們多注意他了。」語氣軟化了。' },
        onFail: { effects: { targetSatisfaction: -3 }, text: '「說得很好聽，下次再沒進步我就要考慮了。」' } },
      { text: '「我請老師幫他加強，下次一定進步！」', costMinutes: 4, effects: { targetSatisfaction: 3 }, result: '「最好是這樣。」嘟——' },
      { text: '「媽媽，考卷上那題其實是送分題……」', costMinutes: 2, effects: { targetSatisfaction: -6 }, result: '電話那頭沉默了三秒。' },
    ],
    onTimeout: { effects: { targetSatisfaction: -10 }, text: '電話響了好久。家長在 LINE 留言：「算了。」' },
  },
  {
    id: 'P2',
    category: 'parent',
    title: '{student}的家長沒預約直接上門',
    trigger: { window: [hm(14), hm(21)], perDay: 0.35, maxPerDay: 1, requires: ['anyEnrolled', 'tableFree'] },
    timeoutMinutes: 25,
    tags: ['table'],
    onStart: { visitor: { look: 'parent', spot: 'door' } },
    steps: [
      {
        id: 'door',
        location: { kind: 'npc' },
        text: '「你好，我是{student}的家長，剛好路過，想問一下他最近的狀況……現在方便嗎？」',
        choices: [
          { text: '「請到面談桌坐，我馬上來！」', costMinutes: 1, effects: { npcGoto: 'meetingSeat' }, next: 'table' },
          { text: '「今天有點忙，我們改天約好嗎？」', costMinutes: 2, roll: { base: 0.5 },
            onSuccess: { text: '「好啊，那你再打給我。」家長爽快地走了。' },
            onFail: { effects: { targetSatisfaction: -5 }, text: '「……喔，好喔。」家長的笑容有點僵。' } },
        ],
      },
      {
        id: 'table',
        location: { kind: 'tile', target: 'meetingTable' },
        waitFor: 'visitor',
        text: '家長在面談桌坐下，從包包拿出一疊考卷：「你看，這題他明明會……」',
        choices: [
          { text: '好好面談', costMinutes: 20, tags: ['interview'], roll: { base: 0.6, tag: 'interview' },
            onSuccess: { effects: { targetSatisfaction: 12, interviewsDone: 1, meetingResolved: true }, text: '聊完家長鬆了一口氣：「有你們在我就放心了。」' },
            onFail: { effects: { interviewsDone: 1, targetSatisfaction: -2 }, text: '家長點點頭，但看起來還是不太放心。' } },
          { text: '快速聊一下', costMinutes: 8, tags: ['interview'], roll: { base: 0.35, tag: 'interview' },
            onSuccess: { effects: { targetSatisfaction: 6, interviewsDone: 1 }, text: '簡短有力，家長滿意地離開。' },
            onFail: { effects: { interviewsDone: 1 }, text: '「就這樣？」家長拿起包包。' } },
        ],
      },
    ],
    onTimeout: { effects: { targetSatisfaction: -8 }, text: '家長等不到人，臉很臭地走了。' },
  },

  // ───────── 行政／外部 ─────────
  {
    id: 'A1',
    category: 'admin',
    title: '政府機構通知明天訪查',
    trigger: { window: [hm(14), hm(19, 30)], perDay: 0.12, maxPerDay: 1, maxPerGame: 2, minDay: 2, requires: ['notLastDay', 'noInspection'] },
    timeoutMinutes: 15,
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '「您好，這裡是市政府教育局。明天下午三點會到貴班做例行訪查，請準備一下喔。」',
    choices: [
      { text: '「好的，我們會準備好！」', costMinutes: 2, effects: { scheduleInspection: true }, result: '掛上電話，你看了一眼海報區……還有廁所……' },
      { text: '「請問……可以改期嗎？」', costMinutes: 4, roll: { base: 0.25 },
        onSuccess: { text: '對方嘆了口氣：「好吧，那下次再說。」逃過一劫。' },
        onFail: { effects: { scheduleInspection: true }, text: '「不行喔。明天見。」' } },
    ],
    onTimeout: { effects: { scheduleInspection: true }, text: '沒接到電話……但傳真機吐出一張公文：明天下午三點訪查。' },
  },
  {
    id: 'A3',
    category: 'admin',
    title: '影印機卡紙',
    trigger: { window: [hm(14), hm(21)], perDay: 0.4, maxPerDay: 1, requires: [] },
    timeoutMinutes: 30,
    tags: ['facility'],
    location: { kind: 'tile', target: 'copier' },
    text: '影印機發出「喀啦喀啦——嗶！」的慘叫，螢幕顯示：卡紙（B3 匣）。',
    choices: [
      { text: '打開側蓋，慢慢把紙抽出來', costMinutes: 10, result: '抽出一張皺巴巴的考卷，影印機恢復呼吸。' },
      { text: '拍兩下，相信奇蹟', costMinutes: 1, roll: { base: 0.3 },
        onSuccess: { text: '竟然好了！台灣影印機的奧義。' },
        onFail: { next: 'main', text: '它發出更悲壯的聲音……' } },
      { text: '打給廠商報修', costMinutes: 3, effects: { dayFlag: 'copierDown' }, result: '廠商說明天才能來。今天的講義只好手寫了。' },
    ],
    onTimeout: { effects: { allSeatedSatisfaction: -3, dayFlag: 'copierDown' }, text: '講義印不出來，老師只好在白板上抄題目，學生抄到手痠。' },
  },

  // ───────── 招生／好運 ─────────
  {
    id: 'G1',
    category: 'lucky',
    title: '路人在看海報',
    trigger: { window: [hm(14), hm(20, 30)], perDay: 0.4, maxPerDay: 1, requires: ['canEnroll'] },
    timeoutMinutes: 20,
    tags: [],
    onStart: { visitor: { look: 'passerby', spot: 'poster' } },
    location: { kind: 'npc' },
    text: '一位路人停在海報前看了好久：「你們這邊……有教國中數學嗎？我女兒升國二了。」',
    choices: [
      { text: '熱情介紹課程，帶他參觀', costMinutes: 15, roll: { base: 0.5 },
        onSuccess: { effects: { enroll: 1 }, text: '「好，我女兒就交給你們了！」當場填了報名表。' },
        onFail: { text: '「我回去跟女兒討論看看。」收下了傳單。' } },
      { text: '遞一張傳單', costMinutes: 2, roll: { base: 0.2 },
        onSuccess: { effects: { enroll: 1 }, text: '隔沒多久他就打電話來報名了！' },
        onFail: { text: '他把傳單折成小方塊收進口袋。' } },
      { text: '「我們很忙喔。」', costMinutes: 0, result: '路人聳聳肩走了。' },
    ],
    onTimeout: { text: '路人看完海報，默默拍了張照片就走了。' },
  },
];
