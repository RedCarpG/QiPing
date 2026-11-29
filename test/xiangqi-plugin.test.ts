// 插件那一半的象棋（src/xiangqi.ts）：照页面报的着法自己摆一份、算记谱；长将长捉第二次重复时提醒。
import { describe, expect, it } from "vitest";
import { repeatsBy, startXq, xqMove, xqMoveFlags, xqResultText, xqUndo, xqYourMoves } from "../src/xiangqi.js";
import { countedUpTo } from "../src/index.js";
import type { XqPly } from "../web/xiangqi-analysis.js";
import { Game, RED, parseIccs } from "../web/xiangqi-rules.js";

describe("象棋（插件那一半）", () => {
  it("走一步：记谱插件自己算；不合法、轮错了的不收；悔棋退回去", () => {
    const x = startXq({ herColor: "black", level: "normal", handicap: "none", giver: "her" });
    expect(xqMove(x, 1, parseIccs("h2e2"), "you")).toMatchObject({ text: "炮二平五", check: false, capture: 0 });
    expect(xqMove(x, 2, parseIccs("h7h0"), "her")).toBeNull(); // 炮隔两个子
    expect(xqMove(x, 2, parseIccs("h9g7"), "you")).toBeNull(); // 轮错了
    expect(xqMove(x, 2, parseIccs("h9g7"), "her")?.text).toBe("马8进7");
    xqUndo(x, 1);
    expect(x.texts).toEqual(["炮二平五"]);
    expect(x.game.moves).toHaveLength(1);
  });

  it("你长将到第二次重复：提醒一句（只说一次）", () => {
    const g = new Game({ fen: "4ka3/9/9/9/9/9/9/9/R8/3K5 w" });
    for (const t of "a1a9 e9e8 a9a8 e8e9".split(" ")) g.play(parseIccs(t));
    g.play(parseIccs("a8a9"));
    expect(repeatsBy(g, RED)).toBe(2);
    // 双方都闲的重复不算
    const h = new Game({ fen: "3k5/9/9/9/9/9/9/9/9/R3K4 w" });
    for (const t of "a0a1 d9d8 a1a0 d8d9 a0a1".split(" ")) h.play(parseIccs(t));
    expect(repeatsBy(h, RED)).toBe(0);
  });

  it("结果的说法", () => {
    expect(xqResultText({ result: "you", reason: "mate", resigned: false, herResigned: false })).toBe("主人赢了（将死）");
    expect(xqResultText({ result: "draw", reason: "repetition", resigned: false, herResigned: false })).toBe("和棋（三次重复）");
    expect(xqResultText({ result: "you", reason: "resign", resigned: false, herResigned: true })).toBe("她认输，主人赢了");
  });

  it("给水平分的你的步：开局库里的标 book；指点局里用了帮助的不算（损失 null），只被拦过（confirm）照算；没分析的停住", () => {
    const x = startXq({ herColor: "black", level: "easy", handicap: "none", giver: "her", mode: "guide" });
    const steps: [string, "you" | "her", string[]][] = [
      ["h2e2", "you", []],
      ["h7e7", "her", []],
      ["a3a4", "you", ["hint"]],
      ["a6a5", "her", []],
      ["b0c2", "you", ["confirm"]],
    ];
    steps.forEach(([t, by, help], k) => xqMove(x, k + 1, parseIccs(t), by, help));
    const ply = (loss: number) => ({ before: 5, loss }) as unknown as XqPly;
    x.plies = [ply(0), ply(0), ply(80), ply(0)];
    expect(xqYourMoves(x)).toEqual([
      { before: 5, diff: 0, book: true },
      { before: 5, diff: null },
    ]);
    x.plies[4] = ply(30);
    expect(xqYourMoves(x).at(-1)).toEqual({ before: 5, diff: 30 });
    // 记录摆一遍：开局库里的、只有一步能走的
    expect(xqMoveFlags(undefined, [parseIccs("h2e2"), parseIccs("h7e7"), parseIccs("a3a4")]).map((f) => f.book)).toEqual([true, true, false]);
  });

  it("试探局的检查点：五子棋数你的子；象棋数出了开局库以后的步", () => {
    const mv = (book: boolean) => ({ before: 0, diff: 0, ...(book ? { book } : {}) });
    const mine = [mv(true), mv(true), mv(true), ...Array.from({ length: 8 }, () => mv(false))];
    expect(countedUpTo(mine, 8, "gomoku")).toBe(8);
    expect(countedUpTo(mine, 8, "xiangqi")).toBe(11);
    expect(countedUpTo(mine.slice(0, 10), 8, "xiangqi")).toBe(-1);
  });
});
