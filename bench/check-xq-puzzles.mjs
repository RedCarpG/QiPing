// 象棋题库全量复查（docs/board-games/journey-design.md §4.3「CI 抽 10%，全量放在手动跑的」）：三份题库每一道重新证一遍。
//   杀题：连将杀里证（N 步杀、不是更少、第一步唯一）+ 放开到所有着再证一遍；
//   守题：2 回合内没有强制杀（全宽）、引擎守得住 N 回合、「第一步有几成会很快被杀」对得上；
//   局：她的引擎估值红占优、5 步内没有现成的杀、你的引擎 30 步内赢得下来（和生成时同一份做法）。
// 单测（test/xiangqi-puzzles.test.ts）只抽「一定查」的 + 10%。
//
//   node bench/check-xq-puzzles.mjs [--only mate,hold,play]

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { checkMate } from "../web/solvers/xiangqi.js";
import { checkHold } from "../web/solvers/xiangqi-hold.js";
import { checkPlay } from "../web/solvers/xiangqi-play.js";

const here = dirname(fileURLToPath(import.meta.url));
const i = process.argv.indexOf("--only");
const ONLY = (i > 0 ? process.argv[i + 1] : "mate,hold,play").split(",");
const load = (name) => JSON.parse(readFileSync(join(here, "..", "web", "puzzles", name), "utf8"));

let bad = 0;
const t0 = Date.now();
function each(name, list, check) {
  const t = Date.now();
  let ok = 0;
  for (const p of list) {
    const r = check(p);
    if (r.ok) ok++;
    else {
      bad++;
      console.log(`  ${p.id} 不过：${r.why}`);
    }
  }
  console.log(`${name}：${ok} / ${list.length} 过（${Math.round((Date.now() - t) / 1000)} 秒）`);
}
if (ONLY.includes("mate"))
  each("杀题", load("xiangqi-mate.json"), (p) => {
    const a = checkMate(p, { mode: "checks", nodeLimit: 3_000_000 });
    if (!a.ok) return a;
    return checkMate(p, { mode: "full", nodeLimit: 3_000_000 });
  });
if (ONLY.includes("hold")) each("守题", load("xiangqi-hold.json"), (p) => checkHold(p));
if (ONLY.includes("play")) each("局", load("xiangqi-play.json"), (p) => checkPlay(p));
console.log(`一共 ${Math.round((Date.now() - t0) / 1000)} 秒；${bad ? `${bad} 道不过` : "全过"}`);
process.exit(bad ? 1 : 0);
