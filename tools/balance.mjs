// 平衡報表（Phase F2／G）：用 tests/helpers/humanBot.js 的真人速度機器人跑很多種子。
// 用法：node tools/balance.mjs [每組種子數=40] [profiles=average,skilled,idle] [--mode=normal|hard] [--parts] [--defs] [--jobs=N]
//       [--set=modes.normal.negativeScale=1.4 --set=challenge.churn.perPoint=0.004 …]（試數字用：暫時改 CONFIG，不改檔案）
// 每一組（profile × 教室長）印：每天逾時、中位數分數、評等分布、Game Over 比例、倒垃圾失敗率、
// 休會人數、區管記點／約談、每週星星。多執行緒（worker_threads）平行跑，結果跟單執行緒一樣（每局只看種子）。
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import os from 'node:os';

// --set=a.b.c=值：改 CONFIG（在 worker 裡，跑之前）
// MANAGERS.female.traits.interviewBonus=0.1 這種寫法改的是角色數值（data/characters.js）
async function applySets(sets) {
  const { CONFIG } = await import('../src/data/config.js');
  const { MANAGERS } = await import('../src/data/characters.js');
  for (const s of sets) {
    const [path, raw] = s.split('=');
    let keys = path.split('.');
    let o = CONFIG;
    if (keys[0] === 'MANAGERS') { o = MANAGERS; keys = keys.slice(1); }
    for (const k of keys.slice(0, -1)) o = o[k];
    o[keys.at(-1)] = JSON.parse(raw);
  }
}

if (!isMainThread) {
  await applySets(workerData.sets);
  const { playGame } = await import('../tests/helpers/humanBot.js');
  for (const job of workerData.jobs) {
    const g = playGame(job);
    parentPort.postMessage({
      i: job.i, days: g.days, timeouts: g.timeouts, score: g.score, scoreParts: g.scoreParts, grade: g.grade, ending: g.ending,
      endDay: g.endDay, trashDays: g.trashDays, trashFailed: g.trashFailed, weeks: g.weeks, booked: g.booked,
      spawned: g.spawned, byDef: g.byDef, withdrawals: g.withdrawals ?? 0, strikes: g.strikes ?? 0, talks: g.talks ?? 0,
      stars: g.stars ?? [], title: g.title ?? '', badges: g.badges ?? [], churn: g.churn ?? 0, sibling: g.sibling ?? 0,
    });
  }
} else {
  const args = process.argv.slice(2);
  const flag = (name, def) => {
    const a = args.find(x => x.startsWith(`--${name}=`));
    return a ? a.slice(name.length + 3) : def;
  };
  const pos = args.filter(a => !a.startsWith('--'));
  const N = Number(pos[0] ?? 40);
  const profiles = (pos[1] ?? 'average,skilled,idle').split(',');
  const mode = flag('mode', 'normal');
  const showDefs = args.includes('--defs');
  const showParts = args.includes('--parts');
  const jobsN = Number(flag('jobs', Math.max(1, os.cpus().length - 2)));
  const sets = args.filter(a => a.startsWith('--set=')).map(a => a.slice(6));
  const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : '-');
  const q = (arr, p) => arr[Math.min(arr.length - 1, Math.floor(p * arr.length))];
  const mean = (arr, k) => (arr.reduce((a, g) => a + k(g), 0) / Math.max(1, arr.length));

  const groups = [];
  for (const profile of profiles) for (const managerId of ['female', 'male']) groups.push({ profile, managerId });
  const all = [];
  for (const [gi, gr] of groups.entries()) {
    for (let i = 0; i < N; i++) all.push({ i: all.length, gi, seed: 9100 + i * 7919, managerId: gr.managerId, profile: gr.profile, mode });
  }
  const results = new Array(all.length);
  const chunks = Array.from({ length: Math.min(jobsN, all.length) }, () => []);
  // 慢的（有在玩的）和快的（idle）交錯分配
  all.forEach((j, k) => chunks[k % chunks.length].push(j));
  await Promise.all(chunks.map(jobs => new Promise((resolve, reject) => {
    const w = new Worker(new URL(import.meta.url), { workerData: { jobs, sets } });
    w.on('message', m => { results[m.i] = m; });
    w.on('error', reject);
    w.on('exit', code => (code ? reject(new Error(`worker exit ${code}`)) : resolve()));
  })));

  console.log(`mode = ${mode}, N = ${N}${sets.length ? `, set ${sets.join(' ')}` : ''}`);
  console.log('| bot | 教室長 | 局 | 逾時/天 | 分數 q25/中位/q75 | S/A/B/C/D | streak GO | 在籍 GO | GO 平均天 | 休會/局 | 記點/局 | 約談/局 | 星星/局 | 倒垃圾失敗 |');
  console.log('|---|---|---|---|---|---|---|---|---|---|---|---|---|---|');
  for (const [gi, gr] of groups.entries()) {
    const games = results.filter((r, k) => all[k].gi === gi);
    const days = games.reduce((a, g) => a + g.days, 0);
    const to = games.reduce((a, g) => a + g.timeouts, 0);
    const sc = games.map(g => g.score).sort((a, b) => a - b);
    const grades = ['S', 'A', 'B', 'C', 'D'].map(k => games.filter(g => g.grade === k).length).join('/');
    const streak = games.filter(g => g.ending === 'gameover:streak').length;
    const enr = games.filter(g => g.ending === 'gameover:enrolled').length;
    const goDays = games.filter(g => g.ending.startsWith('gameover')).map(g => g.endDay);
    const trD = games.reduce((a, g) => a + g.trashDays, 0);
    const trF = games.reduce((a, g) => a + g.trashFailed, 0);
    const stars = mean(games, g => g.stars.reduce((a, b) => a + b, 0));
    console.log(`| ${gr.profile} | ${gr.managerId} | ${N} | ${(to / days).toFixed(2)} | ${q(sc, 0.25)}/${q(sc, 0.5)}/${q(sc, 0.75)} | ${grades} | ${pct(streak, N)} | ${pct(enr, N)} | ${goDays.length ? (goDays.reduce((a, b) => a + b, 0) / goDays.length).toFixed(1) : '-'} | ${mean(games, g => g.withdrawals).toFixed(1)} | ${mean(games, g => g.strikes).toFixed(1)} | ${mean(games, g => g.talks).toFixed(1)} | ${stars.toFixed(1)} | ${pct(trF, trD)} |`);
    if (showParts) {
      const avg = k => (games.reduce((a, g) => a + (g.scoreParts[k] ?? 0), 0) / N).toFixed(1);
      const wk = games.flatMap(g => g.weeks);
      const met = [0, 1, 2, 3].map(c => wk.filter(x => x === c).length).join('/');
      const st = games.flatMap(g => g.stars);
      const starDist = [0, 1, 2, 3].map(c => st.filter(x => x === c).length).join('/');
      const titles = {};
      for (const g of games) titles[g.title] = (titles[g.title] ?? 0) + 1;
      console.log(`    parts: weekly ${avg('weekly')} enrol ${avg('enrol')} (new ${avg('newStudents')}) sat ${avg('satisfaction')} (avg ${avg('avg')}%) missions ${avg('missions')} comment ${avg('comment')} talks ${avg('talks')}; weeks met 0/1/2/3 = ${met}; stars 0/1/2/3 = ${starDist}; booked/game ${mean(games, g => g.booked).toFixed(1)}`);
      console.log(`    withdrawals: churn ${mean(games, g => g.churn).toFixed(1)} sibling ${mean(games, g => g.sibling).toFixed(1)}; titles ${Object.entries(titles).map(([k, v]) => `${k || '-'} ${v}`).join(', ')}`);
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
