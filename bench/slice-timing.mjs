// 切片的真实耗时（测试里用假的钟查逻辑，真的毫秒在这里量，不进门禁）：
//   node bench/slice-timing.mjs [次数=5]
// 量四样，每样跑几次取最长：
//   五子棋全力一步（中盘，默认 220 ms 预算）的总耗时和最长的一段；
//   象棋「认真」（预算 400 ms，不用开局库）最长的一段；
//   围棋 19 路 600 次模拟最长的一段、中位数；
//   围棋一盘（9 路 40 手，每局面 300 次）逐手分析最长的一片、九成的片。
// 每段 12 ms（和页面一样）。docs/features.md 里的实测数是本机量的；机器忙（别的测试同时跑）时会长，这里只是看看。

import { Search as GomokuSearch } from "../web/gomoku-ai.js";
import { SIZE, newGame, play } from "../web/gomoku-rules.js";
import { Search as XiangqiSearch } from "../web/xiangqi-engine.js";
import { Game as XiangqiGame, parseIccs } from "../web/xiangqi-rules.js";
import { BLACK, Game as GoGame } from "../web/go-rules.js";
import { Search as GoSearch, makeRng, randomPlayer, simplePlayer } from "../web/go-engine.js";
import { GameAnalysis } from "../web/go-analysis.js";

const runs = Number(process.argv[2] ?? 5);
const SLICE = 12;
const f1 = (x) => x.toFixed(1);
const pct = (list, q) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0;
};

/** 一口气切片跑完，回每段的毫秒。 */
function sliced(search) {
  const times = [];
  for (;;) {
    const a = performance.now();
    const done = search.step(SLICE);
    times.push(performance.now() - a);
    if (done) return times;
  }
}

function gomokuMidgame() {
  const g = newGame();
  const r = makeRng(9);
  while (g.moves.length < 24 && !g.over) {
    const m = new GomokuSearch(g.cells, g.turn, "hard", { rng: r, budgetMs: 20 }).run().move;
    play(g, m % SIZE, Math.floor(m / SIZE));
  }
  return g;
}

function xiangqiPosition() {
  const g = new XiangqiGame();
  for (const t of "h2e2 h9g7 h0g2 i9h9 i0h0 b9c7 c3c4 g6g5".split(" ")) g.play(parseIccs(t));
  return g;
}

function goGame() {
  const rng = makeRng(7);
  const g = new GoGame({ size: 9 });
  while (!g.over && g.moves.length < 40) g.play(g.turn === BLACK ? simplePlayer(g, rng) : randomPlayer(g, rng));
  return g;
}

const gm = gomokuMidgame();
const xq = xiangqiPosition();
const go = goGame();
const rows = { gomoku: [], xiangqi: [], go19: [], goAnalysis: [] };
for (let k = 0; k < runs; k++) {
  {
    const t0 = performance.now();
    const times = sliced(new GomokuSearch(gm.cells, gm.turn, "hard"));
    rows.gomoku.push({ total: performance.now() - t0, longest: Math.max(...times) });
  }
  {
    const times = sliced(new XiangqiSearch(xq, "normal", { budgetMs: 400, book: false }));
    rows.xiangqi.push({ longest: Math.max(...times) });
  }
  {
    const times = sliced(new GoSearch(new GoGame({ size: 19 }), { sims: 600, rng: makeRng(3 + k) }));
    rows.go19.push({ longest: Math.max(...times), median: pct(times, 0.5) });
  }
  {
    const times = sliced(new GameAnalysis(go, { you: BLACK, sims: 300 }));
    rows.goAnalysis.push({ longest: Math.max(...times), p90: pct(times, 0.9) });
  }
}

const worst = (list, key) => f1(Math.max(...list.map((r) => r[key])));
console.log(`跑了 ${runs} 次，每段 ${SLICE} ms；下面是几次里最长的`);
console.log(`五子棋全力一步：总 ${worst(rows.gomoku, "total")} ms，最长的一段 ${worst(rows.gomoku, "longest")} ms`);
console.log(`象棋认真（400 ms）：最长的一段 ${worst(rows.xiangqi, "longest")} ms`);
console.log(`围棋 19 路 600 次：最长的一段 ${worst(rows.go19, "longest")} ms，中位数 ${worst(rows.go19, "median")} ms`);
console.log(`围棋逐手分析（9 路 40 手）：最长的一片 ${worst(rows.goAnalysis, "longest")} ms，九成 ${worst(rows.goAnalysis, "p90")} ms`);
