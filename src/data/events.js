// 事件資料（設計文件 §7、§7.1）。事件引擎只讀這裡，不寫死任何個別事件。
// 時間單位：遊戲分鐘（840 = 14:00）。trigger.perDay：一天「期望」觸發幾次（引擎換算成每個檢查點的機率）。
// 文字樣板：{student} {other} {teacher} {seat} {applicant} {tomorrowWord}。
// notes: true 的選項是 G4（前任筆記）解鎖的隱藏選項（when: 'globalFlag:oldNotes'）。
import { hm, CONFIG } from './config.js';

const BEFORE_CLASS = [hm(14), hm(16)];
// 每堂課開始前（老師還沒上樓）：T2 老師遲到
const BEFORE_SLOTS = CONFIG.time.slots.map(s => [s.start - CONFIG.specials.lateWindow, s.start - CONFIG.teachers.goUpBeforeMin]);
// 下課的那一刻（只有一個檢查點）：P4 家長接送遲到
const SLOT_ENDS = CONFIG.time.slots.map(s => [s.end, s.end + CONFIG.events.checkEveryMinutes]);
// 每堂課的前 40 分鐘（試聽要時間）：G2
const EARLY_CLASS = CONFIG.time.slots.map(s => [s.start, s.start + 40]);

export const EVENTS = [
  // ───────── 老師 ─────────
  {
    id: 'T1',
    category: 'teacher',
    title: '{teacher}老師分手請假',
    trigger: { window: BEFORE_CLASS, perDay: 0.18, maxPerDay: 1, bonus: 'teacherLeave', requires: ['teacherResting', 'teachersGrumpy'] },
    timeoutMinutes: 25, // 休息區 → 電話 →（2F 顧班）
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
            onFail: { tip: '前輩：人在情緒上的時候硬逼只會更糟。先接住她的情緒（熱可可、陪聊兩句），她才有力氣上台。', effects: { teacherAbsent: true }, next: 'plan', text: '她哭得更大聲，抓起包包就走了。' } },
          { text: '泡一杯熱可可陪她聊十分鐘', costMinutes: 10, tags: ['soothe'], roll: { base: 0.7 },
            onSuccess: { text: '「……謝謝教室長，我去洗把臉就上樓。」' },
            onFail: { tip: '前輩：陪聊不保證留得住人，這次你已經做對了。記得馬上打給代課老師，或自己上 2F 顧班。', effects: { teacherAbsent: true }, next: 'plan', text: '聊著聊著她又哭了：「我還是先回家好了……」' } },
        ],
      },
      {
        id: 'plan',
        location: { kind: 'tile', target: 'phone' },
        text: '今天少一位老師，晚上的課可能顧不過來。拿起電話——',
        choices: [
          { text: '打給代課老師（看運氣）', costMinutes: 10, roll: { base: 0.55 },
            onSuccess: { effects: { capacityBonus: 4 }, text: '代課的王老師：「好啊，我五點到！」得救了。' },
            onFail: { tip: '前輩：臨時找代課常常撲空。真的沒人，就自己上 2F 顧班，比一通通打給家長調課省時間。', effects: { rescheduleOverflow: true }, text: '代課老師都沒接……只好順便打給家長調課。' } },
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
    timeoutMinutes: 20,
    hardTimeoutMinutes: 20, // Phase G：困難也不縮短（從最近的出發點走完也要 20 分左右）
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
            onFail: { tip: '前輩：面試時手機響個不停，上課多半也會分心。試教一定要看完再決定要不要錄取。', effects: { npcGoto: 'floor2Front' }, next: 'demo', text: '面試到一半，他的手機響了三次……' } },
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
    trigger: { slots: [1, 2, 3], perDay: 0.3, maxPerDay: 1, requires: ['teacherUpstairs', 'teachersGrumpy'] },
    timeoutMinutes: 10,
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

  {
    id: 'T2',
    category: 'teacher',
    title: '{teacher}老師遲到',
    trigger: { windows: BEFORE_SLOTS, perDay: 0.15, maxPerDay: 1, requires: ['teacherDueSoon'] },
    timeoutMinutes: 30,
    tags: [],
    onStart: { teacherLate: true }, // 老師還在路上：畫面上不見了，事件結束時從店門口衝進來
    drain: { allSeatedSatisfaction: -1 }, // 上課了老師還沒到：2F 坐著的學生每 5 分鐘 −1%
    drainFrom: 'slotStart', // 只在遲到的那一堂開始之後才扣
    location: { kind: 'floor', target: 2 },
    text: '{teacher}老師傳 LINE：「教室長！機車在橋上爆胎了，我牽著車在走……大概晚 20 分鐘 🙏」2F 的學生已經開始玩橡皮擦大戰。',
    choices: [
      { text: '先上 2F 顧學生、發隨堂小考', costMinutes: 12, busyText: '代班中', effects: { allSeatedSatisfaction: 1 },
        result: '全班哀號，但至少很安靜。{teacher}老師滿頭大汗地衝進來：「得救了！」' },
      { text: '打電話問他到哪了', costMinutes: 2, roll: { base: 0.5 },
        onSuccess: { text: '「轉角了轉角了！」三分鐘後{teacher}老師推著機車出現在門口。' },
        onFail: { tip: '前輩：老師在路上，問「到哪了」幫不了 2F。先上樓顧學生、發隨堂小考，教室才不會亂掉。', next: 'main', text: '電話打不通……應該還在橋上牽車。' } },
    ],
    onTimeout: { effects: { allSeatedSatisfaction: -3 }, text: '{teacher}老師終於到了，但 2F 已經在辦紙飛機大賽。' },
  },
  {
    id: 'T7',
    category: 'teacher',
    title: '{teacher}老師不會用影印機',
    trigger: { window: [hm(14), hm(20, 30)], perDay: 0.12, maxPerDay: 1, requires: ['copierIdle', 'teacherResting'] },
    timeoutMinutes: 10,
    tags: ['facility'],
    location: { kind: 'tile', target: 'copier' },
    text: '影印機瘋狂吐紙。{teacher}老師抱著一疊考卷站在旁邊：「我只是想印 20 張……它為什麼印了 200 張？還是雙面的？」',
    choices: [
      { text: '按取消，手把手教一次', costMinutes: 8, result: '「原來『份數』跟『頁數』是不同的格子！」{teacher}老師恍然大悟。' },
      { text: '「多的拿去當計算紙吧。」', costMinutes: 2, effects: { allSeatedSatisfaction: 1 },
        result: '2F 每個學生拿到十張計算紙，意外地很開心。' },
      { text: '在影印機上貼一張圖解說明', costMinutes: 5, result: '你畫了一張超詳細的步驟圖，最後一格是一個哭臉。' },
    ],
    onTimeout: { effects: { dayFlag: 'copierDown', allSeatedSatisfaction: -2 }, text: '印到第 187 張，影印機卡死了。今天的講義只能手寫。' },
  },
  {
    id: 'T8',
    category: 'teacher',
    title: '{teacher}老師想多排幾堂課',
    trigger: { window: [hm(14), hm(16, 10)], perDay: 0.07, maxPerDay: 1, maxPerGame: 2, minDay: 2, requires: ['teacherResting', 'teacherCanExtend'] },
    timeoutMinutes: 10,
    tags: [],
    location: { kind: 'npc' },
    text: '{teacher}老師搓著手走過來：「教室長，最近房租漲了……我可以每堂多帶一個學生嗎？五個我顧得來！」',
    choices: [
      { text: '「好，以後每堂帶 5 位。」', tip: '前輩：多排一位學生很誘人，但老師累了更容易請假。答應之前，先想想你顧不顧得住代課。', costMinutes: 5,
        effects: { teacherCapacity: CONFIG.specials.extendedCapacity, teacherLeaveBonus: CONFIG.specials.leaveBonus },
        result: '「太感謝了！」每時段可以多排一位學生。不過……之後比較容易累到請假。' },
      { text: '「先維持 4 位，品質比較重要。」', costMinutes: 3, result: '{teacher}老師有點失望，但還是點點頭。' },
      { text: '「我幫你問其他分校有沒有缺課。」', costMinutes: 8, roll: { base: 0.5 },
        onSuccess: { text: '隔壁分校剛好缺週末的課，{teacher}老師開心地去接了。' },
        onFail: { tip: '前輩：別人的課表你作不了主。老師想多賺，就在自己這邊好好談：品質和容量要一起顧。', text: '問了一圈，大家都說「我們也很缺錢啊」。' } },
    ],
    onTimeout: { text: '{teacher}老師等不到你，默默回去備課了。' },
  },
  {
    id: 'T9',
    category: 'teacher',
    title: '{teacher}老師感冒還來上課',
    trigger: { slots: [1, 2, 3], perDay: 0.12, maxPerDay: 1, requires: ['teacherUpstairs', 'seatedSpot'] },
    timeoutMinutes: 20,
    hardTimeoutMinutes: 20, // Phase G：困難也不縮短（從最近的出發點走完也要 20 分左右）
    tags: [],
    onStart: { teacherHold: true }, // 老師站在那排座位旁邊上課
    drain: { areaSatisfaction: -1 }, // 附近座位（2 格內）的學生每 5 分鐘 −1%
    location: { kind: 'npc' },
    text: '{teacher}老師戴著歪掉的口罩，聲音像砂紙：「咳咳……同學們……咳咳咳……翻到第 32 頁……」附近的學生默默把椅子往後挪。',
    choices: [
      { text: '遞上新口罩和一杯熱水', costMinutes: 3, result: '「謝謝教室長……」至少口水不會噴到講義上了。' },
      { text: '「你回家休息，這堂我來顧。」', costMinutes: 25, busyText: '顧班中', effects: { teacherAbsent: true, coverSlot: 4, areaSatisfaction: 2 },
        result: '{teacher}老師感激地回家了。你的板書很醜，但學生很捧場。' },
      { text: '「撐一下，下課就好。」', tip: '前輩：讓生病的老師硬撐，附近的學生最先遭殃。遞口罩熱水，或乾脆讓他回家、你上去顧。', costMinutes: 0, effects: { areaSatisfaction: -3 },
        result: '{teacher}老師撐完了。附近幾個學生明天請病假的機率大增。' },
    ],
    onTimeout: { effects: { areaSatisfaction: -4 }, text: '整排學生開始此起彼落地咳嗽……' },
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
      { text: '「哭完記得把講義寫完喔。」', tip: '前輩：孩子在哭的時候先顧心情，不是催進度。蹲下來陪他聊聊，效果最好。', costMinutes: 0, effects: { targetSatisfaction: -5 }, result: '他哭得更大聲了。' },
    ],
    onTimeout: { effects: { targetSatisfaction: -15, nearbySatisfaction: -5 }, text: '{student}哭到整排同學都沒辦法專心。' },
  },
  {
    id: 'S4',
    category: 'student',
    title: '{student}忘記帶課本',
    trigger: { slots: [1, 2, 3], perDay: 0.5, endBuffer: 40, maxPerDay: 2, requires: ['studentSeated'] },
    timeoutMinutes: 35, // 座位 → 書櫃（2F）／影印機（1F，跨樓層）→ 座位
    tags: [],
    steps: [
      {
        id: 'ask',
        location: { kind: 'seat' },
        text: '{student}把書包翻到底朝天：「教室長……我課本放在家裡的沙發上了……」',
        choices: [
          { text: '去 2F 書櫃找備用課本', next: 'shelf', result: '書櫃應該有吧……應該。' },
          { text: '去 1F 影印這一課', next: 'copy', when: 'copierUp', result: '影印機，拜託今天不要鬧脾氣。' },
          { text: '「跟隔壁同學一起看吧。」', tip: '前輩：兩個人擠一本，兩個都上不好。多跑一趟去影印或翻書櫃的備用課本，兩邊都顧到。', costMinutes: 1, effects: { targetSatisfaction: -3, nearbySatisfaction: -1 },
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
    title: '{student}躲在{hide}玩手機',
    trigger: { slots: [1, 2, 3], perDay: 0.4, endBuffer: 25, maxPerDay: 1, requires: ['studentSeated'] },
    timeoutMinutes: 20,
    hardTimeoutMinutes: 20, // Phase G：困難也不縮短（從最近的出發點走完也要 20 分左右）
    tags: [],
    onStart: { studentAway: 'toilet' },
    location: { kind: 'npc' },
    text: '{hide}傳來手遊的音效：「Victory！」——{student}的座位已經空了十分鐘。',
    choices: [
      { text: '「手機先放我這，下課還你。」', costMinutes: 3, effects: { targetSatisfaction: 3, studentReturn: true },
        result: '他嘟著嘴交出手機，回座位認真上課了。' },
      { text: '陪他打完這局再說', tip: '前輩：陪他打完他是開心了，旁邊的同學看在眼裡會覺得不公平。手機先保管、下課還他比較服眾。', costMinutes: 8, effects: { targetSatisfaction: 6, studentReturn: true, nearbySatisfaction: -1 },
        result: '你們贏了！他心滿意足地回座位，隔壁同學很羨慕。' },
      { text: '敲門大喊：「老師要點名囉！」', costMinutes: 1, roll: { base: 0.6 },
        onSuccess: { effects: { studentReturn: true }, text: '門「砰」一聲打開，他衝回座位。' },
        onFail: { tip: '前輩：嚇唬只能碰運氣。直接請他把手機交給你保管、下課再還，一次就解決。', next: 'main', text: '門裡傳來：「我在大號啦！」……再想想辦法。' } },
    ],
    onTimeout: { effects: { targetSatisfaction: -5, nearbySatisfaction: -2 }, text: '{student}玩到手機沒電才回座位，課都上一半了。' },
  },
  {
    id: 'S9',
    category: 'student',
    title: '{student}想多上一堂課',
    trigger: { slots: [1, 2, 3], perDay: 0.25, maxPerDay: 1, requires: ['studentSeated', 'canAddSession'] },
    timeoutMinutes: 15,
    tags: [],
    location: { kind: 'seat' },
    text: '{student}舉手：「教室長，我下禮拜段考，可以每週多上一堂嗎？」',
    choices: [
      { text: '查排課表，幫他加課', costMinutes: 8, when: 'canAddSession', effects: { weeklySessions: 1, targetSatisfaction: 5 },
        result: '「耶！」他比了一個大大的讚。' },
      { text: '「先把這堂的題目寫完再說。」', tip: '前輩：學生主動想多上課是好事！查一下排課表就能幫他加課，這週還多一堂回數。', costMinutes: 0, effects: { targetSatisfaction: -3 }, result: '他默默放下手。' },
    ],
    onTimeout: { effects: { targetSatisfaction: -4 }, text: '{student}舉手舉到手痠，最後放棄了。' },
  },

  {
    id: 'S2',
    category: 'student',
    title: '{student}在座位上睡著了',
    trigger: { slots: [1, 2, 3], perDay: 0.4, maxPerDay: 2, requires: ['studentSeated'] },
    timeoutMinutes: 15,
    tags: ['soothe'],
    location: { kind: 'seat' },
    text: '{student}的頭一點一點的，最後「咚」一聲貼在講義上，嘴角還掛著口水。老師正講到最重要的公式。',
    choices: [
      { text: '輕拍肩膀：「累了嗎？去洗把臉。」', costMinutes: 3, effects: { targetSatisfaction: 5 },
        result: '他揉揉眼睛：「昨天報告打到三點……」洗完臉精神多了。' },
      { text: '讓他睡十分鐘再叫醒', tip: '前輩：讓他睡，旁邊的同學也跟著鬆懈。輕拍肩膀請他去洗把臉，比較不會影響全班。', costMinutes: 1, effects: { targetSatisfaction: 2, nearbySatisfaction: -1 },
        result: '他睡得很香，旁邊的同學很羨慕，也開始打哈欠。' },
      { text: '在他耳邊說：「要考試囉。」', tip: '前輩：當眾嚇醒他，他只會覺得丟臉。輕拍肩膀、給個台階下，他才願意打起精神。', costMinutes: 1, effects: { targetSatisfaction: -4 },
        result: '他彈起來大喊「我沒睡！」，全班笑翻。' },
      { text: '📜（前任筆記）一顆薄荷糖＋冷氣調低一度', notes: true, when: 'globalFlag:oldNotes', costMinutes: 1, effects: { targetSatisfaction: 10 },
        result: '他瞬間清醒：「哇，好涼！」整堂課精神百倍。前任果然是高手。' },
    ],
    onTimeout: { effects: { targetSatisfaction: -6 }, text: '{student}睡到老師點名都沒反應，講義上留下一灘口水。' },
  },
  {
    id: 'S3',
    category: 'student',
    title: '{student}和{other}聊天太吵',
    trigger: { slots: [1, 2, 3], perDay: 0.35, maxPerDay: 2, requires: ['studentSeated', 'seatedNeighbor'] },
    timeoutMinutes: 15,
    tags: [],
    drain: { nearbySatisfaction: -1 }, // 附近的同學被吵到
    location: { kind: 'seat' },
    text: '{student}和{other}從昨天的手遊聊到誰喜歡誰，音量越來越大。附近的同學已經轉頭瞪他們三次了。',
    choices: [
      { text: '走過去，用「教室長的眼神」制止', tip: '前輩：眼神只能壓一下子，還會讓人不太爽。給他們一個「下課再聊」的台階，兩邊都有面子。', costMinutes: 1, roll: { base: 0.6 },
        onSuccess: { effects: { targetSatisfaction: -1 }, text: '兩人瞬間閉嘴，低頭猛寫題目。' },
        onFail: { next: 'main', text: '他們安靜了五秒，又開始竊竊私語。' } },
      { text: '幫他們換位子', tip: '前輩：硬拆開兩個好朋友，兩個都不開心。約他們下課再聊，安靜又不傷感情。', costMinutes: 4, effects: { targetSatisfaction: -3, otherSatisfaction: -3 },
        result: '兩人依依不捨地分開，像被拆散的牛郎織女。' },
      { text: '「下課再聊，教室長請你們喝飲料。」', costMinutes: 3, tags: ['soothe'], effects: { targetSatisfaction: 3, otherSatisfaction: 3 },
        result: '兩人比了個 OK，乖乖安靜了。（你的荷包少了 100 元）' },
    ],
    onTimeout: { effects: { nearbySatisfaction: -3, targetSatisfaction: -2 }, text: '整排同學都聽完了八卦，題目一題都沒寫。' },
  },
  {
    id: 'S6',
    category: 'student',
    title: '{student}在樓梯跌倒',
    trigger: { slots: [1, 2, 3], perDay: 0.12, endBuffer: 30, maxPerDay: 1, requires: ['studentSeated'] },
    timeoutMinutes: 25, // 樓梯口（等他走下來）→ 電話
    hardTimeoutMinutes: 25, // Phase G：困難也不縮短（從最近的出發點走完也要 25 分左右）
    tags: ['soothe'],
    onStart: { studentAway: 'stairs' }, // 下樓拿東西，在 1F 樓梯口跌倒
    steps: [
      {
        id: 'hurt',
        location: { kind: 'npc' },
        waitFor: 'visitor', // 等他走到樓梯口（邏輯上的抵達時間）
        text: '「砰！」{student}下樓時踩空，坐在 1F 樓梯口，膝蓋擦破一大塊皮，眼淚在眼眶裡打轉。',
        choices: [
          { text: '拿急救箱，幫他消毒貼 OK 繃', costMinutes: 6, effects: { targetSatisfaction: 5 }, next: 'call',
            result: '「會痛會痛會痛——」貼好了，你還在 OK 繃上畫了一個笑臉。' },
          { text: '拍拍他：「沒事沒事，不哭喔。」', tip: '前輩：受傷先處理傷口再安慰。拿急救箱消毒、貼好 OK 繃，孩子和家長都安心。', costMinutes: 1, effects: { targetSatisfaction: -2 }, next: 'call',
            result: '他忍著眼淚點頭，嘴巴扁得像鴨子。' },
        ],
      },
      {
        id: 'call',
        location: { kind: 'tile', target: 'phone' },
        text: '要讓{student}的家長知道。拿起電話——',
        choices: [
          { text: '老實說明經過，跟家長道歉', costMinutes: 5, effects: { targetSatisfaction: 4 },
            result: '「謝謝你們馬上處理，他本來就毛毛躁躁的。」家長反而很感謝。' },
          { text: '輕描淡寫：「小擦傷而已啦！」', costMinutes: 2, roll: { base: 0.5 },
            onSuccess: { text: '「喔好，謝謝。」家長沒多問。' },
            onFail: { tip: '前輩：孩子受傷一定老實跟家長講、先道歉。輕描淡寫被拆穿，信任比傷口還難補。', effects: { targetSatisfaction: -6 }, text: '晚上家長看到傷口：「這叫小擦傷？」LINE 傳來一長串訊息。' } },
        ],
      },
    ],
    onTimeout: { effects: { targetSatisfaction: -8 }, text: '{student}自己一跛一跛地回座位。家長晚上才從小孩口中知道……' },
  },
  {
    id: 'S7',
    category: 'student',
    title: '{student}肚子痛要早退',
    trigger: { slots: [1, 2, 3], perDay: 0.15, endBuffer: 30, maxPerDay: 1, requires: ['studentSeated'] }, // 下課前要打完電話（下課時還沒打 = 逾時）
    timeoutMinutes: 35, // 座位 → 電話 → 門口（學生在座位那一步就開始慢慢走下樓）；要比 endBuffer 30 長，下課時 onClassEnd 才來得及圓滿結束
    tags: ['soothe'],
    steps: [
      {
        id: 'seat',
        location: { kind: 'seat' },
        text: '{student}臉色發白，抱著肚子縮成一團：「教室長……我中午吃了學校的咖哩……」',
        choices: [
          { text: '「我打給你家長來接，你先慢慢下樓到門口坐。」', costMinutes: 2, effects: { targetSatisfaction: 2, studentAway: 'pickup' }, next: 'phone',
            result: '他虛弱地點點頭，扶著樓梯扶手慢慢走下去。' },
          { text: '倒杯溫水，讓他趴著休息', costMinutes: 4, roll: { base: 0.5 },
            onSuccess: { effects: { targetSatisfaction: 5 }, text: '二十分鐘後他坐起來：「好像好多了……」繼續上課。' },
            onFail: { tip: '前輩：肚子痛別讓孩子硬撐，直接打給家長來接最穩，也不會拖到更嚴重。', effects: { studentAway: 'pickup' }, next: 'phone', text: '他越來越痛，冷汗都流下來了。還是請家長來接吧——他先慢慢走下樓。' } },
        ],
      },
      {
        id: 'phone',
        location: { kind: 'tile', target: 'phone' },
        text: '撥給{student}的家長。',
        choices: [
          { text: '「麻煩您來接他，他在門口等。」', costMinutes: 3, next: 'door', result: '「好，我十分鐘到！」' },
        ],
      },
      {
        id: 'door',
        location: { kind: 'npc' },
        waitFor: 'visitor', // 等他走到門口
        text: '{student}坐在門口的椅子上，摀著肚子。外面傳來熟悉的機車聲——家長到了！',
        choices: [
          { text: '扶他上車：「回家好好休息喔。」', costMinutes: 3, effects: { targetSatisfaction: 4, leaveEarly: true },
            result: '家長連聲道謝。這堂課還是算他有來。' },
        ],
      },
    ],
    // 已經打過電話、在門口等家長時剛好下課：家長到了，直接接走（這堂照樣算回數，不扣分）。
    // steps：只有走到這幾步才算；只在座位說了一句就不管（沒打電話）→ 下課視同逾時
    onClassEnd: { steps: ['door'], text: '下課了，{student}的家長剛好騎車到門口，把他接回家了。' },
    onTimeout: { effects: { targetSatisfaction: -8 }, text: '{student}痛到在座位上哭出來，同學們手忙腳亂。' },
  },
  {
    id: 'S8',
    category: 'student',
    title: '{student}和{other}搶同一個座位',
    trigger: { slots: [1, 2, 3], perDay: 0.15, endBuffer: 40, maxPerDay: 1, requires: ['studentSeated', 'seatedNeighbor'] },
    timeoutMinutes: 30, // 座位 → 1F 櫃台 → 座位
    tags: [],
    drain: { nearbySatisfaction: -1 }, // 吵架聲讓附近的同學沒辦法專心
    steps: [
      {
        id: 'fight',
        location: { kind: 'seat' },
        text: '{student}和{other}一人抓著椅背一邊：「這是我的位子！」「上禮拜我就坐這裡！」書包在桌上疊成兩座山。',
        choices: [
          { text: '「我去櫃台查排課表！」', costMinutes: 1, next: 'check', result: '兩人互瞪，等你的判決。' },
          { text: '「猜拳，輸的換位子。」', tip: '前輩：座位明明有排課表可以查，猜拳只會讓輸的人覺得不公平。去櫃台查清楚再宣布。', costMinutes: 1, effects: { targetSatisfaction: -4, otherSatisfaction: 1 },
            result: '{student}出了布，{other}出了剪刀。{student}氣到整堂課都在畫剪刀。' },
        ],
      },
      {
        id: 'check',
        location: { kind: 'tile', target: 'counter' },
        text: '翻開櫃台的排課表，用手指一格一格對——',
        choices: [{ text: '查到了，回 2F 宣布', costMinutes: 3, next: 'announce', result: '原來是{other}記錯星期了。' }],
      },
      {
        id: 'announce',
        location: { kind: 'seat' },
        text: '兩個人還在原地僵持。你清清喉嚨，舉起排課表。',
        choices: [{ text: '「這是{student}的位子，{other}的在旁邊喔。」', costMinutes: 2, effects: { targetSatisfaction: 4, otherSatisfaction: 2 },
          result: '{other}不好意思地搬過去，兩人還互相借了橡皮擦。' }],
      },
    ],
    onTimeout: { effects: { targetSatisfaction: -5, otherSatisfaction: -5 }, text: '兩人吵到老師沒辦法上課，最後一起被請去走廊冷靜。' },
  },
  {
    id: 'S10',
    category: 'student',
    title: '{student}偷帶雞排上樓吃',
    trigger: { slots: [1, 2, 3], perDay: 0.2, maxPerDay: 1, requires: ['studentSeated'] },
    timeoutMinutes: 15,
    tags: [],
    drain: { nearbySatisfaction: -1 }, // 香味讓附近的同學分心
    location: { kind: 'seat' },
    text: '一股炸雞排的香味飄滿 2F。{student}把雞排藏在講義下面偷咬一口——「喀滋」。全班的頭都轉過來了。',
    choices: [
      { text: '沒收雞排，下課再還他', tip: '前輩：直接沒收，他只記得雞排被拿走。帶他下樓吃完再上來，規矩守到了，人情也顧到了。', costMinutes: 2, effects: { targetSatisfaction: -4 }, result: '他眼睜睜看著雞排被收走，像失去了全世界。' },
      { text: '帶他去 1F 吃完再上來', costMinutes: 6, tags: ['soothe'], effects: { targetSatisfaction: 4 },
        result: '他三分鐘吃完，舔舔手指：「教室長你人最好了。」' },
      { text: '「分我一塊就不說出去。」', tip: '前輩：跟學生當共犯，其他同學全看在眼裡。帶他下樓吃完再上來，對全班都公平。', costMinutes: 2, effects: { targetSatisfaction: 6, nearbySatisfaction: -2 },
        result: '你們成了共犯。旁邊同學的眼神充滿怨念。' },
    ],
    onTimeout: { effects: { nearbySatisfaction: -3 }, text: '整層樓都是雞排味，大家都在討論晚餐要吃什麼，沒人在聽課。' },
  },

  // ───────── 家長 ─────────
  {
    id: 'P1',
    category: 'parent',
    complaint: true, // Phase G：處理失敗／逾時 → 記點、口耳相傳、隔天再打來
    title: '家長來電：{student}成績退步',
    trigger: { window: [hm(14), hm(21, 30)], perDay: 0.6, maxPerDay: 2, requires: ['anyEnrolled'] },
    timeoutMinutes: 10, // 響太久沒接，結果更差
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '電話響了。「喂？我是{student}的媽媽。他這次數學只考 42 分，你們到底有沒有在教？」',
    choices: [
      { text: '耐心說明學習狀況和接下來的計畫', costMinutes: 12, tags: ['interview'], roll: { base: 0.65, tag: 'interview' },
        onSuccess: { effects: { targetSatisfaction: 8 }, text: '「……好，那就麻煩你們多注意他了。」語氣軟化了。' },
        onFail: { tip: '前輩：家長在氣頭上，計畫講再多都像推託。先同理他的焦慮、再給具體做法；之後約來面談，當面看考卷更有說服力。', effects: { targetSatisfaction: -3 }, text: '「說得很好聽，下次再沒進步我就要考慮了。」' } },
      { text: '「我請老師幫他加強，下次一定進步！」', costMinutes: 4, effects: { targetSatisfaction: 3 }, result: '「最好是這樣。」嘟——' },
      { text: '「媽媽，考卷上那題其實是送分題……」', tip: '前輩：跟家長說「那是送分題」，等於說孩子笨。先接住家長的擔心，再談怎麼補強。', costMinutes: 2, effects: { targetSatisfaction: -6 }, result: '電話那頭沉默了三秒。' },
      { text: '📜（前任筆記）拿出前任做的「錯題分析表」逐題說明', notes: true, when: 'globalFlag:oldNotes', costMinutes: 8, effects: { targetSatisfaction: 12 },
        result: '「原來錯在這幾個觀念……你們分析得好清楚！」媽媽的語氣整個變了。' },
    ],
    onTimeout: { effects: { targetSatisfaction: -7 }, text: '電話響了好久。家長在 LINE 留言：「算了。」' },
  },
  {
    id: 'P2',
    category: 'parent',
    complaint: true, // Phase G：處理失敗／逾時 → 記點、口耳相傳、隔天再打來
    title: '{student}的家長沒預約直接上門',
    trigger: { window: [hm(14), hm(21)], perDay: 0.35, maxPerDay: 1, requires: ['anyEnrolled', 'tableFree'] },
    timeoutMinutes: 20,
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
            onFail: { tip: '前輩：家長專程上門，被打發會覺得不受重視。請他到面談桌坐，還能算一次面談。', effects: { targetSatisfaction: -5 }, text: '「……喔，好喔。」家長的笑容有點僵。' } },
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
            onFail: { tip: '前輩：家長帶考卷來，就是想看到具體的做法。這次沒談攏，之後再約一次面談，讓他看到孩子的改變。', effects: { interviewsDone: 1, targetSatisfaction: -2 }, text: '家長點點頭，但看起來還是不太放心。' } },
          { text: '快速聊一下', costMinutes: 8, tags: ['interview'], roll: { base: 0.35, tag: 'interview' },
            onSuccess: { effects: { targetSatisfaction: 6, interviewsDone: 1 }, text: '簡短有力，家長滿意地離開。' },
            onFail: { tip: '前輩：家長特地跑一趟，「快速聊」很容易讓人覺得被敷衍。時間夠就好好面談，成功率高很多。', effects: { interviewsDone: 1 }, text: '「就這樣？」家長拿起包包。' } },
        ],
      },
    ],
    onTimeout: { effects: { targetSatisfaction: -8 }, text: '家長等不到人，臉很臭地走了。' },
  },

  {
    id: 'P3',
    category: 'parent',
    complaint: true, // Phase G：處理失敗／逾時 → 記點、口耳相傳、隔天再打來
    title: '{student}的家長要求換老師',
    trigger: { window: [hm(14), hm(20, 30)], perDay: 0.12, maxPerDay: 1, minDay: 2, requires: ['anyEnrolled', 'tableFree'] },
    timeoutMinutes: 20,
    endsWithDay: true,
    tags: ['table'],
    steps: [
      {
        id: 'call',
        location: { kind: 'tile', target: 'phone' },
        text: '「喂，我是{student}的爸爸。我兒子說數學老師講太快，他都聽不懂。能不能換一個老師？」',
        choices: [
          { text: '電話裡好好溝通，調整上課方式', costMinutes: 10, tags: ['interview'], roll: { base: 0.5, tag: 'interview' },
            onSuccess: { effects: { targetSatisfaction: 8 }, text: '「……好，那請老師講慢一點，我們再觀察一陣子。」' },
            onFail: { tip: '前輩：電話裡講不清楚的事，請家長來面談桌當面聊，看著筆記談方案比較說得動。', effects: { targetSatisfaction: -4 }, text: '「你們每次都這樣說。」嘟——' } },
          { text: '「方便的話，請您來面談桌當面聊？」', costMinutes: 2, effects: { visitor: { look: 'dad', spot: 'meetingSeat' } }, next: 'table',
            result: '「好，我馬上過去。」' },
          { text: '「我們的老師都很專業，請放心。」', tip: '前輩：家長在反映問題，你卻替老師辯護，他只會覺得沒被聽見。先聽完，再提調整方案。', costMinutes: 1, effects: { targetSatisfaction: -6 }, result: '電話那頭冷笑了一聲。' },
        ],
      },
      {
        id: 'table',
        location: { kind: 'tile', target: 'meetingTable' },
        waitFor: 'visitor',
        text: '{student}的爸爸坐下，攤開兒子的筆記：「你看，這頁只抄了一半，因為老師已經擦黑板了。」',
        choices: [
          { text: '仔細聽完，提出具體的調整方案', costMinutes: 18, tags: ['interview'], roll: { base: 0.6, tag: 'interview' },
            onSuccess: { effects: { targetSatisfaction: 12, interviewsDone: 1, meetingResolved: true }, text: '「原來你們有在注意。好，就照這個方式試試看。」' },
            onFail: { tip: '前輩：方案再具體，家長也要時間看到效果。之後多關心這個學生、再約面談，讓他看到改變。', effects: { targetSatisfaction: -2, interviewsDone: 1 }, text: '爸爸點點頭，但看起來還是半信半疑。' } },
          { text: '答應幫他換到別的老師的班', costMinutes: 8, effects: { targetSatisfaction: 6, interviewsDone: 1 },
            result: '「早說嘛。」爸爸滿意地走了。原本的老師知道後有點受傷。' },
        ],
      },
    ],
    onTimeout: { effects: { targetSatisfaction: -6 }, text: '沒人處理，{student}的爸爸在家長群組發了一篇長文……' },
  },
  {
    id: 'P4',
    category: 'parent',
    complaint: true, // Phase G：處理失敗／逾時 → 記點、口耳相傳、隔天再打來
    title: '{student}的家長接送遲到',
    trigger: { windows: SLOT_ENDS, perDay: 0.25, maxPerDay: 1, requires: ['studentLeaving'] },
    timeoutMinutes: 20,
    hardTimeoutMinutes: 20, // Phase G：困難也不縮短（從最近的出發點走完也要 20 分左右）
    tags: [],
    onStart: { pickupLate: true }, // 剛下課的學生不走，留在門口等
    location: { kind: 'npc' },
    text: '下課了，{student}背著書包站在門口：「教室長……我媽說她塞在路上，要晚半小時。」外面天已經黑了。',
    choices: [
      { text: '陪他在櫃台旁邊寫作業等', costMinutes: 10, tags: ['soothe'], effects: { targetSatisfaction: 5, pickedUp: true },
        result: '你們一起解出一題難題，媽媽到的時候他還捨不得走。' },
      { text: '打電話問家長到哪了', costMinutes: 3, roll: { base: 0.6 },
        onSuccess: { effects: { targetSatisfaction: 2, pickedUp: true }, text: '「到了到了，我在對面！」{student}開心地跑出去。' },
        onFail: { tip: '前輩：家長在騎車多半接不到。與其一直打，不如陪孩子在櫃台旁邊寫作業等。', next: 'main', text: '電話沒人接……應該在騎車。' } },
      { text: '「坐門口的椅子等喔。」', tip: '前輩：天黑了讓孩子一個人在門口等，家長看到會擔心。陪他在櫃台旁寫作業，一舉兩得。', costMinutes: 1, effects: { targetSatisfaction: -1, pickedUp: true },
        result: '{student}自己滑手機等了二十分鐘，媽媽才到。' },
    ],
    onTimeout: { effects: { targetSatisfaction: -5, pickedUp: true }, text: '{student}在門口等到快睡著，媽媽到的時候一直道歉。' },
  },
  {
    id: 'P5',
    category: 'parent',
    strike: true, // Phase G：逾時／處理失敗 → 家長告到區管那裡（記點）
    title: '{student}的家長說要轉去別家',
    trigger: { window: [hm(14), hm(20)], perDay: 0.08, maxPerDay: 1, minDay: 3, competitorMult: 3, requires: ['lowSatEnrolled', 'tableFree'] },
    timeoutMinutes: 30,
    endsWithDay: true,
    tags: ['table'],
    onStart: { visitor: { look: 'mom', spot: 'meetingSeat' } },
    location: { kind: 'tile', target: 'meetingTable' },
    waitFor: 'visitor',
    text: '{student}的媽媽拿著隔壁補習班的 DM 坐下：「他們說一個月保證進步 20 分，還送平板……我們在考慮要不要轉過去。」',
    choices: [
      { text: '好好挽留：拿出他的進步紀錄和學習計畫', costMinutes: 20, tags: ['interview'], roll: { base: 0.5, tag: 'interview' },
        onSuccess: { effects: { targetSatisfaction: 10, weeklySessions: 1, interviewsDone: 1, meetingResolved: true },
          text: '「……你們這麼用心，那就留下來，還要每週多加一堂！」' },
        onFail: { tip: '前輩：家長在比價的時候，臨時挽留常常不夠。平常多面談、把滿意度顧高，被挖角時才留得住。', effects: { interviewsDone: 1, withdraw: true }, text: '「謝謝你，但我們還是決定去試試看。」媽媽收起 DM。' } },
      { text: '「轉班前，要不要先試試每週多一堂？」', costMinutes: 10, tags: ['interview'], roll: { base: 0.35, tag: 'interview' },
        onSuccess: { effects: { weeklySessions: 1, interviewsDone: 1 }, text: '「好吧，就再給你們一次機會。」' },
        onFail: { tip: '前輩：只加課沒回應家長真正的擔心。拿出進步紀錄和學習計畫好好談，說服力強很多。', effects: { interviewsDone: 1, withdraw: true }, text: '「多一堂也還是一樣吧。」媽媽搖搖頭。' } },
      { text: '「尊重您的決定，祝他順利。」', tip: '前輩：家長說要轉，很多時候是在等你挽留。拿出他的進步紀錄好好談，還有機會。', costMinutes: 3, effects: { interviewsDone: 1, withdraw: true },
        result: '媽媽有點意外你沒有挽留，客氣地道別了。' },
      { text: '📜（前任筆記）提出前任談成的「老生續報方案」', notes: true, when: 'globalFlag:oldNotes', costMinutes: 12, tags: ['interview'],
        roll: { base: 0.85, tag: 'interview' },
        onSuccess: { effects: { targetSatisfaction: 12, weeklySessions: 1, interviewsDone: 1, meetingResolved: true },
          text: '「哇，這個方案比隔壁划算！」媽媽當場續報，還多加一堂。' },
        onFail: { tip: '前輩：連前任的方案都留不住，代表家長早就決定了。平常顧好滿意度，才不會走到這一步。', effects: { interviewsDone: 1, withdraw: true }, text: '「方案很好，但他爸已經在那邊繳錢了……」' } },
    ],
    onTimeout: { effects: { withdraw: true }, text: '媽媽等不到人，直接去隔壁補習班報名了。' },
  },
  {
    id: 'P6',
    category: 'parent',
    strike: true, // Phase G：逾時／處理失敗 → 家長告到區管那裡（記點）
    title: '{student}的家長在門口聊不停',
    trigger: { window: [hm(14), hm(21)], perDay: 0.12, maxPerDay: 1, requires: ['anyEnrolled', 'notNearTrash'] },
    timeoutMinutes: 10,
    tags: [],
    special: 'parentChat', // 被抓住：原地 30 分鐘，家長聊完才走
    onStart: { visitor: { look: 'mom', spot: 'door' } },
    location: { kind: 'npc' },
    text: '{student}的媽媽笑咪咪地站在門口：「教室長～我剛好經過，順便問一下喔……」你有預感，這不會只是「一下」。',
    choices: [
      { text: '「媽媽您好～」（陪聊，會被抓住）', costMinutes: CONFIG.specials.chatLockMinutes, busyText: '被家長抓住聊天',
        effects: { special: 'chat', targetSatisfaction: 20 },
        result: '從孩子的成績聊到菜價、婆媳、隔壁的狗……媽媽心滿意足：「跟你聊天真開心！」' },
      { text: '「不好意思，我電話響了！」', tip: '前輩：找藉口開溜，家長多半感覺得到。有空就陪聊（家長會超開心）；真的很忙，晚一點再處理她。', costMinutes: 1, roll: { base: 0.4 },
        onSuccess: { effects: { targetSatisfaction: -2, visitorLeave: true }, text: '成功脫身。媽媽：「那下次再聊喔～」' },
        onFail: { effects: { special: 'chat', targetSatisfaction: 12 }, text: '「沒關係，我等你講完！」……她真的等了，然後聊了 30 分鐘。' } },
    ],
    onTimeout: { effects: { targetSatisfaction: -3, visitorLeave: true }, text: '媽媽在門口等不到人，嘀咕著走了。' },
  },
  {
    id: 'P7',
    category: 'parent',
    complaint: true, // Phase G：處理失敗／逾時 → 記點、口耳相傳、隔天再打來
    title: '{student}的爸媽各打一通電話',
    trigger: { window: [hm(14), hm(20, 30)], perDay: 0.15, maxPerDay: 1, requires: ['anyEnrolled'] },
    timeoutMinutes: 15,
    tags: [],
    steps: [
      {
        id: 'dad',
        location: { kind: 'tile', target: 'phone' },
        text: '「喂，我{student}的爸爸。今天我九點半去接他喔。」嘟——',
        choices: [{ text: '記下來：爸爸 21:30 來接', costMinutes: 1, next: 'mom', result: '才剛放下話筒，電話又響了。' }],
      },
      {
        id: 'mom',
        location: { kind: 'tile', target: 'phone' },
        text: '「我{student}的媽媽啦，今天我九點去接！他爸都不知道，你不用理他。」……到底是誰來接？',
        choices: [
          { text: '回電給爸爸確認', costMinutes: 5, roll: { base: 0.7 },
            onSuccess: { effects: { targetSatisfaction: 5 }, text: '爸媽在電話兩頭喬好了：九點，媽媽接。{student}鬆了一口氣。' },
            onFail: { tip: '前輩：爸爸在上班不一定接得到。直接請孩子打給爸媽，三秒就喬好。', effects: { targetSatisfaction: -2 }, text: '爸爸在開會沒接。九點半，爸媽在門口大眼瞪小眼。' } },
          { text: '請{student}自己打給爸媽', costMinutes: 2, effects: { targetSatisfaction: 1 }, result: '「爸你不用來了啦！」三秒解決。' },
          { text: '「你們自己喬喔。」', tip: '前輩：接送的事不能丟回給家長。請孩子當場打給爸媽確認，最快也最安全。', costMinutes: 1, effects: { targetSatisfaction: -3 }, result: '結果兩個人都沒來，{student}在門口等到十點。' },
        ],
      },
    ],
    onTimeout: { effects: { targetSatisfaction: -6 }, text: '沒人回電，爸媽同時出現在門口，當場吵起來……' },
  },
  {
    id: 'P8',
    category: 'parent',
    complaint: true, // Phase G：處理失敗／逾時 → 記點、口耳相傳、隔天再打來
    title: '家長來電：「{student}今天有來嗎？」',
    trigger: { slots: [1, 2, 3], perDay: 0.2, endBuffer: 20, maxPerDay: 1, requires: ['studentSeated'] },
    timeoutMinutes: 25, // 電話 → 2F 找人 →（回電）
    hardTimeoutMinutes: 25, // Phase G：困難也不縮短（從最近的出發點走完也要 25 分左右）
    tags: [],
    onStart: { studentAway: 'toilet' }, // 其實他在廁所（廁所壞了就躲在書櫃後面）
    steps: [
      {
        id: 'call',
        location: { kind: 'tile', target: 'phone' },
        text: '「我是{student}的媽媽，他今天有去補習嗎？LINE 都不讀，打電話也不接……」',
        choices: [
          { text: '「我上樓看一下，等等回您。」', costMinutes: 1, next: 'find', result: '跑上 2F 看看。' },
          { text: '「有啦有啦，在上課。」（沒確認）', costMinutes: 1, roll: { base: 0.5 },
            onSuccess: { effects: { studentReturn: true }, text: '（還好他真的有來……雖然剛剛在廁所。）' },
            onFail: { tip: '前輩：沒確認就說「有來」，被抓包信任就沒了。先上樓看一眼再回電。', effects: { targetSatisfaction: -6, studentReturn: true }, text: '「可是他剛剛從廁所傳貼圖給我耶？」……被抓包了。' } },
        ],
      },
      {
        id: 'find',
        location: { kind: 'npc' },
        waitFor: 'visitor', // 等他躲進廁所
        text: '座位是空的……{hide}傳來手遊音效。找到了！',
        choices: [
          { text: '「你媽在找你！快回座位！」（我去回電）', costMinutes: 2, effects: { studentReturn: true }, next: 'callback', result: '他衝回座位，一邊看手機一邊說「完了」。' },
          { text: '「現在就打給你媽，我在旁邊看你打。」', costMinutes: 3, effects: { studentReturn: true, targetSatisfaction: 1 },
            result: '「媽我有來啦……對啦剛剛在{hide}……」掛掉電話，他乖乖回座位了。' },
        ],
      },
      {
        id: 'callback',
        afterClass: true, // 回電跟學生在不在座位無關：下課了也照樣回
        location: { kind: 'tile', target: 'phone' },
        text: '回電給{student}的媽媽。',
        choices: [{ text: '「有來喔，剛剛在廁所～」', costMinutes: 2, effects: { targetSatisfaction: 3 }, result: '「嚇死我了，謝謝你！」' }],
      },
    ],
    onTimeout: { effects: { targetSatisfaction: -6 }, text: '媽媽等不到回電，直接殺到補習班門口……' },
  },
  {
    id: 'P9',
    category: 'parent',
    title: '{student}的家長送點心來',
    trigger: { window: [hm(14), hm(20)], perDay: 0.1, maxPerDay: 1, requires: ['anyEnrolled', 'teachersGrumpy'] },
    timeoutMinutes: 20, // 門口 → 講師休息區
    tags: [],
    onStart: { visitor: { look: 'snackParent', spot: 'door' } },
    steps: [
      {
        id: 'door',
        location: { kind: 'npc' },
        text: '{student}的媽媽提著一大盒雞蛋糕：「老師們辛苦了！這家要排一個小時喔～」',
        choices: [
          { text: '「哇，太謝謝您了！」收下', costMinutes: 2, effects: { targetSatisfaction: 3, visitorLeave: true }, next: 'rest',
            result: '香味讓你差點當場打開。先拿去講師休息區吧。' },
          { text: '「心意收到就好，真的不用啦。」', costMinutes: 2, roll: { base: 0.5 },
            onSuccess: { effects: { targetSatisfaction: 1, visitorLeave: true }, text: '「那我留給小孩吃。」媽媽笑著走了。' },
            onFail: { tip: '前輩：家長的心意被推回去會很尷尬。開心收下、拿去分給老師們，大家都高興。', effects: { targetSatisfaction: -2, visitorLeave: true }, text: '媽媽有點尷尬：「喔……好。」' } },
        ],
      },
      {
        id: 'rest',
        location: { kind: 'tile', target: 'restArea' },
        carry: 'snacks',
        text: '把點心拿進講師休息區。',
        choices: [{ text: '「各位老師，{student}媽媽請客！」', costMinutes: 3, effects: { dayFlag: 'teachersHappy', allSeatedSatisfaction: 2 },
          result: '老師們歡呼。今天大家心情特別好，上課也特別有精神。' }],
      },
    ],
    onTimeout: { effects: { visitorLeave: true }, text: '媽媽把點心放在櫃台就走了，等你發現時已經被學生吃掉一半。' },
  },
  {
    id: 'P10',
    category: 'parent',
    strike: true, // Phase G：逾時／處理失敗 → 家長告到區管那裡（記點）
    title: '下雨天{student}的家長沒帶傘',
    trigger: { window: [hm(17, 30), hm(21, 30)], perDay: 0.8, maxPerDay: 1, requires: ['rainyDay', 'anyEnrolled'] },
    timeoutMinutes: 10,
    tags: [],
    onStart: { visitor: { look: 'wetParent', spot: 'door' } },
    location: { kind: 'npc' },
    text: '{student}的爸爸衝進門口，頭髮滴著水：「雨也太大了吧！我出門的時候還是晴天耶……」',
    choices: [
      { text: '借他店裡的備用傘', costMinutes: 2, effects: { visitorLook: 'umbrellaParent', targetSatisfaction: 4, visitorLeave: true },
        result: '「明天一定還你！」（你知道這把傘不會回來了。）' },
      { text: '遞毛巾，陪他等雨小一點', costMinutes: 10, effects: { targetSatisfaction: 6, visitorLeave: true },
        result: '你們聊了十分鐘天氣和股票，雨停了。' },
      { text: '「對面便利商店有賣傘喔。」', tip: '前輩：大雨天叫家長自己去買傘有點冷淡。借一把備用傘、遞條毛巾，小事最能累積好感。', costMinutes: 1, effects: { targetSatisfaction: -2, visitorLeave: true },
        result: '爸爸看了看門外的大雨，又看了看你。' },
    ],
    onTimeout: { effects: { targetSatisfaction: -3 }, text: '爸爸等不到人，淋著雨走了。' },
  },

  // ───────── 行政／外部 ─────────
  {
    id: 'A1',
    category: 'admin',
    title: '政府機構通知明天訪查',
    trigger: { window: [hm(14), hm(19, 30)], perDay: 0.12, maxPerDay: 1, maxPerGame: 2, minDay: 2, requires: ['notLastDay', 'noInspection'] },
    timeoutMinutes: 10,
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '「您好，這裡是市政府教育局。明天下午三點會到貴班做例行訪查，請準備一下喔。」',
    choices: [
      { text: '「好的，我們會準備好！」', costMinutes: 2, effects: { scheduleInspection: true }, result: '掛上電話，你看了一眼海報區……還有廁所……' },
      { text: '「請問……可以改期嗎？」', costMinutes: 4, roll: { base: 0.25 },
        onSuccess: { text: '對方嘆了口氣：「好吧，那下次再說。」逃過一劫。' },
        onFail: { tip: '前輩：教育局的訪查幾乎不可能改期。與其拖，不如趕快把海報區、廁所、垃圾整理好。', effects: { scheduleInspection: true }, text: '「不行喔。明天見。」' } },
    ],
    onTimeout: { effects: { scheduleInspection: true }, text: '沒接到電話……但傳真機吐出一張公文：明天下午三點訪查。' },
  },
  {
    id: 'A3',
    category: 'admin',
    title: '影印機卡紙',
    trigger: { window: [hm(14), hm(21)], perDay: 0.4, maxPerDay: 1, requires: [] },
    timeoutMinutes: 10,
    tags: ['facility'],
    location: { kind: 'tile', target: 'copier' },
    text: '影印機發出「喀啦喀啦——嗶！」的慘叫，螢幕顯示：卡紙（B3 匣）。',
    choices: [
      { text: '打開側蓋，慢慢把紙抽出來', costMinutes: 10, result: '抽出一張皺巴巴的考卷，影印機恢復呼吸。' },
      { text: '拍兩下，相信奇蹟', costMinutes: 1, roll: { base: 0.3 },
        onSuccess: { text: '竟然好了！台灣影印機的奧義。' },
        onFail: { tip: '前輩：拍機器只會讓紙卡得更深。打開側蓋慢慢抽出來，最快。', next: 'main', text: '它發出更悲壯的聲音……' } },
      { text: '打給廠商報修', tip: '前輩：卡紙自己打開側蓋就能處理。叫廠商要等到明天，今天影印機都不能用。', costMinutes: 3, effects: { dayFlag: 'copierDown' }, result: '廠商說明天才能來。今天的講義只好手寫了。' },
      { text: '📜（前任筆記）先關機，B3 匣往左推，再開機', notes: true, when: 'globalFlag:oldNotes', costMinutes: 2,
        result: '「嗶——」一次就好！前任的筆記比原廠說明書還好用。' },
    ],
    onTimeout: { effects: { allSeatedSatisfaction: -3, dayFlag: 'copierDown' }, text: '講義印不出來，老師只好在白板上抄題目，學生抄到手痠。' },
  },

  {
    id: 'A4',
    category: 'admin',
    title: '廁所馬桶堵住了',
    trigger: { window: [hm(14), hm(21)], perDay: 0.1, maxPerDay: 1, requires: ['toiletOk'] },
    timeoutMinutes: 20, // 廁所 → 倉庫 → 廁所
    tags: ['facility'],
    steps: [
      {
        id: 'see',
        location: { kind: 'tile', target: 'toilet' },
        text: '學生跑來報告：「教室長！廁所……水……一直漲上來！」馬桶的水位已經到了危險邊緣。',
        choices: [
          { text: '去倉庫拿馬桶吸盤', next: 'fetch', result: '撐住啊，馬桶！' },
          { text: '先貼「故障暫停使用」', tip: '前輩：貼公告只是把問題丟給學生憋著。去倉庫拿吸盤，幾分鐘就通了。', costMinutes: 2, effects: { dayFlag: 'toiletBroken', allSeatedSatisfaction: -2 },
            result: '今天大家只能憋著，或跑去對面便利商店。' },
        ],
      },
      {
        id: 'fetch',
        location: { kind: 'tile', target: 'storage' },
        text: '倉庫角落有一支傳說中的馬桶吸盤，握把上貼著「前任教室長的遺物」。',
        choices: [{ text: '拿起吸盤', costMinutes: 1, next: 'fix', result: '握在手上，有種拿到聖劍的感覺。' }],
      },
      {
        id: 'fix',
        location: { kind: 'tile', target: 'toilet' },
        carry: 'plunger',
        text: '深呼吸。對準。',
        choices: [{ text: '用力通！', costMinutes: 8, result: '「咕嚕嚕——」通了！你在心裡頒給自己一座獎。' }],
      },
    ],
    onTimeout: { effects: { allSeatedSatisfaction: -4, dayFlag: 'toiletBroken' }, text: '水漫出來了……2F 瀰漫著一股難以形容的味道。' },
  },
  {
    id: 'A5',
    category: 'admin',
    title: '區管突然來巡店',
    trigger: { window: [hm(15), hm(20, 30)], perDay: 0.06, maxPerDay: 1, maxPerGame: 2, minDay: 2, requires: ['noManagerToday', 'notLastWeek'] },
    timeoutMinutes: 25,
    tags: [],
    special: 'districtVisit', // 時間到 = 區管到了：數看得到的「！」
    resolveOnTimeout: true,
    location: { kind: 'global' },
    text: '區管 LINE：「我在附近，等一下過去看看。」——區管到的時候，還在冒「！」沒處理的事都會被記下來，下週目標會變難。',
    choices: [
      { text: '「收到！」（趕快去處理事情）', costMinutes: 0, dismiss: true },
      { text: '「我在門口等您！」（現在就陪同巡店）', costMinutes: 12, busyText: '陪區管巡店', effects: { special: 'inspectEscort' }, result: '' },
      { text: '回訊息拖延：「我們剛好在開會……」', when: 'notFlag:stalled', costMinutes: 1, roll: { base: 0.5 },
        onSuccess: { effects: { flag: 'stalled', extendDeadline: 15 }, next: 'main', text: '「那我晚 15 分鐘到。」爭取到時間了！' },
        onFail: { tip: '前輩：區管最討厭被拖延。趕快把冒「！」的事處理掉，或乾脆到門口陪同巡店。', effects: { flag: 'stalled' }, next: 'main', text: '「沒關係，我順便旁聽。」……拖延失敗。' } },
    ],
    onTimeout: { effects: { special: 'inspect' }, text: '區管到了，拿著小本子在店裡繞了一圈。' },
  },
  {
    id: 'A6',
    category: 'admin',
    title: '突然停電',
    trigger: { window: [hm(16), hm(21)], perDay: 0.05, maxPerDay: 1, maxPerGame: 2, requires: [] },
    timeoutMinutes: 25,
    tags: ['facility'],
    special: 'blackout', // 第一步（找手電筒）的時候畫面變暗
    drain: { allSeatedSatisfaction: -1 }, // 停電期間 2F 的學生每 5 分鐘 −1%
    steps: [
      {
        id: 'dark',
        location: { kind: 'tile', target: 'storage' },
        text: '「啪」一聲，整間補習班一片漆黑。2F 傳來尖叫和手機手電筒的光。倉庫裡應該有手電筒……',
        choices: [{ text: '摸黑翻找，打開手電筒', costMinutes: 4, next: 'breaker', result: '「喀」——光！你成了補習班的希望。' }],
      },
      {
        id: 'breaker',
        location: { kind: 'tile', target: 'counter' },
        carry: 'flashlight',
        text: '拿手電筒照著櫃台後面的電箱：總開關跳掉了，旁邊貼著「冷氣和微波爐不要同時開」。',
        choices: [
          { text: '把總開關推上去', costMinutes: 3, effects: { allSeatedSatisfaction: 2 }, result: '燈亮了！2F 傳來一陣歡呼。' },
          { text: '打給台電報修', costMinutes: 5, roll: { base: 0.5 },
            onSuccess: { text: '台電：「那是你們自己跳電喔。」……推上去就好了。' },
            onFail: { tip: '前輩：停電先看電箱，多半只是總開關跳掉。打客服只會一直轉語音。', next: 'breaker', text: '客服一直轉語音……還是自己來吧。' } },
        ],
      },
    ],
    onTimeout: { effects: { allSeatedSatisfaction: -3 }, text: '過了好久電才恢復，學生在黑暗中講完了一輪鬼故事。' },
  },
  {
    id: 'A7',
    category: 'admin',
    title: '颱風假通知',
    trigger: { window: [hm(15), hm(19)], perDay: 0.05, maxPerDay: 1, maxPerGame: 1, minDay: 3, requires: ['notLastDay', 'notClosedTomorrow'] },
    timeoutMinutes: 10,
    tags: [],
    special: 'typhoon', // 明天停課：通知家長的任務、經理順延、訪查順延、倒垃圾自動完成
    location: { kind: 'tile', target: 'phone' },
    text: '電話響了。「這裡是市政府：颱風逼近，{tomorrowWord}全市停班停課！」窗外的招牌已經開始搖了。',
    choices: [
      { text: '「收到！」馬上開始通知家長', costMinutes: 1, effects: { special: 'announce' },
        result: '{tomorrowWord}停課。拿起通訊錄，一個一個通知吧。' },
      { text: '先在門口和粉專貼停課公告', costMinutes: 6, effects: { special: 'announce', allEnrolledSatisfaction: 1 },
        result: '公告貼好了，家長們紛紛按讚。接下來還是要一個一個打電話確認。' },
    ],
    onTimeout: { effects: { special: 'announce' }, text: '沒接到電話，但新聞跑馬燈寫著：{tomorrowWord}停班停課。快通知家長！' },
  },
  {
    id: 'A9',
    category: 'admin',
    title: '二樓出現蟑螂',
    trigger: { slots: [1, 2, 3], perDay: 0.07, maxPerDay: 1, maxPerGame: 2, requires: ['anySeated'] },
    timeoutMinutes: 15,
    tags: ['facility'],
    special: 'roaches', // 學生站上椅子，每分鐘扣滿意度，直到噴殺蟲劑
    drain: { special: 'drain' },
    steps: [
      {
        id: 'spot',
        location: { kind: 'floor', target: 2 },
        text: '一隻油亮的蟑螂從講台底下竄出來——全班尖叫著站上椅子！有人在喊「牠會飛！牠會飛！」',
        choices: [
          { text: '去倉庫拿殺蟲劑', next: 'fetch', result: '撐住，同學們！' },
          { text: '脫下拖鞋，一擊必殺', costMinutes: 2, roll: { base: 0.3 },
            onSuccess: { effects: { allSeatedSatisfaction: 3 }, text: '「啪！」全班起立鼓掌，你成了 2F 的傳奇。' },
            onFail: { tip: '前輩：蟑螂會飛，拿拖鞋賭運氣很容易失手。直接去倉庫拿殺蟲劑最穩。', next: 'fetch', text: '牠飛起來了！！全班尖叫聲再提高八度。快去倉庫拿殺蟲劑！' } },
        ],
      },
      {
        id: 'fetch',
        location: { kind: 'tile', target: 'storage' },
        text: '倉庫最上層有一罐殺蟲劑，旁邊還有一罐空的。',
        choices: [{ text: '拿起殺蟲劑', costMinutes: 1, next: 'spray', result: '回 2F 決一死戰！' }],
      },
      {
        id: 'spray',
        location: { kind: 'floor', target: 2 },
        carry: 'spray',
        text: '蟑螂停在白板上，正在挑釁地擺動觸角。',
        choices: [{ text: '瞄準，噴！', costMinutes: 3, effects: { allSeatedSatisfaction: 2 }, result: '蟑螂倒地。學生們慢慢從椅子上爬下來，教室裡瀰漫著殺蟲劑的味道。' }],
      },
    ],
    onTimeout: { effects: { allSeatedSatisfaction: -4 }, text: '蟑螂自己爬走了，但大家整堂課都把腳縮在椅子上。' },
  },

  // ───────── 招生／好運 ─────────
  {
    id: 'G1',
    category: 'lucky',
    title: '路人在看海報',
    trigger: { window: [hm(14), hm(20, 30)], perDay: 0.3, maxPerDay: 1, requires: ['canEnroll'] },
    timeoutMinutes: 10,
    tags: [],
    onStart: { visitor: { look: 'passerby', spot: 'poster' } },
    location: { kind: 'npc' },
    text: '一位路人停在海報前看了好久：「你們這邊……有教國中數學嗎？我女兒升國二了。」',
    choices: [
      { text: '熱情介紹課程，帶他參觀', costMinutes: 15, roll: { base: 0.35 }, // Phase G：招生是流失的解藥（0.25 → 0.35）
        onSuccess: { effects: { enroll: 1 }, text: '「好，我女兒就交給你們了！」當場填了報名表。' },
        onFail: { tip: '前輩：家長要回家跟孩子討論很正常。介紹時多問女兒的程度和弱點，讓他帶著「專屬建議」回家，比較會再回來。', text: '「我回去跟女兒討論看看。」收下了傳單。' } },
      { text: '遞一張傳單', costMinutes: 2, roll: { base: 0.2 },
        onSuccess: { effects: { enroll: 1 }, text: '隔沒多久他就打電話來報名了！' },
        onFail: { tip: '前輩：只遞傳單很容易被收進口袋就忘了。家長願意停下來看，就熱情介紹、帶他參觀。', text: '他把傳單折成小方塊收進口袋。' } },
      { text: '「我們很忙喔。」', tip: '前輩：站在海報前看很久的路人，就是送上門的新生。再忙也要停下來介紹一下。', costMinutes: 0, result: '路人聳聳肩走了。' },
    ],
    onTimeout: { text: '路人看完海報，默默拍了張照片就走了。' },
  },
  {
    id: 'G2',
    category: 'lucky',
    title: '{student}帶朋友來試聽',
    trigger: { windows: EARLY_CLASS, perDay: 0.1, maxPerDay: 1, requires: ['studentSeated', 'canEnroll'] },
    timeoutMinutes: 35,
    tags: [],
    steps: [
      {
        id: 'ask',
        location: { kind: 'seat' },
        text: '{student}拉著一個同學走過來：「教室長，這是我同學，他想來試聽看看！」朋友害羞地點點頭。',
        choices: [
          { text: '「歡迎！坐他旁邊一起聽。」', costMinutes: 3, next: 'trial', result: '朋友拿到一份講義，開始試聽。過一陣子再來問感想吧。' },
          { text: '「今天位子滿了，下次先預約喔。」', tip: '前輩：學生主動帶朋友來，是最好的招生機會，也是給他面子。先讓朋友坐下來試聽。', costMinutes: 1, effects: { targetSatisfaction: -2 }, result: '{student}有點失望地帶朋友下樓了。' },
        ],
      },
      {
        id: 'trial',
        location: { kind: 'seat' },
        waitMinutes: 20, // 試聽 20 分鐘之後才能問感想
        waitText: '朋友還在試聽',
        text: '試聽到一半，朋友在講義上寫得密密麻麻。{student}一直偷看他的反應。',
        choices: [
          { text: '問問試聽心得，介紹課程', costMinutes: 8, tags: ['interview'], roll: { base: 0.45, tag: 'interview', satFactor: 0.01 },
            onSuccess: { effects: { enroll: 1, targetSatisfaction: 4 }, text: '「好好玩！我回去叫我媽來報名！」隔天真的來了。' },
            onFail: { tip: '前輩：試聽成不成，跟帶他來的同學開不開心很有關係。平常把老生顧好，介紹來的才留得住。', text: '「我……再想想。」朋友禮貌地笑了笑。' } },
          { text: '塞一張 DM 就好', costMinutes: 1, roll: { base: 0.15 },
            onSuccess: { effects: { enroll: 1 }, text: '沒想到隔天他媽媽就打來報名了！' },
            onFail: { tip: '前輩：試聽完是最好的成交時機，只塞 DM 太可惜。問問心得、好好介紹課程。', text: 'DM 被折成紙飛機，飛出了窗外。' } },
        ],
      },
    ],
    onTimeout: { text: '下課鐘一響，朋友就跑了。' },
  },
  {
    id: 'G3',
    category: 'lucky',
    title: '老家長介紹新生',
    trigger: { window: [hm(14), hm(21)], perDay: 0.1, maxPerDay: 1, requires: ['happyEnrolled', 'canEnroll'] },
    timeoutMinutes: 10,
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '「教室長嗎？我是{student}的媽媽！他最近超喜歡來補習，我同事的小孩也想來，可以介紹給你嗎？」',
    choices: [
      { text: '熱情介紹，約他們來參觀', costMinutes: 10, tags: ['interview'], roll: { base: 0.45, tag: 'interview' },
        onSuccess: { effects: { enroll: 1, targetSatisfaction: 3 }, text: '隔天同事一家就來報名了！{student}的媽媽很有面子。' },
        onFail: { tip: '前輩：時機不對很正常。謝謝家長、請她保持聯絡；老生顧得好，口碑還會再帶人來。', text: '同事說孩子社團太忙，暑假再說。' } },
      { text: '請她轉傳課程簡介', costMinutes: 3, tags: ['interview'], roll: { base: 0.35, tag: 'interview' },
        onSuccess: { effects: { enroll: 1 }, text: '簡介轉了三手，竟然真的來報名了。' },
        onFail: { tip: '前輩：簡介丟進 LINE 群組很快就被洗掉。家長主動介紹時，直接約他們來參觀比較有效。', text: '簡介沉入了 LINE 群組的大海。' } },
    ],
    onTimeout: { text: '電話響了好久。{student}的媽媽說：「那我改天再打。」' },
  },
  {
    id: 'G4',
    category: 'lucky',
    title: '倉庫找到前任教室長的筆記',
    trigger: { window: [hm(14), hm(21)], perDay: 0.05, maxPerDay: 1, maxPerGame: 1, minDay: 2, requires: ['noNotesYet'] },
    timeoutMinutes: 15,
    tags: [],
    special: 'oldNotes', // 讀完：解鎖幾個事件的隱藏好選項
    location: { kind: 'tile', target: 'storage' },
    text: '整理倉庫時，一本封面寫著「給下一任：活下去」的筆記本從架子上掉下來。裡面密密麻麻的字跡，還有咖啡漬。',
    choices: [
      { text: '坐下來把筆記讀完', costMinutes: 15, effects: { special: 'read' }, busyText: '讀前任的筆記',
        result: '「學生睡著：薄荷糖」「影印機卡紙：B3 匣往左推」……前任，謝謝你。' },
      { text: '快速翻幾頁', costMinutes: 4, roll: { base: 0.4 },
        onSuccess: { effects: { special: 'read' }, text: '剛好翻到最精華的那幾頁！' },
        onFail: { tip: '前輩：前任的筆記值得坐下來好好讀完，裡面有好幾個事件的秘技。', text: '字太潦草了，只看懂「千萬不要相信影印機」。' } },
      { text: '丟進回收箱', tip: '前輩：前任的筆記可是寶！坐下來讀完，之後好幾種狀況都會多一個好用的選項。', costMinutes: 1, result: '你把筆記丟了。總覺得錯過了什麼。' },
    ],
    onTimeout: { text: '筆記被當成廢紙，跟著回收車走了。' },
  },
  {
    id: 'G5',
    category: 'lucky',
    title: '{student}考試進步了',
    trigger: { window: [hm(14), hm(21)], perDay: 0.15, maxPerDay: 1, requires: ['anyEnrolled'] },
    timeoutMinutes: 10,
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '電話那頭的聲音很激動：「教室長！{student}這次數學考 92 分！從來沒考過這麼高！」背景有人在放鞭炮（大概是電視）。',
    choices: [
      { text: '「太棒了！我請老師在班上公開表揚！」', costMinutes: 4, effects: { targetSatisfaction: 15 }, result: '{student}被表揚的時候，耳朵紅到脖子。' },
      { text: '「都是他自己努力的！」', costMinutes: 2, effects: { targetSatisfaction: 12 }, result: '媽媽：「你們真的很謙虛耶！」' },
      { text: '請媽媽寫一段心得給補習班', costMinutes: 6, effects: { targetSatisfaction: 10, allEnrolledSatisfaction: 1 },
        result: '心得貼在海報區，其他家長看了也很開心。' },
    ],
    onTimeout: { effects: { targetSatisfaction: 5 }, text: '沒接到電話，但{student}自己跑來炫耀考卷。' },
  },
  {
    id: 'G6',
    category: 'lucky',
    title: '路人進來問路',
    trigger: { window: [hm(14), hm(20, 30)], perDay: 0.1, maxPerDay: 1, requires: ['canEnroll'] },
    timeoutMinutes: 15,
    hardTimeoutMinutes: 15, // Phase G：困難也不縮短（從最近的出發點走完也要 15 分左右）
    tags: [],
    onStart: { visitor: { look: 'passerby', spot: 'door' } },
    steps: [
      {
        id: 'ask',
        location: { kind: 'npc' },
        text: '一位路人探頭進來：「不好意思，請問捷運站怎麼走？」',
        choices: [
          { text: '熱心地畫地圖給他', costMinutes: 2, next: 'pitch', result: '他看著地圖點點頭，卻沒有要走的意思……' },
          { text: '「出門右轉直走。」', tip: '前輩：進來問路的人，有時候其實是想問課程。熱心一點、多聊兩句，說不定就是新生。', costMinutes: 1, result: '「謝謝！」他走了。' },
        ],
      },
      {
        id: 'pitch',
        location: { kind: 'npc' },
        text: '「對了……其實我是想問，你們這邊有教國中英文嗎？我兒子明年要會考了。」',
        choices: [
          { text: '介紹課程，帶他參觀教室', costMinutes: 12, tags: ['interview'], roll: { base: 0.3, tag: 'interview' },
            onSuccess: { effects: { enroll: 1 }, text: '「好，就這裡了！」問路變成了報名。' },
            onFail: { tip: '前輩：會考生的家長很謹慎，一次就報名的不多。多問問孩子的狀況，讓他覺得你懂，下次比較會回來。', text: '「我回去跟兒子商量看看。」' } },
          { text: '遞一張 DM', costMinutes: 2, tags: ['interview'], roll: { base: 0.2, tag: 'interview' },
            onSuccess: { effects: { enroll: 1 }, text: '隔天他帶著兒子來報名了！' },
            onFail: { tip: '前輩：家長都開口問了，只遞 DM 太可惜。帶他參觀教室、介紹課程，成功率高很多。', text: '他把 DM 當成捷運地圖帶走了。' } },
        ],
      },
    ],
    onTimeout: { text: '路人自己用手機導航走了。' },
  },
  {
    id: 'G8',
    category: 'lucky',
    title: '區管打來稱讚',
    trigger: { window: [hm(14), hm(21)], perDay: 0.05, maxPerDay: 1, maxPerGame: 2, minDay: 2, requires: ['notLastWeek'] },
    timeoutMinutes: 10,
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '「我區管啦！總部說你們這邊家長的評價很好喔，下週目標我幫你放寬一點。繼續保持！」',
    choices: [
      { text: '「謝謝區管！都是老師們的功勞！」', costMinutes: 2, effects: { nextWeek: 'easy' }, result: '區管：「很好，很謙虛。」下週目標變簡單了。' },
      { text: '趁機爭取：「那可以多派一位老師嗎？」', costMinutes: 4, roll: { base: 0.3 },
        onSuccess: { effects: { nextWeek: 'easy', capacityBonus: 2 }, text: '「今天先調一位工讀生過去幫你。」下週目標也放寬了！' },
        onFail: { tip: '前輩：區管稱讚的時候馬上要人，容易被當成得寸進尺。先道謝，需求留到週會再好好提。', effects: { nextWeek: 'easy' }, text: '「……你不要得寸進尺喔。」但下週目標還是放寬了。' } },
    ],
    onTimeout: { text: '區管打來沒人接，只留了一句語音：「很好，繼續保持。」' },
  },
];
