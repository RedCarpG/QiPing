// 性子会不会让她变强或变弱（docs/board-games/f4-design.md §2.6）：同一级的两个「她」对下，一边带性子（web/temper.js，
// 照页面 web/gomoku-play.js 的流程：分析 → temperOf → temperPick → 深一点的分析核一次），一边不带；轮流执先，两局一组共用开局。
// 钟是假的、随机数只由种子和局号定，结果可复现。三种棋：象棋、围棋照页面（xiangqi-play.js、go-play.js 的 likeYou）用位置分析
// 的候选、不再深核；围棋 9 路。
//
//   node bench/temper-sim.mjs [gomoku|xiangqi|go] [--rungs G0,G1,…（默认：五子棋整张梯子；象棋 X0,X4,X8,X12,X13；围棋 Go0,Go3,Go6,Go9,Go12）]
//     [--games 40] [--seed 20261206] [--shard 0/4] [--off] [--drift]
//
// --drift：水平分偏差。带性子的一方改成「你」的位置上，对手是同一级不带性子的她；只用来估：带性子的局里，水平分的输入
//（每手的平均损失、大错率）和不带性子的局差多少，见 docs/adaptive-level.md §13。

// --off：两边都不带（看这套对局本身是不是 50%）。输出一份 JSON：每一级、合起来的 带性子得分（胜 1、和 0.5）、
// 平均损失（每手 min(diff, 35)，剔掉局势已分出胜负的手）、大错率（diff ≥ 35）、换着率、每局情绪切换数、有情绪的局占比。

import { Board, Search, forced, newMemory } from "../web/gomoku-ai.js";
import { Analysis, reviewMove, toPct } from "../web/gomoku-analysis.js";
import { SIZE, WHITE, BLACK, newGame, play } from "../web/gomoku-rules.js";
import { GOMOKU, XIANGQI, GO, adaptiveSearch, rungSearch } from "../web/rungs.js";
import { restraintOf, freshState, gomokuSurface, goSurface, xiangqiSurface, temperOf, temperPick } from "../web/temper.js";
import { Analysis as XqAnalysis, buildPly as xqBuildPly, toPct as xqPct } from "../web/xiangqi-analysis.js";
import { bookMoves } from "../web/xiangqi-book.js";
import { Search as XqSearch, clearTable, newMemory as xqMemory } from "../web/xiangqi-engine.js";
import { BLACK as XQ_BLACK, Game as XqGame, RED } from "../web/xiangqi-rules.js";
import { DeadStones, Search as GoSearch, decide as goDecide, makeRng as goRng, newMemory as goMemory, searchSpec } from "../web/go-engine.js";
import { Analysis as GoAnalysis, buildPly as goBuildPly, startOf, toPct as goPct, tactics as goTactics } from "../web/go-analysis.js";
import { BLACK as GO_BLACK, Game as GoGame, PASS as GO_PASS, WHITE as GO_WHITE } from "../web/go-rules.js";

const arg = (k, d) => {
  const i = process.argv.indexOf(`--${k}`);
  return i > 0 ? process.argv[i + 1] : d;
};
const KIND = ["xiangqi", "go"].includes(process.argv[2]) ? process.argv[2] : "gomoku";
const GAMES = Number(arg("games", 40));
const SEED = Number(arg("seed", 20261206));
const OFF = process.argv.includes("--off");
const DRIFT = process.argv.includes("--drift");
const YOU = Number(arg("you", 0));
const [SH_I, SH_N] = arg("shard", "0/1").split("/").map(Number);
const LADDER = { gomoku: GOMOKU, xiangqi: XIANGQI, go: GO }[KIND];
const DEFAULT_IDS = { gomoku: GOMOKU.map((r) => r.id).join(","), xiangqi: "X0,X4,X8,X12,X13", go: "Go0,Go3,Go6,Go9,Go12" }[KIND];
const ids = arg("rungs", DEFAULT_IDS).split(",");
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
function playGame(rung, rungP, idx, k, tc, off) {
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
    const { level, persona, safeLevel } = adaptiveSearch(color === tc ? rung : rungP);
    const safe = toPct(before.score) >= DECIDED ? before.ranked.filter((x) => toPct(x.score) >= DECIDED).map((x) => x.i) : undefined;
    const res = new Search(g.cells, color, level, { rng, now: fakeClock(), persona, memory: persona ? mem[color] : undefined, safe, safeLevel }).run();
    let m = res.move;
    const isT = color === tc && !off;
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
  out.winner = g.winner || -1;
  out.mood = out.moodMoves > 0;
  return out;
}

// ── 象棋 ─────────────────────────────

const XQ_CLOCK_MS = 1 / 15;
const XQ_OPEN = 4;
const XQ_MAX_PLIES = 300;
const XQ_BLUNDER = 250;
const XQ_ROUNDS = 5;
const xqClock = () => {
  let t = 0;
  return () => (t += XQ_CLOCK_MS);
};
const xqAnalyze = (g) => new XqAnalysis(g, { now: xqClock() }).run();

function playXq(rung, rungP, idx, k, tc, off) {
  clearTable();
  const rng = makeRng(hash(`${SEED}:${rung.id}:${k}`));
  const trng = makeRng(hash(`${SEED}:${rung.id}:${k}:temper`));
  const mem = { [RED]: xqMemory(), [XQ_BLACK]: xqMemory() };
  const g = new XqGame();
  const orng = makeRng(hash(`${SEED}:${rung.id}:open:${k >> 1}`));
  for (let i = 0; i < XQ_OPEN; i++) {
    const legal = g.legalMoves();
    const hits = bookMoves(g.pos).filter((e) => legal.includes(e.move));
    if (!hits.length) break;
    g.play(hits[Math.floor(orng() * hits.length)].move);
  }
  const out = newOut();
  const raws = [];
  const colorAt = (n) => (n % 2 === 0 ? RED : XQ_BLACK);
  let st = freshState();
  let prevMood = "平";
  let nth = 0;
  const r = restraintOf("xiangqi", idx, XIANGQI.length);
  let before = (raws[g.moves.length] = xqAnalyze(g));
  while (!g.over && g.moves.length < XQ_MAX_PLIES) {
    const color = g.turn;
    const n = g.moves.length;
    const { level, persona, safeLevel } = adaptiveSearch(color === tc ? rung : rungP);
    const safe = xqPct(before.score, before.mate) >= DECIDED ? before.best.filter((e) => xqPct(e.score) >= DECIDED).map((e) => e.move) : undefined;
    const legal = g.legalMoves().length;
    const res = new XqSearch(g, level, { rng, now: xqClock(), persona, memory: persona ? mem[color] : undefined, safe, safeLevel }).run();
    let m = res.move;
    if (color === tc && !off) {
      const pcts = [];
      for (let j = Math.max(0, n - 4); j <= n; j++) {
        if (!raws[j]) {
          pcts.length = 0;
          continue;
        }
        pcts.push(xqPct(raws[j].score, Math.abs(raws[j].mate) <= 9 ? raws[j].mate : 0) * (colorAt(j) === tc ? 1 : -1));
      }
      const t = temperOf({ game: "xiangqi", nth, pcts, r }, st);
      st = t.state;
      noteMood(out, t, prevMood);
      prevMood = t.mood;
      const pos = g.pos;
      const tp = temperPick("xiangqi", {
        mood: t.mood,
        s: t.s,
        state: st,
        nth,
        cands: before.best.map((e) => ({ move: e.move, score: e.score })),
        engine: m,
        featsOf: (mv) => xiangqiSurface(pos, mv),
        decisive: (top) => Math.abs(xqPct(top, before.mate)) >= DECIDED,
        rng: trng,
      });
      if (tp.swapped) {
        st = tp.state;
        m = tp.move;
        out.swaps++;
      }
      out.tMoves++;
    }
    if (color === tc) nth++;
    const pos = g.pos.copy();
    if (m < 0 || !g.play(m)) throw new Error("走了不合法的一步");
    const after = g.over ? null : (raws[g.moves.length] = xqAnalyze(g));
    const ply = xqBuildPly({ pos, move: m, by: "her", turn: g.moves.length, before, after, you: color });
    const counted = res.note !== "book" && legal > 1 && ply.loss !== null && Math.floor((n + 1) / 2) + 1 > XQ_ROUNDS && Math.abs(ply.before) < DECIDED;
    if (counted) {
      const side = color === tc ? "t" : "p";
      out.loss[side].push(Math.min(ply.loss, XQ_BLUNDER) / 100);
      if (ply.loss >= XQ_BLUNDER) out.blunders[side]++;
    }
    before = after;
  }
  const rs = g.result;
  out.winner = rs && rs.winner !== null ? rs.winner : -1;
  return finishOut(out);
}

// ── 围棋 ─────────────────────────────

const GO_CLOCK_MS = 1 / 7.5;
const GO_SIZE = 9;
const GO_RESIGN_WR = 0.05;
const GO_RESIGN_RUN = 5;
const GO_OPENING = 2;
const GO_BLUNDER = 20;
const goClock = () => {
  let t = 0;
  return () => (t += GO_CLOCK_MS);
};
function goOpening(seed) {
  const rng = makeRng(seed);
  const box = [];
  for (let y = 2; y <= 6; y++) for (let x = 2; x <= 6; x++) box.push(y * GO_SIZE + x);
  const b = box[Math.floor(rng() * box.length)];
  const rest = box.filter((c) => c !== b);
  return [b, rest[Math.floor(rng() * rest.length)]];
}

function playGo(rung, rungP, idx, k, tc, off) {
  const rng = goRng(hash(`${SEED}:${rung.id}:${k}`));
  const trng = makeRng(hash(`${SEED}:${rung.id}:${k}:temper`));
  const mem = { [GO_BLACK]: goMemory(), [GO_WHITE]: goMemory() };
  const low = { [GO_BLACK]: 0, [GO_WHITE]: 0 };
  const g = new GoGame({ size: GO_SIZE });
  for (const c of goOpening(hash(`${SEED}:${rung.id}:open:${k >> 1}`))) g.play(c);
  const out = newOut();
  const raws = [];
  const movers = [];
  const analyze = (x) => new GoAnalysis(x, { seed: x.moves.length + 1 }).run();
  let st = freshState();
  let prevMood = "平";
  let nth = 0;
  const r = restraintOf("go", idx, GO.length);
  // 开局随机摆的两手：下标 0、1 的局面没有分析，从第一手她走的局面算起
  let before = (raws[g.moves.length] = analyze(g));
  movers[g.moves.length] = g.turn;
  let resigned = null;
  while (!g.over && g.moves.length < GO_SIZE * GO_SIZE * 3) {
    const color = g.turn;
    const n = g.moves.length;
    const safe = goPct(before.winrate) >= DECIDED ? before.top.filter((t) => goPct(t.winrate) >= DECIDED).map((t) => t.cell) : undefined;
    const { level, persona } = rungSearch(color === tc ? rung : rungP);
    const s = new GoSearch(g, { ...searchSpec(level, persona, GO_SIZE), rng, now: goClock(), persona, memory: persona ? mem[color] : undefined, safe });
    while (!s.step(12));
    let m = goDecide(g, s.best);
    low[color] = s.best.winrate < GO_RESIGN_WR ? low[color] + 1 : 0;
    if (low[color] >= GO_RESIGN_RUN) {
      resigned = color;
      break;
    }
    if (color === tc && !off && m >= 0 && !before.over) {
      const pcts = [];
      for (let j = Math.max(0, n - 4); j <= n; j++) {
        if (!raws[j]) {
          pcts.length = 0;
          continue;
        }
        pcts.push(goPct(raws[j].winrate) * (movers[j] === tc ? 1 : -1));
      }
      const t = temperOf({ game: "go", nth, pcts, r }, st);
      st = t.state;
      noteMood(out, t, prevMood);
      prevMood = t.mood;
      const most = Math.max(1, ...before.top.map((x) => x.visits));
      const board = g.board;
      const tp = temperPick("go", {
        mood: t.mood,
        s: t.s,
        state: st,
        nth,
        cands: before.top.filter((x) => x.visits >= most / 10 && x.cell >= 0).map((x) => ({ move: x.cell, score: x.winrate })),
        engine: m,
        featsOf: (c) => goSurface(board, c, color),
        decisive: (best) => best >= 0.95 || best <= 0.05,
        rng: trng,
      });
      if (tp.swapped) {
        st = tp.state;
        m = tp.move;
        out.swaps++;
      }
      out.tMoves++;
    }
    if (color === tc) nth++;
    const tac = goTactics(g, m);
    g.play(m);
    const after = g.over ? null : analyze(g);
    if (after) {
      raws[g.moves.length] = after;
      movers[g.moves.length] = g.turn;
    }
    const ply = goBuildPly({ game: { size: GO_SIZE, turn: color }, cell: m, by: "you", turn: g.moves.length, before, after, you: color, tactic: tac });
    if (g.moves.length - 2 >= GO_OPENING * 2 && m !== GO_PASS && ply.loss !== null && Math.abs(ply.before) < DECIDED) {
      const side = color === tc ? "t" : "p";
      const d = ply.errors.length ? Math.max(ply.loss, GO_BLUNDER) : ply.loss;
      out.loss[side].push(Math.min(d, GO_BLUNDER));
      if (d >= GO_BLUNDER) out.blunders[side]++;
    }
    before = after ?? before;
  }
  if (resigned) out.winner = 3 - resigned;
  else {
    const d = new DeadStones(g, { rng: goRng(7) });
    while (!d.step(1e9));
    const sc = g.score(d.best.dead);
    out.winner = sc.winner === GO_BLACK ? GO_BLACK : sc.winner === GO_WHITE ? GO_WHITE : -1;
  }
  return finishOut(out);
}

function newOut() {
  return { winner: 0, loss: { t: [], p: [] }, blunders: { t: 0, p: 0 }, swaps: 0, tMoves: 0, switches: 0, moodMoves: 0, mood: false };
}
function noteMood(out, t, prevMood) {
  if (t.mood !== prevMood) out.switches++;
  if (t.mood !== "平") out.moodMoves++;
}
function finishOut(out) {
  out.mood = out.moodMoves > 0;
  return out;
}

const rows = [];
const t0 = Date.now();
for (const id of ids) {
  const idx = LADDER.findIndex((x) => x.id === id);
  const rungP = LADDER[Math.max(0, Math.min(LADDER.length - 1, idx + YOU))];
  const rung = LADDER[idx];
  const R = { dScore: [], pOn: [], pOff: [], pBigOn: 0, pBigOff: 0, rung: id, games: 0, score: 0, lossT: [], lossP: [], blT: 0, blP: 0, swaps: 0, tMoves: 0, switches: 0, moodGames: 0 };
  for (let k = SH_I; k < GAMES; k += SH_N) {
    // 带性子的一方：五子棋、围棋执黑（偶数局）或白，象棋执红或黑；winner 在三种棋里都用同一套颜色号
    const tc = KIND === "xiangqi" ? (k % 2 === 0 ? RED : XQ_BLACK) : k % 2 === 0 ? BLACK : WHITE;
    const play = KIND === "xiangqi" ? playXq : KIND === "go" ? playGo : playGame;
    const o = play(rung, rungP, idx, k, tc, OFF);
    if (DRIFT) {
      const o0 = play(rung, rungP, idx, k, tc, true);
      const sc = (x) => (x.winner === tc ? 1 : x.winner === -1 ? 0.5 : 0);
      R.dScore.push(sc(o) - sc(o0));
      R.pOn.push(...o.loss.p);
      R.pOff.push(...o0.loss.p);
      R.pBigOn += o.blunders.p;
      R.pBigOff += o0.blunders.p;
    }
    R.games++;
    R.score += o.winner === tc ? 1 : o.winner === -1 ? 0.5 : 0;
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
const se = (a) => { const m = a.reduce((x, y) => x + y, 0) / Math.max(1, a.length); return Math.sqrt(a.reduce((x, y) => x + (y - m) ** 2, 0) / Math.max(1, a.length - 1) / Math.max(1, a.length)); };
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
  se: pct(Math.sqrt(0.25 / Math.max(1, R.games))),
  ...(DRIFT
    ? {
        drift: pct(avg(R.dScore)),
        driftSe: pct(se(R.dScore)),
        pLossOn: Math.round(avg(R.pOn) * 100) / 100,
        pLossOff: Math.round(avg(R.pOff) * 100) / 100,
        pBigOn: pct(R.pBigOn / Math.max(1, R.pOn.length)),
        pBigOff: pct(R.pBigOff / Math.max(1, R.pOff.length)),
      }
    : {}),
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
  dScore: rows.flatMap((r) => r.dScore),
  pOn: rows.flatMap((r) => r.pOn),
  pOff: rows.flatMap((r) => r.pOff),
  pBigOn: sum((r) => r.pBigOn),
  pBigOff: sum((r) => r.pBigOff),
};
console.log(JSON.stringify({ game: KIND, seed: SEED, off: OFF, shard: `${SH_I}/${SH_N}`, rungs: rows.map(fmt), total: fmt(total), seconds: Math.round((Date.now() - t0) / 1000), raw: rows }, null, 1));
