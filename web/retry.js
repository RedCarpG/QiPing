// @ts-check
// 再想一手（docs/board-games/gufeng-refs.md §9.1 第一步，照 lichess 的 Learn from your mistakes）：复盘停到你的大错那一手，
// 先不摆「该走的」，棋盘退回你下之前，让你自己再找一次；找对了她点头，两次没找对再摆正解。
// 这里只有判定（纯函数，不碰 DOM、不用钟）：用的是复盘那份分析（走之前那个局面的候选和分）和「该走的」同一条线，
// 所以「找对了」就是你这一手也够得上复盘会摆出来的那几个推荐点。页面那一半在 main.js「再想一手」一节。

import { toPct as gmPct } from "./gomoku-analysis.js";

/**
 * 几次、多近算找对：
 * - tries：一手最多试几次（lichess 不限次数；这里两次没找对就摆正解，免得乱点碰上）。
 * - near：和最好的一手差多少以内算找对。五子棋是局势分的点，用推荐点的线（gomoku-analysis.js 的 suggest，within 10）；
 *   象棋是分，用推荐着的线（xiangqi-analysis.js 的 NEAR 60，也是「亏了」那一档 LOSS.slack 的下沿）。
 */
export const RETRY = { tries: 2, near: { gomoku: 10, xiangqi: 60 } };

/**
 * 这个转折点出不出「再想一手」：只出你的大错（和复盘标的同一份转折点，错数对得上）；
 * 象棋开局库里的着不出（免得把定式标成错）。
 */
export function retryable({ kind, by = "you", book = false }) {
  return kind === "bad" && by === "you" && !book;
}

const clampCp = (v) => Math.max(-2500, Math.min(2500, v));
const XQ_WON = 1000;

/**
 * 判你再下的那一手。
 * - game：「gomoku」「xiangqi」。
 * - before：走之前那个局面的分析（下的那一方看）。五子棋 { score, ranked: [{ i, score }] }（搜索分）；象棋 raw { score, mate, best: [{ move, score }] }。
 * - move：你这次下的（五子棋格子号、象棋 ICCS 整数）；original：你原来那一手（再下一样的不算）。
 * - win：这一手直接赢了（连五、将死）。
 * - after：这一手不在候选单子里时，走了以后那个局面的分析（对方看；五子棋 { score }、象棋 raw）。
 * 回 { found: true | false | null（要先算 after）, loss（和最好的一手差多少，五子棋点、象棋分；算不出 null）}。
 */
/** @param {{ game: string, before?: any, move: number, original?: number | null, win?: boolean, after?: any }} opts */
export function retryVerdict({ game, before, move, original = null, win = false, after = null }) {
  if (move === original) return { found: false, loss: null, same: true };
  if (win) return { found: true, loss: 0 };
  const near = RETRY.near[game === "xiangqi" ? "xiangqi" : "gomoku"];
  if (game === "xiangqi") {
    const list = before?.best ?? [];
    const top = list[0]?.score ?? before?.score;
    if (top === undefined || top === null) return { found: null, loss: null };
    const listed = list.find((e) => e.move === move);
    const mine = listed ? listed.score : after ? -after.score : null;
    if (mine === null) return { found: null, loss: null };
    const mateBefore = before.mate ?? 0;
    const mateAfter = after ? -(after.mate ?? 0) : 0;
    let loss;
    if (mateBefore > 0 && mateAfter > 0) loss = 0;
    else if (mateBefore > 0) loss = Math.max(0, XQ_WON - clampCp(mine));
    else loss = Math.max(0, clampCp(top) - clampCp(mine));
    return { found: loss < near, loss };
  }
  const ranked = before?.ranked ?? [];
  const top = ranked.length ? gmPct(ranked[0].score) : before ? gmPct(before.score) : null;
  if (top === null) return { found: null, loss: null };
  const hit = ranked.find((r) => r.i === move);
  const mine = hit ? gmPct(hit.score) : after ? -gmPct(after.score) : null;
  if (mine === null) return { found: null, loss: null };
  const loss = Math.max(0, top - mine);
  return { found: loss < near, loss };
}

/**
 * 试过以后这一手到哪一步：「ask」还在想（还能试）、「found」找对了、「missed」试满了没找对（摆正解）。
 * tries：[{ found }]，按先后。
 */
export function retryState(tries) {
  if (tries.some((t) => t.found)) return "found";
  return tries.length >= RETRY.tries ? "missed" : "ask";
}
