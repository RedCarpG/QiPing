import { describe, expect, it } from "vitest";
import { plyLine } from "../web/side.js";

// 复盘里不是转折点的那一手（web/side.js 的 plyLine）
describe("复盘：不是转折点的那一行", () => {
  const ply = (o: { by: "you" | "her"; label: string; score?: number; diff?: number }) => ({ turn: 9, cell: 7 * 15 + 7, score: 0, diff: 0, best: [], ...o });

  it("连五那一手不再接「她必胜」「好」：棋已经下完了", () => {
    expect(plyLine(ply({ by: "her", label: "five", score: -100 }))).toBe("第 9 手她 H8 · 连五");
    expect(plyLine(ply({ by: "you", label: "five", score: 100 }))).toBe("第 9 手 H8 · 连五");
  });

  it("别的手照旧：她的带必胜、必败，你的带好或差几分", () => {
    expect(plyLine(ply({ by: "her", label: "four", score: -100 }))).toBe("第 9 手她 H8 · 冲四 · 她必胜");
    expect(plyLine(ply({ by: "you", label: "three", diff: 2 }))).toBe("第 9 手 H8 · 做活三 · 好");
  });
});
