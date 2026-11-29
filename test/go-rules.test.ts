import { describe, expect, it } from "vitest";
import { BLACK, Game, PASS, WHITE, cellOf, coordName, handicapPoints, marginText, starPoints } from "../web/go-rules.js";
import { at, draw, gameFrom } from "./go-helpers.js";

/** 9 路：照坐标下一串（黑先，按顺序轮流）。 */
function playAll(g: Game, names: string[]) {
  for (const n of names) {
    const cell = n === "pass" ? PASS : at(g, n);
    if (!g.play(cell)) throw new Error(`${n} 下不了：${g.whyIllegal(cell)}`);
  }
}

describe("坐标", () => {
  it("列 A–T 跳过 I，行从下往上", () => {
    expect(coordName(0, 19)).toBe("A19");
    expect(coordName(18 * 19 + 18, 19)).toBe("T1");
    expect(coordName(cellOf("J10", 19)!, 19)).toBe("J10");
    expect(cellOf("I5", 9)).toBeNull();
    expect(coordName(cellOf("E5", 9)!, 9)).toBe("E5");
    expect(coordName(PASS, 9)).toBe("停");
  });
  it("星位", () => {
    expect(starPoints(9).map((c) => coordName(c, 9)).sort()).toEqual(["C3", "C7", "E5", "G3", "G7"]);
    expect(starPoints(19).map((c) => coordName(c, 19)).sort()).toEqual(["D10", "D16", "D4", "K10", "K16", "K4", "Q10", "Q16", "Q4"]);
    expect(starPoints(13)).toHaveLength(9);
  });
});

describe("提子", () => {
  it("提一子", () => {
    const g = gameFrom([".........", ".........", ".........", "...x.....", "..xo.....", "...x.....", ".........", ".........", "........."]);
    expect(g.play(at(g, "E5"))).toBe(true);
    expect(g.moves[0].captured).toEqual([at(g, "D5")]);
    expect(g.cells[at(g, "D5")]).toBe(0);
    expect(g.captures).toEqual([1, 0]);
  });
  it("提一块（三子）", () => {
    const g = gameFrom(["xooox....", ".xxx.....", ".........", ".........", ".........", ".........", ".........", ".........", "........."]);
    // 白三子 B9 C9 D9 只剩……没有气了？A9 黑、E9 黑、下面 B8 C8 D8 黑：摆的时候已经被提了
    expect(draw(g)[0]).toBe("x...x....");
    const h = gameFrom(["xooo.....", ".xxx.....", ".........", ".........", ".........", ".........", ".........", ".........", "........."]);
    expect(h.play(at(h, "E9"))).toBe(true);
    expect(h.moves[0].captured.sort()).toEqual([at(h, "B9"), at(h, "C9"), at(h, "D9")].sort());
    expect(draw(h)[0]).toBe("x...x....");
  });
  it("一手同时提两块", () => {
    // 白 B9、D9 各只剩 C9 一口气：黑下 C9 两颗一起提
    const g = gameFrom(["xo.ox....", ".x.x.....", ".........", ".........", ".........", ".........", ".........", ".........", "........."]);
    expect(g.play(at(g, "C9"))).toBe(true);
    expect(g.moves[0].captured.sort((a, b) => a - b)).toEqual([at(g, "B9"), at(g, "D9")]);
  });
  it("提了子的那一手不算自杀", () => {
    // 黑下 A9：自己没气，但提了白 B9（白 B9 只剩 A9 一口），能下
    const g = gameFrom([".ox......", "ox.......", "x........", ".........", ".........", ".........", ".........", ".........", "........."], { turn: BLACK });
    expect(draw(g)[0]).toBe(".ox......");
    // A9 四周：B9 白、A8 白；B9 白的气：A9（C9 黑、B8 空？）——B8 是 x
    expect(g.whyIllegal(at(g, "A9"))).toBeNull();
    g.play(at(g, "A9"));
    expect(g.moves[0].captured).toContain(at(g, "B9"));
  });
});

describe("禁着点", () => {
  it("没气又提不了子：不能下", () => {
    const g = gameFrom([".x.......", "x........", ".........", ".........", ".........", ".........", ".........", ".........", "........."], { turn: WHITE });
    expect(g.whyIllegal(at(g, "A9"))).toBe("suicide");
    expect(g.play(at(g, "A9"))).toBe(false);
  });
  it("一块棋自己填掉最后一口气：不能下", () => {
    const g = gameFrom(["oo.x.....", "xxxx.....", ".........", ".........", ".........", ".........", ".........", ".........", "........."], { turn: WHITE });
    expect(g.whyIllegal(at(g, "C9"))).toBe("suicide");
  });
  it("有子的点", () => {
    const g = gameFrom([".x.......", ".........", ".........", ".........", ".........", ".........", ".........", ".........", "........."]);
    expect(g.whyIllegal(at(g, "B9"))).toBe("occupied");
  });
});

describe("劫", () => {
  // 中间一个劫：黑提白 E5 以后，白不能马上提回 D5……
  const KO = [".........", ".........", ".........", "...xo....", "..xo.o...", "...xo....", ".........", ".........", "........."];
  it("刚被提一子，马上提回不行；找一手劫材以后能提", () => {
    const g = gameFrom(KO);
    g.play(at(g, "E5")); // 黑提白 D5
    expect(g.moves[0].captured).toEqual([at(g, "D5")]);
    expect(g.koCell).toBe(at(g, "D5"));
    expect(g.whyIllegal(at(g, "D5"))).toBe("ko");
    g.play(at(g, "A1")); // 白找劫材
    g.play(at(g, "B1")); // 黑应
    expect(g.whyIllegal(at(g, "D5"))).toBeNull();
    g.play(at(g, "D5")); // 白提回
    expect(g.moves.at(-1)!.captured).toEqual([at(g, "E5")]);
  });
  it("全局同形：棋盘回到以前的样子就不能下（简单劫是它的特例）", () => {
    const g = gameFrom(KO);
    g.play(at(g, "E5"));
    // 把简单劫的标记去掉：光靠全局同形也挡得住
    g.board.ko = 0;
    expect(g.whyIllegal(at(g, "D5"))).toBe("superko");
  });
  it("停一手不改局面，不算同形", () => {
    const g = gameFrom(KO);
    g.play(at(g, "E5"));
    expect(g.whyIllegal(PASS)).toBeNull();
    g.play(PASS);
    expect(g.over).toBe(false);
    g.play(PASS);
    expect(g.over).toBe(true);
  });
});

describe("悔棋", () => {
  it("退一手：提掉的子回来", () => {
    const g = gameFrom([".........", ".........", ".........", "...x.....", "..xo.....", "...x.....", ".........", ".........", "........."], { turn: BLACK });
    const before = draw(g);
    g.play(at(g, "E5"));
    expect(g.undo()).toBe(true);
    expect(draw(g)).toEqual(before);
    expect(g.turn).toBe(BLACK);
    expect(g.moves).toHaveLength(0);
  });
  it("一局里摆的子都能退回去", () => {
    const g = new Game({ size: 9 });
    playAll(g, ["E5", "D5", "E4", "D4", "pass", "E6"]);
    g.undo();
    g.undo();
    expect(g.moves).toHaveLength(4);
    expect(g.passes).toBe(0);
    expect(g.turn).toBe(BLACK);
  });
});

describe("让子", () => {
  it("19 路 2–9 子在星位、白先", () => {
    const names = (k: number) => handicapPoints(19, k).map((c) => coordName(c, 19));
    expect(names(2)).toEqual(["Q16", "D4"]);
    expect(names(3)).toEqual(["Q16", "D4", "Q4"]);
    expect(names(4).sort()).toEqual(["D16", "D4", "Q16", "Q4"]);
    expect(names(5)).toContain("K10");
    expect(names(6).sort()).toEqual(["D10", "D16", "D4", "Q10", "Q16", "Q4"]);
    expect(names(7)).toContain("K10");
    expect(names(8).sort()).toEqual(["D10", "D16", "D4", "K16", "K4", "Q10", "Q16", "Q4"]);
    expect(names(9)).toHaveLength(9);
    const g = new Game({ size: 19, handicap: 3 });
    expect(g.turn).toBe(WHITE);
    expect([...g.cells].filter((c) => c === BLACK)).toHaveLength(3);
    expect(g.komi).toBe(0.5);
    expect(g.bonus).toBe(3);
  });
  it("9 路最多 4 子、13 路最多 5 子；1 子当分先", () => {
    expect(new Game({ size: 9, handicap: 9 }).handicap).toBe(4);
    expect(new Game({ size: 13, handicap: 9 }).handicap).toBe(5);
    const g = new Game({ size: 9, handicap: 1 });
    expect(g.handicap).toBe(0);
    expect(g.turn).toBe(BLACK);
    expect(g.komi).toBe(7.5);
    expect(handicapPoints(9, 2).map((c) => coordName(c, 9))).toEqual(["G7", "C3"]);
  });
  it("让子局悔棋不会把让的子退掉", () => {
    const g = new Game({ size: 9, handicap: 2 });
    g.play(at(g, "E5"));
    g.undo();
    expect([...g.cells].filter((c) => c === BLACK)).toHaveLength(2);
    expect(g.turn).toBe(WHITE);
  });
});

describe("数子（中国规则）", () => {
  // 三个手算过的终局：9 路（E 列黑、F 列白）、13 路（F 列黑、H 列白、G 列单官）、19 路（J 列黑、K 列白）
  const split = (n: number, black: number, white: number, dead: [number, number][] = []) =>
    Array.from({ length: n }, (_, y) =>
      Array.from({ length: n }, (_, x) => (dead.some(([dx, dy]) => dx === x && dy === y) ? "o" : x === black ? "x" : x === white ? "o" : ".")).join(""),
    );
  it("9 路：黑 45（36 地 + 9 子）、白 36 + 7.5，黑胜 1.5 目；要过 44¼ 子", () => {
    const g = gameFrom(split(9, 4, 5));
    const s = g.score();
    expect([s.black, s.white, s.dame]).toEqual([45, 43.5, 0]);
    expect(s.margin).toBe(1.5);
    expect(s.winner).toBe(BLACK);
    expect(s.need).toBe(44.25);
    expect(marginText(s.margin)).toBe("¾ 子（1.5 目）");
  });
  it("死子拿掉再数；没判死时那片地两边都碰到，算单官", () => {
    const g = gameFrom(split(9, 4, 5, [[1, 4]]));
    const B5 = at(g, "B5");
    expect(g.cells[B5]).toBe(WHITE);
    const alive = g.score();
    // A–D 列的 35 个空点碰到了白 B5：全成了单官（各算一半），白 B5 算白的
    expect(alive.dame).toBe(35);
    expect(alive.black).toBe(9 + 17.5);
    expect(alive.white).toBe(36 + 1 + 17.5 + 7.5);
    const dead = g.score([B5]);
    expect([dead.black, dead.white, dead.dame]).toEqual([45, 43.5, 0]);
  });
  it("13 路：单官 13 个各算一半，白胜 7.5 目", () => {
    const g = gameFrom(split(13, 5, 7));
    const s = g.score();
    expect(s.dame).toBe(13);
    expect(s.black).toBe(78 + 6.5);
    expect(s.white).toBe(78 + 6.5 + 7.5);
    expect(s.margin).toBe(-7.5);
    expect(s.need).toBe(88.25);
    expect(marginText(s.margin)).toBe("3¾ 子（7.5 目）");
  });
  it("19 路：黑 171、白 190 + 7.5，白胜 26.5 目；要过 184¼ 子", () => {
    const g = gameFrom(split(19, 8, 9));
    const s = g.score();
    expect([s.black, s.white]).toEqual([171, 197.5]);
    expect(s.margin).toBe(-26.5);
    expect(s.need).toBe(184.25);
  });
  it("让子局：贴 0.5，黑还白 N 目（N/2 子）", () => {
    const g = new Game({ size: 9, handicap: 2 });
    const h = gameFrom(split(9, 4, 5));
    // 同一个局面，换成让 2 子的贴法
    h.komi = g.komi;
    h.bonus = g.bonus;
    const s = h.score();
    expect(s.white).toBe(36 + 0.5 + 2);
    expect(s.margin).toBe(6.5);
    expect(s.need).toBe((81 + 2.5) / 2);
  });
  it("子数写成分数", () => {
    expect(marginText(5.5)).toBe("2¾ 子（5.5 目）");
    expect(marginText(-7)).toBe("3½ 子（7 目）");
    expect(marginText(0.5)).toBe("¼ 子（0.5 目）");
    expect(marginText(4)).toBe("2 子（4 目）");
  });
});
