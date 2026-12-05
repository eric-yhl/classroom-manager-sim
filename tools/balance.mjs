// 平衡報表（Phase F2）：用 tests/helpers/humanBot.js 的真人速度機器人跑很多種子。
// 用法：node tools/balance.mjs [每組種子數=40] [profiles=average,skilled,idle] [--defs]
// 每一組（profile × 教室長）印：每天逾時、中位數分數、評等分布、Game Over 比例、倒垃圾失敗率。
import { playGame } from '../tests/helpers/humanBot.js';

const N = Number(process.argv[2] ?? 40);
const profiles = (process.argv[3] ?? 'average,skilled,idle').split(',');
const showDefs = process.argv.includes('--defs');
const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '-');
const q = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(p * arr.length))];

console.log('| bot | 教室長 | 局 | 逾時/天 | 分數 q25/中位/q75 | S/A/B/C/D | streak GO | 在籍 GO | 倒垃圾失敗 | GO 平均天 |');
console.log('|---|---|---|---|---|---|---|---|---|---|');
for (const profile of profiles) {
  for (const managerId of ['female', 'male']) {
    const games = [];
    for (let i = 0; i < N; i++) games.push(playGame({ seed: 9100 + i * 7919, managerId, profile }));
    const days = games.reduce((a, g) => a + g.days, 0);
    const to = games.reduce((a, g) => a + g.timeouts, 0);
    const sc = games.map(g => g.score).sort((a, b) => a - b);
    const grades = ['S', 'A', 'B', 'C', 'D'].map(k => games.filter(g => g.grade === k).length).join('/');
    const streak = games.filter(g => g.ending === 'gameover:streak').length;
    const enr = games.filter(g => g.ending === 'gameover:enrolled').length;
    const goDays = games.filter(g => g.ending.startsWith('gameover')).map(g => g.endDay);
    const trD = games.reduce((a, g) => a + g.trashDays, 0);
    const trF = games.reduce((a, g) => a + g.trashFailed, 0);
    console.log(`| ${profile} | ${managerId} | ${N} | ${(to / days).toFixed(2)} | ${q(sc, 0.25)}/${q(sc, 0.5)}/${q(sc, 0.75)} | ${grades} | ${pct(streak, N)} | ${pct(enr, N)} | ${pct(trF, trD)} | ${goDays.length ? (goDays.reduce((a, b) => a + b, 0) / goDays.length).toFixed(1) : '-'} |`);
    if (process.argv.includes('--parts')) {
      const avg = k => (games.reduce((a, g) => a + g.scoreParts[k], 0) / N).toFixed(1);
      const wk = games.flatMap(g => g.weeks);
      const met = [0, 1, 2, 3].map(c => wk.filter(x => x === c).length).join('/');
      console.log(`    parts: weekly ${avg('weekly')} enrol ${avg('enrol')} (new ${avg('newStudents')}) sat ${avg('satisfaction')} (avg ${avg('avg')}%) missions ${avg('missions')} comment ${avg('comment')}; weeks met 0/1/2/3 = ${met}; booked/game ${(games.reduce((a, g) => a + g.booked, 0) / N).toFixed(1)}`);
    }
    if (showDefs) {
      const spawned = {};
      const byDef = {};
      for (const g of games) {
        for (const [k, v] of Object.entries(g.spawned)) spawned[k] = (spawned[k] ?? 0) + v;
        for (const [k, v] of Object.entries(g.byDef)) byDef[k] = (byDef[k] ?? 0) + v;
      }
      const rows = Object.keys(byDef).map(k => [k, spawned[k] ?? 0, byDef[k]]).sort((a, b) => b[2] / (b[1] || 1) - a[2] / (a[1] || 1));
      console.log('    ' + rows.map(([k, n, t]) => `${k} ${t}/${n}`).join(', '));
    }
  }
}
