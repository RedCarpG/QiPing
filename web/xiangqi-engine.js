// @ts-check
// 她下象棋的自带引擎（本机的，不调模型；docs/xiangqi.md §2.2）：PVS + 迭代加深 + 置换表 + 走法排序
// （置换表的着、吃子 MVV-LVA、两个杀手着、历史表）+ 静态搜索（吃子、被将时解将）+ 空着裁剪 + 后面的着减层 + 将军延伸，
// 估值是子力 + 位置表 + 几样特征（空头炮、将的安全、残局马炮）。三档：让着你 0.3 秒 · 认真 1.5 秒 · 全力 4 秒。
// 「跟着你」的梯子（docs/adaptive-level.md §5.3）：Search 多一个 persona（web/rungs.js 的一级）——漏看、偏好、浅、挑；
// 没有 persona 时走原来的三档，一点不变（同一个种子走出同样的棋，test/ladder-xiangqi.test.ts 锁住）。
//
// 不碰 DOM：页面用 think.js 的 runSliced 切成小段跑（小窗开不了 Worker），测试直接同步跑。
// 搜索树里深度 ≥ 1 的节点是生成器（每 16 个让一次），静态搜索是普通函数（一次很短）。

import { bookMoves } from "./xiangqi-book.js";
import { ADVISOR, BISHOP, BLACK, CANNON, KING, KNIGHT, KNIGHT_MOVES, PAWN, PAWN_MOVES, Position, RED, ROOK, START_FEN, fileOf, rankOf, xrKey } from "./xiangqi-rules.js";

/** @typedef {import("./xiangqi-rules.js").Color} Color */

export const LEVELS = ["easy", "normal", "hard"];
export const MATE = 30000;
/** 长将、长捉的一方在搜索里算这么多分（不是杀，但比丢两个车还糟）。 */
export const BAN = 5000;
export const INF = 32000;
const MAX_PLY = 64;

/** 子力（红方 900 一个车的尺度）。 */
export const VALUE = [0, 0, 200, 200, 400, 900, 450, 100];

// ── 位置表（红方看，第一行是横线 9，最后一行是横线 0）──────────
// 数值是「加在子力上的分」；兵的表里含过河的加分（过了河约 200、到九宫边约 250）。

const T = {
  [KING]: [
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, -18, -16, -18, 0, 0, 0],
    [0, 0, 0, -10, -8, -10, 0, 0, 0],
    [0, 0, 0, -6, 0, -6, 0, 0, 0],
  ],
  [ADVISOR]: [
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, -2, 0, -2, 0, 0, 0],
    [0, 0, 0, 0, 6, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  [BISHOP]: [
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, -2, 0, 0, 0, -2, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [-2, 0, 0, 0, 6, 0, 0, 0, -2],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
  [KNIGHT]: [
    [0, -2, 2, 6, 0, 6, 2, -2, 0],
    [0, 8, 14, 10, 4, 10, 14, 8, 0],
    [4, 10, 14, 16, 12, 16, 14, 10, 4],
    [4, 8, 12, 16, 14, 16, 12, 8, 4],
    [2, 10, 12, 14, 12, 14, 12, 10, 2],
    [0, 6, 10, 8, 10, 8, 10, 6, 0],
    [0, 2, 8, 6, 8, 6, 8, 2, 0],
    [0, 0, 6, 2, 4, 2, 6, 0, 0],
    [0, -2, 2, 0, -12, 0, 2, -2, 0],
    [0, -6, 0, 0, 0, 0, 0, -6, 0],
  ],
  [ROOK]: [
    [6, 8, 6, 12, 14, 12, 6, 8, 6],
    [6, 10, 8, 14, 16, 14, 8, 10, 6],
    [4, 8, 6, 14, 12, 14, 6, 8, 4],
    [6, 12, 10, 16, 16, 16, 10, 12, 6],
    [8, 10, 10, 14, 14, 14, 10, 10, 8],
    [8, 12, 12, 14, 14, 14, 12, 12, 8],
    [4, 8, 6, 12, 12, 12, 6, 8, 4],
    [-2, 8, 4, 12, 10, 12, 4, 8, -2],
    [4, 6, 6, 12, 0, 12, 6, 6, 4],
    [-4, 4, 2, 10, 0, 10, 2, 4, -4],
  ],
  [CANNON]: [
    [2, 2, 0, -4, -6, -4, 0, 2, 2],
    [2, 2, 0, -6, -8, -6, 0, 2, 2],
    [2, 2, 0, -4, -6, -4, 0, 2, 2],
    [0, 0, 0, 0, 4, 0, 0, 0, 0],
    [0, 2, 2, 2, 8, 2, 2, 2, 0],
    [-2, 0, 4, 2, 8, 2, 4, 0, -2],
    [0, 0, 0, 2, 8, 2, 0, 0, 0],
    [0, 2, 4, 6, 12, 6, 4, 2, 0],
    [0, 0, 2, 4, 4, 4, 2, 0, 0],
    [0, 0, 2, 6, 6, 6, 2, 0, 0],
  ],
  [PAWN]: [
    [20, 30, 40, 50, 60, 50, 40, 30, 20],
    [40, 60, 90, 130, 150, 130, 90, 60, 40],
    [40, 60, 90, 120, 140, 120, 90, 60, 40],
    [30, 50, 70, 90, 100, 90, 70, 50, 30],
    [20, 30, 50, 70, 80, 70, 50, 30, 20],
    [0, 0, -4, 0, 14, 0, -4, 0, 0],
    [0, 0, -4, 0, 6, 0, -4, 0, 0],
    [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0], [0, 0, 0, 0, 0, 0, 0, 0, 0],
  ],
};

/** PST[p * 90 + s]：子 p 在 s 的分（子力 + 位置，从它自己那方看）。 */
export const PST = new Int16Array(16 * 90);
for (let type = 1; type <= 7; type++) {
  for (let s = 0; s < 90; s++) {
    const f = s % 9;
    const r = (s / 9) | 0;
    PST[type * 90 + s] = VALUE[type] + T[type][9 - r][f];
    // 黑方：上下翻过来
    PST[(8 | type) * 90 + s] = VALUE[type] + T[type][r][f];
  }
}

const MVV = [0, 1000, 20, 20, 40, 90, 45, 10];

// ── 置换表 ──────────────────────────────────

const TT_BITS = 18;
const TT_SIZE = 1 << TT_BITS;
const EXACT = 0;
const LOWER = 1;
const UPPER = 2;

/** 一张表跨着法共用（同一局里上一步的结果下一步还有用）；新的一局 clearTable()。 */
let TT = null;
export function clearTable() {
  if (TT) TT.fill(0);
}
/** persona 的几级另用一张（估值、漏看和原来的不一样，不能和原来三档、分析混着用）；每一步开头清掉（漏看每步会变）。 */
let PTT = null;
/** 上一次搜索的规则卡（游历，Position.xr）：换了规则就清置换表（同一个局面换了走法，存的分不作数）。 */
let lastXr = "";

// ── 搜索 ────────────────────────────────────

const BUDGET = { easy: 300, normal: 1500, hard: 4000 };
/** 根上挑着：最好的一手往下差多少分以内的都可能挑（让着你按分随机，认真差不到 10 分随便一个）。 */
const MARGIN = { easy: 120, normal: 10, hard: 0 };
const MAX_DEPTH = { easy: 4, normal: 32, hard: 32 };

/**
 * step() 一段最多让出几次（搜索每 16 个节点让出一次，1000 次 ≈ 1.6 万个节点）。真时钟下 12 毫秒一段远到不了（本机量的：每毫秒约 180 个节点，一段约 140 次）；
 * 时间几乎不走的时候（测试里 Playwright 的假时钟：停着时 now() 不变，runFor 里每个定时器才挪 1 毫秒左右）会到：
 * 这一段就让出来（不然 while 一直转、页面卡死），没走够的时间记进 lag，算「用了多久」时加上（见 clock()），
 * 搜索照样会到 deadline 收，不会一段段算下去没完。
 */
const SLICE_STEPS = 1000;

/**
 * 算一步。input：rules 的 Game（用它的开局局面、着法、去掉长将长捉的合法着法），或者 { fen, moves? }。
 * opts：rng、now、budgetMs、maxDepth、book（false 不用开局库）；
 * rootMargin（分析用：根上比最好的差这么多以内的候选都算准，给「这一步损失多少」、推荐用，xiangqi-analysis.js）；
 * noMate（让着你：有别的不太差的着法时不走搜到杀的那几步，X2，docs/xiangqi.md §2.2）。
 */
export class Search {
  constructor(input, level = "normal", opts = {}) {
    this.level = LEVELS.includes(level) ? level : "normal";
    this.rng = opts.rng ?? Math.random;
    this.now = opts.now ?? (() => performance.now());
    const startFen = input.startFen ?? input.fen ?? START_FEN;
    const moves = input.moves ?? [];
    this.pos = new Position(startFen);
    // 游历的规则卡：她的搜索用同一套走法（docs/board-games/journey-design.md §4.4）；input 是 Game 时跟着它的
    const xr = opts.xr ?? input.pos?.xr ?? null;
    if (xr) this.pos.xr = xr;
    const xk = xrKey(xr);
    if (xk !== lastXr) {
      clearTable();
      if (PTT) PTT.fill(0);
      lastXr = xk;
    }
    // 历史局面（搜索树里判重复用）：键、走到这个局面的那一步将军了没、上一次吃子在哪
    this.histLo = new Int32Array(1024 + MAX_PLY);
    this.histHi = new Int32Array(1024 + MAX_PLY);
    this.histCheck = new Uint8Array(1024 + MAX_PLY);
    this.irrev = new Int16Array(1024 + MAX_PLY);
    this.hp = 0;
    this.push(false, false);
    for (const m of moves.slice(-1000)) {
      const mover = this.pos.side;
      const cap = this.pos.make(m);
      this.push(this.pos.inCheck(/** @type {Color} */ (mover ^ 1)), !!cap);
    }
    this.root = this.pos.side;
    this.rootFen = this.pos.fen();
    this.rootMoves = input.legalMoves ? input.legalMoves() : this.pos.legalMoves();
    this.inBook = opts.book !== false && startFen === START_FEN && moves.length < 24;
    let budget = opts.budgetMs ?? BUDGET[this.level];
    if (opts.budgetMs == null && this.level === "hard" && this.pos.inCheck(this.root)) budget *= 1.5;
    this.budget = budget;
    this.maxDepth = opts.maxDepth ?? MAX_DEPTH[this.level];
    this.rootMargin = opts.rootMargin ?? MARGIN[this.level];
    /** 根上挑着的余地（原来三档就是 MARGIN；persona 自己给）。 */
    this.pickMargin = MARGIN[this.level];
    this.noMate = !!opts.noMate;
    /** 根上一定算准的几步（局后深算：你走的那一步，web/deep-review.js）；没有时和以前一样。 */
    this.exactSet = opts.exact?.length ? new Set(opts.exact) : null;
    /** 静态搜索最多几层（0 不限；persona 的 qs）。 */
    this.qsMax = 0;
    /** 漏看：这一步看不见的「对方的哪个子 × 哪一类」（编号 × 8 + 类）；null 没有。 */
    /** @type {Set<number> | null} */
    this.blind = null;
    this.secure = false;
    /** 梯子上的一级（web/rungs.js 的 persona）；null 时就是原来的三档。 */
    const p = opts.persona ?? null;
    this.persona = p;
    this.started = this.now();
    /** 时间几乎不走时补上的毫秒（见 SLICE_STEPS）；真时钟下一直是 0。 */
    this.lag = 0;
    this.deadline = this.started + this.budget;
    this.nodes = 0;
    this.gnodes = 0;
    this.done = false;
    this.best = null;
    /** 算完的最深一层。 @type {{ move: number, score: number, depth: number, scores: { move: number, score: number, avg: number }[] } | null} */
    this.completed = null;
    this.partial = null;
    this.stopped = false;
    // 估值：红减黑（增量更新）；各子数（残局判断）
    this.ev = 0;
    this.count = new Int8Array(16);
    for (let s = 0; s < 90; s++) {
      const p = this.pos.cells[s];
      if (!p) continue;
      this.count[p]++;
      this.ev += p & 8 ? -PST[p * 90 + s] : PST[p * 90 + s];
    }
    this.evStack = new Int32Array(MAX_PLY + 8);
    this.capStack = new Int8Array(MAX_PLY + 8);
    this.moveBuf = Array.from({ length: MAX_PLY + 8 }, () => new Int32Array(128));
    this.scoreBuf = Array.from({ length: MAX_PLY + 8 }, () => new Int32Array(128));
    this.killers = new Int32Array((MAX_PLY + 8) * 2);
    this.history = new Int32Array(16384);
    if (!TT) TT = new Int32Array(TT_SIZE * 4);
    this.tt = TT;
    if (p || opts.safeLevel) this.secureRoot(opts);
    if (p) this.usePersona(p, opts);
    else if (this.secureMargin) this.pickMargin = Math.min(this.pickMargin, SECURE_MARGIN);
    this.it = this.search();
  }

  push(check, capture) {
    const h = this.hp++;
    this.histLo[h] = this.pos.lo;
    this.histHi[h] = this.pos.hi;
    this.histCheck[h] = check ? 1 : 0;
    this.irrev[h] = capture || h === 0 ? h : this.irrev[h - 1];
  }

  /** 搜索用的钟：now() 加上时间几乎不走时补的（见 SLICE_STEPS）。 */
  clock() {
    return this.now() + this.lag;
  }

  /** 跑一小段（最多 sliceMs 毫秒，也最多 SLICE_STEPS 次让出；sliceMs 给 1e9 这种是一口气算完，不限次数）：回是不是算完了。 */
  step(sliceMs = 12) {
    const steps = sliceMs >= 1e6 ? Infinity : SLICE_STEPS;
    if (this.done) return true;
    const t0 = this.now();
    const sliceEnd = Math.min(this.deadline - this.lag, t0 + sliceMs);
    let n = 0;
    while (!this.done) {
      if (++n > steps) {
        this.lag += Math.max(0, sliceMs - (this.now() - t0));
        break;
      }
      if (this.clock() >= this.deadline) {
        this.timeUp();
        break;
      }
      const r = this.it.next();
      if (r.done) break;
      if (this.now() >= sliceEnd) break;
    }
    return this.done;
  }

  run() {
    while (!this.step(1e9));
    return this.best;
  }

  timeUp() {
    this.stopped = true;
    const pick = this.partial && (!this.completed || this.partial.depth > this.completed.depth) ? this.partial : this.completed;
    if (pick) this.finish(pick.move, pick.score, "search", pick.depth, pick.scores);
    else this.finish(this.rootMoves[0] ?? -1, 0, "search", 0, []);
  }

  finish(move, score, note, depth = 0, scores = []) {
    if (this.done) return;
    const mateIn = Math.abs(score) >= MATE - 200 ? Math.sign(score) * Math.ceil((MATE - Math.abs(score)) / 2) : 0;
    this.best = { move, score, depth, note, nodes: this.nodes, ms: this.clock() - this.started, mate: mateIn, pv: move >= 0 ? this.pv(move) : [], scores, book: this.bookName ?? null };
    this.done = true;
  }

  /** 从置换表里接出主变（最多 10 步）。 */
  pv(first) {
    const TT = this.tt;
    // 时间到时搜索停在半路，this.pos 不是根局面：从根局面另摆一份
    const pos = new Position(this.rootFen);
    pos.xr = this.pos.xr;
    const line = [first];
    const made = [first];
    pos.make(first);
    for (let k = 0; k < 9; k++) {
      const e = (pos.lo & (TT_SIZE - 1)) * 4;
      if (TT[e] !== pos.hi || !TT[e + 1]) break;
      const m = TT[e + 1];
      if (!pos.legalMoves().includes(m)) break;
      line.push(m);
      made.push(m);
      pos.make(m);
    }
    return line;
  }

  // ── 走子（带估值、历史） ──

  doMove(m, ply) {
    const pos = this.pos;
    const from = m & 127;
    const to = m >> 7;
    const p = pos.cells[from];
    const cap = pos.cells[to];
    this.evStack[ply] = this.ev;
    this.capStack[ply] = cap;
    const sgn = p & 8 ? -1 : 1;
    let ev = this.ev + sgn * (PST[p * 90 + to] - PST[p * 90 + from]);
    if (cap) {
      ev += sgn * PST[cap * 90 + to];
      this.count[cap]--;
    }
    this.ev = ev;
    pos.make(m);
  }

  undoMove(m, ply) {
    this.pos.unmake(m);
    this.ev = this.evStack[ply];
    const cap = this.capStack[ply];
    if (cap) this.count[cap]++;
  }

  /** 走到的这个局面在历史里出现过吗：长将的一方算输（BAN），别的算和；没有回 null。 */
  repetition() {
    const h = this.hp - 1;
    const lo = this.histLo[h];
    const hi = this.histHi[h];
    for (let i = h - 4; i >= this.irrev[h]; i -= 2) {
      if (this.histLo[i] !== lo || this.histHi[i] !== hi) continue;
      // 走到 j 的那一步：j = h 是刚走的一方（「他们」），往前一步换一方
      let them = true;
      let us = true;
      for (let j = h; j > i; j--) {
        if ((h - j) % 2 === 0) them &&= this.histCheck[j] === 1;
        else us &&= this.histCheck[j] === 1;
      }
      if (them && !us) return BAN;
      if (us && !them) return -BAN;
      return 0;
    }
    return null;
  }

  /** 估值（从轮到的一方看）。 */
  evaluate() {
    const pos = this.pos;
    const cells = pos.cells;
    const c = this.count;
    let s = this.ev;
    // 残局（双方大子少）：马比炮好一点
    const majors = c[ROOK] + c[8 | ROOK] + (c[KNIGHT] + c[8 | KNIGHT] + c[CANNON] + c[8 | CANNON]) / 2;
    if (majors <= 3) s += 30 * (c[KNIGHT] - c[8 | KNIGHT]) - 30 * (c[CANNON] - c[8 | CANNON]);
    // 将的安全：士象少了、对方攻击子多扣分
    s += danger(c, BLACK) - danger(c, RED);
    // 空头炮：从将往对方那边看，第一个子是对方的炮
    s += emptyCannons(pos, c);
    return (pos.side === RED ? s : -s) + 10;
  }

  /**
   * persona 的估值（§5.3 的偏好）：子力、位置表、将的安全（她自己的、对方的分开）、空头炮各乘一个数；领先 ≥ 200 分时子越少越好（兑子）。
   * 「她自己」= 根上轮到的一方。别的和 evaluate 一样。
   */
  evaluatePersona() {
    const pos = this.pos;
    const c = this.count;
    const w = this.pref;
    let mat = 0;
    for (let t = 2; t <= 7; t++) mat += VALUE[t] * (c[t] - c[8 | t]);
    let s = w.material * mat + w.position * (this.ev - mat);
    const majors = c[ROOK] + c[8 | ROOK] + (c[KNIGHT] + c[8 | KNIGHT] + c[CANNON] + c[8 | CANNON]) / 2;
    if (majors <= 3) s += 30 * (c[KNIGHT] - c[8 | KNIGHT]) - 30 * (c[CANNON] - c[8 | CANNON]);
    const rs = this.root === RED ? 1 : -1;
    const own = danger(c, this.root);
    const opp = danger(c, this.root ^ 1);
    s += rs * (w.kingOpp * opp - w.kingOwn * own);
    s += w.emptyCannon * emptyCannons(pos, c);
    if (w.trade && rs * mat >= 200) {
      let n = 0;
      for (let t = 2; t <= 7; t++) n += c[t] + c[8 | t];
      s += rs * w.trade * (30 - n);
    }
    return Math.round(pos.side === RED ? s : -s) + 10;
  }

  /** 着法排序的分。 */
  orderScore(m, ttMove, ply) {
    if (m === ttMove) return 1 << 30;
    const cells = this.pos.cells;
    const cap = cells[m >> 7];
    if (cap) return (1 << 24) + MVV[cap & 7] * 64 - MVV[cells[m & 127] & 7];
    const k = ply * 2;
    if (m === this.killers[k]) return 1 << 22;
    if (m === this.killers[k + 1]) return (1 << 22) - 1;
    return this.history[m];
  }

  ttProbe() {
    const TT = this.tt;
    const e = (this.pos.lo & (TT_SIZE - 1)) * 4;
    return TT[e] === this.pos.hi ? e : -1;
  }

  ttStore(depth, flag, score, move, ply) {
    const TT = this.tt;
    const e = (this.pos.lo & (TT_SIZE - 1)) * 4;
    // 杀分按「从这个局面算」存
    if (score > MATE - 200) score += ply;
    else if (score < -MATE + 200) score -= ply;
    if (TT[e] === this.pos.hi && (TT[e + 3] >> 2) > depth && move === 0) return;
    TT[e] = this.pos.hi;
    TT[e + 1] = move;
    TT[e + 2] = score;
    TT[e + 3] = (depth << 2) | flag;
  }

  /** 静态搜索：只搜吃子（明显亏的吃子不搜），被将军时搜所有解将。 */
  qsearch(alpha, beta, ply, inCheck, qd = 0) {
    this.nodes++;
    const pos = this.pos;
    if (ply >= MAX_PLY) return this.evaluate();
    // persona 的「只看一层吃子」（X0：吃了就以为赚了，不看回吃）
    if (this.qsMax && qd >= this.qsMax) return this.evaluate();
    const buf = this.moveBuf[ply];
    const sc = this.scoreBuf[ply];
    const mover = pos.side;
    let best;
    let n;
    if (inCheck) {
      best = -(MATE - ply);
      n = pos.generate(buf, false);
    } else {
      const stand = this.evaluate();
      if (stand >= beta) return stand;
      if (stand > alpha) alpha = stand;
      best = stand;
      n = pos.generate(buf, true);
    }
    const cells = pos.cells;
    // 漏看只在算对方的着法时（她自己被将军、对方被将军时都不漏）
    const blindOn = this.blind !== null && mover !== this.root && !inCheck;
    let skipped = 0;
    let legal = 0;
    for (let k = 0; k < n; k++) sc[k] = this.orderScore(buf[k], 0, ply);
    for (let k = 0; k < n; k++) {
      // 选出剩下的里分最高的
      let bi = k;
      for (let j = k + 1; j < n; j++) if (sc[j] > sc[bi]) bi = j;
      const m = buf[bi];
      buf[bi] = buf[k];
      buf[k] = m;
      const t = sc[bi];
      sc[bi] = sc[k];
      sc[k] = t;
      if (!inCheck) {
        // 简化的 SEE：用贵的吃便宜的、而且那一格有人保，就不搜
        const victim = cells[m >> 7];
        const attacker = cells[m & 127];
        if (VALUE[victim & 7] < VALUE[attacker & 7] && pos.attacked(m >> 7, /** @type {Color} */ (mover ^ 1))) continue;
      }
      const hidden = blindOn && this.blindPre(m);
      this.doMove(m, ply);
      if (pos.checkedAfter(m, mover, inCheck)) {
        this.undoMove(m, ply);
        continue;
      }
      const gives = pos.givesCheckAfter(m);
      if (blindOn && (hidden || this.blindPost(m, gives))) {
        this.undoMove(m, ply);
        skipped++;
        continue;
      }
      legal++;
      const v = -this.qsearch(-beta, -alpha, ply + 1, gives, qd + 1);
      this.undoMove(m, ply);
      if (v > best) {
        best = v;
        if (v > alpha) {
          alpha = v;
          if (v >= beta) break;
        }
      }
    }
    return best;
  }

  // ── persona（梯子上的一级，docs/adaptive-level.md §5.1、§5.3）─────────────

  /**
   * 赢定了不送（§4.4）：给了 safe（页面的分析认为能保住 ≥ 90 胜势的几步）就只在那几步里挑；没给时她自己看静态估值
   * （原来那套，≥ SECURE_CP 约等于局势分 90），挑着的余地收小。这两种情况下漏看一半重新看见（usePersona）。
   * persona 的几级都看；原来三档只在 safeLevel 时看（「跟着你」里，web/rungs.js 的 ADAPTIVE_SAFE）。
   */
  secureRoot(opts) {
    const safe = opts.safe?.length ? opts.safe.filter((m) => this.rootMoves.includes(m)) : [];
    if (safe.length) {
      this.rootMoves = safe;
      this.secure = true;
    } else if (this.evaluate() >= SECURE_CP) {
      this.secure = true;
      this.secureMargin = true;
    }
  }

  usePersona(p, opts) {
    this.tt = PTT ??= new Int32Array(TT_SIZE * 4);
    PTT.fill(0);
    // 浅、挑
    if (opts.budgetMs == null && p.budgetMs) {
      this.budget = p.budgetMs;
      this.deadline = this.started + this.budget;
    }
    if (opts.maxDepth == null && p.depth) this.maxDepth = p.depth;
    if (p.margin != null) {
      this.pickMargin = p.margin;
      if (opts.rootMargin == null) this.rootMargin = p.margin;
    }
    if (this.secureMargin) {
      this.pickMargin = Math.min(this.pickMargin, SECURE_MARGIN);
      if (opts.rootMargin == null) this.rootMargin = Math.min(this.rootMargin, SECURE_MARGIN);
    }
    this.qsMax = p.qs ?? 0;
    // 开局库只用前几回合
    if (p.book != null) this.inBook &&= this.hp - 1 < 2 * p.book;
    this.bookRandom = !!p.bookRandom;
    // 偏好
    const w = { material: 1, position: 1, kingOwn: 1, kingOpp: 1, emptyCannon: 1, trade: 0, ...(p.pref ?? {}) };
    this.pref = w;
    if (w.material !== 1 || w.position !== 1 || w.kingOwn !== 1 || w.kingOpp !== 1 || w.emptyCannon !== 1 || w.trade) this.evaluate = this.evaluatePersona;
    // 漏看：对方每个子、每一类抽一次看不看得见，记在 memory 里；那个子没动之前不重抽
    this.memory = opts.memory ?? newMemory();
    if (!p.miss) return;
    const pos = this.pos;
    const foe = this.root ^ 1;
    const blind = new Set();
    for (let s = 0; s < 90; s++) {
      const q = pos.cells[s];
      if (!q || ((q >> 3) & 1) !== foe) continue;
      const role = q & 7;
      for (let cat = 0; cat < MISS_KINDS.length; cat++) {
        const prob = p.miss[MISS_KINDS[cat]] ?? 0;
        if (!prob || !MISS_ROLES[cat].includes(role)) continue;
        const key = pos.ids[s] * 8 + cat;
        let e = this.memory.seen.get(key);
        if (!e || e.sq !== s) {
          e = { sq: s, blind: this.rng() < prob };
          this.memory.seen.set(key, e);
          if (e.blind) this.memory.misses.push({ kind: MISS_KINDS[cat], role, ply: this.hp - 1 });
        }
        // 赢定了：看不见的一半重新看见（这一步而已，不改 memory）
        if (e.blind && !(this.secure && this.rng() < 0.5)) blind.add(key);
      }
    }
    this.blind = blind.size ? blind : null;
  }

  /** 走之前就认得出的：对方的炮隔子打、长车吃子（m 是对方的着法，还没走）。 */
  blindPre(m) {
    const blind = /** @type {Set<number>} */ (this.blind); // 只在 blindOn 时叫
    const pos = this.pos;
    const from = m & 127;
    const to = m >> 7;
    if (!pos.cells[to]) return false;
    const role = pos.cells[from] & 7;
    const id = pos.ids[from] * 8;
    if (role === CANNON) return blind.has(id + 0);
    if (role === ROOK && Math.abs(fileOf(from) - fileOf(to)) + Math.abs(rankOf(from) - rankOf(to)) >= LONG_ROOK) return blind.has(id + 3);
    return false;
  }

  /** 走了以后才认得出的：抽将（将军的不是走的那个子）、底线（车炮沉到她的底线将军）、马的双（m 已经走了）。 */
  blindPost(m, gives) {
    const blind = /** @type {Set<number>} */ (this.blind); // 只在 blindOn 时叫
    const pos = this.pos;
    const to = m >> 7;
    const id = pos.ids[to] * 8;
    const role = pos.cells[to] & 7;
    const her = this.root;
    if (gives) {
      if (blind.has(id + 2) && !directCheck(pos, to, pos.kings[her])) return true;
      if ((role === ROOK || role === CANNON) && rankOf(to) === (her === RED ? 0 : 9) && blind.has(id + 4)) return true;
    }
    if (role === KNIGHT && blind.has(id + 1) && forkCount(pos, to, her) >= 2) return true;
    return false;
  }

  /** 主搜索（生成器）。 */
  *pvs(depth, alpha, beta, ply, inCheck, nullOk) {
    if (depth <= 0) return this.qsearch(alpha, beta, ply, inCheck);
    const TT = this.tt;
    if ((++this.gnodes & 15) === 0) yield;
    this.nodes++;
    const pos = this.pos;
    if (ply >= MAX_PLY) return this.evaluate();
    const pvNode = beta - alpha > 1;
    // 杀分距离裁剪
    const mateBound = MATE - ply;
    if (alpha < -mateBound) alpha = -mateBound;
    if (beta > mateBound - 1) beta = mateBound - 1;
    if (alpha >= beta) return alpha;
    let ttMove = 0;
    const e = this.ttProbe();
    if (e >= 0) {
      ttMove = TT[e + 1];
      const d = TT[e + 3] >> 2;
      if (d >= depth && !pvNode) {
        let v = TT[e + 2];
        if (v > MATE - 200) v -= ply;
        else if (v < -MATE + 200) v += ply;
        const flag = TT[e + 3] & 3;
        if (flag === EXACT || (flag === LOWER && v >= beta) || (flag === UPPER && v <= alpha)) return v;
      }
    }
    const mover = pos.side;
    const c = this.count;
    // 空着裁剪：被将军时、自己没有车时不用（防「等着」的局面算错）
    if (nullOk && !pvNode && !inCheck && depth >= 3 && beta < MATE - 200 && c[(mover << 3) | ROOK] > 0 && this.evaluate() >= beta) {
      pos.makeNull();
      this.push(false, true);
      const v = -(yield* this.pvs(depth - 3, -beta, -beta + 1, ply + 1, false, false));
      this.hp--;
      pos.unmakeNull();
      if (this.stopped) return 0;
      if (v >= beta && v < MATE - 200) return beta;
    }
    const buf = this.moveBuf[ply];
    const sc = this.scoreBuf[ply];
    const n = pos.generate(buf, false);
    for (let k = 0; k < n; k++) sc[k] = this.orderScore(buf[k], ttMove, ply);
    let best = -INF;
    let bestMove = 0;
    let legal = 0;
    const alpha0 = alpha;
    const blindOn = this.blind !== null && mover !== this.root && !inCheck;
    let skipped = 0;
    for (let k = 0; k < n; k++) {
      let bi = k;
      for (let j = k + 1; j < n; j++) if (sc[j] > sc[bi]) bi = j;
      const m = buf[bi];
      buf[bi] = buf[k];
      buf[k] = m;
      const t = sc[bi];
      sc[bi] = sc[k];
      sc[k] = t;
      const cap = pos.cells[m >> 7];
      const hidden = blindOn && this.blindPre(m);
      this.doMove(m, ply);
      if (pos.checkedAfter(m, mover, inCheck)) {
        this.undoMove(m, ply);
        continue;
      }
      const gives = pos.givesCheckAfter(m);
      if (blindOn && (hidden || this.blindPost(m, gives))) {
        this.undoMove(m, ply);
        skipped++;
        continue;
      }
      legal++;
      this.push(gives, !!cap);
      // 重复局面的分是从对方（下一层轮到的）看的
      const rep = this.repetition();
      let v = rep === null ? null : -rep;
      if (v === null) {
        const ext = gives && ply < 24 ? 1 : 0;
        const nd = depth - 1 + ext;
        if (legal === 1) v = -(yield* this.pvs(nd, -beta, -alpha, ply + 1, gives, true));
        else {
          const red = legal > 4 && depth >= 3 && !cap && !inCheck && !gives ? 1 : 0;
          v = -(yield* this.pvs(nd - red, -alpha - 1, -alpha, ply + 1, gives, true));
          if (v > alpha && red) v = -(yield* this.pvs(nd, -alpha - 1, -alpha, ply + 1, gives, true));
          if (v > alpha && v < beta) v = -(yield* this.pvs(nd, -beta, -alpha, ply + 1, gives, true));
        }
      }
      this.hp--;
      this.undoMove(m, ply);
      // 刚剪掉的那一圈里有 bug 的话 stopped 会是 true：不信这次的分
      if (this.stopped) return 0;
      if (v > best) {
        best = v;
        bestMove = m;
        if (v > alpha) {
          alpha = v;
          if (v >= beta) {
            if (!cap) {
              const kk = ply * 2;
              if (this.killers[kk] !== m) {
                this.killers[kk + 1] = this.killers[kk];
                this.killers[kk] = m;
              }
              this.history[m] += depth * depth;
              if (this.history[m] > 1 << 20) for (let i = 0; i < 16384; i++) this.history[i] >>= 1;
            }
            break;
          }
        }
      }
    }
    // 没有一步能走：将死、困毙都算输（她漏看了对方所有的着法时不算，按静态估值）
    if (!legal) return skipped ? this.evaluate() : -(MATE - ply);
    this.ttStore(depth, best >= beta ? LOWER : best > alpha0 ? EXACT : UPPER, best, bestMove, ply);
    return best;
  }

  *search() {
    const moves = this.rootMoves;
    if (!moves.length) return this.finish(-1, -(MATE), "none");
    // 开局库
    if (this.inBook) {
      const hits = bookMoves(this.pos).filter((e) => moves.includes(e.move));
      const pool = this.level === "hard" ? hits.filter((e) => e.main) : hits;
      if (pool.length) {
        let pick;
        if (this.level === "easy" || this.bookRandom) pick = pool[Math.floor(this.rng() * pool.length)];
        else {
          const total = pool.reduce((a, e) => a + e.weight, 0);
          let r = this.rng() * total;
          pick = pool.find((e) => (r -= e.weight) < 0) ?? pool[0];
        }
        this.bookName = pick.name;
        return this.finish(pick.move, 0, "book");
      }
    }
    const pos = this.pos;
    const margin = this.rootMargin;
    const order = moves.map((m) => ({ move: m, score: 0, exact: false, prev: null }));
    // 先吃子、再按历史
    order.sort((a, b) => this.orderScore(b.move, 0, 0) - this.orderScore(a.move, 0, 0));
    for (let depth = 1; depth <= this.maxDepth; depth++) {
      let bestScore = -INF;
      /** 让着你不走杀棋：留余地按「不是杀的最好一手」算，那几步才算得准。 */
      let bestPlain = -INF;
      let bestMove = order[0].move;
      for (let k = 0; k < order.length; k++) {
        const entry = order[k];
        const m = entry.move;
        const cap = pos.cells[m >> 7];
        this.doMove(m, 0);
        const gives = pos.inCheck(pos.side);
        this.push(gives, !!cap);
        const rep = this.repetition();
        let v = rep === null ? null : -rep;
        const nd = depth - 1 + (gives ? 1 : 0);
        // 根上：前一手全窗口；后面的先用零窗口试比「最好的 − 留的余地」好不好，好再全窗口算准
        const floor = this.noMate && bestScore >= MATE - 200 ? (bestPlain > -INF ? bestPlain - margin : -INF) : bestScore - margin;
        const force = !!this.exactSet && this.exactSet.has(m);
        if (v === null) {
          if (k === 0 || force) v = -(yield* this.pvs(nd, -INF, INF, 1, gives, true));
          else {
            v = -(yield* this.pvs(nd, -floor - 1, -floor, 1, gives, true));
            if (v > floor && !this.stopped) v = -(yield* this.pvs(nd, -INF, -floor, 1, gives, true));
          }
        }
        this.hp--;
        this.undoMove(m, 0);
        if (this.stopped) return;
        entry.score = v;
        entry.exact = k === 0 || v > floor || force;
        if (entry.exact && v < MATE - 200 && v > bestPlain) bestPlain = v;
        if (v > bestScore) {
          bestScore = v;
          bestMove = m;
          if (depth > 1) this.partial = { move: m, score: v, depth, scores: [] };
        }
      }
      order.sort((a, b) => b.score - a.score);
      // 每个候选再给一个「最后两层的平均」（奇数层偏乐观，docs/xiangqi.md §2.4 第 5 条）；杀分不平均
      const avg = (e) => (e.prev !== null && Math.abs(e.score) < MATE - 200 && Math.abs(e.prev) < MATE - 200 ? Math.round((e.score + e.prev) / 2) : e.score);
      const scores = order.filter((e) => e.exact).map((e) => ({ move: e.move, score: e.score, avg: avg(e) }));
      this.completed = { move: this.choose(order, bestScore), score: bestScore, depth, scores };
      for (const e of order) e.prev = e.exact ? e.score : null;
      // 找到杀、或者只有一步，不用再深
      if (Math.abs(bestScore) >= MATE - 200 && depth >= MATE - Math.abs(bestScore)) break;
      if (order.length === 1 && depth >= 2) break;
      // 下一层多半算不完：省下时间
      if (this.clock() - this.started > this.budget * 0.55) break;
    }
    const c = /** @type {NonNullable<typeof this.completed>} */ (this.completed); // 至少算完了一层
    this.finish(c.move, c.score, "search", c.depth, c.scores);
  }

  /** 按档挑：全力取最好；认真在差不到 10 分的里随便一个；让着你在差 120 分以内的里按分随机。 */
  choose(order, bestScore) {
    const margin = this.pickMargin;
    if (this.noMate && bestScore >= MATE - 200) {
      // 让着你：有不是杀的着法（差不到 margin）就在那里面挑
      const plain = order.filter((e) => e.exact && e.score < MATE - 200);
      if (plain.length) {
        const top = plain[0].score;
        const pool = plain.filter((e) => e.score >= top - margin);
        return pool[Math.floor(this.rng() * pool.length)].move;
      }
    }
    if (!margin || Math.abs(bestScore) >= MATE - 200) return order[0].move;
    const pool = order.filter((e) => e.exact && e.score >= bestScore - margin);
    if (pool.length <= 1) return order[0].move;
    const weights = pool.map((e) => e.score - (bestScore - margin) + 1);
    let r = this.rng() * weights.reduce((a, w) => a + w, 0);
    for (let k = 0; k < pool.length; k++) if ((r -= weights[k]) < 0) return pool[k].move;
    return pool[0].move;
  }
}

/** 「赢定了」的静态估值（约等于局势分 90：400 × atanh(0.9)）和那时挑着的余地。 */
const SECURE_CP = 590;
const SECURE_MARGIN = 20;
/** 长车：隔 ≥ 4 格吃子。 */
const LONG_ROOK = 4;

/**
 * 漏看的几类（§5.3）：炮隔子打（cannon）、马的双（fork）、抽将（discover：将军的不是走的那个子）、长车（longRook）、
 * 底线（backRank：车炮沉到她的底线将军）。key = 对方那个子的编号 × 8 + 下标。
 */
export const MISS_KINDS = ["cannon", "fork", "discover", "longRook", "backRank"];
/** @type {number[][]} */
const MISS_ROLES = [[CANNON], [KNIGHT], [ROOK, KNIGHT, CANNON, PAWN, ADVISOR, BISHOP], [ROOK], [ROOK, CANNON]];

/** 一局里 persona 要记的：每个子每一类看没看见（key → { sq 抽的时候它在哪, blind }）、漏看过的（bench 用）。 */
export function newMemory() {
  return { seen: new Map(), misses: [] };
}

function danger(c, color) {
  const o = color === RED ? 8 : 0;
  const atk = c[o | ROOK] * 2 + c[o | KNIGHT] + c[o | CANNON];
  const m = color === RED ? 0 : 8;
  return (2 - c[m | ADVISOR]) * atk * 10 + (2 - c[m | BISHOP]) * atk * 6;
}

/** 空头炮（红减黑）。 */
function emptyCannons(pos, c) {
  const cells = pos.cells;
  let s = 0;
  for (const color of [RED, BLACK]) {
    const k = pos.kings[color];
    const step = color === RED ? 9 : -9;
    for (let t = k + step; t >= 0 && t < 90; t += step) {
      const q = cells[t];
      if (!q) continue;
      if ((q & 7) === CANNON && (q & 8) !== color << 3) {
        const hasRook = c[(color === RED ? 8 : 0) | ROOK] > 0;
        s += (color === RED ? -1 : 1) * (hasRook ? 90 : 50);
      }
      break;
    }
  }
  return s;
}

/** at 上的子自己将着 k 上的将吗（不是别的子让开以后亮出来的）。 */
export function directCheck(pos, at, k) {
  const cells = pos.cells;
  const p = cells[at];
  const role = p & 7;
  if (role === ROOK || role === CANNON || role === KING) {
    let step;
    if (fileOf(at) === fileOf(k)) step = at < k ? 9 : -9;
    else if (rankOf(at) === rankOf(k)) step = at < k ? 1 : -1;
    else return false;
    let between = 0;
    for (let s = at + step; s !== k; s += step) if (cells[s]) between++;
    return role === CANNON ? between === 1 : between === 0;
  }
  if (role === KNIGHT) {
    const km = KNIGHT_MOVES[at];
    for (let i = 0; i < km.length; i += 2) if (km[i] === k && !cells[km[i + 1]]) return true;
    return false;
  }
  if (role === PAWN) return PAWN_MOVES[(p >> 3) & 1][at].includes(k);
  return false;
}

/** at 上的马踩着几个 victim 一方的将、车、马、炮。 */
export function forkCount(pos, at, victim) {
  const cells = pos.cells;
  const km = KNIGHT_MOVES[at];
  let n = 0;
  for (let i = 0; i < km.length; i += 2) {
    const q = cells[km[i]];
    if (!q || cells[km[i + 1]] || ((q >> 3) & 1) !== victim) continue;
    const r = q & 7;
    if (r === KING || r === ROOK || r === KNIGHT || r === CANNON) n++;
  }
  return n;
}

/** 轮到的一方走 m 算哪几类（MISS_KINDS 里的名字；bench 报「输在哪」用，和搜索里的判法一样）。 */
export function moveKinds(pos, m) {
  const from = m & 127;
  const to = m >> 7;
  const role = pos.cells[from] & 7;
  const victim = pos.side ^ 1;
  const out = [];
  if (pos.cells[to]) {
    if (role === CANNON) out.push("cannon");
    if (role === ROOK && Math.abs(fileOf(from) - fileOf(to)) + Math.abs(rankOf(from) - rankOf(to)) >= LONG_ROOK) out.push("longRook");
  }
  pos.make(m);
  if (pos.inCheck(victim)) {
    if (!directCheck(pos, to, pos.kings[victim])) out.push("discover");
    if ((role === ROOK || role === CANNON) && rankOf(to) === (victim === RED ? 0 : 9)) out.push("backRank");
  }
  if (role === KNIGHT && forkCount(pos, to, victim) >= 2) out.push("fork");
  pos.unmake(m);
  return out;
}

/** 同步算一步（测试用）。 */
export function bestMove(input, level, opts) {
  return new Search(input, level, opts).run();
}

/** 搜索的分 → 几步杀（正是轮到的一方杀对方，负是被杀；0 没有）。 */
export function mateIn(score) {
  if (Math.abs(score) < MATE - 200) return 0;
  return Math.sign(score) * Math.ceil((MATE - Math.abs(score)) / 2);
}

export { KING };
