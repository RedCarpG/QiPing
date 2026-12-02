// @ts-check
// 象棋的杀法求解器（docs/board-games/journey-design.md §4.3「象棋（R3）」）：N 步杀（连将杀先搜，再放开到所有着）、守和（N 回合不被杀）。
// 规则照 docs/xiangqi.md §1：困毙算输（轮到的一方没有合法着就输，不管被没被将）；长将不许——最短的杀里不会有重复局面
// （有的话截掉那一圈就更短），所以「N 步内有没有杀」不用管重复，求最短杀时不碍事。
// 带规则卡（Position.xr，web/xiangqi-rules.js）时照卡走：「你的规则」只改你那一方的走法，她应的时候照她那一方的走。
//
// 搜索是生成器（每 256 个节点让一次），页面切片跑（关卡开始时再证、你每一步核对），生成、复查脚本和单测同步跑（run）。
// 节点超了 nodeLimit 抛 Unknown，run() 回 undefined（「算不清」）。不碰 DOM。
//
// 题的格式（web/puzzles/xiangqi-mate.json、xiangqi-hold.json）：攻方（你）一律是红、在下面，fen 里轮到红走。
//   杀：{ id, fen, n（几步杀，你走几步）, first（第一步 ICCS）, level（1–5）, src（self 自对弈 · rand 随机残局）, seed, full（放开到所有着也证过） }
//   守：{ id, fen（轮到你、你是守方）, n（守几个回合）, exact（几个回合内证过没有强制杀）, lose（第一步有几成会很快被杀）, level, src, seed }

import { KING, Position, RED, colorOf, fromOf, iccs, parseIccs, toOf, typeOf } from "../xiangqi-rules.js";

export class Unknown extends Error {}

const TT_BITS = 18;

/**
 * 一个局面上的求解器。pos：Position（带 xr）；攻方 = 根上轮到走的一方。
 * opts：nodeLimit（默认 2e6）、checksOnly（只走将军着：连将杀）。
 */
export class XqSolver {
  constructor(pos, opts = {}) {
    this.pos = pos;
    this.att = pos.side;
    this.def = pos.side ^ 1;
    this.nodeLimit = opts.nodeLimit ?? 2_000_000;
    this.checksOnly = opts.checksOnly ?? true;
    this.nodes = 0;
    // 置换表：键（lo, hi）→ 在这个局面（轮到攻方）已经证过「n 步内能杀」的最小 n、证过「n 步内杀不了」的最大 n
    this.tLo = new Int32Array(1 << TT_BITS);
    this.tHi = new Int32Array(1 << TT_BITS);
    this.tYes = new Uint8Array(1 << TT_BITS);
    this.tNo = new Uint8Array(1 << TT_BITS);
    this.tMode = new Uint8Array(1 << TT_BITS);
    this.bufs = Array.from({ length: 24 }, () => new Array(128));
  }

  /** 跑一个生成器到底（同步）：节点超了回 undefined。 */
  run(gen) {
    try {
      for (;;) {
        const x = gen.next();
        if (x.done) return x.value;
      }
    } catch (e) {
      if (e instanceof Unknown) return undefined;
      throw e;
    }
  }

  tick() {
    if (++this.nodes > this.nodeLimit) throw new Unknown("节点超了");
  }

  /** 轮到的一方的合法着（数组）。 */
  legal(ply = 0) {
    const pos = this.pos;
    const buf = this.bufs[Math.min(ply, 23)];
    const n = pos.generate(buf);
    const out = [];
    const me = pos.side;
    for (let k = 0; k < n; k++) {
      const m = buf[k];
      pos.make(m);
      if (!pos.inCheck(me)) out.push(m);
      pos.unmake(m);
    }
    return out;
  }

  /** 轮到的一方有没有合法着（找到一个就停）。 */
  hasMove(ply = 0) {
    const pos = this.pos;
    const buf = this.bufs[Math.min(ply, 23)];
    const n = pos.generate(buf);
    const me = pos.side;
    for (let k = 0; k < n; k++) {
      const m = buf[k];
      pos.make(m);
      const ok = !pos.inCheck(me);
      pos.unmake(m);
      if (ok) return true;
    }
    return false;
  }

  slot() {
    return this.pos.lo & ((1 << TT_BITS) - 1);
  }

  probe(n) {
    const i = this.slot();
    const pos = this.pos;
    const mode = this.checksOnly ? 1 : 2;
    if (this.tLo[i] !== pos.lo || this.tHi[i] !== pos.hi || this.tMode[i] !== mode) return null;
    if (this.tYes[i] && this.tYes[i] <= n) return true;
    if (this.tNo[i] >= n) return false;
    return null;
  }

  store(n, yes) {
    const i = this.slot();
    const pos = this.pos;
    const mode = this.checksOnly ? 1 : 2;
    if (this.tLo[i] !== pos.lo || this.tHi[i] !== pos.hi || this.tMode[i] !== mode) {
      this.tLo[i] = pos.lo;
      this.tHi[i] = pos.hi;
      this.tMode[i] = mode;
      this.tYes[i] = 0;
      this.tNo[i] = 0;
    }
    if (yes) this.tYes[i] = this.tYes[i] ? Math.min(this.tYes[i], n) : n;
    else this.tNo[i] = Math.max(this.tNo[i], n);
  }

  /** 攻方的候选着：将军的在前（对方应法少的先），连将杀时只要将军的；放开时后面接吃子、别的。 */
  attackMoves(ply) {
    const pos = this.pos;
    const me = pos.side;
    const checks = [];
    const rest = [];
    for (const m of this.legal(ply)) {
      const cap = pos.cells[toOf(m)];
      pos.make(m);
      const check = pos.inCheck(me ^ 1);
      if (check) checks.push([m, this.replies(ply + 1)]);
      else if (!this.checksOnly) rest.push([m, cap ? 0 : 1]);
      pos.unmake(m);
    }
    checks.sort((a, b) => a[1] - b[1]);
    rest.sort((a, b) => a[1] - b[1]);
    return [...checks.map((x) => x[0]), ...rest.map((x) => x[0])];
  }

  /** 轮到的一方有几个合法着（排序用，最多数到 8）。 */
  replies(ply) {
    const pos = this.pos;
    const buf = this.bufs[Math.min(ply, 23)];
    const n = pos.generate(buf);
    const me = pos.side;
    let c = 0;
    for (let k = 0; k < n && c < 8; k++) {
      pos.make(buf[k]);
      if (!pos.inCheck(me)) c++;
      pos.unmake(buf[k]);
    }
    return c;
  }

  /** 轮到攻方：n 步（攻方走 n 步）以内能不能杀（困毙也算）。 */
  *win(n, ply = 0) {
    this.tick();
    if ((this.nodes & 255) === 0) yield;
    const t = this.probe(n);
    if (t !== null) return t;
    const pos = this.pos;
    let found = false;
    if (n === 1) {
      // 最后一步：走完对方没有合法着（将死、困毙）。连将杀只看将军的；放开时闲着也可能困毙
      for (const m of this.legal(ply)) {
        pos.make(m);
        const check = pos.inCheck(pos.side);
        const done = (check || !this.checksOnly) && !this.hasMove(ply + 1);
        pos.unmake(m);
        if (done) {
          found = true;
          break;
        }
      }
    } else {
      for (const m of this.attackMoves(ply)) {
        pos.make(m);
        const ok = yield* this.lose(n - 1, ply + 1);
        pos.unmake(m);
        if (ok) {
          found = true;
          break;
        }
      }
    }
    this.store(n, found);
    return found;
  }

  /** 轮到守方：攻方再走 n 步以内一定能杀（守方怎么应都不行）。n = 0 时就看守方现在有没有着。 */
  *lose(n, ply) {
    this.tick();
    const pos = this.pos;
    const moves = this.legal(ply);
    if (!moves.length) return true;
    if (n <= 0) return false;
    for (const m of moves) {
      pos.make(m);
      const ok = yield* this.win(n, ply + 1);
      pos.unmake(m);
      if (!ok) return false;
    }
    return true;
  }

  /** 最短几步杀（≤ max）；杀不了回 Infinity。 */
  *dist(max, ply = 0) {
    for (let k = 1; k <= max; k++) if (yield* this.win(k, ply)) return k;
    return Infinity;
  }

  /** 轮到守方：攻方最快几步杀（每一应取最顽强的那个）；回 { dist, reply }。dist Infinity：有一应能解。 */
  *stubborn(max, ply = 0) {
    const pos = this.pos;
    const moves = this.legal(ply);
    if (!moves.length) return { dist: 0, reply: null };
    let best = { dist: -1, reply: null };
    for (const m of moves) {
      pos.make(m);
      const d = yield* this.dist(max, ply + 1);
      pos.unmake(m);
      if (d > best.dist) best = { dist: d, reply: m };
      if (d === Infinity) break;
    }
    return best;
  }
}

/** 一道题的局面（带 xr）。 */
export function positionOf(p, xr = null) {
  const pos = new Position(p.fen);
  pos.xr = xr;
  return pos;
}

/**
 * 证一道杀题（生成器）：n 步杀、不是更少步、第一步唯一。
 * mode：checks 只在连将杀里证 · full 放开到所有着。回 { ok, why?, first?, nodes }。
 */
export function* proveMate(p, { xr = null, mode = "checks", nodeLimit = 2_000_000 } = {}) {
  const pos = positionOf(p, xr);
  const s = new XqSolver(pos, { checksOnly: mode === "checks", nodeLimit });
  if (pos.side !== RED) return { ok: false, why: "轮到的不是红" };
  if (!(yield* s.win(p.n))) return { ok: false, why: `${p.n} 步杀不了`, nodes: s.nodes };
  if (p.n > 1 && (yield* s.win(p.n - 1))) return { ok: false, why: `${p.n - 1} 步就能杀`, nodes: s.nodes };
  const wins = [];
  for (const m of s.checksOnly ? s.attackMoves(0) : s.legal(0)) {
    pos.make(m);
    const check = pos.inCheck(pos.side);
    const ok = (s.checksOnly && !check) ? false : p.n === 1 ? !s.hasMove(1) && (check || !s.checksOnly) : yield* s.lose(p.n - 1, 1);
    pos.unmake(m);
    if (ok) wins.push(m);
    if (wins.length > 1) break;
  }
  if (wins.length !== 1) return { ok: false, why: wins.length ? "第一步不唯一" : "找不到第一步", nodes: s.nodes };
  if (p.first && iccs(wins[0]) !== p.first) return { ok: false, why: `第一步是 ${iccs(wins[0])}，不是 ${p.first}`, nodes: s.nodes };
  return { ok: true, first: iccs(wins[0]), nodes: s.nodes };
}

/** 同步证（复查、生成用）：节点超了回 { ok: false, why: "节点超了" }。 */
export function checkMate(p, opts) {
  const pos = positionOf(p, opts?.xr ?? null);
  const s = new XqSolver(pos, { nodeLimit: opts?.nodeLimit });
  const r = s.run(proveMate(p, opts));
  return r ?? { ok: false, why: "节点超了" };
}

/**
 * 带卡再证（§4.3「关卡开始时再证」）：在现在的规则下 n 步内还杀得了（连将杀）。变容易了、第一步不唯一都不管（那是卡的好处）。
 * 生成器，回 true / false。
 */
export function* recheckMate(p, solver) {
  return yield* solver.win(p.n);
}

/** 主线（截图、演示用）：你每一步走能杀的第一个，她每一步最顽强地应。回 ICCS 着法的列表（你、她、你……）。 */
export function mainLine(p, xr = null, nodeLimit = 2_000_000) {
  const pos = positionOf(p, xr);
  const s = new XqSolver(pos, { nodeLimit });
  const out = [];
  let left = p.n;
  while (left > 0) {
    let pick = null;
    for (const m of s.attackMoves(0)) {
      pos.make(m);
      const ok = left === 1 ? !s.hasMove(1) : s.run(s.lose(left - 1, 1));
      pos.unmake(m);
      if (ok) {
        pick = m;
        break;
      }
    }
    if (pick === null) return null;
    pos.make(pick);
    out.push(iccs(pick));
    left--;
    if (!left) break;
    const r = s.run(s.stubborn(left, 0));
    if (!r || r.reply === null) break;
    pos.make(r.reply);
    out.push(iccs(r.reply));
  }
  return out;
}

/**
 * 一道杀题怎么下（页面、插件核对、模拟、单测共用）：你走一步——不合规则的不算错；不将军的（连将杀）、走了以后剩下的步数里杀不到的算错，
 * 回她怎么解；对的话她最顽强地应。生成器 move(m) 切片跑；同步用 play(m)。
 */
export class MatePuzzleRun {
  constructor(p, opts = {}) {
    this.p = p;
    this.xr = opts.xr ?? null;
    this.solver = opts.solver ?? new XqSolver(positionOf(p, this.xr), { nodeLimit: opts.nodeLimit ?? 400_000 });
    this.pos = this.solver.pos;
    this.start = this.pos.fen();
    /** 走过的（你、她轮着）。 */
    this.played = [];
    /** @type {number[]} */ this.yours;
    this.reset();
  }

  /** 回到题面（置换表留着）。 */
  reset() {
    for (let k = this.played.length - 1; k >= 0; k--) this.pos.unmake(this.played[k]);
    this.played = [];
    this.yours = [];
    this.done = false;
    this.left = this.p.n;
  }

  /** 你走 m（ICCS 数的着法）：生成器，回 { ok, done?, reply?, why?, illegal?, refute?, key? }。 */
  *move(m) {
    const s = this.solver;
    const pos = this.pos;
    if (this.done) return { ok: false, why: "" };
    // 节点上限按一步算（置换表留着）
    s.nodes = 0;
    if (!s.legal(0).includes(m)) return { ok: false, illegal: true, why: "这样走不了。" };
    pos.make(m);
    const check = pos.inCheck(pos.side);
    if (!check) {
      pos.unmake(m);
      return { ok: false, why: "这题要一直将军（连将杀）：不将军她就有空解。", key: "quiet" };
    }
    if (!s.hasMove(1)) {
      this.played.push(m);
      this.yours.push(m);
      this.left--;
      this.done = true;
      return { ok: true, done: true };
    }
    if (this.left <= 1) {
      pos.unmake(m);
      return { ok: false, why: "最后一步要将死，这一步她还能应。", key: "last" };
    }
    let r;
    try {
      r = yield* s.stubborn(this.left - 1, 1);
    } catch (e) {
      pos.unmake(m);
      if (e instanceof Unknown) return { ok: false, why: "这一路太绕，我一下子算不清。换一步试试。", key: "unknown" };
      throw e;
    }
    if (r.dist === Infinity) {
      pos.unmake(m);
      return { ok: false, why: "她这样应就解了。", refute: r.reply, key: "slow" };
    }
    this.played.push(m);
    this.yours.push(m);
    this.left--;
    pos.make(r.reply);
    this.played.push(r.reply);
    return { ok: true, done: false, reply: r.reply };
  }

  /** 同步走（插件核对、模拟、单测）。 */
  play(m) {
    const g = this.move(m);
    try {
      for (;;) {
        const x = g.next();
        if (x.done) return x.value;
      }
    } catch (e) {
      if (e instanceof Unknown) return { ok: false, why: "算不清", key: "unknown" };
      throw e;
    }
  }

  get cells() {
    return this.pos.cells;
  }
}

/**
 * 守：轮到你（守方），攻方 k 步内有没有强制杀（全宽，带置换表）。回 true 有杀（守不住）、false 没有、undefined 算不清。
 * 是「k 回合不输」的精确那一半；更长的回合用引擎自对弈守（bench/gen-xq-puzzles.mjs，§4.3「深搜 + 子力判和」）。
 */
export function lostWithin(fen, k, { xr = null, nodeLimit = 1_000_000 } = {}) {
  const pos = new Position(fen);
  pos.xr = xr;
  // 守方先走：攻方是下一个走的那一方
  const s = new XqSolver(pos, { checksOnly: false, nodeLimit });
  s.att = pos.side ^ 1;
  s.def = pos.side;
  return s.run(s.lose(k, 0));
}

/** 题面的 ICCS → 着法数。 */
export const moveOfIccs = parseIccs;

/** 将帅在不在（防坏题）。 */
export function kingsOk(pos) {
  let n = 0;
  for (let s = 0; s < 90; s++) if (pos.cells[s] && typeOf(pos.cells[s]) === KING) n++;
  return n === 2;
}

export { iccs, colorOf, fromOf, toOf };
