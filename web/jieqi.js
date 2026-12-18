// @ts-check
// 揭棋（docs/board-games/journey-design.md §4.9、plan-done.md §9 R5）：开局摆暗子、公开局面（给她的引擎的「不偷看」视图）、被吃的暗子翻不翻、
// 她下揭棋的引擎。规则本身（暗子按位置走、走一步翻开、士象自由）在 xiangqi-rules.js 的 Position 里（HIDDEN 那一位）。
// 不碰 DOM：页面、插件、测试、bench 都用这一份。
//
// 规则（R5 采用的，来源和没核对的几条见 README「揭棋」）：
// - 将帅明着；每方另外 15 个子扣着，在本方原来的 15 个位置上随机放（种子定，同一个种子摆出来一样）。
// - 暗子按它站的位置的那种子走一步（马位按马走、蹩腿照算；炮位按炮走、隔子打；士位只在九宫；象位不过河），走完翻开，
//   以后按真身份走。暗子能将军、能吃子，也能被吃。
// - 翻开的士、象：默认照象棋本来的规矩（士只在九宫里斜走、象不过河；翻在九宫外的士走不动）；「士象自由」（新局笺的细则、
//   游历的卡）：翻开的士斜走一格哪里都去、象能过河（Position.xr 的 free）。
// - 被吃的暗子默认翻开给双方看；「暗着吃」：被吃的暗子不翻，谁都不知道是什么（对局结束翻开）。
// - 别的照象棋（将死、困毙算输，长将长捉不许，60 回合不吃子和）；暗子都当能进攻（不判「无进攻子力」）。
//
// 不偷看：jieqiView 只给「哪一格有个暗子」和「还没露面的子一共有哪些」（pool），不给哪个暗子是什么；JieqiSearch 只收这个视图
// （FEN 里带「*」真身份的会直接报错）。test/jieqi.test.ts：暗子身份全换一遍（剩下的子一样），她这一步不变。

import { MATE, PST, VALUE } from "./xiangqi-engine.js";
import { toChinese } from "./xiangqi-notation.js";
import { ADVISOR, BISHOP, BLACK, CANNON, Game, HIDDEN, KING, KNIGHT, PAWN, Position, RED, ROOK, START_FEN, colorOf, nameOf, piece, startRole, typeOf } from "./xiangqi-rules.js";
import { JIEQI_XR_FLAGS, jieqiRulesOf } from "./games/xiangqi/variants.js";

/** @typedef {import("./xiangqi-rules.js").XRules} XRules */

export { HIDDEN };

/**
 * 揭棋的规则开关：free 士象自由（双方，或 [红, 黑]），dark 暗着吃（被吃的暗子不翻），legless 马不蹩腿（翻开的马，双方），pawn 过河兵（翻开的兵没过河也能横走，双方），
 * sides 哪方扣着（游历「翻她」只扣她那一方）。
 * free、dark 是象棋花样表里 layer "jieqi" 的那几条，legless、pawn 是 layer "xr"、for 写了 "jieqi" 的（web/games/xiangqi/variants.js），一条都不开就是下面这份。
 */
export const JQ_DEFAULT = /** @type {Required<import("./jieqi.js").JieqiRules>} */ ({ ...jieqiRulesOf([]), sides: [true, true] });

function rng32(seed) {
  let a = seed >>> 0 || 0x2545f491;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** 字符串 → 种子（页面开局用 Date.now() 也行，测试用固定的）。 */
export function seedOf(text) {
  let h = 2166136261;
  for (const ch of String(text)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}

/**
 * 摆一盘揭棋：从 base（默认开局；游历的「让她一车」这类改过的也行）把要扣的那一方站在开局位置上的子（除了将帅）
 * 扣过来，真身份在这些位置之间按种子洗一遍。回 FEN（暗子写「*」+ 真身份）。
 */
export function dealFen(seed, { base = START_FEN, sides = [true, true] } = {}) {
  const pos = new Position(base);
  const rnd = rng32(seed);
  for (const color of [RED, BLACK]) {
    if (!sides[color]) continue;
    const at = [];
    for (let s = 0; s < 90; s++) {
      const p = pos.cells[s];
      if (!p || colorOf(p) !== color || typeOf(p) === KING) continue;
      if (startRole(s) && startRole(s) !== KING && ownHalf(s, color)) at.push(s);
    }
    const types = at.map((s) => typeOf(pos.cells[s]));
    for (let k = types.length - 1; k > 0; k--) {
      const j = Math.floor(rnd() * (k + 1));
      [types[k], types[j]] = [types[j], types[k]];
    }
    at.forEach((s, k) => (pos.cells[s] = piece(color, types[k]) | HIDDEN));
  }
  return pos.fen();
}

const ownHalf = (s, color) => (color === RED ? s < 45 : s >= 45);

/** 揭棋给 Game 的规则开关（Position.xr）：士象自由、过河兵这类整盘的开关；合上游历别的卡（xr 的 c 每方一份）。 */
/**
 * @param {import("./jieqi.js").JieqiRules} [rules]
 * @param {XRules | null} [xr]
 * @returns {XRules | null}
 */
export function jieqiXr(rules = JQ_DEFAULT, xr = null) {
  const free = Array.isArray(rules.free) ? rules.free : [!!rules.free, !!rules.free];
  const both = JIEQI_XR_FLAGS.filter((f) => /** @type {Record<string, unknown>} */ (rules)[f] === true);
  if (!free[0] && !free[1] && !both.length) return xr;
  const c = [0, 1].map((k) => {
    const add = Object.fromEntries([...(free[k] ? ["free"] : []), ...both].map((f) => [f, true]));
    return Object.keys(add).length ? { ...(xr?.c?.[k] ?? {}), ...add } : (xr?.c?.[k] ?? null);
  });
  return /** @type {XRules} */ ({ ...(xr ?? {}), c });
}

/** 一盘揭棋（页面、插件都用）：Game 带上揭棋的开局和规则。 */
/** @param {{ seed?: number, rules?: import("./jieqi.js").JieqiRules, base?: string, xr?: XRules | null }} [opts] */
export function newJieqi({ seed, rules = JQ_DEFAULT, base, xr = null } = {}) {
  const fen = dealFen(seed ?? 1, { base, sides: rules.sides ?? [true, true] });
  return new Game({ fen, xr: jieqiXr(rules, xr) });
}

/** 这个 FEN 是揭棋吗（有暗子）。 */
export const isJieqiFen = (fen) => /[*xX]/.test(String(fen ?? "").split(/\s+/)[0]);

/**
 * 每一步翻出来的、被吃的（给记谱、复盘、被吃的子那一栏用）：steps[k] = { flip: 翻出来的兵种或 0, cap: 被吃的子（带 HIDDEN 的是暗子）,
 * capShown: 被吃的那个暗子翻没翻（dark 时不翻）}。
 */
/**
 * @param {string} startFen
 * @param {number[]} moves
 * @param {import("./jieqi.js").JieqiRules} [rules]
 */
export function jieqiSteps(startFen, moves, rules = JQ_DEFAULT) {
  const pos = new Position(startFen);
  const out = [];
  for (const m of moves) {
    const p = pos.cells[m & 127];
    const cap = pos.cells[m >> 7];
    out.push({ flip: p & HIDDEN ? typeOf(p) : 0, cap, capShown: !!cap && (!(cap & HIDDEN) || !rules.dark) });
    pos.make(m);
  }
  return out;
}

/** 一步的记谱：暗子写「暗马二进三（车）」——括号里是翻出来的。 */
export function jieqiText(cells, m) {
  const p = cells[m & 127];
  const t = toChinese(cells, m);
  return p & HIDDEN && typeOf(p) ? `${t}（${nameOf(piece(colorOf(p), typeOf(p)))}）` : t;
}

/**
 * 不偷看的视图：fen 里暗子都写 x / X，pool[color][type] 是这一方还没露面的子（暗子 + 暗着吃掉的）各有几个。
 * 只用公开的事：开局扣着的那些子一共有哪些（谁都知道），减去已经翻开的、被吃时翻开的。
 */
/** @param {import("./jieqi.js").JieqiRules} [rules] */
export function jieqiView(game, rules = JQ_DEFAULT) {
  const pos = new Position(game.startFen);
  const pool = [new Int8Array(8), new Int8Array(8)];
  for (let s = 0; s < 90; s++) {
    const p = pos.cells[s];
    if (p & HIDDEN) pool[colorOf(p)][typeOf(p)]++;
  }
  for (const m of game.moves) {
    const p = pos.cells[m & 127];
    const cap = pos.cells[m >> 7];
    if (p & HIDDEN) pool[colorOf(p)][typeOf(p)]--;
    if (cap & HIDDEN && !rules.dark) pool[colorOf(cap)][typeOf(cap)]--;
    pos.make(m);
  }
  return {
    fen: publicFen(game.pos),
    pool: pool.map((a) => [...a]),
    xr: game.pos.xr ?? null,
    legal: game.legalMoves(),
  };
}

/** 局面的公开 FEN：暗子写 x / X（不带真身份）。 */
export function publicFen(pos) {
  return pos.fen().replace(/\*([a-zA-Z])/g, (_, ch) => (ch === ch.toUpperCase() ? "X" : "x"));
}

// ── 她的引擎 ─────────────────────────────────
//
// 暗子的期望价值：这一方还没露面的子里各兵种的比例 × 子力，加起来（开局 15 个暗子：(2 仕 + 2 相) × 200 + 2 马 × 400 +
// 2 车 × 900 + 2 炮 × 450 + 5 兵 × 100 = 4800 / 15 = 320 分，比一个马少一点）；暗子不加位置分。吃掉一个暗子按这个数算。
// 翻开是「机会节点」：暗子走一步，按还没露面的各兵种的比例一种种翻（翻成车的概率 = 剩下的车 / 剩下的子），每种往下搜，
// 按比例加起来就是这一步的分（期望）。根上一层照算满；树里面再遇到翻子少搜一层（不然开局一层就要乘 6）。
// 静态搜索（只搜吃子）里暗子去吃子也按比例一种种翻，再往下只看吃子。
// 档：手下留情 0.3 秒、最多 2 层，差 120 分以内随手挑；认真 1.5 秒；全力 3 秒（棋逢对手照认真）。

const LEVEL_MS = { easy: 300, normal: 1500, hard: 3000 };
const LEVEL_DEPTH = { easy: 2, normal: 12, hard: 12 };
const LEVEL_MARGIN = { easy: 120, normal: 10, hard: 0 };
const INF = 32000;
const TT_SIZE = 1 << 16;
const TYPES = [ADVISOR, BISHOP, KNIGHT, ROOK, CANNON, PAWN];
/** 机会节点的窗口放宽多少。 */
const SLACK = 400;
/** 静态搜索每走过这么多个结点让出一次（2 的幂）：一段时间片不会超出太多。 */
export const QS_YIELD = 256;

/** 一方暗子的期望子力（pool 是这一方还没露面的各兵种）。 */
export function hiddenWorth(pool) {
  let n = 0;
  let v = 0;
  for (const t of TYPES) {
    n += pool[t];
    v += pool[t] * VALUE[t];
  }
  return n ? v / n : 0;
}

export class JieqiSearch {
  /**
   * view：jieqiView 回的（不偷看）；level：easy / normal / hard（adaptive 照 normal）。
   * opts：rng、now、budgetMs、maxDepth。
   */
  constructor(view, level = "normal", opts = {}) {
    if (String(view.fen).includes("*")) throw new Error("她的引擎不收真身份（揭棋只给公开局面）");
    this.level = level in LEVEL_MS ? level : "normal";
    this.rng = opts.rng ?? Math.random;
    this.now = opts.now ?? (() => performance.now());
    this.pos = new Position(view.fen);
    if (view.xr) this.pos.xr = view.xr;
    this.pool = [Int8Array.from(view.pool[0]), Int8Array.from(view.pool[1])];
    this.rootMoves = view.legal ? [...view.legal] : this.pos.legalMoves();
    this.budget = opts.budgetMs ?? LEVEL_MS[this.level];
    this.maxDepth = opts.maxDepth ?? LEVEL_DEPTH[this.level];
    this.margin = LEVEL_MARGIN[this.level];
    this.root = this.pos.side;
    this.tt = new Int32Array(TT_SIZE * 4);
    this.moveBuf = Array.from({ length: 72 }, () => new Int32Array(128));
    this.nodes = 0;
    this.done = false;
    this.best = null;
    /** @type {{ move: number, score: number, depth: number } | null} 算完的最深一层 */
    this.completed = null;
    this.started = this.now();
    this.deadline = this.started + this.budget;
    this.stopped = false;
    this.it = this.search();
  }

  step(sliceMs = 12) {
    if (this.done) return true;
    const end = Math.min(this.deadline, this.now() + sliceMs);
    while (!this.done) {
      if (this.now() >= this.deadline) {
        this.stopped = true;
        const c = this.completed;
        this.finish(c ? c.move : (this.rootMoves[0] ?? -1), c ? c.score : 0, c ? c.depth : 0);
        break;
      }
      const r = this.it.next();
      if (r.done) break;
      if (this.now() >= end) break;
    }
    return this.done;
  }

  run() {
    while (!this.step(1e9));
    return this.best;
  }

  finish(move, score, depth) {
    if (this.done) return;
    const mate = Math.abs(score) >= MATE - 200 ? Math.sign(score) * Math.ceil((MATE - Math.abs(score)) / 2) : 0;
    this.best = { move, score, depth, mate, note: "search", nodes: this.nodes, ms: this.now() - this.started, pv: move >= 0 ? [move] : [] };
    this.done = true;
  }

  /** 估值（轮到的一方看）：明子 = 子力 + 位置表；暗子 = 期望子力（hiddenWorth）。 */
  evaluate() {
    const cells = this.pos.cells;
    const hw = [hiddenWorth(this.pool[0]), hiddenWorth(this.pool[1])];
    let s = 0;
    for (let q = 0; q < 90; q++) {
      const p = cells[q];
      if (!p) continue;
      const v = p & HIDDEN ? hw[(p >> 3) & 1] : PST[(p & 15) * 90 + q];
      s += p & 8 ? -v : v;
    }
    return (this.pos.side === RED ? s : -s) | 0;
  }

  worth(p) {
    if (!p) return 0;
    if (p & HIDDEN) return hiddenWorth(this.pool[(p >> 3) & 1]);
    return (p & 7) === KING ? 5000 : VALUE[p & 7];
  }

  /**
   * 暗子走 m 的机会节点：按比例一种种翻、往下搜，回期望分（轮到的一方看）。每种翻法用 [alpha − 400, beta + 400] 的窗口搜
   * （出了窗口的按边上的分算：期望差一点，但能剪枝）。
   */
  *chance(m, depth, ply, alpha = -INF, beta = INF) {
    const pos = this.pos;
    const color = pos.side;
    const pool = this.pool[color];
    let n = 0;
    for (const t of TYPES) n += pool[t];
    if (!n) return null;
    let sum = 0;
    for (const t of TYPES) {
      const k = pool[t];
      if (!k) continue;
      pool[t]--;
      pos.make(m, t);
      const lo = alpha <= -INF + 1000 ? -INF : alpha - SLACK;
      const hi = beta >= INF - 1000 ? INF : beta + SLACK;
      const v = -(yield* this.pvs(depth, -hi, -lo, ply + 1));
      pos.unmake(m);
      pool[t]++;
      sum += (k / n) * v;
      if (this.stopped) return 0;
    }
    return Math.round(sum);
  }

  /** 走 m 合法吗（走了自己的将安全；暗子翻成什么都一样，拿 PAWN 试）。 */
  legal(m) {
    const pos = this.pos;
    const mover = pos.side;
    pos.make(m, PAWN);
    const ok = !pos.inCheck(mover);
    pos.unmake(m);
    return ok;
  }

  order(buf, n, ttMove) {
    const cells = this.pos.cells;
    const sc = new Array(n);
    for (let k = 0; k < n; k++) {
      const m = buf[k];
      sc[k] = m === ttMove ? 1e9 : cells[m >> 7] ? 1e6 + this.worth(cells[m >> 7]) * 8 - this.worth(cells[m & 127]) / 8 : 0;
    }
    const idx = [...Array(n).keys()].sort((a, b) => sc[b] - sc[a]);
    return idx.map((k) => buf[k]);
  }

  /**
   * 静态搜索：只搜吃子（被将时搜解将）。暗子去吃子按比例翻，翻完往下不再让暗子吃子（hush），免得一层层乘下去。
   * 翻子一种种乘下去，一次静态搜索能有几十万个结点（吃过子、线打开以后最多），所以这里也让出时间片（每 QS_YIELD 个结点）。
   */
  *qsearch(alpha, beta, ply, qd, hush = false) {
    this.nodes++;
    if ((this.nodes & (QS_YIELD - 1)) === 0) yield;
    const pos = this.pos;
    const mover = pos.side;
    if ((this.nodes & 4095) === 0 && this.now() >= this.deadline) this.stopped = true;
    if (this.stopped) return 0;
    // 解将只在第一层算（再往下被将了按静态估值，不然翻子 × 解将一层层乘）
    const inCheck = qd === 0 && pos.inCheck(mover);
    let best;
    if (inCheck) best = -(MATE - ply);
    else {
      const stand = this.evaluate();
      if (stand >= beta || qd > 5 || ply >= 64) return stand;
      if (stand > alpha) alpha = stand;
      best = stand;
    }
    if (ply >= 64) return this.evaluate();
    const buf = this.moveBuf[ply];
    const n = pos.generate(buf, !inCheck);
    const list = this.order(buf, n, 0);
    let legal = 0;
    for (const m of list) {
      const hid = pos.cells[m & 127] & HIDDEN;
      if (hid && hush && !inCheck) continue;
      if (!this.legal(m)) continue;
      legal++;
      let v;
      if (hid) v = yield* this.flipQs(m, ply, qd);
      else {
        pos.make(m);
        v = -(yield* this.qsearch(-beta, -alpha, ply + 1, qd + 1, hush));
        pos.unmake(m);
      }
      if (v > best) {
        best = v;
        if (v > alpha) {
          alpha = v;
          if (v >= beta) break;
        }
      }
    }
    if (inCheck && !legal) return -(MATE - ply);
    return best;
  }

  /** 静态搜索里暗子走 m：按比例翻，每种往下只看明子吃子。 */
  *flipQs(m, ply, qd) {
    const pos = this.pos;
    const pool = this.pool[pos.side];
    let n = 0;
    for (const t of TYPES) n += pool[t];
    if (!n) return -INF;
    let sum = 0;
    for (const t of TYPES) {
      const k = pool[t];
      if (!k) continue;
      pool[t]--;
      pos.make(m, t);
      sum += (k / n) * -(yield* this.qsearch(-INF, INF, ply + 1, qd + 1, true));
      pos.unmake(m);
      pool[t]++;
    }
    return Math.round(sum);
  }

  *pvs(depth, alpha, beta, ply) {
    if (depth <= 0) return yield* this.qsearch(alpha, beta, ply, 0);
    if ((++this.nodes & 63) === 0) yield;
    const pos = this.pos;
    if (ply >= 64) return this.evaluate();
    const e = (pos.lo & (TT_SIZE - 1)) * 4;
    let ttMove = 0;
    if (this.tt[e] === pos.hi) {
      ttMove = this.tt[e + 1];
      // 表里只存算准了的分（窗口里面的）；够深就直接用（杀分和层数有关，不用）
      const v = this.tt[e + 2];
      if (this.tt[e + 3] >= depth && Math.abs(v) < MATE - 200) return v;
    }
    const buf = this.moveBuf[ply];
    const n = pos.generate(buf, false);
    const list = this.order(buf, n, ttMove);
    let best = -INF;
    let bestMove = 0;
    let legal = 0;
    const alpha0 = alpha;
    for (const m of list) {
      if (!this.legal(m)) continue;
      legal++;
      let v;
      if (pos.cells[m & 127] & HIDDEN) {
        // 树里面的翻子少搜一层
        v = yield* this.chance(m, Math.max(0, depth - 2), ply, alpha, beta);
        if (v === null) continue;
      } else {
        pos.make(m);
        v = -(yield* this.pvs(depth - 1, -beta, -alpha, ply + 1));
        pos.unmake(m);
      }
      if (this.stopped) return 0;
      if (v > best) {
        best = v;
        bestMove = m;
        if (v > alpha) {
          alpha = v;
          if (v >= beta) break;
        }
      }
    }
    if (!legal) return -(MATE - ply);
    if (best > alpha0 && best < beta) {
      this.tt[e] = pos.hi;
      this.tt[e + 1] = bestMove;
      this.tt[e + 2] = best;
      this.tt[e + 3] = depth;
    } else if (this.tt[e] !== pos.hi) {
      this.tt[e] = pos.hi;
      this.tt[e + 1] = bestMove;
      this.tt[e + 2] = 0;
      this.tt[e + 3] = -1;
    }
    return best;
  }

  *search() {
    const moves = this.rootMoves;
    if (!moves.length) return this.finish(-1, -MATE, 0);
    const pos = this.pos;
    let order = this.order(Int32Array.from(moves), moves.length, 0).map((m) => ({ move: m, score: 0 }));
    for (let depth = 1; depth <= this.maxDepth; depth++) {
      let bestScore = -INF;
      for (const e of order) {
        const m = e.move;
        // 根上：比最好的差出余地以外的不用算准（零窗口试一下）
        const floor = bestScore <= -INF ? -INF : bestScore - this.margin - 1;
        let v;
        if (pos.cells[m & 127] & HIDDEN) v = yield* this.chance(m, depth - 1, 0, floor, INF);
        else {
          pos.make(m);
          v = -(yield* this.pvs(depth - 1, -INF, -floor, 1));
          pos.unmake(m);
        }
        if (this.stopped) return;
        e.score = v ?? -INF;
        if (e.score > bestScore) bestScore = e.score;
      }
      order = [...order].sort((a, b) => b.score - a.score);
      this.completed = { move: this.choose(order, bestScore), score: bestScore, depth };
      if (Math.abs(bestScore) >= MATE - 200) break;
      if (order.length === 1) break;
      if (this.now() - this.started > this.budget * 0.4) break;
    }
    const c = /** @type {{ move: number, score: number, depth: number }} */ (this.completed); // 至少算完了一层
    this.finish(c.move, c.score, c.depth);
  }

  /** 按档挑：全力取最好；认真差不到 10 分的里随便一个；手下留情差 120 分以内按分随机。 */
  choose(order, bestScore) {
    const margin = this.margin;
    if (!margin || Math.abs(bestScore) >= MATE - 200) return order[0].move;
    const pool = order.filter((e) => e.score >= bestScore - margin);
    const w = pool.map((e) => e.score - (bestScore - margin) + 1);
    let r = this.rng() * w.reduce((a, b) => a + b, 0);
    for (let k = 0; k < pool.length; k++) if ((r -= w[k]) < 0) return pool[k].move;
    return pool[0].move;
  }
}

/** 同步算一步（测试、插件核对用）。 */
export function jieqiBest(view, level, opts) {
  return new JieqiSearch(view, level, opts).run();
}

/** 局势（红减黑，揭棋的「形势」那一栏、她答求和用）：公开视图的静态估值。 */
export function jieqiBalance(view) {
  const s = new JieqiSearch({ ...view, legal: [] }, "normal", { maxDepth: 0, now: () => 0 });
  const v = s.evaluate();
  return s.pos.side === RED ? v : -v;
}

export { ADVISOR, BISHOP, CANNON, KNIGHT, PAWN, ROOK };
