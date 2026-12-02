// @ts-check
// 围棋里「准的」那几样（docs/go.md §2.2 战术读）：一块棋几口气、被叫吃、征子读到底、Benson 无条件活。
// 不是估的（和模拟不一样），给自带引擎当先验、判死子时把肯定活的钉成活、以后给她说话用。不碰 DOM。

import { BLACK, EDGE, EMPTY, WHITE } from "./go-rules.js";

/** 一块棋（内部下标 p 所在的那块）：子、气。 */
export function groupAt(b, p) {
  const h = b.head[p];
  const libs = [];
  b.liberties(h, 999, libs);
  return { head: h, color: b.c[p], stones: b.stones(h), libs };
}

/** 棋盘上每一块棋（内部下标的块头），color 给了只要那一方的。 */
export function groups(b, color = 0) {
  const out = [];
  const seen = new Set();
  for (let p = 0; p < b.len; p++) {
    const c = b.c[p];
    if ((c !== BLACK && c !== WHITE) || (color && c !== color)) continue;
    const h = b.head[p];
    if (seen.has(h)) continue;
    seen.add(h);
    out.push(h);
  }
  return out;
}

/**
 * 征子：块 h（被叫吃了、轮到它那一方下）跑得掉吗？回 true 是跑不掉（被征吃）。
 * 逃的那一方：先看能不能提掉旁边叫吃着它的子（能就算跑掉了）；再长出去，长出来 ≥ 3 口气算跑掉，2 口气时攻的一方两头都试着叫吃。
 */
export function ladderCaptured(b, h, depth = 0) {
  const color = b.c[h];
  const attacker = 3 - color;
  const libs = [];
  if (b.liberties(h, 2, libs) >= 2) return false;
  if (depth > 120) return false;
  // 旁边对方的块只剩一口气：提掉它就跑出来了（征子里常见的「征子被引征」也在这里）
  for (const s of b.stones(h))
    for (const d of b.dirs) {
      const q = s + d;
      if (b.c[q] === attacker && b.liberties(b.head[q], 2) === 1) return false;
    }
  const L = libs[0];
  if (!b.legal(L, color)) return true;
  const t = b.clone();
  t.play(L, color);
  const h2 = t.head[L];
  const out = [];
  const n = t.liberties(h2, 3, out);
  if (n >= 3) return false;
  if (n <= 1) return true;
  for (const A of out) {
    if (!t.legal(A, attacker)) continue;
    const u = t.clone();
    u.play(A, attacker);
    if (u.c[L] !== color) return true; // 攻的这一手把它提了
    const hh = u.head[L];
    // 攻的这一子自己被叫吃时，下一层先看「能不能提掉旁边叫吃着它的子」，提得掉就算跑出来
    if (u.liberties(hh, 2) === 1 && ladderCaptured(u, hh, depth + 1)) return true;
  }
  return false;
}

/**
 * 能征吃对方这块两口气的棋吗：回叫吃的那一点（内部下标），不能回 0。
 * attacker 先叫吃（两口气里的一口），对方逃（ladderCaptured 读到底）。
 */
export function ladderAttack(b, h) {
  const color = b.c[h];
  const attacker = 3 - color;
  const libs = [];
  if (b.liberties(h, 3, libs) !== 2) return 0;
  for (const A of libs) {
    if (!b.legal(A, attacker)) continue;
    const t = b.clone();
    t.play(A, attacker);
    if (t.c[h] !== color) return A;
    // 自己下在对方嘴里、马上被提：不算
    if (t.liberties(t.head[A], 2) < 2) continue;
    if (ladderCaptured(t, t.head[h])) return A;
  }
  return 0;
}

/**
 * Benson 算法：color 这一方无条件活的块（对方怎么下、自己一直停一手都提不掉）。回块头的集合（内部下标）。
 * 区域 = 不是 color 的子连成的一片（空点和对方的子）；一片区域里所有的空点都是块 X 的气，这片就是 X 的「要害区」。
 * 反复：要害区不到两片的块去掉；挨着被去掉的块的区域也去掉。剩下的块就是无条件活。
 */
export function bensonAlive(b, color) {
  const chains = groups(b, color);
  const regionOf = new Int32Array(b.len).fill(-1);
  /** @type {{ points: number[], empties: number[], chains: Set<number> }[]} */
  const regions = [];
  for (let p = 0; p < b.len; p++) {
    const c = b.c[p];
    if (c === EDGE || c === color || regionOf[p] >= 0) continue;
    /** @type {{ points: number[], empties: number[], chains: Set<number> }} */
    const r = { points: [], empties: [], chains: new Set() };
    const id = regions.length;
    regions.push(r);
    const stack = [p];
    regionOf[p] = id;
    while (stack.length) {
      const q = /** @type {number} */ (stack.pop());
      r.points.push(q);
      if (b.c[q] === EMPTY) r.empties.push(q);
      for (const d of b.dirs) {
        const s = q + d;
        const cs = b.c[s];
        if (cs === EDGE) continue;
        if (cs === color) r.chains.add(b.head[s]);
        else if (regionOf[s] < 0) {
          regionOf[s] = id;
          stack.push(s);
        }
      }
    }
  }
  // 区域 r 对块 h 是不是要害区：r 里每个空点都挨着 h
  const vital = (r, h) =>
    r.empties.every((q) => {
      for (const d of b.dirs) if (b.c[q + d] === color && b.head[q + d] === h) return true;
      return false;
    });
  let alive = new Set(chains);
  let live = new Set(regions.map((_, k) => k));
  for (;;) {
    let changed = false;
    for (const h of [...alive]) {
      let n = 0;
      for (const k of live) if (regions[k].chains.has(h) && vital(regions[k], h)) n++;
      if (n < 2) {
        alive.delete(h);
        changed = true;
      }
    }
    for (const k of [...live]) {
      for (const h of regions[k].chains)
        if (!alive.has(h)) {
          live.delete(k);
          changed = true;
          break;
        }
    }
    if (!changed) break;
  }
  return alive;
}

/** 被叫吃（只剩一口气）的块头，color 给了只要那一方的。 */
export function inAtari(b, color = 0) {
  return groups(b, color).filter((h) => b.liberties(h, 2) === 1);
}
