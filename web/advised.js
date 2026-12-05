// @ts-check
// 指点里这个局面上她点给你的那几步（要提示、拦下来问「为什么？」时标的 1、2）。
// 拦不拦（「确定吗？」）用的是另一次更深的搜索、围棋是规则查的战术错，会和提示打架：她自己点的那一步不再问。
// 棋盘上的标记收掉了（收回）也还算数，到这个局面走掉为止。

export function createAdvised() {
  /** @type {{ game: object, key: string, moves: Set<number> } | null} */
  let at = null;
  /** @param {{ moves: ArrayLike<unknown> }} game */
  const keyOf = (game) => Array.from(game.moves).join(",");
  /** @param {{ moves: ArrayLike<unknown> }} game */
  const here = (game) => (at && at.game === game && at.key === keyOf(game) ? at : null);
  return {
    /** @param {{ moves: ArrayLike<unknown> }} game @param {number[]} list */
    add(game, list) {
      const cur = here(game) ?? (at = { game, key: keyOf(game), moves: new Set() });
      for (const m of list) cur.moves.add(m);
    },
    /** @param {{ moves: ArrayLike<unknown> }} game @param {number} move */
    has: (game, move) => !!here(game)?.moves.has(move),
  };
}
