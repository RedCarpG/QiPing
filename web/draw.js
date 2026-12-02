// @ts-check
// 求和：你提和，她照局面答。三种棋一个规矩，局面一律用「她那边的形势」（−100…100，各棋分析的 toPct 那一套）：
// 她明显占优（≥ DRAW_EDGE）不接，均势、劣势接。还没算出局面的当均势。象棋的求和（xiangqi-play.js，以前前 10 回合不和、
// 均势要过 20 回合才和）也改用这个。main.js、go-play.js、xiangqi-play.js 用它，test/draw.test.ts 测它。

/** 她那边形势到这么多算明显占优（象棋以前就是这个数，约多一个马炮）。 */
export const DRAW_EDGE = 25;

/** 她怎么答：yes 接（记和棋）、no 不接（她说一句，接着下）。her：她那边的形势，null 是还没算出来。 */
export function drawAnswer(her) {
  return typeof her === "number" && Number.isFinite(her) && her >= DRAW_EDGE ? "no" : "yes";
}
