// @ts-check
// 她下五子棋的算法（本机的，不调模型）：给每个空格打分（看四个方向成了什么形：连五、活四、冲四、活三……），
// 再做有限深度的搜索（负极大值 + α-β 剪枝，只看分高的几步），全力那档先找「连续冲四」能不能直接赢（VCF）。
// 三档：让着你（只看一步、会走神）· 认真（看三步）· 全力（逐层加深到时间用完，约 250 毫秒）。
// 「跟着你」的梯子（docs/adaptive-level.md §5.2）：Search 多一个 persona（web/rungs.js 的一级）——漏看、偏好、浅、挑；
// 没有 persona 时走原来的三档，一点不变（同一个种子走出同样的棋，test/ladder.test.ts 锁住）。
//
// 不碰 DOM：页面用 think.js 把搜索切成小段跑（小窗的页面在沙盒 iframe 里开不了 Worker），测试直接同步跑。

import { BLACK, DIRS, EMPTY, SIZE, WHITE, inside, index, other } from "./gomoku-rules.js";
import { forbidden } from "./renju.js";

export const LEVELS = ["easy", "normal", "hard"];

// ── 一个方向上的形 ─────────────────────────────
// 以要下的格子为中心，往两边各看 4 格，一共 9 格：每格是空(0)、自己(1)、挡住(2，对方的子或者出界)。
// 中心以外 8 格编成一个三进制数，查表就知道这个方向成了什么形。表在载入时算一次（3^8 = 6561 种）。

export const SHAPE = { NONE: 0, TWO: 1, OPEN2: 2, THREE: 3, OPEN3: 4, FOUR: 5, OPEN4: 6, FIVE: 7 };
export const POW = [1, 3, 9, 27, 81, 243, 729, 2187];
export const SHAPES = new Uint8Array(6561);

function cellsOf(code) {
  const c = new Array(9);
  let n = code;
  for (let k = 0; k < 9; k++) {
    if (k === 4) {
      c[k] = 1;
      continue;
    }
    c[k] = n % 3;
    n = Math.floor(n / 3);
  }
  return c;
}

function codeOf(c) {
  let code = 0;
  let k = 0;
  for (let i = 0; i < 9; i++) if (i !== 4) code += c[i] * POW[k++];
  return code;
}

/** 这 9 格里、过中心的五格窗口：连五了吗；差一个就五的空格有几个。 */
function fivesAndWins(c) {
  let five = false;
  const wins = new Set();
  for (let s = 0; s <= 4; s++) {
    let own = 0;
    let empty = -1;
    let blocked = false;
    for (let i = s; i < s + 5; i++) {
      if (c[i] === 1) own++;
      else if (c[i] === 2) blocked = true;
      else empty = i;
    }
    if (blocked) continue;
    if (own === 5) five = true;
    else if (own === 4) wins.add(empty);
  }
  return { five, wins: wins.size };
}

function classify(code) {
  const c = cellsOf(code);
  const { five, wins } = fivesAndWins(c);
  if (five) return SHAPE.FIVE;
  if (wins >= 2) return SHAPE.OPEN4;
  if (wins === 1) return SHAPE.FOUR;
  // 再下一个子能成什么
  let best = SHAPE.NONE;
  for (let i = 0; i < 9; i++) {
    if (c[i] !== 0) continue;
    c[i] = 1;
    const next = SHAPES[codeOf(c)] || classify(codeOf(c));
    c[i] = 0;
    if (next === SHAPE.OPEN4) best = Math.max(best, SHAPE.OPEN3);
    else if (next === SHAPE.FOUR) best = Math.max(best, SHAPE.THREE);
    else if (next === SHAPE.OPEN3) best = Math.max(best, SHAPE.OPEN2);
    else if (next === SHAPE.THREE) best = Math.max(best, SHAPE.TWO);
  }
  return best;
}

// 从子多的往子少的算（多一个子的先算好，classify 里直接查表）
{
  const codes = Array.from({ length: 6561 }, (_, i) => i);
  const owns = (code) => cellsOf(code).filter((v) => v === 1).length;
  codes.sort((a, b) => owns(b) - owns(a));
  for (const code of codes) SHAPES[code] = classify(code);
}

// ── 一个空格的分 ─────────────────────────────

export const SCORE = { WIN: 10_000_000, LIVE4: 1_000_000, FOUR_THREE: 100_000, DOUBLE3: 50_000 };
const SHAPE_SCORE = [0, 20, 120, 150, 1200, 1500, 0, 0];

// ── 借石（游历的卡，docs/board-games/journey-cards-redesign.md §3）─────────
// 石头（格子里是 ROCK_CELL）平时对谁都是挡住；带着「借石」的那一方，石头在它的连线里算它的子：
//   lend 1（初）：五格里最多借一块；lend ≥ 2（精）：不限几块（石头直接当自己的子，查原来那张表）。
// 一块的那一张表是四进制（空 0、自己 1、挡住 2、石头 3，4^8 = 65536 种），第一次要用时才算。

/** 石头在格子里的值（web/journey/rules.js 的 ROCK）。 */
export const ROCK_CELL = 3;
/** lend 到这个数就是「不限几块」。 */
export const LEND_ALL = 2;
const POW4 = [1, 4, 16, 64, 256, 1024, 4096, 16384];
let SHAPES1 = null;

function cells4(code) {
  const c = new Array(9);
  let n = code;
  for (let k = 0; k < 9; k++) {
    if (k === 4) {
      c[k] = 1;
      continue;
    }
    c[k] = n & 3;
    n >>= 2;
  }
  return c;
}

function code4(c) {
  let code = 0;
  let k = 0;
  for (let i = 0; i < 9; i++) if (i !== 4) code += c[i] * POW4[k++];
  return code;
}

/** 和 fivesAndWins 一样，石头算自己的子、一个五格窗口里最多借一块。 */
function fivesAndWins1(c) {
  let five = false;
  const wins = new Set();
  for (let s = 0; s <= 4; s++) {
    let own = 0;
    let rocks = 0;
    let empty = -1;
    let blocked = false;
    for (let i = s; i < s + 5; i++) {
      if (c[i] === 1) own++;
      else if (c[i] === 3) {
        own++;
        rocks++;
      } else if (c[i] === 2) blocked = true;
      else empty = i;
    }
    if (blocked || rocks > 1) continue;
    if (own === 5) five = true;
    else if (own === 4) wins.add(empty);
  }
  return { five, wins: wins.size };
}

function classify1(code, table) {
  const c = cells4(code);
  const { five, wins } = fivesAndWins1(c);
  if (five) return SHAPE.FIVE;
  if (wins >= 2) return SHAPE.OPEN4;
  if (wins === 1) return SHAPE.FOUR;
  let best = SHAPE.NONE;
  for (let i = 0; i < 9; i++) {
    if (c[i] !== 0) continue;
    c[i] = 1;
    const next = table[code4(c)];
    c[i] = 0;
    if (next === SHAPE.OPEN4) best = Math.max(best, SHAPE.OPEN3);
    else if (next === SHAPE.FOUR) best = Math.max(best, SHAPE.THREE);
    else if (next === SHAPE.OPEN3) best = Math.max(best, SHAPE.OPEN2);
    else if (next === SHAPE.THREE) best = Math.max(best, SHAPE.TWO);
  }
  return best;
}

/** 借一块的形表（第一次用时算，从空格少的往多的算：多一个自己的子的先算好）。 */
function shapes1() {
  if (SHAPES1) return SHAPES1;
  const table = new Uint8Array(65536);
  const empties = (code) => cells4(code).filter((v) => v === 0).length;
  const codes = Array.from({ length: 65536 }, (_, i) => i).sort((a, b) => empties(a) - empties(b));
  for (const code of codes) table[code] = classify1(code, table);
  SHAPES1 = table;
  return table;
}

/**
 * color 下在 (x, y) 时四个方向的形。lend：color 能借几块石头（0 不借，石头是挡住；1 一条线借一块；≥ 2 不限）。
 */
export function shapesAt(cells, x, y, color, lend = 0) {
  const out = [0, 0, 0, 0];
  const one = lend === 1;
  const table = one ? shapes1() : SHAPES;
  const all = lend >= LEND_ALL;
  for (let d = 0; d < 4; d++) {
    const [dx, dy] = DIRS[d];
    let code = 0;
    let k = 0;
    for (let s = -4; s <= 4; s++) {
      if (s === 0) continue;
      const cx = x + dx * s;
      const cy = y + dy * s;
      let v;
      if (!inside(cx, cy)) v = 2;
      else {
        const cell = cells[cy * SIZE + cx];
        v = cell === EMPTY ? 0 : cell === color ? 1 : cell === ROCK_CELL && lend ? (all ? 1 : 3) : 2;
      }
      code += v * (one ? POW4[k++] : POW[k++]);
    }
    out[d] = table[code];
  }
  return out;
}

/** 把四个方向的形合成一个分；fours 是冲四、活四、连五的个数（能逼对方应的）。 */
export function combine(shapes) {
  let n5 = 0;
  let n4o = 0;
  let n4 = 0;
  let n3o = 0;
  let base = 0;
  for (const s of shapes) {
    if (s === SHAPE.FIVE) n5++;
    else if (s === SHAPE.OPEN4) n4o++;
    else if (s === SHAPE.FOUR) n4++;
    else if (s === SHAPE.OPEN3) n3o++;
    base += SHAPE_SCORE[s];
  }
  if (n5) return SCORE.WIN;
  if (n4o || n4 >= 2) return SCORE.LIVE4;
  if (n4 && n3o) return SCORE.FOUR_THREE;
  if (n3o >= 2) return SCORE.DOUBLE3;
  return base;
}

export function pointScore(cells, x, y, color, lend = 0) {
  return combine(shapesAt(cells, x, y, color, lend));
}

/** 这一步能不能逼对方应（冲四以上）。 */
export function makesFour(cells, x, y, color, lend = 0) {
  for (const s of shapesAt(cells, x, y, color, lend)) if (s >= SHAPE.FOUR) return true;
  return false;
}

// ── 搜索用的棋盘：带「附近有子」的计数，候选只在已有子两格以内 ─────────

const NEAR = 2;
// ── 增量形码：每格每个方向前后各 4 格的三进制码（0 空、1 自己、2 对方或界外），两种颜色各一份。
// put / take 时只改受影响的至多 32 个（AFFECT：格子 i 落子会改到哪些「格 × 方向」的码、AFFW：改的是哪一位的权）；
// candidates 直接 SHAPES[码]，和 shapesAt 逐格看出来的一样（有石头、借石、盲下时不用它）。
const SD = [0, 0, 0, 0];
const CODE0 = new Int32Array(SIZE * SIZE * 4);
const AFFECT = new Int32Array(SIZE * SIZE * 32).fill(-1);
const AFFW = new Int32Array(SIZE * SIZE * 32);
for (let i = 0; i < SIZE * SIZE; i++) {
  const x = i % SIZE;
  const y = (i - x) / SIZE;
  for (let d = 0; d < 4; d++) {
    const [dx, dy] = DIRS[d];
    let k = 0;
    let c = 0;
    for (let s = -4; s <= 4; s++) {
      if (s === 0) continue;
      if (!inside(x + dx * s, y + dy * s)) c += 2 * POW[k];
      // 格子 j = i - s·dir 看 i：i 在 j 的第 s 格（码里的第 k 位）
      const jx = x - dx * s;
      const jy = y - dy * s;
      if (inside(jx, jy)) {
        AFFECT[i * 32 + d * 8 + k] = (jy * SIZE + jx) * 4 + d;
        AFFW[i * 32 + d * 8 + k] = POW[k];
      }
      k++;
    }
    CODE0[i * 4 + d] = c;
  }
}

/** @typedef {{ i: number, a: number, d: number, f: boolean }} Candidate */
export class Board {
  constructor(cells) {
    this.cells = Int8Array.from(cells);
    /** 借石：lend[color] 是那一方能借几块石头（见 shapesAt）；没有就谁都不借。 */
    this.lend = null;
    this.near = new Int16Array(SIZE * SIZE);
    this.count = 0;
    // 每格四个方向的三进制码（两种颜色各一份），put/take 时增量改；有石头（ROCK_CELL）时不用
    /** 下标是颜色（1 黑、2 白；0 不用，是 null）。 @type {Int32Array[]} */
    this.code = /** @type {any[]} */ ([null, CODE0.slice(), CODE0.slice()]);
    /** 连珠：黑的候选去掉禁手点（Search 的 renju 打开时设）。 @type {boolean | undefined} */
    this.renju;
    /** 盲下：这一方看不见 set 里的子（Search 给 persona 漏看时设）。 @type {{ color: number, set: Set<number> } | undefined} */
    this.blind;
    this.inc = true;
    for (let i = 0; i < this.cells.length; i++) {
      const v = this.cells[i];
      if (v === EMPTY) continue;
      this.mark(i, 1);
      if (v === BLACK || v === WHITE) this.recode(i, v, 1);
      else this.inc = false;
    }
  }

  recode(i, color, sign) {
    const own = this.code[color];
    const opp = this.code[3 - color];
    const base = i * 32;
    for (let k = 0; k < 32; k++) {
      const j = AFFECT[base + k];
      if (j < 0) continue;
      const w = AFFW[base + k] * sign;
      own[j] += w;
      opp[j] += 2 * w;
    }
  }

  mark(i, delta) {
    const x = i % SIZE;
    const y = (i - x) / SIZE;
    for (let dy = -NEAR; dy <= NEAR; dy++)
      for (let dx = -NEAR; dx <= NEAR; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        if (inside(cx, cy)) this.near[cy * SIZE + cx] += delta;
      }
    this.count += delta;
  }

  put(i, color) {
    this.cells[i] = color;
    this.mark(i, 1);
    this.recode(i, color, 1);
  }

  take(i) {
    const color = this.cells[i];
    this.cells[i] = EMPTY;
    this.mark(i, -1);
    this.recode(i, color, -1);
  }

  /** color 能借几块石头（借石）。 */
  lendOf(color) {
    return this.lend?.[color] ?? 0;
  }

  /**
   * 候选：每个空格对 color 和对方各打一分。
   * @returns {Candidate[] & { lost?: boolean }}
   */
  candidates(color) {
    /** @type {Candidate[] & { lost?: boolean }} */
    const out = [];
    if (this.count === 0) {
      const c = index(7, 7);
      return [{ i: c, a: 1, d: 0, f: false }];
    }
    const opp = other(color);
    const blind = this.blind;
    const la = this.lendOf(color);
    const ld = this.lendOf(opp);
    const fast = this.inc && !blind && !la && !ld;
    const ca = this.code[color];
    const cd = this.code[opp];
    for (let i = 0; i < this.cells.length; i++) {
      if (this.cells[i] !== EMPTY || this.near[i] === 0) continue;
      const x = i % SIZE;
      const y = (i - x) / SIZE;
      let sa, a, d;
      if (fast) {
        // 增量码：四个方向各查一次表（以前每格两种颜色各走 64 格，约占搜索时间的九成）
        const o = i * 4;
        sa = [SHAPES[ca[o]], SHAPES[ca[o + 1]], SHAPES[ca[o + 2]], SHAPES[ca[o + 3]]];
        a = combine(sa);
        SD[0] = SHAPES[cd[o]];
        SD[1] = SHAPES[cd[o + 1]];
        SD[2] = SHAPES[cd[o + 2]];
        SD[3] = SHAPES[cd[o + 3]];
        d = combine(SD);
      } else {
        // 有石头、借石、盲下：照原来逐格看
        sa = shapesAt(this.cells, x, y, color, la);
        if (blind && blind.color === color) mask(sa, i, blind.set);
        a = combine(sa);
        if (blind && blind.color === opp) {
          const sd = shapesAt(this.cells, x, y, opp, ld);
          mask(sd, i, blind.set);
          d = combine(sd);
        } else d = pointScore(this.cells, x, y, opp, ld);
      }
      let f = false;
      for (const s of sa) if (s >= SHAPE.FOUR) f = true;
      out.push({ i, a, d, f });
    }
    if (this.renju) renjuFilter(out, this.cells, color, blind);
    return out;
  }
}

/**
 * 连珠（renju 打开时）：黑的候选去掉禁手点；白的候选里黑下不了的点不用防（d 记 0）。
 * 禁手点黑的分至少是双活三（四四、长连更高），分低的不用查；漏看把黑的形改小了时都查。
 * 白的连五点黑去挡是禁手：挡不住，记在 out.lost 上（forced 当输）。
 */
function renjuFilter(out, cells, color, blind) {
  const all = blind && blind.color === BLACK;
  if (color === BLACK) {
    let k = 0;
    for (const c of out) {
      if ((all || c.a >= SCORE.DOUBLE3) && forbidden(cells, c.i)) {
        if (c.d >= SCORE.WIN) out.lost = true;
        continue;
      }
      out[k++] = c;
    }
    out.length = k;
  } else for (const c of out) if ((all || c.d >= SCORE.DOUBLE3) && forbidden(cells, c.i)) c.d = 0;
}

/** 漏看（persona）：看不见的那条线上的点，那个方向的形当没有。set 里存 格子号 × 4 + 方向。 */
function mask(shapes, i, set) {
  for (let d = 0; d < 4; d++) if (set.has(i * 4 + d)) shapes[d] = SHAPE.NONE;
}

// ── 搜索 ─────────────────────────────

export const INF = 1e12;
/** 赢了的分：减掉步数，越快赢越好、越晚输越好。 */
export const WON = 1e9;

/**
 * 局面对「该下的这一方」有多好：每个候选点上自己能成的形的分加起来，减掉对方的（一样的权重；
 * 一个点再大也只算到 2 万，不然一个活四点盖过了全盘）。和「只看最好的两个点」比，对下的胜率高得多（见 README）。
 */
function staticEval(cands) {
  let sa = 0;
  let sd = 0;
  for (const c of cands) {
    sa += c.a > EVAL_CAP ? EVAL_CAP : c.a;
    sd += c.d > EVAL_CAP ? EVAL_CAP : c.d;
  }
  return sa - sd;
}

const EVAL_CAP = 20_000;

export const priority = (c) => c.a + c.d * 0.9;

/**
 * 必须应的：自己能连五就连五；对方有冲四就只能挡（挡不住两个就输了）；自己能成活四就赢定了；
 * 对方能成活四（有活三）就只看挡的点和自己的冲四。回 { win, lose, moves }。
 */
export function forced(cands) {
  let mine5 = null;
  const theirs5 = [];
  let mine4 = null;
  let theirs4 = false;
  for (const c of cands) {
    if (c.a >= SCORE.WIN) mine5 = c;
    else if (c.d >= SCORE.WIN) theirs5.push(c);
    if (c.a >= SCORE.LIVE4 && c.a < SCORE.WIN) mine4 = c;
    if (c.d >= SCORE.LIVE4 && c.d < SCORE.WIN) theirs4 = true;
  }
  if (mine5) return { win: 1, move: mine5 };
  // 连珠：对方的连五点自己下是禁手，挡不住
  if (cands.lost) return { lose: 2, moves: (theirs5.length ? theirs5 : cands).slice(0, 1) };
  if (theirs5.length >= 2) return { lose: 2, moves: theirs5.slice(0, 1) };
  if (theirs5.length === 1) return { moves: theirs5 };
  if (mine4) return { win: 3, move: mine4 };
  if (theirs4) return { moves: cands.filter((c) => c.d >= SCORE.FOUR_THREE || c.f) };
  return null;
}

export class Search {
  /**
   * @param cells 棋盘（0 空、1 黑、2 白）
   * @param color 她执哪一方
   * @param level easy | normal | hard
   * @param opts 选项：rng、budgetMs、now……
   */
  constructor(cells, color, level, opts = {}) {
    this.board = new Board(cells);
    /** 连珠：黑有禁手（三三、四四、长连），黑的候选不含禁手点（web/renju.js）。 */
    this.renju = !!opts.renju;
    if (this.renju) this.board.renju = true;
    /** 借石：{ [color]: 能借几块 }（游历的卡，web/journey/her.js 传）。形表、连续冲四都按它认石头。 */
    if (opts.lend) this.board.lend = opts.lend;
    this.color = color;
    this.level = LEVELS.includes(level) ? level : "normal";
    this.rng = opts.rng ?? Math.random;
    this.now = opts.now ?? (() => performance.now());
    /** 梯子上的一级（web/rungs.js 的 persona）；null 时就是原来的三档。 */
    const p = opts.persona ?? null;
    this.persona = p;
    /**
     * 页面的分析认为能保住胜势（局势分 ≥ 90）的几个点；有的话她就在这几个里挑（§4.4「赢定了不送」）。persona 的几级都看；
     * 原来三档只在 safeLevel 时看（「跟着你」用到让着你时，web/rungs.js 的 ADAPTIVE_SAFE；手动选的三档不传，照旧）。
     */
    /** @type {Set<number> | null} */
    this.safe = (p || opts.safeLevel) && opts.safe?.length ? new Set(opts.safe) : null;
    this.budget = opts.budgetMs ?? p?.budgetMs ?? BUDGET[this.level];
    this.started = this.now();
    this.deadline = this.started + this.budget;
    this.nodes = 0;
    this.done = false;
    /** 结果：{ move, score, depth, note, nodes, ms }；note 是她怎么看的（five 连五、win 要赢了、lose 要输了、forced 只能这么下、search 搜出来的、easy）。 */
    this.best = null;
    /** 算完的最深一层的结果（时间到了用它）。 */
    /** @type {{ move: number, score: number, depth: number } | null} */
    this.completed = null;
    /** @type {{ move: number, score: number } | null} */
    this.fallback = null;
    this.maxDepth = MAX_DEPTH[this.level];
    this.rootWidth = ROOT_WIDTH[this.level];
    this.vcfDepth = VCF_DEPTH[this.level];
    /** 根上每一步加的随机（认真那档 0–60，「差不多的几步里随便挑」）。 */
    this.jitterAmp = this.level === "normal" ? 60 : 0;
    this.prio = priority;
    /** 局面分（persona 换成自己的权重）。 @type {(cands: Candidate[], color?: number) => number} */
    this.evalOf = staticEval;
    /** 逐层加深一次加几层（persona 可以只算奇数层：偶数层是对方最后走一步，偏悲观）。 */
    this.depthStep = 1;
    if (p) this.usePersona(p, opts.memory);
    // 整个搜索是一个生成器：每算 64 个局面让一次，step() 看时间决定接着算还是先停下
    this.it = this.search();
  }

  /**
   * 跑一小段（最多 sliceMs 毫秒）：回是不是算完了。时间到了就用算完的最深一层。
   * 还没有可用的一步（页面忙、第一段就过了时限）时不收：接着一段一段算，等有了候选再收，免得 timeUp 拿不到东西、她一直「想」下去。
   */
  step(sliceMs = 12) {
    if (this.done) return true;
    const sliceEnd = Math.min(this.deadline, this.now() + sliceMs);
    while (!this.done) {
      if (this.now() >= this.deadline && (this.completed ?? this.fallback)) {
        this.timeUp();
        break;
      }
      const r = this.it.next();
      if (r.done) break;
      if (this.now() >= sliceEnd) break;
    }
    return this.done;
  }

  /** 一口气算完（测试用、或者不在乎卡不卡的时候）。 */
  run() {
    while (!this.step(1e9));
    return this.best;
  }

  finish(move, score, note) {
    if (this.done) return;
    this.best = { move, score, depth: this.completed?.depth ?? 0, note, nodes: this.nodes, ms: this.now() - this.started };
    this.done = true;
    if (this.memory && move !== null) this.memory.last = move;
  }

  timeUp() {
    const pick = this.completed ?? this.fallback;
    if (pick) this.finish(pick.move, pick.score, noteOf(pick.score));
    else {
      // 兜底：还没排出候选就到时了，挑第一个候选（没有就是没处下）
      const c = this.board.candidates(this.color)[0];
      this.finish(c ? c.i : null, 0, c ? "search" : "none");
    }
  }

  *search() {
    const cands = this.board.candidates(this.color);
    if (!cands.length) return this.finish(null, 0, "none");
    const f = forced(cands);
    if (f?.win) return this.finish(f.move.i, WON, f.win === 1 ? "five" : "win");
    if (f?.moves?.length === 1) return this.finish(f.moves[0].i, f.lose ? -WON : 0, f.lose ? "lose" : "forced");
    if (this.persona) {
      this.secure = !!this.safe || this.evalOf(cands, this.color) >= SECURE_EVAL;
      if (this.secure) this.loosen();
      if (!this.persona.depth) {
        // 只看一步的几级赢定了：也会找一找连续冲四收掉（人赢定了收得马虎，但不会把赢棋送掉）
        if (this.secure) {
          const v = yield* this.vcf(this.color, SECURE_VCF);
          if (v !== null) return this.finish(v, WON, "win");
        }
        return this.finish(this.personaPick(cands, f), 0, "easy");
      }
    } else if (this.level === "easy") return this.finish(this.easyPick(cands, f), 0, "easy");
    const list = this.keepSafe(f?.moves?.length ? f.moves : cands).sort((p, q) => this.prio(q) - this.prio(p));
    const root = list.slice(0, this.rootWidth);
    this.fallback = { move: root[0].i, score: 0 };
    // 连续冲四能赢就走
    const v = yield* this.vcf(this.color, this.vcfDepth);
    if (v !== null) return this.finish(v, WON, "win");
    if (root.length === 1) return this.finish(root[0].i, 0, "forced");
    const opp = other(this.color);
    for (let depth = 1; depth <= this.maxDepth; depth += this.depthStep) {
      let alpha = -INF;
      /** @type {{ move: number, score: number, jitter: number } | null} */
      let best = null;
      for (const c of root) {
        this.board.put(c.i, this.color);
        const v = -(yield* this.negamax(depth - 1, -INF, -alpha, opp, 1));
        this.board.take(c.i);
        // 认真那档：分差不大的几步里随便挑一个，不是每局都一样（persona 的「挑」；她赢定了不挑，§4.4）
        const jitter = this.jitterAmp && !this.secure ? this.rng() * this.jitterAmp : 0;
        if (!best || v + jitter > best.score + best.jitter) best = { move: c.i, score: v, jitter };
        if (v > alpha) alpha = v;
      }
      // root 至少两步（只有一步前面就回了），best 一定有
      const top = /** @type {{ move: number, score: number, jitter: number }} */ (best);
      this.completed = { move: top.move, score: top.score, depth };
      if (Math.abs(top.score) >= WON / 2) break;
      // 最好的挪到最前面，下一层先算它（剪枝剪得多）
      const at = root.findIndex((r) => r.i === top.move);
      if (at > 0) root.unshift(...root.splice(at, 1));
    }
    // maxDepth ≥ 1，至少算完了一层
    const done = /** @type {{ move: number, score: number }} */ (this.completed);
    this.finish(done.move, done.score, noteOf(done.score));
  }

  easyPick(cands, f) {
    // 让着你：只看一步；对方的活三有时看不见（冲四一定挡，前面已经处理了），对方别的威胁只看一半，偶尔挑第二、第三好的
    // 「跟着你」里赢定了（safe）：只在保得住的几步里挑（没有 safe 时 keepSafe 原样回，和以前一样）
    const list = this.keepSafe(f?.moves?.length && this.rng() < 0.6 ? f.moves : cands).slice();
    const val = (c) => c.a + c.d * (c.d >= SCORE.LIVE4 ? 0.9 : 0.45) + this.rng() * 400;
    list.sort((p, q) => val(q) - val(p));
    const r = this.rng();
    const k = r < 0.6 ? 0 : r < 0.85 ? 1 : 2;
    return list[Math.min(k, list.length - 1)].i;
  }

  // ── persona（梯子上的一级，docs/adaptive-level.md §5.1）─────────────

  usePersona(p, memory) {
    this.memory = memory ?? newMemory();
    if (p.depth) this.maxDepth = p.depth;
    if (p.rootWidth) this.rootWidth = p.rootWidth;
    if (p.oddOnly) this.depthStep = 2;
    this.vcfDepth = p.vcf ?? 0;
    this.jitterAmp = p.jitter ?? 0;
    const att = p.attack ?? 1;
    const def = p.defense ?? 1;
    const bonus = p.fourBonus ?? 0;
    if (att !== 1 || def !== 1 || bonus) {
      this.prio = (c) => c.a * att + c.d * 0.9 * def + (c.f ? bonus : 0);
      // 局面分从「该下的一方」看：轮到她时 攻 × att − 守 × def；轮到对方时反过来
      this.evalOf = (cands, color) => {
        let sa = 0;
        let sd = 0;
        for (const c of cands) {
          sa += c.a > EVAL_CAP ? EVAL_CAP : c.a;
          sd += c.d > EVAL_CAP ? EVAL_CAP : c.d;
        }
        return color === this.color ? sa * att - sd * def : sa * def - sd * att;
      };
    }
    if (p.miss) this.lookAway(p.miss);
  }

  /**
   * 漏看：对方的活三、冲四按线认出来，每条线第一次出现时抽一次看不看得见，记在 memory 里——同一条线（同一个方向、
   * 同样几个子）在它变样之前一直是那个结果，下一手不重抽。看不见的线：她的候选里那几个点那个方向的形当没有
   * （不去挡，搜索里也想不到对方会下那儿）。
   */
  lookAway(miss) {
    const opp = other(this.color);
    const mem = this.memory;
    const set = new Set();
    this.hidden = [];
    for (const line of threatLines(this.board.cells, opp, this.board.lendOf(opp))) {
      const key = `${line.kind}:${line.dir}:${line.stones.join(",")}`;
      let hide = mem.seen.get(key);
      if (hide === undefined) {
        const diag = line.dir >= 2;
        let p;
        if (line.kind === "four") p = (diag ? miss.fourDiag : miss.four) ?? 0;
        else {
          const far = mem.last !== null && distance(mem.last, line.stones) >= (miss.farDist ?? 5);
          p = miss.farOnly && !far ? 0 : ((diag ? miss.threeDiag : null) ?? miss.three ?? 0) + (far ? (miss.far ?? 0) : 0);
        }
        hide = p > 0 && this.rng() < p;
        mem.seen.set(key, hide);
        if (hide) mem.misses.push({ kind: line.kind, dir: line.dir, stones: line.stones });
      }
      if (!hide) continue;
      this.hidden.push({ key, dir: line.dir, points: line.points });
      for (const pt of line.points) set.add(pt * 4 + line.dir);
    }
    if (set.size) this.board.blind = { color: opp, set };
  }

  /** 她赢定了（自己看的局面分 ≥ 90）：看不见的线一半重新看见、根上不再随便挑（§4.4「赢定了不送」）。 */
  loosen() {
    const b = this.board.blind;
    if (!b || !this.hidden?.length) return;
    const mem = this.memory;
    for (const h of this.hidden) {
      const k = `again:${h.key}`;
      let back = mem.seen.get(k);
      if (back === undefined) mem.seen.set(k, (back = this.rng() < 0.5));
      if (back) for (const pt of h.points) b.set.delete(pt * 4 + h.dir);
    }
  }

  /** 赢定了：只留保得住胜势的几步（一个都不在里面就照旧）。 */
  keepSafe(list) {
    if (!this.safe) return list;
    const safe = this.safe;
    const kept = list.filter((c) => safe.has(c.i));
    return kept.length ? kept : list;
  }

  /** 只看一步的几级（G0、G1、G3、G4）：攻守按偏好加权、加随机，按 pick 的比例挑前几名；赢定了只挑第一。 */
  personaPick(cands, f) {
    const p = this.persona;
    const list = this.keepSafe(f?.moves?.length ? f.moves : cands).slice();
    const att = p.attack ?? 1;
    const def = p.defense ?? 0.45;
    const def4 = p.defenseFour ?? 0.9;
    const bonus = p.fourBonus ?? 0;
    const noise = (p.noise ?? 400) * (this.secure ? 0.5 : 1);
    const val = new Map(list.map((c) => [c, c.a * att + c.d * (c.d >= SCORE.LIVE4 ? def4 : def) + (c.f ? bonus : 0) + this.rng() * noise]));
    list.sort((x, y) => val.get(y) - val.get(x));
    let k = 0;
    if (!this.secure) {
      const r = this.rng();
      const w = p.pick ?? [0.6, 0.25, 0.15];
      let acc = 0;
      for (k = 0; k < w.length - 1; k++) if (r < (acc += w[k])) break;
    }
    return list[Math.min(k, list.length - 1)].i;
  }

  *negamax(depth, alpha, beta, color, ply) {
    if ((++this.nodes & 63) === 0) yield;
    const cands = this.board.candidates(color);
    if (!cands.length) return 0;
    const f = forced(cands);
    if (f?.win) return WON - ply - f.win;
    if (f?.lose) return -(WON - ply - f.lose);
    if (depth <= 0) return this.evalOf(cands, color);
    let list = f?.moves?.length ? f.moves : cands;
    list.sort((p, q) => this.prio(q) - this.prio(p));
    const width = ply <= 1 ? 10 : ply <= 3 ? 8 : 6;
    if (list.length > width) list = list.slice(0, width);
    const opp = other(color);
    let best = -INF;
    for (const c of list) {
      this.board.put(c.i, color);
      const v = -(yield* this.negamax(depth - 1, -beta, -alpha, opp, ply + 1));
      this.board.take(c.i);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }

  /** 连续冲四（VCF）：color 只走冲四，对方只能挡，depth 步以内能连五就回第一步，不能回 null。 */
  *vcf(color, depth) {
    if (depth <= 0) return null;
    if ((++this.nodes & 63) === 0) yield;
    const cands = this.board.candidates(color);
    for (const c of cands) if (c.a >= SCORE.WIN) return c.i;
    if (cands.lost) return null;
    const fours = [];
    for (const c of cands) {
      if (c.d >= SCORE.WIN) return null; // 对方有冲四，先得挡，不能接着冲
      if (c.f) fours.push(c);
    }
    fours.sort((p, q) => q.a - p.a);
    const opp = other(color);
    // 连珠里黑的形表不认长连（xxxx 一头再连就六个），黑的活四、冲四要落到真的连五点上再算
    const strict = this.renju && color === BLACK;
    for (const c of fours) {
      if (c.a >= SCORE.LIVE4 && !strict) return c.i;
      this.board.put(c.i, color);
      const block = winPoint(this.board.cells, c.i, color, this.board.lendOf(color));
      let ok = false;
      if (strict && block >= 0 && forbidden(this.board.cells, block)) {
        // 成五点其实是长连：不是真的四
      } else if (this.renju && opp === BLACK && block >= 0 && forbidden(this.board.cells, block)) {
        ok = true; // 白冲四，黑挡的那一点是禁手：挡不了
      } else if (block >= 0) {
        const bx = block % SIZE;
        const by = (block - bx) / SIZE;
        // 挡的那一下对方自己成了冲四（反过来逼我），这条路不算
        if (!makesFour(this.board.cells, bx, by, opp, this.board.lendOf(opp))) {
          this.board.put(block, opp);
          ok = (yield* this.vcf(color, depth - 1)) !== null;
          this.board.take(block);
        }
      }
      this.board.take(c.i);
      if (ok) return c.i;
    }
    return null;
  }
}

/** 她自己看的局面分到 90（100 × tanh(分 / 60000)，web/gomoku-analysis.js 的尺度）就算赢定了。 */
const SECURE_EVAL = 60000 * Math.atanh(0.9);
/** 赢定了时只看一步的几级也找几步连续冲四。 */
const SECURE_VCF = 6;

/** 一局里 persona 要记的：每条线看没看见（key → 看不见 true）、她上一手、漏看过的线（bench 用）。 */
export function newMemory() {
  return { seen: new Map(), last: null, misses: [] };
}

/** 从空格 (x, y) 沿方向 d 往两边看 color 的子（隔一个空也算，连着两个空、碰到对方或出界停）。 */
function lineStones(cells, x, y, d, color) {
  const [dx, dy] = DIRS[d];
  const out = [];
  for (const sgn of [1, -1]) {
    let gap = 0;
    for (let s = 1; s <= 4; s++) {
      const cx = x + dx * s * sgn;
      const cy = y + dy * s * sgn;
      if (!inside(cx, cy)) break;
      const v = cells[cy * SIZE + cx];
      if (v === color) {
        out.push(cy * SIZE + cx);
        gap = 0;
      } else if (v === EMPTY) {
        if (++gap >= 2) break;
      } else break;
    }
  }
  return out.sort((a, b) => a - b);
}

/**
 * color 的威胁线：kind four（有连五点：冲四、活四）、three（有成活四的点：活三）；眠三不算（不用挡）。
 * points 是这条线上 color 下了能成四以上的空格（挡的点）。
 */
export function threatLines(cells, color, lend = 0) {
  const groups = new Map();
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (cells[i] !== EMPTY) continue;
    const x = i % SIZE;
    const y = (i - x) / SIZE;
    const sh = shapesAt(cells, x, y, color, lend);
    for (let d = 0; d < 4; d++) {
      if (sh[d] < SHAPE.FOUR) continue;
      const stones = lineStones(cells, x, y, d, color);
      if (stones.length < 3) continue;
      const key = `${d}:${stones.join(",")}`;
      let g = groups.get(key);
      if (!g) groups.set(key, (g = { dir: d, stones, points: [], top: 0 }));
      g.points.push(i);
      if (sh[d] > g.top) g.top = sh[d];
    }
  }
  const out = [];
  for (const g of groups.values()) {
    if (g.top === SHAPE.FIVE) out.push({ kind: "four", dir: g.dir, stones: g.stones, points: g.points });
    else if (g.top === SHAPE.OPEN4) out.push({ kind: "three", dir: g.dir, stones: g.stones, points: g.points });
  }
  return out;
}

/** 格子 i 到一串子最近的那个有几格（横竖斜都按一格算）。 */
function distance(i, stones) {
  const x = i % SIZE;
  const y = (i - x) / SIZE;
  let best = Infinity;
  for (const s of stones) {
    const sx = s % SIZE;
    const sy = (s - sx) / SIZE;
    best = Math.min(best, Math.max(Math.abs(sx - x), Math.abs(sy - y)));
  }
  return best;
}

// hard 原来 220 毫秒；候选点改成增量形码，同样的节点数快了约 6.6 倍。棋力不变（G8 的分 1763 是按原来的强度量的），
// 预算跟着缩到 30 毫秒：78 个局面平均层数 4.1 对 4.1、节点数相近、77 / 78 手和以前一样；省下的时间不占主线程。easy、normal 有层数上限，不受影响
const BUDGET = { easy: 30, normal: 120, hard: 30 };
const MAX_DEPTH = { easy: 1, normal: 3, hard: 10 };
const ROOT_WIDTH = { easy: 10, normal: 10, hard: 14 };
const VCF_DEPTH = { easy: 0, normal: 6, hard: 12 };

/** 刚下在 i 的 color 冲四了：差的那一个格子（对方要挡的）；没有回 -1。 */
function winPoint(cells, i, color, lend = 0) {
  const x = i % SIZE;
  const y = (i - x) / SIZE;
  for (const [dx, dy] of DIRS) {
    for (let s = -4; s <= 4; s++) {
      const cx = x + dx * s;
      const cy = y + dy * s;
      if (!s || !inside(cx, cy) || cells[cy * SIZE + cx] !== EMPTY) continue;
      if (pointScore(cells, cx, cy, color, lend) >= SCORE.WIN) return cy * SIZE + cx;
    }
  }
  return -1;
}

export function noteOf(score) {
  if (score >= WON / 2) return "win";
  if (score <= -WON / 2) return "lose";
  return "search";
}

/** 同步算一步（测试用）。 */
export function bestMove(cells, color, level, opts) {
  return new Search(cells, color, level, opts).run();
}

/** 刚下在 i 的这一步（cells 里已经有它）好不好：成了活四、双冲四、冲四活三、双活三算「好棋」。 */
export function isStrongMove(cells, i, color) {
  const x = i % SIZE;
  const y = (i - x) / SIZE;
  const c = Int8Array.from(cells);
  c[i] = EMPTY;
  const s = pointScore(c, x, y, color);
  return s >= SCORE.DOUBLE3 && s < SCORE.WIN;
}

export { BLACK, WHITE };
