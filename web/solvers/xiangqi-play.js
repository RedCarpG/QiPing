// @ts-check
// 象棋游历「局」的局面（docs/board-games/journey-design.md §4.2「从中局某个局面接着下赢」）：你（红）占优、先走。
// 「证」：她的引擎（4 层）估值红占 PLAY_EV 以内的优势；双方 5 步内都没有现成的连将杀（不然就是一道题）；
// 你的引擎（4 层）对她的引擎（3 层）PLAY_LIMIT 步以内赢得下来（假的钟、清过置换表，同一份代码每次一样）。
// 生成（bench/gen-xq-puzzles.mjs）、全量复查（bench/check-xq-puzzles.mjs）、单测抽查都用这一份。不碰 DOM。

import { Game, Position, RED } from "../xiangqi-rules.js";
import { Search, clearTable } from "../xiangqi-engine.js";
import { XqSolver } from "./xiangqi.js";

export const PLAY_EV = [250, 1200];
export const PLAY_LIMIT = 30;

const fake = () => {
  let t = 0;
  return () => (t += 1);
};

/** 黑攻的局面翻成红攻：横线上下翻、红黑对换。 */
export function flipFen(fen) {
  const [board, side] = fen.split(" ");
  const rows = board.split("/").reverse().map((row) => row.replace(/[a-z]/gi, (c) => (c === c.toUpperCase() ? c.toLowerCase() : c.toUpperCase())));
  return `${rows.join("/")} ${side === "w" ? "b" : "w"} - - 0 1`;
}

/** 最短连将杀（≤ 5），没有回 Infinity。 */
export function checksDist(fen, nodeLimit = 60_000) {
  const s = new XqSolver(new Position(fen), { nodeLimit });
  return s.run(s.dist(5)) ?? Infinity;
}

/** 她的引擎（4 层）看红占多少分。 */
export function evalRed(fen) {
  clearTable();
  return new Search({ fen }, "hard", { now: fake(), budgetMs: 1e12, maxDepth: 4, rng: () => 0.5, book: false }).run()?.score ?? 0;
}

/** 你的引擎（红，4 层）对她的引擎（黑，3 层）从这个局面下 limit 步，红赢了吗。 */
export function redWins(fen, limit = PLAY_LIMIT) {
  clearTable();
  const now = fake();
  const g = new Game({ fen });
  for (let k = 0; k < limit * 2 && !g.over; k++) {
    const m = new Search(g, "hard", { now, budgetMs: 1e12, maxDepth: g.pos.side === RED ? 4 : 3, rng: () => 0.5, book: false }).run()?.move ?? -1;
    if (m < 0) break;
    g.play(m);
  }
  return g.over && g.result?.winner === RED;
}

/** 难度：占优越少越难。 */
export const playLevel = (ev) => (ev >= 900 ? 1 : ev >= 650 ? 2 : ev >= 480 ? 3 : ev >= 350 ? 4 : 5);

/** 复查一道「局」。回 { ok, why? }。 */
export function checkPlay(p) {
  if (!/ w /.test(p.fen)) return { ok: false, why: "轮到的不是红" };
  if (checksDist(p.fen) <= 5) return { ok: false, why: "红有现成的杀" };
  if (checksDist(flipFen(p.fen)) <= 5) return { ok: false, why: "黑有现成的杀" };
  const ev = evalRed(p.fen);
  if (ev !== p.ev) return { ok: false, why: `估值是 ${ev}，不是 ${p.ev}` };
  if (ev < PLAY_EV[0] || ev > PLAY_EV[1]) return { ok: false, why: `估值 ${ev} 不对` };
  if (playLevel(ev) !== p.level) return { ok: false, why: "难度对不上" };
  if (!redWins(p.fen)) return { ok: false, why: `${PLAY_LIMIT} 步内赢不下来` };
  return { ok: true };
}
