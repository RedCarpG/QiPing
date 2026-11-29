// 棋风学你会不会让她变弱（docs/board-games/bond.md §3.3 验收：开了学你 vs 没开，胜率 50% ± 5%）。
// 两边都是她（同一档、同一个引擎），一边每一手都照「你的样子」在差不多好的几步里挑（镜子局那样 100%），一边照常；轮流执先。
// 「你的样子」拿一组固定的「手下留情」自对弈当你的棋。钟是假的（一次加 1），结果可复现。也报两边的「像你」分（每一手平均）。
// 用法：node bench/mimic-sim.mjs [gomoku|xiangqi] [盘数，默认 100]

import { DELTA, gomokuFeatures, likeness, pickLike, profileOf, xiangqiFeatures } from "../web/mimic.js";
import { Search as GSearch } from "../web/gomoku-ai.js";
import { Analysis as GAnalysis, threats, toPct as gPct } from "../web/gomoku-analysis.js";
import { newGame, play } from "../web/gomoku-rules.js";
import { Search as XSearch } from "../web/xiangqi-engine.js";
import { Analysis as XAnalysis, toPct as xPct } from "../web/xiangqi-analysis.js";
import { Game as XGame } from "../web/xiangqi-rules.js";

const kind = process.argv[2] === "xiangqi" ? "xiangqi" : "gomoku";
const N = Number(process.argv[3]) || 100;
/** --off：两边都不学（看这套对局本身是不是 50%）。--delta <n>：换一个 Δ 试。 */
const OFF = process.argv.includes("--off");
/** --calm：只在平静的局面换（盘上没有活三、冲四，局势在 ±30 以内）。 */
const CALM = process.argv.includes("--calm");
/** --dry：照样算分析、挑，但不换（看分析本身有没有副作用）。 */
const DRY = process.argv.includes("--dry");
/** --verify <层数>：换之前再用更深的分析（根上带上那一步）核一次：还在 Δ 以内才换。 */
const vi = process.argv.indexOf("--verify");
const VERIFY = vi > 0 ? Number(process.argv[vi + 1]) : 0;
const di = process.argv.indexOf("--delta");
if (di > 0) DELTA[kind] = Number(process.argv[di + 1]);
const clock = () => {
  let t = 0;
  return () => (t += 1);
};
const rng = (seed) => () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;

function gomokuGame(seed, mimicColor, profile, opening) {
  const g = newGame();
  const r = rng(seed);
  for (const c of opening) play(g, c % 15, Math.floor(c / 15));
  const like = { 1: [], 2: [] };
  let changed = 0;
  while (!g.over && g.moves.length < 120) {
    const color = g.turn;
    const nth = Math.floor(g.moves.length / 2);
    const best = new GSearch(g.cells, color, "normal", { rng: r, now: clock(), budgetMs: 1500 }).run();
    let move = best.move;
    if (color === mimicColor && !OFF) {
      const res = new GAnalysis(g.cells, color, { now: clock(), budgetMs: 1e9, depth: 3 }).run();
      const pick = pickLike({
        cands: res.ranked.map((x) => ({ move: x.i, score: gPct(x.score) })),
        engine: move,
        delta: DELTA.gomoku,
        profile,
        featsOf: (c) => gomokuFeatures(g.cells, color, c, nth),
        decisive: (t) => Math.abs(t) >= (CALM ? 30 : 90) || (CALM && threats(g.cells).length > 0),
      });
      if (pick.mimic && VERIFY) {
        const deep = new GAnalysis(g.cells, color, { now: clock(), budgetMs: 1e9, depth: VERIFY, include: pick.move }).run();
        const sc = (i) => deep.ranked.find((x) => x.i === i);
        const a = sc(pick.move);
        const b = sc(move) ?? deep.ranked[0];
        if (!a || !b || gPct(b.score) - gPct(a.score) > DELTA.gomoku) pick.mimic = false;
      }
      if (pick.mimic) changed++;
      if (!DRY && pick.mimic) move = pick.move;
    }
    like[color].push(likeness(profile, gomokuFeatures(g.cells, color, move, nth)));
    play(g, move % 15, Math.floor(move / 15));
  }
  return { winner: g.winner, like, changed, moves: g.moves.length };
}

function xiangqiGame(seed, mimicColor, profile) {
  const g = new XGame();
  const r = rng(seed);
  const like = { 0: [], 1: [] };
  let changed = 0;
  while (!g.over && g.moves.length < 160) {
    const color = g.turn;
    const nth = Math.floor(g.moves.length / 2);
    const best = new XSearch(g, "normal", { now: clock(), rng: r, maxDepth: 3, book: g.moves.length < 2 }).run();
    let move = best.move;
    if (move < 0) break;
    if (color === mimicColor && !OFF) {
      const raw = new XAnalysis(g, { now: clock(), budgetMs: 1e9, maxDepth: 3 }).run();
      const pos = g.pos;
      const pick = pickLike({ cands: raw.best, engine: move, delta: DELTA.xiangqi, profile, featsOf: (m) => xiangqiFeatures(pos, m, nth), decisive: (t) => Math.abs(xPct(t)) >= 90 });
      if (pick.mimic) changed++;
      move = pick.move;
    }
    like[color].push(likeness(profile, xiangqiFeatures(g.pos, move, nth)));
    g.play(move);
  }
  const res = g.result;
  return { winner: res?.winner ?? null, like, changed, moves: g.moves.length };
}

// 「你」：几盘手下留情的自对弈
function youGames() {
  const out = [];
  for (let s = 0; s < 6; s++) {
    if (kind === "gomoku") {
      const g = newGame();
      const r = rng(900 + s);
      play(g, 7, 7);
      while (!g.over && g.moves.length < 30) {
        const b = new GSearch(g.cells, g.turn, "easy", { rng: r, now: clock(), budgetMs: 300 }).run();
        play(g, b.move % 15, Math.floor(b.move / 15));
      }
      out.push({ you: "black", moves: [...g.moves] });
    } else {
      const g = new XGame();
      const r = rng(900 + s);
      while (!g.over && g.moves.length < 40) {
        const b = new XSearch(g, "easy", { now: clock(), rng: r, maxDepth: 2 }).run();
        if (b.move < 0) break;
        g.play(b.move);
      }
      out.push({ you: "red", moves: [...g.moves] });
    }
  }
  return out;
}

const profile = profileOf(kind, youGames());
const openings = [];
for (let s = 0; s < N; s++) {
  // 五子棋：前三手按种子摆一摆（天元附近），两盘一组换先
  const dx = (s * 7) % 5 - 2;
  const dy = (s * 3) % 5 - 2;
  openings.push([112, 112 + dx + 15 * dy === 112 ? 113 : 112 + dx + 15 * dy, 112 - dy + 15 * dx === 112 || 112 - dy + 15 * dx === 112 + dx + 15 * dy ? 96 : 112 - dy + 15 * dx]);
}
let mimicWins = 0;
let plainWins = 0;
let draws = 0;
let changed = 0;
let moves = 0;
const likeM = [];
const likeP = [];
const t0 = Date.now();
for (let k = 0; k < N; k++) {
  const pair = Math.floor(k / 2);
  // 五子棋黑先：k 是偶数时学你的一方执黑；象棋红先同理
  const mimicColor = kind === "gomoku" ? (k % 2 === 0 ? 1 : 2) : k % 2 === 0 ? 0 : 1;
  const r = kind === "gomoku" ? gomokuGame(1000 + pair, mimicColor, profile, openings[pair]) : xiangqiGame(1000 + pair, mimicColor, profile);
  if (r.winner === null || r.winner === 0) draws++;
  else if (r.winner === mimicColor) mimicWins++;
  else plainWins++;
  changed += r.changed;
  moves += r.moves;
  const other = kind === "gomoku" ? 3 - mimicColor : 1 - mimicColor;
  likeM.push(...r.like[mimicColor]);
  likeP.push(...r.like[other]);
  if ((k + 1) % 10 === 0) process.stderr.write(`${k + 1}/${N} 盘 ${Math.round((Date.now() - t0) / 1000)} 秒\n`);
}
const avg = (a) => a.reduce((s, x) => s + x, 0) / Math.max(1, a.length);
const score = (mimicWins + draws / 2) / N;
console.log(
  JSON.stringify(
    {
      kind,
      games: N,
      mimicWins,
      plainWins,
      draws,
      mimicScore: Math.round(score * 1000) / 10,
      changedPerGame: Math.round((changed / N) * 10) / 10,
      movesPerGame: Math.round(moves / N),
      likeMimic: Math.round(avg(likeM) * 1000) / 1000,
      likePlain: Math.round(avg(likeP) * 1000) / 1000,
      seconds: Math.round((Date.now() - t0) / 1000),
    },
    null,
    1,
  ),
);
