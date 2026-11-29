// 拿你本机的 Pikafish 当尺子（docs/xiangqi.md §7 X4，要在你电脑上跑；云端没有 Pikafish）：
//   同一批局面，自带分析（xiangqi-analysis.js，0.6 秒那套）和 Pikafish（go movetime）各算一遍，
//   打印两边的分、拟合「Pikafish cp × k ≈ 自带的分」的 k（过原点的最小二乘，只用两边都在 ±1500 以内、没搜到杀的局面），
//   和两边挑的最好一步一样的比例。k 填进 src/uci.ts 的 PIKA_CP（现在是没校准的 1）。
// 这个文件引了 src/pikafish.ts，要先用 esbuild 打包（仓库里有）：
//   npx esbuild bench/pikafish-scale.mjs --bundle --platform=node --format=esm --outfile=pika-scale.mjs
//   node pika-scale.mjs <pikafish 程序的完整路径> [局面数，默认 60] [每步毫秒，默认 1000]
// 局面：开局库 34 路走到底的局面，再用「全力」对「让着你」随手下出来的中局、残局补够（种子固定，每次一样）。

import { spawn } from "node:child_process";
import { cpus } from "node:os";
import { dirname } from "node:path";
import { statSync } from "node:fs";
import { Analysis } from "../web/xiangqi-analysis.js";
import { LINES } from "../web/xiangqi-book.js";
import { Search, clearTable } from "../web/xiangqi-engine.js";
import { Game, START_FEN, parseIccs } from "../web/xiangqi-rules.js";
import { PikaManager } from "../src/pikafish.ts";

const [exe, nArg, msArg] = process.argv.slice(2);
if (!exe) {
  console.error("用法：node pika-scale.mjs <pikafish 程序的完整路径> [局面数] [每步毫秒]");
  process.exit(2);
}
const N = Number(nArg) || 60;
const MS = Number(msArg) || 1000;

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), s | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// 局面：{ moves }（都从起始局面走）
const positions = [];
for (const line of LINES) {
  const moves = String(line[line.length - 1]).split(/\s+/).map(parseIccs).filter((m) => m >= 0);
  const g = new Game();
  if (moves.every((m) => g.play(m))) positions.push(moves);
}
const r = rng(7);
while (positions.length < N) {
  const g = new Game();
  const stop = 20 + Math.floor(r() * 80);
  while (!g.over && g.moves.length < stop) {
    clearTable();
    const s = new Search(g, g.moves.length % 2 ? "easy" : "hard", { rng: r, budgetMs: 150 });
    while (!s.step(1e9));
    if (s.best.move < 0 || !g.play(s.best.move)) break;
  }
  if (!g.over) positions.push(g.moves.slice());
}

const isFile = (p) => {
  try {
    return statSync(p).isFile();
  } catch {
    return false;
  }
};
const mgr = new PikaManager({ spawn: (e, a, o) => spawn(e, a, o), platform: process.platform, isFile, dirname, cpus: cpus().length });
const st = await mgr.configure({ on: true, path: exe, evalFile: "", ms: MS }, true);
if (st.kind !== "ok") {
  console.error("Pikafish 起不来：", st);
  process.exit(1);
}
console.log(`${st.name}，${positions.length} 个局面，每步 ${MS} 毫秒`);

let sxy = 0;
let sxx = 0;
let used = 0;
let same = 0;
for (const [k, moves] of positions.slice(0, N).entries()) {
  clearTable();
  const own = new Analysis({ startFen: START_FEN, moves }, {}).run();
  const pf = await mgr.analyze({ startFen: START_FEN, moves, ms: MS });
  if (!pf) {
    console.log(k, "Pikafish 没给结果");
    continue;
  }
  const p = pf.raw;
  if (own.best[0]?.move === p.best[0]?.move) same++;
  const ok = !own.mate && !p.mate && Math.abs(own.score) <= 1500 && Math.abs(p.score) <= 1500;
  if (ok) {
    sxy += p.score * own.score;
    sxx += p.score * p.score;
    used++;
  }
  console.log(`${String(k).padStart(3)} 第 ${moves.length} 步后  自带 ${own.score}${own.mate ? `（${own.mate} 步杀）` : ""}  Pikafish ${p.score}${p.mate ? `（${p.mate} 步杀）` : ""}${ok ? "" : "  不算"}`);
}
mgr.shutdown();
const kFit = sxx ? sxy / sxx : NaN;
console.log(`\n拟合：自带的分 ≈ Pikafish cp × ${kFit.toFixed(2)}（用了 ${used} 个局面）；最好一步一样 ${same} / ${Math.min(N, positions.length)}`);
console.log("把这个数填进 src/uci.ts 的 PIKA_CP，再跑一次看拟合接近 1。");
