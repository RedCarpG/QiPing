// 性子会不会让她变强或变弱（docs/board-games/f4-design.md §2.6）：同一级的两个「她」对下，一边带性子（web/temper.js，
// 照页面 web/gomoku-play.js 的流程：分析 → temperOf → temperPick → 深一点的分析核一次），一边不带；轮流执先，两局一组共用开局。
// 钟是假的、随机数只由种子和局号定，结果可复现。只做五子棋（象棋、围棋接入后再加）。
//
//   node bench/temper-sim.mjs [--rungs G0,G1,…（默认整张梯子）] [--games 40] [--seed 20261206] [--shard 0/4] [--off]
//
// --off：两边都不带（看这套对局本身是不是 50%）。输出一份 JSON：每一级、合起来的 带性子得分（胜 1、和 0.5）、
// 平均损失（每手 min(diff, 35)，剔掉局势已分出胜负的手）、大错率（diff ≥ 35）、换着率、每局情绪切换数、有情绪的局占比。

import { Board, Search, forced, newMemory } from "../web/gomoku-ai.js";
import { Analysis, reviewMove, toPct } from "../web/gomoku-analysis.js";
import { SIZE, WHITE, BLACK, newGame, play } from "../web/gomoku-rules.js";
import { GOMOKU, adaptiveSearch } from "../web/rungs.js";
import { restraintOf, freshState, gomokuSurface, temperOf, temperPick } from "../web/temper.js";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const GAMES = Number(arg("games", 40));
const SEED = Number(arg("seed", 20261206));
const OFF = process.argv.includes("--off");
const [SH_I, SH_N] = arg("shard", "0/1").split("/").map(Number);
const ids = arg("rungs", GOMOKU.map((r) => r.id).join(",")).split(",");
const CLOCK_MS = 1.4;
const BLUNDER = 35;
const DECIDED = 90;
const DELTA_G = 3;

const fakeClock = () => {
  let t = 0;
  return () => (t += CLOCK_MS);
};
function makeRng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) h = Math.imul(h ^ str.charCodeAt(i), 16777619);
  return h >>> 0;
}
function openingOf(seed) {
  const rng = makeRng(seed);
  const c = 7 * SIZE + 7;
  const near = [-SIZE - 1, -SIZE, -SIZE + 1, -1, 1, SIZE - 1, SIZE, SIZE + 1].map((d) => c + d);
  const w = near[Math.floor(rng() * near.length)];
  const box = [];
  for (let y = 5; y <= 9; y++) for (let x = 5; x <= 9; x++) if (y * SIZE + x !== c && y * SIZE + x !== w) box.push(y * SIZE + x);
  return [c, w, box[Math.floor(rng() * box.length)]];
}
const analyze = (cells, color) => new Analysis(cells, color, { now: fakeClock() }).run();

/** 一局：带性子的一方执 tc。回 { winner, losses: { t: [], p: [] }, swaps, plies, switches, moods } */
function playGame(rung, idx, k, tc) {
  const rng = makeRng(hash(`${SEED}:${rung.id}:${k}`));
  const g = newGame();
  const mem = { [BLACK]: newMemory(), [WHITE]: newMemory() };
  const raws = []; // 第 n 个局面（下了 n 手以后）的分析，轮到谁就是谁的视角
  const colorAt = (n) => (n % 2 === 0 ? BLACK : WHITE);
  for (const m of openingOf(hash(`${SEED}:${rung.id}:open:${k >> 1}`))) {
    raws[g.moves.length] = analyze(g.cells, g.turn);
    play(g, m % SIZE, Math.floor(m / SIZE));
  }
  const out = { winner: 0, loss: { t: [], p: [] }, blunders: { t: 0, p: 0 }, swaps: 0, tMoves: 0, switches: 0, moodMoves: 0, mood: false };
  let st = freshState();
  let prevMood = "平";
  let nth = 0;
  const r = restraintOf("gomoku", idx, GOMOKU.length);
  while (!g.over) {
    const color = g.turn;
    const n = g.moves.length;
    const before = (raws[n] = analyze(g.cells, color));
    const { level, persona, safeLevel } = adaptiveSearch(rung);
    const safe = toPct(before.score) >= DECIDED ? before.ranked.filter((x) => toPct(x.score) >= DECIDED).map((x) => x.i) : undefined;
    const res = new Search(g.cells, color, level, { rng, now: fakeClock(), persona, memory: persona ? mem[color] : undefined, safe, safeLevel }).run();
    let m = res.move;
    const isT = color === tc && !OFF;
    if (isT) {
      const pcts = [];
      for (let j = Math.max(0, n - 5); j <= n; j++) pcts.push(toPct(raws[j].score) * (colorAt(j) === tc ? 1 : -1));
      const t = temperOf({ game: "gomoku", nth, pcts, r }, st);
      st = t.state;
      if (process.argv.includes("--trace") && k < 2) process.stderr.write(`${rung.id}#${k} n${n} ${t.mood} s=${t.s.toFixed(2)} i=${t.impulse.toFixed(2)} pcts=${pcts.map(Math.round)}
`);
      if (t.mood !== prevMood) out.switches++;
      if (t.mood !== "平") out.moodMoves++;
      prevMood = t.mood;
      const tp = temperPick("gomoku", {
        mood: t.mood,
        s: t.s,
        state: st,
        nth,
        cands: before.ranked.map((x) => ({ move: x.i, score: toPct(x.score) })),
        engine: m,
        featsOf: (c) => gomokuSurface(g.cells, color, c),
        decisive: (top) => Math.abs(top) >= DECIDED,
        rng,
      });
      if (tp.swapped) {
        const deep = new Analysis(g.cells.slice(), color, { depth: 5, include: tp.move, budgetMs: 600, now: fakeClock() }).run();
        const sc = (c) => deep.ranked.find((x) => x.i === c);
        const a = sc(tp.move);
        const b = sc(m) ?? deep.ranked[0];
        if (a && b && toPct(b.score) - toPct(a.score) <= DELTA_G) {
          st = tp.state;
          m = tp.move;
          out.swaps++;
        }
      }
      out.tMoves++;
    }
    if (color === tc) nth++;
    play(g, m % SIZE, Math.floor(m / SIZE));
    const after = g.over ? { score: g.winner === color ? -1e9 : 0, ranked: [] } : analyze(g.cells, g.turn);
    if (toPct(before.score) > -DECIDED && toPct(before.score) < DECIDED) {
      const d = reviewMove(before, after, m).diff;
      const side = color === tc ? "t" : "p";
      out.loss[side].push(Math.min(d, BLUNDER));
      if (d >= BLUNDER) out.blunders[side]++;
    }
  }
  out.winner = g.winner;
  out.mood = out.moodMoves > 0;
  return out;
}

const rows = [];
const t0 = Date.now();
for (const id of ids) {
  const idx = GOMOKU.findIndex((x) => x.id === id);
  const rung = GOMOKU[idx];
  const R = { rung: id, games: 0, score: 0, lossT: [], lossP: [], blT: 0, blP: 0, swaps: 0, tMoves: 0, switches: 0, moodGames: 0 };
  for (let k = SH_I; k < GAMES; k += SH_N) {
    const tc = k % 2 === 0 ? BLACK : WHITE;
    const o = playGame(rung, idx, k, tc);
    R.games++;
    R.score += o.winner === tc ? 1 : o.winner === 0 ? 0.5 : 0;
    R.lossT.push(...o.loss.t);
    R.lossP.push(...o.loss.p);
    R.blT += o.blunders.t;
    R.blP += o.blunders.p;
    R.swaps += o.swaps;
    R.tMoves += o.tMoves;
    R.switches += o.switches;
    R.moodGames += o.mood ? 1 : 0;
  }
  rows.push(R);
  process.stderr.write(`${id} ${R.games} 局 ${Math.round((Date.now() - t0) / 1000)} 秒\n`);
}
const avg = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
const pct = (x) => Math.round(x * 1000) / 10;
const sum = (f) => rows.reduce((s, r) => s + f(r), 0);
const fmt = (R) => ({
  rung: R.rung,
  games: R.games,
  temperScore: pct(R.score / R.games),
  lossT: Math.round(avg(R.lossT) * 100) / 100,
  lossP: Math.round(avg(R.lossP) * 100) / 100,
  bigT: pct(R.blT / Math.max(1, R.lossT.length)),
  bigP: pct(R.blP / Math.max(1, R.lossP.length)),
  swapRate: pct(R.swaps / Math.max(1, R.tMoves)),
  swapsPerGame: Math.round((R.swaps / R.games) * 10) / 10,
  switchesPerGame: Math.round((R.switches / R.games) * 10) / 10,
  moodGames: pct(R.moodGames / R.games),
});
const total = {
  rung: "合起来",
  games: sum((r) => r.games),
  score: sum((r) => r.score),
  lossT: rows.flatMap((r) => r.lossT),
  lossP: rows.flatMap((r) => r.lossP),
  blT: sum((r) => r.blT),
  blP: sum((r) => r.blP),
  swaps: sum((r) => r.swaps),
  tMoves: sum((r) => r.tMoves),
  switches: sum((r) => r.switches),
  moodGames: sum((r) => r.moodGames),
};
console.log(JSON.stringify({ seed: SEED, off: OFF, shard: `${SH_I}/${SH_N}`, rungs: rows.map(fmt), total: fmt(total), seconds: Math.round((Date.now() - t0) / 1000), raw: rows }, null, 1));
