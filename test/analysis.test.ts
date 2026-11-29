// 算法多算的那几样（docs/minigames-ai.md §3.2）：局势分、威胁、分差、推荐点和标签、指导里她怎么让。
// §3.1 那个局面（第 9 手 F8 没挡白棋的活三）：下了以后 −100（她必胜）、差 100 以上，推荐 J9。
// 设计里的数（下之前 +36、差 136、其次 F9）是按 tanh(分 / 20000) 算的；插件用 60000（gomoku-analysis.js 的 SCALE 写了为什么），下之前是 +2。
import { describe, expect, it } from "vitest";
import { analyze, buildPly, guidePick, moveLabel, reviewMove, suggest, threats, toPct } from "../web/gomoku-analysis.js";
import { BLACK, WHITE } from "../web/gomoku-rules.js";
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
