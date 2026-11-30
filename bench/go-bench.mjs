// 围棋自带引擎的实测（docs/go.md §8）：和随机下、和「只看一步」的简单规则下、不同档之间自对弈；每秒模拟次数。
//   node bench/go-bench.mjs speed
//   node bench/go-bench.mjs match <路数> <局数> <甲> <乙>
//     甲、乙：random（随机）、simple（简单规则）、easy / normal / hard（三档，模拟次数照小窗里实测的折算，见下面 SIMS）、
//            或者一个数（每手固定模拟这么多次）。甲乙轮流执黑；输出每局结果和甲的胜局数、每手用时。
// 这里一口气跑（不切片）；小窗里切片后一个核用 75%，每手的模拟次数照 Chromium 里实测的（docs/features.md「围棋：自带引擎实测」）。

import { BLACK, Game, WHITE } from "../web/go-rules.js";
import { DeadStones, Search, decide, makeRng, randomPlayer, simplePlayer } from "../web/go-engine.js";

/** 三档每手大约多少次模拟（Chromium 里切片跑实测：9 路约 7.5 千次 / 秒、13 路 3.6 千、19 路 1.7 千，乘每手的秒数）。 */
const SIMS = {
  easy: { 9: 3000, 13: 4000, 19: 4000 },
  normal: { 9: 15000, 13: 14400, 19: 10000 },
  hard: { 9: 37000, 13: 28800, 19: 17000 },
};

const [what = "speed", sizeArg = "9", gamesArg = "10", aArg = "normal", bArg = "simple", seedArg = "20261115"] = process.argv.slice(2);
const size = Number(sizeArg);
const rng = makeRng(Number(seedArg));

function player(name) {
  if (name === "random") return { name, move: (g) => randomPlayer(g, rng) };
  if (name === "simple") return { name, move: (g) => simplePlayer(g, rng) };
  const sims = name in SIMS ? SIMS[name][size] : Number(name);
  const pick = name === "easy" ? "soft" : "best";
  const times = [];
  return {
    name,
    times,
    move(g) {
      const t = performance.now();
      const s = new Search(g, { sims, pick, rng });
      while (!s.step(1000)) {}
      times.push(performance.now() - t);
      return decide(g, s.best);
    },
  };
}

function play(black, white) {
  const g = new Game({ size });
  while (!g.over && g.moves.length < size * size * 3) {
    const cell = (g.turn === BLACK ? black : white).move(g);
    if (!g.play(cell)) g.play(-1);
  }
  const d = new DeadStones(g, { rng });
  while (!d.step(1000)) {}
  return { score: g.score(d.best.dead), moves: g.moves.length };
}

if (what === "speed") {
  for (const n of [9, 13, 19]) {
    const g = new Game({ size: n });
    for (let k = 0; k < n * 2; k++) g.play(randomPlayer(g, rng));
    const s = new Search(g, { ms: 3000, rng });
    while (!s.step(12)) {}
    console.log(`${n} 路：${Math.round(s.best.sims / (s.best.ms / 1000))} 次/秒（不切片），最长一段 ${s.best.longest.toFixed(1)} ms`);
  }
} else {
  const a = player(aArg);
  const b = player(bArg);
  let wins = 0;
  const games = Number(gamesArg);
  for (let k = 0; k < games; k++) {
    const aBlack = k % 2 === 0;
    const r = aBlack ? play(a, b) : play(b, a);
    const won = r.score.winner === (aBlack ? BLACK : WHITE);
    if (won) wins++;
    console.log(`第 ${k + 1} 局：${a.name} 执${aBlack ? "黑" : "白"} ${won ? "胜" : "负"}，${r.moves} 手，黑 − 白 ${r.score.margin}`);
  }
  const med = (t) => (t?.length ? `${Math.round([...t].sort((x, y) => x - y)[t.length >> 1])} ms` : "—");
  console.log(`${size} 路 ${a.name} 对 ${b.name}：${a.name} ${wins} / ${games}；每手中位 ${a.name} ${med(a.times)}、${b.name} ${med(b.times)}`);
}
