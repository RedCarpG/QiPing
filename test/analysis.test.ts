// 算法多算的那几样（docs/minigames-ai.md §3.2）：局势分、威胁、分差、推荐点和标签、指导里她怎么让。
// §3.1 那个局面（第 9 手 F8 没挡白棋的活三）：下了以后 −100（她必胜）、差 100 以上，推荐 J9。
// 设计里的数（下之前 +36、差 136、其次 F9）是按 tanh(分 / 20000) 算的；插件用 60000（gomoku-analysis.js 的 SCALE 写了为什么），下之前是 +2。
import { describe, expect, it } from "vitest";
import { analyze, buildPly, guidePick, moveLabel, reviewMove, suggest, threats, toPct } from "../web/gomoku-analysis.js";
import { BLACK, WHITE, fiveThrough } from "../web/gomoku-rules.js";
import { forbidden } from "../web/renju.js";
import { GAME, analyses, at, boardFrom, cell, cellsAfter, coordOf, rng } from "./helpers.js";

describe("§3.1 那个局面", () => {
  const res = analyses(GAME);

  it("第 9 手 F8：下之前 +2、下了以后 −100（她必胜）、差 102 分", () => {
    expect(reviewMove(res[8], res[9], cell("F8"))).toEqual({ before: 2, after: -100, diff: 102, best: cell("J9") });
  });

  it("推荐 J9（挡活三）；放宽到差 40 分以内，F9 也在", () => {
    expect(suggest(cellsAfter(GAME, 8), res[8], BLACK).map((s) => [coordOf(s.cell), s.label])).toEqual([["J9", "block-three"]]);
    expect(suggest(cellsAfter(GAME, 8), res[8], BLACK, 3, 40).map((s) => coordOf(s.cell))).toContain("F9");
  });

  it("她的威胁：G9-H9-I9 活三，F9 / J9 成活四、E9 / K9 成冲四", () => {
    const t = threats(cellsAfter(GAME, 9));
    expect(t).toHaveLength(1);
    expect({ ...t[0], stones: t[0].stones.map(coordOf), open4: t[0].open4.map(coordOf), four: t[0].four.map(coordOf) }).toMatchObject({
      color: WHITE,
      dir: 0,
      shape: "open3",
      stones: ["G9", "H9", "I9"],
      open4: ["F9", "J9"],
      four: ["E9", "K9"],
      five: [],
    });
  });

  it("buildPly：分数从主人那边看，她那一手的结论照写", () => {
    const p9 = buildPly({ moves: GAME, k: 9, cell: cell("F8"), before: res[8], after: res[9], you: BLACK });
    expect(p9).toMatchObject({ turn: 9, by: "you", before: 2, score: -100, diff: 102, label: "build" });
    expect(p9.next.map((s) => coordOf(s.cell))).toEqual(["J9"]);
    const p10 = buildPly({ moves: GAME, k: 10, cell: cell("J9"), before: res[9], after: res[10], you: BLACK, note: "win" });
    expect(p10).toMatchObject({ by: "her", diff: null, label: "open4", note: "win", score: -100 });
    expect(p10.threats[0]).toMatchObject({ who: "her", shape: "open4" });
  });
});

describe("局势分", () => {
  it("±100 只给必胜必败，别的封在 ±99", () => {
    expect(toPct(1e9)).toBe(100);
    expect(toPct(-1e9 + 5)).toBe(-100);
    expect(toPct(5e6)).toBe(99);
    expect(toPct(0)).toBe(0);
    expect(toPct(30_000)).toBe(46);
  });
  it("空棋盘：黑先下天元，局势小", () => {
    const r = analyze(new Int8Array(225), BLACK, { budgetMs: 1e9 });
    expect(r.ranked[0].i).toBe(at(7, 7));
    expect(Math.abs(toPct(r.score))).toBeLessThan(40);
  });
});

describe("标签", () => {
  const row = (s: string) => boardFrom(["", "", "", "", "", "", "", s]);
  it("连五、挡冲四、成活四、挡活三、做活三", () => {
    expect(moveLabel(row(".xxxx.........."), at(5, 7), BLACK)).toBe("five");
    expect(moveLabel(row(".oooo.........."), at(5, 7), BLACK)).toBe("block-four");
    expect(moveLabel(row("..xxx.........."), at(5, 7), BLACK)).toBe("open4");
    expect(moveLabel(row("..ooo.........."), at(5, 7), BLACK)).toBe("block-three");
    expect(moveLabel(row("...xx.........."), at(5, 7), BLACK)).toBe("three");
    expect(moveLabel(row(".............."), at(5, 7), BLACK)).toBe("build");
  });
});

describe("指导：她怎么让", () => {
  it("差不多的几手里随便挑，不总是同一手", () => {
    const cells = cellsAfter(GAME, 4);
    const res = analyze(cells, BLACK, { budgetMs: 1e9 });
    const picks = new Set(Array.from({ length: 20 }, (_, k) => guidePick(cells, BLACK, res, { rng: rng(k) })));
    const top = toPct(res.ranked[0].score);
    for (const p of picks) expect(top - toPct(res.ranked.find((r) => r.i === p)!.score)).toBeLessThan(15);
  });

  it("能直接赢：你没连着两手大错就不收，收了就赢", () => {
    // 白有横着的活四点（J9 成活四），黑没有冲四
    const cells = cellsAfter(GAME, 9);
    const res = analyze(cells, WHITE, { budgetMs: 1e9 });
    expect(res.note).toBe("win");
    expect(guidePick(cells, WHITE, res, { allowWin: true, rng: rng(1) })).toBe(cell("J9"));
    for (let k = 0; k < 10; k++) {
      const p = guidePick(cells, WHITE, res, { rng: rng(k) });
      const after = Int8Array.from(cells);
      after[p] = WHITE;
      expect(moveLabel(cells, p, WHITE), coordOf(p)).not.toMatch(/^(five|open4|four-three)$/);
    }
  });

  it("你有冲四：不收的时候也一定挡", () => {
    // 黑横着四个（A1 那边挡住），白可以在别处连五
    const cells = boardFrom(["", "", "", "", "", "", "", "oxxxx..........", "", "oooo..........."]);
    const res = analyze(cells, WHITE, { budgetMs: 1e9 });
    const p = guidePick(cells, WHITE, res, { rng: rng(3) });
    expect([at(5, 7), at(4, 9)]).toContain(p);
  });
});

describe("指导拦不拦：能赢的一手不拦，真亏的照拦", () => {
  // 和 web/gomoku-play.js 的 place() 一样：下之前、下了以后各算一次（连珠两次都带 renju），差 ≥ 35 就拦
  const CONFIRM = 35;
  const guideDiff = (cells: Int8Array, move: number, you: 1 | 2, renju = false) => {
    const opts = { budgetMs: 1e9, ...(renju ? { renju: true } : {}) };
    const after = cells.slice();
    after[move] = you;
    return reviewMove(analyze(cells, you, opts), analyze(after, you === BLACK ? WHITE : BLACK, opts), move).diff;
  };
  const put = (black: [number, number][], white: [number, number][]) => {
    const cells = new Int8Array(225);
    for (const [x, y] of black) cells[at(x, y)] = BLACK;
    for (const [x, y] of white) cells[at(x, y)] = WHITE;
    return cells;
  };

  it("直接连五：活四的哪一头都不拦（算法挑的是另一头也一样）", () => {
    const cells = put([[3, 3], [3, 4], [3, 5], [2, 9]], [[5, 7], [6, 7], [7, 7], [8, 7]]);
    expect(fiveThrough(cells, 4, 7, WHITE)).not.toBeNull();
    expect(guideDiff(cells, at(4, 7), WHITE)).toBe(0);
    expect(guideDiff(cells, at(9, 7), WHITE)).toBe(0);
  });

  it("成活四、冲四活三：不拦", () => {
    expect(guideDiff(put([[3, 3], [3, 4], [2, 9], [12, 12]], [[6, 7], [7, 7], [8, 7], [1, 1]]), at(9, 7), WHITE)).toBe(0);
    expect(guideDiff(put([[3, 3], [3, 4], [3, 5], [12, 12], [0, 14]], [[6, 7], [7, 7], [8, 7], [10, 5], [10, 6], [10, 8]]), at(9, 7), WHITE)).toBe(0);
  });

  it("连珠里白长连也算赢（白没有禁手）：不拦", () => {
    const cells = put([[3, 3], [3, 4], [3, 5], [2, 9]], [[4, 7], [5, 7], [6, 7], [8, 7], [9, 7]]);
    expect(fiveThrough(cells, 7, 7, WHITE)?.length).toBe(6);
    expect(guideDiff(cells, at(7, 7), WHITE, true)).toBe(0);
  });

  it("连珠：白冲四、黑唯一能挡的点是禁手（三三）——白已经赢了，不拦；下了以后不带连珠算才会当成她必胜", () => {
    const black: [number, number][] = [[5, 7], [6, 7], [7, 8], [7, 9], [2, 2], [12, 1]];
    const white: [number, number][] = [[3, 3], [4, 4], [6, 6], [1, 13], [13, 13], [12, 0]];
    const cells = put(black, white);
    const after = cells.slice();
    after[at(5, 5)] = WHITE;
    expect(forbidden(after, at(7, 7))).toBeTruthy();
    expect(guideDiff(cells, at(5, 5), WHITE, true)).toBe(0);
    expect(analyze(after, BLACK, { budgetMs: 1e9, renju: true }).note).toBe("lose");
    expect(analyze(after, BLACK, { budgetMs: 1e9 }).note).toBe("win");
  });

  it("换一条连续冲四的路赢（第一手和算法挑的不同）：挡了以后还有连续冲四，算必败，不拦", () => {
    const moves = [112, 96, 82, 111, 126, 98, 67, 97, 95, 81, 66, 99, 100, 69, 83, 65, 49, 113, 129, 84, 54, 71, 85, 72, 70, 55, 87, 101, 86, 38, 130, 115];
    const cells = cellsAfter(moves, moves.length);
    const before = analyze(cells, BLACK, { budgetMs: 1e9 });
    expect(before.note).toBe("win");
    expect(before.ranked[0].i).not.toBe(127);
    const after = cells.slice();
    after[127] = BLACK;
    expect(analyze(after, WHITE, { budgetMs: 1e9 }).note).toBe("lose");
    expect(guideDiff(cells, 127, BLACK)).toBeLessThan(CONFIRM);
  });

  it("真亏的照拦：她冲四了不挡、去做自己的活四", () => {
    // 她（黑）一条冲四 (3,3)–(3,6)，(3,2) 有白挡着、(3,7) 空；你（白）不挡，去把三连成活四
    const cells = put([[3, 3], [3, 4], [3, 5], [3, 6], [12, 12]], [[3, 2], [6, 9], [7, 9], [8, 9], [0, 0]]);
    expect(guideDiff(cells, at(9, 9), WHITE)).toBeGreaterThanOrEqual(CONFIRM);
  });

  it("连珠：黑的禁手点不能下（页面直接说禁手），也不推荐", () => {
    const cells = put([[5, 7], [6, 7], [7, 8], [7, 9], [0, 0]], [[1, 13], [13, 13], [12, 0], [13, 1]]);
    expect(forbidden(cells, at(7, 7))).toBeTruthy();
    const before = analyze(cells, BLACK, { budgetMs: 1e9, renju: true });
    expect(suggest(cells, before, BLACK, 3, 100, { renju: true }).map((s) => s.cell)).not.toContain(at(7, 7));
  });
});
