// @ts-check
// 局后深算（docs/adaptive-level.md「局后深算做了的」）：一局下完，把你这局算数的那几手用更深的搜索重算一遍，
// 给水平分用（对局里那份浅分析照旧给她说话、拦棋、提示用）。她下五子棋的搜索一样切成小段跑（think.js 的 runSliced，每段 ≤ 12 ms），
// 不碰 DOM；bench/ladder.mjs 用同一份（假的钟）。
//
// 每一手只算一个局面：下之前的局面，你下的那一手一定算准（五子棋 include、象棋 exact），和最好的一手同一次搜索比——
// 不用像对局里那样再算下了以后的局面。结果：{ turn, before（下之前的局势分，下的那一方看）, diff（比最好的差多少；算不出是 null） }。

import { Analysis as GmAnalysis, toPct as gmPct } from "./gomoku-analysis.js";
import { BLACK, SIZE, WHITE } from "./gomoku-rules.js";
import { MATE } from "./xiangqi-engine.js";
import { Analysis as XqAnalysis, ROOT_MARGIN, toPct as xqPct } from "./xiangqi-analysis.js";

/**
 * 时间预算（页面上的毫秒；bench 用假的钟，名义值一样）：每一手 moveMs，一局最多 totalMs（手多时每一手均分，不低于 minMs）。
 * 五子棋：对局里的分析 3 层、最多 0.22 秒；深算 9 层（实测平均 0.7 秒一手，开阔的局面 1.5 秒到顶停在 8 层），连续冲四看 10 步。
 * 象棋：对局里名义 0.6 秒（6–8 层）；深算 2.5 秒（多 1–2 层；再翻一倍只多半层，见 README「局后深算」）。
 * sliceMs：页面一片给多少毫秒（runSliced）。五子棋 9 层时搜索每 64 个局面才看一次钟，一次推进要 2–4 毫秒，给 12 实测一片最长 18 毫秒；
 * 给 8 时中位 10、最长 15（Node，没负载）。象棋给 12：中位 12、最长 13。
 */
export const DEEP = {
  gomoku: { depth: 9, top: 10, vcf: 10, moveMs: 1500, minMs: 500, totalMs: 60_000, sliceMs: 8 },
  xiangqi: { moveMs: 2500, minMs: 1200, totalMs: 150_000, sliceMs: 12 },
};

/** 一手的预算：n 手要算。 */
export function moveBudget(game, n) {
  const c = DEEP[game];
  return Math.max(c.minMs, Math.min(c.moveMs, c.totalMs / Math.max(1, n)));
}

const clampCp = (v) => Math.max(-2500, Math.min(2500, v));
/** 「赢定了」的分（下之前有杀、这一步没杀了时的损失，和 xiangqi-analysis.js 的 buildPly 一样）。 */
const WON = 1000;
const MATE_MAX = 9;

/**
 * 一局的深算。game：gomoku | xiangqi；moves：这一局的全部着法（五子棋格子号，第一手是黑；象棋 move 码）；startFen：象棋的开局局面；
 * turns：要算哪几手（第几手，从 1 起）；now、budgetMs（不给就按 moveBudget）。step(sliceMs) 一段段跑，results 按 turns 的顺序。
 */
export class DeepReview {
  constructor({ game, moves, startFen, turns, now, budgetMs }) {
    this.game = game === "xiangqi" ? "xiangqi" : "gomoku";
    this.moves = moves;
    this.startFen = startFen;
    this.turns = turns.filter((t) => Number.isInteger(t) && t >= 1 && t <= moves.length);
    this.now = now;
    this.budget = budgetMs ?? moveBudget(this.game, this.turns.length);
    this.results = [];
    this.k = 0;
    this.cur = null;
    this.done = this.turns.length === 0;
    this.best = this.done ? this.results : null;
  }

  /** 跑一小段：回是不是全算完了。 */
  step(sliceMs = 12) {
    if (this.done) return true;
    const end = (this.now ?? (() => performance.now()))() + sliceMs;
    while (!this.done) {
      if (!this.cur) this.cur = this.open(this.turns[this.k]);
      const left = end - (this.now ?? (() => performance.now()))();
      if (left <= 0) break;
      if (!this.cur.a.step(left)) break;
      this.results.push(this.close(this.cur));
      this.cur = null;
      if (++this.k >= this.turns.length) {
        this.done = true;
        this.best = this.results;
      }
    }
    return this.done;
  }

  run() {
    while (!this.step(1e9));
    return this.results;
  }

  open(turn) {
    const move = this.moves[turn - 1];
    const opt = this.now ? { now: this.now } : {};
    if (this.game === "gomoku") {
      const cells = new Int8Array(SIZE * SIZE);
      this.moves.slice(0, turn - 1).forEach((c, j) => (cells[c] = j % 2 === 0 ? BLACK : WHITE));
      const color = (turn - 1) % 2 === 0 ? BLACK : WHITE;
      const c = DEEP.gomoku;
      return { turn, move, a: new GmAnalysis(cells, color, { depth: c.depth, top: c.top, vcf: c.vcf, budgetMs: this.budget, include: move, ...opt }) };
    }
    const input = { startFen: this.startFen, moves: this.moves.slice(0, turn - 1) };
    return { turn, move, a: new XqAnalysis(input, { budgetMs: this.budget, margin: ROOT_MARGIN, exact: [move], ...opt }) };
  }

  close({ turn, move, a }) {
    return this.game === "gomoku" ? gomokuOne(turn, move, a.best) : xiangqiOne(turn, move, a.s);
  }
}

/** 五子棋一手：同一次搜索里你下的那一手和最好的一手差多少（局势分的点数，0–200）。 */
function gomokuOne(turn, move, res) {
  const ranked = res?.ranked ?? [];
  if (!ranked.length) return { turn, before: null, diff: null };
  const top = gmPct(ranked[0].score);
  const hit = ranked.find((r) => r.i === move);
  // 下之前就有必胜、必败（只给了那一手）：局势分 ±100，水平分本来就不算这一手
  if (!hit) return { turn, before: top, diff: null };
  return { turn, before: top, diff: Math.max(0, Math.min(200, top - gmPct(hit.score))) };
}

/** 象棋一步：根上你走的那一步（算准了的）比最好的差多少分（和 buildPly 的 loss 同一个算法）。search 是 Analysis 里的引擎。 */
function xiangqiOne(turn, move, search) {
  const res = search.best;
  // 时间到时停在半路的那一层没有每一步的分：用算完的最深一层
  const list = (res?.scores?.length ? res.scores : (search.completed?.scores ?? [])).map((e) => ({ move: e.move, score: e.avg ?? e.score }));
  if (!list.length) return { turn, before: null, diff: null };
  list.sort((x, y) => y.score - x.score);
  const top = list[0].score;
  const mate = Math.abs(top) >= MATE - 200 ? Math.sign(top) * Math.ceil((MATE - Math.abs(top)) / 2) : 0;
  const before = xqPct(top, Math.abs(mate) <= MATE_MAX ? mate : 0);
  const hit = list.find((e) => e.move === move);
  if (!hit) return { turn, before, diff: null };
  const mine = hit.score;
  let loss;
  if (mate < 0) loss = 0;
  else if (mate > 0) loss = mine >= MATE - 200 ? 0 : Math.max(0, WON - clampCp(mine));
  else loss = Math.max(0, clampCp(top) - clampCp(mine));
  return { turn, before, diff: Math.round(loss) };
}
