// 分享成績：結局畫面的「分享成績」要複製／分享的文字。純邏輯（不碰 DOM、navigator）。
import { CONFIG } from '../data/config.js';
import { MANAGERS } from '../data/characters.js';
import { ENDINGS } from '../data/endings.js';
import { modeLabel, totalStars, titleIndexFor, TITLES } from './challenge.js';
import { dailyLabel } from './daily.js';

export const GAME_NAME = '教室長生存模擬器';
export const GAME_URL = 'https://eric-yhl.github.io/classroom-manager-sim/';

// state.ending 必須有值（遊戲結束後）。回傳多行文字。
export function shareText(state, { url = GAME_URL } = {}) {
  const e = state.ending;
  if (!e) return `${GAME_NAME} 👉 ${url}`;
  const over = e.kind === 'gameover';
  const stars = totalStars(state);
  const title = TITLES[titleIndexFor(stars)].name;
  const withdrawals = (state.withdrawLog ?? []).length;
  const manager = MANAGERS[state.managerId]?.name ?? '教室長';
  const head = `【${GAME_NAME}】${state.daily ? `📅 每日挑戰 ${dailyLabel(state.daily)}` : ''}`;
  const run = over ? `撐到第 ${e.day} 天就提早結束了` : `撐完 ${CONFIG.time.totalDays} 個工作天`;
  return [
    head,
    `${modeLabel(e.mode ?? state.mode)}・${manager}｜${run}`,
    `評等 ${e.grade}「${ENDINGS[e.grade]?.title ?? ''}」・總分 ${e.score?.total ?? 0} 分`,
    `頭銜：${title}（★${stars}）・休會 ${withdrawals} 人`,
    `${state.daily ? '今天的題目大家都一樣，' : ''}你能做得比我好嗎？👉 ${url}`,
  ].join('\n');
}
