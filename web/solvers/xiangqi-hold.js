// @ts-check
// 象棋的守题（docs/board-games/journey-design.md §4.2「守」、§4.3「象棋（R3）」）：从一个残局开始，你守 N 个回合不被杀。
// 「证」分两半（§4.3「深搜 + 子力判和」那一条的做法）：
//   · 精确：exact 个回合以内攻方没有强制杀（全宽搜索，solvers/xiangqi.js 的 lostWithin）；
//   · 引擎：她的引擎当守方（固定 4 层）、她的引擎当攻方（固定 5 层）从题面下 N 个回合，守方没被杀（假的钟、清过置换表，同一份代码每次一样）。
// 另外算「第一步有几成会很快被杀」（lose：走完以后攻方连将 3 步内能杀的那几步占几成），守题要有意思就得有走错的地方。
// 生成脚本（bench/gen-xq-puzzles.mjs）、全量复查（bench/check-xq-puzzles.mjs）、单测抽查都用这一份。不碰 DOM。

import { Game, RED } from "../xiangqi-rules.js";
import { Search, clearTable } from "../xiangqi-engine.js";
import { XqSolver, lostWithin, positionOf } from "./xiangqi.js";

/** 引擎守、攻各看几层。 */
export const HOLD_DEPTH = { def: 4, att: 5 };
/** 「很快被杀」：走完以后攻方连将几步内能杀。 */
export const QUICK = 3;

/** 第一步里有几成会很快被杀（0–1，两位小数）；没有合法着回 1。 */
export function loseShare(fen, xr = null) {
  const pos = positionOf({ fen }, xr);
  const s = new XqSolver(pos, { nodeLimit: 100_000 });
  const moves = s.legal(0);
  if (!moves.length) return 1;
  let bad = 0;
  for (const m of moves) {
    pos.make(m);
    const s2 = new XqSolver(pos, { nodeLimit: 60_000 });
    const d = s2.run(s2.dist(QUICK));
    pos.unmake(m);
    if (d !== Infinity) bad++;
  }
  return Math.round((bad / moves.length) * 100) / 100;
}

/** 引擎守 rounds 个回合：回 true 守住了（没被杀）。 */
export function engineHolds(fen, rounds, xr = null) {
  clearTable();
  let t = 0;
  const now = () => (t += 1);
  const g = new Game({ fen, xr });
  for (let k = 0; k < rounds * 2 && !g.over; k++) {
    const depth = g.pos.side === RED ? HOLD_DEPTH.def : HOLD_DEPTH.att;
    const s = new Search(g, "hard", { now, budgetMs: 1e12, maxDepth: depth, rng: () => 0.5, book: false });
    const m = s.run()?.move ?? -1;
    if (m < 0) break;
    g.play(m);
  }
  return !(g.over && g.result?.winner !== RED && g.result?.winner !== null);
}

/** 复查一道守题：精确那一半、引擎那一半、lose 还对得上。回 { ok, why? }。 */
export function checkHold(p, { nodeLimit = 600_000 } = {}) {
  if (!/ w /.test(p.fen)) return { ok: false, why: "轮到的不是红" };
  const lw = lostWithin(p.fen, p.exact, { nodeLimit });
  if (lw === undefined) return { ok: false, why: "精确那一半算不清" };
  if (lw) return { ok: false, why: `${p.exact} 回合内有强制杀` };
  if (!engineHolds(p.fen, p.n)) return { ok: false, why: `引擎守不住 ${p.n} 回合` };
  const share = loseShare(p.fen);
  if (Math.abs(share - p.lose) > 0.011) return { ok: false, why: `lose 是 ${share}，不是 ${p.lose}` };
  return { ok: true };
}
