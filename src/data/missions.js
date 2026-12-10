// 區管加分任務題庫（設計文件 §9.1、§9.2 的 M11）。
// 有動作的任務（M1、M4、M5、M6）帶 instance：格式跟事件一樣（steps、roll），由 eventEngine 以 kind 'mission' 執行，
// 完成的選項用效果 missionDone。其他任務由 core/missions.js 依計數器判定。
// eligible：抽題條件（沒有寫 = 永遠符合）；check：計數型任務的判定方式。
export const MISSIONS = [
  {
    id: 'M1',
    title: '學生心得榜單',
    short: '心得榜單',
    points: 2,
    eligible: 'happyStudent',
    brief: '總部要做「學生心得榜單」。找一位滿意度 90% 以上的學生，到他座位邀請他寫心得（被拒絕可以換人再試）。',
    instance: {
      title: '加分任務：學生心得榜單',
      steps: [
        {
          id: 'invite',
          location: { kind: 'seat', pick: 'happy' },
          text: '{happy}看起來心情很好。要不要請他幫忙寫一段補習心得，放上總部的榜單？',
          choices: [
            { text: '「可以幫教室長寫一段心得嗎？」', costMinutes: 5, when: 'happyCandidate', tags: ['interview'],
              roll: { base: 0.5, tag: 'interview' }, effects: { inviteHappy: true },
              onSuccess: { effects: { missionDone: true }, text: '「好啊！我要寫教室長請我喝過珍奶。」榜單有著落了！' },
              onFail: { tip: '前輩：有些學生就是怕寫作文，別硬逼。換一位滿意度高的學生問問看。', effects: { refusedHappy: true }, next: 'invite', text: '「呃……我作文很爛耶。」被婉拒了。換一位試試看吧。' } },
            { text: '下次再問', costMinutes: 0, dismiss: true },
          ],
        },
      ],
      onTimeout: { text: '心得榜單的期限過了，總部用了別家分校的心得。' },
    },
  },
  {
    id: 'M2',
    title: '兩天內零逾時',
    short: '零逾時',
    points: 2,
    check: 'noTimeouts',
    brief: '這兩天（到{next} 22:00）所有事件和系統任務都要在時限內處理，一件都不能逾時。',
  },
  {
    id: 'M3',
    title: '救回一位學生',
    short: '救回學生',
    points: 2,
    eligible: 'unhappyStudent',
    check: 'rescue',
    brief: '{student}最近滿意度只有 {sat}%。期限內讓他回到 80% 以上。',
  },
  {
    id: 'M4',
    title: '換新海報',
    short: '換海報',
    points: 1,
    brief: '新的招生海報寄到了，在 2F 倉庫。拿到 1F 海報區換上。',
    instance: {
      title: '加分任務：換新海報',
      steps: [
        {
          id: 'fetch',
          location: { kind: 'tile', target: 'storage' },
          text: '倉庫角落有一捲新海報，上面寫著「考上第一志願，從這裡開始！」',
          choices: [{ text: '抱著海報下樓', costMinutes: 2, next: 'hang', result: '拿到了，去 1F 海報區吧。' }],
        },
        {
          id: 'hang',
          location: { kind: 'tile', target: 'poster' },
          text: '舊海報上的模特兒已經褪色成灰色了。',
          choices: [{ text: '撕掉舊的，貼上新海報', costMinutes: 8, effects: { missionDone: true }, result: '新海報閃閃發亮，路人都多看了兩眼。' }],
        },
      ],
      onTimeout: { text: '新海報還捲在倉庫裡……' },
    },
  },
  {
    id: 'M5',
    title: '環境照片',
    short: '環境照片',
    points: 1,
    brief: '總部要分校環境照。依序到 5 個地點拍照：1F 櫃台 → 海報區 → 影印機 → 2F 書櫃 → 倉庫（地圖上有相機記號）。',
    instance: {
      title: '加分任務：環境照片',
      photo: true, // 畫面在每個還沒拍的地點畫相機
      steps: [
        {
          id: 'p1', location: { kind: 'tile', target: 'counter' }, text: '第 1 張：櫃台。把桌上的零食先藏起來。',
          choices: [{ text: '喀嚓！', costMinutes: 1, next: 'p2', result: '櫃台 ✓（1/5）下一張：海報區。' }],
        },
        {
          id: 'p2', location: { kind: 'tile', target: 'poster' }, text: '第 2 張：海報區。角度抓好，不要拍到「寵物協尋」。',
          choices: [{ text: '喀嚓！', costMinutes: 1, next: 'p3', result: '海報區 ✓（2/5）下一張：影印機。' }],
        },
        {
          id: 'p3', location: { kind: 'tile', target: 'copier' }, text: '第 3 張：影印機。它今天看起來特別上相。',
          choices: [{ text: '喀嚓！', costMinutes: 1, next: 'p4', result: '影印機 ✓（3/5）下一張：2F 書櫃。' }],
        },
        {
          id: 'p4', location: { kind: 'tile', target: 'bookshelf' }, text: '第 4 張：書櫃。把倒下來的參考書扶正。',
          choices: [{ text: '喀嚓！', costMinutes: 1, next: 'p5', result: '書櫃 ✓（4/5）最後一張：倉庫。' }],
        },
        {
          id: 'p5', location: { kind: 'tile', target: 'storage' }, text: '第 5 張：倉庫。……要拍得整齊一點，門關一半好了。',
          choices: [{ text: '喀嚓！上傳給總部', costMinutes: 2, effects: { missionDone: true }, result: '五張照片都上傳了！區管回了一個讚。' }],
        },
      ],
      onTimeout: { text: '照片沒拍完，總部用了去年的舊照。' },
    },
  },
  {
    id: 'M6',
    title: '整理倉庫',
    short: '整理倉庫',
    points: 1,
    brief: '倉庫亂到門快關不起來了。到 2F 倉庫花 30 分鐘整理一下。',
    instance: {
      title: '加分任務：整理倉庫',
      steps: [
        {
          id: 'tidy',
          location: { kind: 'tile', target: 'storage' },
          text: '倉庫裡有三年份的考卷、一台壞掉的電扇，還有一顆不知道誰的籃球。',
          choices: [
            { text: '捲起袖子整理（30 分）', costMinutes: 30, effects: { missionDone: true }, busyText: '整理倉庫', result: '整理完了！還找到兩支以為弄丟的白板筆。' },
            { text: '等一下再來', costMinutes: 0, dismiss: true },
          ],
        },
      ],
      onTimeout: { text: '倉庫還是一樣亂……' },
    },
  },
  {
    id: 'M7',
    title: '加碼面談',
    short: '加碼面談',
    points: 1,
    check: 'interviews',
    brief: '期限內完成 2 次家長面談（也算進每週面談數）。',
  },
  {
    id: 'M8',
    title: '安撫高手',
    short: '安撫高手',
    points: 1,
    check: 'soothes',
    brief: '期限內成功安撫 3 位學生（處理學生哭了這類事件時，選溫柔的做法）。',
  },
  {
    id: 'M9',
    title: '招生衝刺',
    short: '招生衝刺',
    points: 2,
    check: 'enrolls',
    brief: '期限內招到 1 位新生入會。',
  },
  {
    id: 'M10',
    title: '準時倒垃圾',
    short: '準時倒垃圾',
    points: 1,
    eligible: 'trashDayInWindow',
    check: 'trashOnTime',
    brief: '期限內有一次倒垃圾，要在 19:10 前親自拿到門口。',
  },
];

// 經理查店當天自動出現（不佔每 2 天的任務名額）
export const MANAGER_MISSION = {
  id: 'M11',
  title: '經理在場全部搞定',
  short: '經理在場零逾時',
  points: 3,
  check: 'managerNoTimeouts',
  brief: '今天經理會來店裡巡視（15:00–21:00）。經理在場期間，所有事件和系統任務都不能逾時。',
};

export const ALL_MISSIONS = [...MISSIONS, MANAGER_MISSION];
export const missionById = id => ALL_MISSIONS.find(m => m.id === id) ?? null;
