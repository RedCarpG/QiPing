// 五子棋题库生成（docs/board-games/journey-design.md §4.3，R1）：自带引擎三档互下（固定种子、假的时钟，所以每次跑出来一样），
// 每一手看该下的一方有没有「每手都逼」的胜法（先冲四 VCF，再冲四活三 VCT），有就截下来当候选，再用求解器证：
// N 手内能赢、N − 1 手内不行、第一手唯一；冲四题再看放开活三也快不了。过了的按难度分档，写进 web/puzzles/gomoku-win.json（每题一行）。
//
//   node bench/gen-puzzles.mjs [--games 400] [--out web/puzzles/gomoku-win.json] [--check]
//   --check：不生成，只把现有题库每一道重新证一遍（CI 的抽查在单测里，这个是全量）。

import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { BLACK, EMPTY, SIZE, WHITE, newGame, play } from "../web/gomoku-rules.js";
import { Search } from "../web/gomoku-ai.js";
import { PAGE_NODES } from "../web/gomoku-puzzle.js";
import { Solver, levelOf, mainLine, nameOf, solverOf, verify } from "../web/solvers/gomoku.js";

const here = dirname(fileURLToPath(import.meta.url));
const arg = (name, dflt) => {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : dflt;
};
const OUT = resolve(join(here, ".."), arg("--out", "web/puzzles/gomoku-win.json"));
const GAMES = Number(arg("--games", 400));
/** 生成时证一题的节点上限（大的）；页面里再证的上限是 web/gomoku-puzzle.js 的 PAGE_NODES（≈ 200 ms 以内，生成时就只留这以内的）。 */
const GEN_NODES = 400_000;
const MAX_VCF = 9;
const MAX_VCT = 5;
/** 一盘最多截几题（同一盘接下来的局面往往是同一路杀，挑不同手数的）。 */
const PER_GAME = 3;

function rngOf(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ── 八种对称：同一个局面转一转、翻一翻只留一份 ──

const SYM = [
  (x, y) => [x, y],
  (x, y) => [SIZE - 1 - x, y],
  (x, y) => [x, SIZE - 1 - y],
  (x, y) => [SIZE - 1 - x, SIZE - 1 - y],
  (x, y) => [y, x],
  (x, y) => [SIZE - 1 - y, x],
  (x, y) => [y, SIZE - 1 - x],
  (x, y) => [SIZE - 1 - y, SIZE - 1 - x],
];
function canonical(cells, turn) {
  let best = null;
  for (const f of SYM) {
    const out = new Array(SIZE * SIZE);
    for (let i = 0; i < SIZE * SIZE; i++) {
      const [x, y] = f(i % SIZE, Math.floor(i / SIZE));
      out[y * SIZE + x] = cells[i];
    }
    const s = turn + out.join("");
    if (best === null || s < best) best = s;
  }
  return best;
}

const stonesOf = (cells, color) => {
  const out = [];
  for (let i = 0; i < cells.length; i++) if (cells[i] === color) out.push(nameOf(i));
  return out.join(" ");
};

/** 一个局面：该 color 下，有没有题。回题（还没编号）或者 null。 */
function mine(cells, color) {
  const turn = color === BLACK ? "b" : "w";
  const base = { b: stonesOf(cells, BLACK), w: stonesOf(cells, WHITE), turn };
  // 先看有没有「每手都逼」的胜法：快筛（小上限）
  const quick = new Solver(cells, color, { mode: "vcf", nodeLimit: 20_000 });
  if (quick.fivePoints(color).length || quick.fivePoints(quick.def).length) return null;
  if (quick.doubles(color, true).length) return null;
  // 冲四最少几手；放开活三最少几手（比冲四快才算活三题，不然是冲四题——这样冲四题放开活三也快不了）
  const vcf = quick.distance(MAX_VCF);
  if (vcf === undefined) return null;
  const vt = new Solver(cells, color, { mode: "vct", nodeLimit: 60_000 });
  const vct = vt.distance(Math.min(MAX_VCT, typeof vcf === "number" ? vcf - 1 : MAX_VCT));
  if (vct === undefined) return null;
  let kind;
  let n;
  if (typeof vct === "number") {
    kind = "vct";
    n = vct;
  } else if (typeof vcf === "number") {
    kind = "vcf";
    n = vcf;
  } else return null;
  if (n < 3) return null;
  const p = { ...base, kind, n };
  const v = verify(p, { nodeLimit: GEN_NODES });
  if (!v.ok) return null;
  p.first = v.first;
  // 页面里再证：新的求解器、节点要在 PAGE_NODES 以内
  const page = verify(p, { nodeLimit: PAGE_NODES });
  if (!page.ok) return null;
  const s = solverOf(p, { nodeLimit: GEN_NODES });
  const line = mainLine(p, s);
  if (!line || line[0] !== cellOfName(p.first)) return null;
  // 她面对活三时有几种有用的应（主线上的平均），给难度用
  const spread = spreadOf(p, line);
  return { ...p, line: line.map(nameOf).join(" "), level: levelOf({ n, kind, spread }), spread: Math.round(spread * 10) / 10, nodes: page.nodes };
}

const cellOfName = (name) => {
  const x = name.charCodeAt(0) - 65;
  const y = SIZE - Number(name.slice(1));
  return y * SIZE + x;
};

function spreadOf(p, line) {
  const s = solverOf(p, { nodeLimit: GEN_NODES });
  let sum = 0;
  let k = 0;
  const played = [];
  for (let j = 0; j < line.length - 1; j += 2) {
    s.put(line[j], s.att);
    played.push(line[j]);
    const r = s.replies();
    if (s.fivePoints(s.att).length === 0) {
      sum += r.length;
      k++;
    }
    if (line[j + 1] === undefined) break;
    s.put(line[j + 1], s.def);
    played.push(line[j + 1]);
  }
  return k ? sum / k : 1;
}

// ── 自对弈 ──

const LEVELS = ["easy", "normal", "hard"];
function selfPlay(seed, onPosition) {
  const rng = rngOf(seed * 7919 + 1);
  const g = newGame();
  let t = 0;
  const now = () => (t += 1);
  // 开头两三手随机放在天元附近（不然局面都一样）
  const opening = 1 + Math.floor(rng() * 3);
  for (let k = 0; k < opening; k++) {
    for (let tries = 0; tries < 50; tries++) {
      const x = 5 + Math.floor(rng() * 5);
      const y = 5 + Math.floor(rng() * 5);
      if (play(g, x, y)) break;
    }
  }
  const lv = [LEVELS[seed % 3], LEVELS[Math.floor(seed / 3) % 3]];
  while (!g.over && g.moves.length < 120) {
    if (g.moves.length >= 8 && onPosition(g.cells, g.turn) === "stop") return;
    const s = new Search(g.cells, g.turn, lv[g.turn === BLACK ? 0 : 1], { rng, now, budgetMs: 60 });
    const best = s.run();
    if (best.move === null) break;
    play(g, best.move % SIZE, Math.floor(best.move / SIZE));
  }
}

function generate() {
  const seen = new Set();
  const out = [];
  const t0 = Date.now();
  for (let seed = 1; seed <= GAMES; seed++) {
    let got = 0;
    const ns = new Set();
    selfPlay(seed, (cells, color) => {
      const key = canonical(cells, color);
      if (seen.has(key)) return;
      const p = mine(cells, color);
      if (!p) return;
      seen.add(key);
      // 同一盘挑不同手数的（同一路杀接着下去手数只会越来越少）
      if (ns.has(`${p.kind}${p.n}`)) return;
      ns.add(`${p.kind}${p.n}`);
      out.push({ ...p, seed });
      if (++got >= PER_GAME) return "stop";
    });
    if (seed % 20 === 0) console.error(`${seed} 盘，${out.length} 题，${Math.round((Date.now() - t0) / 1000)} 秒`);
  }
  // 编号：按难度、手数排
  out.sort((a, b) => a.level - b.level || a.n - b.n || (a.kind < b.kind ? -1 : a.kind > b.kind ? 1 : 0) || a.seed - b.seed);
  return out.map((p, k) => ({ id: `w${String(k + 1).padStart(3, "0")}`, ...p }));
}

/** 每题一行的 JSON（git 里好看差异）。 */
export function writeBank(file, list) {
  const keys = ["id", "level", "kind", "n", "turn", "b", "w", "first", "line", "spread", "nodes", "seed"];
  const lines = list.map((p) => "  " + JSON.stringify(Object.fromEntries(keys.filter((k) => p[k] !== undefined).map((k) => [k, p[k]]))));
  writeFileSync(file, `[\n${lines.join(",\n")}\n]\n`);
}

export function table(list) {
  const rows = new Map();
  for (const p of list) {
    const k = `${p.kind}:${p.n}`;
    rows.set(k, (rows.get(k) ?? 0) + 1);
  }
  return rows;
}

if (process.argv.includes("--check")) {
  const list = JSON.parse(readFileSync(OUT, "utf8"));
  let bad = 0;
  for (const p of list) {
    const v = verify(p, { nodeLimit: GEN_NODES });
    if (!v.ok) {
      bad++;
      console.log("✗", p.id, v.problems.join("；"));
    }
  }
  console.log(`${list.length} 题，${bad ? `${bad} 题不对` : "都过了"}`);
  process.exit(bad ? 1 : 0);
} else if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const list = generate();
  writeBank(OUT, list);
  console.log(`写了 ${list.length} 题 → ${OUT}`);
  const levels = [1, 2, 3, 4, 5].map((l) => list.filter((p) => p.level === l).length);
  console.log("难度 1–5：", levels.join(" / "));
  for (const [k, v] of [...table(list)].sort()) console.log(k, v);
  void EMPTY;
}
