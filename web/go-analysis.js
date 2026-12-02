// @ts-check
// 围棋的逐手分析（docs/go.md §2.2「这一手差多少」、§3.1、§3.2，G2a）：自带引擎（go-engine.js 的 MCTS）给每个局面一个胜率，
// 一手前后两个局面一比就是这一手的损失；再加上规则读得准的战术事实（go-tactics.js 的征子、Benson，go-life.js 的局部死活）。
// 照 §3「只说自带引擎看得准的」：
//   · 胜率、损失只在 9 路分档（13、19 路模拟太粗，§2.2 的表写着「只能当方向」：grade 只看战术错，损失照给但标 rough）；
//   · 不报「差几目」（目差只给正负号用）；死活只报读得准的（被叫吃逃不掉、征子、Benson 无条件活、区域 ≤ 12 个空点的局部死活）；
//   · 「这块棋死活未定」「这手方向不对」这类模拟说了算的，一律不报。
// 只有数和枚举，拼字在插件（以后的 src/go-talk-text.ts）。不碰 DOM。
//
// 用法和象棋、五子棋的分析一样：new Analysis(game).step(sliceMs) 切片跑，best 是一个局面的 raw；
// buildPly 把一手前后两个 raw 和战术事实拼成一手的分析；GameAnalysis 一盘从头到尾切片跑（局后、以后的局后深算用）。

import { BLACK, EMPTY, PASS, WHITE, Game } from "./go-rules.js";
import { Search, makeRng } from "./go-engine.js";
import { bensonAlive, ladderCaptured } from "./go-tactics.js";
import { solveLife, ALIVE, DEAD } from "./go-life.js";

/**
 * 分析一个局面用多少次模拟。9 路 3000 次：Node 里约 0.3–0.5 秒（bench/go-analysis-bench.mjs），同一局面换种子胜率的标准差约 1–2 个百分点；
 * 13、19 路只是给个方向（档不看它），次数少一点省时间。
 */
export const SIMS = { 9: 3000, 13: 2500, 19: 1500 };

/**
 * 损失分档（胜率差，百分点，走的一方看）：< good 好棋、< slack 还行、< blunder 失误（亏了）、≥ blunder 大错。
 * slack、blunder 是 docs/go.md §2.2 的表（9 路 8 / 20，13、19 路 12 / 25）。good 是「和最好的一手分不开」：
 * 同一个局面换种子，胜率的标准差约 1–2 个百分点（9 路 3000 次，bench noise），一手的损失是两次搜索相减，噪声约 3，
 * 所以 9 路取 3、13、19 路取 4（访问最多的那手直接算 0）。
 */
export const LOSS = {
  9: { good: 3, slack: 8, blunder: 20 },
  13: { good: 4, slack: 12, blunder: 25 },
  19: { good: 4, slack: 12, blunder: 25 },
};
/** 哪种路数的胜率能拿来分档（§2.2：13、19 路只能当方向）。 */
export const WINRATE_TRUSTED = { 9: true, 13: false, 19: false };
/** 战术错只报 ≥ 这么多子的块（§2.2：送吃、该逃没逃都是 ≥ 3 子；一两子的弃子是正常的下法）。征子不限大小。 */
export const TACTIC_MIN = 3;
/** 好棋（§3.1 自带引擎那一列）：吃掉、救活 ≥ 4 子。 */
export const GOOD_MIN = 4;
/** 大龙（§3.1）：9 路 ≥ 7 子、13 路 ≥ 10、19 路 ≥ 15。 */
export const DRAGON = { 9: 7, 13: 10, 19: 15 };
/** 大龙的局部死活：只看被围住、里面空点 ≤ 这么多的（再多 go-life 算不动，也就不报）。 */
export const DRAGON_SPACE = 10;
/**
 * 局部死活每次最多几个节点：一个节点约 10–15 微秒（9 路，Node），600 个约 8 毫秒，切片时一次局部死活算一件事，一片 ≤ 16 ms。
 * 超了就不报（算不清的不说）。
 */
export const LIFE_NODES = 600;
/** 局势分 ≥ 这个（胜率 ≥ 95% 或 ≤ 5%）算「早就定了」：胜率饱和，损失不准（水平分剔掉，§3.6）。 */
export const DECIDED = 90;

/** 战术错的种类（§2.2、§3.2）。 */
export const ERROR_KINDS = ["selfAtari", "ignoredAtari", "ladder", "fillEye", "selfFill", "missedCapture", "dragon"];
/** 指导里只拦这几种（§3.2 自带引擎：只拦战术错；该提不提不拦，那是没占到便宜不是送了什么）。 */
export const INTERCEPT_KINDS = ["selfAtari", "ignoredAtari", "ladder", "fillEye", "selfFill", "dragon"];

const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

// ── 一个局面的 raw ─────────────────────────────

/**
 * 一个局面的分析（切片跑）。game 是 go-rules.js 的 Game（只读）。opts：sims（默认 SIMS[路数]）、ms（另加一个时间上限，默认没有）、
 * seed（随机种子，默认 1：同一个局面每次算出来一样）、now（钟，测试传假的）。
 * best（从轮到的一方看）→ { winrate（0–1）, score（平均目差，正是轮到的一方多）, sims, top（访问最多的前 5：cell、visits、winrate、score）,
 *   own（每点归属，黑为正）, over（这局下完了 / 没有能下的点）, pv（主变：每层访问最多的那手，最多 8 手，G4 复盘摆出来用）}。
 */
export class Analysis {
  /**
   * @param {any} game
   * @param {{ sims?: number, ms?: number, seed?: number, now?: () => number }} [opts]
   */
  constructor(game, opts = {}) {
    this.game = game;
    this.done = false;
    /** @type {import("./go-analysis.js").GoRaw | null} */
    this.best = null;
    /** 局面下完了就没有（done 一开始就是 true，step 不会碰它）。 @type {Search} */
    this.s;
    if (game.over) {
      this.done = true;
      this.best = { winrate: 0.5, score: 0, sims: 0, top: [], own: new Float32Array(game.size * game.size), over: true, pv: [] };
      return;
    }
    this.s = new Search(game, {
      sims: opts.sims ?? SIMS[game.size],
      ...(opts.ms ? { ms: opts.ms } : {}),
      rng: makeRng(opts.seed ?? 1),
      ...(opts.now ? { now: opts.now } : {}),
    });
  }

  step(sliceMs = 12) {
    if (this.done) return true;
    if (this.s.step(sliceMs)) {
      this.done = true;
      this.best = rawOf(this.s);
    }
    return this.done;
  }

  run() {
    while (!this.step(1e9));
    return this.best;
  }
}

/** 主变（pv）最多几手、每一手至少要多少次访问（访问太少的那一手不准，停在它前面）。 */
const PV_MAX = 8;
const PV_VISITS = 12;

/** 主变：从根往下每层挑访问最多的那一手（复盘里「摆出该下的」）。只读搜索树，不动搜索。 */
function pvOf(s) {
  const out = [];
  let node = s.tree;
  while (out.length < PV_MAX && node?.kids?.length) {
    let best = null;
    for (const k of node.kids) if (!best || k.n > best.n) best = k;
    if (!best || best.n < PV_VISITS) break;
    out.push(s.root.cell(best.move));
    node = best;
  }
  return out;
}

/** 搜索 → raw（根上的子节点按访问数排）。 */
function rawOf(s) {
  const kids = [...(s.tree.kids ?? [])].sort((a, b) => b.n - a.n);
  const top = kids.slice(0, 5).map((k) => ({
    cell: s.root.cell(k.move),
    visits: k.n,
    winrate: k.n ? k.w / k.n : 0.5,
    score: k.n ? k.s / k.n : 0,
  }));
  const first = top[0];
  return {
    winrate: first ? first.winrate : 0.5,
    score: first ? first.score : 0,
    sims: s.sims,
    top,
    own: s.best?.own ?? new Float32Array(s.n * s.n),
    over: !kids.length,
    pv: pvOf(s),
  };
}

/** 胜率（0–1）→ 局势分（−100–100）。 */
export const toPct = (wr) => Math.round((wr - 0.5) * 200);

// ── 战术事实（准的）─────────────────────────────

/** 块 h 的气（内部下标）。 */
function libsOf(b, h) {
  const out = [];
  b.liberties(h, 999, out);
  return out;
}

/** 两口气的块：对方先叫吃哪一头都被征吃（或者直接提掉）。 */
function ladderLost(b, h) {
  const color = b.c[h];
  for (const A of libsOf(b, h)) {
    if (!b.legal(A, 3 - color)) continue;
    const t = b.clone();
    t.play(A, 3 - color);
    if (t.c[h] !== color) return true;
    if (t.liberties(t.head[h], 2) === 1 && ladderCaptured(t, t.head[h])) return true;
  }
  return false;
}

/** 块 h 现在安不安全（对方先走也提不掉，只看气和征子：≥ 3 口气，或 2 口气征不掉）。 */
function safe(b, h) {
  const n = b.liberties(h, 3);
  if (n >= 3) return true;
  if (n === 2) return !ladderLost(b, h);
  return false;
}

/** 下在 p 以后（color 下），块 h（那几颗子还在的话）安不安全。 */
function safeAfter(b, p, color, stone) {
  if (!b.legal(p, color)) return false;
  const t = b.clone();
  t.play(p, color);
  if (t.c[stone] !== b.c[stone]) return false;
  return safe(t, t.head[stone]);
}

/**
 * 被叫吃的块 h（轮到它这一方）能救活的那几手：长出去、或者提掉旁边叫吃着它的子，之后安全（≥ 3 口气或征不掉）。
 */
function rescues(b, h) {
  const color = b.c[h];
  const out = new Set();
  const libs = libsOf(b, h);
  if (libs.length !== 1) return [];
  if (safeAfter(b, libs[0], color, h)) out.add(libs[0]);
  for (const s of b.stones(h))
    for (const d of b.dirs) {
      const q = s + d;
      if (b.c[q] !== 3 - color) continue;
      const ol = libsOf(b, b.head[q]);
      if (ol.length === 1 && safeAfter(b, ol[0], color, h)) out.add(ol[0]);
    }
  return [...out];
}

/** 一块棋（块头）的子，换成格子号。 */
const cellsOf = (b, h) =>
  b
    .stones(h)
    .map((s) => b.cell(s))
    .sort((x, y) => x - y);

/** 提 h（对方被叫吃的块）是不是真的提得到：提了以后自己这块 ≥ 2 口气，或者提的子不少于自己这块（不是倒扑）。 */
function realCapture(b, h, color) {
  const L = libsOf(b, h)[0];
  if (!L || !b.legal(L, color)) return false;
  const t = b.clone();
  t.play(L, color);
  const mine = t.head[L];
  return t.liberties(mine, 2) >= 2 || b.sz[h] >= t.sz[mine];
}

/** 被围住的空地：从 h 的气出发，只走空点，走到的都是（超过 max 个就回 null，不算被围住）。 */
function enclosedSpace(b, h, max) {
  const seen = new Set();
  const stack = libsOf(b, h);
  for (const p of stack) seen.add(p);
  while (stack.length) {
    const p = stack.pop();
    for (const d of b.dirs) {
      const q = p + d;
      if (b.c[q] === EMPTY && !seen.has(q)) {
        seen.add(q);
        if (seen.size > max) return null;
        stack.push(q);
      }
    }
  }
  return [...seen];
}

/** 大龙 h 的局部死活（被围住的才看）：toPlay 先走，回 alive / dead / null（没被围住、算不动、看劫）。 */
function dragonLife(b, h, toPlay, size) {
  const space = enclosedSpace(b, h, DRAGON_SPACE);
  if (!space) return null;
  const g = { size, board: b, turn: toPlay };
  try {
    const r = solveLife(g, {
      region: space.map((p) => b.cell(p)),
      target: [b.cell(h)],
      toPlay,
      maxNodes: LIFE_NODES,
      moves: false,
    });
    return r.status === ALIVE || r.status === DEAD ? r.status : null;
  } catch {
    return null;
  }
}

/**
 * 一手的战术事实（准的，不靠模拟）。game 是下之前的 Game（不改它），cell 是这一手（−1 停一手）。
 * 回 { captured（提了几子）, errors（[{ kind, size, stones（格子号）, at?（该下的点）}]）, good（[{ kind, size, stones }]）}。
 * errors 的 kind（都是走的一方的错）：
 *   selfAtari 送吃：下完自己这块（≥ 3 子）只剩一口气、对方提得到；
 *   ignoredAtari 该逃没逃：自己 ≥ 3 子被叫吃、本来逃得掉（at：能救的点），这手没救、也没换来不少于它的（提子、救别的块）；
 *   ladder 逃征子：被叫吃的块长出去，还是一口气或者被征吃（不限大小）；
 *   fillEye 填眼：下在自己四面围住的点上、没提子，本来无条件活的块下完不是了（或者下完被叫吃）；
 *   selfFill 自紧气：没提子、连上自己的块（≥ 3 子），下之前每一块都安全、下完对方先走能提掉（一口气或征吃）；
 *   missedCapture 该提不提：对方 ≥ 3 子被叫吃、真提得到（不是倒扑）、不提的话它逃得掉，这手没提也没换来不少于它的；
 *   dragon 大龙：自己的大龙（DRAGON 子以上、被围住、里面 ≤ DRAGON_SPACE 个空点）下之前轮到自己能活、下完对方先走就死。
 * good 的 kind：capture 吃掉 ≥ GOOD_MIN 子；save 救活被叫吃的 ≥ GOOD_MIN 子；ladder 叫吃以后对方逃不掉（征子、枷吃，不限大小）；
 *   kill 吃掉对方的大龙（局部死活：下之前对方先走能活，下完对方先走也死）。
 */
export function tactics(game, cell) {
  const it = tacticsSteps(game, cell);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/**
 * tactics 的切片版：每算一次大龙的局部死活 yield 一下（GameAnalysis 一片做一件），最后 return 结果。
 * @returns {Generator<void, import("./go-analysis.js").Tactics>}
 */
export function* tacticsSteps(game, cell) {
  /** @type {import("./go-analysis.js").Tactics} */
  const res = { captured: 0, errors: [], good: [] };
  if (cell === PASS || cell < 0) return res;
  const b = game.board;
  const n = game.size;
  const color = game.turn;
  const o = 3 - color;
  const p = b.pt(cell);
  if (b.c[p] !== EMPTY || !b.legal(p, color)) return res;
  // 下之前：自己被叫吃的块、对方被叫吃的块
  const seen = new Set();
  const ownAtari = [];
  const oppAtari = [];
  for (let q = 0; q < b.len; q++) {
    const c = b.c[q];
    if (c !== BLACK && c !== WHITE) continue;
    const h = b.head[q];
    if (seen.has(h)) continue;
    seen.add(h);
    if (b.liberties(h, 2) !== 1) continue;
    if (c === color) ownAtari.push(h);
    else oppAtari.push(h);
  }
  const t = b.clone();
  const captured = t.play(p, color);
  res.captured = captured;
  const me = t.head[p];
  const meSize = t.sz[me];
  const meLibs = libsOf(t, me);
  const oppCanTake = meLibs.length === 1 && t.legal(meLibs[0], o);
  // 这一手是不是在救被叫吃的块（下在它的气上、或者提掉了叫吃它的子）
  const saved = [];
  let ranInto = null;
  for (const h of ownAtari) {
    const stone = h;
    if (t.c[stone] !== color) continue;
    const h2 = t.head[stone];
    const wasSize = b.sz[h];
    if (safe(t, h2)) {
      saved.push({ h, size: wasSize });
      continue;
    }
    // 长出去了但还是逃不掉：逃征子
    if (h2 === me && !captured) ranInto = { h, size: wasSize };
  }
  const bigGain = Math.max(captured, ...saved.map((s) => s.size), 0);
  // 送吃
  if (oppCanTake && meSize >= TACTIC_MIN && captured < meSize && !ranInto)
    res.errors.push({ kind: "selfAtari", size: meSize, stones: cellsOf(t, me) });
  // 逃征子（逃了还是逃不掉）
  if (ranInto) res.errors.push({ kind: "ladder", size: meSize, stones: cellsOf(t, me) });
  // 该逃没逃
  for (const h of ownAtari) {
    const size = b.sz[h];
    if (size < TACTIC_MIN || saved.some((s) => s.h === h) || (ranInto && ranInto.h === h)) continue;
    if (bigGain >= size) continue;
    const fix = rescues(b, h);
    if (!fix.length) continue;
    // 下完它还在、还被叫吃、对方提得到
    if (t.c[h] !== color) continue;
    const libs = libsOf(t, t.head[h]);
    if (libs.length !== 1 || !t.legal(libs[0], o)) continue;
    res.errors.push({ kind: "ignoredAtari", size, stones: cellsOf(b, h), at: b.cell(fix[0]) });
  }
  // 该提不提
  for (const h of oppAtari) {
    const size = b.sz[h];
    if (size < TACTIC_MIN || bigGain >= size) continue;
    // 提了（或者这手吃了它）
    if (t.c[h] !== o) continue;
    if (!realCapture(b, h, color)) continue;
    // 不提的话它逃得掉吗（下完轮到对方）
    const h2 = t.head[h];
    // 这手已经让它多了气，下面的检查不准，不报
    if (t.liberties(h2, 2) !== 1) continue;
    if (!rescues(t, h2).length) continue;
    res.errors.push({ kind: "missedCapture", size, stones: cellsOf(b, h), at: b.cell(libsOf(b, h)[0]) });
  }
  // 填眼：四面都是自己的子（或边）、没提子
  let surrounded = true;
  for (const d of b.dirs) {
    const cq = b.c[p + d];
    if (cq !== color && cq !== 3) surrounded = false;
  }
  if (surrounded && !captured) {
    const before = bensonAlive(b, color);
    const around = new Set();
    for (const d of b.dirs) if (b.c[p + d] === color) around.add(b.head[p + d]);
    const wasAlive = [...around].some((h) => before.has(h));
    const nowAlive = bensonAlive(t, color).has(me);
    if ((wasAlive && !nowAlive) || oppCanTake) res.errors.push({ kind: "fillEye", size: meSize, stones: cellsOf(t, me) });
  }
  // 自紧气：连上自己的块、下之前都安全、下完不安全
  if (!captured && meSize >= TACTIC_MIN && !res.errors.length) {
    const joined = new Set();
    for (const d of b.dirs) if (b.c[p + d] === color) joined.add(b.head[p + d]);
    if (joined.size && [...joined].every((h) => safe(b, h)) && !safe(t, me))
      res.errors.push({ kind: "selfFill", size: meSize, stones: cellsOf(t, me) });
  }
  // 大龙（局部死活，准的才报）
  yield;
  const big = DRAGON[n] ?? 7;
  const dragonsSeen = new Set();
  for (let q = 0; q < b.len; q++) {
    const c = b.c[q];
    if (c !== BLACK && c !== WHITE) continue;
    const h = b.head[q];
    if (dragonsSeen.has(h) || b.sz[h] < big) continue;
    dragonsSeen.add(h);
    if (c === color) {
      if (res.errors.some((e) => e.size >= big)) continue;
      // 下完被提了：上面的送吃、该逃没逃会说
      if (t.c[h] !== color) continue;
      const was = dragonLife(b, h, color, n);
      yield;
      if (was !== ALIVE) continue;
      const now = dragonLife(t, t.head[h], o, n);
      yield;
      if (now !== DEAD) continue;
      res.errors.push({ kind: "dragon", size: b.sz[h], stones: cellsOf(b, h) });
    } else {
      // 提掉了：capture 会说
      if (t.c[h] !== o) continue;
      const was = dragonLife(b, h, o, n);
      yield;
      if (was !== ALIVE) continue;
      const now = dragonLife(t, t.head[h], o, n);
      yield;
      if (now !== DEAD) continue;
      res.good.push({ kind: "kill", size: b.sz[h], stones: cellsOf(b, h) });
    }
  }
  // 好棋
  if (captured >= GOOD_MIN) {
    const stones = [];
    for (let q = 0; q < b.len; q++) if (b.c[q] === o && t.c[q] === EMPTY) stones.push(b.cell(q));
    res.good.push({ kind: "capture", size: captured, stones });
  }
  for (const s of saved) if (s.size >= GOOD_MIN) res.good.push({ kind: "save", size: s.size, stones: cellsOf(b, s.h) });
  // 征子、枷：这手叫吃了对方一块，对方逃不掉
  const ladderSeen = new Set();
  for (const d of t.dirs) {
    const q = p + d;
    if (t.c[q] !== o) continue;
    const h = t.head[q];
    if (ladderSeen.has(h)) continue;
    ladderSeen.add(h);
    // 这手才叫吃上的
    if (t.liberties(h, 2) !== 1 || b.liberties(b.head[q], 2) === 1) continue;
    if (ladderCaptured(t, h)) res.good.push({ kind: "ladder", size: t.sz[h], stones: cellsOf(t, h) });
  }
  return res;
}

/** 指导里拦不拦（§3.2 自带引擎：只拦战术错）。t 是 tactics() 的结果或者一手的分析。 */
export function shouldIntercept(t) {
  return (t?.errors ?? []).some((e) => INTERCEPT_KINDS.includes(e.kind));
}

// ── 一手的分析 ─────────────────────────────

/** 档：good 好棋、ok 还行、slack 失误（亏了）、blunder 大错；分不了档是 null。 */
export function grade(loss, size = 9) {
  const t = LOSS[size] ?? LOSS[19];
  return loss >= t.blunder ? "blunder" : loss >= t.slack ? "slack" : loss >= t.good ? "ok" : "good";
}

/**
 * 一手的分析。game 是下之前的 Game（不改它）；cell 这一手；before / after 是下之前、下了以后那两个局面的 raw（after 可以是 null：
 * 这手下完一局就完了、或者还没算）；you 是主人的颜色；tactic 是 tactics(game, cell) 的结果（不给就现算）。
 * 回 { turn, cell, by, before / score（局势分，主人看，−100–100）, loss（胜率差，百分点，走的一方看；算不出是 null）,
 *   rough（损失只能当方向：13、19 路）, grade（9 路看损失和战术错；13、19 路只有战术错时是 blunder，不然 null）,
 *   top（这手是不是下之前搜索访问最多的那手）, best（下之前的推荐：前 3、访问 ≥ 最多那手的 40%）, errors, good, captured, decided }。
 */
export function buildPly({ game, cell, by, turn, before, after, you, tactic }) {
  // game 只用到 size、turn（走的一方）；不给 tactic 时才要完整的 Game
  const size = game.size;
  const mover = game.turn;
  const sign = mover === you ? 1 : -1;
  const tac = tactic ?? tactics(game, cell);
  const beforePct = before ? sign * toPct(before.winrate) : 0;
  const scorePct = after && !after.over ? -sign * toPct(after.winrate) : beforePct;
  const top = !!before?.top?.length && before.top[0].cell === cell;
  let loss = null;
  if (before && after && !after.over) {
    const bestWr = before.top.length ? before.top[0].winrate : before.winrate;
    const mine = 1 - after.winrate;
    loss = top ? 0 : Math.max(0, Math.round((bestWr - mine) * 1000) / 10);
  } else if (before && top) loss = 0;
  const trusted = !!WINRATE_TRUSTED[size];
  const tacticBlunder = tac.errors.length > 0;
  let g = null;
  if (tacticBlunder) g = "blunder";
  else if (trusted && loss !== null) g = grade(loss, size);
  const best = before?.top?.length
    ? before.top.filter((k) => k.visits >= before.top[0].visits * 0.4).slice(0, 3).map((k) => k.cell)
    : [];
  return {
    turn,
    cell,
    by,
    before: beforePct,
    score: scorePct,
    loss,
    rough: !trusted,
    grade: g,
    top,
    best,
    errors: tac.errors,
    good: tac.good,
    captured: tac.captured,
    decided: Math.abs(beforePct) >= DECIDED,
  };
}

/**
 * 给水平分（src/level.ts 的 YourMove，以后接）：before 局势分（你看）、diff 损失（胜率差的百分点；分不了档的 13、19 路是 null，
 * 质量那份就只看 errors）、only（只有一个能下的点，或者停一手）、blunder（大错：损失 ≥ 大错线或战术错）、best（好棋）。
 */
export function observation(ply) {
  return {
    before: ply.before,
    diff: ply.rough ? null : ply.loss,
    only: ply.cell < 0,
    blunder: ply.grade === "blunder",
    best: ply.grade === "good",
    tactical: ply.errors.length,
  };
}

// ── 一盘 ─────────────────────────────

/** 照着 game 的开局（让子、摆好的局面、贴目）新开一局（不下）。 */
export function startOf(game) {
  return new Game({
    size: game.size,
    handicap: game.handicap,
    komi: game.komi,
    ...(game.setup ? { setup: { ...game.setup, captures: game.setup.captures } } : {}),
  });
}

/**
 * 一盘从头分析到尾（切片跑）。game 是下完（或者下到一半）的 Game（不改它），you 是主人的颜色。
 * opts：sims、seed（第 k 个局面用 seed + k：同一盘每次分析出来一样）、from（从第几手开始，默认 0）、now（测试用的钟）。
 * 每一片做几件小事（搜索的一段、或者一手的战术检查），满 sliceMs 就让出；done 以后 plies[k] 是第 k 手（从 0 数）的分析（buildPly 的样子），
 * raws[k] 是下第 k 手之前那个局面的 raw。
 */
export class GameAnalysis {
  /**
   * @param {any} game
   * @param {{ you?: number, sims?: number, seed?: number, from?: number, now?: () => number }} [opts]
   */
  constructor(game, { you = BLACK, sims, seed = 1, from = 0, now } = {}) {
    this.you = you;
    this.sims = sims;
    this.seed = seed;
    this.now = now ?? clock;
    this.moves = game.moves.map((m) => m.cell);
    this.g = startOf(game);
    for (const c of this.moves.slice(0, from)) this.g.play(c);
    this.from = from;
    this.k = from;
    this.raws = [];
    this.tacs = [];
    this.movers = [];
    this.plies = [];
    this.cur = null;
    this.done = from >= this.moves.length;
    /** 最长的一片（毫秒）：页面每片 ≤ 16 ms。 */
    this.longest = 0;
  }

  /** 做一片（最多 sliceMs 毫秒左右）；做完了回 true。 */
  step(sliceMs = 12) {
    const t0 = this.now();
    for (;;) {
      // 战术检查的一件（一次局部死活最多约 10 ms）只在一片的开头做：不然接在搜索后面会超过 16 ms
      if (this.raws[this.k] !== undefined && this.now() - t0 > 1) break;
      this.unit(Math.max(1, sliceMs - (this.now() - t0)));
      if (this.done || this.now() - t0 >= sliceMs) break;
    }
    this.longest = Math.max(this.longest, this.now() - t0);
    return this.done;
  }

  /** 一件小事：搜现在这个局面的一段；或者这一手的战术检查；或者落下这一手。 */
  unit(left) {
    const k = this.k;
    if (this.raws[k] === undefined) {
      let budget = left;
      if (!this.cur) {
        this.cur = new Analysis(this.g, { ...(this.sims ? { sims: this.sims } : {}), seed: this.seed + k, now: this.now });
        // 新建搜索（展开根）约 1–2 ms
        budget -= 2;
      }
      if (!this.cur.step(Math.max(1, budget))) return;
      this.raws[k] = this.cur.best;
      this.cur = null;
      if (k > this.from) this.build(k - 1);
      if (k >= this.moves.length) this.done = true;
      return;
    }
    const cell = this.moves[k];
    if (this.tacs[k] === undefined) {
      this.tacIt ??= tacticsSteps(this.g, cell);
      const r = this.tacIt.next();
      if (r.done) {
        this.tacs[k] = r.value;
        this.tacIt = null;
      }
      return;
    }
    this.movers[k] = this.g.turn;
    this.g.play(cell);
    this.k = k + 1;
  }

  build(k) {
    const mover = this.movers[k];
    this.plies[k] = buildPly({
      game: { size: this.g.size, turn: mover },
      cell: this.moves[k],
      by: mover === this.you ? "you" : "her",
      turn: k + 1,
      before: this.raws[k],
      after: this.raws[k + 1],
      you: this.you,
      tactic: this.tacs[k],
    });
  }

  run() {
    while (!this.step(1e9));
    return this.plies;
  }
}
