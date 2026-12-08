// Phase G：成就（徽章）。條件在 core/achievements.js；這裡是名稱、說明、圖案（像素圖，16×16 的獎牌，中間一個 8×8 的小圖示）。
// tier：獎牌的顏色（bronze 銅、silver 銀、gold 金）。
export const BADGES = [
  { id: 'zeroTimeoutDay', name: '零逾時的一天', desc: '一整天（至少出現 3 件事件）沒有任何事情逾時。', tier: 'bronze', glyph: 'clock' },
  { id: 'enrollFive', name: '招生高手', desc: '一局招到 5 位新生。', tier: 'silver', glyph: 'kid' },
  { id: 'rescueLow', name: '救回休會邊緣的學生', desc: `讓一位曾經低於 50% 的學生回到 70% 以上。`, tier: 'silver', glyph: 'heart' },
  { id: 'threeStarWeek', name: '一週三星', desc: '週評價拿到三顆星（三項目標全達成，而且記點很少）。', tier: 'gold', glyph: 'star' },
  { id: 'typhoonAllCalled', name: '颱風日全員通知', desc: '颱風停課前，一通一通把每位家長都通知到。', tier: 'bronze', glyph: 'umbrella' },
  { id: 'managerHappy', name: '經理滿意離開', desc: '經理查店後給了 +2 以上的評語。', tier: 'silver', glyph: 'tie' },
  { id: 'inspectionPass', name: '訪查一次過', desc: '教育局訪查三項全部合格（不用陪同說明）。', tier: 'bronze', glyph: 'clipboard' },
  { id: 'survivedCompetitor', name: '對面開幕也不怕', desc: '對面補習班開幕的那一週，一個學生都沒被挖走。', tier: 'silver', glyph: 'shield' },
  { id: 'noTalks', name: '區管眼中的模範生', desc: '撐完 20 天，一次都沒被區管約談。', tier: 'gold', glyph: 'book' },
  { id: 'noWithdrawals', name: '一個都不能少', desc: '撐完 20 天，沒有任何學生休會。', tier: 'gold', glyph: 'hands' },
  { id: 'goldTitle', name: '金牌教室長', desc: '累積的星星讓你升上「金牌教室長」。', tier: 'gold', glyph: 'crown' },
  { id: 'sRank', name: '升任區管', desc: '結局拿到 S。', tier: 'gold', glyph: 's' },
  { id: 'hardClear', name: '困難模式通關', desc: '在困難模式撐完 20 天（沒有提早結束）。', tier: 'gold', glyph: 'flame' },
];

// 獎牌：上面兩條緞帶、下面圓形的牌子（o 外框、r／R 緞帶、m／M／H 牌子的亮／暗／高光、中間 8×8 留給圖示）
export const MEDAL = [
  '..oooo....oooo..',
  '..orRo....oRro..',
  '...orRo..oRro...',
  '....orRooRro....',
  '.....oooooo.....',
  '....oHmmmmMo....',
  '...oHmmmmmmMo...',
  '..oHmmmmmmmmMo..',
  '..oHmmmmmmmmMo..',
  '..oHmmmmmmmmMo..',
  '..oHmmmmmmmmMo..',
  '..oHmmmmmmmmMo..',
  '..oHmmmmmmmmMo..',
  '...oMmmmmmmMo...',
  '....oMMMMMMo....',
  '.....oooooo.....',
];

// 圖示（8×8，g = 圖示的顏色、w = 白色亮點）：畫在獎牌的 (4, 6)
export const GLYPHS = {
  clock: ['..gggg..', '.g....g.', 'g...g..g', 'g...g..g', 'g...ggg.', 'g......g', '.g....g.', '..gggg..'],
  kid: ['...gg...', '..gggg..', '..gwwg..', '...gg...', '.gggggg.', '...gg...', '..g..g..', '..g..g..'],
  heart: ['........', '.gg..gg.', 'gwgggggg', 'gggggggg', '.gggggg.', '..gggg..', '...gg...', '........'],
  star: ['...gg...', '...gg...', 'gggggggg', '.gggggg.', '..gggg..', '.gg..gg.', 'gg....gg', '........'],
  umbrella: ['...gg...', '.gggggg.', 'gggggggg', 'g..g...g', '...g....', '...g....', '.g.g....', '..g.....'],
  tie: ['.gggggg.', '..gwwg..', '...gg...', '..gggg..', '..gggg..', '..gggg..', '...gg...', '........'],
  clipboard: ['..gwwg..', '.gggggg.', '.gwwwwg.', '.gwggwg.', '.gwwwwg.', '.gwggwg.', '.gwwwwg.', '.gggggg.'],
  shield: ['gggggggg', 'gwwggwwg', 'gwgggggg', 'gggggggg', '.gggggg.', '.gggggg.', '..gggg..', '...gg...'],
  book: ['gggg.ggg', 'gwwg.gwg', 'gwwg.gwg', 'gwwggwwg', 'gwwggwwg', 'gwwggwwg', 'gggggggg', '...gg...'],
  hands: ['.g....g.', 'gg....gg', 'gg.gg.gg', 'gggggggg', 'gggggggg', '.gggggg.', '..gggg..', '..gggg..'],
  crown: ['........', 'g..g..g.', 'gg.gg.gg', 'gggggggg', 'gwgwgwgg', 'gggggggg', 'gggggggg', '........'],
  s: ['.gggggg.', 'gg....gg', 'gg......', '.gggggg.', '......gg', 'gg....gg', '.gggggg.', '........'],
  flame: ['...g....', '...gg...', '..ggg.g.', '.gggggg.', '.ggwwgg.', 'ggwwwwgg', 'ggwwwwgg', '.gggggg.'],
  lock: ['..gggg..', '.g....g.', '.g....g.', 'gggggggg', 'gggwwggg', 'gggwwggg', 'gggggggg', 'gggggggg'],
};

export const TIER_PALETTES = {
  bronze: { o: '#3a2418', r: '#d6334f', R: '#8a1f2f', H: '#f0b27a', m: '#c27a42', M: '#8a4f26', g: '#5a2e14', w: '#ffe0b8' },
  silver: { o: '#2a2833', r: '#4c86c6', R: '#2a4f80', H: '#ffffff', m: '#c8ccd8', M: '#8a90a4', g: '#3a3f52', w: '#ffffff' },
  gold: { o: '#4a3410', r: '#d6334f', R: '#8a1f2f', H: '#fff3a8', m: '#f2c14e', M: '#b8862a', g: '#6a4410', w: '#fffbe0' },
  locked: { o: '#2a2833', r: '#5a5468', R: '#3e3a4a', H: '#7a7488', m: '#5e586c', M: '#48435a', g: '#36323f', w: '#7a7488' },
};

// 星星（週評價）：11×11
export const STAR = [
  '.....o.....',
  '....oyo....',
  '....oyo....',
  'oooooyooooo',
  'oyyyyyyyyyo',
  '.oyyyWyyyo.',
  '..oyyyyyo..',
  '..oyyoyyo..',
  '.oyyo.oyyo.',
  '.oyo...oyo.',
  '.oo.....oo.',
];
export const STAR_PALETTE = { o: '#4a3410', y: '#f2c14e', W: '#fffbe0' };
export const STAR_EMPTY_PALETTE = { o: '#9a8070', y: '#e6d2b0', W: '#efe0c4' };
