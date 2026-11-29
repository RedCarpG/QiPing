import { describe, expect, it } from "vitest";
import { foldTurn, freshGoMoments, goMoment } from "../src/go-moments.js";
import { marginShort, marginText } from "../src/go-talk-text.js";

const mv = (turn: number, o: Partial<{ cell: number; by: "you" | "her"; captured: number; ko: boolean; size: number }> = {}) => ({
  turn,
  cell: 10,
  by: "you" as const,
  captured: 0,
  ko: false,
  size: 9,
  ...o,
});

describe("围棋的台词时刻（§3.1，G1 只有准的那几样）", () => {
  it("提子：9 路 ≥ 3 子、19 路 ≥ 4 子才说；谁提谁的分开", () => {
    const s = freshGoMoments();
    expect(goMoment(s, mv(5, { captured: 2 }))).toBeNull();
    expect(goMoment(s, mv(6, { captured: 3, by: "her" }))).toEqual({ line: "go-capture-her", values: { stones: 3 } });
    const t = freshGoMoments();
    expect(goMoment(t, mv(5, { captured: 3, size: 19 }))).toBeNull();
    expect(goMoment(t, mv(6, { captured: 4, size: 19 }))?.line).toBe("go-capture-you");
  });
  it("两句之间隔够手数（9 路 4 手、19 路 12 手）", () => {
    const s = freshGoMoments();
    expect(goMoment(s, mv(10, { captured: 5 }))).not.toBeNull();
    expect(goMoment(s, mv(12, { captured: 5 }))).toBeNull();
    expect(goMoment(s, mv(14, { captured: 5 }))).not.toBeNull();
  });
  it("开劫一局说一次；进入官子按手数说一次；她停一手说一次、不占间隔", () => {
    const s = freshGoMoments();
    expect(goMoment(s, mv(8, { ko: true, captured: 1 }))?.line).toBe("go-ko");
    expect(goMoment(s, mv(20, { ko: true, captured: 1 }))).toBeNull();
    expect(goMoment(s, mv(41))?.line).toBe("go-endgame");
    expect(goMoment(s, mv(48))).toBeNull();
    expect(goMoment(s, mv(42, { cell: -1, by: "her" }))?.line).toBe("go-pass");
    expect(goMoment(s, mv(44, { cell: -1, by: "her" }))).toBeNull();
    expect(goMoment(s, mv(46, { captured: 4 }))?.line).toBe("go-capture-you");
  });
  it("折算手数：9 路照实、13 路 ÷ 2、19 路 ÷ 3", () => {
    expect([foldTurn(30, 9), foldTurn(30, 13), foldTurn(31, 19)]).toEqual([30, 15, 11]);
  });
  it("目差写成子", () => {
    expect(marginText(-5.5)).toBe("2¾ 子（5.5 目）");
    expect(marginShort(1.5)).toBe("¾ 子");
  });
});
