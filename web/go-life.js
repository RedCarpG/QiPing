// @ts-check
// 局部死活（docs/primer.md §3.0「活 / 杀」「眼」，docs/go.md G2）：给一块区域（几个空点）和要活的那块棋，穷举谁先走、怎么应，
// 结论是「活 / 死 / 劫」和每个第一手各是什么。不碰 DOM，测试、构建时检查题、以后分析里看大龙都直接用。
//
// 规矩（和死活题书上的一样）：
//   · 只在区域里的空点下（加上搜索中途被提掉的子留下的空点）；区域外当作墙，谁都不去下。所以目标的气要都在区域里（外气写进区域）。
//   · 目标（要活的那几颗子）里有一颗被提掉 → 死；目标的每一块都是 Benson 无条件活（go-tactics.js）→ 活。
//   · 双方连着停一手 → 活（攻的一方提不掉，双活也算活，书上一样）。
//   · 打劫：搜索里不管简单劫的禁着，改成「局面在这条路上重复了 → 劫材多的一方赢」。搜两遍：一遍守的一方劫材无限、一遍攻的一方劫材无限；
//     两遍结论一样就是它，不一样就是「劫」（谁先提到劫看第一手）。摆好的局面本身带的劫（Game.koCell）第一手照常禁。
//   · 节点上限（默认 20 万）：超了结论是 unknown，不瞎猜。
// 置换表只存和路径无关的结论（结论里用到「重复了」的不存），所以同一个局面换一条路走到还是对的。

import { BLACK, EDGE, EMPTY, WHITE, Board, cellOf } from "./go-rules.js";
import { bensonAlive } from "./go-tactics.js";

export const ALIVE = "alive";
export const DEAD = "dead";
export const KO = "ko";
export const UNKNOWN = "unknown";
/** 默认的节点上限：启蒙那几种形（≤ 6 个空点）实测最多约 500 个节点；12 个空点的大眼位约 16 万个（1.6 秒）。超了算 unknown。 */
export const MAX_NODES = 200000;
/** 一条路最长走多少手（超了算 unknown；12 个空点的题实测不到 30）。 */
const MAX_DEPTH = 80;

const LIVE = 1;
const KILL = 0;

class Abort extends Error {}

const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/** 格子号、「E5」→ 格子号。 */
function cellsOf(list, n) {
  return (list ?? []).map((v) => {
    const c = typeof v === "number" ? v : cellOf(v, n);
    if (c === null || c < 0 || c >= n * n) throw new Error(`bad point: ${v}`);
    return c;
  });
}

/**
 * 一次搜索的上下文（一种「劫材」设定）：koWinner 是局面重复时赢的一方（LIVE：守的一方赢劫；KILL：攻的一方赢劫）。
 */
class Solver {
  constructor(root, { defender, allowed, target, forbid, koWinner, maxNodes, counter, connect }) {
    this.root = root;
    this.defender = defender;
    this.attacker = 3 - defender;
    this.allowed = allowed;
    this.target = target;
    this.forbid = forbid;
    this.koWinner = koWinner;
    this.maxNodes = maxNodes;
    this.counter = counter;
    /** 判眼用：目标连成一块就算「活」（眼四周是一块棋），两边停一手时没连上算「死」（只能从眼里连，假眼）。 */
    this.connect = !!connect;
    this.tt = new Map();
    this.path = new Set();
    this.pool = [];
  }

  board(depth) {
    let b = this.pool[depth];
    if (!b) b = this.pool[depth] = new Board(this.root.n);
    return b;
  }

  /** 目标被提了（有一颗不是守方的子了）。 */
  captured(b) {
    for (const p of this.target) if (b.c[p] !== this.defender) return true;
    return false;
  }

  /** 目标都在同一块里。 */
  joined(b) {
    const h = b.head[this.target[0]];
    for (const p of this.target) if (b.head[p] !== h) return false;
    return true;
  }

  /** 双方连着停一手时的结论：判死活是活（攻的一方提不掉）；判眼看连没连上。 */
  ended(b) {
    return !this.connect || this.joined(b) ? LIVE : KILL;
  }

  /** 目标每一块都无条件活（判眼时：连成一块也算）。 */
  alive(b) {
    if (this.connect && this.joined(b)) return true;
    // 先便宜地筛：目标每一块至少两口气才可能有两只眼
    for (const p of this.target) if (b.liberties(b.head[p], 2) < 2) return false;
    const set = bensonAlive(b, this.defender);
    for (const p of this.target) if (!set.has(b.head[p])) return false;
    return true;
  }

  /** 局面 + 轮到谁 + 上一手停没停，拼成一个不超过 2^52 的整数（Board.key() 已经 52 位，再乘 4 会丢掉低位，所以高位截 18 位）。 */
  key(b, color, passed) {
    const flags = (color === BLACK ? 0 : 2) + (passed ? 1 : 0);
    return ((b.h2 & 0x3ffff) * 4 + flags) * 4294967296 + (b.h1 >>> 0);
  }

  /** color 能下的点（区域里、合规则；koBan 是第一手要照常禁的劫点），排好序：提子的、挨着空点多的在前。 */
  moves(b, color, koBan) {
    const out = [];
    const allowed = this.allowed;
    for (let k = 0; k < b.ne; k++) {
      const p = b.empt[k];
      if (!allowed[p]) continue;
      if (color === this.defender && this.forbid[p]) continue;
      b.ko = p === koBan ? p : 0;
      const ok = b.legal(p, color);
      b.ko = 0;
      if (!ok) continue;
      // 排序：能提子的最先；再看四周的空点和目标的气
      let score = 0;
      for (let d = 0; d < 4; d++) {
        const q = p + b.dirs[d];
        const cq = b.c[q];
        if (cq === EMPTY && allowed[q]) score += 2;
        else if (cq === 3 - color && b.liberties(b.head[q], 2) === 1) score += 20;
        else if (cq === this.defender && color === this.attacker) score += 3;
      }
      out.push({ p, score });
    }
    out.sort((a, c) => c.score - a.score);
    return out.map((m) => m.p);
  }

  /**
   * 从 b（轮到 color、passed：上一手是不是停一手）往下搜，回 { r: LIVE / KILL, dep: 结论用没用到「重复了」 }。
   * depth：第几层（用对应的棋盘池）。根上的第一手在 solveLife 里另走（那里照常禁局面带着的劫）。
   */
  search(b, color, passed, depth) {
    if (++this.counter.nodes > this.maxNodes) throw new Abort();
    if (depth > MAX_DEPTH) throw new Abort();
    const key = this.key(b, color, passed);
    const hit = this.tt.get(key);
    // 先查表：在下面两句就结束的局面从来不进表，先查不改结果，省掉约三成的 alive（Benson）
    if (hit !== undefined) return { r: hit, dep: false };
    if (this.captured(b)) return { r: KILL, dep: false };
    if (this.alive(b)) return { r: LIVE, dep: false };
    if (this.path.has(key)) return { r: this.koWinner, dep: true };
    this.path.add(key);
    const want = color === this.defender ? LIVE : KILL;
    let res = null;
    let dep = false;
    try {
      for (const p of this.moves(b, color, 0)) {
        const t = this.board(depth + 1).copyFrom(b);
        t.ko = 0;
        t.play(p, color);
        const child = this.search(t, 3 - color, false, depth + 1);
        if (child.r === want) {
          res = child;
          break;
        }
        dep ||= child.dep;
      }
      if (!res) {
        // 停一手：上一手也是停一手就结束（攻的一方提不掉 → 活）
        const child = passed ? { r: this.ended(b), dep: false } : this.passChild(b, color, depth);
        if (child.r === want) res = child;
        else {
          dep ||= child.dep;
          res = { r: 1 - want, dep };
        }
      }
    } finally {
      this.path.delete(key);
    }
    if (!res.dep) this.tt.set(key, res.r);
    return res;
  }

  passChild(b, color, depth) {
    const t = this.board(depth + 1).copyFrom(b);
    t.ko = 0;
    t.play(0, color);
    return this.search(t, 3 - color, true, depth + 1);
  }
}

/**
 * 局部死活。game：go-rules.js 的 Game（只读）。opts：
 *   region：能下的空点（格子号或「E5」），必给；
 *   target：要活的那几颗子（默认：区域四周和区域里守方的子都算——「这块棋」）；
 *   defender：要活的一方（默认 target 第一颗的颜色；没有 target 时必给）；
 *   toPlay：谁先走（默认 game.turn）；
 *   forbid：守方不许下的点（判眼用：不许自己把眼填了）；
 *   maxNodes：节点上限（默认 MAX_NODES）；
 *   moves：要不要每个第一手都给结论（默认 true；false 只要整体结论，快一些，best 只有找到的第一个）；
 *   open：不查「目标的气都在区域里」（区域外的气就当攻的一方紧不到）；
 *   connect：判眼用（eyeStatus）——目标连成一块就算活，两边停一手时没连上算死。
 * 回 { status（alive / dead / ko / unknown，从守方看；走法最好的那个）, best（达到这个结论的第一手，格子号，−1 是停一手）,
 *     moves（[{ cell, status }]，每个第一手，停一手是 −1）, toPlay, defender, nodes, ms }。
 * 目标的气不全在区域里（攻的一方紧不到外气）抛错。
 */
export function solveLife(game, opts = {}) {
  const t0 = clock();
  const n = game.size;
  const b = game.board;
  const regionCells = cellsOf(opts.region, n);
  if (!regionCells.length) throw new Error("no region given");
  const allowed = new Uint8Array(b.len);
  for (const c of regionCells) allowed[b.pt(c)] = 1;
  // 搜索中途被提掉的子留下的空点也能下
  for (let p = 0; p < b.len; p++) if (b.c[p] === BLACK || b.c[p] === WHITE) allowed[p] = 1;
  let target = cellsOf(opts.target, n).map((c) => b.pt(c));
  let defender = opts.defender ?? (target.length ? b.c[target[0]] : 0);
  if (defender !== BLACK && defender !== WHITE) throw new Error("unknown defender");
  if (!target.length) {
    // 区域里和四周守方的子，连着的整块都算
    const heads = new Set();
    for (const c of regionCells) {
      const p = b.pt(c);
      if (b.c[p] === defender) heads.add(b.head[p]);
      for (const d of b.dirs) if (b.c[p + d] === defender) heads.add(b.head[p + d]);
    }
    for (const h of heads) target.push(...b.stones(h));
  }
  if (!target.length) throw new Error("no defender stones next to the region");
  for (const p of target) if (b.c[p] !== defender) throw new Error("target has stones not of the defender");
  // 目标的气都要在区域里（open：判眼时不查）
  const heads = opts.open ? new Set() : new Set(target.map((p) => b.head[p]));
  for (const h of heads) {
    const libs = [];
    b.liberties(h, 999, libs);
    for (const q of libs)
      if (!allowed[q]) throw new Error(`target liberty outside region: ${b.cell(q)}`);
  }
  const forbid = new Uint8Array(b.len);
  for (const c of cellsOf(opts.forbid, n)) forbid[b.pt(c)] = 1;
  const toPlay = opts.toPlay ?? game.turn;
  // 局面带着的简单劫只禁「轮到的那一方」的第一手
  const koBan = toPlay === game.turn ? b.ko : 0;
  const maxNodes = opts.maxNodes ?? MAX_NODES;
  const counter = { nodes: 0 };
  const root = b.clone();
  root.last = root.last2 = 0;
  const make = (koWinner) =>
    new Solver(root, { defender, allowed, target, forbid, koWinner, maxNodes, counter, connect: !!opts.connect });
  const sDef = make(LIVE);
  const sAtt = make(KILL);
  const statusOf = (a, c) => (a === LIVE && c === LIVE ? ALIVE : a === KILL && c === KILL ? DEAD : KO);
  const rootKey = sDef.key(root, toPlay, false);
  /** 某一个第一手（p 是 0 就是停一手）的结论。 */
  const one = (p) => {
    const run = (s) => {
      s.path.add(rootKey);
      try {
        const t = s.board(1).copyFrom(root);
        t.ko = 0;
        if (p) t.play(p, toPlay);
        else t.play(0, toPlay);
        if (s.captured(t)) return KILL;
        // 第一手停一手 = 「先不管这里」（脱先）：对方接着下；对方也停的话还是轮到这一方，不算两边停一手就结束
        return s.search(t, 3 - toPlay, false, 1).r;
      } finally {
        s.path.delete(rootKey);
      }
    };
    try {
      return statusOf(run(sDef), run(sAtt));
    } catch (e) {
      if (e instanceof Abort) return UNKNOWN;
      throw e;
    }
  };
  // 一开始就定了的（已经提了、已经无条件活）
  let status;
  const moves = [];
  if (sDef.captured(root)) status = DEAD;
  else if (sDef.alive(root)) status = ALIVE;
  const want = toPlay === defender ? [ALIVE, KO, UNKNOWN, DEAD] : [DEAD, KO, UNKNOWN, ALIVE];
  if (!status) {
    const first = sDef.moves(root, toPlay, koBan);
    const list = [...first, 0];
    if (opts.moves === false) {
      // 只要整体结论：找到最好的就停
      for (const p of list) {
        const s = one(p);
        moves.push({ cell: p ? root.cell(p) : -1, status: s });
        if (s === want[0]) break;
      }
    } else for (const p of list) moves.push({ cell: p ? root.cell(p) : -1, status: one(p) });
    status = want.find((w) => moves.some((m) => m.status === w)) ?? UNKNOWN;
  }
  const best = moves.filter((m) => m.status === status).map((m) => m.cell);
  return { status, best, moves, toPlay, defender, nodes: counter.nodes, ms: clock() - t0 };
}

/**
 * 判眼（启蒙第五课，构建题时证「真眼 / 假眼」用）：cell 这个空点是不是 color 的眼、真的还是假的。
 * 回 "none"（四周不全是 color 的子或边）/ "real"（真眼）/ "false"（假眼）/ "ko"（看劫）/ "unknown"（超了节点上限）。
 * 做法：四周只有一块棋 → 真眼。几块棋 → 局部搜索：对方先走，守方不许填这一点；守方能在区域里把四周几块连成一块（或者都无条件活）
 * 就是真眼；对方能提掉其中一块、或者守方连不上（只能从眼里连）就是假眼。
 * region 不给：这一点的斜角、四周那几块棋离它两路以内的气（够书上常见的假眼形；特殊的形自己给 region）。
 * 只在区域里看连不连得上：绕一大圈才连上的（环形）会判成假眼，那种形自己给 region。
 */
export function eyeStatus(game, cell, color, opts = {}) {
  const b = game.board;
  const n = game.size;
  const p = b.pt(cell);
  if (b.c[p] !== EMPTY) return "none";
  const heads = new Set();
  for (const d of b.dirs) {
    const cq = b.c[p + d];
    if (cq === EDGE) continue;
    if (cq !== color) return "none";
    heads.add(b.head[p + d]);
  }
  if (heads.size <= 1) return "real";
  let region = opts.region ? cellsOf(opts.region, n).map((c) => b.pt(c)) : null;
  if (!region) {
    const set = new Set([p]);
    for (const d of b.diag) if (b.c[p + d] === EMPTY) set.add(p + d);
    const W = b.W;
    for (const h of heads) {
      const libs = [];
      b.liberties(h, 999, libs);
      for (const q of libs) {
        const dist = Math.abs((q % W) - (p % W)) + Math.abs(Math.floor(q / W) - Math.floor(p / W));
        if (dist <= 2) set.add(q);
      }
    }
    region = [...set];
  }
  const target = [...heads].flatMap((h) => b.stones(h));
  // 四周那几块的外气（区域外的）攻的一方够不着：只问「在区域里提不提得掉」，所以不查气是不是都在区域里（open）
  const res = solveLife(game, {
    open: true,
    connect: true,
    region: region.map((q) => b.cell(q)),
    target: target.map((q) => b.cell(q)),
    defender: color,
    toPlay: 3 - color,
    forbid: [cell],
    maxNodes: opts.maxNodes,
  });
  return res.status === ALIVE ? "real" : res.status === DEAD ? "false" : res.status;
}
