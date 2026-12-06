// @ts-check
// 围棋死活题的求解器（docs/board-games/journey-design.md §4.3「围棋（R4）」）：一块局部（≤ 14 个空点），证「你先走，能不能净杀 / 净活」、
// 第一手是不是唯一、要几手才定（深度），页面里一手一手核你下的、替她挑最难缠的应。题库、插件核对、模拟、单测都用它。不碰 DOM。
//
// 规矩（照死活题书上的，和 web/go-life.js 一样）：
//   · 只在区域里的空点下（加上中途被提掉的子留下的空点）；区域外当墙。目标（要活的那块）的气都要在区域里（外气写进区域）。
//   · 目标被提掉一颗 → 死；目标每一块都是 Benson 无条件活 → 活；两边连着停一手 → 活（攻的一方提不掉，双活也算活）。
//   · 「净」：打劫算她赢（局面在这条路上重复了 → 她赢）。所以「净杀 / 净活」是她劫材无限也成立；劫活、劫杀不算（劫单独标）。
//   · 什么时候算「定了」（一题做完）：你下完这一手，就算你再脱先一手，结论也不变——
//     杀：目标已经提掉了，或者她连下两手也活不了；活：目标已经无条件活，或者她连下两手也杀不了。
//     这是棋手说的「死形 / 活形」：书上的题到这一步就算做完了，后面收气、补眼不用再下。
//   · 深度 N：你最少要下几手才「定了」（她每一步挑让你要下最多手的应）。第一手唯一：别的第一手（含脱先）都不能净杀 / 净活。
// 置换表只存和路径无关的结论（结论里用到「重复了」的不存），整题共用一份，所以页面里一手一手问很快。
// 搜索写成生成器（每 2048 个节点让一次），页面切片跑；run() 一口气跑完（插件、模拟、单测、生成题）。

import { BLACK, EMPTY, WHITE, Game, coordName } from "../go-rules.js";
import { bensonAlive } from "../go-tactics.js";

/** 超了节点上限。 */
export class Unknown extends Error {}

export const LIVE = 1;
export const KILL = 0;
/** 一条路最长走多少手（超了算 Unknown）。 */
const MAX_DEPTH = 90;
/** 深度最多搜到几。 */
export const DEPTH_MAX = 7;
/** 停一手（格子号）。 */
export const PASS_CELL = -1;

/**
 * 一道题：{ size, black, white（格子号）, region（能下的空点）, you（你执哪一方，1 黑 2 白，你先走）, goal（"kill" 杀 | "live" 活）, target?（要活的那几颗；默认区域四周守方的整块）}。
 * opts：nodeLimit（每次问的节点上限，默认 40 万）、kos（打劫算谁赢："her" 她（净）| "you" 你；判「劫」用）。
 */
export class GoLifeSolver {
  constructor(p, opts = {}) {
    this.p = p;
    this.n = p.size ?? 9;
    const g = new Game({ size: this.n, setup: { black: p.black ?? [], white: p.white ?? [], turn: p.you ?? BLACK } });
    const b = g.board.clone();
    b.last = b.last2 = 0;
    b.ko = 0;
    this.root = b;
    this.you = p.you ?? BLACK;
    this.her = 3 - this.you;
    this.goal = p.goal === "live" ? "live" : "kill";
    this.defender = this.goal === "live" ? this.you : this.her;
    this.attacker = 3 - this.defender;
    this.yourOut = this.goal === "live" ? LIVE : KILL;
    this.koWinner = (opts.kos ?? "her") === "her" ? 1 - this.yourOut : this.yourOut;
    this.nodeLimit = opts.nodeLimit ?? 400_000;
    this.nodes = 0;
    this.allowed = new Uint8Array(b.len);
    const region = (p.region ?? []).map((c) => b.pt(c));
    for (const q of region) if (b.c[q] === EMPTY) this.allowed[q] = 1;
    for (let q = 0; q < b.len; q++) if (b.c[q] === BLACK || b.c[q] === WHITE) this.allowed[q] = 1;
    let target = (p.target ?? []).map((c) => b.pt(c));
    if (!target.length) {
      const heads = new Set();
      for (const q of region) {
        if (b.c[q] === this.defender) heads.add(b.head[q]);
        for (const d of b.dirs) if (b.c[q + d] === this.defender) heads.add(b.head[q + d]);
      }
      for (const h of heads) target.push(...b.stones(h));
    }
    if (!target.length) throw new Error("no target stones");
    this.target = target;
    for (const q of target) {
      if (b.c[q] !== this.defender) throw new Error("target not defender");
      const libs = [];
      b.liberties(b.head[q], 999, libs);
      for (const l of libs) if (!this.allowed[l]) throw new Error(`target liberty outside region: ${coordName(b.cell(l), this.n)}`);
    }
    /** 结论的置换表（守方看：LIVE / KILL）、「几手定」的表、「定了」的表。 */
    this.tt = new Map();
    this.wt = new Map();
    this.st = new Map();
    this.path = new Set();
    this.pool = [];
    this.wpool = [];
  }

  /** 搜索用的棋盘（第 depth 层；oracle 和深搜各一套，不会互相踩）。 */
  board(depth, which = this.pool) {
    let b = which[depth];
    if (!b) b = which[depth] = this.root.clone();
    return b;
  }

  tick() {
    if (++this.nodes > this.nodeLimit) throw new Unknown();
    return (this.nodes & 2047) === 0;
  }

  /** 目标被提了。 */
  captured(b) {
    for (const q of this.target) if (b.c[q] !== this.defender) return true;
    return false;
  }

  /** 目标每一块都无条件活。 */
  alive(b) {
    for (const q of this.target) if (b.liberties(b.head[q], 2) < 2) return false;
    const set = bensonAlive(b, this.defender);
    for (const q of this.target) if (!set.has(b.head[q])) return false;
    return true;
  }

  key(b, color, passed) {
    const flags = (color === BLACK ? 0 : 2) + (passed ? 1 : 0);
    return ((b.h2 & 0x3ffff) * 4 + flags) * 4294967296 + (b.h1 >>> 0);
  }

  /** color 能下的点（区域里、合规则；ko：照常禁简单劫），排好序：提子的、挨着空点多的在前，一样的格子号小的在前。 */
  moves(b, color, ko = false) {
    const out = [];
    for (let k = 0; k < b.ne; k++) {
      const p = b.empt[k];
      if (!this.allowed[p]) continue;
      const save = b.ko;
      if (!ko) b.ko = 0;
      const ok = b.legal(p, color);
      b.ko = save;
      if (!ok) continue;
      let score = 0;
      for (let d = 0; d < 4; d++) {
        const q = p + b.dirs[d];
        const cq = b.c[q];
        if (cq === EMPTY && this.allowed[q]) score += 2;
        else if (cq === 3 - color && b.liberties(b.head[q], 2) === 1) score += 20;
        else if (cq === this.defender && color === this.attacker) score += 3;
      }
      out.push({ p, score });
    }
    out.sort((a, c) => c.score - a.score || a.p - c.p);
    return out.map((m) => m.p);
  }

  // ── 结论（oracle） ─────────────────────────────

  /** 从 b（轮到 color，passed：上一手停了）往下：守方看 { r: LIVE / KILL, dep: 用没用到「重复了」 }。 */
  *search(b, color, passed, depth) {
    if (this.tick()) yield;
    if (depth > MAX_DEPTH) throw new Unknown();
    if (this.captured(b)) return { r: KILL, dep: false };
    if (this.alive(b)) return { r: LIVE, dep: false };
    const key = this.key(b, color, passed);
    const hit = this.tt.get(key);
    if (hit !== undefined) return { r: hit, dep: false };
    if (this.path.has(key)) return { r: this.koWinner, dep: true };
    this.path.add(key);
    const want = color === this.defender ? LIVE : KILL;
    let res = null;
    let dep = false;
    try {
      for (const p of this.moves(b, color)) {
        const t = this.board(depth + 1).copyFrom(b);
        t.ko = 0;
        t.play(p, color);
        const child = yield* this.search(t, 3 - color, false, depth + 1);
        if (child.r === want) {
          res = child;
          break;
        }
        dep ||= child.dep;
      }
      if (!res) {
        let child;
        if (passed) child = { r: LIVE, dep: false };
        else {
          const t = this.board(depth + 1).copyFrom(b);
          t.ko = 0;
          t.play(0, color);
          child = yield* this.search(t, 3 - color, true, depth + 1);
        }
        if (child.r === want) res = child;
        else res = { r: 1 - want, dep: dep || child.dep };
      }
    } finally {
      this.path.delete(key);
    }
    if (!res.dep) this.tt.set(key, res.r);
    return res;
  }

  /** b 轮到 color：你能不能净达到目的（杀 / 活；她劫材无限）。 */
  *wins(b, color) {
    if (this.captured(b)) return this.yourOut === KILL;
    if (this.alive(b)) return this.yourOut === LIVE;
    const root = this.board(0).copyFrom(b);
    root.ko = 0;
    const r = yield* this.search(root, color, false, 0);
    return r.r === this.yourOut;
  }

  // ── 「定了」、几手定 ─────────────────────────────

  /** 你刚下完（轮到她）：定了没有（你再脱先一手，结论也不变）。 */
  *settled(t) {
    if (this.goal === "kill" && this.captured(t)) return true;
    if (this.goal === "live" && this.alive(t)) return true;
    if (this.goal === "live" && this.captured(t)) return false;
    const key = this.key(t, this.her, false);
    const hit = this.st.get(key);
    if (hit !== undefined) return hit;
    let ok = yield* this.wins(t, this.her);
    if (ok) {
      for (const r of this.moves(t, this.her)) {
        const u = t.clone();
        u.ko = 0;
        u.play(r, this.her);
        if (this.goal === "live" && this.captured(u)) {
          ok = false;
          break;
        }
        if (!(yield* this.wins(u, this.her))) {
          ok = false;
          break;
        }
      }
    }
    this.st.set(key, ok);
    return ok;
  }

  /** 轮到你：d 手以内能不能「定」（她每一步都挑最难缠的）。 */
  *winIn(b, d, depth = 0) {
    if (this.tick()) yield;
    if (d <= 0) return false;
    const key = this.key(b, this.you, false);
    const memo = this.wt.get(key);
    if (memo && d >= memo.t) return true;
    if (memo && d <= memo.f) return false;
    let yes = false;
    for (const m of this.moves(b, this.you, true)) {
      const t = this.board(depth + 1, this.wpool).copyFrom(b);
      t.play(m, this.you);
      if (yield* this.settled(t)) {
        yes = true;
        break;
      }
      if (d <= 1) continue;
      if (!(yield* this.wins(t, this.her))) continue;
      // 她只在区域里应（脱先就是认了）；没处可下也算定了
      let all = true;
      const replies = this.moves(t, this.her, true);
      for (const r of replies) {
        const u = this.board(depth + 2, this.wpool).copyFrom(t);
        u.play(r, this.her);
        if (this.goal === "live" && this.captured(u)) {
          all = false;
          break;
        }
        if (!(yield* this.winIn(u, d - 1, depth + 2))) {
          all = false;
          break;
        }
      }
      if (all) {
        yes = true;
        break;
      }
    }
    const m2 = this.wt.get(key) ?? { t: Infinity, f: 0 };
    if (yes) m2.t = Math.min(m2.t, d);
    else m2.f = Math.max(m2.f, d);
    this.wt.set(key, m2);
    return yes;
  }

  /** 轮到你：最少几手定（limit 以内；不行回 Infinity）。 */
  *depthOf(b, limit = DEPTH_MAX) {
    for (let d = 1; d <= limit; d++) if (yield* this.winIn(b, d)) return d;
    return Infinity;
  }

  /**
   * 你刚下完（轮到她）、你还能下 left 手：她最难缠的应。回 { reply（内部下标）, dist（你还要几手；Infinity 是她解了）}；
   * 她在区域里没处可下回 { reply: 0, dist: 0 }（脱先就是认了，题做完）。一样难缠的按格子号小的。
   */
  *stubborn(t, left) {
    let best = null;
    const replies = this.moves(t, this.her, true);
    if (!replies.length) return { reply: 0, dist: 0 };
    for (const r of replies) {
      const u = t.clone();
      u.play(r, this.her);
      let dist;
      if (this.goal === "live" && this.captured(u)) dist = Infinity;
      else {
        dist = Infinity;
        for (let d = 1; d <= left; d++)
          if (yield* this.winIn(u, d, 40)) {
            dist = d;
            break;
          }
      }
      const better = !best || dist > best.dist || (dist === best.dist && t.cell(r) < t.cell(best.reply));
      if (better) best = { reply: r, dist };
      if (dist === Infinity) break;
    }
    return best;
  }

  /** 你下了 t 这一手以后（轮到她），她怎么破（你净不成）：她一手，下完你再怎么下都不行。回内部下标（0 停一手）或 null。 */
  *refute(t) {
    for (const r of [...this.moves(t, this.her, true), 0]) {
      const u = t.clone();
      u.play(r, this.her);
      if (this.goal === "live" && this.captured(u)) return r;
      if (this.goal === "kill" && this.alive(u)) return r;
      if (!(yield* this.wins(u, this.you))) return r;
    }
    return null;
  }

  /** 题面上你每个第一手：能不能净达到目的。回 [{ cell, ok }]（含脱先：cell −1）。 */
  *firstMoves() {
    const out = [];
    for (const m of this.moves(this.root, this.you, true)) {
      const t = this.root.clone();
      t.play(m, this.you);
      out.push({ cell: this.root.cell(m), ok: yield* this.wins(t, this.her) });
    }
    out.push({ cell: PASS_CELL, ok: yield* this.wins(this.root, this.her) });
    return out;
  }

  /** 一口气跑完一个生成器（超了节点上限回 undefined）。 */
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
}

/** 格子号 → 内部下标（停一手 −1 → 0）。 */
export const ptOf = (b, cell) => (cell === PASS_CELL || cell === null || cell === undefined ? 0 : b.pt(cell));
/** 内部下标 → 格子号（0 → −1）。 */
export const cellOfPt = (b, p) => (p ? b.cell(p) : PASS_CELL);

/**
 * 题的分析（生成、复查用）：第一手各是什么、几手定、劫。回
 * { ok（净的第一手，格子号）, ko（只有你劫材无限才成的第一手）, already（不下也定了：坏题）, depth（最少几手定；Infinity）, nodes } 或 undefined（超了）。
 */
export function analyze(p, { nodeLimit = 2_000_000, depthMax = DEPTH_MAX, depth = true } = {}) {
  const s = new GoLifeSolver(p, { nodeLimit });
  const first = s.run(s.firstMoves());
  if (!first) return undefined;
  const ok = first.filter((m) => m.ok && m.cell !== PASS_CELL).map((m) => m.cell);
  const already = first.some((m) => m.ok && m.cell === PASS_CELL);
  // 劫：你劫材无限时才成的第一手
  const k = new GoLifeSolver(p, { nodeLimit, kos: "you" });
  const kf = k.run(k.firstMoves());
  if (!kf) return undefined;
  const ko = kf.filter((m) => m.ok && m.cell !== PASS_CELL && !ok.includes(m.cell)).map((m) => m.cell);
  let d = Infinity;
  if (depth && ok.length) {
    s.nodes = 0;
    const r = s.run(s.depthOf(s.root, depthMax));
    if (r === undefined) return undefined;
    d = r;
  }
  return { ok, ko, already, depth: d, nodes: s.nodes + k.nodes };
}

/**
 * 一道题的一次（页面、插件核对、模拟）：你一手一手下，她挑最难缠的应；left 是你还能下几手（题的 N）。
 * move(cell) 是生成器（页面切片），play(cell) 同步。回 { ok, done?, reply?（格子号，−1 她脱先）, why?, illegal?, refute?, key? }。
 */
export class GoPuzzleRun {
  constructor(p, opts = {}) {
    this.p = p;
    this.solver = opts.solver ?? new GoLifeSolver(p, { nodeLimit: opts.nodeLimit ?? 400_000 });
    /** @type {number[]} */ this.played;
    /** @type {number[]} */ this.yours;
    this.reset();
  }

  /** 回到题面（置换表留着）。 */
  reset() {
    this.b = this.solver.root.clone();
    /** 下过的（格子号，你、她轮着；她脱先是 −1）。 */
    this.played = [];
    this.yours = [];
    this.done = false;
    this.left = this.p.n;
  }

  get cells() {
    const b = this.b;
    const n = this.solver.n;
    const out = new Int8Array(n * n);
    for (let i = 0; i < n * n; i++) out[i] = b.c[b.pt(i)];
    return out;
  }

  /** 现在的简单劫（格子号）。 */
  get koCell() {
    return this.b.ko ? this.b.cell(this.b.ko) : null;
  }

  /** 你能下的点（格子号）。 */
  legal() {
    return this.solver.moves(this.b, this.solver.you, true).map((p) => this.b.cell(p));
  }

  *move(cell) {
    const s = this.solver;
    if (this.done) return { ok: false, why: "" };
    s.nodes = 0;
    const p = Number.isInteger(cell) && cell >= 0 && cell < s.n * s.n ? this.b.pt(cell) : -1;
    if (p < 0 || !s.allowed[p] || this.b.c[p] !== EMPTY) return { ok: false, illegal: true, why: p >= 0 && this.b.c[p] !== EMPTY ? "那里有子了。" : "这题只在亮着的那一块里下。" };
    if (!this.b.legal(p, s.you)) return { ok: false, illegal: true, why: p === this.b.ko ? "打劫：不能马上提回来，先在别处下一手。" : "那里下了自己没气（禁着点）。" };
    const t = this.b.clone();
    t.play(p, s.you);
    if (yield* s.settled(t)) {
      this.b = t;
      this.played.push(cell);
      this.yours.push(cell);
      this.left--;
      this.done = true;
      return { ok: true, done: true };
    }
    const good = yield* s.wins(t, s.her);
    if (!good) {
      const r = yield* s.refute(t);
      return { ok: false, why: s.goal === "kill" ? "这样她能活。" : "这样她杀得了。", refute: r === null ? null : cellOfPt(t, r), key: "wrong" };
    }
    const r = yield* s.stubborn(t, Math.max(0, this.left - 1));
    if (r.dist === 0) {
      // 她在区域里没处可下了：定了
      this.b = t;
      this.played.push(cell);
      this.yours.push(cell);
      this.left--;
      this.done = true;
      return { ok: true, done: true };
    }
    if (this.left <= 1) {
      return { ok: false, why: s.goal === "kill" ? "方向对，可这一手之后她还能挣扎：题要你这一手就定。" : "方向对，可这一手之后还没活净：题要你这一手就定。", refute: cellOfPt(t, r.reply), key: "slow" };
    }
    if (r.dist === Infinity) return { ok: false, why: s.goal === "kill" ? "这样她能拖住：剩下的手数里杀不净。" : "这样她能拖住：剩下的手数里活不净。", refute: cellOfPt(t, r.reply), key: "slow" };
    t.play(r.reply, s.her);
    this.b = t;
    this.played.push(cell, cellOfPt(t, r.reply));
    this.yours.push(cell);
    this.left--;
    return { ok: true, done: false, reply: t.cell(r.reply) };
  }

  /** 同步走（插件核对、模拟、单测）。 */
  play(cell) {
    const g = this.move(cell);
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

  /** 透视（卡）：你下 cell 的话她怎么应（格子号，−1 脱先；你这手不行时是她破的那一手）。生成器，不改局面。 */
  *peek(cell) {
    const s = this.solver;
    const p = this.b.pt(cell);
    if (!s.allowed[p] || !this.b.legal(p, s.you)) return null;
    const t = this.b.clone();
    t.play(p, s.you);
    if (yield* s.settled(t)) return { reply: null, ok: true, done: true };
    if (!(yield* s.wins(t, s.her))) {
      const r = yield* s.refute(t);
      return { reply: r === null ? null : cellOfPt(t, r), ok: false };
    }
    const r = yield* s.stubborn(t, Math.max(0, this.left - 1));
    if (r.dist === 0) return { reply: null, ok: true, done: true };
    return { reply: cellOfPt(t, r.reply), ok: r.dist !== Infinity };
  }
}

/** 主线（截图、单测）：你每一步挑第一个对的（按题面的顺序），她照最难缠的应；回格子号列表（你、她轮着）。 */
export function mainLine(p, nodeLimit = 2_000_000) {
  const run = new GoPuzzleRun(p, { nodeLimit });
  const s = run.solver;
  const out = [];
  for (let guard = 0; guard < 12 && !run.done; guard++) {
    let moved = false;
    for (const cell of run.legal()) {
      const t = run.b.clone();
      t.play(t.pt(cell), s.you);
      if (s.run(s.settled(t)) === true) {
        run.play(cell);
        out.push(cell);
        moved = true;
        break;
      }
      if (s.run(s.wins(t, s.her)) !== true) continue;
      const r = s.run(s.stubborn(t, run.left - 1));
      if (!r || r.dist === Infinity) continue;
      if (r.dist === 0) {
        run.play(cell);
        out.push(cell);
        moved = true;
        break;
      }
      const res = run.play(cell);
      if (!res.ok) continue;
      out.push(cell, res.reply);
      moved = true;
      break;
    }
    if (!moved) return null;
  }
  return run.done ? out : null;
}

/**
 * 复查一道题库里的题（bench/check-go-puzzles.mjs 全量、单测抽查）：重新证一遍——净杀 / 净活、第一手唯一（就是 first）、
 * 不下不算定、深度正好是 n、劫的第一手对得上、照主线做得完。回 { ok, why? }。
 */
export function checkGoPuzzle(p, { nodeLimit = 4_000_000 } = {}) {
  let a;
  try {
    a = analyze(p, { nodeLimit, depthMax: Math.max(DEPTH_MAX, p.n) });
  } catch (e) {
    return { ok: false, why: `摆不出来：${/** @type {Error} */ (e).message}` };
  }
  if (!a) return { ok: false, why: "超了节点上限" };
  if (a.already) return { ok: false, why: "不下就定了" };
  if (a.ok.length !== 1 || a.ok[0] !== p.first) return { ok: false, why: `净的第一手是 ${a.ok.join(",") || "没有"}，题上写 ${p.first}` };
  if (a.depth !== p.n) return { ok: false, why: `深度 ${a.depth}，题上写 ${p.n}` };
  const ko = (p.ko ?? []).slice().sort((x, y) => x - y).join(",");
  if (a.ko.slice().sort((x, y) => x - y).join(",") !== ko) return { ok: false, why: `劫的第一手 ${a.ko.join(",")}，题上写 ${ko}` };
  const line = mainLine(p, nodeLimit);
  if (!line || line[0] !== p.first) return { ok: false, why: "照主线做不完" };
  return { ok: true };
}
