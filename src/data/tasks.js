// 系統任務（設計文件 §7「系統任務」）：格式跟事件一樣，但由系統產生（students 的面談任務、A1 訪查、玩家自己約的面談），
// 不會自己隨機觸發，也不算在同時事件的上限裡。
import { CONFIG } from './config.js';

export const TASKS = [
  {
    id: 'meetingCall',
    category: 'task',
    title: '聯絡{student}的家長面談',
    timeoutMinutes: 'dayEnd',
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '{student}最近好像不太開心（滿意度偏低）。打給家長約個面談時間吧。',
    choices: [
      { text: '約今天 {bookToday}', when: 'bookToday', costMinutes: 3, effects: { book: 'today' }, result: '「好，我{bookToday}過去。」' },
      { text: '約{tomorrowWord} {bookTomorrow}', when: 'bookTomorrow', costMinutes: 3, effects: { book: 'tomorrow' }, result: '「{tomorrowWord}{bookTomorrow}可以，謝謝你打來。」' },
      { text: '晚點再打', costMinutes: 0, dismiss: true }, // 關掉對話框，任務還在
    ],
    onTimeout: { effects: { targetSatisfaction: CONFIG.meetings.callTimeoutPenalty }, text: '今天沒打給{student}的家長，明天記得要打。' },
  },
  {
    id: 'meetingBook',
    category: 'task',
    title: '約{student}的家長面談',
    ephemeral: true, // 玩家從電話選單開的；沒選就關掉會取消
    timeoutMinutes: 10,
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '撥給{student}的家長：「您好，想跟您約個時間聊聊{student}最近的狀況。」',
    choices: [
      { text: '約今天 {bookToday}', when: 'bookToday', costMinutes: 3, effects: { book: 'today' }, result: '「好啊，我{bookToday}過去。」' },
      { text: '約{tomorrowWord} {bookTomorrow}', when: 'bookTomorrow', costMinutes: 3, effects: { book: 'tomorrow' }, result: '「{tomorrowWord}{bookTomorrow}可以！」' },
    ],
    onTimeout: { text: '' },
  },
  {
    id: 'meetingInterview',
    category: 'task',
    title: '和{student}的家長面談',
    strike: true, // Phase G：約好了卻讓家長等不到人 → 記點
    timeoutMinutes: 40, // 家長出發後 40 分鐘內要到面談桌（走進來大約 10 分鐘）
    endsWithDay: true, // 不會拖過 22:00
    tags: ['table'],
    onStart: { visitor: { look: 'parent', spot: 'meetingSeat' } },
    location: { kind: 'tile', target: 'meetingTable' },
    waitFor: 'visitor',
    text: '{student}的家長準時到了，在面談桌坐好：「教室長，我們家{student}最近怎麼樣？」',
    choices: [
      { text: '好好面談', costMinutes: 20, tags: ['interview'], roll: { base: 0.6, tag: 'interview' },
        onSuccess: { effects: { targetSatisfaction: 15, interviewsDone: 1, meetingResolved: true, apptDone: true },
          text: '聊完家長笑了：「原來他在這裡這麼認真，我放心了。」' },
        onFail: { tip: '前輩：面談沒談攏也別灰心，至少家長來過了。之後多關心這個學生，讓家長看到改變。', effects: { interviewsDone: 1, meetingResolved: true, apptDone: true },
          text: '家長點點頭，但眉頭還是皺著。至少有好好溝通了。' } },
      { text: '簡單說明', costMinutes: 10, tags: ['interview'], roll: { base: 0.35, tag: 'interview' },
        onSuccess: { effects: { targetSatisfaction: 10, interviewsDone: 1, meetingResolved: true, apptDone: true }, text: '重點講清楚，家長很滿意。' },
        onFail: { tip: '前輩：家長特地來一趟，「簡單說明」容易讓人覺得被敷衍。好好面談成功率高很多。', effects: { interviewsDone: 1, meetingResolved: true, apptDone: true }, text: '「就這樣？」家長有點錯愕。' } },
    ],
    onTimeout: { effects: { targetSatisfaction: -5, apptMissed: true }, text: '{student}的家長在面談桌等不到人，生氣地走了。' },
  },

  // ───────── A1 訪查準備（§7.2）─────────
  {
    id: 'prepPoster',
    category: 'task',
    title: '訪查準備：整理海報區',
    timeoutMinutes: 0, // 期限由訪查時間決定
    tags: ['facility'],
    location: { kind: 'tile', target: 'poster' },
    text: '海報區貼著三年前的招生海報，角落還有一張「寵物協尋」。',
    choices: [
      { text: '撕掉舊的，重新排整齊', costMinutes: 10, effects: { inspectionFlag: 'poster' }, result: '海報區煥然一新！' },
    ],
    onTimeout: { text: '海報區來不及整理……' },
  },
  {
    id: 'prepToilet',
    category: 'task',
    title: '訪查準備：打掃廁所',
    timeoutMinutes: 0,
    tags: ['facility'],
    location: { kind: 'tile', target: 'toilet' },
    text: '2F 廁所。馬桶旁邊有一攤可疑的水漬，鏡子上有人用麥克筆寫「數學去死」。',
    choices: [
      { text: '刷馬桶、擦鏡子、補衛生紙', costMinutes: 12, effects: { inspectionFlag: 'toilet' }, result: '亮晶晶的，連你自己都想在這裡讀書。' },
    ],
    onTimeout: { text: '廁所來不及打掃……' },
  },
  {
    id: 'prepTrash',
    category: 'task',
    title: '訪查準備：倒垃圾',
    timeoutMinutes: 0,
    tags: [],
    steps: [
      {
        id: 'wc',
        location: { kind: 'tile', target: 'trashWC' },
        text: '2F 廁所的垃圾桶已經滿到蓋子關不起來了。',
        choices: [{ text: '綁好垃圾袋', costMinutes: 3, effects: { collectBin: 'trashWC' }, next: 'main1F', result: '提著垃圾袋下樓吧。' }],
      },
      {
        id: 'main1F',
        location: { kind: 'tile', target: 'trash1F' },
        text: '1F 垃圾桶裡有半個便當和一堆考卷。',
        choices: [{ text: '一起綁好拿去門口', costMinutes: 3, effects: { collectBin: 'trash1F' }, result: '兩個垃圾桶都清空了！' }],
      },
    ],
    onTimeout: { text: '垃圾來不及倒……' },
  },

  // ───────── 倒垃圾（§8，每週目標）─────────
  // 週二、週四 19:00 由 eventEngine 產生，期限 19:30。兩個垃圾桶任意順序，最後拿到 1F 店門口。
  {
    id: 'trashRun',
    category: 'task',
    title: '倒垃圾',
    timeoutMinutes: 30,
    tags: [],
    steps: [
      {
        id: 'collect',
        location: { kind: 'tile', target: ['trashWC', 'trash1F'], skipFlagged: true },
        text: '垃圾車 19:30 準時經過，不等人！還要收：{trashLeft}。',
        choices: [{ text: '綁好垃圾袋提起來', costMinutes: 2, effects: { collectBin: 'facing' }, next: 'collect', result: '收好一袋。' }],
        advance: { when: ['hasFlag:trashWC', 'hasFlag:trash1F'], to: 'door' },
      },
      {
        id: 'door',
        location: { kind: 'tile', target: 'entrance' },
        text: '兩袋垃圾都在手上了，遠遠聽到〈少女的祈禱〉……',
        choices: [{ text: '放到門口，等垃圾車', costMinutes: 1, effects: { trashDone: true }, result: '趕上了！清潔隊員比了個讚。' }],
      },
    ],
    onTimeout: { effects: { trashFailed: true }, text: '垃圾車開走了……教室裡飄著一股味道，學生們皺起眉頭。' },
  },
  // ───────── A7 颱風停課：通知停課那天有課的每位學生家長（§7.2）─────────
  // 由 A7 的 special 產生（bind.callees＝要通知的學生、bind.called＝已通知），期限當天 22:00。
  {
    id: 'typhoonCalls',
    category: 'task',
    title: '颱風停課：通知家長（還有 {callsLeft} 位）',
    timeoutMinutes: 'dayEnd',
    special: 'typhoon',
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '{tomorrowWord}停課！還沒通知到的家長：{calleeList}。',
    choices: [
      { text: '打給{nextCallee}的家長', when: 'callsLeft', costMinutes: 2, effects: { special: 'callOne' }, next: 'main',
        busyText: '打電話通知停課', result: '「好的，謝謝通知！你們也注意安全喔。」' },
      { text: '在 LINE 家長群組統一公告（剩下的全部）', when: 'callsLeft', costMinutes: 5, roll: { base: 0.6 },
        onSuccess: { effects: { special: 'callAll' }, text: '已讀數一路衝到全滿，還有家長貼了一張「颱風天要吃泡麵」的貼圖。' },
        onFail: { tip: '前輩：停課這種大事，群組一定有人沒看到。時間夠就一位一位打電話確認。', effects: { special: 'lineFail' }, text: '已讀不回……有幾位家長顯然沒在看群組。' } },
      { text: '晚點再打', costMinutes: 0, dismiss: true },
    ],
    onTimeout: { effects: { special: 'missed' }, text: '還有家長沒通知到……{tomorrowWord}有人會白跑一趟。' },
  },
  {
    id: 'inspectionVisit',
    category: 'task',
    title: '教育局訪查',
    timeoutMinutes: 25,
    tags: [],
    keepVisitor: false,
    onStart: { visitor: { look: 'inspector', spot: 'inspector' } },
    location: { kind: 'npc' },
    text: '訪查員推了推眼鏡，打開資料夾：「您好，我們開始吧。」',
    choices: [
      { text: '陪同訪查，逐項說明', costMinutes: 15, effects: { inspectionResult: { escort: true } }, result: '' },
      { text: '「請隨意參觀！」', costMinutes: 1, effects: { inspectionResult: { escort: false } }, result: '' },
    ],
    onTimeout: { effects: { inspectionResult: { escort: false } }, text: '訪查員自己繞了一圈，在資料夾上寫了些什麼。' },
  },
  // ───────── Phase G：區管約談、客訴追擊電話 ─────────
  {
    id: 'districtTalk',
    category: 'task',
    title: '區管約談',
    timeoutMinutes: 30,
    tags: ['table'],
    onStart: { visitor: { look: 'district', spot: 'meetingSeat' } },
    location: { kind: 'tile', target: 'meetingTable' },
    waitFor: 'visitor',
    text: '區管坐在面談桌，翻開那本黑色的小本子：「這週記了三點喔。我們來聊聊——」',
    choices: [
      { text: '「是，我會改進。」（乖乖聽訓）', costMinutes: 20, busyText: '被區管約談',
        result: '區管念了二十分鐘「SOP 的重要性」，最後拍拍你的肩：「下週看你的。」' },
      { text: '「這週真的事情比較多……」（解釋）', costMinutes: 8, busyText: '向區管解釋', tags: ['interview'], roll: { base: 0.45, tag: 'interview' },
        onSuccess: { effects: { talkScore: 1 }, text: '區管想了想：「好吧，情況特殊，這次記輕一點。」（約談少扣 1 分）' },
        onFail: { tip: '前輩：被約談時解釋很容易被當成藉口。乖乖聽訓雖然花時間，但不會多扣分。', effects: { talkScore: -1 }, text: '「藉口。」區管在本子上又畫了一筆。（約談多扣 1 分）' } },
    ],
    onTimeout: { effects: { talkScore: -1 }, text: '區管在面談桌等了半小時，留下一張便條：「明天開始每天回報。」（約談多扣 1 分）' },
  },
  {
    id: 'followUpCall',
    category: 'task',
    title: '{student}的家長又打來客訴',
    complaint: true, // 再處理不好：記點、口耳相傳（不會再追擊）
    scaleNegatives: true, // 扣分跟事件一樣 × 難度的 negativeScale
    timeoutMinutes: 15,
    tags: [],
    location: { kind: 'tile', target: 'phone' },
    text: '電話響了。「喂？我是{student}的家長。昨天那件事你們到底有沒有要處理？我在家長群組問過了，大家都說……」',
    choices: [
      { text: '誠懇道歉，說明改善方案', costMinutes: 10, tags: ['interview'], roll: { base: 0.6, tag: 'interview' },
        onSuccess: { effects: { targetSatisfaction: 8 }, text: '「……好，這次就相信你們。」家長終於掛電話了。' },
        onFail: { tip: '前輩：家長第二次打來，光道歉不夠，要拿出看得到的補償，例如送一堂免費輔導課。', effects: { targetSatisfaction: -4 }, text: '「道歉有什麼用？」嘟——家長群組又多了一則留言。' } },
      { text: '送一堂免費輔導課賠罪', costMinutes: 4, effects: { targetSatisfaction: 3 }, result: '「免費的喔？……那好吧。」語氣軟了一點。' },
      { text: '「這件事昨天不是處理過了嗎？」', tip: '前輩：家長又打來，就代表上次沒處理好。先道歉、拿出補償，不要跟他爭「處理過了」。', costMinutes: 1, effects: { targetSatisfaction: -6 }, result: '電話那頭沉默了五秒，然後是很長很長的一段話。' },
    ],
    onTimeout: { effects: { targetSatisfaction: -8 }, text: '電話沒人接。十分鐘後，家長群組出現一張補習班招牌的照片，配文「大家評評理」。' },
  },
];
