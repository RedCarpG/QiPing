// 复盘里一步步摆的那条线（「摆出该下的 / 该走的」、争一手罚你的那条）：停在第几手、摆到第 k 手的盘面和号、号的字色对比。
import { describe, expect, it } from "vitest";
import { LINE_MAX, stepOf, stepTo } from "../web/review/line-step.js";
import { lineStepAt } from "../web/xiangqi-review.js";
import { Position, START_FEN, parseIccs } from "../web/xiangqi-rules.js";
import { goGameAt, goLineStep } from "../web/go-review.js";
import { cellOf } from "../web/go-rules.js";
import { LINE_STEP, contrast, inkOn } from "../web/marks.js";

const I = (s: string) => s.split(" ").map(parseIccs);
const to = (s: string) => parseIccs(s) >> 7;
const from = (s: string) => parseIccs(s) & 127;
const C = (name: string) => cellOf(name, 9)!;

describe("停在第几手", () => {
  it("打开只摆第 1 手；记着的只对同一条线有效", () => {
    expect(LINE_MAX).toBe(6);
    expect(stepOf(null, "line", 15, 6)).toBe(1);
    expect(stepOf({ show: "line", at: 15, k: 4 }, "line", 15, 6)).toBe(4);
    // 换了一手、换了开关（该下的 → 罚你的）：回第 1 手
    expect(stepOf({ show: "line", at: 15, k: 4 }, "line", 16, 6)).toBe(1);
    expect(stepOf({ show: "line", at: 15, k: 4 }, "punish", 15, 6)).toBe(1);
    // 夹在 1..len；没有线是 0
    expect(stepOf({ show: "line", at: 15, k: 9 }, "line", 15, 3)).toBe(3);
    expect(stepOf({ show: "line", at: 15, k: 2 }, "line", 15, 0)).toBe(0);
  });

  it("往前、往后摆：到头了不动", () => {
    expect(stepTo(null, "line", 15, 6, 2)).toEqual({ show: "line", at: 15, k: 2 });
    expect(stepTo(null, "line", 15, 6, 0)).toBeNull();
    expect(stepTo({ show: "line", at: 15, k: 6 }, "line", 15, 6, 7)).toBeNull();
    expect(stepTo({ show: "line", at: 15, k: 6 }, "line", 15, 6, 5)).toEqual({ show: "line", at: 15, k: 5 });
    expect(stepTo(null, "line", 15, 0, 1)).toBeNull();
  });
});

describe("象棋：摆到第 k 步", () => {
  const pos = new Position(START_FEN);
  const line = I("h2e2 h9g7 e2e6 g7e6");

  it("第 1 步：只摆一步，这一步有号、有来处", () => {
    const r = lineStepAt(pos, line, 1);
    expect(r.moves.length).toBe(1);
    expect(r.marks).toEqual([{ s: to("h2e2"), n: 1, cur: true, gone: false }]);
    expect(r.from).toBe(from("h2e2"));
    // 不改原来的局面
    expect(pos.fen()).toBe(new Position(START_FEN).fen());
  });

  it("一颗子再走：前一步的号留在它走开的那一点上", () => {
    const r = lineStepAt(pos, line, 3);
    expect(r.marks).toEqual([
      { s: to("h2e2"), n: 1, cur: false, gone: true },
      { s: to("h9g7"), n: 2, cur: false, gone: false },
      { s: to("e2e6"), n: 3, cur: true, gone: false },
    ]);
    expect(r.from).toBe(from("e2e6"));
    expect(r.cells[to("h2e2")]).toBe(0);
  });

  it("被吃掉的那一步的号换成吃它的这一步", () => {
    const r = lineStepAt(pos, line, 4);
    expect(r.marks).toEqual([
      { s: to("h2e2"), n: 1, cur: false, gone: true },
      { s: to("h9g7"), n: 2, cur: false, gone: true },
      { s: to("g7e6"), n: 4, cur: true, gone: false },
    ]);
  });

  it("走不通的后面不摆", () => {
    const r = lineStepAt(pos, I("h2e2 a0a5"), 2);
    expect(r.moves.length).toBe(1);
    expect(r.marks.at(-1)?.cur).toBe(true);
    expect(lineStepAt(pos, line, 0).marks).toEqual([]);
  });
});

describe("围棋：摆到第 k 手", () => {
  // 9 路左上角：黑 B9、A8、B7，白 C9、D8、C7；接着白 B8、黑 C8 提掉它
  const KO = [C("B9"), C("C9"), C("A8"), C("D8"), C("B7"), C("C7"), C("J1")];
  const g = goGameAt({ size: 9 }, KO, KO.length);

  it("第 1 手只摆一手，标正摆的", () => {
    const r = goLineStep(g, [C("B8"), C("C8"), C("E5")], 1);
    expect(r.moves).toEqual([C("B8")]);
    expect(r.labels).toEqual([{ s: C("B8"), n: 1, cur: true }]);
  });

  it("摆到第 2 手：盘面照规则算，提掉的子连号一起没了", () => {
    const r = goLineStep(g, [C("B8"), C("C8"), C("E5")], 2);
    expect(r.cells[C("B8")]).toBe(0);
    expect(r.labels).toEqual([{ s: C("C8"), n: 2, cur: true }]);
    const r3 = goLineStep(g, [C("B8"), C("C8"), C("E5")], 3);
    expect(r3.labels.map((l) => [l.n, l.cur])).toEqual([
      [2, false],
      [3, true],
    ]);
    expect(g.moves.length).toBe(KO.length);
  });
});

describe("号的字色", () => {
  it("象棋右上角小圆：浅色、深色主题的石青底上字的对比都不低于 3:1", () => {
    for (const hint of ["#2f6f62", "#7fc0ad"]) expect(contrast(hint, inkOn(hint))).toBeGreaterThanOrEqual(3);
    expect(inkOn("#7fc0ad")).toBe(LINE_STEP.onWhite);
    expect(inkOn("rgb(47 111 98)")).toBe(LINE_STEP.onBlack);
  });

  it("五子棋、围棋：黑子白字、白子墨字", () => {
    expect(contrast(LINE_STEP.onBlack, "#1a1714")).toBeGreaterThan(10);
    expect(contrast(LINE_STEP.onWhite, "#efe9dc")).toBeGreaterThan(10);
  });
});
