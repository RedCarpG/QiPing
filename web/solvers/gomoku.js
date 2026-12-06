// @ts-check
// 五子棋的题怎么证（docs/board-games/journey-design.md §4.3，R1）：攻方「每一手都逼」——冲四（VCF，连续冲四胜）或者冲四、活三都行（VCT，连续威胁胜）——
// 能不能在 N 手内连五；她（守方）每一步都按最顽强的应。证三样：N 手内能赢、N − 1 手内不行、第一手只有一个。
// 题库生成（scripts/gen-puzzles.mjs）、页面里「残局」开始时再证一次和判你每一手（web/gomoku-puzzle.js）、插件核对你做的（src/puzzle.ts）都用这一份。
// 不碰 DOM。带节点上限：超了回 unknown，不猜。连珠禁手可选（renju：黑只认正好五个、三三四四长连不能下）。
// exact（游历的规矩，R2）：双方都只认正好五个，长连不算赢（「长连也算」卡关掉它）。盘上值 3 的格子是石头（落石、小盘外圈）：谁都不能下、算挡住。
//
// 搜索怎么不漏（守方那边一步都不能少看，不然「必胜」是假的）：
//   · 攻方冲四：守方只能挡那一个成五点（守方自己能成五的话攻方就输了；成五点有两个就挡不住）。
//   · 攻方做活三（下完以后攻方有「一下成两个成五点」的点，记作 M）：守方的一步要么是冲四（逼攻方回头挡），
//     要么把 M 里每一点都破掉；别的着法攻方下 M 里的点成活四、两手内赢（剩的手数够两手才算，活三只在还剩 ≥ 3 手时下）。
//     破 M 的点只可能在 M 里某一点的四条线上、离它 4 格以内，所以守方要看的就是这些点 + 她自己的冲四，有限、而且一个不漏。
//   · 攻方被她冲四时只能挡；挡的那一手本身得还是冲四（活三题里活三也行），不然她有空，不算「每手都逼」。
//   · 攻方不许下不逼的闲着：题就是这么定的（「每一手都要冲四 / 做活三」），所以「唯一」「不能更少」都是在这个范围里证的。

import { BLACK, DIRS, EMPTY, SIZE, WHITE, other } from "../gomoku-rules.js";
import { POW, SHAPE, SHAPES } from "../gomoku-ai.js";
import { forbidden } from "../renju.js";

const N = SIZE * SIZE;
/** 默认节点上限（页面里一道题开始时再证：几千个就够；生成时给大的）。 */
export const NODE_LIMIT = 200_000;

class LimitHit extends Error {}

// ── Zobrist ─────────────────────────────

/** 固定种子的随机数（mulberry32），整套题库、页面、插件同一张表。 */
function rng32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return (t ^ (t >>> 14)) >>> 0;
  };
}
const ZR = rng32(0x5eed);
const ZA = new Uint32Array(N * 3);
const ZB = new Uint32Array(N * 3);
for (let k = 0; k < N * 3; k++) {
  ZA[k] = ZR();
  ZB[k] = ZR();
}

// ── 线上的几格 ─────────────────────────────

const X = (i) => i % SIZE;
const Y = (i) => (i - (i % SIZE)) / SIZE;

/** 每个格子四条线上离它 1–4 格的格子（同一条线上的、在盘内的），算一次。 */
const LINE = Array.from({ length: N }, (_, i) => {
  const out = [];
  const x = X(i);
  const y = Y(i);
  for (const [dx, dy] of DIRS)
    for (const s of [-4, -3, -2, -1, 1, 2, 3, 4]) {
      const cx = x + dx * s;
      const cy = y + dy * s;
      if (cx >= 0 && cy >= 0 && cx < SIZE && cy < SIZE) out.push(cy * SIZE + cx);
    }
  return out;
});

/** 同上，按方向分好：LINEDIR[i][d * 8 + k]，出界的记 −1。 */
const LINEDIR = Array.from({ length: N }, (_, i) => {
  const out = new Int16Array(32).fill(-1);
  const x = X(i);
  const y = Y(i);
  DIRS.forEach(([dx, dy], d) =>
    [-4, -3, -2, -1, 1, 2, 3, 4].forEach((s, k) => {
      const cx = x + dx * s;
      const cy = y + dy * s;
      if (cx >= 0 && cy >= 0 && cx < SIZE && cy < SIZE) out[d * 8 + k] = cy * SIZE + cx;
    }),
  );
  return out;
});

// ── 求解器 ─────────────────────────────

/** 带边的棋盘（每边多 4 格，边上记 3 = 挡住），看线上的形不用查出界。 */
const P = SIZE + 8;
const pad = (i) => (Y(i) + 4) * P + X(i) + 4;
const PAD = Int16Array.from({ length: N }, (_, i) => pad(i));
/** 四个方向上离中心 −4…−1、1…4 格的偏移（形表的 8 格顺序，和 gomoku-ai.js 的 shapesAt 一样）。 */
const OFF = DIRS.map(([dx, dy]) => [-4, -3, -2, -1, 1, 2, 3, 4].map((s) => s * (dy * P + dx)));
const STEP = DIRS.map(([dx, dy]) => dy * P + dx);
const { FIVE, OPEN4, FOUR, OPEN3, THREE } = SHAPE;

/**
 * 一个局面上的求解器：attacker 是攻方（该它下）。mode：vcf 只许冲四；vct 冲四、活三都行。renju：连珠禁手（只管黑）。
 * 同一个对象可以反复问（置换表留着），页面一道题一个。所有搜索都是生成器：每 128 个节点让一次（页面切片），run() 一口气跑完。
 */
export class Solver {
  constructor(cells, attacker, { mode = "vcf", renju = false, exact = false, nodeLimit = NODE_LIMIT } = {}) {
    this.cells = Int8Array.from(cells);
    this.pc = new Int8Array(P * P).fill(3);
    for (let i = 0; i < N; i++) this.pc[PAD[i]] = EMPTY;
    this.att = attacker;
    this.def = other(attacker);
    this.mode = mode === "vct" ? "vct" : "vcf";
    this.renju = !!renju;
    this.exact = !!exact;
    this.nodeLimit = nodeLimit;
    this.nodes = 0;
    this.near = new Int16Array(N);
    this.ha = 0;
    this.hb = 0;
    for (let i = 0; i < N; i++) if (this.cells[i] !== EMPTY) this.touch(i, this.cells[i], 1);
    for (let i = 0; i < N; i++) this.pc[PAD[i]] = this.cells[i];
    /** 置换表（攻方该下的、她该下的各一张）：键 → [证到能赢的最少手数（99 没证过）, 证到不能赢的最多手数（−1 没证过）]。 */
    this.ttA = new Map();
    this.ttD = new Map();
  }

  // ── 摆子 ──

  touch(i, color, delta) {
    const x = X(i);
    const y = Y(i);
    for (let dy = -2; dy <= 2; dy++)
      for (let dx = -2; dx <= 2; dx++) {
        const cx = x + dx;
        const cy = y + dy;
        if (cx >= 0 && cy >= 0 && cx < SIZE && cy < SIZE) this.near[cy * SIZE + cx] += delta;
      }
    this.ha ^= ZA[i * 3 + color];
    this.hb ^= ZB[i * 3 + color];
  }

  put(i, color) {
    this.cells[i] = color;
    this.pc[PAD[i]] = color;
    this.touch(i, color, 1);
  }

  take(i) {
    const color = this.cells[i];
    this.cells[i] = EMPTY;
    this.pc[PAD[i]] = EMPTY;
    this.touch(i, color, -1);
  }

  /** 只改格子、不动「附近」和哈希（试一下就拿走的那种）。 */
  set(i, v) {
    this.cells[i] = v;
    this.pc[PAD[i]] = v;
  }

  tick() {
    if (++this.nodes > this.nodeLimit) throw new LimitHit();
    return (this.nodes & 127) === 0;
  }

  /** color 下在 i 时方向 d 上的形（形表，自由规则）。 */
  shape(pi, d, color) {
    const pc = this.pc;
    const off = OFF[d];
    let code = 0;
    for (let k = 0; k < 8; k++) {
      const v = pc[pi + off[k]];
      code += (v === EMPTY ? 0 : v === color ? 1 : 2) * POW[k];
    }
    return SHAPES[code];
  }

  /** 这一方只认正好五个（连珠的黑；exact 时双方）：形表是自由规则的，这一方要逐点算。 */
  ex(color) {
    return this.exact || (this.renju && color === BLACK);
  }

  /** 这一方下在 i 能不能算赢（i 是空格）。连珠的黑只认正好五个（同时成了别的禁手形也算赢）。 */
  makesFive(i, color) {
    const pc = this.pc;
    const pi = PAD[i];
    const exact = this.ex(color);
    for (let d = 0; d < 4; d++) {
      const st = STEP[d];
      let n = 1;
      for (let p = pi + st; pc[p] === color; p += st) n++;
      for (let p = pi - st; pc[p] === color; p -= st) n++;
      if (exact ? n === 5 : n >= 5) return true;
    }
    return false;
  }

  /** 这一方能不能下 i（空格；连珠的黑不能下禁手点）。 */
  canPlay(i, color) {
    return this.cells[i] === EMPTY && !(this.renju && color === BLACK && forbidden(this.cells, i));
  }

  /** 盘上 color 的成五点（下了就赢的空格）。 */
  fivePoints(color) {
    const out = [];
    for (let i = 0; i < N; i++) if (this.cells[i] === EMPTY && this.near[i] && this.makesFive(i, color)) out.push(i);
    return out;
  }

  /** i 的四条线上 color 的成五点（i 刚下了子以后用：新冒出来的成五点只会在这里）。 */
  fivesNear(i, color) {
    const out = [];
    for (const p of LINE[i]) if (this.cells[p] === EMPTY && this.makesFive(p, color) && !out.includes(p)) out.push(p);
    return out;
  }

  /**
   * color 下在 q（空格）能成几个成五点（0、1、2——两个以上记 2）。自由规则下形表是准的；连珠的黑逐点算（先用形表筛）。
   * 前提：下之前 color 没有成五点（不然多出来的不是 q 成的）。
   */
  foursAt(q, color) {
    const pi = PAD[q];
    let n = 0;
    for (let d = 0; d < 4; d++) {
      const s = this.shape(pi, d, color);
      if (s === OPEN4) n += 2;
      else if (s === FOUR) n += 1;
    }
    if (!n) return 0;
    if (!this.ex(color)) return n >= 2 ? 2 : 1;
    if (this.renju && color === BLACK && forbidden(this.cells, q)) return 0;
    this.set(q, color);
    let k = 0;
    for (const p of LINE[q]) if (this.cells[p] === EMPTY && this.makesFive(p, color)) k++;
    this.set(q, EMPTY);
    return Math.min(2, k);
  }

  /**
   * 一遍扫完近处的空格：攻方的成五点、M（一下两个成五点）、冲四点、可能的活三点（带方向）；守方的成五点、冲四点。
   * 连珠的黑：成五、冲四逐点算，禁手点不算能下。
   */
  scan() {
    const a = this.att;
    const d = this.def;
    const exA = this.ex(a);
    const exD = this.ex(d);
    /** @type {{ aFive: number[], dFive: number[], aDouble: number[], aFour: number[], aThree: { i: number, dirs: number, open: boolean }[], dFour: number[] }} */
    const S = { aFive: [], dFive: [], aDouble: [], aFour: [], aThree: [], dFour: [] };
    for (let i = 0; i < N; i++) {
      if (this.cells[i] !== EMPTY || !this.near[i]) continue;
      const pi = PAD[i];
      let a5 = false;
      let a4 = 0;
      let a3 = 0;
      let open3 = false;
      let d5 = false;
      let d4 = 0;
      for (let k = 0; k < 4; k++) {
        const s = this.shape(pi, k, a);
        if (s === FIVE) a5 = true;
        else if (s === OPEN4) a4 += 2;
        else if (s === FOUR) a4 += 1;
        else if (s === OPEN3) {
          a3 |= 1 << k;
          open3 = true;
        } else if (s === THREE) a3 |= 1 << k;
        const t = this.shape(pi, k, d);
        if (t === FIVE) d5 = true;
        else if (t === OPEN4 || t === FOUR) d4++;
      }
      if (exA && (a5 || a4)) {
        a5 = this.makesFive(i, a);
        if (!a5) a4 = this.foursAt(i, a);
      }
      if (exD && (d5 || d4)) {
        d5 = this.makesFive(i, d);
        if (!d5) d4 = this.foursAt(i, d);
      }
      if (a5) S.aFive.push(i);
      else if (a4 >= 2) S.aDouble.push(i);
      else if (a4 === 1) S.aFour.push(i);
      else if (a3) S.aThree.push({ i, dirs: a3, open: open3 && !exA });
      if (d5) S.dFive.push(i);
      else if (d4) S.dFour.push(i);
    }
    return S;
  }

  /**
   * 攻方下 m（空格，scan 里的活三候选）以后，有没有「一下两个成五点」的点——有就是活三。
   * 只看 m 有三的那几个方向上的点（新的两个成五点里至少有一个是和 m 一起成的四）。open：形表说那条线是活三（自由规则下一定是）。
   */
  isThree(t) {
    if (t.open) return true;
    const a = this.att;
    const m = t.i;
    if (!this.canPlay(m, a)) return false;
    this.set(m, a);
    let hit = false;
    for (let k = 0; k < 4 && !hit; k++) {
      if (!(t.dirs & (1 << k))) continue;
      for (let j = k * 8; j < k * 8 + 8; j++) {
        const q = LINEDIR[m][j];
        if (q >= 0 && this.cells[q] === EMPTY && this.foursAt(q, a) >= 2) {
          hit = true;
          break;
        }
      }
    }
    this.set(m, EMPTY);
    return hit;
  }

  /**
   * 攻方这一手（空格 m）算哪种：five 连五、four 冲四（成一个成五点）、double 一下两个成五点（活四、四四）、three 活三（下完有 M）、
   * null 不逼（或者不能下）。前提：攻方没有成五点、没有 M（攻方的节点上就是这样）。
   */
  kindOf(m, budget = Infinity) {
    const a = this.att;
    if (!this.canPlay(m, a)) return null;
    if (this.makesFive(m, a)) return "five";
    const f = this.foursAt(m, a);
    if (f >= 2) return "double";
    if (f === 1) return "four";
    if (this.mode !== "vct" || budget < 3) return null;
    const pi = PAD[m];
    let dirs = 0;
    let open = false;
    for (let k = 0; k < 4; k++) {
      const s = this.shape(pi, k, a);
      if (s === OPEN3) {
        dirs |= 1 << k;
        open = true;
      } else if (s === THREE) dirs |= 1 << k;
    }
    if (!dirs) return null;
    return this.isThree({ i: m, dirs, open: open && !this.ex(a) }) ? "three" : null;
  }

  /** M 里还有没有活着的点。 */
  anyAlive(list, color) {
    for (const q of list) if (this.cells[q] === EMPTY && this.foursAt(q, color) >= 2) return true;
    return false;
  }

  /** color 盘上「一下成两个成五点」的点（M）。前提：color 没有成五点。 */
  doubles(color, first = false) {
    const out = [];
    for (let q = 0; q < N; q++) {
      if (this.cells[q] !== EMPTY || !this.near[q]) continue;
      if (this.foursAt(q, color) >= 2) {
        out.push(q);
        if (first) break;
      }
    }
    return out;
  }

  // ── 置换表 ──

  key() {
    return (this.ha >>> 0) * 2097152 + (this.hb & 0x1fffff);
  }

  lookup(tt, k, n) {
    const e = tt.get(k);
    if (e === undefined) return null;
    if (n >= e[0]) return true;
    if (n <= e[1]) return false;
    return null;
  }

  store(tt, k, n, ok) {
    let e = tt.get(k);
    if (e === undefined) tt.set(k, (e = [99, -1]));
    if (ok) e[0] = Math.min(e[0], n);
    else e[1] = Math.max(e[1], n);
  }

  // ── 攻方的节点 ──

  /** 攻方该下，还剩 n 手：每手都逼，能不能在 n 手内连五。 */
  *win(n) {
    if (n <= 0) return false;
    if (this.tick()) yield;
    const k = this.key();
    const hit = this.lookup(this.ttA, k, n);
    if (hit !== null) return hit;
    const ok = yield* this.winInner(n);
    this.store(this.ttA, k, n, ok);
    return ok;
  }

  *winInner(n) {
    const a = this.att;
    const S = this.scan();
    if (S.aFive.length) return true;
    if (S.dFive.length >= 2) return false;
    if (S.dFive.length === 1) {
      // 她冲四了：只能挡；挡的这一手得还逼着她
      const p = S.dFive[0];
      if (!this.canPlay(p, a) || n < 2) return false;
      return yield* this.tryMove(p, n, true);
    }
    if (n < 2) return false;
    if (S.aDouble.length) return true;
    // 两手内只有「一下两个成五点」能赢——除了连珠里她执黑：冲四的成五点是她的禁手，她挡不了
    if (n < 3 && !(this.renju && this.def === BLACK)) return false;
    for (const m of S.aFour) if (yield* this.tryMove(m, n, false, "four")) return true;
    if (this.mode === "vct" && n >= 3) for (const t of S.aThree) if (this.isThree(t) && (yield* this.tryMove(t.i, n, false, "three"))) return true;
    return false;
  }

  /** 攻方能下的逼着（冲四在前，活三在后；同一类按格子号）。 */
  moves(n) {
    const S = this.scan();
    const out = S.aFour.slice();
    if (this.mode === "vct" && n >= 3) for (const t of S.aThree) if (this.isThree(t)) out.push(t.i);
    return out;
  }

  /**
   * 攻方下 m（还剩 n 手），接着轮到她。forced：这一手是挡她的冲四（不管是不是本来就会下的），要看它自己成了什么（冲四、活三，还是闲着）。
   * kind：不是挡的时候，m 已知是 four 还是 three（不知道就现算）。
   */
  *tryMove(m, n, forced, kind) {
    const a = this.att;
    this.put(m, a);
    let ok = false;
    try {
      const fours = kind === "three" ? [] : this.fivesNear(m, a);
      if (fours.length) ok = yield* this.afterFour(fours, n - 1);
      else if (!forced) ok = yield* this.afterThree(n - 1);
      else if (this.mode === "vct" && n - 1 >= 2 && this.doubles(a, true).length) ok = yield* this.afterThree(n - 1);
    } finally {
      this.take(m);
    }
    return ok;
  }

  // ── 守方的节点 ──

  /** 攻方刚冲四（fours 是成五点），还剩 r 手。 */
  *afterFour(fours, r) {
    if (r <= 0) return false;
    if (fours.length >= 2) return true;
    const p = fours[0];
    // 连珠：她执黑、挡的那一点是禁手，挡不了
    if (!this.canPlay(p, this.def)) return true;
    this.put(p, this.def);
    try {
      return yield* this.win(r);
    } finally {
      this.take(p);
    }
  }

  /** 攻方刚做了活三（盘上有 M），还剩 r（≥ 2）手：她每一种有用的应都得输。 */
  *afterThree(r) {
    if (this.tick()) yield;
    const k = this.key();
    const hit = this.lookup(this.ttD, k, r);
    if (hit !== null) return hit;
    let ok = true;
    for (const c of this.defenses()) {
      this.put(c, this.def);
      let w;
      try {
        w = yield* this.win(r);
      } finally {
        this.take(c);
      }
      if (!w) {
        ok = false;
        break;
      }
    }
    this.store(this.ttD, k, r, ok);
    return ok;
  }

  /** 她面对攻方的活三（盘上有 M）能下的有用的几步：她的冲四 + 把 M 全破掉的点。按格子号。 */
  defenses() {
    const a = this.att;
    const d = this.def;
    const S = this.scan();
    const M = S.aDouble;
    const set = new Set();
    for (const c of S.dFour) if (this.canPlay(c, d)) set.add(c);
    if (M.length) {
      // 连珠、攻方执黑：白子远处也可能改黑的禁手（三是不是「真的三」要往下查），这时每个近处的空格都试
      const zone = this.renju && a === BLACK ? [...Array(N).keys()].filter((c) => this.near[c]) : [M[0], ...LINE[M[0]]];
      for (const c of zone) {
        if (set.has(c) || this.cells[c] !== EMPTY || !this.canPlay(c, d)) continue;
        this.set(c, d);
        const alive = this.anyAlive(M, a);
        this.set(c, EMPTY);
        if (!alive) set.add(c);
      }
    }
    return [...set].sort((p, q) => p - q);
  }

  /** 她这一步能下的（攻方刚下完）：冲四后只有挡；活三后是 defenses()。 */
  replies() {
    const a = this.att;
    const af = this.fivePoints(a);
    if (af.length) return af.length >= 2 || !this.canPlay(af[0], this.def) ? [] : [af[0]];
    return this.defenses();
  }

  /**
   * 她挡不住了（攻方两个成五点，或者活三逼出来的点她一步破不完）时还是要下一手：挡一个成五点；
   * 不然挑破掉 M 最多的那一点（一样就格子号小的）。没有能下的回 null。
   */
  desperate() {
    const a = this.att;
    const d = this.def;
    const af = this.fivePoints(a);
    if (af.length) return af.find((x) => this.canPlay(x, d)) ?? null;
    const M = this.doubles(a);
    if (!M.length) return null;
    const zone = new Set();
    for (const q of M) {
      zone.add(q);
      for (const c of LINE[q]) zone.add(c);
    }
    let best = null;
    let bestAlive = Infinity;
    for (const c of [...zone].sort((x, y) => x - y)) {
      if (!this.canPlay(c, d)) continue;
      this.set(c, d);
      let alive = 0;
      for (const q of M) if (this.cells[q] === EMPTY && this.foursAt(q, a) >= 2) alive++;
      this.set(c, EMPTY);
      if (alive < bestAlive) {
        bestAlive = alive;
        best = c;
      }
    }
    return best;
  }

  // ── 对外：同步跑 ──

  /** 一口气跑一个搜索（生成器）；节点超了回 undefined。 */
  run(gen) {
    try {
      let r = gen.next();
      while (!r.done) r = gen.next();
      return r.value;
    } catch (e) {
      if (e instanceof LimitHit) return undefined;
      throw e;
    }
  }

  /** 攻方该下：最少几手能赢（≤ max），证不出回 null，节点超了回 undefined。 */
  *distanceGen(max) {
    for (let n = 1; n <= max; n++) if (yield* this.win(n)) return n;
    return null;
  }

  distance(max) {
    return this.run(this.distanceGen(max));
  }

  /** 攻方该下：n 手内能赢的第一手（全部，按格子号）。 */
  *winnersGen(n) {
    const out = [];
    const a = this.att;
    if (this.fivePoints(a).length) return this.fivePoints(a);
    const df = this.fivePoints(this.def);
    if (df.length === 1) return (yield* this.win(n)) ? df : [];
    if (df.length >= 2) return [];
    const cands = [];
    for (let m = 0; m < N; m++) {
      if (this.cells[m] !== EMPTY || !this.near[m]) continue;
      const kind = this.kindOf(m, n);
      if (kind === "double" || kind === "four" || kind === "three") cands.push({ m, kind });
    }
    for (const { m, kind } of cands) {
      let ok;
      if (kind === "double") ok = n >= 2;
      else ok = yield* this.tryMove(m, n, false);
      if (ok) out.push(m);
    }
    return out;
  }

  winners(n) {
    return this.run(this.winnersGen(n));
  }

  /**
   * 她该下（攻方刚下完），攻方还剩 r 手：每一种有用的应，攻方最少几手能赢（Infinity：r 手内赢不了）。
   * 回 [{ i, dist }]，按格子号；没有有用的应（挡不住）回 []。
   */
  *replyTableGen(r) {
    const out = [];
    for (const c of this.replies()) {
      this.put(c, this.def);
      let dist = Infinity;
      try {
        for (let n = 1; n <= r; n++)
          if (yield* this.win(n)) {
            dist = n;
            break;
          }
      } finally {
        this.take(c);
      }
      out.push({ i: c, dist });
    }
    return out;
  }
}

// ── 一道题：证、判、她怎么应 ─────────────────────────────

/** "H8" → 格子号（列 A–O 不跳 I，行从下往上 1–15，和 gomoku-rules.js 的 coordName 一样）。 */
export function cellOf(name) {
  const m = /^([A-O])(\d{1,2})$/.exec(String(name));
  if (!m) throw new Error(`格子看不懂：${name}`);
  const x = m[1].charCodeAt(0) - 65;
  const y = SIZE - Number(m[2]);
  if (!(y >= 0 && y < SIZE)) throw new Error(`格子看不懂：${name}`);
  return y * SIZE + x;
}
export const nameOf = (i) => String.fromCharCode(65 + X(i)) + String(SIZE - Y(i));

/** 题 → 棋盘（Int8Array）。题：{ b: "H8 I9 …", w: "…", turn: "b" | "w" }。 */
export function cellsOfPuzzle(p) {
  const cells = new Int8Array(N);
  for (const [key, color] of /** @type {[string, number][]} */ ([
    ["b", BLACK],
    ["w", WHITE],
  ]))
    for (const t of String(p[key] ?? "").split(/\s+/).filter(Boolean)) {
      const i = cellOf(t);
      if (cells[i] !== EMPTY) throw new Error(`一格两个子：${t}`);
      cells[i] = color;
    }
  return cells;
}

export const attackerOf = (p) => (p.turn === "w" ? WHITE : BLACK);

/** 题的求解器（同一题反复问用同一个）。 */
export function solverOf(p, opts = {}) {
  return new Solver(cellsOfPuzzle(p), attackerOf(p), { mode: p.kind === "vct" ? "vct" : "vcf", renju: !!p.renju, ...opts });
}

/**
 * 证一道题（生成时、CI、页面开始时都用这个，生成器——页面切片跑）：
 * N 手内能赢、N − 1 手内不行、第一手只有一个而且是题里写的那一手。回 { ok, problems, n, first, nodes }；节点超了 ok 是 null（unknown）。
 */
export function* verifyGen(p, solver = solverOf(p)) {
  const problems = [];
  const n = p.n;
  const start = solver.nodes;
  const counted = () => solver.nodes - start;
  if (solver.fivePoints(solver.att).length) problems.push("开局就能连五");
  if (solver.fivePoints(solver.def).length) problems.push("开局她就有冲四（第一手只能挡）");
  if (n > 1 && !(yield* solver.win(n))) problems.push(`${n} 手内证不出能赢`);
  if (n > 1 && (yield* solver.win(n - 1))) problems.push(`${n - 1} 手内就能赢（题写的 ${n} 手不是最少）`);
  const firsts = yield* solver.winnersGen(n);
  if (firsts.length !== 1) problems.push(`能赢的第一手有 ${firsts.length} 个（${firsts.map(nameOf).join(" ")}）`);
  else if (p.first && nameOf(firsts[0]) !== p.first) problems.push(`第一手是 ${nameOf(firsts[0])}，题里写的是 ${p.first}`);
  return { ok: problems.length === 0, problems, n, first: firsts.length === 1 ? nameOf(firsts[0]) : null, nodes: counted() };
}

export function verify(p, opts = {}) {
  const s = solverOf(p, opts);
  const r = s.run(verifyGen(p, s));
  if (r === undefined) return { ok: null, problems: ["节点超了上限，证不出来（unknown）"], n: p.n, first: null, nodes: s.nodes };
  return r;
}

/**
 * 主线（演示、截图、题库里的 line）：攻方每步挑最快能赢的（同样快挑格子号小的），她每步挑最顽强的（攻方要最多手的；一样就格子号小的）。
 * 回格子号的列表（攻、守、攻……最后一手连五）；证不出回 null。
 */
export function mainLine(p, solver = solverOf(p)) {
  const r = solver.run(mainLineGen(solver, p.n));
  return r ?? null;
}

export function* mainLineGen(solver, n) {
  const line = [];
  const played = [];
  try {
    let left = n;
    for (let guard = 0; guard < 40; guard++) {
      const a = solver.att;
      const fives = solver.fivePoints(a);
      if (fives.length) {
        line.push(fives[0]);
        return line;
      }
      // 攻方：能在 left 手内赢的第一手里，挑剩下最少手的
      let best = null;
      let bestD = Infinity;
      const cands = yield* solver.winnersGen(left);
      for (const m of cands) {
        const d = yield* moveDistance(solver, m, left);
        if (d < bestD) {
          bestD = d;
          best = m;
        }
      }
      if (best === null) return null;
      solver.put(best, a);
      played.push(best);
      line.push(best);
      if (solver.makesFive(best, a) || isFiveAt(solver, best, a)) return line;
      left -= 1;
      const reply = yield* stubbornGen(solver, left);
      if (reply === null) {
        // 挡不住（两个成五点，或者她执黑挡的点是禁手）：她挡能挡的一头，攻方在另一头成五
        const f = solver.fivePoints(a);
        const block = f.find((x) => solver.canPlay(x, solver.def));
        if (block !== undefined && f.length >= 2) {
          line.push(block);
          line.push(f.find((x) => x !== block));
        } else if (f.length) line.push(f[0]);
        return line;
      }
      solver.put(reply.i, solver.def);
      played.push(reply.i);
      line.push(reply.i);
    }
    return null;
  } finally {
    for (let k = played.length - 1; k >= 0; k--) solver.take(played[k]);
  }
}

/** 攻方下 m 以后（她最顽强地应）最少还要几手（含 m 这一手）。 */
function* moveDistance(solver, m, max) {
  const a = solver.att;
  if (solver.makesFive(m, a)) return 1;
  for (let n = 2; n <= max; n++) {
    const df = solver.fivePoints(solver.def);
    const forced = df.length === 1;
    if (yield* solver.tryMove(m, n, forced)) return n;
  }
  return Infinity;
}

function isFiveAt(solver, i, color) {
  // i 已经下了：过 i 有没有连五
  solver.cells[i] = EMPTY;
  const r = solver.makesFive(i, color);
  solver.cells[i] = color;
  return r;
}

/**
 * 她怎么应（攻方刚下完，还剩 left 手）：先挑让攻方 left 手内赢不了的（你那一手不对，她就躲开了）；
 * 都躲不开挑攻方要最多手的；一样就挑格子号小的。没有一种应有用（挡不住）时挑 desperate() 那一手，dist 记 −1；
 * 一手都下不了（她执黑、能挡的全是禁手）回 null。回 { i, dist }（dist：攻方最少还要几手，Infinity 是赢不了了）。
 */
export function* stubbornGen(solver, left) {
  const table = yield* solver.replyTableGen(left);
  if (!table.length) {
    // 怎么应都输得一样快（挡不住）：她还是挡一下（dist −1 记「挡不住」）
    const i = solver.desperate();
    return i === null ? null : { i, dist: -1 };
  }
  let best = table[0];
  for (const t of table) if (t.dist > best.dist) best = t;
  return best;
}

/**
 * 一道题做的过程（页面一道题一个；插件核对时照你下的那几手重放一遍）。你执攻方，她执守方。
 * move(i) 回 { ok: false, why, at? } 或 { ok: true, done, reply? }（reply 是她应的那一手）。
 */
export class PuzzleRun {
  constructor(p, opts = {}) {
    this.p = p;
    this.solver = opts.solver ?? solverOf(p, opts);
    this.start = cellsOfPuzzle(p);
    /** @type {number[]} */ this.played;
    /** @type {number[]} */ this.yours;
    this.reset();
  }

  reset() {
    // 求解器的棋盘回到题面（置换表留着）
    for (const i of this.played ?? []) this.solver.take(i);
    this.played = [];
    this.yours = [];
    this.done = false;
    this.left = this.p.n;
  }

  get cells() {
    return this.solver.cells;
  }

  get attacker() {
    return this.solver.att;
  }

  /** 你下 i。 */
  move(i) {
    const s = this.solver;
    const a = s.att;
    const d = s.def;
    if (this.done) return { ok: false, why: "" };
    if (!(i >= 0 && i < N) || s.cells[i] !== EMPTY) return { ok: false, why: "这里有子了。", illegal: true };
    if (s.renju && a === BLACK && forbidden(s.cells, i)) return { ok: false, why: "这是禁手点，黑不能下。", illegal: true, at: i };
    // 连五：做完了（手数在题里规定的以内才算）
    if (s.makesFive(i, a)) {
      s.put(i, a);
      this.played.push(i);
      this.yours.push(i);
      this.done = true;
      return { ok: true, done: true };
    }
    const her5 = s.fivePoints(d);
    if (her5.length && !her5.includes(i)) return { ok: false, why: `她有冲四，先挡在 ${nameOf(her5[0])}。`, at: her5[0], key: "ignored" };
    if (this.left <= 1) return { ok: false, why: "最后一手要连五，这一手连不成。", at: i, key: "last" };
    const kind = her5.length ? forcedKind(s, i, this.left) : s.kindOf(i, this.left);
    if (kind === null) {
      // 她冲四时你挡了，可挡的这一手不逼她：她有空了
      if (her5.length) return { ok: false, why: "挡住了，可这一手不逼她，她有空就堵你。", at: i, key: "slack" };
      if (s.mode === "vcf") {
        const t = s.mode;
        s.mode = "vct";
        const three = s.kindOf(i, Math.max(3, this.left)) === "three";
        s.mode = t;
        if (three) return { ok: false, why: "这题要一直冲四：活三她有空挡、还能反冲。", at: i, key: "three" };
      }
      return { ok: false, why: s.mode === "vcf" ? "不是冲四，她就有空堵你。" : "不是冲四也不是活三，她就有空堵你。", at: i, key: "quiet" };
    }
    // 下下去：她最顽强地应
    s.put(i, a);
    this.played.push(i);
    this.yours.push(i);
    const left = this.left - 1;
    if (kind === "double") {
      // 活四（或四四）：她只能挡一头
      const fives = s.fivePoints(a);
      const block = fives.find((f) => s.canPlay(f, d));
      this.left = left;
      if (block === undefined) return { ok: true, done: false };
      s.put(block, d);
      this.played.push(block);
      return { ok: true, done: false, reply: block };
    }
    const r = s.run(stubbornGen(s, left));
    if (r === undefined) return this.undoLast({ ok: false, why: "这一路太绕，我一下子算不清。换一手试试。", at: i, key: "unknown" });
    if (r === null) {
      // 挡不住（两个成五点、禁手点）
      this.left = left;
      return { ok: true, done: false };
    }
    if (r.dist === Infinity) {
      // 她这样应你在剩下的手数里赢不了：看看是慢了还是根本不行（给一句准的）
      s.put(r.i, d);
      const more = s.run(s.distanceGen(left + 4));
      s.take(r.i);
      const her4 = herFourAfter(s, r.i, d);
      const why =
        typeof more === "number"
          ? `能赢，可是要 ${more + (this.p.n - left)} 手，题要 ${this.p.n} 手以内。`
          : her4
            ? `她挡在 ${nameOf(r.i)}，顺手成了冲四，你得回头挡，攻势断了。`
            : left > 0
              ? `她挡在 ${nameOf(r.i)} 以后，你剩下的 ${left} 手连不成五。`
              : "手数用完了。";
      return this.undoLast({ ok: false, why, at: r.i, key: typeof more === "number" ? "slow" : "refuted", reply: r.i });
    }
    s.put(r.i, d);
    this.played.push(r.i);
    this.left = left;
    return { ok: true, done: false, reply: r.i };
  }

  /** 错了：把你这一手拿掉（页面接着会 reset 回题面）。 */
  undoLast(out) {
    const i = this.played.pop();
    this.yours.pop();
    if (i !== undefined) this.solver.take(i);
    return out;
  }

  /** 现在（你该下）能赢的下一手里最快的那一手（标点用）；证不出回 null。 */
  bestNow() {
    const s = this.solver;
    const ws = s.run(s.winnersGen(this.left));
    if (!ws?.length) return null;
    let best = null;
    let bestD = Infinity;
    for (const m of ws) {
      const d = s.run(moveDistance(s, m, this.left));
      if (d !== undefined && d < bestD) {
        bestD = d;
        best = m;
      }
    }
    return best;
  }
}

/** 挡她冲四的这一手（i 空）算哪种：和 Solver.tryMove 的挡法一样看（活三看整盘，盘上原来的活三也算）。 */
function forcedKind(s, i, left) {
  const a = s.att;
  if (!s.canPlay(i, a)) return null;
  s.put(i, a);
  let kind = null;
  const f = s.fivesNear(i, a).length;
  if (f >= 2) kind = "double";
  else if (f === 1) kind = "four";
  else if (s.mode === "vct" && left - 1 >= 2 && s.doubles(a, true).length) kind = "three";
  s.take(i);
  return kind;
}

/** 她挡在 i（已经下了）以后自己有没有冲四。 */
function herFourAfter(s, i, d) {
  s.put(i, d);
  const r = s.fivesNear(i, d).length > 0;
  s.take(i);
  return r;
}

/** 照你下的那几手（格子号）重放，看是不是在规定手数内连五（插件核对用）。 */
export function replay(p, moves) {
  if (!Array.isArray(moves) || moves.length > p.n) return false;
  const run = new PuzzleRun(p);
  for (const m of moves) {
    if (!Number.isInteger(m)) return false;
    const r = run.move(m);
    if (!r.ok) return false;
    if (r.done) return true;
  }
  return false;
}

/** 难度（1–5）：几手、要不要活三、她每一步平均有几种应法（主线上她面对活三时有用的应法数）。 */
export function levelOf({ n, kind, spread = 1 }) {
  let score = n - 2 + (kind === "vct" ? 1.5 : 0) + Math.max(0, spread - 2) * 0.5;
  if (score <= 1) return 1;
  if (score <= 2.5) return 2;
  if (score <= 4) return 3;
  if (score <= 5.5) return 4;
  return 5;
}

export { BLACK, WHITE };
