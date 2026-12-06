// @ts-check
// 围棋的规则（docs/go.md §1）：落子、提子、禁着（自杀）、劫（全局同形禁止）、停一手、数子（中国规则）、让子摆子、悔棋。
// 不碰 DOM：页面、自带引擎（go-engine.js）、测试都直接用。
//
// 两层：
//   Board：快的棋盘（引擎的模拟也用它）。一维数组带一圈边（(n+2)²），每块棋一个链表、「伪气数」（每颗子和旁边一个空点算一口），
//          落子、提子都是 O(块的大小)；Zobrist 哈希跟着子变（全局同形查它）；只管简单劫（刚提了一子马上提回）。
//   Game：一局。管全局同形（这局以前出现过的局面都不许再出现）、停一手、悔棋（从头重摆，几百手也不到 1 毫秒）、让子、数子。
// 对外的格子号和五子棋一样：cell = y * n + x，y 从上往下（第一行是棋盘最上面，坐标上是 n）；停一手是 PASS（−1）。

export const EMPTY = 0;
export const BLACK = 1;
export const WHITE = 2;
export const EDGE = 3;
export const PASS = -1;
export const SIZES = [9, 13, 19];
/** 游历的「小盘」卡（docs/board-games/plan-done.md「R4 做了的」）：7 路，只有游历用，对弈、设置里没有。 */
export const SMALL_SIZE = 7;
/** 坐标的列：A–T 跳过 I（和 KataGo、GTP、Sabaki 一样）。 */
export const COLS = "ABCDEFGHJKLMNOPQRST";
/** 中国规则的贴目（3¾ 子）；让子局贴 0.5 目，黑另外还白 N 目（N/2 子）。 */
export const KOMI = 7.5;
export const HANDICAP_KOMI = 0.5;
/** 每种路数最多让几子（§1.5）。 */
export const MAX_HANDICAP = { 9: 4, 13: 5, 19: 9 };

export const opp = (c) => 3 - c;

// ── Zobrist：每个点、每种颜色两个 32 位随机数（拼成 52 位的键，碰撞可以不管）─────────

const ZOB = new Map();
function zobrist(len) {
  let z = ZOB.get(len);
  if (z) return z;
  let s = 0x9e3779b9 ^ len;
  const next = () => {
    // xorshift32，固定种子：同一个局面每次算出来的键一样
    s ^= s << 13;
    s ^= s >>> 17;
    s ^= s << 5;
    return s | 0;
  };
  z = { a: new Int32Array(len * 3), b: new Int32Array(len * 3) };
  for (let i = 0; i < len * 3; i++) {
    z.a[i] = next();
    z.b[i] = next() & 0xfffff;
  }
  ZOB.set(len, z);
  return z;
}

export class Board {
  /** @param {number} n 路数 */
  constructor(n) {
    const W = n + 2;
    const len = W * W;
    this.n = n;
    this.W = W;
    this.len = len;
    this.dirs = [-W, 1, W, -1];
    this.diag = [-W - 1, -W + 1, W - 1, W + 1];
    this.c = new Uint8Array(len);
    this.head = new Int16Array(len);
    this.nxt = new Int16Array(len);
    this.libs = new Int16Array(len);
    this.sz = new Int16Array(len);
    /** 空点的列表（引擎随机挑空点用）：empt[0..ne)，epos[p] 是 p 在列表里的位置。 */
    this.empt = new Int16Array(n * n);
    this.epos = new Int16Array(len);
    this.ne = 0;
    /** 简单劫：下一手不能下的那一点（没有是 0）。 */
    this.ko = 0;
    this.h1 = 0;
    this.h2 = 0;
    /** 最后一手、倒数第二手（停一手是 0）。 */
    this.last = 0;
    this.last2 = 0;
    /** 各方提掉的对方子数（[_, 黑提的, 白提的]）。 */
    this.caps = [0, 0, 0];
    this.z = zobrist(len);
    for (let p = 0; p < len; p++) {
      const x = (p % W) - 1;
      const y = Math.floor(p / W) - 1;
      if (x < 0 || y < 0 || x >= n || y >= n) this.c[p] = EDGE;
      else {
        this.epos[p] = this.ne;
        this.empt[this.ne++] = p;
      }
    }
  }

  /** 照着另一张同样大的棋盘摆（引擎每次模拟前用，不新建数组）。 */
  copyFrom(o) {
    this.c.set(o.c);
    this.head.set(o.head);
    this.nxt.set(o.nxt);
    this.libs.set(o.libs);
    this.sz.set(o.sz);
    this.empt.set(o.empt);
    this.epos.set(o.epos);
    this.ne = o.ne;
    this.ko = o.ko;
    this.h1 = o.h1;
    this.h2 = o.h2;
    this.last = o.last;
    this.last2 = o.last2;
    this.caps[1] = o.caps[1];
    this.caps[2] = o.caps[2];
    return this;
  }

  clone() {
    return new Board(this.n).copyFrom(this);
  }

  /** 格子号 ↔ 棋盘内部的下标。 */
  pt(cell) {
    return cell < 0 ? 0 : (Math.floor(cell / this.n) + 1) * this.W + (cell % this.n) + 1;
  }
  cell(p) {
    return p === 0 ? PASS : (Math.floor(p / this.W) - 1) * this.n + (p % this.W) - 1;
  }

  /** 这个局面的键（全局同形用；不含轮到谁）。 */
  key() {
    return (this.h1 >>> 0) + this.h2 * 4294967296;
  }

  toggle(p, color) {
    const k = p * 3 + color;
    this.h1 ^= this.z.a[k];
    this.h2 ^= this.z.b[k];
  }

  addEmpty(p) {
    this.epos[p] = this.ne;
    this.empt[this.ne++] = p;
  }
  dropEmpty(p) {
    const k = this.epos[p];
    const q = this.empt[--this.ne];
    this.empt[k] = q;
    this.epos[q] = k;
  }

  /** 块 h 和 p 挨着几下（p 四周有几颗是这一块的）。 */
  touches(h, p) {
    let k = 0;
    for (let d = 0; d < 4; d++) {
      const q = p + this.dirs[d];
      const cq = this.c[q];
      if ((cq === BLACK || cq === WHITE) && this.head[q] === h) k++;
    }
    return k;
  }

  /** color 下在 p 合不合规则（不查全局同形，那个在 Game 里）：空点、不是简单劫、不是自杀。 */
  legal(p, color) {
    if (p === 0) return true;
    if (this.c[p] !== EMPTY || p === this.ko) return false;
    const o = 3 - color;
    for (let d = 0; d < 4; d++) {
      const q = p + this.dirs[d];
      const cq = this.c[q];
      if (cq === EMPTY) return true;
      if (cq === EDGE) continue;
      const h = this.head[q];
      const t = this.touches(h, p);
      // 对方这块只剩 p 这一口气：提得掉；自己这块还有别的气：连上去不是自杀
      if (cq === o ? this.libs[h] === t : this.libs[h] > t) return true;
    }
    return false;
  }

  /** 落一子（得先查过 legal）；p 是 0 就是停一手。回提了几子。 */
  play(p, color) {
    this.last2 = this.last;
    this.last = p;
    this.ko = 0;
    if (p === 0) return 0;
    const c = this.c;
    const dirs = this.dirs;
    const o = 3 - color;
    c[p] = color;
    this.dropEmpty(p);
    this.toggle(p, color);
    this.head[p] = p;
    this.nxt[p] = p;
    this.sz[p] = 1;
    let libs = 0;
    for (let d = 0; d < 4; d++) {
      const q = p + dirs[d];
      const cq = c[q];
      if (cq === EMPTY) libs++;
      else if (cq !== EDGE) this.libs[this.head[q]]--;
    }
    this.libs[p] = libs;
    let h = p;
    for (let d = 0; d < 4; d++) {
      const q = p + dirs[d];
      if (c[q] === color && this.head[q] !== h) h = this.merge(h, this.head[q]);
    }
    let caps = 0;
    let one = 0;
    for (let d = 0; d < 4; d++) {
      const q = p + dirs[d];
      if (c[q] === o && this.libs[this.head[q]] === 0) {
        const s = this.sz[this.head[q]];
        caps += s;
        if (s === 1) one = q;
        this.remove(this.head[q]);
      }
    }
    if (caps) this.caps[color] += caps;
    h = this.head[p];
    // 提了一子、自己这颗是孤子、只剩一口气（就是刚提掉那一点）：那一点是劫，对方下一手不能马上提回
    if (caps === 1 && this.sz[h] === 1 && this.libs[h] === 1) this.ko = one;
    return caps;
  }

  /** 直接放一颗子（摆局面用，不提子、不管劫和最后一手）：块和气照常维护，四周没气的块留着（摆完由调用的人查）。 */
  place(p, color) {
    const c = this.c;
    c[p] = color;
    this.dropEmpty(p);
    this.toggle(p, color);
    this.head[p] = p;
    this.nxt[p] = p;
    this.sz[p] = 1;
    let libs = 0;
    for (let d = 0; d < 4; d++) {
      const q = p + this.dirs[d];
      const cq = c[q];
      if (cq === EMPTY) libs++;
      else if (cq !== EDGE) this.libs[this.head[q]]--;
    }
    this.libs[p] = libs;
    let h = p;
    for (let d = 0; d < 4; d++) {
      const q = p + this.dirs[d];
      if (c[q] === color && this.head[q] !== h) h = this.merge(h, this.head[q]);
    }
  }

  merge(a, b) {
    // 小的那块改名并进大的那块
    if (this.sz[a] < this.sz[b]) [a, b] = [b, a];
    let s = b;
    do {
      this.head[s] = a;
      s = this.nxt[s];
    } while (s !== b);
    const t = this.nxt[a];
    this.nxt[a] = this.nxt[b];
    this.nxt[b] = t;
    this.libs[a] += this.libs[b];
    this.sz[a] += this.sz[b];
    return a;
  }

  remove(h) {
    const c = this.c;
    const color = c[h];
    let s = h;
    do {
      c[s] = EMPTY;
      this.addEmpty(s);
      this.toggle(s, color);
      s = this.nxt[s];
    } while (s !== h);
    s = h;
    do {
      for (let d = 0; d < 4; d++) {
        const q = s + this.dirs[d];
        const cq = c[q];
        if (cq === BLACK || cq === WHITE) this.libs[this.head[q]]++;
      }
      s = this.nxt[s];
    } while (s !== h);
  }

  /**
   * 块 h 的气（不同的空点），最多数到 max；out 给了就把气放进去。
   * @param {number} h
   * @param {number} [max]
   * @param {number[] | null} [out]
   */
  liberties(h, max = 999, out = null) {
    /** @type {number[]} */
    const seen = [];
    let s = h;
    do {
      for (let d = 0; d < 4; d++) {
        const q = s + this.dirs[d];
        if (this.c[q] === EMPTY && !seen.includes(q)) {
          seen.push(q);
          if (seen.length >= max) {
            if (out) out.push(...seen);
            return seen.length;
          }
        }
      }
      s = this.nxt[s];
    } while (s !== h);
    if (out) out.push(...seen);
    return seen.length;
  }

  /** 块 h 的子（内部下标）。 */
  stones(h) {
    const out = [];
    let s = h;
    do {
      out.push(s);
      s = this.nxt[s];
    } while (s !== h);
    return out;
  }

  /** p 是不是 color 的眼（四周都是自己的子或边；斜角上对方的子：在边上 0 个、中间最多 1 个）。不填自己的眼用。 */
  isEye(p, color) {
    const c = this.c;
    if (c[p] !== EMPTY) return false;
    for (let d = 0; d < 4; d++) {
      const cq = c[p + this.dirs[d]];
      if (cq !== color && cq !== EDGE) return false;
    }
    let bad = 0;
    let edge = 0;
    for (let d = 0; d < 4; d++) {
      const cq = c[p + this.diag[d]];
      if (cq === EDGE) edge = 1;
      else if (cq === 3 - color) bad++;
    }
    return bad + edge < 2;
  }

  /** 中国规则数子（不判死活：棋盘上的子都算活的）：子 + 只被一方围住的空。 */
  area() {
    return areaOf(this, null);
  }
}

/**
 * 数子：dead（格子号的集合）里的子先拿掉，再看每片空地被谁围住。
 * 回 { black, white（都不含贴目）, dame（单官：两边都碰到的空点）, owner（每个格子归谁：1 黑、2 白、0 单官）}。
 */
export function areaOf(board, dead) {
  const { n, W, c } = board;
  const col = new Uint8Array(c);
  if (dead) for (const cell of dead) col[board.pt(cell)] = EMPTY;
  const owner = new Uint8Array(n * n);
  const seen = new Uint8Array(board.len);
  let black = 0;
  let white = 0;
  let dame = 0;
  const stack = [];
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      const p = (y + 1) * W + x + 1;
      if (col[p] === BLACK) {
        black++;
        owner[y * n + x] = BLACK;
      } else if (col[p] === WHITE) {
        white++;
        owner[y * n + x] = WHITE;
      } else if (!seen[p]) {
        // 这一片空地：碰到了哪几种颜色
        const region = [];
        let touch = 0;
        stack.push(p);
        seen[p] = 1;
        while (stack.length) {
          const q = stack.pop();
          region.push(q);
          for (const d of board.dirs) {
            const r = q + d;
            const cr = col[r];
            if (cr === EMPTY) {
              if (!seen[r]) {
                seen[r] = 1;
                stack.push(r);
              }
            } else if (cr !== EDGE) touch |= cr;
          }
        }
        const who = touch === BLACK ? BLACK : touch === WHITE ? WHITE : 0;
        if (who === BLACK) black += region.length;
        else if (who === WHITE) white += region.length;
        else dame += region.length;
        for (const q of region) owner[board.cell(q)] = who;
      }
    }
  return { black, white, dame, owner };
}

// ── 坐标、星位、让子 ─────────────────────────────

/** 格子号 → Q16 这种（停一手是「停」）。 */
export function coordName(cell, n) {
  if (cell < 0) return "停";
  return `${COLS[cell % n]}${n - Math.floor(cell / n)}`;
}
/** Q16 → 格子号（不认识回 null）。 */
export function cellOf(name, n) {
  const m = /^([A-HJ-T])(\d{1,2})$/i.exec(String(name).trim());
  if (!m) return null;
  const x = COLS.indexOf(m[1].toUpperCase());
  const row = Number(m[2]);
  if (x < 0 || x >= n || row < 1 || row > n) return null;
  return (n - row) * n + x;
}

/** 星位离边几路（9 路 3 线，13、19 路 4 线）。 */
const starLine = (n) => (n >= 13 ? 4 : 3);

/** 星位（格子号）：9 路四角 + 天元，13 路九个，19 路九个。 */
export function starPoints(n) {
  const a = starLine(n) - 1;
  const b = n - starLine(n);
  const m = (n - 1) / 2;
  const at = (x, y) => y * n + x;
  const corners = [at(a, a), at(b, a), at(a, b), at(b, b)];
  if (n === 9) return [...corners, at(m, m)];
  return [...corners, at(a, m), at(b, m), at(m, a), at(m, b), at(m, m)];
}

/**
 * 让子的位置（§1.5，固定在星位）。19 路：2 子 Q16、D4；3 子再加 Q4；4 子四角；5 子再加天元；6 子四角 + D10、Q10；
 * 7 子再加天元；8 子四角 + 四边；9 子九个。13 路、9 路照同样的顺序（9 路最多 4 子、13 路最多 5 子）。
 */
export function handicapPoints(n, k) {
  if (k < 2) return [];
  const a = starLine(n) - 1;
  const b = n - starLine(n);
  const m = (n - 1) / 2;
  const at = (x, y) => y * n + x;
  const tr = at(b, a);
  const bl = at(a, b);
  const br = at(b, b);
  const tl = at(a, a);
  const corners = [tr, bl, br, tl];
  const lr = [at(a, m), at(b, m)];
  const tb = [at(m, b), at(m, a)];
  const center = at(m, m);
  const list =
    k <= 4
      ? corners.slice(0, k)
      : k === 5
        ? [...corners, center]
        : k === 6
          ? [...corners, ...lr]
          : k === 7
            ? [...corners, ...lr, center]
            : k === 8
              ? [...corners, ...lr, ...tb]
              : [...corners, ...lr, ...tb, center];
  return list;
}

// ── 一局 ─────────────────────────────

/** 为什么下不了：occupied 有子、ko 劫（刚被提，马上提回）、superko 全局同形、suicide 自杀、over 下完了。 */
export const ILLEGAL_TEXT = {
  occupied: "这里有子了",
  ko: "劫，先找劫材",
  superko: "这样棋盘会回到以前的样子（全局同形），先在别处下",
  suicide: "这里没气，不能下",
  over: "这一局下完了",
};

export class Game {
  /**
   * @param {{ size?: number, handicap?: number, komi?: number, setup?: import("./go-rules.js").Setup }} [opts]
   *   handicap：让几子（黑先摆好，白先下）；komi 不写：分先 7.5，让子 0.5。
   *   setup：从摆好的局面开始（启蒙的题、以后的死活题）。和 handicap 不一起用（给了 setup 就不摆让子）。
   *     { black, white：格子号或者「E5」这种坐标的列表；turn：轮到谁（默认黑）；ko：轮到的一方不能马上提回的那一点（简单劫，可不给）；
   *       captures：[黑提的, 白提的]（只是显示用，可不给）}。摆出来有没气的块、两种颜色摆在同一点、劫点不是空点：抛错。
   *     悔棋退到头就是这个局面；全局同形从这个局面算起（以前的局面不知道，不算）。
   */
  constructor({ size = 9, handicap = 0, komi, setup } = {}) {
    if (!SIZES.includes(size) && size !== SMALL_SIZE) throw new Error(`没有 ${size} 路`);
    const h = setup ? 0 : Math.max(0, Math.min(MAX_HANDICAP[size], Math.floor(handicap)));
    this.size = size;
    this.handicap = h >= 2 ? h : 0;
    this.komi = komi ?? (this.handicap ? HANDICAP_KOMI : KOMI);
    /** 让子局白多算 N 目（中国规则黑还白 N/2 子）。 */
    this.bonus = this.handicap;
    this.stonesAtStart = handicapPoints(size, this.handicap);
    /** 摆好的局面（格子号）；没有是 null。 */
    this.setup = setup ? normalizeSetup(setup, size) : null;
    // 下面几样在 reset() 里设
    /** @type {Board} */
    this.board;
    /** @type {import("./go-rules.js").GoMove[]} */
    this.moves;
    /** @type {number} */
    this.passes;
    /** @type {Set<number>} */
    this.seen;
    /** @type {number[]} */
    this.keys;
    this.reset();
  }

  reset() {
    this.board = new Board(this.size);
    for (const cell of this.stonesAtStart) this.board.play(this.board.pt(cell), BLACK);
    const su = this.setup;
    if (su) placeSetup(this.board, su);
    this.board.last = this.board.last2 = 0;
    this.board.caps[BLACK] = su ? su.captures[0] : 0;
    this.board.caps[WHITE] = su ? su.captures[1] : 0;
    if (su && su.ko !== null) this.board.ko = this.board.pt(su.ko);
    /** 下过的：{ cell（−1 停一手）, color, captured（提掉的格子号）}。 */
    this.moves = [];
    this.turn = su ? su.turn : this.handicap ? WHITE : BLACK;
    /** 连着停了几手。 */
    this.passes = 0;
    this.over = false;
    /** 这一局出现过的局面（全局同形）。 */
    this.seen = new Set([this.board.key()]);
    this.keys = [this.board.key()];
    return this;
  }

  get n() {
    return this.size;
  }

  /** 现在每个格子是什么（0 空、1 黑、2 白）。 */
  get cells() {
    const { n, board } = this;
    const out = new Int8Array(n * n);
    for (let i = 0; i < n * n; i++) out[i] = board.c[board.pt(i)];
    return out;
  }

  /** 这一手下不下得了：回 null（能下）或者原因（ILLEGAL_TEXT 的键）。 */
  whyIllegal(cell, color = this.turn) {
    if (this.over) return "over";
    if (cell === PASS) return null;
    const b = this.board;
    const p = b.pt(cell);
    if (b.c[p] !== EMPTY) return "occupied";
    if (p === b.ko) return "ko";
    if (!b.legal(p, color)) return "suicide";
    const t = b.clone();
    t.play(p, color);
    if (this.seen.has(t.key())) return "superko";
    return null;
  }

  legal(cell, color = this.turn) {
    return this.whyIllegal(cell, color) === null;
  }

  /** 下一手（cell 是 −1 就是停一手）。下不了回 false。 */
  play(cell) {
    if (this.whyIllegal(cell) !== null) return false;
    const b = this.board;
    const color = this.turn;
    if (cell === PASS) {
      b.play(0, color);
      this.moves.push({ cell: PASS, color, captured: [] });
      this.passes++;
      if (this.passes >= 2) this.over = true;
    } else {
      const p = b.pt(cell);
      // 先记下四周对方的块，提掉了就知道是哪几颗
      const before = [];
      for (const d of b.dirs) {
        const q = p + d;
        if (b.c[q] === opp(color)) {
          const h = b.head[q];
          if (b.libs[h] === b.touches(h, p) && !before.includes(h)) before.push(h);
        }
      }
      const captured = before.flatMap((h) => b.stones(h).map((s) => b.cell(s)));
      b.play(p, color);
      this.moves.push({ cell, color, captured });
      this.passes = 0;
    }
    this.turn = opp(color);
    const key = b.key();
    this.seen.add(key);
    this.keys.push(key);
    return true;
  }

  /** 退一手（从头重摆）。 */
  undo() {
    if (!this.moves.length) return false;
    const list = this.moves.slice(0, -1).map((m) => m.cell);
    this.reset();
    for (const c of list) this.play(c);
    return true;
  }

  /** 提子数：[黑提的, 白提的]。 */
  get captures() {
    return [this.board.caps[BLACK], this.board.caps[WHITE]];
  }

  /** 现在的简单劫（轮到的这一方不能马上提回的那一点，格子号）；没有回 null。 */
  get koCell() {
    return this.board.ko ? this.board.cell(this.board.ko) : null;
  }

  /** 数子（dead：判死的子，格子号）。回双方得分（白含贴目和让子的补偿）、差（黑 − 白，单位目）、谁赢。 */
  score(dead = []) {
    const a = areaOf(this.board, dead);
    const black = a.black + a.dame / 2;
    const white = a.white + a.dame / 2 + this.komi + this.bonus;
    const margin = black - white;
    return {
      black,
      white,
      dame: a.dame,
      komi: this.komi,
      bonus: this.bonus,
      margin,
      winner: margin > 0 ? BLACK : margin < 0 ? WHITE : 0,
      owner: a.owner,
      /** 黑要过多少子才赢（§1.3：(交叉点数 + 贴目 + 补偿) ÷ 2）。 */
      need: (this.size * this.size + this.komi + this.bonus) / 2,
    };
  }
}

// ── 摆好的局面（Game 的 setup）─────────────────────────────

/** 「E5」或格子号 → 格子号；不认识抛错。 */
function toCell(v, n) {
  const c = typeof v === "number" ? v : cellOf(v, n);
  if (c === null || !Number.isInteger(c) || c < 0 || c >= n * n) throw new Error(`setup: bad point ${v}`);
  return c;
}

/** setup 换成格子号、查一遍（同一点两种颜色、轮到谁、劫点）。 */
function normalizeSetup(setup, n) {
  const black = [...new Set((setup.black ?? []).map((v) => toCell(v, n)))];
  const white = [...new Set((setup.white ?? []).map((v) => toCell(v, n)))];
  const both = black.filter((c) => white.includes(c));
  if (both.length) throw new Error(`setup: both colors on ${both.map((c) => coordName(c, n)).join(" ")}`);
  const turn = setup.turn ?? BLACK;
  if (turn !== BLACK && turn !== WHITE) throw new Error(`setup: bad turn ${setup.turn}`);
  const ko = setup.ko === undefined || setup.ko === null ? null : toCell(setup.ko, n);
  if (ko !== null && (black.includes(ko) || white.includes(ko))) throw new Error(`setup: ko point occupied ${coordName(ko, n)}`);
  const caps = setup.captures ?? [0, 0];
  return { black, white, turn, ko, captures: [caps[0] | 0, caps[1] | 0] };
}

/** 把摆好的子放上棋盘（不走提子：每颗都直接放；放完每块都要有气）。 */
function placeSetup(b, su) {
  for (const [list, color] of [
    [su.black, BLACK],
    [su.white, WHITE],
  ])
    for (const cell of list) {
      const p = b.pt(cell);
      // 让子点上已经有了（setup 不和 handicap 一起用，这里只是保险）
      if (b.c[p] !== EMPTY) continue;
      b.place(p, color);
    }
  for (let p = 0; p < b.len; p++) {
    const c = b.c[p];
    if ((c === BLACK || c === WHITE) && b.head[p] === p && b.libs[p] === 0)
      throw new Error(`setup: group without liberties at ${coordName(b.cell(p), b.n)}`);
  }
}

/** 「2¾ 子（5.5 目）」：目差换成子（1 子 = 2 目），¼ ½ ¾ 写成分数。 */
export function marginText(points) {
  const m = Math.abs(points);
  const zi = m / 2;
  const whole = Math.floor(zi);
  const frac = Math.round((zi - whole) * 4);
  const fr = ["", "¼", "½", "¾"][frac] ?? "";
  const ziText = `${whole || !fr ? whole : ""}${fr}`;
  const mu = Number.isInteger(m) ? String(m) : m.toFixed(1);
  return `${ziText} 子（${mu} 目）`;
}
