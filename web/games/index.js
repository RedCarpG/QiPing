// @ts-check
// 棋种登记（docs/shared-layer-plan.md §3）：一种棋一份（web/games/<棋种>/index.js），这里按签上的先后排好。
// 页面（main.js、kinds.js）按棋种分的地方查这张表，不再写 kind === "…"；加一种棋就是在这里多登记一份。

import gomoku from "./gomoku/index.js";
import go from "./go/index.js";
import xiangqi from "./xiangqi/index.js";

/** 签上的先后（Alt+1/2/3）。 */
export const GAMES = [gomoku, go, xiangqi];
/** 棋种 id → 登记。 */
export const GAME = Object.fromEntries(GAMES.map((g) => [g.id, g]));
export const KINDS = GAMES.map((g) => g.id);
/** 这种棋的登记；不认得的（旧存档没写 game）当五子棋。 */
export const gameEntry = (k) => GAME[k] ?? gomoku;

/**
 * 登记一种棋（排在签的最后）。现在的三种在上面直接写好了；这个给以后加的棋和契约测试的假棋种用。
 * kinds.js 的 KIND_CHAR、KIND_NAME、SIDE_NAME 是一开始照表生的，登记得比它们早才算进去。
 */
export function registerGame(g) {
  if (GAME[g.id]) throw new Error(`棋种 ${g.id} 已经登记过了`);
  GAMES.push(g);
  GAME[g.id] = g;
  KINDS.push(g.id);
  return g;
}
