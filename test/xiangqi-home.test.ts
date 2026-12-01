// 象棋再来一局归位（web/feel-hand.js 的 homeMoves）：新局每一颗子从上一盘的哪一格来。
import { describe, expect, it } from "vitest";
import { homeMoves } from "../web/feel-hand.js";

describe("象棋归位：新局的子从哪来", () => {
  it("同一种子配离得近的；原地没动的不算；被吃掉的从棋盒来（from 是 null）", () => {
    // 一行 9 格当棋盘：7 是兵，5 是车
    const before = [5, 0, 0, 0, 7, 0, 0, 0, 0];
    const after = [5, 0, 7, 0, 0, 0, 7, 0, 5];
    const m = homeMoves(before, after);
    expect(m).toEqual([
      { to: 2, from: 4, p: 7 },
      { to: 6, from: null, p: 7 },
      { to: 8, from: null, p: 5 },
    ]);
  });
  it("一模一样的局面没有要动的", () => {
    expect(homeMoves([1, 0, 9], [1, 0, 9])).toEqual([]);
  });
});
