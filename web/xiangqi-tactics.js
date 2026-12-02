// @ts-check
// 象棋里「准的」那几样（docs/xiangqi.md §2.4 的威胁表、推荐着的标签）：规则直接查出来的，不是估的。
// 攻击和有根没根、SEE（一格上换子换到底谁赚）、捉（和规则 §1.3 的「捉」同一个函数 chasedBy）、抽将、捉双、叫杀（对方空走一步
// 就能一步将死）、空头炮、一步将死的杀形（马后炮、重炮、闷宫、卧槽）、一步棋的标签。
// 不碰 DOM、不改传进来的局面（都在副本上算，或者走了马上退回）；页面和插件都用这一份（插件按自己的局面重算，不信页面给的标签）。

import { ADVISOR, CANNON, KING, KNIGHT, PAWN, ROOK, RED, chasedBy, colorOf, fileOf, ownSide, rankOf } from "./xiangqi-rules.js";

/** 子力（和引擎同一个尺度：车 900，兵 100、过了河 200）。 */
export const WORTH = [0, 0, 200, 200, 400, 900, 450, 100];
/** 「大子」：车马炮（算吃大子、白丢、捉双用）。 */
export const MAJOR = 400;

/** s 上那个子值多少（过了河的兵 200；将帅按 0 算，SEE 里不会被吃）。 */
export function worth(pos, s) {
  const p = pos.cells[s];
  if (!p) return 0;
  const t = pos.roleAt(s);
  if (t === PAWN) return ownSide(s, colorOf(p)) ? 100 : 200;
  return WORTH[t];
}

const buf = () => new Array(128);

/** by 一方合法吃到 s 的着法（自己的将安全的才算）。 */
export function capturesTo(pos, s, by) {
  const out = [];
  const b = buf();
  const n = pos.generate(b, true, by);
  const side = pos.side;
  pos.side = by;
  for (let k = 0; k < n; k++) if (b[k] >> 7 === s && pos.safe(b[k])) out.push(b[k]);
  pos.side = side;
  return out;
}

/** s 上的子（颜色 c）有根吗：要是对方的子站在这里，c 一方能合法吃回来。 */
export function guarded(pos, s) {
  const p = pos.cells[s];
  if (!p || pos.roleAt(s) === KING) return false;
  const c = colorOf(p);
  pos.cells[s] = p ^ 8;
  const ok = capturesTo(pos, s, c).length > 0;
  pos.cells[s] = p;
  return ok;
}

/**
 * SEE：轮到的一方走 m（吃子），双方在这一格上一直用最便宜的子换下去，各自随时能停：回走的一方净赚多少（分，可能是负的）。
 * 不吃子的着法回 0。
 */
export function see(pos, m) {
  const to = m >> 7;
  if (!pos.cells[to]) return 0;
  const p = pos.copy();
  const gain = [worth(p, to)];
  p.make(m);
  let side = p.side;
  for (let d = 1; d < 32; d++) {
    const list = capturesTo(p, to, side);
    if (!list.length) break;
    let best = list[0];
    for (const c of list) if (worth(p, c & 127) < worth(p, best & 127)) best = c;
    // 将去吃有根的子走不了（capturesTo 只给将安全的着法），不用另判
    gain.push(worth(p, to) - gain[d - 1]);
    p.side = side;
    p.make(best);
    side ^= 1;
  }
  for (let d = gain.length - 1; d > 0; d--) gain[d - 1] = -Math.max(-gain[d - 1], gain[d]);
  return gain[0];
}

/** 轮到的一方现在吃子最多能净赚多少（SEE 最大的一步，没有回 { gain: 0, move: -1 }）。 */
export function bestCapture(pos) {
  let out = { gain: 0, move: -1 };
  for (const m of pos.legalMoves(true)) {
    const g = see(pos, m);
    if (g > out.gain) out = { gain: g, move: m };
  }
  return out;
}

/** 轮到的一方一步能将死（或困毙）对方的着法；没有回 -1。 */
export function mateInOne(pos) {
  for (const m of pos.legalMoves()) {
    pos.make(m);
    const dead = pos.legalMoves().length === 0;
    pos.unmake(m);
    if (dead) return m;
  }
  return -1;
}

/** 叫杀：轮到的一方要是空走一步，对方一步就能将死。回对方那一步（-1 没有；被将军时不算，那是将军）。 */
export function mateThreat(pos) {
  if (pos.inCheck(pos.side)) return -1;
  pos.makeNull();
  // 空走以后自己的将要安全（对方的将被攻击就不是「空走」能到的局面）
  const m = pos.inCheck(pos.side ^ 1) ? -1 : mateInOne(pos);
  pos.unmakeNull();
  return m;
}

/** mover 一方现在捉着的对方的子（格子号）：§1.3 的「捉」。 */
export function chasedSquares(pos, mover) {
  const ids = chasedBy(pos, mover);
  const out = [];
  for (let s = 0; s < 90; s++) if (pos.cells[s] && colorOf(pos.cells[s]) !== mover && ids.has(pos.ids[s])) out.push(s);
  return out;
}

/** 走了 m 以后新捉的子（格子号；将军的那一步不算捉）。 */
export function newChases(pos, m) {
  const mover = pos.side;
  const before = new Set(chasedBy(pos, mover));
  pos.make(m);
  const out = pos.inCheck(pos.side) ? [] : chasedSquares(pos, mover).filter((s) => !before.has(pos.ids[s]));
  pos.unmake(m);
  return out;
}

/**
 * 抽将（一步将军，对方怎么解都丢子）：m 将军，对方每一种解法以后走的一方都能净赚 ≥ 300 分。
 * 回 { gain, target }（target：对方最好的解法以后被吃的那一格），不是回 null。将死不算（那是杀）。
 */
export function discoverGain(pos, m) {
  pos.make(m);
  let result = null;
  if (pos.inCheck(pos.side)) {
    const replies = pos.legalMoves();
    if (replies.length) {
      let worst = Infinity;
      let target = -1;
      for (const r of replies) {
        pos.make(r);
        const c = bestCapture(pos);
        pos.unmake(r);
        if (c.gain < worst) {
          worst = c.gain;
          target = c.move >= 0 ? c.move >> 7 : -1;
        }
        if (worst < 300) break;
      }
      if (worst >= 300) result = { gain: worst, target };
    }
  }
  pos.unmake(m);
  return result;
}

/** color 一方的炮在对方将的纵线上、中间一个子都没有：回炮的格子，没有回 -1。 */
export function emptyCannon(pos, color) {
  const k = pos.kings[color ^ 1];
  if (k < 0) return -1;
  const step = color === RED ? -9 : 9;
  for (let s = k + step; s >= 0 && s < 90; s += step) {
    const q = pos.cells[s];
    if (!q) continue;
    return colorOf(q) === color && pos.roleAt(s) === CANNON ? s : -1;
  }
  return -1;
}

/** 将死以后（pos 是被将死的那一方要走）：杀形（double 双将、doubleCannon 重炮、knightCannon 马后炮、smother 闷宫、trough 卧槽马；名字在插件拼），认不出回 null。只认几种形状对得上的。 */
export function mateShape(pos) {
  const side = pos.side;
  const k = pos.kings[side];
  const atk = side ^ 1;
  const checkers = [];
  for (let s = 0; s < 90; s++) {
    const p = pos.cells[s];
    if (!p || colorOf(p) !== atk) continue;
    if (capturesTo(pos, k, atk).some((m) => (m & 127) === s)) checkers.push(s);
  }
  if (checkers.length !== 1) return checkers.length === 2 ? "double" : null;
  const c = checkers[0];
  const role = pos.roleAt(c);
  if (role === CANNON) {
    const step = fileOf(c) === fileOf(k) ? (c < k ? 9 : -9) : c < k ? 1 : -1;
    let screen = -1;
    for (let s = c + step; s !== k; s += step) if (pos.cells[s]) screen = s;
    if (screen >= 0 && colorOf(pos.cells[screen]) === atk) {
      if (pos.roleAt(screen) === CANNON) return "doubleCannon";
      if (pos.roleAt(screen) === KNIGHT) return "knightCannon";
    }
    // 闷宫：将旁边九宫里的格子都被自己的士塞住
    const around = [k + 1, k - 1, k + 9, k - 9].filter((s) => s >= 0 && s < 90 && Math.abs(fileOf(s) - fileOf(k)) <= 1 && fileOf(s) >= 3 && fileOf(s) <= 5 && (side === RED ? rankOf(s) <= 2 : rankOf(s) >= 7));
    if (around.length && around.every((s) => pos.cells[s] && colorOf(pos.cells[s]) === side) && around.some((s) => pos.roleAt(s) === ADVISOR)) return "smother";
  }
  if (role === KNIGHT) {
    const r = rankOf(c);
    if ((fileOf(c) === 2 || fileOf(c) === 6) && r === (atk === RED ? 7 : 2)) return "trough";
  }
  return null;
}

/** 一步棋的标签（枚举，拼字在插件里）。 */
export const LABELS = [
  "mate", "check", "evade", "discover", "capture", "trade", "fork", "chase", "threat", "escape", "protect",
  "center", "rookOut", "knightOut", "cross", "quiet",
];

/**
 * m 是什么样的一步（pos 是走之前，轮到走的一方）：{ labels, captured（兵种）, targets（捉的、抽的、保的格子，走了以后的格子号）, shape（杀形）}。
 * 标签按要紧的在前；最多五个。
 */
export function describeMove(pos, m) {
  const from = m & 127;
  const to = m >> 7;
  const mover = pos.side;
  const role = pos.roleAt(from);
  const capRole = pos.cells[to] ? pos.roleAt(to) : 0;
  const labels = [];
  const targets = [];
  let shape = null;
  const wasChecked = pos.inCheck(mover);
  const chasedBefore = new Set(chasedBy(pos, /** @type {import("./xiangqi-rules.js").Color} */ (mover ^ 1)));
  const myChasedBefore = chasedSquares(pos, mover ^ 1);
  const seeGain = capRole ? see(pos, m) : 0;
  const disc = discoverGain(pos, m);
  const chases = newChases(pos, m);
  pos.make(m);
  const check = pos.inCheck(pos.side);
  const replies = pos.legalMoves().length;
  if (!replies) {
    labels.push("mate");
    shape = check ? mateShape(pos) : null;
  }
  const threat = !replies || check ? -1 : mateThreat(pos);
  const chasedAfter = new Set(chasedBy(pos, /** @type {import("./xiangqi-rules.js").Color} */ (mover ^ 1)));
  const movedId = pos.ids[to];
  pos.unmake(m);
  if (check && replies) labels.push("check");
  if (wasChecked) labels.push("evade");
  if (disc) {
    labels.push("discover");
    if (disc.target >= 0) targets.push(disc.target);
  }
  if (capRole) labels.push(seeGain <= 0 && capRole !== PAWN && capRole === role ? "trade" : "capture");
  if (chases.length >= 2) labels.push("fork");
  else if (chases.length === 1) labels.push("chase");
  targets.push(...chases);
  if (threat >= 0) labels.push("threat");
  // 跑：走的这个子刚才被捉着，走了以后不被捉了；保：自己别的被捉的子现在不被捉了
  if (chasedBefore.has(pos.ids[from]) && !chasedAfter.has(movedId)) labels.push("escape");
  const saved = myChasedBefore.filter((s) => s !== from && !chasedAfter.has(pos.ids[s]));
  if (saved.length && !capRole) {
    labels.push("protect");
    targets.push(...saved);
  }
  const home = mover === RED ? 0 : 9;
  if (role === CANNON && fileOf(to) === 4 && fileOf(from) !== 4 && !capRole && ownSide(to, mover)) labels.push("center");
  if (role === ROOK && rankOf(from) === home && rankOf(to) !== home) labels.push("rookOut");
  if (role === KNIGHT && rankOf(from) === home) labels.push("knightOut");
  if ((role === PAWN || role === KNIGHT || role === ROOK || role === CANNON) && ownSide(from, mover) && !ownSide(to, mover)) labels.push("cross");
  if (!labels.length) labels.push("quiet");
  return { labels: labels.slice(0, 5), captured: capRole, targets: [...new Set(targets)].slice(0, 4), shape, see: seeGain };
}

/**
 * 一个局面上的威胁（准的）：轮到的一方被将军、对方叫杀、对方捉着的子、对方下一步能抽将 / 捉双、空头炮。
 * 回一张表，每条 { kind, by（0 红 1 黑）, at（相关的格子）, move?（那一步）}。最多 12 条。
 */
export function threatsOf(pos) {
  const side = pos.side;
  const foe = side ^ 1;
  const out = [];
  if (pos.inCheck(side)) out.push({ kind: "check", by: foe, at: [pos.kings[side]] });
  else {
    const mt = mateThreat(pos);
    if (mt >= 0) out.push({ kind: "mateThreat", by: foe, at: [mt & 127, mt >> 7], move: mt });
  }
  // 对方捉着的子（对方刚走完：它的「捉」现在就在）
  const chased = chasedSquares(pos, foe);
  for (const s of chased.slice(0, 4)) out.push({ kind: "chase", by: foe, at: [s] });
  // 轮到的一方能捉的、能抽将的（她的机会、你的机会都要）
  for (const color of [side, foe]) {
    const ec = emptyCannon(pos, color);
    if (ec >= 0) out.push({ kind: "emptyCannon", by: color, at: [ec, pos.kings[color ^ 1]] });
  }
  if (!pos.inCheck(side)) {
    // 对方下一步的抽将、捉双：让对方「多走一步」看
    pos.makeNull();
    if (!pos.inCheck(side)) {
      const more = sharpMoves(pos);
      for (const t of more) out.push({ ...t, by: foe });
    }
    pos.unmakeNull();
  }
  for (const t of sharpMoves(pos)) out.push({ ...t, by: side });
  return out.slice(0, 12);
}

/** 轮到的一方一步就能抽将、捉双的着法（最多各两个）。 */
function sharpMoves(pos) {
  const out = [];
  let disc = 0;
  let fork = 0;
  for (const m of pos.legalMoves()) {
    if (disc < 2) {
      const d = discoverGain(pos, m);
      if (d) {
        disc++;
        out.push({ kind: "discover", at: [m & 127, m >> 7, ...(d.target >= 0 ? [d.target] : [])], move: m });
        continue;
      }
    }
    if (fork < 2 && !pos.cells[m >> 7]) {
      const c = newChases(pos, m);
      if (c.length >= 2 && c.every((s) => worth(pos, s) >= MAJOR)) {
        fork++;
        out.push({ kind: "fork", at: [m & 127, m >> 7, ...c.slice(0, 2)], move: m });
      }
    }
  }
  return out;
}
