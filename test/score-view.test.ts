// 战绩页的数（web/score-view.js）：按棋种把攒着的胜负加起来、从棋录取最近下完的几局。
import { describe, expect, it } from "vitest";
import { TREND_MAX, kindScore, kindTrend } from "../web/score-view.js";

const wdl = (you: number, her: number, draw = 0) => ({ you, her, draw });
const STATS = {
  levels: { easy: wdl(4, 1), normal: wdl(11, 7, 1), hard: wdl(2, 5), adaptive: wdl(6, 5) },
  guide: wdl(3, 2),
  streak: 3,
  bestStreak: 5,
  go: {
    9: { levels: { easy: wdl(2, 1), normal: wdl(5, 8) }, streak: 0, bestStreak: 2 },
    13: { levels: { normal: wdl(1, 4) }, streak: 1, bestStreak: 1 },
    19: { levels: { normal: wdl(0, 0) }, streak: 0, bestStreak: 0 },
  },
  xiangqi: { levels: { easy: wdl(3, 0), normal: wdl(7, 6, 2) }, strong: wdl(1, 3), streak: 1, bestStreak: 4 },
};

describe("战绩页的数", () => {
  it("五子棋：各档难度加在一起，指点局不算；胜率四舍五入", () => {
    expect(kindScore(STATS, "gomoku")).toMatchObject({ you: 23, her: 18, draw: 1, total: 42, rate: 55, streak: 3, best: 5, streakOf: "" });
  });
  it("围棋：各路数加在一起，连胜取最长的那一路并写明是哪一路；没下过的路数不算", () => {
    expect(kindScore(STATS, "go")).toMatchObject({ you: 8, her: 13, draw: 0, total: 21, rate: 38, streak: 1, best: 2, streakOf: "13 路" });
    const one = kindScore({ go: { 9: STATS.go[9] } }, "go");
    expect(one).toMatchObject({ total: 16, streak: 0, streakOf: "" });
  });
  it("象棋：「最强」那一档也加进去", () => {
    expect(kindScore(STATS, "xiangqi")).toMatchObject({ you: 11, her: 9, draw: 2, total: 22, rate: 50, streak: 1, best: 4 });
  });
  it("数还没到、没下过：全是 0，胜率是 null", () => {
    expect(kindScore(null, "gomoku")).toMatchObject({ total: 0, rate: null, streak: 0 });
    expect(kindScore({}, "go")).toMatchObject({ total: 0, rate: null });
    expect(kindScore({}, "xiangqi")).toMatchObject({ total: 0, rate: null });
  });
  it("走势：只取这种棋下完的对弈，最多十局，旧的在前", () => {
    const rows = [
      { game: "gomoku", mode: "play", result: null },
      { game: "gomoku", mode: "play", result: "you" },
      { game: "go", mode: "play", result: "her" },
      { game: "gomoku", mode: "guide", result: "you" },
      { mode: "play", result: "draw" },
      { game: "gomoku", mode: "play", result: "her" },
    ];
    expect(kindTrend(rows, "gomoku")).toEqual(["her", "draw", "you"]);
    expect(kindTrend(rows, "go")).toEqual(["her"]);
    expect(kindTrend(rows, "xiangqi")).toEqual([]);
    const many = Array.from({ length: 14 }, (_, k) => ({ game: "go", mode: "play", result: k === 0 ? "you" : "her" }));
    const t = kindTrend(many, "go");
    expect(t).toHaveLength(TREND_MAX);
    expect(t.at(-1)).toBe("you");
  });
});
