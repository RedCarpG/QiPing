// @ts-check
// 象棋的规则（不碰 DOM，页面、引擎、测试、插件都用这一份）：棋盘、走法、合法性（将安全、将帅照面）、
// 走不了的原因、将死困毙、长将长捉（docs/xiangqi.md §1.3 的简化规则）、自然限着、无进攻子力、让子、FEN。
//
// 格子号：横线 × 9 + 纵线（0–89）；纵线 a–i 从红方左边起，横线 0–9 从红方底线起（ICCS，和 UCI 一样）。
// 子：低 3 位是兵种（帅 1 仕 2 相 3 马 4 车 5 炮 6 兵 7），第 4 位是颜色（0 红、8 黑），第 5 位 HIDDEN 是揭棋的暗子
// （R5，web/jieqi.js）：暗子按它所在的开局位置的兵种走（roleAt），走一步就翻开（make 把 HIDDEN 去掉）。
// 暗子的低 3 位：对局本身（页面的 Game、插件）存真身份；给她的引擎的「公开局面」里是 0（不知道是什么，FEN 写 x / X）。
// FEN 里暗子写成「*」+ 真身份的字母（*R 是红方一个其实是车的暗子），不知道是什么的写 X / x。
//
// 着法：from | (to << 7)，一个整数。

export const RED = 0;
export const BLACK = 1;
export const KING = 1;
export const ADVISOR = 2;
export const BISHOP = 3;
export const KNIGHT = 4;
export const ROOK = 5;
export const CANNON = 6;
export const PAWN = 7;
export const HIDDEN = 16;

export const piece = (color, type) => (color << 3) | type;
export const colorOf = (p) => (p >> 3) & 1;
export const typeOf = (p) => p & 7;
export const fileOf = (s) => s % 9;
export const rankOf = (s) => (s / 9) | 0;
export const square = (f, r) => r * 9 + f;
export const moveOf = (from, to) => from | (to << 7);
export const fromOf = (m) => m & 127;
export const toOf = (m) => m >> 7;
export const other = (c) => c ^ 1;

export const START_FEN = "rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1";

// ── 预先算好的表 ─────────────────────────────

const inBoard = (f, r) => f >= 0 && f < 9 && r >= 0 && r < 10;
const palaceOf = (s) => {
  const f = fileOf(s);
  const r = rankOf(s);
  if (f < 3 || f > 5) return -1;
  if (r <= 2) return RED;
  if (r >= 7) return BLACK;
  return -1;
};
/** 这一格在 color 自己这边（没过河）。 */
export const ownSide = (s, color) => (color === RED ? rankOf(s) <= 4 : rankOf(s) >= 5);

const ORTHO = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];
const DIAG = [
  [1, 1],
  [1, -1],
  [-1, 1],
  [-1, -1],
];

export const KING_MOVES = [];
export const ADVISOR_MOVES = [];
/** [to, eye, to, eye, …] */
export const BISHOP_MOVES = [];
/** [to, leg, …]：马从这一格走到 to，leg 是马腿。 */
export const KNIGHT_MOVES = [];
/** [from, leg, …]：在 from 的马（马腿 leg 空着）能踩到这一格。 */
export const KNIGHT_ATTACKS = [];
/** 四个方向的射线（车、炮）：RAYS[s][d] 是从 s 往 d 走一路的格子。 */
export const RAYS = [];
/** PAWN_MOVES[color][s] @type {number[][][]} */
export const PAWN_MOVES = [[], []];

for (let s = 0; s < 90; s++) {
  const f = fileOf(s);
  const r = rankOf(s);
  const pal = palaceOf(s);
  KING_MOVES.push(pal < 0 ? [] : ORTHO.map(([df, dr]) => [f + df, r + dr]).filter(([x, y]) => inBoard(x, y) && palaceOf(square(x, y)) === pal).map(([x, y]) => square(x, y)));
  ADVISOR_MOVES.push(pal < 0 ? [] : DIAG.map(([df, dr]) => [f + df, r + dr]).filter(([x, y]) => inBoard(x, y) && palaceOf(square(x, y)) === pal).map(([x, y]) => square(x, y)));
  const bm = [];
  for (const [df, dr] of DIAG) {
    const x = f + 2 * df;
    const y = r + 2 * dr;
    if (!inBoard(x, y)) continue;
    // 相不过河：落点和起点在河的同一边
    if ((r <= 4) !== (y <= 4)) continue;
    bm.push(square(x, y), square(f + df, r + dr));
  }
  BISHOP_MOVES.push(bm);
  const km = [];
  for (const [df, dr] of ORTHO) {
    const lx = f + df;
    const ly = r + dr;
    if (!inBoard(lx, ly)) continue;
    // 先直一格（马腿），再往前斜一格：两个落点
    const side = df === 0 ? [[1, 0], [-1, 0]] : [[0, 1], [0, -1]];
    for (const [sx, sy] of side) {
      const x = lx + df + sx;
      const y = ly + dr + sy;
      if (inBoard(x, y)) km.push(square(x, y), square(lx, ly));
    }
  }
  KNIGHT_MOVES.push(km);
  RAYS.push(
    ORTHO.map(([df, dr]) => {
      const ray = [];
      for (let x = f + df, y = r + dr; inBoard(x, y); x += df, y += dr) ray.push(square(x, y));
      return ray;
    }),
  );
  for (const color of [RED, BLACK]) {
    const fwd = color === RED ? 1 : -1;
    const pm = [];
    if (inBoard(f, r + fwd)) pm.push(square(f, r + fwd));
    if (!ownSide(s, color)) {
      if (f > 0) pm.push(square(f - 1, r));
      if (f < 8) pm.push(square(f + 1, r));
    }
    PAWN_MOVES[color].push(pm);
  }
}
for (let s = 0; s < 90; s++) KNIGHT_ATTACKS.push([]);
for (let s = 0; s < 90; s++) {
  const km = KNIGHT_MOVES[s];
  for (let k = 0; k < km.length; k += 2) KNIGHT_ATTACKS[km[k]].push(s, km[k + 1]);
}

// 游历的「你的规则」卡（docs/board-games/journey-design.md §4.4，R3）：只放开一方的走法。Position.xr 是开关（null 时走法一点不变、走原来的快路）：
//   { noFace: 照面不算（双方）, c: [红的, 黑的] }，每方 null 或者 { legless 马不蹩腿, fly 相过河, advisor 仕出九宫（斜一格、在本方半盘）, pawn 兵没过河也能横走,
//   free 揭棋的「士象自由」：翻开的仕斜走一格哪里都能去、翻开的相能过河 }。暗子不管这些开关（按开局位置那个子本来的走法走）。
/** 相不管河（象眼照算）：[to, eye, …]。 */
export const BISHOP_FREE = [];
/** 仕出九宫：ADVISOR_FREE[color][s]，斜一格、落点在本方半盘。 @type {number[][][]} */
export const ADVISOR_FREE = [[], []];
/** 兵一开始就能横走：PAWN_FREE[color][s]。 @type {number[][][]} */
export const PAWN_FREE = [[], []];
for (let s = 0; s < 90; s++) {
  const f = fileOf(s);
  const r = rankOf(s);
  const bm = [];
  for (const [df, dr] of DIAG) {
    const x = f + 2 * df;
    const y = r + 2 * dr;
    if (inBoard(x, y)) bm.push(square(x, y), square(f + df, r + dr));
  }
  BISHOP_FREE.push(bm);
  for (const color of [RED, BLACK]) {
    ADVISOR_FREE[color].push(DIAG.map(([df, dr]) => [f + df, r + dr]).filter(([x, y]) => inBoard(x, y) && ownSide(square(x, y), color)).map(([x, y]) => square(x, y)));
    const fwd = color === RED ? 1 : -1;
    const pm = [];
    if (inBoard(f, r + fwd)) pm.push(square(f, r + fwd));
    if (f > 0) pm.push(square(f - 1, r));
    if (f < 8) pm.push(square(f + 1, r));
    PAWN_FREE[color].push(pm);
  }
}

/** 一份开关的键（引擎换规则时清置换表用）；null 是 ""。 */
export function xrKey(xr) {
  if (!xr) return "";
  const one = (c) => (c ? `${c.legless ? "n" : ""}${c.fly ? "b" : ""}${c.advisor ? "a" : ""}${c.pawn ? "p" : ""}${c.free ? "f" : ""}` : "-");
  return `${xr.noFace ? "F" : ""}${one(xr.c?.[0])}/${one(xr.c?.[1])}`;
}

// 揭棋留的：暗子按它所在的开局位置的兵种走（X1 没有暗子）
const START_ROLE = new Int8Array(90);
{
  const back = [ROOK, KNIGHT, BISHOP, ADVISOR, KING, ADVISOR, BISHOP, KNIGHT, ROOK];
  for (let f = 0; f < 9; f++) {
    START_ROLE[square(f, 0)] = back[f];
    START_ROLE[square(f, 9)] = back[f];
  }
  for (const f of [1, 7]) START_ROLE[square(f, 2)] = START_ROLE[square(f, 7)] = CANNON;
  for (const f of [0, 2, 4, 6, 8]) START_ROLE[square(f, 3)] = START_ROLE[square(f, 6)] = PAWN;
}

const role = (p, s) => (p & HIDDEN ? START_ROLE[s] : p & 7);
/** 开局位置上是什么兵种（揭棋的暗子按这个走；空的位置是 0）。 */
export const startRole = (s) => START_ROLE[s];
/** 揭棋「士象自由」：翻开的仕斜走一格、哪里都能去（ADVISOR_ANY[s]）；翻开的相用 BISHOP_FREE。 */
export const ADVISOR_ANY = [];
for (let s = 0; s < 90; s++) {
  const f = fileOf(s);
  const r = rankOf(s);
  ADVISOR_ANY.push(DIAG.map(([df, dr]) => [f + df, r + dr]).filter(([x, y]) => inBoard(x, y)).map(([x, y]) => square(x, y)));
}
/** 暗子不带规则卡（按开局位置那个子本来的走法走）。 */
const PLAIN = { legless: false, fly: false, advisor: false, pawn: false, free: false };

// ── Zobrist（64 位用两个 32 位数） ─────────────

export const Z_LO = new Int32Array(32 * 90);
export const Z_HI = new Int32Array(32 * 90);
export let Z_SIDE_LO = 0;
export let Z_SIDE_HI = 0;
{
  let x = 0x9e3779b9 | 0;
  const next = () => {
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    return x | 0;
  };
  for (let i = 0; i < Z_LO.length; i++) {
    Z_LO[i] = next();
    Z_HI[i] = next();
  }
  Z_SIDE_LO = next();
  Z_SIDE_HI = next();
}

// ── 局面 ────────────────────────────────────

/** 子力（判「捉」、给引擎排序用的粗分）：帅 0 仕 2 相 2 马 4 车 9 炮 4.5 兵 1（过河 2）。 */
export const ROUGH = [0, 0, 20, 20, 40, 90, 45, 10];

export class Position {
  constructor(fen = START_FEN) {
    this.cells = new Int8Array(90);
    /** 每个子一个编号（判「长捉同一个子」用）；空格 -1。 */
    this.ids = new Int8Array(90).fill(-1);
    this.kings = new Int8Array(2).fill(-1);
    this.side = RED;
    this.lo = 0;
    this.hi = 0;
    this.variant = "standard";
    /** 游历的规则卡（上面 BISHOP_FREE 那一段）；null 是标准象棋。 */
    this.xr = null;
    this.stackCap = new Int8Array(1024);
    this.stackId = new Int8Array(1024);
    /** 走的那个子走之前是什么（揭棋：暗子走了翻开，退回去要变回暗子）。 */
    this.stackP = new Int8Array(1024);
    this.sp = 0;
    this.setFen(fen);
  }

  setFen(fen) {
    const [board, side = "w"] = String(fen).trim().split(/\s+/);
    const rows = board.split("/");
    if (rows.length !== 10) throw new Error(`FEN 要 10 行：${fen}`);
    this.cells.fill(0);
    this.ids.fill(-1);
    this.kings.fill(-1);
    let id = 0;
    rows.forEach((row, k) => {
      const r = 9 - k;
      let f = 0;
      let hid = 0;
      for (const ch of row) {
        if (/\d/.test(ch)) {
          if (hid) throw new Error(`FEN 看不懂：${fen}`);
          f += Number(ch);
          continue;
        }
        // 揭棋的暗子：「*」+ 真身份，或者 x / X（不知道是什么）
        if (ch === "*") {
          hid = HIDDEN;
          continue;
        }
        const unknown = ch === "x" || ch === "X";
        const type = unknown ? 0 : "kabnrcp".indexOf(ch.toLowerCase()) + 1 || "kaehrcp".indexOf(ch.toLowerCase()) + 1;
        if ((!type && !unknown) || f > 8 || (hid && type === KING) || (hid && unknown)) throw new Error(`FEN 看不懂：${fen}`);
        const color = ch === ch.toUpperCase() ? RED : BLACK;
        const s = square(f, r);
        this.cells[s] = piece(color, type) | (unknown ? HIDDEN : hid);
        hid = 0;
        this.ids[s] = id++;
        if (type === KING) this.kings[color] = s;
        f++;
      }
      if (f !== 9) throw new Error(`FEN 第 ${k + 1} 行不是 9 格：${fen}`);
    });
    if (this.kings[RED] < 0 || this.kings[BLACK] < 0) throw new Error(`FEN 里少了将帅：${fen}`);
    this.side = side === "b" ? BLACK : RED;
    this.sp = 0;
    this.rehash();
  }

  fen() {
    const rows = [];
    for (let r = 9; r >= 0; r--) {
      let row = "";
      let n = 0;
      for (let f = 0; f < 9; f++) {
        const p = this.cells[square(f, r)];
        if (!p) {
          n++;
          continue;
        }
        if (n) row += n;
        n = 0;
        const ch = "xkabnrcp"[typeOf(p)];
        if (p & HIDDEN && typeOf(p)) row += "*";
        row += colorOf(p) === RED ? ch.toUpperCase() : ch;
      }
      if (n) row += n;
      rows.push(row);
    }
    return `${rows.join("/")} ${this.side === RED ? "w" : "b"} - - 0 1`;
  }

  rehash() {
    let lo = 0;
    let hi = 0;
    for (let s = 0; s < 90; s++) {
      const p = this.cells[s];
      if (p) {
        lo ^= Z_LO[p * 90 + s];
        hi ^= Z_HI[p * 90 + s];
      }
    }
    if (this.side === BLACK) {
      lo ^= Z_SIDE_LO;
      hi ^= Z_SIDE_HI;
    }
    this.lo = lo;
    this.hi = hi;
  }

  /** 局面的键（重复局面用；带轮到谁）。 */
  key() {
    return `${(this.hi >>> 0).toString(36)}.${(this.lo >>> 0).toString(36)}`;
  }

  copy() {
    const p = new Position(this.fen());
    p.ids.set(this.ids);
    p.xr = this.xr;
    return p;
  }

  /** 这一格的子按什么兵种走（揭棋的暗子按开局位置；X1 只有明子）。 */
  roleAt(s) {
    const p = this.cells[s];
    return p & HIDDEN ? START_ROLE[s] : p & 7;
  }

  /**
   * 走一步（不查合法）；回被吃的子（0 是没吃）。揭棋：暗子走了就翻开——知道真身份的（对局）去掉 HIDDEN；
   * 不知道的（她的引擎拿的公开局面）用 reveal（翻出来是什么兵种，引擎按概率一种种试）。
   */
  make(m, reveal = 0) {
    const from = m & 127;
    const to = m >> 7;
    const cells = this.cells;
    const p = cells[from];
    const cap = cells[to];
    this.stackCap[this.sp] = cap;
    this.stackId[this.sp] = this.ids[to];
    this.stackP[this.sp] = p;
    this.sp++;
    const np = p & HIDDEN ? (p & 8) | (reveal || p & 7) : p;
    let lo = this.lo ^ Z_LO[p * 90 + from] ^ Z_LO[np * 90 + to] ^ Z_SIDE_LO;
    let hi = this.hi ^ Z_HI[p * 90 + from] ^ Z_HI[np * 90 + to] ^ Z_SIDE_HI;
    if (cap) {
      lo ^= Z_LO[cap * 90 + to];
      hi ^= Z_HI[cap * 90 + to];
    }
    this.lo = lo;
    this.hi = hi;
    cells[to] = np;
    cells[from] = 0;
    this.ids[to] = this.ids[from];
    this.ids[from] = -1;
    if ((p & 7) === KING) this.kings[(p >> 3) & 1] = to;
    this.side ^= 1;
    return cap;
  }

  unmake(m) {
    const from = m & 127;
    const to = m >> 7;
    const cells = this.cells;
    const np = cells[to];
    this.sp--;
    const cap = this.stackCap[this.sp];
    const p = this.stackP[this.sp];
    cells[from] = p;
    cells[to] = cap;
    this.ids[from] = this.ids[to];
    this.ids[to] = this.stackId[this.sp];
    let lo = this.lo ^ Z_LO[p * 90 + from] ^ Z_LO[np * 90 + to] ^ Z_SIDE_LO;
    let hi = this.hi ^ Z_HI[p * 90 + from] ^ Z_HI[np * 90 + to] ^ Z_SIDE_HI;
    if (cap) {
      lo ^= Z_LO[cap * 90 + to];
      hi ^= Z_HI[cap * 90 + to];
    }
    this.lo = lo;
    this.hi = hi;
    if ((p & 7) === KING) this.kings[(p >> 3) & 1] = from;
    this.side ^= 1;
  }

  /** 空着（引擎的空着裁剪用）。 */
  makeNull() {
    this.side ^= 1;
    this.lo ^= Z_SIDE_LO;
    this.hi ^= Z_SIDE_HI;
  }

  unmakeNull() {
    this.makeNull();
  }

  /** 伪合法着法（不查将安全）写进 out，回个数；capturesOnly 只要吃子。 */
  generate(out, capturesOnly = false, color = this.side) {
    const xf = this.xr?.c?.[color];
    if (xf) return this.generateX(out, capturesOnly, color, xf);
    const cells = this.cells;
    let n = 0;
    const mine = color << 3;
    for (let s = 0; s < 90; s++) {
      const p = cells[s];
      if (!p || (p & 8) !== mine) continue;
      const t = p & HIDDEN ? START_ROLE[s] : p & 7;
      switch (t) {
        case KING:
        case ADVISOR: {
          const list = t === KING ? KING_MOVES[s] : ADVISOR_MOVES[s];
          for (let k = 0; k < list.length; k++) {
            const to = list[k];
            const q = cells[to];
            if (q ? (q & 8) !== mine : !capturesOnly) out[n++] = s | (to << 7);
          }
          break;
        }
        case BISHOP: {
          const list = BISHOP_MOVES[s];
          for (let k = 0; k < list.length; k += 2) {
            if (cells[list[k + 1]]) continue;
            const to = list[k];
            const q = cells[to];
            if (q ? (q & 8) !== mine : !capturesOnly) out[n++] = s | (to << 7);
          }
          break;
        }
        case KNIGHT: {
          const list = KNIGHT_MOVES[s];
          for (let k = 0; k < list.length; k += 2) {
            if (cells[list[k + 1]]) continue;
            const to = list[k];
            const q = cells[to];
            if (q ? (q & 8) !== mine : !capturesOnly) out[n++] = s | (to << 7);
          }
          break;
        }
        case ROOK: {
          const rays = RAYS[s];
          for (let d = 0; d < 4; d++) {
            const ray = rays[d];
            for (let k = 0; k < ray.length; k++) {
              const to = ray[k];
              const q = cells[to];
              if (!q) {
                if (!capturesOnly) out[n++] = s | (to << 7);
                continue;
              }
              if ((q & 8) !== mine) out[n++] = s | (to << 7);
              break;
            }
          }
          break;
        }
        case CANNON: {
          const rays = RAYS[s];
          for (let d = 0; d < 4; d++) {
            const ray = rays[d];
            let k = 0;
            for (; k < ray.length; k++) {
              const to = ray[k];
              if (cells[to]) break;
              if (!capturesOnly) out[n++] = s | (to << 7);
            }
            for (k++; k < ray.length; k++) {
              const q = cells[ray[k]];
              if (!q) continue;
              if ((q & 8) !== mine) out[n++] = s | (ray[k] << 7);
              break;
            }
          }
          break;
        }
        case PAWN: {
          const list = PAWN_MOVES[color][s];
          for (let k = 0; k < list.length; k++) {
            const to = list[k];
            const q = cells[to];
            if (q ? (q & 8) !== mine : !capturesOnly) out[n++] = s | (to << 7);
          }
          break;
        }
      }
    }
    return n;
  }

  /** by 一方有子能走到（吃到）s 吗（不管走了以后自己安不安全；不含将帅照面）。 */
  attacked(s, by) {
    const xf = this.xr?.c?.[by];
    if (xf) return this.attackedX(s, by, xf);
    const cells = this.cells;
    const theirs = by << 3;
    const rays = RAYS[s];
    for (let d = 0; d < 4; d++) {
      const ray = rays[d];
      let k = 0;
      for (; k < ray.length; k++) {
        const q = cells[ray[k]];
        if (!q) continue;
        if ((q & 8) === theirs && role(q, ray[k]) === ROOK) return true;
        break;
      }
      for (k++; k < ray.length; k++) {
        const q = cells[ray[k]];
        if (!q) continue;
        if ((q & 8) === theirs && role(q, ray[k]) === CANNON) return true;
        break;
      }
    }
    const ka = KNIGHT_ATTACKS[s];
    for (let k = 0; k < ka.length; k += 2) {
      const q = cells[ka[k]];
      if (q && (q & 8) === theirs && !cells[ka[k + 1]] && role(q, ka[k]) === KNIGHT) return true;
    }
    // 兵卒：从后面、（过了河的）从旁边
    const back = by === RED ? -9 : 9;
    const behind = s + back;
    if (behind >= 0 && behind < 90) {
      const q = cells[behind];
      if (q && (q & 8) === theirs && role(q, behind) === PAWN) return true;
    }
    const f = fileOf(s);
    if (f > 0) {
      const t = s - 1;
      const q = cells[t];
      if (q && (q & 8) === theirs && role(q, t) === PAWN && !ownSide(t, by)) return true;
    }
    if (f < 8) {
      const t = s + 1;
      const q = cells[t];
      if (q && (q & 8) === theirs && role(q, t) === PAWN && !ownSide(t, by)) return true;
    }
    const kk = this.kings[by];
    if (kk >= 0 && KING_MOVES[kk].includes(s)) return true;
    const am = ADVISOR_MOVES[s];
    for (let k = 0; k < am.length; k++) {
      const q = cells[am[k]];
      if (q && (q & 8) === theirs && role(q, am[k]) === ADVISOR) return true;
    }
    const bm = BISHOP_MOVES[s];
    for (let k = 0; k < bm.length; k += 2) {
      const q = cells[bm[k]];
      if (q && (q & 8) === theirs && !cells[bm[k + 1]] && role(q, bm[k]) === BISHOP) return true;
    }
    return false;
  }

  /** 带规则卡的一方的伪合法着法（慢一点的通用写法；xf 见上面 BISHOP_FREE 那一段）。 */
  generateX(out, capturesOnly, color, xf) {
    const cells = this.cells;
    let n = 0;
    const mine = color << 3;
    const add = (s, to) => {
      const q = cells[to];
      if (q ? (q & 8) !== mine : !capturesOnly) out[n++] = s | (to << 7);
    };
    for (let s = 0; s < 90; s++) {
      const p = cells[s];
      if (!p || (p & 8) !== mine) continue;
      const t = p & HIDDEN ? START_ROLE[s] : p & 7;
      const x = p & HIDDEN ? PLAIN : xf;
      if (t === KING) for (const to of KING_MOVES[s]) add(s, to);
      else if (t === ADVISOR) for (const to of x.free ? ADVISOR_ANY[s] : x.advisor ? ADVISOR_FREE[color][s] : ADVISOR_MOVES[s]) add(s, to);
      else if (t === BISHOP) {
        const list = x.fly || x.free ? BISHOP_FREE[s] : BISHOP_MOVES[s];
        for (let k = 0; k < list.length; k += 2) if (!cells[list[k + 1]]) add(s, list[k]);
      } else if (t === KNIGHT) {
        const list = KNIGHT_MOVES[s];
        for (let k = 0; k < list.length; k += 2) if (x.legless || !cells[list[k + 1]]) add(s, list[k]);
      } else if (t === PAWN) for (const to of x.pawn ? PAWN_FREE[color][s] : PAWN_MOVES[color][s]) add(s, to);
      else {
        const rays = RAYS[s];
        for (let d = 0; d < 4; d++) {
          const ray = rays[d];
          let k = 0;
          for (; k < ray.length; k++) {
            const to = ray[k];
            if (!cells[to]) {
              if (!capturesOnly) out[n++] = s | (to << 7);
              continue;
            }
            if (t === ROOK && (cells[to] & 8) !== mine) out[n++] = s | (to << 7);
            break;
          }
          if (t !== CANNON) continue;
          for (k++; k < ray.length; k++) {
            const q = cells[ray[k]];
            if (!q) continue;
            if ((q & 8) !== mine) out[n++] = s | (ray[k] << 7);
            break;
          }
        }
      }
    }
    return n;
  }

  /** 带规则卡的 by 一方能不能走到（吃到）s。 */
  attackedX(s, by, xf) {
    const cells = this.cells;
    const theirs = by << 3;
    const rays = RAYS[s];
    for (let d = 0; d < 4; d++) {
      const ray = rays[d];
      let k = 0;
      for (; k < ray.length; k++) {
        const q = cells[ray[k]];
        if (!q) continue;
        if ((q & 8) === theirs && role(q, ray[k]) === ROOK) return true;
        break;
      }
      for (k++; k < ray.length; k++) {
        const q = cells[ray[k]];
        if (!q) continue;
        if ((q & 8) === theirs && role(q, ray[k]) === CANNON) return true;
        break;
      }
    }
    const ka = KNIGHT_ATTACKS[s];
    for (let k = 0; k < ka.length; k += 2) {
      const q = cells[ka[k]];
      if (q && (q & 8) === theirs && ((xf.legless && !(q & HIDDEN)) || !cells[ka[k + 1]]) && role(q, ka[k]) === KNIGHT) return true;
    }
    const back = by === RED ? -9 : 9;
    const behind = s + back;
    if (behind >= 0 && behind < 90) {
      const q = cells[behind];
      if (q && (q & 8) === theirs && role(q, behind) === PAWN) return true;
    }
    const f = fileOf(s);
    for (const side of [-1, 1]) {
      if (f + side < 0 || f + side > 8) continue;
      const t = s + side;
      const q = cells[t];
      if (q && (q & 8) === theirs && role(q, t) === PAWN && ((xf.pawn && !(q & HIDDEN)) || !ownSide(t, by))) return true;
    }
    const kk = this.kings[by];
    if (kk >= 0 && KING_MOVES[kk].includes(s)) return true;
    // 仕：斜着挨着的；标准的要两头都在九宫里，出宫士只要 s 在它那一方的半盘
    for (const [df, dr] of DIAG) {
      const x = f + df;
      const y = rankOf(s) + dr;
      if (!inBoard(x, y)) continue;
      const t = square(x, y);
      const q = cells[t];
      if (!q || (q & 8) !== theirs || role(q, t) !== ADVISOR) continue;
      const fl = q & HIDDEN ? PLAIN : xf;
      if (fl.free || (fl.advisor ? ownSide(s, by) : ADVISOR_MOVES[t].includes(s))) return true;
    }
    const bm = BISHOP_FREE[s];
    for (let k = 0; k < bm.length; k += 2) {
      const q = cells[bm[k]];
      if (!q || (q & 8) !== theirs || cells[bm[k + 1]] || role(q, bm[k]) !== BISHOP) continue;
      const x = q & HIDDEN ? PLAIN : xf;
      // 不过河的相：起点和落点在河的同一边（和 BISHOP_MOVES 一样）
      if (x.fly || x.free || (rankOf(bm[k]) <= 4) === (rankOf(s) <= 4)) return true;
    }
    return false;
  }

  /** 将帅照面：同一条纵线、中间没有子。 */
  kingsFacing() {
    if (this.xr?.noFace) return false;
    const a = this.kings[RED];
    const b = this.kings[BLACK];
    if (a < 0 || b < 0 || a % 9 !== b % 9) return false;
    for (let s = a + 9; s < b; s += 9) if (this.cells[s]) return false;
    return true;
  }

  /** color 一方被将军（含照面）。 */
  inCheck(color = this.side) {
    return this.attacked(this.kings[color], color ^ 1) || this.kingsFacing();
  }

  /** 走了 m 以后（已经 make 过）color 的将会不会被将：mover 走之前没被将时只看和将同线、斜着挨着的格子，别的一定不会。 */
  checkedAfter(m, color, wasInCheck) {
    if (wasInCheck || this.xr) return this.inCheck(color);
    const k = this.kings[color];
    const from = m & 127;
    const to = m >> 7;
    if (k === to) return this.inCheck(color);
    const kf = k % 9, kr = (k / 9) | 0;
    const ff = from % 9, fr = (from / 9) | 0, tf = to % 9, tr = (to / 9) | 0;
    if (ff === kf || fr === kr || tf === kf || tr === kr) return this.inCheck(color);
    if (Math.abs(ff - kf) === 1 && Math.abs(fr - kr) === 1) return this.inCheck(color);
    return false;
  }
  /** 走了 m 以后（已经 make 过）轮到的一方被将了吗：to 在对方将的同线或 5×5 以内、from 在同线或斜着挨着才可能。 */
  givesCheckAfter(m) {
    if (this.xr) return this.inCheck(this.side);
    const k = this.kings[this.side];
    if (k < 0) return this.inCheck(this.side);
    const from = m & 127;
    const to = m >> 7;
    const kf = k % 9, kr = (k / 9) | 0;
    const ff = from % 9, fr = (from / 9) | 0, tf = to % 9, tr = (to / 9) | 0;
    if (tf === kf || tr === kr || (Math.abs(tf - kf) <= 2 && Math.abs(tr - kr) <= 2)) return this.inCheck(this.side);
    if (ff === kf || fr === kr || (Math.abs(ff - kf) === 1 && Math.abs(fr - kr) === 1)) return this.inCheck(this.side);
    return false;
  }

  /** 这一步走了以后自己的将安全吗。 */
  safe(m) {
    const color = this.side;
    this.make(m);
    const ok = !this.inCheck(color);
    this.unmake(m);
    return ok;
  }

  /** 合法着法（数组）。 */
  legalMoves(capturesOnly = false) {
    const buf = new Array(128);
    const n = this.generate(buf, capturesOnly);
    const out = [];
    for (let k = 0; k < n; k++) if (this.safe(buf[k])) out.push(buf[k]);
    return out;
  }

  /** 一方的子力（数各兵种）：[_, 帅, 仕, 相, 马, 车, 炮, 兵]。 */
  material(color) {
    const n = [0, 0, 0, 0, 0, 0, 0, 0];
    for (let s = 0; s < 90; s++) {
      const p = this.cells[s];
      if (p && colorOf(p) === color) n[this.roleAt(s)]++;
    }
    return n;
  }
}

/** perft：第 depth 层的合法着法数（测走法生成）。 */
export function perft(pos, depth) {
  if (depth === 0) return 1;
  const buf = new Array(128);
  const n = pos.generate(buf);
  const color = pos.side;
  let total = 0;
  for (let k = 0; k < n; k++) {
    const m = buf[k];
    pos.make(m);
    if (!pos.inCheck(color)) total += depth === 1 ? 1 : perft(pos, depth - 1);
    pos.unmake(m);
  }
  return total;
}

// ── 走不了的原因（界面上说的那句话，§1.2） ─────

export const WHY = {
  notYours: "这不是你的子",
  notYourTurn: "还没轮到你",
  own: "那里是自己的子",
  kingPalace: "帅不能出九宫",
  kingStep: "帅一次走一格，横竖走",
  advisorPalace: "仕只能在九宫里",
  advisorStep: "仕在九宫里斜走一格",
  bishopRiver: "相不能过河",
  bishopShape: "相走「田」字",
  bishopEye: "象眼被塞住了",
  knightShape: "马走「日」字",
  knightLeg: "蹩马腿",
  rookLine: "车走直线",
  rookBlocked: "中间有子挡着",
  cannonLine: "炮走直线",
  cannonBlocked: "炮不吃子时不能跳",
  cannonScreen: "炮要隔一个子才能打",
  pawnBack: "兵不能后退",
  pawnRiver: "兵没过河只能往前",
  pawnStep: "兵一次走一格",
  check: "这样会被将军",
  facing: "将帅不能照面",
  inCheck: "先解将",
  perpetualCheck: "长将不能三次，换一步",
  perpetualChase: "长捉不能三次，换一步",
  over: "这一局已经完了",
  cant: "这样走不了",
};

const NAMES = [
  ["", "帅", "仕", "相", "马", "车", "炮", "兵"],
  ["", "将", "士", "象", "马", "车", "炮", "卒"],
];
/** 子的中文名。 */
export const nameOf = (p) => NAMES[colorOf(p)][typeOf(p)];
/** 子面上写的字：黑方的车、炮写「車」「砲」，和红方的「车」「炮」一眼分开（像实物的棋子）；记谱、读屏、她说的话还是 nameOf。 */
const FACES = [
  ["", "帅", "仕", "相", "马", "车", "炮", "兵"],
  ["", "将", "士", "象", "马", "車", "砲", "卒"],
];
export const faceOf = (p) => FACES[colorOf(p)][typeOf(p)];

/** 黑方的说法：把「帅仕相兵」换成「将士象卒」。 */
function sayFor(color, text) {
  if (color === RED) return text;
  return text.replace(/帅/g, "将").replace(/仕/g, "士").replace(/相/g, "象").replace(/兵/g, "卒");
}

/** 带规则卡时：这一方的伪合法着法里有这一步就行；没有照标准的说原因（说不出来的说「走不了」）。 */
function xrShape(pos, from, to, m) {
  const buf = new Array(128);
  const n = pos.generate(buf, false, colorOf(pos.cells[from]));
  for (let k = 0; k < n; k++) if (buf[k] === m) return null;
  return shapeReason(pos, from, to) ?? "cant";
}

/** 单看走法（不管将安全）这个子能不能从 from 走到 to；不能就回原因的键。 */
function shapeReason(pos, from, to) {
  const cells = pos.cells;
  const p = cells[from];
  const color = colorOf(p);
  const t = pos.roleAt(from);
  const df = fileOf(to) - fileOf(from);
  const dr = rankOf(to) - rankOf(from);
  const adf = Math.abs(df);
  const adr = Math.abs(dr);
  const between = () => {
    let n = 0;
    const step = df ? Math.sign(df) : 9 * Math.sign(dr);
    for (let s = from + step; s !== to; s += step) if (cells[s]) n++;
    return n;
  };
  switch (t) {
    case KING:
      if (palaceOf(to) !== color) return "kingPalace";
      if (adf + adr !== 1) return "kingStep";
      return null;
    case ADVISOR:
      if (palaceOf(to) !== color) return "advisorPalace";
      if (adf !== 1 || adr !== 1) return "advisorStep";
      return null;
    case BISHOP:
      if (!ownSide(to, color)) return "bishopRiver";
      if (adf !== 2 || adr !== 2) return "bishopShape";
      if (cells[(from + to) / 2]) return "bishopEye";
      return null;
    case KNIGHT: {
      if (!((adf === 1 && adr === 2) || (adf === 2 && adr === 1))) return "knightShape";
      const leg = adr === 2 ? from + 9 * Math.sign(dr) : from + Math.sign(df);
      if (cells[leg]) return "knightLeg";
      return null;
    }
    case ROOK:
      if (df && dr) return "rookLine";
      if (between()) return "rookBlocked";
      return null;
    case CANNON: {
      if (df && dr) return "cannonLine";
      const n = between();
      if (cells[to]) return n === 1 ? null : "cannonScreen";
      return n ? "cannonBlocked" : null;
    }
    case PAWN: {
      const fwd = color === RED ? 1 : -1;
      if (dr * fwd < 0) return "pawnBack";
      if (df && !dr && ownSide(from, color)) return "pawnRiver";
      if (adf + adr !== 1) return "pawnStep";
      return null;
    }
  }
  return "rookLine";
}

// ── 一局 ────────────────────────────────────

/** 让子：拿掉让子方的子（§1.4）。kind：none · first（让先）· knight · knights · rook · rookKnight。 */
export const HANDICAPS = ["none", "first", "knight", "knights", "rook", "rookKnight"];
export const HANDICAP_NAMES = { none: "不让", first: "让先", knight: "让单马", knights: "让双马", rook: "让单车", rookKnight: "让车马" };

/** 让子局的开局 FEN；giver 是让子的一方（RED / BLACK）。 */
export function handicapFen(kind, giver) {
  if (!kind || kind === "none") return START_FEN;
  const pos = new Position(START_FEN);
  // 「左手边」从让子方自己看：红方的左是 a 线那边，黑方的左是 i 线那边
  const r = giver === RED ? 0 : 9;
  const left = (f) => square(giver === RED ? f : 8 - f, r);
  const drop = [];
  if (kind === "first") pos.side = other(giver);
  if (kind === "knight") drop.push(left(1));
  if (kind === "knights") drop.push(left(1), left(7));
  if (kind === "rook") drop.push(left(0));
  if (kind === "rookKnight") drop.push(left(0), left(7));
  for (const s of drop) pos.cells[s] = 0;
  return pos.fen();
}

/** 结果的原因。 */
export const REASONS = {
  mate: "将死",
  stalemate: "困毙",
  resign: "认输",
  rule60: "60 回合没吃子",
  repetition: "三次重复",
  agreed: "双方同意",
  material: "双方都没有进攻的子",
};

/** 走完以后能被 mover 一方「捉」的对方的子（编号）：§1.3 的「捉」。 */
export function chasedBy(pos, mover) {
  const out = new Set();
  const buf = new Array(128);
  const n = pos.generate(buf, true, mover);
  const cells = pos.cells;
  for (let k = 0; k < n; k++) {
    const m = buf[k];
    const from = m & 127;
    const to = m >> 7;
    const a = pos.roleAt(from);
    if (a === KING) continue;
    const t = pos.roleAt(to);
    const victim = cells[to];
    if (t === KING || t === ADVISOR || t === BISHOP) continue;
    if (t === PAWN && ownSide(to, colorOf(victim))) continue;
    const id = pos.ids[to];
    if (out.has(id)) continue;
    // 吃了以后自己的将要安全（不然不算真能吃）
    const side = pos.side;
    pos.side = mover;
    const cap = pos.make(m);
    let ok = !pos.inCheck(mover);
    let protectedBack = false;
    if (ok) {
      const va = a === PAWN ? (ownSide(to, mover) ? 10 : 20) : ROUGH[a];
      const vt = t === PAWN ? 20 : ROUGH[t];
      if (va < vt) protectedBack = false;
      else protectedBack = recaptures(pos, to, colorOf(cap));
    }
    pos.unmake(m);
    pos.side = side;
    if (ok && !protectedBack) out.add(id);
  }
  return out;
}

/** color 一方能合法吃回 s 吗（判「有根」）。轮到 color 走（make 以后正好是）。 */
function recaptures(pos, s, color) {
  const buf = new Array(128);
  const n = pos.generate(buf, true, color);
  for (let k = 0; k < n; k++) {
    const m = buf[k];
    if (m >> 7 !== s) continue;
    pos.make(m);
    const ok = !pos.inCheck(color);
    pos.unmake(m);
    if (ok) return true;
  }
  return false;
}

/**
 * 一局：局面、着法、每一步的将 / 捉、重复局面、自然限着、结果。
 * opts：fen（开局局面，让子局用 handicapFen）。
 */
export class Game {
  constructor(opts = {}) {
    this.startFen = opts.fen ?? START_FEN;
    this.pos = new Position(this.startFen);
    // 游历的规则卡（Position.xr）
    if (opts.xr) this.pos.xr = opts.xr;
    /** 着法。 */
    this.moves = [];
    /** 每一步吃的子（0 没吃）。 */
    this.captures = [];
    /** 每一步：这一步将军了吗、这一步新捉了哪些子（编号）。 */
    this.checks = [];
    this.chases = [];
    /** 局面的键：keys[0] 是开局，keys[k] 是第 k 步以后。 */
    this.keys = [this.pos.key()];
    /** 每个局面离上一次吃子几步（FEN 的第 5 段可以给一个起始数）。 */
    this.quiet = [Math.max(0, Number(String(this.startFen).trim().split(/\s+/)[4]) || 0)];
    this.result = null;
    this.evaluate();
  }

  get turn() {
    return this.pos.side;
  }

  get over() {
    return !!this.result;
  }

  /** 这一步下了以后的局面是不是第三次出现、该怎么判（§1.3）：null 没事；{ban} 不许走；{draw} 判和。 */
  repetition(m) {
    const pos = this.pos;
    const mover = pos.side;
    pos.make(m);
    const key = pos.key();
    const seen = [];
    for (let k = this.keys.length - 1; k >= 0; k--) {
      if (this.keys[k] === key) seen.push(k);
      // 吃过子的局面回不来
      if (k > 0 && this.captures[k - 1]) break;
    }
    if (seen.length < 2) {
      pos.unmake(m);
      return null;
    }
    // 真的重复了才算这一步是将、捉还是闲（捉要算两遍「能吃什么」，平时不算）
    const check = pos.inCheck(other(mover));
    const after = chasedBy(pos, mover);
    pos.unmake(m);
    const before = chasedBy(pos, mover);
    const chase = [...after].filter((id) => !before.has(id));
    // 从前两次里早的那一次到现在这一圈：每一步是将、捉还是闲
    const start = seen[1];
    const n = this.moves.length;
    const steps = [];
    // 第 k 步（从 0 数）是谁下的：第 n 步（这个候选）是 mover，往前一步换一方
    for (let k = start; k < n; k++) steps.push({ by: (n - k) % 2 === 0 ? mover : other(mover), check: this.checks[k], chase: this.chases[k] });
    steps.push({ by: mover, check, chase });
    const mine = steps.filter((s) => s.by === mover);
    const theirs = steps.filter((s) => s.by !== mover);
    const allCheck = (list) => list.length > 0 && list.every((s) => s.check);
    const sameChase = (list) => {
      if (!list.length || list.some((s) => s.check)) return false;
      let common = new Set(list[0].chase);
      for (const s of list.slice(1)) common = new Set(s.chase.filter((id) => common.has(id)));
      return common.size > 0;
    };
    const idle = (list) => list.every((s) => !s.check && !s.chase.length);
    if (allCheck(mine) && !allCheck(theirs)) return { ban: "perpetualCheck" };
    if (sameChase(mine) && idle(theirs)) return { ban: "perpetualChase" };
    // 对方在长将 / 长捉：这一步不判和，等对方再走到时不许它走
    if (allCheck(theirs) && !allCheck(mine)) return null;
    if (sameChase(theirs) && idle(mine)) return null;
    return { draw: true };
  }

  /** 从 from 走到 to 为什么不行；能走回 null。 */
  whyNot(from, to) {
    const pos = this.pos;
    if (this.result) return { key: "over", text: WHY.over };
    const p = pos.cells[from];
    if (!p) return { key: "notYours", text: WHY.notYours };
    const color = colorOf(p);
    if (color !== pos.side) return { key: "notYourTurn", text: WHY.notYourTurn };
    const q = pos.cells[to];
    if (q && colorOf(q) === color) return { key: "own", text: WHY.own };
    const m = moveOf(from, to);
    // 带规则卡时先看这一方的走法里有没有这一步（放开的那几种走法 shapeReason 不知道）
    const shape = pos.xr ? xrShape(pos, from, to, m) : shapeReason(pos, from, to);
    if (shape) return { key: shape, text: sayFor(color, WHY[shape]) };
    const checked = pos.inCheck(color);
    pos.make(m);
    const facing = pos.kingsFacing();
    const bad = pos.inCheck(color);
    pos.unmake(m);
    if (bad) {
      if (facing) return { key: "facing", text: WHY.facing };
      return checked ? { key: "inCheck", text: WHY.inCheck } : { key: "check", text: WHY.check };
    }
    const rep = this.repetition(m);
    if (rep?.ban) return { key: rep.ban, text: WHY[rep.ban] };
    return null;
  }

  /** 这一方现在能走的（去掉长将长捉不许走的）。 */
  legalMoves() {
    if (this.result) return [];
    return this.pos.legalMoves().filter((m) => !this.repetition(m)?.ban);
  }

  /** 从 from 能走到的格子。 */
  targets(from) {
    return this.legalMoves()
      .filter((m) => fromOf(m) === from)
      .map(toOf);
  }

  /** 走一步；不合法回 false。 */
  play(m) {
    if (this.result) return false;
    if (this.whyNot(fromOf(m), toOf(m))) return false;
    const pos = this.pos;
    const mover = pos.side;
    const rep = this.repetition(m);
    const before = chasedBy(pos, mover);
    const cap = pos.make(m);
    const check = pos.inCheck(other(mover));
    const after = chasedBy(pos, mover);
    this.moves.push(m);
    this.captures.push(cap);
    this.checks.push(check);
    this.chases.push(check ? [] : [...after].filter((id) => !before.has(id)));
    this.keys.push(pos.key());
    this.quiet.push(cap ? 0 : this.quiet[this.quiet.length - 1] + 1);
    if (rep?.draw) this.result = { winner: null, reason: "repetition" };
    else this.evaluate();
    return true;
  }

  /** 退 n 步。 */
  undo(n = 1) {
    let k = 0;
    while (k < n && this.moves.length) {
      const m = this.moves.pop();
      this.captures.pop();
      this.checks.pop();
      this.chases.pop();
      this.keys.pop();
      this.quiet.pop();
      this.pos.unmake(m);
      k++;
    }
    this.result = null;
    this.evaluate();
    return k;
  }

  /** 认输 / 同意和（界面调）。 */
  resign(color) {
    if (!this.result) this.result = { winner: other(color), reason: "resign" };
  }

  agreeDraw() {
    if (!this.result) this.result = { winner: null, reason: "agreed" };
  }

  /** 离自然限着还几回合（60 回合没吃子和）。 */
  roundsToRule60() {
    return Math.max(0, Math.ceil((120 - this.quiet[this.quiet.length - 1]) / 2));
  }

  /** 看这一局完了没：将死、困毙、自然限着、无进攻子力。 */
  evaluate() {
    if (this.result) return this.result;
    const pos = this.pos;
    const legal = this.legalMoves();
    if (!legal.length) {
      this.result = { winner: other(pos.side), reason: pos.inCheck(pos.side) ? "mate" : "stalemate" };
      return this.result;
    }
    if (this.quiet[this.quiet.length - 1] >= 120) {
      this.result = { winner: null, reason: "rule60" };
      return this.result;
    }
    const attackers = (c) => {
      const n = pos.material(c);
      let hidden = 0;
      // 揭棋：暗子不知道是什么，都当能进攻
      for (let s = 0; s < 90; s++) if (pos.cells[s] & HIDDEN && colorOf(pos.cells[s]) === c) hidden++;
      return n[KNIGHT] + n[ROOK] + n[CANNON] + n[PAWN] + hidden;
    };
    if (!attackers(RED) && !attackers(BLACK)) this.result = { winner: null, reason: "material" };
    return this.result;
  }

  /** 第几回合（一回合 = 红一步 + 黑一步；从 1 起）。 */
  get round() {
    const blackFirst = new Position(this.startFen).side === BLACK;
    return Math.floor((this.moves.length + (blackFirst ? 1 : 0)) / 2) + 1;
  }
}

/** ICCS 着法 ↔ 字符串（h2e2）。 */
export function iccs(m) {
  const s = (x) => "abcdefghi"[fileOf(x)] + rankOf(x);
  return s(fromOf(m)) + s(toOf(m));
}

export function parseIccs(text) {
  const t = String(text).trim().toLowerCase();
  if (!/^[a-i][0-9]-?[a-i][0-9]$/.test(t)) return -1;
  const c = t.replace("-", "");
  return moveOf(square(c.charCodeAt(0) - 97, Number(c[1])), square(c.charCodeAt(2) - 97, Number(c[3])));
}
