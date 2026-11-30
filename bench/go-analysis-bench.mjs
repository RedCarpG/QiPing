// 围棋逐手分析的实测（G2a，docs/go.md「G2a 做了的」）：
//   node bench/go-analysis-bench.mjs games [局数=20] [种子=20261116]
//     9 路自对弈（她 3000 次模拟「手下留情」那样按访问数平方抽 vs 1000 次同样抽，轮流执黑），每盘下完用 GameAnalysis 切片（12 ms）分析，
//     输出：每个局面分析的耗时分布、每手战术检查的耗时、最长的一片、各档的比例、各种战术错的次数。
//   node bench/go-analysis-bench.mjs life
//     局部死活：启蒙那几种形（直三、弯三、直四、方四、丁四、刀把五、梅花五、角上曲四）各自的节点数和耗时，再加一题 12 个空点的大眼位。
//   node bench/go-analysis-bench.mjs noise
//     同一个局面换 10 个种子，胜率的标准差（「好棋」线 2 个百分点的来由）。
// 这里一口气跑（Node 22）；页面里切片后约慢 1.3 倍（docs/features.md「围棋：自带引擎实测」）。

import { BLACK, Game, WHITE, coordName } from "../web/go-rules.js";
import { Search, decide, makeRng } from "../web/go-engine.js";
import { Analysis, GameAnalysis, SIMS, tacticsSteps } from "../web/go-analysis.js";
import { solveLife } from "../web/go-life.js";

const [what = "games", nArg = "20", seedArg = "20261116"] = process.argv.slice(2);

const pct = (list, q) => {
  const s = [...list].sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(s.length * q))] : 0;
};
const f1 = (x) => x.toFixed(1);

function player(sims, rng) {
  return (g) => {
    const s = new Search(g, { sims, pick: "soft", rng });
    while (!s.step(1e9));
    return decide(g, s.best);
  };
}

if (what === "games") {
  const games = Number(nArg);
  const rng = makeRng(Number(seedArg));
  const posMs = [];
  const tacMs = [];
  const slices = [];
  const grades = { good: 0, ok: 0, slack: 0, blunder: 0, null: 0 };
  const errors = {};
  const goods = {};
  let plies = 0;
  let decided = 0;
  let moves = 0;
  const t0 = performance.now();
  for (let k = 0; k < games; k++) {
    const g = new Game({ size: 9 });
    const strong = player(3000, rng);
    const weak = player(1000, rng);
    const strongColor = k % 2 ? WHITE : BLACK;
    while (!g.over && g.moves.length < 160) g.play(g.turn === strongColor ? strong(g) : weak(g));
    moves += g.moves.length;
    // 每个局面单独计时（和 GameAnalysis 里一样的种子），再整盘切片跑一遍看最长的一片
    const h = new Game({ size: 9 });
    for (const [i, m] of g.moves.entries()) {
      let t = performance.now();
      new Analysis(h, { seed: 1 + i }).run();
      posMs.push(performance.now() - t);
      const it = tacticsSteps(h, m.cell);
      t = performance.now();
      while (!it.next().done);
      tacMs.push(performance.now() - t);
      h.play(m.cell);
    }
    const a = new GameAnalysis(g, { you: BLACK });
    let done = false;
    while (!done) {
      const t = performance.now();
      done = a.step(12);
      slices.push(performance.now() - t);
    }
    for (const p of a.plies) {
      plies++;
      if (p.decided) decided++;
      grades[String(p.grade)]++;
      for (const e of p.errors) errors[e.kind] = (errors[e.kind] ?? 0) + 1;
      for (const e of p.good) if (e.kind !== "ladder" || e.size >= 2) goods[e.kind] = (goods[e.kind] ?? 0) + 1;
    }
    console.log(`第 ${k + 1} 盘：${g.moves.length} 手，${g.score().winner === strongColor ? "3000 次赢" : "1000 次赢"}`);
  }
  const share = (x) => `${((100 * x) / plies).toFixed(1)}%`;
  console.log(`\n${games} 盘、${moves} 手，共 ${((performance.now() - t0) / 1000).toFixed(0)} 秒（含下棋）`);
  console.log(`每个局面的分析（${SIMS[9]} 次模拟）：中位 ${f1(pct(posMs, 0.5))} ms、九成 ${f1(pct(posMs, 0.9))}、最慢 ${f1(Math.max(...posMs))}`);
  console.log(`每手的战术检查：中位 ${f1(pct(tacMs, 0.5))} ms、九成 ${f1(pct(tacMs, 0.9))}、最慢 ${f1(Math.max(...tacMs))}`);
  console.log(`切片（12 ms）：中位 ${f1(pct(slices, 0.5))} ms、九成 ${f1(pct(slices, 0.9))}、99% ${f1(pct(slices, 0.99))}、最长 ${f1(Math.max(...slices))}；超过 16 ms 的 ${slices.filter((x) => x > 16).length} / ${slices.length} 片`);
  console.log(`档：好棋 ${share(grades.good)}、还行 ${share(grades.ok)}、失误 ${share(grades.slack)}、大错 ${share(grades.blunder)}（其中早就定了的手 ${share(decided)}）`);
  console.log(`战术错（次）：${JSON.stringify(errors)}；好棋的事实（次，征子只数 ≥ 2 子）：${JSON.stringify(goods)}`);
} else if (what === "life") {
  const E = ".........";
  const from = (top, turn) => {
    const rows = [...top, ...Array(9 - top.length).fill(E)];
    const black = [];
    const white = [];
    rows.forEach((r, y) => [...r].forEach((ch, x) => (ch === "x" ? black : ch === "o" ? white : []).push(y * 9 + x)));
    return new Game({ size: 9, setup: { black, white, turn } });
  };
  const space = (top) => {
    const wall = top[0].indexOf("o");
    const out = [];
    top.forEach((r, y) =>
      [...r].forEach((ch, x) => {
        if (ch !== "." || x >= wall) return;
        if ([top[y - 1]?.[x], top[y + 1]?.[x], r[x - 1], r[x + 1]].includes("o")) return;
        out.push(y * 9 + x);
      }),
    );
    return out;
  };
  const shapes = {
    直三: ["x...xo...", "xxxxxo...", "oooooo..."],
    弯三: ["..xo.....", ".xxo.....", "xxxo.....", "oooo....."],
    直四: ["x....xo..", "xxxxxxo..", "ooooooo.."],
    方四: ["..xo.....", "..xo.....", "xxxo.....", "oooo....."],
    丁四: ["x...xo...", "xx.xxo...", "xxxxxo...", "oooooo..."],
    刀把五: ["x...xo...", "xx..xo...", "xxxxxo...", "oooooo..."],
    梅花五: ["xx.xxo...", "x...xo...", "xx.xxo...", "oxxxoo...", "ooooo...."],
    角上曲四: ["...xo....", ".xxxo....", "xxxxo....", "ooooo...."],
    "十二个空点": ["x......xo", "x......xo", "xxxxxxxxo", "ooooooooo"],
  };
  for (const [name, rows] of Object.entries(shapes))
    for (const turn of [BLACK, WHITE]) {
      for (const moves of [true, false]) {
        const r = solveLife(from(rows, turn), { region: space(rows), defender: BLACK, moves });
        console.log(`${name} ${turn === BLACK ? "黑先" : "白先"}${moves ? "（每手）" : "（只要结论）"}：${r.status}，要点 ${r.best.map((c) => coordName(c, 9)).join(" ")}，${r.nodes} 个节点，${f1(r.ms)} ms`);
      }
    }
} else if (what === "noise") {
  const g = new Game({ size: 9 });
  for (const m of ["E5", "C4", "G4", "D7"]) g.play((9 - Number(m[1])) * 9 + "ABCDEFGHJ".indexOf(m[0]));
  const w = [];
  for (let seed = 1; seed <= 10; seed++) w.push(new Analysis(g, { seed }).run().winrate * 100);
  const m = w.reduce((a, b) => a + b) / w.length;
  const sd = Math.sqrt(w.reduce((a, b) => a + (b - m) ** 2, 0) / (w.length - 1));
  console.log(`同一局面 10 个种子：胜率平均 ${f1(m)}%、标准差 ${f1(sd)} 个百分点（两个独立的搜索相减约 ${f1(sd * Math.SQRT2)}）`);
}
