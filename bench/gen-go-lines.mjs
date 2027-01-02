// 给围棋死活题库（web/puzzles/go-life.json）每道题补上主线 line（格子号，你、她轮着，−1 她脱先）：「残局」里的演示照它摆。
// 求解器在页面的节点上限（GO_NODES）里走不完主线的题不写 line，「残局」就不出那一道（src/puzzle.ts）；游历不看这一项。
// 用法：node bench/gen-go-lines.mjs（重做了题库 gen-go-puzzles.mjs 以后再跑一次）；--check 只比对，不写。
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { GO_NODES } from "../web/journey/go-level.js";
import { GoPuzzleRun, mainLine } from "../web/solvers/go.js";

const FILE = join(dirname(fileURLToPath(import.meta.url)), "..", "web", "puzzles", "go-life.json");
const old = readFileSync(FILE, "utf8");
const list = JSON.parse(old);
const none = [];
for (const p of list) {
  delete p.line;
  const line = mainLine(p, GO_NODES);
  const run = new GoPuzzleRun(p, { nodeLimit: GO_NODES });
  for (let k = 0; line && k < line.length && !run.done; k += 2) if (!run.play(line[k]).ok) break;
  if (line && run.done) p.line = line;
  else none.push(p.id);
}
const text = `[\n${list.map((p) => JSON.stringify(p)).join(",\n")}\n]\n`;
console.log(`${list.length} 道，${none.length} 道没有主线：${none.join("、") || "无"}`);
if (process.argv.includes("--check")) process.exitCode = text === old ? 0 : 1;
else writeFileSync(FILE, text);
