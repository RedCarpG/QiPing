// 围棋死活题库全量复查（docs/board-games/journey-design.md §4.3「CI 抽 10%，全量放在手动跑的」）：web/puzzles/go-life.json 每一道重新证一遍——
// 净杀 / 净活、第一手唯一、不下不算定、深度正好是 N、劫的第一手对得上、照主线做得完（web/solvers/go.js 的 checkGoPuzzle）。
// 单测（test/go-puzzles.test.ts）只抽「一定查」的 + 10%。
//
//   node bench/check-go-puzzles.mjs

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GoPuzzleRun, checkGoPuzzle, mainLine } from "../web/solvers/go.js";

const here = dirname(fileURLToPath(import.meta.url));
const list = JSON.parse(readFileSync(join(here, "..", "web", "puzzles", "go-life.json"), "utf8"));
const t0 = Date.now();
let ok = 0;
let slow = { id: "", ms: 0 };
let worst = { id: "", ms: 0 };
const moves = [];
for (const p of list) {
  const t = Date.now();
  const r = checkGoPuzzle(p);
  const ms = Date.now() - t;
  if (ms > slow.ms) slow = { id: p.id, ms };
  if (r.ok) ok++;
  else console.log(`  ${p.id} 不过：${r.why}`);
  // 页面里一手一手核（新的求解器，和页面一样）：每一手要多久
  const line = mainLine(p) ?? [];
  const run = new GoPuzzleRun(p, { nodeLimit: 600_000 });
  for (let k = 0; k < line.length; k += 2) {
    const t1 = performance.now();
    run.play(line[k]);
    const m = performance.now() - t1;
    moves.push(m);
    if (m > worst.ms) worst = { id: p.id, ms: m };
  }
}
moves.sort((a, b) => a - b);
console.log(`页面里核一手：中位 ${moves[Math.floor(moves.length / 2)].toFixed(1)} 毫秒、九成 ${moves[Math.floor(moves.length * 0.9)].toFixed(1)}、最慢 ${worst.ms.toFixed(0)}（${worst.id}）`);
console.log(`死活题：${ok} / ${list.length} 过（${Math.round((Date.now() - t0) / 1000)} 秒；最慢 ${slow.id} ${slow.ms} 毫秒）`);
process.exit(ok === list.length ? 0 : 1);
