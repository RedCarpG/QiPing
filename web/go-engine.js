// @ts-check
// 围棋的自带引擎（docs/go.md §2.2）：MCTS + RAVE + 3×3 模式 + 简单的战术（提子、逃叫吃、征子）。纯 JS、不碰 DOM。
// 搜索写成 step(sliceMs)：每段算十几毫秒就让出（小窗里开不了 Worker，web/think.js 的 runSliced 跑），测试里直接一口气跑完。
//
// 一次模拟：从根往下按「RAVE 估值」挑子节点（没有探索项，靠先验和 RAVE 把搜索铺开），到了叶子访问够了就展开，
// 再随机下到底（不填自己的眼；最后一手旁边有能提的先提、自己被叫吃先逃；最后一手周围合 3×3 好形的先下；不自己送吃），
// 数子定输赢，沿路回传，顺带 AMAF（这次模拟里后来下过的点也算进那一手的统计）。
// 每次模拟下完还记每个点归谁：平均下来就是「归属」（判死子、她该不该停一手都看它）。

import { BLACK, Board, EDGE, EMPTY, WHITE } from "./go-rules.js";
import { PAT3, code } from "./go-patterns.js";
import { bensonAlive, ladderCaptured } from "./go-tactics.js";

const RAVE_EQUIV = 3500;
const EXPAND_VISITS = 8;
const PRIOR_EVEN = 10;
const PRIOR_SELFATARI = 10;
const PRIOR_CAPTURE_ONE = 15;
const PRIOR_CAPTURE_MANY = 30;
const PRIOR_ESCAPE = 20;
const PRIOR_PAT3 = 10;
const PRIOR_NEAR = [24, 22, 8];
const PRIOR_EMPTYAREA = 10;
const PROB_CAPTURE = 0.9;
const PROB_PAT = 0.95;
const PROB_REJECT_BIG = 0.9;
const PROB_REJECT_ONE = 0.5;
/** 胜率都差不多（早就赢定、输定）时，目差多的那手略好一点：不然赢定了她会乱下（该提的大块不提）。 */
const SCORE_W = 0.05;

/** 三档（§2.2 的表）：让着你按模拟次数，认真、全力按时间（毫秒，切片以后的墙上时间）。 */
export const LEVELS = {
  easy: { 9: { sims: 3000 }, 13: { sims: 4000 }, 19: { sims: 4000 } },
  normal: { 9: { ms: 2000 }, 13: { ms: 4000 }, 19: { ms: 6000 } },
  hard: { 9: { ms: 5000 }, 13: { ms: 8000 }, 19: { ms: 10000 } },
};

/**
 * 「棋逢对手」的梯子（docs/adaptive-level.md §5.4，web/rungs.js 的 GO）：persona 是「一个什么样的人」，四类旋钮——
 *   漏看 miss：ladder（自己被叫吃的块逃出去还被征吃，她看不出来：照样逃）、atari（自己的块被叫吃了她没注意：不逃）；
 *     按「那一块」（块里最小的格子号）记在一局的 memory 里，**同一块一直是那个结果**（块变了样、换了最小的子才重抽）；
 *   偏好：near（离上一手近的先验 × 几）、capOne（提一子的先验 × 几）、edge（false：一二线不压低）、line3（三线的先验 × 几）、
 *     center（< 1：空旷处四线以上压低，不去中腹）、escape（逃叫吃的先验 × 几）、capMin / tactMargin（能提 ≥ capMin 子、
 *     胜率不比挑中的差 tactMargin 以上就提：「爱吃子」）；
 *   浅：sims（9 路每手几次模拟；13、19 路按 LEVELS.easy 的比例放大）；
 *   挑：top / power（访问数前 top 里按访问数的 power 次方抽）。
 * 没有 persona 时一点不变（原来三档：同一个种子走出同样的棋，test/ladder-go.test.ts 锁着）。
 */
export const MISS_KINDS = ["ladder", "atari"];

/** 一局的漏看记忆（同一块一直看不见，§5.1）：blind 是「种类:块」→ 看不见没有；misses 是抽中看不见的（报告用）。 */
export function newMemory() {
  return { blind: new Map(), misses: [] };
}

/** 一级（level 或 persona）→ new Search 的 opts（不含 rng、now）。persona 的模拟次数按路数放大。 */
export function searchSpec(level, persona, size) {
  if (!persona) return { ...LEVELS[level][size], pick: level === "easy" ? "soft" : "best", extend: level === "hard" };
  const scale = LEVELS.easy[size].sims / LEVELS.easy[9].sims;
  return { sims: Math.round(persona.sims * scale), pick: "best", extend: false };
}

class Node {
  constructor(move, color) {
    /** 这一手（内部下标，0 是停一手）、谁下的。 */
    this.move = move;
    this.color = color;
    this.n = 0;
    this.w = 0;
    this.an = 0;
    this.aw = 0;
    this.pn = 0;
    this.pw = 0;
    /** 这一手提几子、救活多大一块被叫吃的棋（展开时算的，准的）。 */
    this.cap = 0;
    this.esc = 0;
    /** 目差的和（从下这一手的一方看）。 */
    this.s = 0;
    /** AMAF 那一份的目差的和。 */
    this.as = 0;
    /** @type {Node[] | null} */
    this.kids = null;
  }
  /** 挑子节点时的估值：胜率（带先验）和 RAVE 按访问数混起来，再加一点目差。scale：目差多少算「多」（路数）。 */
  value(scale) {
    const v = this.n + this.pn;
    let e = v ? (this.w + this.pw) / v : 0.5;
    if (this.an) {
      const beta = this.an / (this.an + v + (v * this.an) / RAVE_EQUIV);
      e = beta * (this.aw / this.an) + (1 - beta) * e;
    }
    // 目差：自己的访问够了用自己的，没访问过用 AMAF 的（不然没访问过的点总是吃亏、永远轮不到）
    const m = this.n ? this.s / this.n : this.an ? this.as / this.an : 0;
    return e + SCORE_W * Math.tanh(m / scale);
  }
}

// ── 模拟里用的小判断（都不落子）─────────────────────────────

/** color 下在 p 以后这块有几口气（最多数到 max）、多大；提得掉对方的子就当气够（回 max）。
 * 数过的气用戳记数组（stampArr[q] === 这一回的号）去重，不再 libs.includes（以前每回一个数组、O(气²)）。 */
let stampArr = new Int32Array(0);
let stampV = 0;
function libsAfter(b, p, color, max) {
  const c = b.c;
  const dirs = b.dirs;
  const o = 3 - color;
  if (stampArr.length < b.len) stampArr = new Int32Array(b.len);
  const st = stampArr;
  const v = ++stampV;
  let n = 0;
  let size = 1;
  for (let d = 0; d < 4; d++) {
    const q = p + dirs[d];
    const cq = c[q];
    if (cq === EMPTY) {
      if (st[q] !== v) { st[q] = v; n++; }
    } else if (cq === o) {
      const h = b.head[q];
      if (b.libs[h] === b.touches(h, p)) {
        sizeOut = size;
        return max;
      }
    }
  }
  if (n >= max) {
    sizeOut = size;
    return n;
  }
  st[p] = v;
  let h0 = -1, h1 = -1, h2 = -1;
  for (let d = 0; d < 4; d++) {
    const q = p + dirs[d];
    if (c[q] !== color) continue;
    const h = b.head[q];
    if (h === h0 || h === h1 || h === h2) continue;
    if (h0 < 0) h0 = h; else if (h1 < 0) h1 = h; else h2 = h;
    size += b.sz[h];
    let s = h;
    do {
      for (let e = 0; e < 4; e++) {
        const r = s + dirs[e];
        if (c[r] === EMPTY && st[r] !== v) {
          st[r] = v;
          if (++n >= max) {
            sizeOut = size;
            return n;
          }
        }
      }
      s = b.nxt[s];
    } while (s !== h);
  }
  sizeOut = size;
  return n;
}
/** libsAfter 顺带算的「下了以后这块多大」。 */
let sizeOut = 1;

/** 块 h 只剩一口气：回那口气（内部下标），不然 0。 */
function soleLib(b, h) {
  const c = b.c;
  const dirs = b.dirs;
  let lib = 0;
  let s = h;
  do {
    for (let d = 0; d < 4; d++) {
      const q = s + dirs[d];
      if (c[q] === EMPTY && q !== lib) {
        if (lib) return 0;
        lib = q;
      }
    }
    s = b.nxt[s];
  } while (s !== h);
  return lib;
}

const tmpHeads = [];

/** 最后一手旁边：能提的（对方被叫吃）、要逃的（自己被叫吃，逃了气变多），挑一个。 */
const capCands = [];
function captureMove(b, color, rng) {
  const last = b.last;
  if (!last) return 0;
  const c = b.c;
  tmpHeads.length = 0;
  for (let d = -1; d < 4; d++) {
    const q = d < 0 ? last : last + b.dirs[d];
    const cq = c[q];
    if (cq !== BLACK && cq !== WHITE) continue;
    const h = b.head[q];
    if (b.libs[h] > 4) continue; // b.libs 是粗数的气（一口气和几颗子挨着就数几次）：大于 4 的块至少两口气，不会是叫吃，soleLib 一定是 0，不用走整块
    if (!tmpHeads.includes(h)) tmpHeads.push(h);
  }
  const cands = capCands;
  cands.length = 0;
  for (const h of tmpHeads) {
    const L = soleLib(b, h);
    if (!L) continue;
    if (c[h] !== color) {
      if (b.legal(L, color)) cands.push(L);
    } else {
      // 自己被叫吃：长出去气变多才逃；或者提掉叫吃着它的子
      if (b.legal(L, color) && libsAfter(b, L, color, 2) >= 2) cands.push(L);
      let s = h;
      do {
        for (let d = 0; d < 4; d++) {
          const q = s + b.dirs[d];
          if (c[q] === 3 - color) {
            const hq = b.head[q];
            if (b.libs[hq] > 4) continue;
            const L2 = soleLib(b, hq);
            if (L2 && b.legal(L2, color)) cands.push(L2);
          }
        }
        s = b.nxt[s];
      } while (s !== h);
    }
  }
  if (!cands.length) return 0;
  return cands[Math.floor(rng() * cands.length)];
}

/** 自己送吃：下了以后只剩一口气（提不了对方）。size ≥ 2 的块才算大。 */
function selfAtari(b, p, color) {
  const n = libsAfter(b, p, color, 2);
  return n < 2 ? sizeOut : 0;
}

/** 最后一手周围 8 个点里合好形的，挑一个。 */
function patternMove(b, color, rng) {
  const last = b.last;
  if (!last) return 0;
  const off = b.around8 ??= [-b.W - 1, -b.W, -b.W + 1, -1, 1, b.W - 1, b.W, b.W + 1];
  let start = Math.floor(rng() * 8);
  for (let k = 0; k < 8; k++) {
    const p = last + off[(start + k) & 7];
    if (b.c[p] !== EMPTY || !PAT3[code(b, p)]) continue;
    if (!b.legal(p, color)) continue;
    if (selfAtari(b, p, color) && rng() < PROB_REJECT_BIG) continue;
    return p;
  }
  return 0;
}

/** 随机挑一个空点：不填自己的眼、合规则、送吃的多半不下。没有能下的回 0（停一手）。 */
function randomMove(b, color, rng) {
  const ne = b.ne;
  if (!ne) return 0;
  const start = Math.floor(rng() * ne);
  for (let k = 0; k < ne; k++) {
    const p = b.empt[(start + k) % ne];
    if (b.isEye(p, color) || !b.legal(p, color)) continue;
    const sa = selfAtari(b, p, color);
    if (sa && rng() < (sa >= 2 ? PROB_REJECT_BIG : PROB_REJECT_ONE)) continue;
    return p;
  }
  return 0;
}

/** 一次随机对局下到底（就地改 b）；amaf[p] 记这一点第一次是谁下的。 */
function playout(b, color, amaf, rng, maxMoves) {
  let passes = 0;
  for (let m = 0; m < maxMoves && passes < 2; m++) {
    let p = 0;
    if (rng() < PROB_CAPTURE) p = captureMove(b, color, rng);
    if (!p && rng() < PROB_PAT) p = patternMove(b, color, rng);
    if (!p) p = randomMove(b, color, rng);
    if (p) {
      if (!amaf[p]) amaf[p] = color;
      b.play(p, color);
      passes = 0;
    } else {
      b.play(0, color);
      passes++;
    }
    color = 3 - color;
  }
}

/** 模拟下完的棋盘数子：子 + 四周只挨着一方的空点。回黑 − 白（不含贴目）；owner 给了就记每点归谁。 */
function quickScore(b, owner) {
  const c = b.c;
  const W = b.W;
  const n = b.n;
  let s = 0;
  for (let y = 1; y <= n; y++)
    for (let x = 1; x <= n; x++) {
      const p = y * W + x;
      let who = c[p];
      if (who === EMPTY) {
        let t = 0;
        t |= c[p - W] | c[p + 1] | c[p + W] | c[p - 1];
        t &= 3;
        // 3 = 两种都碰到（或者碰到边加别的，边的值 3 会把 1、2 盖掉：边上的点另看）
        if (t === 3) {
          let bl = 0;
          let wh = 0;
          for (const q of [p - W, p + 1, p + W, p - 1]) {
            if (c[q] === BLACK) bl = 1;
            else if (c[q] === WHITE) wh = 1;
          }
          who = bl && !wh ? BLACK : wh && !bl ? WHITE : 0;
        } else who = t === BLACK || t === WHITE ? t : 0;
      }
      if (who === BLACK) s++;
      else if (who === WHITE) s--;
      if (owner) owner[p] = who;
    }
  return s;
}

/** 一个随机数（种子可重放；测试用）。 */
export function makeRng(seed = (Math.random() * 2 ** 31) | 0) {
  let a = seed | 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clock = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

/**
 * 搜一手。game：go-rules.js 的 Game（只读，搜之前拷一份棋盘）。
 * opts：sims（最多几次模拟）、ms（最多多久）、ban（她这一手不能下的点，游历的卡用）、pick（"best" 访问最多的 / "soft" 访问数前 4 按平方抽，让着你那档）、
 *   extend（局面复杂时多想一会儿，最多 × 1.5，全力那档）、rng、now（钟，默认 performance.now；测试传假的）。
 * 用法：while (!s.step(12)) {}；s.best → { cell, winrate（她这一方）, sims, own（每点归属，黑为正）, top（前几手）, ms }。
 */
export class Search {
  constructor(game, opts = {}) {
    this.game = game;
    this.n = game.size;
    this.color = game.turn;
    this.root = game.board.clone();
    this.b = new Board(this.n);
    this.rng = opts.rng ?? makeRng();
    this.now = opts.now ?? clock;
    this.maxSims = opts.sims ?? Infinity;
    this.ms = opts.ms ?? (opts.sims ? Infinity : 2000);
    this.pick = opts.pick ?? "best";
    this.extend = !!opts.extend;
    /** 「棋逢对手」：这一级的 persona、一局的漏看记忆、页面分析说保得住的几点（赢定了只在里面挑，§4.4）。 */
    this.persona = opts.persona ?? null;
    this.memory = this.persona ? (opts.memory ?? newMemory()) : null;
    this.safe = this.persona && opts.safe?.length ? new Set(opts.safe) : null;
    /** 这一手看不见的（「种类:块」），报告用。 */
    this.blind = null;
    this.komi = game.komi + game.bonus;
    this.amaf = new Uint8Array(this.root.len);
    this.ownSum = new Float64Array(this.root.len);
    this.ownBuf = new Uint8Array(this.root.len);
    this.maxMoves = this.n * this.n * 3;
    this.sims = 0;
    this.started = 0;
    this.spent = 0;
    this.longest = 0;
    this.best = null;
    /** 游历的卡（禁区、封边）：她这一手不能下的点（格子号；只管根上这一手，树里照常）。 */
    this.ban = opts.ban?.length ? new Set(opts.ban) : null;
    // 根马上展开，kids 不会是 null
    this.tree = /** @type {Node & { kids: Node[] }} */ (new Node(this.root.last, 3 - this.color));
    this.expand(this.tree, this.root, this.color, true);
    /** 赢定了时看不见的块这一手重新抽过的（id → 还是看不见），blindTo 里第一次用到才建。 @type {Map<string, boolean> | undefined} */
    this.reseen;
  }

  /** 展开：每个能下的点一个子节点（不填自己的眼），带先验。atRoot 时再挡掉全局同形。 */
  expand(node, b, color, atRoot = false) {
    const kids = [];
    const o = 3 - color;
    const n = this.n;
    const W = b.W;
    // 全盘被叫吃的块：能提的、能逃的
    const capture = new Map();
    const escape = new Map();
    const seenH = new Set();
    for (let k = 0; k < b.ne; k++) {
      // 只看挨着空点的块
      const p = b.empt[k];
      for (const d of b.dirs) {
        const q = p + d;
        const cq = b.c[q];
        if (cq !== BLACK && cq !== WHITE) continue;
        const h = b.head[q];
        if (seenH.has(h)) continue;
        seenH.add(h);
        const L = soleLib(b, h);
        if (!L) continue;
        if (cq === o) capture.set(L, (capture.get(L) ?? 0) + b.sz[h]);
        else escape.set(L, h);
      }
    }
    const P = this.persona;
    const nearMul = P?.near ?? 1;
    const escMul = P?.escape ?? 1;
    const last = b.last;
    const lx = last ? last % W : -99;
    const ly = last ? Math.floor(last / W) : -99;
    for (let k = 0; k < b.ne; k++) {
      const p = b.empt[k];
      if (b.isEye(p, color) || !b.legal(p, color)) continue;
      if (atRoot && this.ban?.has(b.cell(p))) continue;
      if (atRoot && this.game.seen.size > 1) {
        const t = b.clone();
        t.play(p, color);
        if (this.game.seen.has(t.key())) continue;
      }
      const kid = new Node(p, color);
      kid.pn = PRIOR_EVEN;
      kid.pw = PRIOR_EVEN / 2;
      const x = p % W;
      const y = Math.floor(p / W);
      const dist = Math.abs(x - lx) + Math.abs(y - ly);
      if (dist <= 3) {
        const v = PRIOR_NEAR[Math.max(0, dist - 1)] * nearMul;
        kid.pn += v;
        kid.pw += v;
      }
      const cap = capture.get(p);
      kid.cap = cap ?? 0;
      if (cap) {
        const v = cap > 1 ? PRIOR_CAPTURE_MANY : PRIOR_CAPTURE_ONE * (P?.capOne ?? 1);
        kid.pn += v;
        kid.pw += v;
      }
      const esc = escape.get(p);
      const blind = esc && P && color === this.color ? this.blindTo(b, esc, atRoot) : null;
      // 没注意这一块被叫吃（漏看）：救它的那一手她不考虑（先验压低）
      if (esc && blind === "atari") kid.pn += PRIOR_ESCAPE * 2;
      if (esc && blind !== "atari") {
        // 逃：逃出去以后还被征吃的不算（persona 看不见征子的：照样当逃得掉）
        const t = b.clone();
        t.play(p, color);
        const h = t.head[p];
        const libs = t.liberties(h, 3);
        if (libs >= 3 || (libs === 2 && (blind === "ladder" || !ladderLost(t, h)))) {
          kid.esc = b.sz[esc];
          kid.pn += PRIOR_ESCAPE * escMul;
          kid.pw += PRIOR_ESCAPE * escMul;
        } else {
          kid.pn += PRIOR_ESCAPE;
        }
      }
      if (PAT3[code(b, p)]) {
        kid.pn += PRIOR_PAT3;
        kid.pw += PRIOR_PAT3;
      }
      if (!cap && selfAtari(b, p, color)) kid.pn += PRIOR_SELFATARI;
      // 空旷的地方：一、二线压低，三线（13、19 路还有四线）抬一点：不然随机模拟爱下边上、19 路开局爱下中腹
      if (!this.near(b, p, 3)) {
        const line = Math.min(x, y, n + 1 - x, n + 1 - y);
        if (line <= 2) {
          if (P?.edge !== false) kid.pn += PRIOR_EMPTYAREA;
        } else if (line === 3 || (line === 4 && n >= 13)) {
          // 13、19 路的布局：空的角、边上三四线（星位、小目这一带）先验给得重，中腹的压低
          const v = (n >= 13 ? PRIOR_EMPTYAREA * 4 : PRIOR_EMPTYAREA) * (line === 3 ? (P?.line3 ?? 1) : 1);
          kid.pn += v;
          kid.pw += v;
        } else if (n >= 13) kid.pn += PRIOR_EMPTYAREA;
        // 「守边」：中腹（空旷处四线以上）再压低
        if (P?.center !== undefined && line >= 4) kid.pn += PRIOR_EMPTYAREA * 2 * (1 - P.center);
      }
      kids.push(kid);
    }
    node.kids = kids;
  }

  /**
   * 她自己被叫吃的块 h（下在 b 上）：这一块她看不看得见（persona 的漏看）。回 "atari"（没注意被叫吃）、"ladder"（看不出征子）或 null。
   * 根上第一次碰到这一块时按概率抽一次、记进 memory（同一块一直是那个结果）；树里更深的地方只查、不抽。
   * 页面说她赢定了（safe）：看不见的一半重新看见（这一手临时的，不改记忆；§4.4）。
   */
  blindTo(b, h, atRoot) {
    const miss = this.persona.miss;
    if (!miss) return null;
    let key = Infinity;
    for (const s of b.stones(h)) key = Math.min(key, b.cell(s));
    for (const kind of MISS_KINDS) {
      const pr = miss[kind];
      if (!pr) continue;
      const id = `${kind}:${key}`;
      let hid = this.memory.blind.get(id);
      if (hid === undefined) {
        if (!atRoot) continue;
        hid = this.rng() < pr;
        this.memory.blind.set(id, hid);
        if (hid) this.memory.misses.push({ kind, key });
      }
      if (!hid) continue;
      if (atRoot && this.safe) {
        this.reseen ??= new Map();
        if (!this.reseen.has(id)) this.reseen.set(id, this.rng() < 0.5);
        if (this.reseen.get(id)) continue;
      }
      if (atRoot) (this.blind ??= new Set()).add(id);
      return kind;
    }
    return null;
  }

  /** p 附近（曼哈顿距离 ≤ r）有没有子。 */
  near(b, p, r) {
    const W = b.W;
    const x = p % W;
    for (let dy = -r; dy <= r; dy++)
      for (let dx = -r + Math.abs(dy); dx <= r - Math.abs(dy); dx++) {
        const q = p + dy * W + dx;
        if (q < 0 || q >= b.len || x + dx < 1 || x + dx > b.n) continue;
        const c = b.c[q];
        if (c === BLACK || c === WHITE) return true;
      }
    return false;
  }

  /** 挑子节点：RAVE 估值最高的（一样高的随便挑一个）。 */
  select(node) {
    let best = null;
    let bv = -1;
    for (const k of node.kids) {
      const v = k.value(this.n) + this.rng() * 1e-6;
      if (v > bv) {
        bv = v;
        best = k;
      }
    }
    return best;
  }

  /** 一次模拟。 */
  simulate() {
    const b = this.b.copyFrom(this.root);
    const amaf = this.amaf;
    amaf.fill(0);
    let color = this.color;
    let node = this.tree;
    const path = [node];
    while (node.kids && node.kids.length) {
      const kid = this.select(node);
      if (!amaf[kid.move]) amaf[kid.move] = color;
      b.play(kid.move, color);
      path.push(kid);
      node = kid;
      color = 3 - color;
      if (!node.kids && node.n >= EXPAND_VISITS) this.expand(node, b, color);
    }
    playout(b, color, amaf, this.rng, this.maxMoves);
    const s = quickScore(b, this.ownBuf) - this.komi;
    const winner = s > 0 ? BLACK : WHITE;
    // 归属：只记从根出发的（每次都是）
    const own = this.ownBuf;
    const sum = this.ownSum;
    for (let p = 0; p < own.length; p++) {
      const o = own[p];
      if (o === BLACK) sum[p]++;
      else if (o === WHITE) sum[p]--;
    }
    for (let k = 0; k < path.length; k++) {
      const nd = path[k];
      nd.n++;
      if (nd.color === winner) nd.w++;
      nd.s += nd.color === BLACK ? s : -s;
      // AMAF：这一层的兄弟节点里，这次模拟后来由同一方下过的点也记一次
      if (nd.kids && k + 1 <= path.length) {
        const mover = 3 - nd.color;
        for (const kid of nd.kids) {
          if (amaf[kid.move] === mover) {
            kid.an++;
            if (winner === mover) kid.aw++;
            kid.as += mover === BLACK ? s : -s;
          }
        }
      }
    }
    this.sims++;
  }

  /** 前两手的访问数差不多（第二手 ≥ 第一手的 80%）：局面复杂，「全力」那档多想一会儿（最多 × 1.5）。 */
  close() {
    let a = 0;
    let b = 0;
    for (const k of this.tree.kids) {
      if (k.n > a) {
        b = a;
        a = k.n;
      } else if (k.n > b) b = k.n;
    }
    return a > 0 && b >= a * 0.8;
  }

  /** 算一段（最多 sliceMs 毫秒）；算完了回 true，结果在 best。 */
  step(sliceMs = 12) {
    const t0 = this.now();
    if (!this.started) this.started = t0;
    if (!this.tree.kids.length) {
      this.finish();
      return true;
    }
    do {
      this.simulate();
      if (this.sims >= this.maxSims) break;
    } while (this.now() - t0 < sliceMs);
    const t1 = this.now();
    this.longest = Math.max(this.longest, t1 - t0);
    this.spent += t1 - t0;
    const used = t1 - this.started;
    if (this.sims >= this.maxSims || (used >= this.ms && !(this.extend && used < this.ms * 1.5 && this.close()))) {
      this.finish();
      return true;
    }
    return false;
  }

  finish() {
    const kids = [...(this.tree.kids ?? [])].sort((a, b) => b.n - a.n);
    const n = this.n;
    const own = new Float32Array(n * n);
    const total = Math.max(1, this.sims);
    for (let i = 0; i < n * n; i++) own[i] = this.ownSum[this.root.pt(i)] / total;
    let pick = kids[0];
    const P = this.persona;
    if (P) {
      // 赢定了（页面分析说保得住的几点）：只在那几点里挑
      const safe = this.safe;
      const pool = safe ? kids.filter((k) => safe.has(this.root.cell(k.move))) : [];
      const top = pool.length ? pool.slice(0, P.top ?? 1) : kids.slice(0, P.top ?? 1).filter((k) => k.n > 0);
      if (top.length) {
        const weights = top.map((k) => Math.pow(k.n, P.power ?? 1) + 1e-9);
        let r = this.rng() * weights.reduce((a, b) => a + b, 0);
        pick = top[top.length - 1];
        for (let k = 0; k < top.length; k++) {
          r -= weights[k];
          if (r <= 0) {
            pick = top[k];
            break;
          }
        }
      }
    } else if (this.pick === "soft" && kids.length > 1) {
      const top = kids.slice(0, 4).filter((k) => k.n > 0);
      const weights = top.map((k) => k.n * k.n);
      let r = this.rng() * weights.reduce((a, b) => a + b, 0);
      for (let k = 0; k < top.length; k++) {
        r -= weights[k];
        if (r <= 0) {
          pick = top[k];
          break;
        }
      }
    }
    const wr = (k) => (k && k.n ? k.w / k.n : 0.5);
    // 准的战术先于模拟的噪声：能提 ≥ 3 子、或者能救活自己被叫吃的 ≥ 3 子，而胜率不比挑中的那手差 10% 以上，就下它
    // （模拟里赢定了的局面每手胜率都差不多，不这样她会放着该提的大块不提）
    if (pick) {
      // persona：「爱吃子」能提 ≥ capMin 子就提、允许差 tactMargin；看不见的块（esc 是 0）不救
      const capMin = P?.capMin ?? 3;
      const margin = P?.tactMargin ?? 0.1;
      const big = (k) => Math.max(k.cap >= capMin ? Math.max(k.cap, 3) : 0, k.esc);
      const ok = (k) => !this.safe || this.safe.has(this.root.cell(k.move));
      const tact = kids.filter((k) => big(k) >= 3 && k.n > 0 && wr(k) >= wr(pick) - margin && ok(k)).sort((a, b) => big(b) - big(a))[0];
      if (tact && big(tact) > big(pick)) pick = tact;
    }
    this.best = {
      cell: pick ? this.root.cell(pick.move) : -1,
      winrate: pick ? wr(pick) : wr(kids[0]),
      sims: this.sims,
      own,
      top: kids.slice(0, 5).map((k) => ({ cell: this.root.cell(k.move), visits: k.n, winrate: wr(k) })),
      ms: this.spent,
      longest: this.longest,
    };
  }
}

/** 征子里逃不掉（两口气的块：对方叫吃哪一头都被征吃）。 */
function ladderLost(b, h) {
  const color = b.c[h];
  const libs = [];
  b.liberties(h, 3, libs);
  for (const A of libs) {
    if (!b.legal(A, 3 - color)) continue;
    const t = b.clone();
    t.play(A, 3 - color);
    if (t.c[h] !== color) return true;
    if (t.liberties(t.head[h], 2) === 1 && ladderCaptured(t, t.head[h])) return true;
  }
  return false;
}

// ── 死子、该不该停一手 ─────────────────────────────

/**
 * 判死子（§1.4）：从现在的局面随机下一批到底，看每颗子最后归谁；一块棋 ≥ 70% 的模拟里被对方占了就判死；
 * Benson 判出无条件活的钉成活。用法和 Search 一样（step / best），best → { dead（格子号）, own（归属，黑为正）, sims }。
 */
export class DeadStones {
  constructor(game, opts = {}) {
    this.game = game;
    this.root = game.board.clone();
    this.b = new Board(game.size);
    this.color = game.turn;
    this.rng = opts.rng ?? makeRng();
    this.total = opts.sims ?? (game.size <= 9 ? 2000 : game.size <= 13 ? 1500 : 1000);
    this.amaf = new Uint8Array(this.root.len);
    this.buf = new Uint8Array(this.root.len);
    this.blackCnt = new Uint32Array(this.root.len);
    this.whiteCnt = new Uint32Array(this.root.len);
    this.sims = 0;
    this.best = null;
    this.longest = 0;
  }

  step(sliceMs = 12) {
    const t0 = clock();
    while (this.sims < this.total) {
      const b = this.b.copyFrom(this.root);
      playout(b, this.color, this.amaf, this.rng, this.root.n * this.root.n * 3);
      quickScore(b, this.buf);
      for (let p = 0; p < this.buf.length; p++) {
        if (this.buf[p] === BLACK) this.blackCnt[p]++;
        else if (this.buf[p] === WHITE) this.whiteCnt[p]++;
      }
      this.sims++;
      if (clock() - t0 >= sliceMs) break;
    }
    this.longest = Math.max(this.longest, clock() - t0);
    if (this.sims < this.total) return false;
    this.finish();
    return true;
  }

  finish() {
    const b = this.root;
    const n = b.n;
    const N = Math.max(1, this.sims);
    const alive = new Set([...bensonAlive(b, BLACK), ...bensonAlive(b, WHITE)]);
    const dead = [];
    const seen = new Set();
    for (let p = 0; p < b.len; p++) {
      const c = b.c[p];
      if (c !== BLACK && c !== WHITE) continue;
      const h = b.head[p];
      if (seen.has(h)) continue;
      seen.add(h);
      if (alive.has(h)) continue;
      const stones = b.stones(h);
      let lost = 0;
      for (const s of stones) lost += (c === BLACK ? this.whiteCnt[s] : this.blackCnt[s]) / N;
      if (lost / stones.length >= 0.7) for (const s of stones) dead.push(b.cell(s));
    }
    const own = new Float32Array(n * n);
    for (let i = 0; i < n * n; i++) {
      const p = b.pt(i);
      own[i] = (this.blackCnt[p] - this.whiteCnt[p]) / N;
    }
    this.best = { dead: dead.sort((a, c) => a - c), own, sims: this.sims };
  }
}

/**
 * 点了一颗子：整块和「同一片里被围着的同色子」一起切换死活（§1.4 第 3 条）。
 * 从这颗子出发，走过空点和同色的子（碰到对方的子就停），找到的同色子都算。回格子号的列表。
 */
export function deadGroupOf(game, cell) {
  const b = game.board;
  const p0 = b.pt(cell);
  const color = b.c[p0];
  if (color !== BLACK && color !== WHITE) return [];
  const seen = new Uint8Array(b.len);
  const stack = [p0];
  seen[p0] = 1;
  const out = [];
  while (stack.length) {
    const q = stack.pop();
    if (b.c[q] === color) out.push(b.cell(q));
    for (const d of b.dirs) {
      const r = q + d;
      if (seen[r]) continue;
      const cr = b.c[r];
      if (cr === EDGE || cr === 3 - color) continue;
      seen[r] = 1;
      stack.push(r);
    }
  }
  return out.sort((a, c) => a - c);
}

/**
 * 她这一手下哪（§2.2「停一手」）：搜索的结果 best 再过一道「该不该停一手」。回格子号（−1 是停一手）。
 *   · 你刚停了一手：照现在数（死子照归属判）她已经赢了，或者没有还在争的空点了（每个空点 |归属| ≥ 0.8）——她也停，进点目；
 *   · 没有还在争的空点了、你没停：你下在她地里那手旁边（两路以内）她应一手，别的地方不去填自己的地，停一手；
 *   · 下了很久（超过 2 × 交叉点数手）：停一手，免得下不完。
 */
export function decide(game, best) {
  if (!best || best.cell < 0) return -1;
  const n = game.size;
  const b = game.board;
  const color = game.turn;
  const own = best.own;
  let open = 0;
  for (let i = 0; i < n * n; i++) {
    const p = b.pt(i);
    if (b.c[p] !== EMPTY || b.isEye(p, color)) continue;
    if (Math.abs(own[i]) < 0.8) open++;
  }
  const last = game.moves.at(-1);
  if (last && last.cell === -1) {
    const s = game.score(deadFromOwn(game, own));
    const mine = color === BLACK ? s.margin > 0 : s.margin < 0;
    return mine || open === 0 ? -1 : best.cell;
  }
  if (game.moves.length > n * n * 2) return -1;
  if (open === 0) {
    if (!last) return -1;
    const dx = Math.abs((last.cell % n) - (best.cell % n));
    const dy = Math.abs(Math.floor(last.cell / n) - Math.floor(best.cell / n));
    return dx + dy <= 2 ? best.cell : -1;
  }
  return best.cell;
}

/** 判死子要的只是 own：从归属直接拼死子（她停一手前用，不用再跑一批）。 */
export function deadFromOwn(game, own) {
  const b = game.board;
  const alive = new Set([...bensonAlive(b, BLACK), ...bensonAlive(b, WHITE)]);
  const dead = [];
  const seen = new Set();
  for (let p = 0; p < b.len; p++) {
    const c = b.c[p];
    if (c !== BLACK && c !== WHITE) continue;
    const h = b.head[p];
    if (seen.has(h) || alive.has(h)) continue;
    seen.add(h);
    const stones = b.stones(h);
    let s = 0;
    for (const q of stones) s += own[b.cell(q)];
    const avg = s / stones.length;
    // 归属 −1–1（黑为正）：黑块平均 < −0.4（≥ 70% 归白）判死
    if ((c === BLACK && avg < -0.4) || (c === WHITE && avg > 0.4)) for (const q of stones) dead.push(b.cell(q));
  }
  return dead.sort((a, c) => a - c);
}

/** 测试、实测用的两个陪练：随机下（不填自己的眼），和「只看一步」的简单规则（能提就提、被叫吃就逃，不然随机）。 */
export function randomPlayer(game, rng) {
  const b = game.board;
  const color = game.turn;
  const ne = b.ne;
  const start = Math.floor(rng() * ne);
  for (let k = 0; k < ne; k++) {
    const p = b.empt[(start + k) % ne];
    if (b.isEye(p, color)) continue;
    const cell = b.cell(p);
    if (game.legal(cell)) return cell;
  }
  return -1;
}

export function simplePlayer(game, rng) {
  const b = game.board;
  const color = game.turn;
  let bestCap = 0;
  let capCell = -1;
  let escCell = -1;
  const seen = new Set();
  for (let p = 0; p < b.len; p++) {
    const c = b.c[p];
    if (c !== BLACK && c !== WHITE) continue;
    const h = b.head[p];
    if (seen.has(h)) continue;
    seen.add(h);
    const L = soleLib(b, h);
    if (!L) continue;
    const cell = b.cell(L);
    if (c !== color) {
      if (b.sz[h] > bestCap && game.legal(cell)) {
        bestCap = b.sz[h];
        capCell = cell;
      }
    } else if (escCell < 0 && game.legal(cell) && libsAfter(b, L, color, 2) >= 2) escCell = cell;
  }
  if (capCell >= 0) return capCell;
  if (escCell >= 0) return escCell;
  return randomPlayer(game, rng);
}
