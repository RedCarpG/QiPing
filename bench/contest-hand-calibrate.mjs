// 争一手第二步「亲手下」（docs/board-games/gufeng-refs.md §4）算你有理的线怎么定（web/contest.js 的 HAND_OK）。
// 拿 ladder.mjs play --deep 1 下出来的局，挑浅分析标了大错、第一步深算也没翻案的那些手（亲手下只在这种手上出），对每一手下两条线：
//   该走的：那个局面里深算最好的那一手，然后两边都用「全力以赴」往下走 HAND 手（她先），到头深算一遍；
//   你的：  你原来那一手，然后一样往下走、到头深算。
// 到头的局势和「该走的」（第一步深算的最好那一手的局势）比，差多少（gap）。「该走的」那条线的 gap 是这把尺子自己的晃动
// （走对了、往下也下得好，到头深算还是会差这么多）：线定在它的大头上，走对了的基本都算有理；再看你那条线在这条线下有几手会被算有理
// （深算以为亏、其实下得下去的）。「你」用全力以赴模拟会下的人；真人下不到这么好，算有理的只会更少。
// 不用打包，假的钟（和 ladder.mjs、contest-calibrate.mjs 一样），结果在哪台机器上都一样。CI 不跑。
//
//   node bench/contest-hand-calibrate.mjs gomoku gm.jsonl [--max 60]
//   node bench/contest-hand-calibrate.mjs xiangqi xq.jsonl [xq2.jsonl …] [--max 40]

import { readFileSync } from "node:fs";
import { CONTEST, HAND, HAND_OK, contestVerdict, gomokuHandEval, handEnd, xqContestAnalysis, xqCp } from "../web/contest.js";
import { Search } from "../web/gomoku-ai.js";
import { Analysis as GmAnalysis, toPct as gmPct } from "../web/gomoku-analysis.js";
import { BLACK, SIZE, WHITE, newGame, play } from "../web/gomoku-rules.js";
import { buildPly } from "../web/xiangqi-analysis.js";
import { Search as XqSearch } from "../web/xiangqi-engine.js";
import { Game as XqGame, START_FEN } from "../web/xiangqi-rules.js";

const argv = process.argv.slice(2);
const game = argv[0];
const maxAt = argv.indexOf("--max");
const files = argv.slice(1).filter((a, i) => !a.startsWith("--") && argv[i] !== "--max");
if (!files.length || (game !== "gomoku" && game !== "xiangqi")) throw new Error("用法见文件开头");
const MAX = maxAt >= 0 ? Number(argv[maxAt + 1]) : game === "gomoku" ? 60 : 40;
const clock = (ms) => {
  let t = 0;
  return () => (t += ms);
};
const GM_MS = 1.4;
const XQ_MS = 1 / 15;
const recs = files.flatMap((f) => readFileSync(f, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)));

// 挑手：和 contest-calibrate.mjs 一样
const picks = [];
for (const r of recs) {
  const offset = r.moves.length - r.plies.length;
  r.plies.forEach((p, j) => {
    const turn = offset + j + 1;
    if (game === "gomoku" && p.d >= 25 && !p.f && Math.abs(p.b) < 90) picks.push({ moves: r.moves, turn });
    if (game === "xiangqi" && p.l !== null && p.l >= 150 && !p.f && !p.bk && Math.abs(p.b) < 100) picks.push({ moves: r.moves, turn });
  });
}
console.log(`${recs.length} 局，浅分析标大错的 ${picks.length} 手，最多算 ${MAX} 手没翻案的`);

// ── 五子棋 ──
function gmCells(moves) {
  const g = newGame();
  for (const c of moves) play(g, c % SIZE, Math.floor(c / SIZE));
  return g;
}
/** 第一步的深算（和 GomokuContest 同一个配置）：best（最好那一手的局势，你看）、bestMove、loss。 */
function gmDeep(x) {
  const g = gmCells(x.moves.slice(0, x.turn - 1));
  const move = x.moves[x.turn - 1];
  const c = CONTEST.gomoku;
  const a = new GmAnalysis(g.cells, g.turn, { depth: c.depth, top: c.top, vcf: c.vcf, budgetMs: c.budgetMs, include: move, now: clock(GM_MS) }).run();
  const ranked = a?.ranked ?? [];
  if (!ranked.length) return null;
  const best = gmPct(ranked[0].score);
  const hit = ranked.find((r) => r.i === move);
  return { best, bestMove: ranked[0].i, loss: hit ? Math.max(0, Math.min(200, best - gmPct(hit.score))) : null };
}
/** 从 start（着法）往下两边全力以赴走 n 手，到头深算：回到头的局势（you 那一方看）、谁赢了。 */
function gmPlayOut(start, you, n, seed) {
  const g = gmCells(start);
  let k = 0;
  while (!g.over && k < n) {
    const res = new Search(g.cells, g.turn, "hard", { rng: rng(seed + k), now: clock(GM_MS) }).run();
    play(g, res.move % SIZE, Math.floor(res.move / SIZE));
    k++;
  }
  if (g.over) return { end: null, winner: g.winner === you ? "you" : g.winner ? "her" : null };
  const raw = runAll(gomokuHandEval(g.moves, { now: clock(GM_MS) }));
  return { end: handEnd("gomoku", raw, g.turn === you), winner: null };
}

// ── 象棋 ──
function xqAt(moves) {
  const g = new XqGame({ fen: START_FEN });
  for (const m of moves) g.play(m);
  return g;
}
function xqDeep(x) {
  const g = xqAt(x.moves.slice(0, x.turn - 1));
  const pos = g.pos.copy();
  const move = x.moves[x.turn - 1];
  const before = xqContestAnalysis({ startFen: START_FEN, moves: x.moves.slice(0, x.turn - 1), legalMoves: () => pos.legalMoves() }, { exact: move, now: clock(XQ_MS) }).run();
  const after = pos.copy();
  after.make(move);
  const over = !after.legalMoves().length;
  const afterRaw = over ? null : xqContestAnalysis({ startFen: START_FEN, moves: x.moves.slice(0, x.turn), legalMoves: () => after.legalMoves() }, { now: clock(XQ_MS) }).run();
  const ply = buildPly({ pos, move, by: "you", turn: x.turn, before, after: afterRaw, you: pos.side });
  return { best: xqCp(before), bestMove: before?.best?.[0]?.move ?? null, loss: ply.loss, before: ply.before };
}
function xqPlayOut(start, you, n, seed) {
  const g = xqAt(start);
  let k = 0;
  while (!g.over && k < n) {
    const res = new XqSearch(g, "hard", { rng: rng(seed + k), now: clock(XQ_MS) }).run();
    if (res.move < 0 || !g.play(res.move)) break;
    k++;
  }
  if (g.over) {
    const w = g.result?.winner ?? null;
    return { end: null, winner: w === null ? null : w === you ? "you" : "her" };
  }
  const moves = g.moves.slice();
  const raw = runAll(xqContestAnalysis({ startFen: START_FEN, moves, legalMoves: () => g.legalMoves() }, { now: clock(XQ_MS), budgetMs: HAND.xiangqi.budgetMs }));
  return { end: handEnd("xiangqi", raw, g.turn === you), winner: null };
}

function runAll(a) {
  while (!a.step(1e9));
  return a.best;
}
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 一条线的 gap：分出胜负的折成 0（你赢）/ 很大（她赢）。 */
const gapOf = (best, r) => (r.winner === "you" ? 0 : r.winner === "her" ? 9999 : r.end === null ? null : Math.max(0, Math.round(best - r.end)));

const rows = [];
const t0 = Date.now();
for (const [i, x] of picks.entries()) {
  if (rows.length >= MAX) break;
  const d = game === "gomoku" ? gmDeep(x) : xqDeep(x);
  if (!d || d.bestMove === null) continue;
  const v = contestVerdict({ game, loss: d.loss, before: game === "gomoku" ? d.best : d.before });
  if (v.overturned) continue;
  const n = HAND[game].plies;
  const pre = x.moves.slice(0, x.turn - 1);
  const you = game === "gomoku" ? ((x.turn - 1) % 2 === 0 ? BLACK : WHITE) : xqAt(pre).turn;
  const out = game === "gomoku" ? gmPlayOut : xqPlayOut;
  const mine = out([...pre, x.moves[x.turn - 1]], you, n, 1000 + i);
  const right = out([...pre, d.bestMove], you, n, 1000 + i);
  rows.push({ loss: d.loss, mine: gapOf(d.best, mine), right: gapOf(d.best, right) });
}
console.log(`没翻案的 ${rows.length} 手，算了 ${((Date.now() - t0) / 1000).toFixed(0)} 秒`);

const q = (xs, p) => {
  const s = xs.filter((v) => v !== null).sort((a, b) => a - b);
  return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null;
};
const R = rows.map((r) => r.right);
const M = rows.map((r) => r.mine);
console.log(`该走的那条线到头差多少：中位 ${q(R, 0.5)}，75% ${q(R, 0.75)}，90% ${q(R, 0.9)}；算不出 ${R.filter((v) => v === null).length}`);
console.log(`你的那条线到头差多少：中位 ${q(M, 0.5)}，25% ${q(M, 0.25)}，10% ${q(M, 0.1)}；算不出 ${M.filter((v) => v === null).length}`);
const lines = game === "gomoku" ? [5, 10, 15, 20, 25, 30, 40] : [30, 60, 100, 150, 200, 300];
for (const T of lines) {
  const ok = (g) => g !== null && g < T;
  const r = R.filter(ok).length;
  const m = M.filter(ok).length;
  console.log(
    `线 ${String(T).padStart(3)}：该走的算有理 ${r}/${rows.length}（${Math.round((100 * r) / rows.length)}%），你的算有理 ${m}/${rows.length}（${Math.round((100 * m) / rows.length)}%）`,
  );
}
console.log(`现在的线（HAND_OK）：${HAND_OK[game]}`);
