// @ts-check
// 连珠禁手（只管黑棋）：三三、四四、长连。白棋不受限。
// 黑下在某点正好连成五个就赢，哪怕同时成了别的禁手形（先算赢）。
// 四：再下一个子能正好成五（同一条线上两组不同的四也算两个，比如 x.xxx.x、xx.xx.xx）；活四（.xxxx.）算一个。
// 三：再下一个子能成活四（两头都能正好成五），而且下的那一点自己不是禁手（往下递归，有层数上限）。
// 只看过这一手的四和三；这一手以前就有的不算。不碰 DOM，搜索里每个候选点都会问，先用便宜的办法筛掉大多数。

import { BLACK, DIRS, EMPTY, SIZE, inside } from "./gomoku-rules.js";

export const FORBID_NAME = { long: "长连", "44": "四四", "33": "三三" };

/** 三三往下查「成活四的那一点是不是禁手」最多几层；再深就当不是禁手。 */
const MAX_DEPTH = 6;

/**
 * 黑下在空格 i 是不是禁手：null 不是，"long" 长连，"44" 四四，"33" 三三。不改 cells（要细查时复制一份）。
 * i 不是空格时回 null。
 */
export function forbidden(cells, i) {
  if (cells[i] !== EMPTY || !maybe(cells, i)) return null;
  const x = i % SIZE;
  return check(Int8Array.from(cells), x, (i - x) / SIZE, 0);
}

/** 盘上黑下了是禁手的空格（只看附近有黑子的格子，远处的很快跳过）。 */
export function forbiddenPoints(cells) {
  const out = [];
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (cells[i] !== EMPTY || !maybe(cells, i)) continue;
    const x = i % SIZE;
    if (check(Int8Array.from(cells), x, (i - x) / SIZE, 0)) out.push(i);
  }
  return out;
}

/**
 * 便宜的筛：每个方向往两边各看 5 格数黑子（碰到白子、出界停）。
 * 三三要两个方向各有 ≥2 个；四四两个方向各 ≥3；同一条线的四四 ≥4、长连 ≥5。都不够就不可能是禁手。
 */
function maybe(cells, i) {
  const x = i % SIZE;
  const y = (i - x) / SIZE;
  let two = 0;
  for (const [dx, dy] of DIRS) {
    let n = 0;
    for (const s of [1, -1]) {
      for (let k = 1; k <= 5; k++) {
        const cx = x + dx * k * s;
        const cy = y + dy * k * s;
        if (!inside(cx, cy)) break;
        const v = cells[cy * SIZE + cx];
        if (v === BLACK) n++;
        else if (v !== EMPTY) break;
      }
    }
    if (n >= 4) return true;
    if (n >= 2 && ++two >= 2) return true;
  }
  return false;
}

/** 在 c 上黑下 (x, y) 判一次（c 会临时改、判完还原）。 */
function check(c, x, y, depth) {
  const p = y * SIZE + x;
  c[p] = BLACK;
  const r = judge(c, x, y, depth);
  c[p] = EMPTY;
  return r;
}

function judge(c, x, y, depth) {
  // 正好五个就赢；有一个方向长出六个以上（而且没有正好五个的方向）是长连
  let long = false;
  for (const [dx, dy] of DIRS) {
    const n = span(c, x, y, dx, dy, -1) + span(c, x, y, dx, dy, 1) + 1;
    if (n === 5) return null;
    if (n > 5) long = true;
  }
  if (long) return "long";
  const four = [0, 0, 0, 0];
  let fours = 0;
  for (let d = 0; d < 4; d++) fours += four[d] = fourKeys(c, x, y, d).size;
  if (fours >= 2) return "44";
  let threes = 0;
  for (let d = 0; d < 4; d++) if (!four[d] && realThree(c, x, y, d, depth) && ++threes >= 2) return "33";
  return null;
}

/** 从 (x, y) 往 sgn 那边连着几个黑子（不算自己）。 */
function span(c, x, y, dx, dy, sgn) {
  let n = 0;
  let cx = x + dx * sgn;
  let cy = y + dy * sgn;
  while (inside(cx, cy) && c[cy * SIZE + cx] === BLACK) {
    n++;
    cx += dx * sgn;
    cy += dy * sgn;
  }
  return n;
}

/**
 * 过 (x, y)（已经是黑子）沿方向 d 的四：再下哪一点能正好成五（五个里有 (x, y)）。
 * 回 Map：四的那四个子（按离 (x, y) 的格数编成位）→ 有几个成五点。活四的两个成五点是同一组子，算一个四。
 */
function fourKeys(c, x, y, d) {
  const [dx, dy] = DIRS[d];
  const keys = new Map();
  for (let s = -4; s <= 4; s++) {
    if (!s) continue;
    const qx = x + dx * s;
    const qy = y + dy * s;
    if (!inside(qx, qy)) continue;
    const q = qy * SIZE + qx;
    if (c[q] !== EMPTY) continue;
    c[q] = BLACK;
    const a = span(c, x, y, dx, dy, -1);
    const b = span(c, x, y, dx, dy, 1);
    c[q] = EMPTY;
    if (a + b + 1 !== 5) continue;
    let key = 0;
    for (let k = -a; k <= b; k++) if (k !== s) key |= 1 << (k + 5);
    keys.set(key, (keys.get(key) ?? 0) + 1);
  }
  return keys;
}

/** 方向 d 上过 (x, y) 的是不是真的活三：有一点下了成活四（同一组子两个成五点），而且那一点不是禁手。 */
function realThree(c, x, y, d, depth) {
  const [dx, dy] = DIRS[d];
  for (let s = -3; s <= 3; s++) {
    if (!s) continue;
    const qx = x + dx * s;
    const qy = y + dy * s;
    if (!inside(qx, qy)) continue;
    const q = qy * SIZE + qx;
    if (c[q] !== EMPTY) continue;
    c[q] = BLACK;
    let straight = false;
    for (const n of fourKeys(c, x, y, d).values()) if (n >= 2) straight = true;
    c[q] = EMPTY;
    if (!straight) continue;
    if (depth + 1 > MAX_DEPTH || check(c, qx, qy, depth + 1) === null) return true;
  }
  return false;
}
